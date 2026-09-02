const { Router } = require('express');
const controller = require('../controllers/videoAnalysisController');

// Rotas AUTENTICADAS de ANÁLISE do vídeo (Fases 12-14). Montado com autenticado +
// tenantContext (index.js), então todo handler tem req.models + req.tenantSchema.
const router = Router();

// Hub "Resultado da Análise" + geração de capítulos/ganchos (por VÍDEO = PK uuid).
router.get('/videos/:videoId/analysis', controller.resultado);
router.post('/videos/:videoId/insights/generate', controller.gerar);

module.exports = router;
