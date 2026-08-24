const jwt = require('jsonwebtoken');
const { control } = require('../db');
const { hashPassword, verifyPassword } = require('./passwordService');
const { provisionTenant, deprovisionTenant } = require('./tenantProvisioningService');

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

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name };
}
function publicTenant(tenant) {
  return { id: tenant.id, slug: tenant.slug, name: tenant.name, status: tenant.status };
}

module.exports = { signup, login, issueToken, publicUser, publicTenant };
