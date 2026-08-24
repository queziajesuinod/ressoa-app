/* eslint-disable no-console */
require('dotenv').config();
const jwt = require('jsonwebtoken');
const { sequelize, control } = require('../db');
const authService = require('../services/authService');
const { deprovisionTenant } = require('../services/tenantProvisioningService');

// Prova o fluxo Fase 1: signup provisiona contrato+schema, login autentica,
// e o token carrega o schema do contrato certo. Roda: npm run smoke:auth
async function main() {
  await sequelize.authenticate();
  const email = `smoke_${Date.now()}@ressoa.test`;
  const password = 'senha-super-secreta';

  console.log('[smoke] signup...');
  const s = await authService.signup({ email, password, name: 'Smoke', tenantName: 'Contrato Smoke' });
  console.log('  -> contrato:', s.tenant.slug, '| schema esperado no token');

  const decoded = jwt.verify(s.token, process.env.JWT_SECRET);
  console.log('  -> token.tenantSchema =', decoded.tenantSchema, '| role =', decoded.role);

  // O schema do contrato existe no Postgres?
  const [schemas] = await sequelize.query(
    `SELECT schema_name FROM information_schema.schemata WHERE schema_name = :s`,
    { replacements: { s: decoded.tenantSchema } }
  );
  const schemaExists = schemas.length === 1;
  console.log('  -> schema provisionado no Postgres?', schemaExists);

  console.log('[smoke] login...');
  const l = await authService.login({ email, password });
  const loginOk = l.token && l.tenant.id === s.tenant.id && l.tenants.length === 1;
  console.log('  -> login retornou contrato correto?', loginOk);

  console.log('[smoke] senha errada deve falhar...');
  let rejected = false;
  try {
    await authService.login({ email, password: 'errada' });
  } catch (e) {
    rejected = e.status === 401;
  }
  console.log('  -> senha errada rejeitada (401)?', rejected);

  // Cleanup
  const tenant = await control.Tenant.findByPk(s.tenant.id);
  const user = await control.User.findByPk(s.user.id);
  await control.UserTenant.destroy({ where: { userId: s.user.id } });
  if (user) await user.destroy();
  await deprovisionTenant(tenant);
  console.log('[smoke] limpo');

  const pass = schemaExists && loginOk && rejected;
  if (!pass) throw new Error('FALHOU: alguma etapa nao passou.');
  console.log('\n✅ FASE 1 OK: cadastro provisiona contrato+schema, login e token corretos.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke auth falhou:', err.message);
  process.exit(1);
});
