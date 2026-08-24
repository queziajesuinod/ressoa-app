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

// Placeholder ate a Fase 1 (auth) e Fase 2 (video) montarem seus routers.
app.get('/', (req, res) => res.json({ app: 'ressoa-app', status: 'up' }));

// Handler de erro central
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Erro interno.' });
});

const PORT = Number(process.env.PORT) || 3010;
if (require.main === module) {
  app.listen(PORT, () => console.info(`[ressoa-app] ouvindo em http://localhost:${PORT}`));
}

module.exports = app;
