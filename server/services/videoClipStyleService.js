const llmJson = require('./llmJsonService');
const videoSettings = require('./videoSettingsService');

// Estilo/plano de arte do RECORTE (Fase 10). O plano fica em VideoClip.stylePlan (JSONB)
// e descreve como a legenda e o enquadramento 9:16 do Reels devem ficar. O render em si
// (queima da legenda + montagem) vive no videoLayoutService (preview) e na Fase 11.

const LAYOUTS = ['cheio', 'slide', 'empilhado', 'foco-orador', 'dinamico'];
const POSITIONS = ['superior', 'centro', 'inferior'];
const WEIGHTS = ['normal', 'bold'];
// Animações da legenda: nenhuma/fade (bloco); palavra/pop/bounce/slide (palavra-a-palavra);
// karaoke (linha inteira com preenchimento conforme a fala).
const ANIMATIONS = ['nenhuma', 'fade', 'palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'];

const DEFAULT_STYLE = {
  layout: 'cheio',
  caption: {
    fontFamily: 'Montserrat',
    fontSize: 64,
    color: '#FFFFFF',
    weight: 'bold',
    position: 'inferior',
    uppercase: false,
    animation: 'nenhuma',
    // Tamanho da palavra ATIVA nas animações palavra-a-palavra (1 = igual; 1.3 = 30% maior).
    wordScale: 1.15,
    // Quebra de linha: no máximo maxLines linhas; maxCharsPerLine = 0 -> automático pela fonte.
    maxLines: 2,
    maxCharsPerLine: 0,
    background: { enabled: true, color: '#000000', opacity: 0.55 },
    // Palavras de destaque: as palavras da lista ganham cor/fonte/tamanho próprios.
    // fontFamily vazio = mesma fonte da legenda. fontScale = multiplicador do tamanho.
    // breakLine = a palavra de destaque fica sozinha na própria linha.
    highlight: {
      enabled: false, color: '#FFE14D', fontFamily: '', fontScale: 1, breakLine: false, words: [],
    },
  },
  // Recortes do frame-fonte (frações 0..1). null = padrão do layout.
  speakerCrop: null, // onde está o orador/webcam (usado em empilhado/foco-orador)
  slideCrop: null, // área principal/slide (usado em empilhado)
  // Áudio: enhance = reduzir ruído + normalizar volume no render/prévia.
  audio: { enhance: false },
  // Motor da legenda no render deste recorte: 'libass' | 'remotion' | null (usa o padrão do .env).
  captionEngine: null,
  // Texto ATRÁS do sujeito: matting da pessoa (RVM) + composição em 3 camadas no render.
  textBehindSubject: false,
};

// Padrões de recorte quando o usuário ainda não ajustou (chutes p/ vídeo slide+webcam).
const DEFAULT_SPEAKER_CROP = {
  x: 0.66, y: 0.62, w: 0.34, h: 0.38,
};
const DEFAULT_SLIDE_CROP = {
  x: 0, y: 0, w: 1, h: 1,
};

function clampNum(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(Math.max(v, min), max);
}

function isHex(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim());
}

function normHex(c, fallback) {
  return isHex(c) ? c.trim().toUpperCase() : fallback;
}

function oneOf(v, list, fallback) {
  return list.includes(v) ? v : fallback;
}

// Lista de palavras (destaque): limpa chaves/barras, corta tamanho, remove duplicadas
// (case-insensitive) preservando a grafia original. Teto de 20 palavras.
function normWordList(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const w of arr) {
    const s = String(w || '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const key = s.toLowerCase();
    if (s && !seen.has(key)) { seen.add(key); out.push(s); }
    if (out.length >= 20) break;
  }
  return out;
}

function normHighlight(raw, d) {
  const h = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof h.enabled === 'boolean' ? h.enabled : d.enabled,
    color: normHex(h.color, d.color),
    fontFamily: typeof h.fontFamily === 'string' && h.fontFamily.trim() ? h.fontFamily.trim().slice(0, 60) : '',
    fontScale: clampNum(h.fontScale, 0.5, 2.5, d.fontScale),
    breakLine: typeof h.breakLine === 'boolean' ? h.breakLine : d.breakLine,
    words: normWordList(h.words),
  };
}

function normCrop(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = clampNum(raw.x, 0, 1, null);
  const y = clampNum(raw.y, 0, 1, null);
  const w = clampNum(raw.w, 0.01, 1, null);
  const h = clampNum(raw.h, 0.01, 1, null);
  if ([x, y, w, h].some((n) => n === null)) return null;
  // Garante que o recorte não estoure a borda.
  return {
    x: Math.min(x, 1 - 0.01),
    y: Math.min(y, 1 - 0.01),
    w: Math.min(w, 1 - x),
    h: Math.min(h, 1 - y),
  };
}

