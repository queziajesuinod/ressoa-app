const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parsePublicKey, verifyLicense } = require('../src/main/license/verify');
const { hashMachineId, parseWindowsMachineGuid, parseMacPlatformUuid, getMachineId } = require('../src/main/license/machineId');
const { createLicenseStore } = require('../src/main/license/store');
const { createLicenseClient } = require('../src/main/license/client');
const { createLicenseManager, MESSAGES } = require('../src/main/license/manager');

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const DAY = 24 * 3600 * 1000;
const MID = 'a'.repeat(64);
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' });

function sign(payload, key = privateKey) {
  const body = Buffer.from(JSON.stringify({ v: 1, ...payload }));
  return `${body.toString('base64url')}.${crypto.sign(null, body, key).toString('base64url')}`;
}

function licenseFor({ mid = MID, expMs = NOW + 7 * DAY, plan = 'pro' } = {}) {
  return sign({ lid: 'l', tid: 't', mid, plan, planName: 'Pro', lim: { devices: 2, publishAccounts: 3 }, paidUntil: new Date(NOW + 30 * DAY).toISOString(), iat: NOW / 1000, exp: Math.floor(expMs / 1000) });
}

function tmpFile(name) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ressoa-lic-')), name);
}

// ---------- verify ----------

test('parsePublicKey accepts PEM, escaped PEM and base64 PEM; rejects garbage and non-Ed25519', () => {
  assert.ok(parsePublicKey(PUBLIC_PEM));
  assert.ok(parsePublicKey(PUBLIC_PEM.replace(/\n/g, '\\n')));
  assert.ok(parsePublicKey(Buffer.from(PUBLIC_PEM).toString('base64')));
  assert.equal(parsePublicKey(''), null);
  assert.equal(parsePublicKey('lixo'), null);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(parsePublicKey(rsa), null);
});

test('verifyLicense: valid, expired, wrong key and malformed', () => {
  const key = parsePublicKey(PUBLIC_PEM);
  assert.equal(verifyLicense(licenseFor(), key, { now: NOW }).ok, true);
  assert.equal(verifyLicense(licenseFor({ expMs: NOW - 1000 }), key, { now: NOW }).reason, 'expired');
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  assert.equal(verifyLicense(sign({ mid: MID, exp: NOW / 1000 + 10, iat: 0 }, other), key, { now: NOW }).reason, 'bad_signature');
  for (const bad of [null, '', 'x', 'a.b.c']) assert.equal(verifyLicense(bad, key, { now: NOW }).ok, false);
});

// ---------- machineId ----------

test('machine id parsers read Windows MachineGuid and macOS IOPlatformUUID', () => {
  const reg = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    3f2504e0-4f89-11d3-9a0c-0305e82c3301\r\n';
  assert.equal(parseWindowsMachineGuid(reg), '3f2504e0-4f89-11d3-9a0c-0305e82c3301');
  const ioreg = '  "IOPlatformUUID" = "564D1F2B-0B2C-4E9A-9E4D-1A2B3C4D5E6F"\n';
  assert.equal(parseMacPlatformUuid(ioreg), '564D1F2B-0B2C-4E9A-9E4D-1A2B3C4D5E6F');
  assert.equal(parseWindowsMachineGuid('nada'), null);
});

test('hashMachineId is case-insensitive sha256 hex and never the raw id', () => {
  const h = hashMachineId('ABC-123');
  assert.match(h, /^[a-f0-9]{64}$/);
  assert.equal(h, hashMachineId(' abc-123 '));
  assert.ok(!h.includes('abc'));
});

test('getMachineId falls back to a persisted random id when the system id is unreadable', async () => {
  const fallbackFile = tmpFile('machine-id');
  const a = await getMachineId({ platform: 'unknown-os', fallbackFile });
  const b = await getMachineId({ platform: 'unknown-os', fallbackFile });
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(a, b);
});

// ---------- store ----------

const fakeSafeStorage = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decryptString: (buf) => Buffer.from([...buf].map((b) => b ^ 0x5a)).toString(),
});

test('store saves encrypted, loads back, and clears', async () => {
  const file = tmpFile('license.dat');
  const store = createLicenseStore({ file, safeStorage: fakeSafeStorage() });
  assert.equal(await store.load(), null);
  await store.save({ license: 'LIC.SIG', seenAt: 123 });
  assert.ok(fs.readFileSync(file, 'utf8').startsWith('enc1:'));
  assert.ok(!fs.readFileSync(file, 'utf8').includes('LIC.SIG'));
  assert.deepEqual(await store.load(), { license: 'LIC.SIG', seenAt: 123 });
  await store.clear();
  assert.equal(await store.load(), null);
});

