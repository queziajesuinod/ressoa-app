require('dotenv').config();

// IMPORTANTE: nao definimos `searchPath` aqui.
// A tenancy e dinamica: o schema de controle e resolvido pelos models de controle,
// e o schema de cada contrato e aplicado por-request via Model.schema(tenantSchema).
const base = {
  username: process.env.DB_USER || 'ressoa',
  password: process.env.DB_PASS || 'ressoa',
  database: process.env.DB_NAME || 'ressoa_bd',
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  dialect: 'postgres',
};

module.exports = {
  development: { ...base },
  production: { ...base },
  test: { ...base, database: process.env.DB_NAME || 'ressoa_test' },
};