// Normaliza/valida um plano cru (vindo do usuário ou da IA) contra os defaults.
function normalizeStyle(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const cap = r.caption && typeof r.caption === 'object' ? r.caption : {};
  const bg = cap.background && typeof cap.background === 'object' ? cap.background : {};
  const d = DEFAULT_STYLE;
  return {
    layout: oneOf(r.layout, LAYOUTS, d.layout),
    caption: {
      fontFamily: typeof cap.fontFamily === 'string' && cap.fontFamily.trim()
        ? cap.fontFamily.trim().slice(0, 60) : d.caption.fontFamily,
      fontSize: Math.round(clampNum(cap.fontSize, 24, 160, d.caption.fontSize)),
      color: normHex(cap.color, d.caption.color),
      weight: oneOf(cap.weight, WEIGHTS, d.caption.weight),
      position: oneOf(cap.position, POSITIONS, d.caption.position),
      uppercase: typeof cap.uppercase === 'boolean' ? cap.uppercase : d.caption.uppercase,
      animation: oneOf(cap.animation, ANIMATIONS, d.caption.animation),
      wordScale: clampNum(cap.wordScale, 1, 1.8, d.caption.wordScale),
      maxLines: Math.round(clampNum(cap.maxLines, 1, 4, d.caption.maxLines)),
      maxCharsPerLine: Math.round(clampNum(cap.maxCharsPerLine, 0, 60, d.caption.maxCharsPerLine)),
      background: {
        enabled: typeof bg.enabled === 'boolean' ? bg.enabled : d.caption.background.enabled,
        color: normHex(bg.color, d.caption.background.color),
        opacity: clampNum(bg.opacity, 0, 1, d.caption.background.opacity),
      },
      highlight: normHighlight(cap.highlight, d.caption.highlight),
    },
    speakerCrop: normCrop(r.speakerCrop),
    slideCrop: normCrop(r.slideCrop),
    audio: { enhance: !!(r.audio && r.audio.enhance) },
    captionEngine: ['libass', 'remotion'].includes(r.captionEngine) ? r.captionEngine : null,
    textBehindSubject: !!r.textBehindSubject,
  };
}

// Motor efetivo da legenda: escolha do recorte (plan.captionEngine) OU o padrão do .env.
function resolveEngine(plan) {
  const p = plan && plan.captionEngine;
  if (p === 'remotion' || p === 'libass') return p;
  return String(process.env.CAPTION_ENGINE || '').toLowerCase() === 'remotion' ? 'remotion' : 'libass';
}

// Filtro FFmpeg de áudio (-af) para o plano, ou null. Enhance = passa-alta (corta grave/ruído
// de fundo) + redução de ruído (afftdn) + normalização de loudness (loudnorm).
function audioFilter(plan) {
  const p = normalizeStyle(plan);
  if (!p.audio.enhance) return null;
  return 'highpass=f=80,afftdn=nf=-25,loudnorm=I=-16:TP=-1.5:LRA=11';
}

// Plano efetivo de um clip: o salvo (normalizado) ou o default.
function getEffectiveStyle(clip) {
  return normalizeStyle(clip && clip.stylePlan ? clip.stylePlan : null);
}

// Aplica os campos FIXOS das REGRAS DE ESTILO (Fase 27) sobre um plano: cada campo não-null
// sobrescreve (fonte/cor/posição/fundo/motor/texto-atrás). Retorna plano cru (o chamador
// normaliza/salva). null nas regras = "não mexe" (IA/base decide).
function applyRules(plan, sr) {
  if (!sr) return plan;
  const cap = { ...(plan.caption || {}) };
  if (sr.fontFamily) cap.fontFamily = sr.fontFamily;
  if (sr.color) cap.color = sr.color;
  if (sr.position) cap.position = sr.position;
  if (sr.maxLines) cap.maxLines = sr.maxLines;
  if (sr.background) cap.background = { ...(cap.background || {}), ...sr.background };
  const out = { ...plan, caption: cap };
  if (sr.captionEngine) out.captionEngine = sr.captionEngine;
  if (sr.textBehindSubject !== null && sr.textBehindSubject !== undefined) out.textBehindSubject = sr.textBehindSubject;
  return out;
}

// Persiste o plano de estilo (normalizado) no clip.
async function setStyle(models, clipId, rawPlan) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  const plan = normalizeStyle(rawPlan);
  await clip.update({ stylePlan: plan });
  return clip;
}

