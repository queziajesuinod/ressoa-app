// Configuracoes de video POR-CONTRATO (Fase 8 + Regras de producao Fase 27).
// Singleton: 1 linha por schema. Todas as funcoes recebem `models` (ligados ao schema).

// ───────────────────────── REGRAS DE PRODUCAO (Fase 27) ─────────────────────────
// Controlam COMO o pipeline automatico cria os recortes: estilo padrao, elementos on/off,
// duracao/quantidade. null nos campos de estilo = "deixa a IA decidir".
const FONTS = ['Montserrat', 'Anton', 'Bebas Neue', 'Oswald', 'Poppins', 'Archivo Black', 'Impact', 'Arial Black'];
const POSITIONS = ['superior', 'centro', 'inferior'];
const DENSITIES = ['low', 'medium', 'high'];

const DEFAULT_RULES = {
  clips: { count: 5, minSeconds: 15, maxSeconds: 60 },
  style: {
    lockStyle: false, // true = nao roda a IA de estilo (usa so os fixos + defaults)
    fontFamily: null, // null = IA decide
    color: null,
    position: null,
    maxLines: null, // 1 | 2 | null (null = IA decide)
    captionEngine: null,
    textBehindSubject: null, // null = IA/deixa como esta
    background: null, // { enabled, color, opacity } | null
  },
  elements: {
    dynamicCaption: true, // trechos de legenda com estilo (edicao dinamica)
    emphasis: true,
    emphasisDensity: 'medium',
    motion: false, // tarjas/chips — desligado por padrao (evita poluicao)
    cover: true, // capa automatica
  },
};

const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const isHex = (s) => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.trim());
const orNull = (val, ok) => (ok ? val : null);

// Normaliza (e faz merge sobre os defaults) um objeto de regras vindo do banco/cliente.
function normalizeRules(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {};
  const c = r.clips || {};
  const s = r.style || {};
  const e = r.elements || {};
  const bg = (s.background && typeof s.background === 'object') ? s.background : null;
  return {
    clips: {
      count: clampInt(c.count, 1, 10, DEFAULT_RULES.clips.count),
      minSeconds: clampInt(c.minSeconds, 5, 180, DEFAULT_RULES.clips.minSeconds),
      maxSeconds: clampInt(c.maxSeconds, 8, 180, DEFAULT_RULES.clips.maxSeconds),
    },
    style: {
      lockStyle: !!s.lockStyle,
      fontFamily: orNull(String(s.fontFamily || '').trim(), FONTS.includes(String(s.fontFamily || '').trim())),
      color: orNull(String(s.color || '').trim().toUpperCase(), isHex(s.color)),
      position: orNull(s.position, POSITIONS.includes(s.position)),
      maxLines: [1, 2].includes(Number(s.maxLines)) ? Number(s.maxLines) : null,
      captionEngine: ['libass', 'remotion'].includes(s.captionEngine) ? s.captionEngine : null,
      textBehindSubject: typeof s.textBehindSubject === 'boolean' ? s.textBehindSubject : null,
      background: bg ? {
        enabled: typeof bg.enabled === 'boolean' ? bg.enabled : true,
        color: isHex(bg.color) ? bg.color.trim().toUpperCase() : '#000000',
        opacity: (Number.isFinite(Number(bg.opacity)) ? Math.min(1, Math.max(0, Number(bg.opacity))) : 0.55),
      } : null,
    },
    elements: {
      dynamicCaption: typeof e.dynamicCaption === 'boolean' ? e.dynamicCaption : DEFAULT_RULES.elements.dynamicCaption,
      emphasis: typeof e.emphasis === 'boolean' ? e.emphasis : DEFAULT_RULES.elements.emphasis,
      emphasisDensity: DENSITIES.includes(e.emphasisDensity) ? e.emphasisDensity : DEFAULT_RULES.elements.emphasisDensity,
      motion: typeof e.motion === 'boolean' ? e.motion : DEFAULT_RULES.elements.motion,
      cover: typeof e.cover === 'boolean' ? e.cover : DEFAULT_RULES.elements.cover,
    },
  };
}

// Busca a linha de config do contrato; cria uma vazia (sem instrucoes) se ainda nao existir.
async function getSettings(models) {
  let settings = await models.VideoSettings.findOne();
  if (!settings) {
    settings = await models.VideoSettings.create({ analysisInstructions: null });
  }
  return settings;
}

// Atualiza o padrao de instrucoes de analise + regras de producao do contrato.
async function updateSettings(models, { analysisInstructions, productionRules } = {}) {
  const settings = await getSettings(models);
  if (analysisInstructions !== undefined) {
    const value = typeof analysisInstructions === 'string' ? analysisInstructions.trim() : '';
    settings.analysisInstructions = value || null;
  }
  if (productionRules !== undefined) {
    settings.productionRules = productionRules ? normalizeRules(productionRules) : null;
  }
  await settings.save();
  return settings;
}

// Regras EFETIVAS para um video: default do codigo <- padrao do contrato <- override do video
// <- override pontual do request. Cada override é um objeto PARCIAL (só os campos que muda).
async function resolveProductionRules(models, video, extraOverride) {
  const settings = await getSettings(models);
  let base = normalizeRules(settings.productionRules || DEFAULT_RULES);
  const apply = (over) => {
    if (!over || typeof over !== 'object') return;
    base = normalizeRules({
      clips: { ...base.clips, ...(over.clips || {}) },
      style: { ...base.style, ...(over.style || {}) },
      elements: { ...base.elements, ...(over.elements || {}) },
    });
  };
  apply(video && video.productionRulesOverride);
  apply(extraOverride);
  return base;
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
  resolveProductionRules,
  normalizeRules,
  DEFAULT_RULES,
};
