const llmJson = require('./llmJsonService');
const videoSettings = require('./videoSettingsService');
const clipStyle = require('./videoClipStyleService');

// ───────────────────────── MOTION GRAPHICS (Fase 22) ─────────────────────────
// Elementos gráficos animados (Remotion) sobre o Reels: tarjas (lower-third), chips de
// palavra-chave e barra de progresso. Persistido em VideoClip.captionPlan.motion (JSONB),
// ao lado de tracks (edição) e emphasis (palavras de destaque). O diretor de IA sugere os
// elementos a partir do tema/ganchos/emoções do recorte.

const TYPES = ['lowerThird', 'keywordChip', 'quoteCard', 'verseCard', 'progressBar'];
const POSITIONS = ['inferior', 'superior'];
const ANIMS = ['deslizar', 'pop', 'fade', 'typewriter', 'cair'];
const BG_STYLES = ['solid', 'glass', 'gradient', 'none'];
const DEFAULT_COLOR = '#7635DE';
const MAX_ELEMENTS = 10;

function normFont(f) {
  return String(f || '').replace(/[{}\\]/g, '').trim().slice(0, 40);
}
// Aplica as configurações comuns (aparência/animação) a um elemento normalizado. Só grava o
// que foi informado (o Remotion usa defaults por tipo quando ausente).
function applyConfig(base, it) {
  if (ANIMS.includes(it.anim)) base.anim = it.anim;
  if (Number.isFinite(Number(it.scale))) base.scale = clamp(Number(it.scale), 0.6, 2.2);
  const ff = normFont(it.fontFamily);
  if (ff) base.fontFamily = ff;
  if (typeof it.uppercase === 'boolean') base.uppercase = it.uppercase;
  if (BG_STYLES.includes(it.bgStyle)) base.bgStyle = it.bgStyle;
  if (Number.isFinite(Number(it.radius))) base.radius = Math.round(clamp(Number(it.radius), 0, 60));
  if (typeof it.shadow === 'boolean') base.shadow = it.shadow;
  if (Number.isFinite(Number(it.opacity))) base.opacity = clamp(Number(it.opacity), 0, 1);
  if (it.persistent) base.persistent = true;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}