// ───────────────────────── Sugestão por IA (diretor de arte) ─────────────────────────

const SUGGEST_TOOL = {
  name: 'salvar_estilo_legenda',
  description: 'Define o estilo visual da legenda e o enquadramento do Reels.',
  input_schema: {
    type: 'object',
    properties: {
      layout: { type: 'string', enum: LAYOUTS, description: 'cheio (preenche cortando as laterais), slide (slide inteiro sem cortar, com tarja — ideal p/ aula/palestra com slides), empilhado (slide em cima + orador embaixo), foco-orador, dinamico.' },
      fontFamily: { type: 'string', description: 'Família tipográfica que combine com o tom (ex.: Montserrat, Anton, Poppins, Bebas Neue).' },
      fontSize: { type: 'number', description: 'Tamanho da fonte (px numa tela de 1080 de largura), entre 40 e 110.' },
      color: { type: 'string', description: 'Cor do texto em hex #RRGGBB.' },
      weight: { type: 'string', enum: WEIGHTS },
      position: { type: 'string', enum: POSITIONS },
      uppercase: { type: 'boolean', description: 'Se a legenda deve ficar em CAIXA ALTA.' },
      maxLines: { type: 'number', description: 'Máximo de linhas da legenda na tela (1 a 3). Reels curtos costumam usar 1 ou 2.' },
      animation: { type: 'string', enum: ANIMATIONS, description: 'nenhuma, fade, palavra (palavra-a-palavra) ou karaoke.' },
      backgroundEnabled: { type: 'boolean', description: 'Se há caixa/tarja de fundo atrás do texto.' },
      backgroundColor: { type: 'string', description: 'Cor do fundo em hex #RRGGBB.' },
      backgroundOpacity: { type: 'number', description: 'Opacidade do fundo 0..1.' },
    },
    required: ['layout', 'fontFamily', 'fontSize', 'color', 'position', 'animation', 'backgroundEnabled'],
  },
};

function mapSuggestion(parsed) {
  return normalizeStyle({
    layout: parsed.layout,
    caption: {
      fontFamily: parsed.fontFamily,
      fontSize: parsed.fontSize,
      color: parsed.color,
      weight: parsed.weight,
      position: parsed.position,
      uppercase: parsed.uppercase,
      maxLines: parsed.maxLines,
      animation: parsed.animation,
      background: {
        enabled: parsed.backgroundEnabled,
        color: parsed.backgroundColor,
        opacity: parsed.backgroundOpacity,
      },
    },
  });
}

function buildSuggestPrompt(instructions, clip) {
  const domain = (instructions && instructions.trim())
    ? instructions.trim()
    : 'Conteúdo geral.';
  return {
    system: `Você é um diretor de arte de vídeos verticais (Reels/Shorts). Escolha um estilo de legenda e enquadramento que combine com o conteúdo e maximize retenção.

CONTEXTO DO CONTEÚDO:
${domain}

DIRETRIZES:
- Legenda legível em celular: alto contraste, boa hierarquia. Prefira caixa de fundo semitransparente quando o vídeo tiver fundo claro/variado.
- Escolha "empilhado" quando o conteúdo tiver slides + uma pessoa falando visível (aula/palestra/defesa). "slide" quando o importante é o slide inteiro sem cortar nada (mostra tudo, com tarja em cima/baixo). "foco-orador" quando a fala/pessoa domina. "cheio" só quando um único plano já preenche bem a vertical sem perder o essencial nas laterais.
- Cores em hex #RRGGBB. Fonte compatível com o tom (impactante para chamadas, mais sóbria para conteúdo formal).
- Responda APENAS com um objeto JSON com as chaves do schema.`,
    user: `Título do vídeo: ${clip.video ? clip.video.title : '(desconhecido)'}
Legenda/frase do recorte: ${clip.caption || clip.title || '(sem legenda)'}
Duração do recorte: ${Math.round(Number(clip.endSeconds) - Number(clip.startSeconds))}s`,
  };
}

// Sugere um plano de estilo via IA (não persiste; o usuário revisa e salva).
async function suggestStyle(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');

  const instructions = clip.video ? await videoSettings.resolveInstructions(models, clip.video) : null;
  const { system, user } = buildSuggestPrompt(instructions, clip);
  const { parsed } = await llmJson.generateJson({
    system, user, tool: SUGGEST_TOOL, maxTokens: 1024,
  });
  return mapSuggestion(parsed);
}

// ───────────────────── Sugestão de palavras de destaque (heurística) ─────────────────────

