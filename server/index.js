require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');

const healthRouter = require('./routers/health');
const authRouter = require('./routers/authRoutes');
const youtubeChannelRouter = require('./routers/youtubeChannelRoutes');
const youtubeVideoRouter = require('./routers/youtubeVideoRoutes');
const videoTranscriptRouter = require('./routers/videoTranscriptRoutes');
const videoClipRouter = require('./routers/videoClipRoutes');
const videoAnalysisRouter = require('./routers/videoAnalysisRoutes');
const youtubeHelperRouter = require('./routers/youtubeHelperRoutes');
const youtubePublicRouter = require('./routers/youtubePublicRoutes');
const desktopLicenseRouter = require('./routers/desktopLicenseRoutes');
const desktopAiRouter = require('./routers/desktopAiRoutes');
const autenticado = require('./middlewares/autenticado');
const tenantContext = require('./middlewares/tenantContext');

const app = express();
// Atras de proxy/CDN, informe QUANTOS saltos de proxy existem (ex.: TRUST_PROXY=1). Sem isso o
// rate limit enxerga todo mundo com o IP do proxy e um atacante bloqueia a ativacao de todos.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY || '0', 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) app.set('trust proxy', trustProxyHops);
app.use(cors());
// gzip nas respostas: JSON de transcrição/listas é texto e comprime muito (menos latência
// de download). Streams de vídeo/áudio (Content-Range) o próprio compression já ignora.
app.use(compression());
// Ressoa Desktop: ativacao por token e renovacao da licenca (publicas, com rate limit).
// Montado ANTES do parser global: corpo pequeno (16 KB), nao 5 MB.
// IA do app (transcrição, sugestão de cortes) — antes do router de licença (parser de 16 KB).
app.use('/api/desktop/ai', desktopAiRouter);
app.use('/api/desktop', desktopLicenseRouter);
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
app.use('/api/youtube', autenticado, tenantContext, videoClipRouter);
app.use('/api/youtube', autenticado, tenantContext, videoAnalysisRouter);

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
  app.listen(PORT, async () => {
    console.info(`[ressoa-app] ouvindo em http://localhost:${PORT}`);
    // Aplica migrations pendentes nos contratos ja existentes (colunas/tabelas novas).
    try {
      await require('./db/tenancy').runMigrationsForExistingTenants();
    } catch (err) {
      console.error('[ressoa-app] erro ao migrar contratos existentes:', err.message);
    }
    // Worker de transcricao cross-tenant (gated por TRANSCRIPT_WORKER_ENABLED).
    require('./scheduler').startScheduler();
  });
}

module.exports = app;