function isHex(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim());
}
function clean(str, max) {
  return String(str || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
    .slice(0, max);
}

// Cor de acento dos elementos (a única salva ou o padrão da marca).
function currentColor(clip) {
  const cp = clip && clip.captionPlan;
  const c = cp && (cp.motionColor || cp.emphasisColor);
  return isHex(c) ? c : DEFAULT_COLOR;
}

// Normaliza a lista de elementos (do usuário ou da IA), dentro da janela do recorte.
function normalizeMotion(rawItems, {
  clipStart, clipEnd, color,
}) {
  const globalColor = isHex(color) ? color.trim().toUpperCase() : DEFAULT_COLOR;
  const out = [];
  for (const it of Array.isArray(rawItems) ? rawItems : []) {
    const type = TYPES.includes(it && it.type) ? it.type : null;
    if (!type) continue;
    let s = clamp(Number(it.start), clipStart, clipEnd);
    let e = clamp(Number(it.end), clipStart, clipEnd);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (e <= s) e = Math.min(clipEnd, s + 2.5);
    // persistente (@handle/barra o vídeo todo): cobre o recorte inteiro.
    if (it.persistent) { s = clipStart; e = clipEnd; }
    const base = {
      type,
      start: Math.round(s * 1000) / 1000,
      end: Math.round(e * 1000) / 1000,
      color: isHex(it.color) ? it.color.trim().toUpperCase() : globalColor,
    };
    applyConfig(base, it);
    if (type === 'lowerThird') {
      base.title = clean(it.title, 42);
      base.subtitle = clean(it.subtitle, 52);
      base.position = POSITIONS.includes(it.position) ? it.position : 'inferior';
      if (!base.title) continue;
    } else if (type === 'keywordChip') {
      base.text = clean(it.text, 24);
      base.x = clamp(Number(it.x), 0.06, 0.94) || 0.5;
      base.y = clamp(Number(it.y), 0.06, 0.94) || 0.2;
      if (!base.text) continue;
    } else if (type === 'quoteCard') {
      base.text = clean(it.text, 160);
      base.title = clean(it.title, 40);
      if (!base.text) continue;
    } else if (type === 'verseCard') {
      base.text = clean(it.text, 240);
      base.reference = clean(it.reference, 40);
      if (!base.text) continue;
    } else if (type === 'progressBar') {
      base.position = POSITIONS.includes(it.position) ? it.position : 'inferior';
      base.start = clipStart; // barra cobre o recorte inteiro
      base.end = clipEnd;
    }
    out.push(base);
    if (out.length >= MAX_ELEMENTS) break;
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

async function persist(clip, elements, color) {
  const prev = clip.captionPlan && typeof clip.captionPlan === 'object' ? clip.captionPlan : {};
  const next = { ...prev };
  if (elements && elements.length) next.motion = elements; else delete next.motion;
  if (isHex(color)) next.motionColor = color.trim().toUpperCase();
  const hasContent = (next.tracks && next.tracks.length)
    || (next.emphasis && next.emphasis.length)
    || (next.motion && next.motion.length);
  await clip.update({ captionPlan: hasContent ? next : null });
  return next;
}

// ───────────────────────── Diretor de IA ─────────────────────────

const TOOL = {
  name: 'salvar_motion_graphics',
  description: 'Escolhe elementos gráficos animados (tarjas, chips de palavra-chave, barra de progresso) para o Reels.',
  input_schema: {
    type: 'object',
    properties: {
      accentColor: { type: 'string', description: 'UMA cor #RRGGBB para os elementos (harmonia com o conteúdo).' },
      progressBar: { type: 'boolean', description: 'Se deve incluir uma barra de progresso fina no rodapé (recomendado para prender atenção).' },
      elements: {
        type: 'array',
        description: 'Poucos elementos (2 a 5), bem colocados no tempo. Não poluir a tela.',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['lowerThird', 'keywordChip', 'quoteCard'], description: 'lowerThird = tarja com título/subtítulo (tema/momento). keywordChip = pílula com UMA palavra-chave que salta. quoteCard = card central com uma CITAÇÃO/frase de impacto (a melhor frase do trecho).' },
            atSeconds: { type: 'number', description: 'Segundo ABSOLUTO em que aparece.' },
            durationSeconds: { type: 'number', description: 'Quantos segundos fica na tela (2 a 4).' },
            title: { type: 'string', description: 'lowerThird: título curto (tema/gancho). quoteCard: rótulo curto opcional (ex.: autor/tema).' },
            subtitle: { type: 'string', description: 'lowerThird: subtítulo opcional (contexto curto).' },
            text: { type: 'string', description: 'keywordChip: a palavra-chave (1 palavra). quoteCard: a frase/citação (curta e forte).' },
            position: { type: 'string', enum: ['inferior', 'superior'], description: 'lowerThird: onde a tarja aparece.' },
          },
          required: ['type', 'atSeconds', 'durationSeconds'],
        },
      },
    },
    required: ['accentColor', 'elements'],
  },
};

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function buildSystem(instructions) {
  const domain = (instructions && instructions.trim()) ? instructions.trim() : 'Conteúdo geral.';
  return `Você é um MOTION DESIGNER de Reels/Shorts. Escolha POUCOS elementos gráficos que valorizam o corte sem poluir: tarjas (lower-third) com o tema/momento e chips de palavra-chave que saltam em pontos fortes.

CONTEXTO:
${domain}

REGRAS:
- 2 a 5 elementos no total. Nada de encher a tela.
- Uma tarja (lowerThird) no começo com o TEMA/gancho do trecho costuma funcionar. Subtítulo curto e opcional.
- 1 a 3 chips (keywordChip) em palavras de MAIOR carga (substantivos/verbos fortes), no momento em que são ditas.
- accentColor: uma cor só, que combine com o tom.
- Tempos dentro do recorte; durationSeconds entre 2 e 4.
- progressBar: recomende true (barra fina no rodapé prende atenção), a menos que o estilo peça algo mais limpo.

Responda APENAS com JSON: {"accentColor","progressBar",boolean,"elements":[{type,atSeconds,durationSeconds,title,subtitle,text,position}]}`;
}

