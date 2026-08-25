require('dotenv').config();
const express = require('express');
const cors = require('cors');

const healthRouter = require('./routers/health');
const authRouter = require('./routers/authRoutes');
const youtubeChannelRouter = require('./routers/youtubeChannelRoutes');
const youtubeVideoRouter = require('./routers/youtubeVideoRoutes');
const videoTranscriptRouter = require('./routers/videoTranscriptRoutes');
const youtubeHelperRouter = require('./routers/youtubeHelperRoutes');
const youtubePublicRouter = require('./routers/youtubePublicRoutes');
const autenticado = require('./middlewares/autenticado');
const tenantContext = require('./middlewares/tenantContext');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Rotas
app.use('/api', healthRouter);
app.use('/api', authRouter);

// YouTube: callback publico (sem auth) + canais/videos/transcricoes tenant-scoped
app.use('/api/youtube', youtubePublicRouter);
// Helper (daemon): auth propria por token->contrato (sem JWT)
app.use('/api/helper/youtube', youtubeHelperRouter);
app.use('/api/youtube/channels', autenticado, tenantContext, youtubeChannelRouter);
app.use('/api/youtube', autenticado, tenantContext, youtubeVideoRouter);
app.use('/api/youtube', autenticado, tenantContext, videoTranscriptRouter);

// Handler de erro central da API (antes do frontend, so para /api/*)
app.use('/api', (err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Erro interno.' });
});

// Frontend React (Enlite): dev via webpack-hot-middleware, prod via build estatico.
// Precisa vir por ULTIMO (tem um catch-all '*' que ignora /api/).
const setupFrontend = require('./middlewares/frontendMiddleware');
setupFrontend(app, {
  outputPath: require('path').resolve(process.cwd(), 'build'),
  publicPath: '/',
});

const PORT = Number(process.env.PORT) || 3010;
if (require.main === module) {
  app.listen(PORT, () => {
    console.info(`[ressoa-app] ouvindo em http://localhost:${PORT}`);
    // Worker de transcricao cross-tenant (gated por TRANSCRIPT_WORKER_ENABLED).
    require('./scheduler').startScheduler();
  });
}

module.exports = app;
