'use strict';

// Cria o schema de CONTROLE e suas tabelas (tenants, users, user_tenants).
// Os dados de cada contrato ficam em schemas separados (t_<slug>), criados
// dinamicamente pelo tenantProvisioningService (nao por esta migration).
const CONTROL_SCHEMA = process.env.CONTROL_SCHEMA || 'control';

module.exports = {
  async up(queryInterface, Sequelize) {
    const schema = CONTROL_SCHEMA;
    // gen_random_uuid() vem do pgcrypto (core no PG13+, mas garantimos a extensao).
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    await queryInterface.createSchema(schema).catch((err) => {
      if (!/already exists/i.test(err.message)) throw err;
    });

    await queryInterface.createTable(
      { tableName: 'tenants', schema },
      {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
        slug: { type: Sequelize.STRING, allowNull: false, unique: true },
        name: { type: Sequelize.STRING, allowNull: false },
        schema_name: { type: Sequelize.STRING, allowNull: false, unique: true },
        status: { type: Sequelize.ENUM('active', 'suspended', 'provisioning'), allowNull: false, defaultValue: 'provisioning' },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      }
    );

    await queryInterface.createTable(
      { tableName: 'users', schema },
      {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
        email: { type: Sequelize.STRING, allowNull: false, unique: true },
        password_hash: { type: Sequelize.STRING, allowNull: false },
        name: { type: Sequelize.STRING, allowNull: true },
        active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      }
    );

    await queryInterface.createTable(
      { tableName: 'user_tenants', schema },
      {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
        user_id: { type: Sequelize.UUID, allowNull: false, references: { model: { tableName: 'users', schema }, key: 'id' }, onDelete: 'CASCADE' },
        tenant_id: { type: Sequelize.UUID, allowNull: false, references: { model: { tableName: 'tenants', schema }, key: 'id' }, onDelete: 'CASCADE' },
        role: { type: Sequelize.ENUM('owner', 'admin', 'member'), allowNull: false, defaultValue: 'owner' },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      }
    );

    await queryInterface.addIndex({ tableName: 'user_tenants', schema }, ['user_id', 'tenant_id'], {
      unique: true,
      name: 'user_tenants_user_tenant_uniq',
    });
  },

  async down(queryInterface) {
    const schema = CONTROL_SCHEMA;
    await queryInterface.dropTable({ tableName: 'user_tenants', schema });
    await queryInterface.dropTable({ tableName: 'users', schema });
    await queryInterface.dropTable({ tableName: 'tenants', schema });
  },
};
