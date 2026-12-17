'use strict';

// Ressoa Desktop — liberacao de acesso por TOKEN (Fase 1 do docs/PLANO-DESKTOP.md).
//   plans               limites de cada plano (computadores, contas de publicacao, creditos)
//   access_tokens       token vendido com o plano (so o hash SHA-256), vencimento e status
//   device_activations  computadores ativados em cada token
const CONTROL_SCHEMA = process.env.CONTROL_SCHEMA || 'control';

const SEED_PLANS = [
  { code: 'basico', name: 'Básico', max_devices: 1, max_publish_accounts: 1 },
  { code: 'pro', name: 'Pro', max_devices: 2, max_publish_accounts: 3 },
  { code: 'agencia', name: 'Agência', max_devices: 3, max_publish_accounts: 5 },
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const schema = CONTROL_SCHEMA;
    const uuidPk = { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true };
    const timestamps = {
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    };

    await queryInterface.createTable(
      { tableName: 'plans', schema },
      {
        id: uuidPk,
        code: { type: Sequelize.STRING(40), allowNull: false, unique: true },
        name: { type: Sequelize.STRING, allowNull: false },
        max_devices: { type: Sequelize.INTEGER, allowNull: false },
        max_publish_accounts: { type: Sequelize.INTEGER, allowNull: false },
        // Creditos de IA por ciclo: regra ainda a definir (null = sem creditos por enquanto).
        monthly_credits: { type: Sequelize.INTEGER, allowNull: true },
        // active = disponivel para VENDA (criar tokens novos). Tokens ja vendidos seguem valendo.
        active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        ...timestamps,
      }
    );

    await queryInterface.createTable(
      { tableName: 'access_tokens', schema },
      {
        id: uuidPk,
        token_hash: { type: Sequelize.STRING(64), allowNull: false, unique: true },
        plan_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: { tableName: 'plans', schema }, key: 'id' },
          onDelete: 'RESTRICT',
        },
        status: { type: Sequelize.ENUM('active', 'blocked'), allowNull: false, defaultValue: 'active' },
        paid_until: { type: Sequelize.DATE, allowNull: false },
        customer_email: { type: Sequelize.STRING, allowNull: true },
        customer_name: { type: Sequelize.STRING, allowNull: true },
        note: { type: Sequelize.TEXT, allowNull: true },
        ...timestamps,
      }
    );
    await queryInterface.addIndex({ tableName: 'access_tokens', schema }, ['customer_email'], {
      name: 'access_tokens_customer_email_idx',
    });

    await queryInterface.createTable(
      { tableName: 'device_activations', schema },
      {
        id: uuidPk,
        access_token_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: { tableName: 'access_tokens', schema }, key: 'id' },
          onDelete: 'CASCADE',
        },
        machine_id: { type: Sequelize.STRING(64), allowNull: false },
        machine_name: { type: Sequelize.STRING(120), allowNull: true },
        platform: { type: Sequelize.STRING(20), allowNull: true },
        app_version: { type: Sequelize.STRING(40), allowNull: true },
        status: { type: Sequelize.ENUM('active', 'revoked'), allowNull: false, defaultValue: 'active' },
        last_seen_at: { type: Sequelize.DATE, allowNull: true },
        ...timestamps,
      }
    );
    await queryInterface.addIndex({ tableName: 'device_activations', schema }, ['access_token_id', 'machine_id'], {
      unique: true,
      name: 'device_activations_token_machine_uniq',
    });

    const now = new Date();
    await queryInterface.bulkInsert(
      { tableName: 'plans', schema },
      SEED_PLANS.map((p) => ({ ...p, monthly_credits: null, active: true, created_at: now, updated_at: now }))
    );
  },

  async down(queryInterface) {
    const schema = CONTROL_SCHEMA;
    await queryInterface.dropTable({ tableName: 'device_activations', schema });
    await queryInterface.dropTable({ tableName: 'access_tokens', schema });
    await queryInterface.dropTable({ tableName: 'plans', schema });
    await queryInterface.sequelize.query(`DROP TYPE IF EXISTS "${schema}"."enum_device_activations_status"`);
    await queryInterface.sequelize.query(`DROP TYPE IF EXISTS "${schema}"."enum_access_tokens_status"`);
  },
};
