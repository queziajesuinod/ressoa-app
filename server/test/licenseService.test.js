const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { createLicenseService, LicenseError } = require('../licensing/licenseService');
const { generateAccessToken, hashAccessToken } = require('../licensing/accessToken');
const { generateSigningKeys, loadSigningKeys, verifyLicense } = require('../licensing/license');
const { readPolicyConfig } = require('../licensing/policy');
const { createMemoryRepo, PLANS } = require('./helpers/memoryRepo');

const DAY = 24 * 3600 * 1000;
const START = Date.UTC(2026, 11, 16, 12, 0, 0);
const KEYS = loadSigningKeys(generateSigningKeys().signingKeyEnv);
const CONFIG = readPolicyConfig({});
const machine = (c) => c.repeat(64);

function setup({ plan = PLANS.pro, paidDays = 30, status = 'active' } = {}) {
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: plan.id, status, paidUntil: new Date(START + paidDays * DAY) };
  repo.tokens.set(token.id, token);
  let now = START;
  const service = createLicenseService({ repo, keys: KEYS, config: CONFIG, clock: () => now });
  return { repo, service, accessToken, token, advance: (ms) => { now += ms; } };
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (err) => err instanceof LicenseError && err.code === code);
}

test('activate returns a signed license with plan limits, valid for the offline grace', async () => {
  const { service, accessToken } = setup();
  const result = await service.activate({ accessToken: accessToken.toLowerCase(), machineId: machine('a'), platform: 'win32', machineName: ' PC da Sala ' });
  const verified = verifyLicense(result.license, KEYS.publicKey, { now: START });
  assert.equal(verified.ok, true);
  assert.equal(verified.payload.mid, machine('a'));
  assert.deepEqual(result.plan, { code: 'pro', name: 'Pro', limits: { devices: 2, publishAccounts: 3 } });
  assert.equal(result.expiresAt, new Date(START + 7 * DAY).toISOString());
});

test('activate stores device metadata trimmed and drops unknown platforms', async () => {
  const { service, accessToken, repo } = setup();
  await service.activate({ accessToken, machineId: machine('a'), platform: 'amiga', machineName: '  \u001b[31mNo\u0007te  ', appVersion: '0.1.0' });
  const [row] = [...repo.activations.values()];
  assert.equal(row.machineName, '[31mNote'); // ESC e BEL removidos: nada de sequencia ANSI
  assert.equal(row.platform, null);
  assert.equal(row.appVersion, '0.1.0');
});

test('activate rejects malformed and unknown tokens with the same code', async () => {
  const { service } = setup();
  await rejectsWith(service.activate({ accessToken: 'nao-e-token', machineId: machine('a') }), 'invalid_token');
  await rejectsWith(service.activate({ accessToken: generateAccessToken(), machineId: machine('a') }), 'invalid_token');
});

test('activate rejects an invalid machine id', async () => {
  const { service, accessToken } = setup();
  await rejectsWith(service.activate({ accessToken, machineId: 'abc' }), 'invalid_machine');
});

test('activate enforces the device limit and lets the same machine re-activate', async () => {
  const { service, accessToken } = setup({ plan: PLANS.basico });
  await service.activate({ accessToken, machineId: machine('a') });
  await service.activate({ accessToken, machineId: machine('a') });
  await rejectsWith(service.activate({ accessToken, machineId: machine('b') }), 'device_limit');
});

test('deactivate frees the slot for another machine', async () => {
  const { service, accessToken } = setup({ plan: PLANS.basico });
  const first = await service.activate({ accessToken, machineId: machine('a') });
  await service.deactivate({ license: first.license, machineId: machine('a') });
  const second = await service.activate({ accessToken, machineId: machine('b') });
  assert.ok(second.license);
});

test('activate refuses blocked tokens and plans past the billing grace', async () => {
  const blocked = setup({ status: 'blocked' });
  await rejectsWith(blocked.service.activate({ accessToken: blocked.accessToken, machineId: machine('a') }), 'token_blocked');
  const expired = setup({ paidDays: -3 });
  await rejectsWith(expired.service.activate({ accessToken: expired.accessToken, machineId: machine('a') }), 'plan_expired');
});

test('license never outlives the paid period plus billing grace', async () => {
  const { service, accessToken } = setup({ paidDays: 1 });
  const result = await service.activate({ accessToken, machineId: machine('a') });
  assert.equal(result.expiresAt, new Date(START + DAY + 48 * 3600 * 1000).toISOString());
});

test('renew issues a fresh license, even after the old one expired', async () => {
  const { service, accessToken, advance } = setup({ paidDays: 60 });
  const first = await service.activate({ accessToken, machineId: machine('a') });
  advance(10 * DAY);
  const renewed = await service.renew({ license: first.license, machineId: machine('a'), appVersion: '0.2.0' });
  assert.equal(renewed.expiresAt, new Date(START + 17 * DAY).toISOString());
});

test('renew rejects a license presented by another machine', async () => {
  const { service, accessToken } = setup();
  const first = await service.activate({ accessToken, machineId: machine('a') });
  await rejectsWith(service.renew({ license: first.license, machineId: machine('b') }), 'invalid_license');
});

test('renew rejects forged licenses', async () => {
  const { service } = setup();
  await rejectsWith(service.renew({ license: 'abc.def', machineId: machine('a') }), 'invalid_license');
});

test('renew stops working after the device is revoked or the token is blocked', async () => {
  const revoked = setup();
  const a = await revoked.service.activate({ accessToken: revoked.accessToken, machineId: machine('a') });
  await revoked.service.deactivate({ license: a.license, machineId: machine('a') });
  await rejectsWith(revoked.service.renew({ license: a.license, machineId: machine('a') }), 'device_revoked');

  const blocked = setup();
  const b = await blocked.service.activate({ accessToken: blocked.accessToken, machineId: machine('a') });
  blocked.token.status = 'blocked';
  await rejectsWith(blocked.service.renew({ license: b.license, machineId: machine('a') }), 'token_blocked');
});

test('renew refuses licenses expired for longer than renewMaxExpiredDays', async () => {
  const { service, accessToken, advance } = setup({ paidDays: 365 });
  const first = await service.activate({ accessToken, machineId: machine('a') });
  advance(7 * DAY + 91 * DAY);
  await rejectsWith(service.renew({ license: first.license, machineId: machine('a') }), 'license_too_old');
});
