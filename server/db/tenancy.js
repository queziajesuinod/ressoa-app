const { sequelize, tenantModelFactories, control } = require('./index');
const { runTenantMigrations } = require('./tenantMigrations');

const PREFIX = process.env.TENANT_SCHEMA_PREFIX || 't_';

// Postgres: identificadores <= 63 chars, [a-z0-9_]. Slug do contrato -> nome de schema seguro.
function schemaForTenant(slug) {
  if (!slug || typeof slug !== 'string') {
    throw new Error('schemaForTenant: slug invalido');
  }
  const clean = slug
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove acentos
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean) throw new Error(`schemaForTenant: slug "${slug}" nao produz nome valido`);
  const name = `${PREFIX}${clean}`;
  return name.slice(0, 63);
}

// Cria o schema do contrato (idempotente) e roda as migrations por-tenant nele.
async function provisionTenantSchema(schema) {
  await sequelize.createSchema(schema, {}).catch((err) => {
    // createSchema falha se ja existe; ignoramos esse caso
    if (!/already exists/i.test(err.message)) throw err;
  });
  await runTenantMigrations(schema);
  return schema;
}

async function dropTenantSchema(schema) {
  await sequelize.dropSchema(schema, {});
}

// Aplica migrations pendentes em TODOS os contratos ja provisionados (active +
// suspended). Rodar no boot garante que colunas/tabelas novas cheguem aos schemas
// existentes — provisionTenantSchema so cobre contratos criados a partir de agora.
async function runMigrationsForExistingTenants() {
  if (!control || !control.Tenant) return { migrated: 0 };
  const tenants = await control.Tenant.findAll({
    where: { status: ['active', 'suspended'] },
    attributes: ['slug', 'schemaName'],
  });
  let migrated = 0;
  for (const tenant of tenants) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await runTenantMigrations(tenant.schemaName);
      if (result.applied > 0) {
        migrated += 1;
        console.log(`[migrations] ${tenant.slug}: ${result.applied} migration(s) aplicada(s)`);
      }
    } catch (err) {
      console.error(`[migrations] falha ao migrar ${tenant.slug} (${tenant.schemaName}): ${err.message}`);
    }
  }
  return { migrated, total: tenants.length };
}

// Liga TODOS os models por-tenant a um schema especifico (pool-safe: o schema
// vai embutido no SQL via Model.schema(), nao no estado da conexao).
function tenantModels(schema) {
  const bound = {};
  Object.keys(tenantModelFactories).forEach((name) => {
    bound[name] = tenantModelFactories[name].schema(schema);
  });
  return bound;
}

module.exports = {
  schemaForTenant,
  provisionTenantSchema,
  dropTenantSchema,
  runMigrationsForExistingTenants,
  tenantModels,
};
