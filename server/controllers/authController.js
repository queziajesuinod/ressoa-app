const authService = require('../services/authService');
const { control } = require('../db');

async function signup(req, res, next) {
  try {
    const { email, password, name, tenantName } = req.body || {};
    const result = await authService.signup({ email, password, name, tenantName });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const result = await authService.login({ email, password });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

// "Esqueci a senha": sempre 200 com mensagem generica (nao revela se o e-mail
// existe). Erros internos tambem retornam a mensagem generica.
async function forgotPassword(req, res) {
  const generico = { message: 'Se o e-mail estiver cadastrado, enviaremos uma nova senha em instantes.' };
  try {
    const result = await authService.forgotPassword((req.body || {}).email);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[auth] forgot-password:', err.message);
    return res.status(200).json(generico);
  }
}

// Perfil do usuario logado + contratos que ele acessa. Prova o fluxo autenticado.
async function me(req, res, next) {
  try {
    const user = await control.User.findByPk(req.user.userId);
    if (!user) return res.status(404).json({ error: 'Usuario nao encontrado.' });
    const links = await control.UserTenant.findAll({
      where: { userId: user.id },
      include: [{ model: control.Tenant }],
    });
    return res.json({
      user: authService.publicUser(user),
      activeTenant: { id: req.tenantId, schema: req.tenantSchema },
      tenants: links
        .filter((l) => l.Tenant)
        .map((l) => ({ ...authService.publicTenant(l.Tenant), role: l.role })),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { signup, login, forgotPassword, me };
