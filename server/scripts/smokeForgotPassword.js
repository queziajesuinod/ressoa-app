/* eslint-disable no-console */
require('dotenv').config();
const { sequelize, control } = require('../db');
const { schemaForTenant, provisionTenantSchema, dropTenantSchema } = require('../db/tenancy');
const authService = require('../services/authService');
const userAccountEmail = require('../services/userAccountEmailService');
const { verifyPassword } = require('../services/passwordService');

// Valida o fluxo "esqueci a senha" SEM SMTP real (e-mail mockado). Prova:
// (1) resposta generica; (2) a senha e trocada (hash novo); (3) e-mail nao existente
// tambem retorna generico sem erro. Roda: npm run smoke:forgot-password

function assert(cond, msg) { if (!cond) throw new Error(`FALHOU: ${msg}`); }

async function main() {
  await sequelize.authenticate();

  // Mock do envio de e-mail (sem SMTP). Captura a senha enviada.
  let enviado = null;
  userAccountEmail.sendPasswordResetEmail = async (user, password) => {
    enviado = { email: user.email, password };
    return { sent: true, messageId: 'mock' };
  };

  // Cria um contrato + usuario real no control plane.
  const slug = `fp_${Date.now()}`;
  const schema = schemaForTenant(slug);
  await provisionTenantSchema(schema);
  const tenant = await control.Tenant.create({ slug, name: 'Contrato FP', schemaName: schema, status: 'active' });
  const email = `fp_${Date.now()}@teste.com`;
  const { hashPassword } = require('../services/passwordService');
  const user = await control.User.create({ email, passwordHash: await hashPassword('senhaAntiga1'), name: 'Fulano' });
  await control.UserTenant.create({ userId: user.id, tenantId: tenant.id, role: 'owner' });

  // --- 1) forgot-password de e-mail existente ---
  const r1 = await authService.forgotPassword(email.toUpperCase()); // testa case-insensitive
  assert(r1 && /nova senha/i.test(r1.message), 'deveria retornar mensagem generica');
  assert(enviado && enviado.email === email, 'e-mail de redefinicao nao foi "enviado"');
  const reload = await control.User.findByPk(user.id);
  assert(!(await verifyPassword('senhaAntiga1', reload.passwordHash)), 'senha antiga ainda vale (nao trocou)');
  assert(await verifyPassword(enviado.password, reload.passwordHash), 'senha nova nao confere com o hash gravado');
  console.log('[smoke] forgot-password OK: senha trocada e e-mail (mock) enviado com a nova senha.');

  // --- 2) e-mail inexistente: generico, sem erro, sem envio ---
  enviado = null;
  const r2 = await authService.forgotPassword('naoexiste@teste.com');
  assert(r2 && /nova senha/i.test(r2.message), 'inexistente deveria retornar generico');
  assert(enviado === null, 'nao deveria enviar e-mail para inexistente');
  console.log('[smoke] e-mail inexistente OK: generico, sem envio (nao vaza existencia).');

  // Limpeza
  await control.UserTenant.destroy({ where: { userId: user.id } });
  await user.destroy();
  await tenant.destroy();
  await dropTenantSchema(schema);
  console.log('[smoke] limpeza concluida');

  console.log('\n✅ FORGOT-PASSWORD OK: troca de senha + e-mail (esquema SMTP do portal) + resposta anti-enumeracao.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke forgot-password falhou:', err.message);
  process.exit(1);
});
