const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const fs = require('fs');
const llmJson = require('./llmJsonService');
const videoSettings = require('./videoSettingsService');
const videoLayout = require('./videoLayoutService');
const clipStyle = require('./videoClipStyleService');
const ffmpeg = require('./ffmpegService');
const face = require('./faceDetectionService');

// ─────────────────────────── PALAVRAS DE DESTAQUE (Fase 20) ───────────────────────────
// "Kinetic emphasis words": além da legenda corrida, a IA escolhe PALAVRAS-CHAVE e as
// posiciona na tela (acima dos ombros do sujeito, ao lado, topo…) com TAMANHO grande,
// COR e ANIMAÇÃO conforme a EMOÇÃO/intenção — e cada palavra pode ficar ATRÁS ou na FRENTE
// do sujeito individualmente (o "texto atrás" deixa de ser tudo). Persistido em
// VideoClip.captionPlan.emphasis; a âncora do sujeito em captionPlan.subjectAnchor.

const ZONES = ['acima', 'esquerda', 'direita', 'topo', 'centro', 'livre'];
const ANIMS = ['cair', 'subir', 'zoom', 'pop', 'elastico', 'girar', 'deslizar', 'tremor', 'nenhuma'];
const MAX_ITEMS = 24;

// Cor + animação sugeridas por EMOÇÃO (enum ASCII do videoInsightsService). Fallback no fim.
const EMOTION_STYLE = {
  gratidao: { color: '#FFD166', anim: 'subir' },
  esperanca: { color: '#06D6A0', anim: 'subir' },
  fe: { color: '#4CC9F0', anim: 'cair' },
  amor: { color: '#FF5D8F', anim: 'pop' },
  compaixao: { color: '#B892FF', anim: 'subir' },
  alegria: { color: '#FFD23F', anim: 'pop' },
  paz: { color: '#8AC6D0', anim: 'nenhuma' },
  coragem: { color: '#FF6B35', anim: 'pop' },
  forca: { color: '#FF6B35', anim: 'pop' },
  urgencia: { color: '#FF2D2D', anim: 'tremor' },
  alerta: { color: '#FF2D2D', anim: 'tremor' },
  surpresa: { color: '#FFC300', anim: 'pop' },
  reflexao: { color: '#AEB8C4', anim: 'nenhuma' },
  tristeza: { color: '#7FA6C9', anim: 'nenhuma' },
  medo: { color: '#9D4EDD', anim: 'tremor' },
  determinacao: { color: '#FF7A00', anim: 'cair' },
};
const DEFAULT_EMOTION_STYLE = { color: '#FFE14D', anim: 'pop' };

// HARMONIA: uma ÚNICA cor para TODAS as palavras de destaque (não uma por emoção). A variação
// vem da FONTE (por palavra), tamanho, posição e animação — a cor amarra tudo visualmente.
const DEFAULT_EMPHASIS_COLOR = '#FFE14D';
// Fontes de impacto curadas p/ variar POR PALAVRA (precisam estar instaladas no servidor;
// senão o libass cai p/ a fonte padrão). '' = mesma fonte da legenda.
const EMPHASIS_FONTS = ['Anton', 'Bebas Neue', 'Oswald', 'Montserrat', 'Poppins', 'Archivo Black', 'Impact', 'Arial Black'];

// Âncora padrão do sujeito (frações do canvas 9:16) quando não há detecção: cabeça no
// terço superior, ombros por volta da metade — típico de talking-head vertical.
const FALLBACK_ANCHOR = {
  cx: 0.5, headTopY: 0.18, shoulderY: 0.5, found: false,
};

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}

function isHex(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim());
}

function styleForEmotion(emotion) {
  const key = String(emotion || '').toLowerCase().trim();
  return EMOTION_STYLE[key] || DEFAULT_EMOTION_STYLE;
}

// Fonte por palavra: limpa chaves/barras, aceita só nomes curados (senão vazio = fonte da legenda).
function normFont(f) {
  const s = String(f || '').replace(/[{}\\]/g, '').trim().slice(0, 40);
  if (!s) return '';
  const hit = EMPHASIS_FONTS.find((n) => n.toLowerCase() === s.toLowerCase());
  return hit || s; // permite outras fontes instaladas, mas prioriza a grafia curada
}