function buildUser(segments, {
  title, clipStart, clipEnd, hooks, emotions,
}) {
  const lines = segments.map((s) => `[${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  const inWin = (a, b) => Number(b) > clipStart && Number(a) < clipEnd;
  let extra = '';
  if (Array.isArray(hooks) && hooks.length) {
    const hs = hooks.filter((h) => inWin(h.startSeconds, h.endSeconds)).map((h) => `${fmt(h.startSeconds)} ${h.type || 'gancho'}: ${h.text || ''}`);
    if (hs.length) extra += `\n\nGanchos:\n${hs.join('\n')}`;
  }
  if (Array.isArray(emotions) && emotions.length) {
    const es = emotions.filter((e) => inWin(e.startSeconds, e.endSeconds)).map((e) => `${fmt(e.startSeconds)} ${e.emotion}${e.theme ? ` (${e.theme})` : ''}`);
    if (es.length) extra += `\n\nEmoções:\n${es.join('\n')}`;
  }
  return `Recorte: ${title || '(sem título)'} — de ${clipStart.toFixed(1)}s a ${clipEnd.toFixed(1)}s.${extra}\n\nFalas:\n${lines.join('\n')}`;
}

function mapItems(rawItems, { clipStart, clipEnd }) {
  return (Array.isArray(rawItems) ? rawItems : []).map((it) => {
    const at = clamp(Number(it.atSeconds), clipStart, clipEnd);
    const durS = clamp(Number(it.durationSeconds) || 3, 1.5, 6);
    return {
      type: it.type,
      start: at,
      end: Math.min(clipEnd, at + durS),
      title: it.title,
      subtitle: it.subtitle,
      text: it.text,
      position: it.position,
    };
  });
}

async function loadClip(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  const clipStart = Number(clip.startSeconds) || 0;
  const clipEnd = Number(clip.endSeconds) || (clipStart + 1);
  const allSegs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const segments = allSegs.filter((s) => Number(s.end) > clipStart && Number(s.start) < clipEnd);
  return {
    clip, transcript, clipStart, clipEnd, segments,
  };
}

// Gera (e salva) os elementos de motion via IA. Retorna { elements, color, provider }.
async function generateMotion(models, clipId) {
  const {
    clip, transcript, clipStart, clipEnd, segments,
  } = await loadClip(models, clipId);
  if (!segments.length) throw new Error('Recorte sem falas com tempo. Rode a transcrição antes.');
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  const hooks = transcript && Array.isArray(transcript.hooks) ? transcript.hooks : [];
  const emotions = transcript && Array.isArray(transcript.emotions) ? transcript.emotions : [];
  const instructions = video ? await videoSettings.resolveInstructions(models, video) : null;

  const system = buildSystem(instructions);
  const user = buildUser(segments, {
    title: clip.title || (video && video.title), clipStart, clipEnd, hooks, emotions,
  });
  const { parsed, provider } = await llmJson.generateJson({
    system, user, tool: TOOL, maxTokens: 1536,
  });

  const color = isHex(parsed.accentColor) ? parsed.accentColor : currentColor(clip);
  const raw = mapItems(parsed.elements, { clipStart, clipEnd });
  if (parsed.progressBar !== false) {
    raw.push({
      type: 'progressBar', start: clipStart, end: clipEnd, position: 'inferior',
    });
  }
  const elements = normalizeMotion(raw, { clipStart, clipEnd, color });
  if (!elements.length) throw new Error('A IA não retornou elementos válidos. Tente novamente.');

  await persist(clip, elements, color);
  return { elements, color, provider };
}

// Salva os elementos editados (ou limpa). `rawItems` com tempos absolutos; `color` = acento.
async function setMotion(models, clipId, rawItems, color) {
  const { clip, clipStart, clipEnd } = await loadClip(models, clipId);
  const useColor = isHex(color) ? color : currentColor(clip);
  const elements = normalizeMotion(rawItems, { clipStart, clipEnd, color: useColor });
  const next = await persist(clip, elements, useColor);
  return { elements: (next && next.motion) || [], color: useColor };
}

module.exports = {
  TYPES,
  POSITIONS,
  DEFAULT_COLOR,
  normalizeMotion,
  generateMotion,
  setMotion,
};
