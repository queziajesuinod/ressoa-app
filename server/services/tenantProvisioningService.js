const { control, sequelize } = require('../db');
const { schemaForTenant, provisionTenantSchema, dropTenantSchema } = require('../db/tenancy');

// Gera um slug unico a partir de um nome, evitando colisao com contratos existentes.
async function uniqueSlug(base) {
  const seed = schemaForTenant(base).replace(process.env.TENANT_SCHEMA_PREFIX || 't_', '') || 'contrato';
  let candidate = seed;
  let i = 1;
  // eslint-disable-next-line no-await-in-loop
  while (await control.Tenant.findOne({ where: { slug: candidate } })) {
    i += 1;
    candidate = `${seed}_${i}`;
  }
  return candidate;
}

// Provisiona um contrato COMPLETO: registro de controle + schema Postgres proprio
// + tabelas por-tenant. Idempotente-ish: em falha de DDL faz rollback best-effort.
async function provisionTenant({ name, slugBase }) {
  const slug = await uniqueSlug(slugBase || name);
  const schemaName = schemaForTenant(slug);

  const tenant = await control.Tenant.create({
    slug,
    name: name || slug,
    schemaName,
    status: 'provisioning',
  });

  try {
    await provisionTenantSchema(schemaName); // CREATE SCHEMA + tenant migrations
    tenant.status = 'active';
    await tenant.save();
    return tenant;
  } catch (err) {
    // Rollback best-effort: remove schema e o registro
    await dropTenantSchema(schemaName).catch(() => {});
    await tenant.destroy().catch(() => {});
    throw err;
  }
}

// Remove um contrato inteiro (registro + schema). Usado em rollback de signup.
async function deprovisionTenant(tenant) {
  if (!tenant) return;
  await dropTenantSchema(tenant.schemaName).catch(() => {});
  await tenant.destroy().catch(() => {});
}

module.exports = { uniqueSlug, provisionTenant, deprovisionTenant, sequelize };
