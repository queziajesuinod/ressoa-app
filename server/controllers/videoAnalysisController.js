const videoAnalysisService = require('../services/videoAnalysisService');
const llmJson = require('../services/llmJsonService');

// Rotas AUTENTICADAS de ANÁLISE do vídeo (Fases 12-14): hub "Resultado da Análise"
// (capítulos + ganchos + contadores). autenticado + tenantContext -> req.models.

// GET /videos/:videoId/analysis — monta o hub (contadores + entregáveis).
async function resultado(req, res) {
  try {
    const data = await videoAnalysisService.getAnalysis(req.models, req.params.videoId);
    return res.status(200).json(data);
  } catch (err) {
    console.error('[videoAnalysis] resultado:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// POST /videos/:videoId/insights/generate — gera capítulos + ganchos (síncrono; spinner).
async function gerar(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para a análise.' });
    }
    const { maxChapters, maxHooks } = req.body || {};
    const result = await videoAnalysisService.generateAndSave(req.models, req.params.videoId, { maxChapters, maxHooks });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoAnalysis] gerar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

module.exports = {
  resultado,
  gerar,
};
