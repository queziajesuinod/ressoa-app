const crypto = require('crypto');

// Repositorio de licenciamento em memoria, com a mesma interface do sequelizeRepository.
// Usado nos testes do servidor e no teste ponta a ponta do desktop.

const PLANS = Object.freeze({
  basico: Object.freeze({ id: 'plan-basico', code: 'basico', name: 'Básico', maxDevices: 1, maxPublishAccounts: 1 }),
  pro: Object.freeze({ id: 'plan-pro', code: 'pro', name: 'Pro', maxDevices: 2, maxPublishAccounts: 3 }),
});

function createMemoryRepo() {
  const tokens = new Map();
  const activations = new Map();
  const usage = [];
  return {
    tokens,
    activations,
    usage,
    recordUsage: async (row) => { usage.push({ ...row }); },
    withTransaction: (fn) => fn({}),
    findTokenByHashForUpdate: async (hash) => [...tokens.values()].find((t) => t.tokenHash === hash) || null,
    findTokenById: async (id) => tokens.get(id) || null,
    findPlanById: async (id) => Object.values(PLANS).find((p) => p.id === id) || null,
    listActiveActivations: async (tokenId) => [...activations.values()]
      .filter((a) => a.accessTokenId === tokenId && a.status === 'active'),
    upsertActiveActivation: async ({ accessTokenId, machineId, ...fields }) => {
      const existing = [...activations.values()].find((a) => a.accessTokenId === accessTokenId && a.machineId === machineId);
      const row = { ...(existing || { id: crypto.randomUUID(), accessTokenId, machineId }), ...fields, status: 'active' };
      activations.set(row.id, row);
      return row;
    },
    findActivationById: async (id) => activations.get(id) || null,
    touchActivation: async (id, fields) => {
      activations.set(id, { ...activations.get(id), ...fields });
    },
    revokeActivation: async ({ activationId, accessTokenId, machineId }) => {
      const a = activations.get(activationId);
      if (a && a.accessTokenId === accessTokenId && a.machineId === machineId) {
        activations.set(activationId, { ...a, status: 'revoked' });
      }
    },
  };
}

module.exports = { createMemoryRepo, PLANS };
