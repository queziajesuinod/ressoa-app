const { control } = require('../db');
const { tenantModels } = require('../db/tenancy');

// Resolve o CONTRATO ativo do request e injeta os models ligados ao schema dele.
// A partir daqui, controllers usam req.models.* e so enxergam o schema do contrato,
// sem precisar saber que o sistema e multi-tenant. Requer autenticado antes.
//
// O tenant vem do JWT (tenantSchema). Um header opcional X-Tenant-Id permite trocar
// de contrato entre os que o usuario tem acesso (validado contra UserTenant).
module.exports = async function tenantContext(req, res, next) {
  try {
    const fromToken = req.user && req.user.tenantSchema;
    const requestedTenantId = req.headers['x-tenant-id'];

    let schemaName = fromToken;
    let tenantId = req.user && req.user.tenantId;

    // Se o usuario pediu um contrato diferente, valida o vinculo e o resolve.
    if (requestedTenantId && requestedTenantId !== tenantId) {
      const link = await control.UserTenant.findOne({
        where: { userId: req.user.userId, tenantId: requestedTenantId },
      });
      if (!link) return res.status(403).json({ error: 'Sem acesso a este contrato.' });
      const tenant = await control.Tenant.findByPk(requestedTenantId);
      if (!tenant || tenant.status !== 'active') {
        return res.status(403).json({ error: 'Contrato indisponivel.' });
      }
      schemaName = tenant.schemaName;
      tenantId = tenant.id;
    }

    if (!schemaName) return res.status(400).json({ error: 'Contrato nao resolvido.' });

    req.tenantId = tenantId;
    req.tenantSchema = schemaName;
    req.models = tenantModels(schemaName); // { YoutubeChannel, YoutubeVideo, ... } ligados ao schema
    return next();
  } catch (err) {
    return next(err);
  }
};
