const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { createLicenseService, LicenseError } = require('../licensing/licenseService');
const { generateAccessToken, hashAccessToken } = require('../licensing/accessToken');
const { generateSigningKeys, loadSigningKeys } = require('../licensing/license');
const { readPolicyConfig } = require('../licensing/policy');
const { createMemoryRepo, PLANS } = require('./helpers/memoryRepo');

const DAY = 24 * 3600 * 1000;
const machine = (c) => c.repeat(64);

// ---------- authorize (licença em cada pedido de IA) ----------

async function licensed() {
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: PLANS.pro.id, status: 'active', paidUntil: new Date(Date.now() + 30 * DAY) };
  repo.tokens.set(token.id, token);
  const service = createLicenseService({ repo, keys: loadSigningKeys(generateSigningKeys().signingKeyEnv), config: readPolicyConfig({}) });
  const { license } = await service.activate({ accessToken, machineId: machine('a') });
  return { service, token, license };
}

test('authorize accepts the license of this machine and returns token + activation', async () => {
  const { service, token, license } = await licensed();
  const auth = await service.authorize({ license, machineId: machine('a') });
  assert.equal(auth.tokenId, token.id);
  assert.equal(auth.planCode, 'pro');
  assert.ok(auth.activationId);
});

test('authorize rejects another machine, forged licenses and blocked tokens', async () => {
  const { service, token, license } = await licensed();
  await assert.rejects(service.authorize({ license, machineId: machine('b') }), (e) => e instanceof LicenseError && e.code === 'invalid_license');
  await assert.rejects(service.authorize({ license: 'x.y', machineId: machine('a') }), (e) => e.code === 'invalid_license');
  token.status = 'blocked';
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e.code === 'token_blocked');
});

test('authorize rejects a deactivated computer', async () => {
  const { service, license } = await licensed();
  await service.deactivate({ license, machineId: machine('a') });
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e.code === 'device_revoked');
});

test('authorize and renew refuse cleanly when the token no longer exists', async () => {
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: PLANS.pro.id, status: 'active', paidUntil: new Date(Date.now() + 30 * DAY) };
  repo.tokens.set(token.id, token);
  const service = createLicenseService({ repo, keys: loadSigningKeys(generateSigningKeys().signingKeyEnv), config: readPolicyConfig({}) });
  const { license } = await service.activate({ accessToken, machineId: machine('a') });
  repo.tokens.delete(token.id);
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e instanceof LicenseError && e.code === 'device_revoked');
  await assert.rejects(service.renew({ license, machineId: machine('a') }), (e) => e instanceof LicenseError && e.code === 'device_revoked');
});