// Stopwords PT (curtas/estruturais) que não valem como destaque.
const STOPWORDS = new Set((
  'a o e de da do das dos que em um uma para por com sem no na nos nas se ao aos à às os as '
  + 'é são foi era ser sendo seu sua seus suas isso este esta esse essa aquele aquela mais menos '
  + 'muito pouco como quando onde qual quais porque então já não sim te lhe me te nos vos eu tu ele '
  + 'ela nós vós eles elas mas ou pra pro num numa dele dela deles delas até sobre entre também tem '
  + 'ter tinha vai vou está estão estava foram cada todo toda todos todas coisa coisas aqui ali lá'
).split(/\s+/).filter(Boolean));

// Extrai até `limit` palavras candidatas de um texto: ignora stopwords e curtas,
// ordena por frequência e tamanho, preservando a grafia original da 1ª ocorrência.
function suggestHighlightWords(text, limit = 10) {
  const counts = new Map();
  const display = new Map();
  for (const raw of String(text || '').split(/\s+/)) {
    const clean = raw.replace(/[^\p{L}\p{N}-]/gu, '');
    if (clean.replace(/-/g, '').length < 4) continue;
    const key = clean.toLowerCase();
    if (STOPWORDS.has(key)) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!display.has(key)) display.set(key, clean);
  }
  return [...counts.entries()]
    .sort((x, y) => (y[1] - x[1]) || (display.get(y[0]).length - display.get(x[0]).length))
    .slice(0, limit)
    .map(([k]) => display.get(k));
}

// Extrai FRASES candidatas (n-gramas de 2 a 4 palavras) dentro de cada trecho (corta em
// pontuação p/ não cruzar frases). Exige que a 1ª e a última palavra não sejam stopwords.
function suggestHighlightPhrases(text, limit = 6) {
  const counts = new Map();
  const display = new Map();
  for (const seg of String(text || '').split(/[.,;:!?()"\n]+/)) {
    const toks = seg.trim().split(/\s+/).filter(Boolean);
    for (let n = 2; n <= 4; n += 1) {
      for (let i = 0; i + n <= toks.length; i += 1) {
        const gram = toks.slice(i, i + n);
        const first = gram[0].replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
        const last = gram[n - 1].replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
        if (first.length < 3 || last.length < 3) continue;
        if (STOPWORDS.has(first) || STOPWORDS.has(last)) continue;
        const disp = gram.join(' ').replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim();
        const key = disp.toLowerCase();
        if (!key || key.length > 40) continue;
        counts.set(key, (counts.get(key) || 0) + 1);
        if (!display.has(key)) display.set(key, disp);
      }
    }
  }
  return [...counts.entries()]
    .sort((x, y) => (y[1] - x[1]) || (x[0].split(' ').length - y[0].split(' ').length))
    .slice(0, limit)
    .map(([k]) => display.get(k));
}

// Junta o texto relevante do recorte (legenda + título + fala real na janela) e sugere
// palavras de destaque. Usado pelo endpoint GET /clips/:id/highlight-suggestions.
async function suggestHighlights(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  const parts = [clip.caption || '', clip.title || ''];
  const video = await models.YoutubeVideo.findByPk(clip.youtubeVideoId, {
    include: [{ model: models.VideoTranscript, as: 'transcript' }],
  });
  const transcript = video && video.transcript;
  const segments = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const s = Number(clip.startSeconds);
  const e = Number(clip.endSeconds);
  for (const seg of segments) {
    const ss = Number(seg.start);
    const se = Number(seg.end);
    if (Number.isFinite(ss) && Number.isFinite(se) && se > s && ss < e) parts.push(seg.text || '');
  }
  const text = parts.join(' ');
  // Frases primeiro (mais impactantes), depois palavras soltas; sem duplicar.
  const phrases = suggestHighlightPhrases(text);
  const wordsList = suggestHighlightWords(text);
  const seen = new Set(phrases.map((p) => p.toLowerCase()));
  const merged = [...phrases];
  for (const w of wordsList) { if (!seen.has(w.toLowerCase())) { seen.add(w.toLowerCase()); merged.push(w); } }
  return merged;
}

module.exports = {
  DEFAULT_STYLE,
  DEFAULT_SPEAKER_CROP,
  DEFAULT_SLIDE_CROP,
  suggestHighlightWords,
  suggestHighlightPhrases,
  suggestHighlights,
  LAYOUTS,
  POSITIONS,
  WEIGHTS,
  ANIMATIONS,
  normalizeStyle,
  getEffectiveStyle,
  applyRules,
  resolveEngine,
  setStyle,
  suggestStyle,
  audioFilter,
};
