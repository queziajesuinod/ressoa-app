// Ponta a ponta: cliente + gerenciador do app <-> HTTP <-> servico de licenca do servidor.
// Garante que o formato assinado pelo servidor e o mesmo que o app verifica.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

const { createLicenseService, LicenseError } = require('../../server/licensing/licenseService');
const { generateAccessToken, hashAccessToken } = require('../../server/licensing/accessToken');
const { generateSigningKeys, loadSigningKeys } = require('../../server/licensing/license');
const { readPolicyConfig } = require('../../server/licensing/policy');
const { createMemoryRepo, PLANS } = require('../../server/test/helpers/memoryRepo');

const { parsePublicKey } = require('../src/main/license/verify');
const { createLicenseClient } = require('../src/main/license/client');
const { createLicenseManager } = require('../src/main/license/manager');

const DAY = 24 * 3600 * 1000;
const noTimers = { setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {} };

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        resolve({});
      }
    });
  });
}

// Mesmo contrato do server/routers/desktopLicenseRoutes.js (sem Express).
function startServer(service) {
  const routes = {
    '/api/desktop/license/activate': (b) => service.activate(b),
    '/api/desktop/license/renew': (b) => service.renew(b),
    '/api/desktop/license/deactivate': (b) => service.deactivate(b),
  };
  const server = http.createServer(async (req, res) => {
    const route = req.method === 'POST' && routes[req.url];
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (!route) return send(404, { error: 'not found' });
    try {
      return send(200, await route(await readJson(req)));
    } catch (err) {
      if (err instanceof LicenseError) return send(err.status, { error: err.message, code: err.code });
      return send(500, { error: 'Erro interno.' });
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function memoryStore() {
  let value = null; // { license, seenAt }
  return { load: async () => value, save: async (v) => { value = v; }, clear: async () => { value = null; } };
}

async function setup({ plan = PLANS.basico } = {}) {
  const { signingKeyEnv, publicKeyPem } = generateSigningKeys();
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: plan.id, status: 'active', paidUntil: new Date(Date.now() + 30 * DAY) };
  repo.tokens.set(token.id, token);
  const service = createLicenseService({ repo, keys: loadSigningKeys(signingKeyEnv), config: readPolicyConfig({}) });
  const server = await startServer(service);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const makeManager = (machineId) => createLicenseManager({
    store: memoryStore(),
    client: createLicenseClient({ baseUrl, fetchImpl: fetch }),
    publicKey: parsePublicKey(publicKeyPem),
    getMachineId: async () => machineId,
    device: { platform: 'win32', machineName: 'PC teste', appVersion: '0.0.1' },
    timers: noTimers,
  });
  return { server, repo, token, accessToken, makeManager };
}

test('e2e: activate over HTTP, then the plan limit blocks a second computer', async (t) => {
  const { server, accessToken, makeManager } = await setup();
  t.after(() => server.close());

  const pcA = makeManager('a'.repeat(64));
  await pcA.init();
  const state = await pcA.activate(accessToken.toLowerCase());
  assert.equal(state.status, 'active');
  assert.equal(state.planName, 'Básico');
  assert.deepEqual(state.limits, { devices: 1, publishAccounts: 1 });

  const pcB = makeManager('b'.repeat(64));
  await pcB.init();
  await assert.rejects(pcB.activate(accessToken), /permite 1 computador/);
  assert.equal(pcB.isActive(), false);
});

test('e2e: deactivating frees the slot; blocking the token cuts access on renewal', async (t) => {
  const { server, token, accessToken, makeManager } = await setup();
  t.after(() => server.close());

  const pcA = makeManager('a'.repeat(64));
  await pcA.init();
  await pcA.activate(accessToken);
  await pcA.deactivate();
  assert.equal(pcA.isActive(), false);

  const pcB = makeManager('b'.repeat(64));
  await pcB.init();
  assert.equal((await pcB.activate(accessToken)).status, 'active');

  token.status = 'blocked';
  const state = await pcB.renew();
  assert.equal(state.status, 'inactive');
  assert.match(state.message, /bloqueado/);
});

test('e2e: wrong token shows the server message', async (t) => {
  const { server, makeManager } = await setup();
  t.after(() => server.close());
  const pc = makeManager('a'.repeat(64));
  await pc.init();
  await assert.rejects(pc.activate(generateAccessToken()), /Token de acesso inválido/);
});