test('store falls back to plain text when the OS vault is unavailable, and ignores corrupt files', async () => {
  const file = tmpFile('license.dat');
  const store = createLicenseStore({ file, safeStorage: fakeSafeStorage(false) });
  await store.save({ license: 'LIC.SIG', seenAt: 0 });
  assert.deepEqual(await store.load(), { license: 'LIC.SIG', seenAt: 0 });
  fs.writeFileSync(file, 'enc1:@@@');
  assert.equal(await store.load(), null);
});

// ---------- client ----------

function fakeFetch(status, body) {
  return async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
}

test('client returns the license and maps server errors to code + message', async () => {
  const ok = createLicenseClient({ baseUrl: 'http://localhost:3010', fetchImpl: fakeFetch(200, { license: 'L' }) });
  assert.equal((await ok.activate({})).license, 'L');
  const blocked = createLicenseClient({ baseUrl: 'http://localhost:3010', fetchImpl: fakeFetch(403, { error: 'Bloqueado', code: 'token_blocked' }) });
  await assert.rejects(blocked.renew({}), (err) => err.code === 'token_blocked' && err.message === 'Bloqueado');
});

test('client reports offline when the network fails', async () => {
  const client = createLicenseClient({ baseUrl: 'http://localhost:3010', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(client.activate({}), (err) => err.code === 'offline');
});

// ---------- manager ----------

function memoryStore(initialLicense = null, seenAt = 0) {
  let value = initialLicense ? { license: initialLicense, seenAt } : null;
  return {
    load: async () => value,
    save: async (v) => { value = v; },
    clear: async () => { value = null; },
    peek: () => (value ? value.license : null),
    peekSeenAt: () => (value ? value.seenAt : null),
  };
}

const failWith = (code, message = code) => async () => { const e = new Error(message); e.code = code; throw e; };

const noTimers = {
  setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
};

function managerWith({ store = memoryStore(), client = {}, key = parsePublicKey(PUBLIC_PEM), clock = () => NOW } = {}) {
  const changes = [];
  const manager = createLicenseManager({
    store,
    client,
    publicKey: key,
    getMachineId: async () => MID,
    device: { platform: 'win32', machineName: 'PC', appVersion: '0.0.1' },
    clock,
    onChange: (s) => changes.push(s),
    timers: noTimers,
  });
  return { manager, store, changes };
}

test('manager without public key is misconfigured and refuses activation', async () => {
  const { manager } = managerWith({ key: null });
  assert.equal((await manager.init()).status, 'misconfigured');
  await assert.rejects(manager.activate('RSSA-0000-0000-0000-0000'), /configuração de licença/);
  assert.equal(manager.isActive(), false);
});

test('manager without stored license asks for activation', async () => {
  const { manager } = managerWith();
  const state = await manager.init();
  assert.equal(state.status, 'inactive');
  assert.equal(state.message, MESSAGES.needsActivation);
});

test('manager activates, stores the license and reports plan details', async () => {
  const sent = [];
  const client = { activate: async (body) => { sent.push(body); return { license: licenseFor() }; } };
  const { manager, store } = managerWith({ client });
  await manager.init();
  const state = await manager.activate('  RSSA-0000-0000-0000-0000 ');
  assert.equal(state.status, 'active');
  assert.equal(state.planName, 'Pro');
  assert.equal(manager.isActive(), true);
  assert.ok(store.peek());
  assert.deepEqual(sent[0], { accessToken: 'RSSA-0000-0000-0000-0000', machineId: MID, machineName: 'PC', platform: 'win32', appVersion: '0.0.1' });
});

test('manager rejects a server license issued for another machine', async () => {
  const client = { activate: async () => ({ license: licenseFor({ mid: 'b'.repeat(64) }) }) };
  const { manager, store } = managerWith({ client });
  await manager.init();
  await assert.rejects(manager.activate('RSSA-0000-0000-0000-0000'), new RegExp(MESSAGES.badServerLicense.slice(0, 20)));
  assert.equal(store.peek(), null);
  assert.equal(manager.isActive(), false);
});

test('manager starts active offline with a valid stored license', async () => {
  const client = { renew: async () => { const e = new Error('offline'); e.code = 'offline'; throw e; } };
  const { manager } = managerWith({ store: memoryStore(licenseFor()), client });
  assert.equal((await manager.init()).status, 'active');
  await manager.renew();
  assert.equal(manager.isActive(), true);
});

test('manager drops the license when the server blocks the token', async () => {
  const client = { renew: async () => { const e = new Error('Token bloqueado.'); e.code = 'token_blocked'; throw e; } };
  const { manager, store } = managerWith({ store: memoryStore(licenseFor()), client });
  await manager.init();
  const state = await manager.renew();
  assert.equal(state.status, 'inactive');
  assert.equal(state.message, 'Token bloqueado.');
  assert.equal(store.peek(), null);
});

test('manager with expired stored license renews online, or stays inactive offline', async () => {
  const expired = licenseFor({ expMs: NOW - DAY });
  const online = managerWith({ store: memoryStore(expired), client: { renew: async () => ({ license: licenseFor() }) } });
  assert.equal((await online.manager.init()).status, 'active');

  const offline = managerWith({ store: memoryStore(expired), client: { renew: async () => { const e = new Error('x'); e.code = 'offline'; throw e; } } });
  const state = await offline.manager.init();
  assert.equal(state.status, 'inactive');
  assert.equal(state.message, MESSAGES.expiredOffline);
  assert.ok(offline.store.peek(), 'keeps the expired license to renew later');
});

test('manager turns inactive once the license expires while running', async () => {
  let now = NOW;
  const client = { renew: async () => { const e = new Error('x'); e.code = 'offline'; throw e; } };
  const { manager } = managerWith({ store: memoryStore(licenseFor({ expMs: NOW + DAY })), client, clock: () => now });
  await manager.init();
  assert.equal(manager.isActive(), true);
  now = NOW + DAY + 1;
  assert.equal(manager.isActive(), false);
});

test('manager ignores a stored license from another machine', async () => {
  const { manager, store } = managerWith({ store: memoryStore(licenseFor({ mid: 'c'.repeat(64) })) });
  assert.equal((await manager.init()).status, 'inactive');
  assert.equal(store.peek(), null);
});

test('deactivate keeps the license when the server did not confirm (offline, rate limited, 5xx)', async () => {
  for (const code of ['offline', 'rate_limited', 'server_error', 'http_error']) {
    const { manager, store } = managerWith({ store: memoryStore(licenseFor()), client: { renew: async () => ({ license: licenseFor() }), deactivate: failWith(code) } });
    await manager.init();
    await assert.rejects(manager.deactivate(), /Não deu para desativar/);
    assert.equal(manager.isActive(), true, code);
    assert.ok(store.peek(), code);
  }
});

test('deactivate clears locally when the server already rejects the license', async () => {
  const { manager, store } = managerWith({ store: memoryStore(licenseFor()), client: { renew: async () => ({ license: licenseFor() }), deactivate: failWith('device_revoked') } });
  await manager.init();
  assert.equal((await manager.deactivate()).status, 'inactive');
  assert.equal(store.peek(), null);
});

test('clock set back before the last seen time blocks the app; small drift is tolerated', async () => {
  const behind = managerWith({ store: memoryStore(licenseFor(), NOW + 3 * DAY), client: { renew: failWith('offline') } });
  const state = await behind.manager.init();
  assert.equal(state.status, 'inactive');
  assert.equal(state.message, MESSAGES.clockBehind);

  const drift = managerWith({ store: memoryStore(licenseFor(), NOW + 30 * 60 * 1000), client: { renew: failWith('offline') } });
  assert.equal((await drift.manager.init()).status, 'active');
});

test('rolling the clock back while running is detected', async () => {
  let now = NOW;
  const { manager } = managerWith({ store: memoryStore(licenseFor()), client: { renew: failWith('offline') }, clock: () => now });
  await manager.init();
  now = NOW + 2 * DAY;
  assert.equal(manager.isActive(), true); // registra o horario visto
  now = NOW + DAY;
  assert.equal(manager.isActive(), false);
  assert.equal(manager.getState().message, MESSAGES.clockBehind);
});

test('the last seen time is persisted so a restart with the clock set back is caught', async () => {
  let now = NOW;
  const store = memoryStore(licenseFor({ expMs: NOW + 7 * DAY }));
  const first = managerWith({ store, client: { renew: failWith('offline') }, clock: () => now });
  await first.manager.init();
  now = NOW + 3 * DAY;
  first.manager.isActive();
  await new Promise((r) => setImmediate(r));
  assert.equal(store.peekSeenAt(), NOW + 3 * DAY);

  const restarted = managerWith({ store, client: { renew: failWith('offline') }, clock: () => NOW + DAY });
  assert.equal((await restarted.manager.init()).status, 'inactive');
});

test('deactivate succeeds online', async () => {
  const online = managerWith({ store: memoryStore(licenseFor()), client: { renew: async () => ({ license: licenseFor() }), deactivate: async () => ({ deactivated: true }) } });
  await online.manager.init();
  const state = await online.manager.deactivate();
  assert.equal(state.status, 'inactive');
  assert.equal(online.store.peek(), null);
});
