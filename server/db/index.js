/* eslint-disable import/no-dynamic-require, global-require */
const fs = require('fs');
const path = require('path');
const Sequelize = require('sequelize');
require('dotenv').config();

const env = process.env.NODE_ENV || 'development';
const config = require('../config/config.js')[env];

const CONTROL_SCHEMA = process.env.CONTROL_SCHEMA || 'control';

const sequelize = new Sequelize(config.database, config.username, config.password, {
  host: config.host,
  port: config.port,
  dialect: config.dialect,
  logging: process.env.SEQUELIZE_LOGGING === 'true' ? (m) => console.debug(`[sequelize] ${m}`) : false,
  pool: {
    max: Number(process.env.DB_POOL_MAX) || 15,
    min: Number(process.env.DB_POOL_MIN) || 0,
    acquire: Number(process.env.DB_POOL_ACQUIRE_MS) || 60000,
    idle: Number(process.env.DB_POOL_IDLE_MS) || 10000,
  },
});

// ---------------------------------------------------------------------------
// Plano de CONTROLE: models compartilhados (tenants, users, vinculos).
// Vivem sempre no schema `control`. Carregados de models/control/.
// ---------------------------------------------------------------------------
const control = {};
const controlDir = path.join(__dirname, '..', 'models', 'control');
if (fs.existsSync(controlDir)) {
  fs.readdirSync(controlDir)
    .filter((f) => f.endsWith('.js'))
    .forEach((f) => {
      // O schema de controle e fixado no proprio define() de cada model
      // (options.schema), pois Model.schema() em v6 retorna um clone e nao muta.
      const model = require(path.join(controlDir, f))(sequelize, Sequelize.DataTypes);
      control[model.name] = model;
    });
  Object.keys(control).forEach((name) => {
    if (control[name].associate) control[name].associate(control);
  });
}

// ---------------------------------------------------------------------------
// Models por-TENANT: definidos SEM schema fixo. O schema do contrato e aplicado
// por-request via Model.schema(tenantSchema) (ver db/tenancy.js). Carregados de
// models/tenant/. (Populados na Fase 2, ao portar o modulo de video.)
// ---------------------------------------------------------------------------
const tenantModelFactories = {};
const tenantDir = path.join(__dirname, '..', 'models', 'tenant');
if (fs.existsSync(tenantDir)) {
  fs.readdirSync(tenantDir)
    .filter((f) => f.endsWith('.js'))
    .forEach((f) => {
      const model = require(path.join(tenantDir, f))(sequelize, Sequelize.DataTypes);
      tenantModelFactories[model.name] = model;
    });
  // Wire associations nos models base (carregadas pelos clones .schema() por-request)
  Object.keys(tenantModelFactories).forEach((name) => {
    if (tenantModelFactories[name].associate) tenantModelFactories[name].associate(tenantModelFactories);
  });
}

module.exports = {
  sequelize,
  Sequelize,
  CONTROL_SCHEMA,
  control, // { Tenant, User, UserTenant, ... }
  tenantModelFactories, // modelos "base" (sem schema); use tenancy.tenantModels(schema)
};
