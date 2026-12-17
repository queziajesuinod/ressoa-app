const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { getLicenseService, LicenseError } = require('../licensing');

// Ressoa Desktop: ativacao por token de acesso e renovacao da licenca. Rotas publicas
// (o app ainda nao tem credencial); a protecao e o token/licenca assinada + rate limit.
const router = express.Router();

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const limiter = (limit) => rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.', code: 'rate_limited' },
});

function body(req) {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

function handle(action) {
  return async (req, res) => {
    try {
      const data = await action(getLicenseService(), body(req));
      res.json(data);
    } catch (err) {
      if (err instanceof LicenseError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      // Erro interno (banco etc.): loga o detalhe, devolve mensagem generica (sem nomes de tabela).
      console.error('[desktop-license]', err);
      res.status(500).json({ error: 'Erro interno. Tente novamente em instantes.', code: 'server_error' });
    }
  };
}

// Parser proprio com corpo pequeno (o router e montado antes do parser global de 5 MB).
router.use(express.json({ limit: '16kb' }));
// Corpo JSON invalido ou grande demais cai aqui (antes de chegar nas rotas).
router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.status(err.status === 413 ? 413 : 400).json({ error: 'Requisição inválida.', code: 'bad_request' });
});

router.post('/license/activate', limiter(10), handle((svc, b) => svc.activate({
  accessToken: b.accessToken,
  machineId: b.machineId,
  machineName: b.machineName,
  platform: b.platform,
  appVersion: b.appVersion,
})));

router.post('/license/renew', limiter(60), handle((svc, b) => svc.renew({
  license: b.license,
  machineId: b.machineId,
  appVersion: b.appVersion,
})));

router.post('/license/deactivate', limiter(10), handle((svc, b) => svc.deactivate({
  license: b.license,
  machineId: b.machineId,
})));

module.exports = router;
