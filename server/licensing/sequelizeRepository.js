// Repositorio do licenciamento sobre os models do schema `control` (Plan, AccessToken,
// DeviceActivation). Devolve objetos simples, nunca instancias do Sequelize.

function plain(instance) {
  return instance ? instance.get({ plain: true }) : null;
}

/**
 * @param {{ sequelize: import('sequelize').Sequelize, control: Record<string, any> }} db
 */
function createSequelizeRepository({ sequelize, control }) {
  const { Plan, AccessToken, DeviceActivation } = control;
  if (!Plan || !AccessToken || !DeviceActivation) {
    throw new Error('Models de licenciamento ausentes (rode npm run control:migrate).');
  }

  return Object.freeze({
    withTransaction(fn) {
      return sequelize.transaction((tx) => fn(tx));
    },

    async findTokenByHashForUpdate(tokenHash, tx) {
      return plain(await AccessToken.findOne({ where: { tokenHash }, transaction: tx, lock: tx.LOCK.UPDATE }));
    },

    async findTokenById(id, tx) {
      return plain(await AccessToken.findByPk(id, { transaction: tx }));
    },

    async findPlanById(id, tx) {
      return plain(await Plan.findByPk(id, { transaction: tx }));
    },

    async listActiveActivations(accessTokenId, tx) {
      const rows = await DeviceActivation.findAll({ where: { accessTokenId, status: 'active' }, transaction: tx });
      return rows.map(plain);
    },

    async upsertActiveActivation({ accessTokenId, machineId, machineName, platform, appVersion, lastSeenAt }, tx) {
      const fields = { machineName, platform, appVersion, lastSeenAt, status: 'active' };
      const existing = await DeviceActivation.findOne({ where: { accessTokenId, machineId }, transaction: tx });
      if (existing) {
        await existing.update(fields, { transaction: tx });
        return plain(existing);
      }
      return plain(await DeviceActivation.create({ accessTokenId, machineId, ...fields }, { transaction: tx }));
    },

    async findActivationById(id, tx) {
      return plain(await DeviceActivation.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE }));
    },

    async touchActivation(id, { lastSeenAt, appVersion }, tx) {
      const fields = appVersion ? { lastSeenAt, appVersion } : { lastSeenAt };
      await DeviceActivation.update(fields, { where: { id }, transaction: tx });
    },

    async revokeActivation({ activationId, accessTokenId, machineId }) {
      await DeviceActivation.update(
        { status: 'revoked' },
        { where: { id: activationId, accessTokenId, machineId, status: 'active' } }
      );
    },

    // Fase 2b: registro de uso de IA (ainda sem cobrança de créditos).
    async recordUsage({ accessTokenId, activationId, action, provider, units, unit, status }) {
      if (!control.AiUsage) throw new Error('Model AiUsage ausente (rode npm run control:migrate).');
      await control.AiUsage.create({ accessTokenId, activationId, action, provider, units, unit, status });
    },
  });
}

module.exports = { createSequelizeRepository };
