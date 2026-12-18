require('dotenv').config();
const express = require('express');
const cors = require('cors');

const healthRouter = require('./routers/health');
const desktopLicenseRouter = require('./routers/desktopLicenseRoutes');

// Servidor do Ressoa: SÓ licença por token de acesso (ativação, renovação e desativação do app de desktop).
// A assinatura que gera os tokens pela web vem depois. A IA roda dentro do app (editor/ai), com as chaves
// de cada pessoa — nada de vídeo, transcrição ou IA passa por aqui.

const app = express();
// Atras de proxy/CDN, informe QUANTOS saltos de proxy existem (ex.: TRUST_PROXY=1). Sem isso o
// rate limit enxerga todo mundo com o IP do proxy e um atacante bloqueia a ativacao de todos.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY || '0', 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) app.set('trust proxy', trustProxyHops);
app.use(cors());
// Ativacao por token e renovacao da licenca (publicas, com rate limit e corpo pequeno de 16 KB).
app.use('/api/desktop', desktopLicenseRouter);
app.use('/api', healthRouter);

// Handler de erro central da API.
app.use('/api', (err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Erro interno.' });
});

const PORT = Number(process.env.PORT) || 3010;
if (require.main === module) {
  app.listen(PORT, () => {
    console.info(`[ressoa-server] licenças em http://localhost:${PORT}`);
  });
}

module.exports = app;
