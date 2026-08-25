const { control } = require('../db');
const { tenantModels } = require('../db/tenancy');

// Autentica o HELPER (daemon que roda no PC residencial e sobe audio do YouTube).
// MULTI-TENANT: cada token esta amarrado a UM contrato, entao o helper so enxerga
// e grava no schema daquele contrato — sem JWT de usuario.
//
// Config no .env do servidor:
//   HELPER_TOKENS=token1:slug-do-contrato,token2:outro-contrato
// O identificador apos ":" e o slug (ou o id UUID) do contrato.
//
// Gere um token com:
//   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"

function parseTokenMap() {
  const map = new Map();
  String(process.env.HELPER_TOKENS || '')
    .split(',')
    .map((pair) => pair.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const idx = pair.indexOf(':');
      if (idx <= 0) return; // ignora entradas sem "token:contrato"
      const token = pair.slice(0, idx).trim();
      const tenantRef = pair.slice(idx + 1).trim();
      if (token && tenantRef) map.set(token, tenantRef);
    });
  return map;
}

async function resolveTenant(tenantRef) {
  // Tenta por slug (config amigavel); cai para PK (UUID) se nao achar por slug.
  let tenant = await control.Tenant.findOne({ where: { slug: tenantRef } });
  if (!tenant) {
    tenant = await control.Tenant.findByPk(tenantRef).catch(() => null);
  }
  return tenant;
}

module.exports = async function helperAuth(req, res, next) {
  try {
    const token = req.headers['x-helper-token'] || req.query.helperToken;
    if (!token) return res.status(401).json({ message: 'X-Helper-Token ausente' });

    const tokenMap = parseTokenMap();
    if (tokenMap.size === 0) {
      return res.status(503).json({ message: 'HELPER_TOKENS nao configurado no servidor' });
    }

    const tenantRef = tokenMap.get(String(token));
    if (!tenantRef) return res.status(403).json({ message: 'Token invalido' });

    const tenant = await resolveTenant(tenantRef);
    if (!tenant) return res.status(403).json({ message: `Contrato "${tenantRef}" do token nao encontrado` });
    if (tenant.status !== 'active') return res.status(403).json({ message: 'Contrato indisponivel' });

    req.tenantId = tenant.id;
    req.tenantSchema = tenant.schemaName;
    req.models = tenantModels(tenant.schemaName);
    return next();
  } catch (err) {
    return next(err);
  }
};
