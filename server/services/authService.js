const { Op } = require('sequelize');
const jwt = require('jsonwebtoken');
const { control } = require('../db');
const { hashPassword, verifyPassword, generateTemporaryPassword } = require('./passwordService');
const { provisionTenant, deprovisionTenant } = require('./tenantProvisioningService');
const userAccountEmail = require('./userAccountEmailService');

function issueToken({ user, tenant, role }) {
  const payload = {
    userId: user.id,
    email: user.email,
    tenantId: tenant.id,
    tenantSchema: tenant.schemaName,
    role,
  };
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

// Cadastro self-service: cria o CONTRATO (tenant + schema) e o usuario dono.
async function signup({ email, password, name, tenantName }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) throw Object.assign(new Error('E-mail obrigatorio.'), { status: 400 });

  const existing = await control.User.findOne({ where: { email: normalizedEmail } });
  if (existing) throw Object.assign(new Error('E-mail ja cadastrado.'), { status: 409 });

  const passwordHash = await hashPassword(password); // valida tamanho antes de provisionar

  // 1) Provisiona o contrato (DDL fora de transacao)
  const tenant = await provisionTenant({ name: tenantName || name || normalizedEmail, slugBase: tenantName || name });

  // 2) Cria usuario + vinculo. Se falhar, desfaz o contrato (rollback best-effort).
  try {
    const user = await control.User.create({ email: normalizedEmail, passwordHash, name: name || null });
    await control.UserTenant.create({ userId: user.id, tenantId: tenant.id, role: 'owner' });
    const token = issueToken({ user, tenant, role: 'owner' });
    return { token, user: publicUser(user), tenant: publicTenant(tenant), role: 'owner' };
  } catch (err) {
    await deprovisionTenant(tenant);
    throw err;
  }
}

// Login: valida senha e emite token para o PRIMEIRO contrato do usuario.
// (Troca de contrato depois via header X-Tenant-Id no tenantContext.)
async function login({ email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = await control.User.findOne({ where: { email: normalizedEmail } });
  const ok = user && user.active && (await verifyPassword(password, user.passwordHash));
  if (!ok) throw Object.assign(new Error('Credenciais invalidas.'), { status: 401 });

  const links = await control.UserTenant.findAll({
    where: { userId: user.id },
    include: [{ model: control.Tenant }],
  });
  const active = links.filter((l) => l.Tenant && l.Tenant.status === 'active');
  if (!active.length) throw Object.assign(new Error('Nenhum contrato ativo.'), { status: 403 });

  const primary = active[0];
  const token = issueToken({ user, tenant: primary.Tenant, role: primary.role });
  return {
    token,
    user: publicUser(user),
    tenant: publicTenant(primary.Tenant),
    role: primary.role,
    tenants: active.map((l) => ({ ...publicTenant(l.Tenant), role: l.role })),
  };
}

// "Esqueci a senha" self-service: gera uma senha temporaria, grava o hash e envia
// por e-mail (mesmo esquema do portal). Resposta SEMPRE generica: nao revela se o
// e-mail existe (evita enumeracao). O envio nunca bloqueia/derruba a resposta.
async function forgotPassword(emailRaw) {
  const generico = { message: 'Se o e-mail estiver cadastrado, enviaremos uma nova senha em instantes.' };
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!email) return generico;

  const user = await control.User.findOne({ where: { email: { [Op.iLike]: email } } });
  if (!user || !user.email) return generico;

  const novaSenha = generateTemporaryPassword();
  const passwordHash = await hashPassword(novaSenha);
  await user.update({ passwordHash });

  const envio = await userAccountEmail.sendPasswordResetEmail({ name: user.name, email: user.email }, novaSenha);
  if (envio && envio.sent) {
    console.log(`[forgotPassword] nova senha enviada para ${user.email} — messageId=${envio.messageId}`);
  } else {
    console.error(`[forgotPassword] senha redefinida para ${user.email} mas o e-mail NAO foi enviado — motivo=${envio && envio.reason}`);
  }
  return generico;
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name };
}
function publicTenant(tenant) {
  return { id: tenant.id, slug: tenant.slug, name: tenant.name, status: tenant.status };
}

module.exports = {
  signup, login, forgotPassword, issueToken, publicUser, publicTenant,
};