// Resolve a posição (centro, frações 0..1) de um item a partir da ZONA e da âncora do sujeito.
// 'livre' mantém x,y informados (arraste manual do usuário).
function resolvePosition(zone, anchor, provided) {
  const a = anchor || FALLBACK_ANCHOR;
  const midBody = (a.headTopY + a.shoulderY) / 2;
  switch (zone) {
    case 'acima': // acima da cabeça/ombros do sujeito
      return { x: clamp(a.cx, 0.22, 0.78), y: clamp(a.headTopY - 0.05, 0.07, 0.62) };
    case 'esquerda':
      return { x: clamp(a.cx - 0.30, 0.14, 0.5), y: clamp(midBody, 0.18, 0.72) };
    case 'direita':
      return { x: clamp(a.cx + 0.30, 0.5, 0.86), y: clamp(midBody, 0.18, 0.72) };
    case 'topo':
      return { x: 0.5, y: 0.12 };
    case 'centro':
      return { x: 0.5, y: 0.46 };
    case 'livre':
    default:
      return {
        x: clamp(provided && provided.x, 0.05, 0.95) || 0.5,
        y: clamp(provided && provided.y, 0.05, 0.95) || 0.3,
      };
  }
}

// Normaliza um texto curto de destaque: sem chaves/barras (quebram tags ASS), 1–3 palavras.
function normEmphasisText(raw) {
  const t = String(raw || '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
  const words = t.split(' ').filter(Boolean).slice(0, 3);
  return words.join(' ').slice(0, 26);
}

// Normaliza a lista de itens (do usuário ou da IA) dentro da janela do recorte, resolvendo a
// posição pela zona quando não for 'livre'. `color` = cor ÚNICA de todos os destaques (harmonia).
// Retorna itens com tempos ABSOLUTOS.
function normalizeEmphasis(rawItems, {
  clipStart, clipEnd, anchor, color,
}) {
  const globalColor = isHex(color) ? color.trim().toUpperCase() : DEFAULT_EMPHASIS_COLOR;
  const out = [];
  for (const it of Array.isArray(rawItems) ? rawItems : []) {
    const text = normEmphasisText(it && it.text);
    if (!text) continue;
    let s = clamp(Number(it.start), clipStart, clipEnd);
    let e = clamp(Number(it.end), clipStart, clipEnd);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (e <= s) e = Math.min(clipEnd, s + 1.2);
    if (e - s < 0.4) e = Math.min(clipEnd, s + 0.4);
    const zone = ZONES.includes(it.zone) ? it.zone : 'acima';
    const emo = styleForEmotion(it.emotion);
    const pos = resolvePosition(zone, anchor, { x: Number(it.x), y: Number(it.y) });
    out.push({
      text,
      start: Math.round(s * 1000) / 1000,
      end: Math.round(e * 1000) / 1000,
      zone,
      x: Math.round(pos.x * 1000) / 1000,
      y: Math.round(pos.y * 1000) / 1000,
      scale: clamp(Number(it.scale) || 1.8, 1.2, 5),
      fontFamily: normFont(it.fontFamily),
      color: globalColor, // cor ÚNICA p/ todas (harmonia)
      animation: ANIMS.includes(it.animation) ? it.animation : emo.anim,
      behind: !!it.behind,
      emotion: it.emotion ? String(it.emotion).toLowerCase().slice(0, 24) : null,
    });
    if (out.length >= MAX_ITEMS) break;
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

// ───────────────────── Âncora do sujeito (rosto/ombros no 9:16 composto) ─────────────────────

// Renderiza uma amostra curta do recorte JÁ COMPOSTO em 9:16 (layout) e detecta o rosto ali —
// assim a posição sai direto no espaço de SAÍDA (o que o render/preview usam). Fallback central
// quando não há vídeo-fonte, Python/OpenCV ou rosto. faceH ~ altura do rosto (frações).
async function computeSubjectAnchor(models, clip, plan) {
  try {
    const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
    if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) return { ...FALLBACK_ANCHOR };
    const start = Math.max(0, Number(clip.startSeconds) || 0);
    const end = Number(clip.endSeconds) || (start + 1);
    const dur = Math.min(6, Math.max(0.5, end - start));
    const { filter } = videoLayout.buildLayoutFilter(plan);

    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-anchor-'));
    const base = path.join(dir, 'base.mp4');
    try {
      // meia-resolução (540x960) e fps baixo: barato; frações preservadas.
      await ffmpeg.runFfmpeg([
        '-y', '-ss', String(start), '-i', video.videoPath, '-t', String(dur),
        '-filter_complex', `${filter};[v]scale=540:960,fps=8[vs]`, '-map', '[vs]', '-an',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', base,
      ]);
      const res = await face.runDetect(base, 0, dur, 10);
      if (!res || !res.found || !res.box) return { ...FALLBACK_ANCHOR };
      const b = res.box;
      const cx = clamp(b.x + b.w / 2, 0, 1);
      const headTopY = clamp(b.y, 0, 1);
      // ombros ~ um pouco abaixo do queixo (altura do rosto * ~1.6 a partir do topo).
      const shoulderY = clamp(b.y + b.h * 1.6, 0, 1);
      return {
        cx, headTopY, shoulderY, faceH: b.h, found: true,
      };
    } finally {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  } catch (_) {
    return { ...FALLBACK_ANCHOR };
  }
}

// ───────────────────────── Snap ao tempo REAL das palavras ─────────────────────────

function normWord(w) {
  return String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

// Casa o texto de destaque (1–3 palavras) com a sequência de `words` do Whisper mais próxima
// do tempo sugerido pela IA. Retorna {start,end} absolutos ou null (mantém o palpite da IA).
function matchPhraseTiming(words, text, approx, clipStart, clipEnd) {
  if (!Array.isArray(words) || !words.length) return null;
  const seq = normEmphasisText(text).split(' ').map(normWord).filter(Boolean);
  if (!seq.length) return null;
  const nw = words.map((w) => normWord(w.word));
  let best = null;
  for (let i = 0; i + seq.length <= words.length; i += 1) {
    let ok = true;
    for (let k = 0; k < seq.length; k += 1) { if (nw[i + k] !== seq[k]) { ok = false; break; } }
    if (!ok) continue;
    const s = Number(words[i].start);
    const e = Number(words[i + seq.length - 1].end);
    if (!(Number.isFinite(s) && Number.isFinite(e))) continue;
    if (!(e > clipStart && s < clipEnd)) continue;
    const dist = Math.abs(s - approx);
    if (!best || dist < best.dist) best = { start: s, end: e, dist };
  }
  return best ? { start: best.start, end: best.end } : null;
}

// ───────────────────────── Diretor de IA das palavras de destaque ─────────────────────────

const TOOL = {
  name: 'salvar_palavras_destaque',
  description: 'Escolhe palavras-chave para aparecerem em DESTAQUE (grandes, posicionadas, animadas) ao longo do recorte, com UMA cor única e fontes variadas.',
  input_schema: {
    type: 'object',
    properties: {
      accentColor: { type: 'string', description: 'UMA cor em hex #RRGGBB usada em TODAS as palavras de destaque — escolha uma que combine com o tom do conteúdo e contraste com o vídeo (ex.: #FFE14D amarelo, #00E5FF ciano, #FF3D71 rosa). É a cor única de todos os destaques (harmonia).' },
      items: {
        type: 'array',
        description: 'Palavras/expressões de destaque (no máximo 3 palavras cada). POUCAS e certeiras: 1 a cada ~5–8s, só os momentos que merecem impacto. Nunca destaque a fala inteira.',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'A palavra ou expressão curta (1 a 3 palavras) exatamente como falada.' },
            atSeconds: { type: 'number', description: 'Segundo ABSOLUTO (no vídeo) em que a palavra é dita.' },
            emotion: { type: 'string', description: 'Emoção/intenção do momento (ex.: gratidao, esperanca, fe, amor, urgencia, coragem, reflexao, alegria).' },
            zone: { type: 'string', enum: ['acima', 'esquerda', 'direita', 'topo', 'centro'], description: 'Onde colocar: "acima" (acima dos ombros/cabeça do sujeito, padrão), "esquerda"/"direita" (ao lado do sujeito), "topo", "centro". VARIE entre as palavras p/ dar ritmo, sem tapar o rosto.' },
            font: { type: 'string', enum: EMPHASIS_FONTS, description: 'Fonte da palavra (a cor é única; a FONTE é o que varia). Use fontes pesadas/impactantes (Anton, Bebas Neue, Oswald…) e mantenha coerência — no máximo 2–3 fontes diferentes no recorte todo.' },
            behind: { type: 'boolean', description: 'Se a palavra deve passar ATRÁS do sujeito (profundidade cinematográfica). Use com moderação, em 1–3 palavras de mais impacto.' },
            scale: { type: 'number', description: 'Tamanho relativo (1.4 a 3.5). Mais alto = mais dominante. Reserve os maiores p/ as 1–2 palavras-clímax.' },
            animation: { type: 'string', enum: ['cair', 'subir', 'zoom', 'pop', 'elastico', 'girar', 'deslizar', 'tremor', 'nenhuma'], description: 'cair (desce do alto), subir (sobe de baixo), zoom (entra gigante e assenta), pop (estica), elastico (mola/overshoot), girar (entra rodando), deslizar (da lateral), tremor (vibra — tensão/urgência), nenhuma.' },
          },
          required: ['text', 'atSeconds', 'emotion', 'zone', 'font'],
        },
      },
    },
    required: ['accentColor', 'items'],
  },
};

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const EMPH_DENSITY = {
  low: 'POUQUÍSSIMAS palavras: 1 a cada ~10–14s. Só o clímax absoluto. Menos é mais.',
  medium: 'POUCAS palavras: 1 a cada ~5–8s. Só os momentos que merecem impacto. Nunca destaque a fala inteira.',
  high: 'Ritmo intenso: 1 a cada ~3–5s, mas ainda com curadoria (nunca a fala inteira).',
};

function buildSystem(instructions, density) {
  const domain = (instructions && instructions.trim()) ? instructions.trim() : 'Conteúdo geral.';
  const dens = EMPH_DENSITY[density] || EMPH_DENSITY.medium;
  return `Você é um MOTION DESIGNER de Reels/Shorts no estilo CapCut profissional, com ótimo gosto tipográfico. Além da legenda corrida, você faz PALAVRAS-CHAVE saltarem na tela: grandes, posicionadas e animadas — algumas passando ATRÁS do sujeito para dar profundidade.

CONTEXTO DO CONTEÚDO:
${domain}

DENSIDADE DESTE CONTRATO: ${dens}

REGRA DE OURO — HARMONIA:
- UMA cor só ("accentColor") em TODAS as palavras. Nada de arco-íris. A cor amarra o visual; a variação vem da FONTE, do tamanho, da posição e da animação.
- Use no máximo 2–3 FONTES diferentes no recorte inteiro (repita-as com intenção). Fontes pesadas/impactantes.

COMO ESCOLHER (curadoria, não quantidade):
- POUCAS palavras: 1 a cada ~5–8s. Só os momentos que merecem impacto. Nunca destaque a fala inteira.
- Prefira substantivos/verbos fortes e de CARGA EMOCIONAL ("gratidão", "esperança", "transformou", "nunca desista").
- "emotion": nomeie a emoção do momento (define a animação e ajuda no ritmo).
- "zone": "acima" por padrão (acima dos ombros, sem tapar o rosto); alterne "esquerda"/"direita" p/ ritmo; "topo"/"centro" p/ viradas.
- "behind": true só em 1–3 palavras-clímax (passa atrás da pessoa). O resto na frente.
- "scale": 1.4 (apoio) a 3.5 (clímax dominante). Só 1–2 palavras no tamanho máximo.
- "animation": "cair" p/ revelações/impacto, "subir" p/ emoções que crescem, "pop" p/ energia, "tremor" p/ tensão/urgência, "nenhuma" p/ sobriedade.
- Coerência de conjunto: pense no recorte como UMA peça — mesma cor, poucas fontes, hierarquia clara (poucas palavras grandes, o resto de apoio).

Responda APENAS com JSON: {"accentColor":"#RRGGBB","items":[{"text","atSeconds","emotion","zone","font","behind","scale","animation"}]}`;
}

function buildUser(segments, {
  title, clipStart, clipEnd, emotions, hooks,
}) {
  const lines = segments.map((s) => `[${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  let extra = '';
  const inWin = (a, b) => Number(b) > clipStart && Number(a) < clipEnd;
  if (Array.isArray(emotions) && emotions.length) {
    const es = emotions.filter((e) => inWin(e.startSeconds, e.endSeconds))
      .map((e) => `${fmt(e.startSeconds)} ${e.emotion}${e.theme ? ` (${e.theme})` : ''} — intensidade ${e.intensity}`);
    if (es.length) extra += `\n\nEmoções detectadas no recorte:\n${es.join('\n')}`;
  }
  if (Array.isArray(hooks) && hooks.length) {
    const hs = hooks.filter((h) => inWin(h.startSeconds, h.endSeconds))
      .map((h) => `${fmt(h.startSeconds)} ${h.type || 'gancho'}: ${h.text || ''}`);
    if (hs.length) extra += `\n\nGanchos detectados:\n${hs.join('\n')}`;
  }
  return `Recorte: ${title || '(sem título)'} — de ${clipStart.toFixed(1)}s a ${clipEnd.toFixed(1)}s.${extra}

Falas do recorte (segundos absolutos):
${lines.join('\n')}`;
}

// Mapeia a saída da IA -> itens crus (para normalizeEmphasis), fazendo o snap ao tempo real.
function mapItems(rawItems, { words, clipStart, clipEnd }) {
  return (Array.isArray(rawItems) ? rawItems : []).map((it) => {
    const approx = Number(it.atSeconds);
    const timing = matchPhraseTiming(words, it.text, approx, clipStart, clipEnd)
      || { start: approx, end: approx + 1.4 };
    return {
      text: it.text,
      start: timing.start,
      end: timing.end,
      zone: it.zone,
      scale: it.scale,
      fontFamily: it.font,
      animation: it.animation,
      behind: it.behind,
      emotion: it.emotion,
    };
  });
}

async function loadClipContext(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  const clipStart = Number(clip.startSeconds) || 0;
  const clipEnd = Number(clip.endSeconds) || (clipStart + 1);
  const allSegs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const segments = allSegs.filter((s) => Number(s.end) > clipStart && Number(s.start) < clipEnd);
  const words = transcript && Array.isArray(transcript.words) ? transcript.words : null;
  return {
    clip, transcript, clipStart, clipEnd, segments, words,
  };
}

// Persiste os itens de emphasis (+ âncora + cor única) preservando os `tracks` da edição dinâmica.
async function persist(clip, items, anchor, color) {
  const prev = clip.captionPlan && typeof clip.captionPlan === 'object' ? clip.captionPlan : {};
  const next = { ...prev };
  if (items && items.length) next.emphasis = items; else delete next.emphasis;
  if (anchor) next.subjectAnchor = anchor;
  if (isHex(color)) next.emphasisColor = color.trim().toUpperCase();
  const hasContent = (next.tracks && next.tracks.length) || (next.emphasis && next.emphasis.length);
  await clip.update({ captionPlan: hasContent ? next : null });
  return next;
}

// Cor única atual dos destaques (salva) ou o padrão.
function currentColor(clip) {
  const c = clip && clip.captionPlan && clip.captionPlan.emphasisColor;
  return isHex(c) ? c : DEFAULT_EMPHASIS_COLOR;
}

// Gera (e salva) as palavras de destaque via IA. Retorna { items, anchor, provider }.
async function generateEmphasis(models, clipId, opts = {}) {
  const {
    clip, clipStart, clipEnd, segments, words,
  } = await loadClipContext(models, clipId);
  if (!segments.length) {
    throw new Error('Recorte sem falas com marcação de tempo. Rode a transcrição (Whisper) antes.');
  }
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  const emotions = transcript && Array.isArray(transcript.emotions) ? transcript.emotions : [];
  const hooks = transcript && Array.isArray(transcript.hooks) ? transcript.hooks : [];
  const instructions = video ? await videoSettings.resolveInstructions(models, video) : null;
  const plan = clipStyle.getEffectiveStyle(clip);

  const system = buildSystem(instructions, opts.density);
  const user = buildUser(segments, {
    title: clip.title || (video && video.title), clipStart, clipEnd, emotions, hooks,
  });
  const { parsed, provider } = await llmJson.generateJson({
    system, user, tool: TOOL, maxTokens: 2048,
  });

  const anchor = await computeSubjectAnchor(models, clip, plan);
  const color = isHex(parsed.accentColor) ? parsed.accentColor : DEFAULT_EMPHASIS_COLOR;
  const raw = mapItems(parsed.items, { words, clipStart, clipEnd });
  const items = normalizeEmphasis(raw, {
    clipStart, clipEnd, anchor, color,
  });
  if (!items.length) throw new Error('A IA não retornou palavras de destaque válidas. Tente novamente.');

  await persist(clip, items, anchor, color);
  return {
    items, anchor, color, provider,
  };
}

// Salva os itens editados pelo usuário (ou limpa). `rawItems` com tempos absolutos; `color` = cor única.
async function setEmphasis(models, clipId, rawItems, color) {
  const { clip, clipStart, clipEnd } = await loadClipContext(models, clipId);
  const anchor = (clip.captionPlan && clip.captionPlan.subjectAnchor) || null;
  const useColor = isHex(color) ? color : currentColor(clip);
  const items = normalizeEmphasis(rawItems, {
    clipStart, clipEnd, anchor, color: useColor,
  });
  const next = await persist(clip, items, anchor, useColor);
  return { items: (next && next.emphasis) || [], anchor, color: useColor };
}

// Recalcula a âncora do sujeito (detecção) e reposiciona os itens não-'livre'. Retorna itens+âncora.
async function refreshAnchor(models, clipId) {
  const { clip, clipStart, clipEnd } = await loadClipContext(models, clipId);
  const plan = clipStyle.getEffectiveStyle(clip);
  const anchor = await computeSubjectAnchor(models, clip, plan);
  const color = currentColor(clip);
  const prevItems = (clip.captionPlan && Array.isArray(clip.captionPlan.emphasis)) ? clip.captionPlan.emphasis : [];
  const items = normalizeEmphasis(prevItems, {
    clipStart, clipEnd, anchor, color,
  });
  await persist(clip, items, anchor, color);
  return { items, anchor, color };
}

// Itens de emphasis DENTRO de uma janela [windowStart, windowEnd] (para render/preview).
function emphasisInWindow(captionPlan, windowStart, windowEnd) {
  const list = (captionPlan && Array.isArray(captionPlan.emphasis)) ? captionPlan.emphasis : [];
  return list.filter((it) => Number(it.end) > windowStart && Number(it.start) < windowEnd);
}

// ───────────────────── Ênfase guiada pela VOZ (Fase 24) ─────────────────────
// "A IA ouve onde ele enfatizou": mede a ENERGIA (RMS) do áudio por PALAVRA e escolhe as de
// maior energia como destaque, com o TAMANHO proporcional à energia. Reaproveita o pipeline
// de emphasis (posição pela âncora do sujeito, cor única, animações).

const VOICE_STOP = new Set((
  'a o e de da do das dos que em um uma para por com sem no na nos nas se ao aos os as é são foi '
  + 'era ser seu sua isso este esta esse essa mais menos muito como quando onde qual porque então já '
  + 'não sim eu tu ele ela nós eles elas mas ou pra pro dele dela até sobre entre também tem ter vai '
  + 'vou está estão cada todo toda todos aqui ali lá pelo pela nesse nessa desse dessa'
).split(/\s+/).filter(Boolean));

// Extrai PCM mono 16k do trecho e calcula o RMS (energia) de cada palavra pela sua janela de tempo.
async function wordEnergies(videoPath, windowStart, windowEnd, words) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-voice-'));
  const raw = path.join(dir, 'a.raw');
  const dur = Math.max(0.1, windowEnd - windowStart);
  const SR = 16000;
  try {
    await ffmpeg.runFfmpeg(['-y', '-ss', String(windowStart), '-t', String(dur), '-i', videoPath, '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', raw]);
    const buf = await fsp.readFile(raw);
    const total = Math.floor(buf.length / 2);
    const rms = (a, b) => {
      const s0 = Math.max(0, Math.floor((a - windowStart) * SR));
      const s1 = Math.min(total, Math.ceil((b - windowStart) * SR));
      if (s1 <= s0) return 0;
      let sum = 0;
      for (let i = s0; i < s1; i += 1) { const v = buf.readInt16LE(i * 2) / 32768; sum += v * v; }
      return Math.sqrt(sum / (s1 - s0));
    };
    return words.map((w) => ({ w, energy: rms(Number(w.start), Number(w.end)) }));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function generateFromVoice(models, clipId, opts = {}) {
  const {
    clip, clipStart, clipEnd, words,
  } = await loadClipContext(models, clipId);
  if (!Array.isArray(words) || !words.length) {
    throw new Error('Este recorte não tem timecode por palavra. Re-transcreva com o Whisper (word-level) para usar a ênfase por voz.');
  }
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Áudio indisponível: envie o vídeo completo ao servidor.');
  }
  const win = words.filter((w) => Number(w.end) > clipStart && Number(w.start) < clipEnd && normWord(w.word));
  if (!win.length) throw new Error('Sem palavras com tempo neste trecho.');

  const scored = await wordEnergies(video.videoPath, clipStart, clipEnd, win);
  const cand = scored.filter(({ w, energy }) => {
    const t = normWord(w.word);
    return energy > 0 && t.length >= 4 && !VOICE_STOP.has(t);
  });
  if (!cand.length) throw new Error('Não encontrei palavras fortes o suficiente no áudio.');

  const energies = cand.map((c) => c.energy);
  const max = Math.max(...energies);
  const min = Math.min(...energies);
  const range = (max - min) || 1;
  const dur = clipEnd - clipStart;
  const target = Math.min(Number(opts.count) || Math.max(2, Math.round(dur / 5)), 8);

  const picked = [];
  for (const c of [...cand].sort((a, b) => b.energy - a.energy)) {
    if (picked.length >= target) break;
    const at = Number(c.w.start);
    if (picked.some((p) => Math.abs(Number(p.w.start) - at) < 1.2)) continue; // espaça no tempo
    picked.push(c);
  }
  picked.sort((a, b) => Number(a.w.start) - Number(b.w.start));

  const plan = clipStyle.getEffectiveStyle(clip);
  const anchor = await computeSubjectAnchor(models, clip, plan);
  const color = (clip.captionPlan && clip.captionPlan.emphasisColor) || DEFAULT_EMPHASIS_COLOR;
  const raw = picked.map((c) => {
    const e = (c.energy - min) / range; // 0..1
    const scale = Math.round((1.5 + e * 1.9) * 10) / 10; // 1.5..3.4
    const animation = e > 0.66 ? 'zoom' : (e > 0.33 ? 'pop' : 'subir');
    return {
      text: c.w.word, start: Number(c.w.start), end: Number(c.w.end), zone: 'acima', scale, animation, behind: false,
    };
  });
  const items = normalizeEmphasis(raw, {
    clipStart, clipEnd, anchor, color,
  });
  if (!items.length) throw new Error('Não consegui gerar destaques pela voz.');
  await persist(clip, items, anchor, color);
  return { items, anchor, color };
}

module.exports = {
  ZONES,
  ANIMS,
  EMPHASIS_FONTS,
  DEFAULT_EMPHASIS_COLOR,
  EMOTION_STYLE,
  FALLBACK_ANCHOR,
  normalizeEmphasis,
  resolvePosition,
  computeSubjectAnchor,
  generateEmphasis,
  generateFromVoice,
  setEmphasis,
  refreshAnchor,
  emphasisInWindow,
  styleForEmotion,
};
