// Configuracoes de video POR-CONTRATO (Fase 8). Singleton: 1 linha por schema.
// Todas as funcoes recebem `models` (ligados ao schema do contrato via req.models).

// Busca a linha de config do contrato; cria uma vazia (sem instrucoes) se ainda nao existir.
async function getSettings(models) {
  let settings = await models.VideoSettings.findOne();
  if (!settings) {
    settings = await models.VideoSettings.create({ analysisInstructions: null });
  }
  return settings;
}

// Atualiza o padrao de instrucoes de analise do contrato. Trim + string vazia -> null.
async function updateSettings(models, { analysisInstructions } = {}) {
  const settings = await getSettings(models);
  if (analysisInstructions !== undefined) {
    const value = typeof analysisInstructions === 'string' ? analysisInstructions.trim() : '';
    settings.analysisInstructions = value || null;
  }
  await settings.save();
  return settings;
}

// Resolve as instrucoes efetivas para um video: override do video > padrao do contrato.
// Retorna null se nenhum estiver definido (o videoSummaryService usa seu default).
async function resolveInstructions(models, video) {
  const override = video && typeof video.analysisInstructionsOverride === 'string'
    ? video.analysisInstructionsOverride.trim()
    : '';
  if (override) return override;

  const settings = await getSettings(models);
  const tenantDefault = settings.analysisInstructions ? settings.analysisInstructions.trim() : '';
  return tenantDefault || null;
}

module.exports = {
  getSettings,
  updateSettings,
  resolveInstructions,
};
