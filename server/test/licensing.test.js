const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { generateAccessToken, normalizeAccessToken, hashAccessToken } = require('../licensing/accessToken');
const { signLicense, verifyLicense, loadSigningKeys, generateSigningKeys } = require('../licensing/license');
const {
  readPolicyConfig,
  tokenAccessState,
  licenseExpiry,
  deviceSlotDecision,
  isValidMachineId,
  isRenewable,
  buildLicensePayload,
} = require('../licensing/policy');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const CONFIG = readPolicyConfig({});

// ---------- token de acesso ----------

test('generateAccessToken produces RSSA-XXXX-XXXX-XXXX-XXXX in Crockford base32', () => {
  const token = generateAccessToken();
  assert.match(token, /^RSSA(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
});

test('generateAccessToken does not repeat across many draws', () => {
  const seen = new Set(Array.from({ length: 2000 }, () => generateAccessToken()));
  assert.equal(seen.size, 2000);
});

test('normalizeAccessToken accepts lowercase, spaces, missing dashes and ambiguous letters', () => {
  const token = generateAccessToken(() => Buffer.alloc(16, 0));
  assert.equal(token, 'RSSA-0000-0000-0000-0000');
  assert.equal(normalizeAccessToken(' rssa oooo-oooo iiii llll '), 'RSSA-0000-0000-1111-1111');
  assert.equal(normalizeAccessToken('0000000011111111'), 'RSSA-0000-0000-1111-1111');
});

test('normalizeAccessToken keeps a body that itself starts with RSSA when prefix is omitted', () => {
  assert.equal(normalizeAccessToken('RSSA000000000000'), 'RSSA-RSSA-0000-0000-0000');
});

test('normalizeAccessToken rejects wrong length, invalid chars and non-strings', () => {
  assert.equal(normalizeAccessToken('RSSA-0000-0000-000'), null);
  assert.equal(normalizeAccessToken('RSSA-0000-0000-0000-0000-0'), null);
  assert.equal(normalizeAccessToken('RSSA-0000-0000-0000-000U'), null);
  assert.equal(normalizeAccessToken(123), null);
  assert.equal(normalizeAccessToken('x'.repeat(100)), null);
});

test('hashAccessToken is stable sha256 hex of the normalized form', () => {
  const a = hashAccessToken(normalizeAccessToken('rssa-abcd-efgh-jkmn-pqrs'));
  const b = hashAccessToken('RSSA-ABCD-EFGH-JKMN-PQRS');
  assert.equal(a, b);
  assert.match(a, /^[a-f0-9]{64}$/);
});

// ---------- licenca assinada ----------

const KEYS = (() => {
  const { signingKeyEnv } = generateSigningKeys();
  return loadSigningKeys(signingKeyEnv);
})();

function samplePayload(overrides = {}) {
  return { lid: 'a', tid: 'b', mid: 'c'.repeat(64), plan: 'pro', iat: NOW / 1000, exp: NOW / 1000 + 3600, ...overrides };
}

test('signLicense + verifyLicense round-trip and stamp version', () => {
  const license = signLicense(samplePayload(), KEYS.privateKey);
  const result = verifyLicense(license, KEYS.publicKey, { now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.payload.v, 1);
  assert.equal(result.payload.plan, 'pro');
});

test('verifyLicense rejects a tampered payload', () => {
  const license = signLicense(samplePayload(), KEYS.privateKey);
  const [body, sig] = license.split('.');
  const forged = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  forged.plan = 'agencia';
  const tampered = `${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}`;
  assert.deepEqual(verifyLicense(tampered, KEYS.publicKey, { now: NOW }), { ok: false, reason: 'bad_signature' });
});

test('verifyLicense rejects a license signed by another key', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  const license = signLicense(samplePayload(), other.privateKey);
  assert.equal(verifyLicense(license, KEYS.publicKey, { now: NOW }).reason, 'bad_signature');
});

test('verifyLicense reports expired unless allowExpired', () => {
  const license = signLicense(samplePayload({ exp: NOW / 1000 - 1 }), KEYS.privateKey);
  assert.equal(verifyLicense(license, KEYS.publicKey, { now: NOW }).reason, 'expired');
  assert.equal(verifyLicense(license, KEYS.publicKey, { now: NOW, allowExpired: true }).ok, true);
});

test('verifyLicense rejects malformed input without throwing', () => {
  for (const bad of [null, '', 'abc', 'a.b.c', '.x', 'x.', 'a'.repeat(5000)]) {
    assert.equal(verifyLicense(bad, KEYS.publicKey, { now: NOW }).ok, false);
  }
});

test('loadSigningKeys rejects missing and non-Ed25519 keys', () => {
  assert.throws(() => loadSigningKeys(undefined), /LICENSE_SIGNING_KEY/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rsaEnv = Buffer.from(rsa.privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64');
  assert.throws(() => loadSigningKeys(rsaEnv), /Ed25519/);
});

// ---------- regras ----------

test('readPolicyConfig uses defaults and clamps out-of-range values', () => {
  assert.deepEqual({ ...CONFIG }, { offlineGraceDays: 7, billingGraceHours: 48, renewMaxExpiredDays: 90 });
  const clamped = readPolicyConfig({ LICENSE_OFFLINE_GRACE_DAYS: '999', LICENSE_BILLING_GRACE_HOURS: '-5' });
  assert.equal(clamped.offlineGraceDays, 30);
  assert.equal(clamped.billingGraceHours, 0);
});

test('tokenAccessState: blocked, expired after billing grace, active within it', () => {
  assert.equal(tokenAccessState({ status: 'blocked', paidUntil: new Date(NOW + DAY) }, NOW, CONFIG), 'blocked');
  assert.equal(tokenAccessState({ status: 'active', paidUntil: new Date(NOW - 49 * HOUR) }, NOW, CONFIG), 'expired');
  assert.equal(tokenAccessState({ status: 'active', paidUntil: new Date(NOW - 47 * HOUR) }, NOW, CONFIG), 'active');
});

test('licenseExpiry is the earlier of offline grace and plan end + billing grace', () => {
  const farPlan = licenseExpiry({ now: NOW, paidUntil: new Date(NOW + 60 * DAY), config: CONFIG });
  assert.equal(farPlan.getTime(), NOW + 7 * DAY);
  const nearPlan = licenseExpiry({ now: NOW, paidUntil: new Date(NOW + DAY), config: CONFIG });
  assert.equal(nearPlan.getTime(), NOW + DAY + 48 * HOUR);
});

test('deviceSlotDecision reuses the same machine and enforces the plan limit', () => {
  const m = (c) => c.repeat(64);
  assert.deepEqual(deviceSlotDecision({ activeMachineIds: [m('a')], machineId: m('a'), maxDevices: 1 }), { allowed: true, alreadyActive: true });
  assert.deepEqual(deviceSlotDecision({ activeMachineIds: [m('a')], machineId: m('b'), maxDevices: 1 }), { allowed: false });
  assert.deepEqual(deviceSlotDecision({ activeMachineIds: [m('a')], machineId: m('b'), maxDevices: 2 }), { allowed: true, alreadyActive: false });
});

test('isValidMachineId accepts only lowercase sha256 hex', () => {
  assert.equal(isValidMachineId('a'.repeat(64)), true);
  assert.equal(isValidMachineId('A'.repeat(64)), false);
  assert.equal(isValidMachineId('a'.repeat(63)), false);
  assert.equal(isValidMachineId(null), false);
});

test('isRenewable allows expired licenses only within renewMaxExpiredDays', () => {
  const exp = NOW / 1000 - 10;
  assert.equal(isRenewable({ exp }, NOW, CONFIG), true);
  assert.equal(isRenewable({ exp }, NOW + 91 * DAY, CONFIG), false);
});

test('buildLicensePayload carries plan limits, machine and timestamps in seconds', () => {
  const payload = buildLicensePayload({
    activationId: 'act-1',
    tokenId: 'tok-1',
    machineId: 'f'.repeat(64),
    plan: { code: 'pro', name: 'Pro', maxDevices: 2, maxPublishAccounts: 3 },
    paidUntil: new Date(NOW + 30 * DAY),
    now: NOW,
    expiresAt: new Date(NOW + 7 * DAY),
  });
  assert.deepEqual(payload, {
    lid: 'act-1',
    tid: 'tok-1',
    mid: 'f'.repeat(64),
    plan: 'pro',
    planName: 'Pro',
    lim: { devices: 2, publishAccounts: 3 },
    paidUntil: new Date(NOW + 30 * DAY).toISOString(),
    iat: NOW / 1000,
    exp: NOW / 1000 + 7 * 24 * 3600,
  });
});
