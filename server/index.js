require('dotenv').config();
const express = require('express');
const cors = require('cors');

const healthRouter = require('./routers/health');
const authRouter = require('./routers/authRoutes');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Rotas
app.use('/api', healthRouter);
app.use('/api', authRouter);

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
  app.listen(PORT, () => console.info(`[ressoa-app] ouvindo em http://localhost:${PORT}`));
}

module.exports = app;
