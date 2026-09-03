const llmJson = require('./llmJsonService');
const videoSettings = require('./videoSettingsService');

// Diretor de IA da LEGENDA (Fase 19): divide o recorte em TRECHOS e escolhe uma
// animação/energia para cada um conforme o arco emocional — legenda que muda de estilo
// ao longo do corte para dar emoção. Saída = captionPlan.tracks (tempo ABSOLUTO), que o
// videoAssService consome (e o futuro renderer Remotion também).

const ANIMS = ['nenhuma', 'fade', 'palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'];
const MAX_TRACKS = 14;
const MAX_TOKENS = 2048;

const TOOL = {
  name: 'salvar_edicao_legenda',
  description: 'Salva a edição dinâmica da legenda: trechos com animação/energia próprias ao longo do recorte.',
  input_schema: {
    type: 'object',
    properties: {
      tracks: {
        type: 'array',
        description: 'Trechos SEQUENCIAIS e contíguos que cobrem o recorte, do início ao fim.',
        items: {
          type: 'object',
          properties: {
            startSeconds: { type: 'number', description: 'Início do trecho (segundos absolutos do vídeo).' },
            endSeconds: { type: 'number', description: 'Fim do trecho (segundos absolutos).' },
            animation: { type: 'string', description: `Animação da legenda: ${ANIMS.join(', ')}.` },
            wordScale: { type: 'number', description: 'Intensidade/tamanho da palavra (1 a 1.8). Mais alto = mais impacto.' },
            color: { type: 'string', description: 'Cor de destaque em hex #RRGGBB (opcional; use em clímax).' },
            label: { type: 'string', description: 'Rótulo curto do momento (ex.: "gancho", "clímax", "reflexão").' },
          },
          required: ['startSeconds', 'endSeconds', 'animation'],
        },
      },
    },
    required: ['tracks'],
  },
};

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function buildSystem(instructions) {
  const domain = (instructions && instructions.trim()) ? instructions.trim() : 'Conteúdo geral.';
  return `Você é um MOTION DESIGNER de legendas para Reels/Shorts. Recebe os trechos falados de UM recorte e decide como a legenda ANIMA em cada momento, criando um arco de energia (não um estilo único do começo ao fim).

CONTEXTO DO CONTEÚDO:
${domain}

ANIMAÇÕES DISPONÍVEIS (escolha por ENERGIA/EMOÇÃO do trecho):
- nenhuma: estático, neutro.
- fade: suave/calmo (introduções, reflexão).
- palavra: dinâmico leve, palavra a palavra (fala normal).
- pop: energético, "carimba" cada palavra (entusiasmo).
- bounce: brincalhão/animado (leveza, humor).
- slide: fluido (transições).
- impacto: MÁXIMO impacto, palavra GIGANTE caindo na tela (clímax, frase-chave, virada, chamada).
- karaoke: musical/ritmado, preenche a linha (cadência, versos, listas).

DIRETRIZES:
- Divida o recorte em TRECHOS SEQUENCIAIS e CONTÍGUOS (o fim de um é o início do outro), cobrindo do começo ao fim. Em geral 3 a 8 trechos.
- Alinhe os cortes de trecho aos limites das falas.
- Faça o estilo ACOMPANHAR a emoção: comece mais sóbrio, cresça a energia nos ganchos/clímax (use "impacto" em 1-2 frases-chave no máximo), volte a calmar no fecho.
- "wordScale": 1.0 (calmo) a 1.8 (impacto). "color": use só em clímax (ex.: vermelho #FF2222) — senão deixe vazio.
- Não use "impacto" em todo trecho (perde o efeito). Varie.

Responda APENAS com um JSON: {"tracks":[{"startSeconds":number,"endSeconds":number,"animation":string,"wordScale":number,"color":string,"label":string}]}`;
}

function buildUser(segments, { title, clipStart, clipEnd, emotions }) {
  const lines = segments.map((s) => `[${fmt(s.start)}-${fmt(s.end)} | ${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  let emo = '';
  if (Array.isArray(emotions) && emotions.length) {
    const es = emotions
      .filter((e) => Number(e.endSeconds) > clipStart && Number(e.startSeconds) < clipEnd)
      .map((e) => `${fmt(e.startSeconds)} ${e.emotion}${e.theme ? ` (${e.theme})` : ''} — intensidade ${e.intensity}`);
    if (es.length) emo = `\n\nMomentos de emoção detectados neste recorte:\n${es.join('\n')}`;
  }
  return `Recorte: ${title || '(sem título)'} — de ${clipStart.toFixed(1)}s a ${clipEnd.toFixed(1)}s.${emo}\n\nFalas do recorte (segundos absolutos):\n${lines.join('\n')}`;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

// Normaliza os trechos: dentro do recorte, contíguos, animação válida, cobrindo tudo.
function normalizeTracks(raw, { clipStart, clipEnd }) {
  const out = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    const s = clamp(Number(t.startSeconds), clipStart, clipEnd);
    let e = clamp(Number(t.endSeconds), clipStart, clipEnd);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (e <= s) e = Math.min(clipEnd, s + 1);
    out.push({
      start: Math.round(s * 1000) / 1000,
      end: Math.round(e * 1000) / 1000,
      animation: ANIMS.includes(String(t.animation)) ? String(t.animation) : 'palavra',
      wordScale: clamp(Number(t.wordScale) || 1.15, 1, 1.8),
      color: (typeof t.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.color.trim())) ? t.color.trim().toUpperCase() : null,
      fontFamily: (typeof t.fontFamily === 'string' && t.fontFamily.trim()) ? t.fontFamily.trim().slice(0, 40) : null,
      label: t.label ? String(t.label).trim().slice(0, 40) : null,
    });
  }
  if (!out.length) return [];
  out.sort((a, b) => a.start - b.start);
  // Contíguo + cobre [clipStart, clipEnd].
  out[0].start = clipStart;
  for (let i = 1; i < out.length; i += 1) out[i].start = out[i - 1].end;
  out[out.length - 1].end = clipEnd;
  return out.filter((t) => t.end > t.start).slice(0, MAX_TRACKS);
}

/**
 * Gera (e persiste) o timeline dinâmico da legenda do recorte.
 * @returns {Promise<{tracks:Array, provider:string}>}
 */
async function generateCaptionPlan(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);

  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  const allSegs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const clipStart = Number(clip.startSeconds) || 0;
  const clipEnd = Number(clip.endSeconds) || (clipStart + 1);
  const segments = allSegs.filter((s) => Number(s.end) > clipStart && Number(s.start) < clipEnd);
  if (!segments.length) {
    throw new Error('Recorte sem falas com marcação de tempo. Rode a transcrição (Whisper) antes de gerar a edição.');
  }
  const emotions = transcript && Array.isArray(transcript.emotions) ? transcript.emotions : [];
  const instructions = video ? await videoSettings.resolveInstructions(models, video) : null;

  const system = buildSystem(instructions);
  const user = buildUser(segments, {
    title: clip.title || (video && video.title), clipStart, clipEnd, emotions,
  });

  const { parsed, provider } = await llmJson.generateJson({
    system, user, tool: TOOL, maxTokens: MAX_TOKENS,
  });
  const tracks = normalizeTracks(parsed.tracks, { clipStart, clipEnd });
  if (!tracks.length) throw new Error('A IA não retornou trechos válidos. Tente novamente.');

  // Preserva os Destaques (emphasis/subjectAnchor/emphasisColor) já salvos — as duas coisas coexistem.
  const prev = clip.captionPlan && typeof clip.captionPlan === 'object' ? clip.captionPlan : {};
  await clip.update({ captionPlan: { ...prev, tracks } });
  return { tracks, provider };
}

// Valida/persiste um captionPlan editado pelo usuário (trechos com animação por trecho).
async function setCaptionPlan(models, clipId, rawPlan) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  const clipStart = Number(clip.startSeconds) || 0;
  const clipEnd = Number(clip.endSeconds) || (clipStart + 1);
  // Preserva os Destaques (emphasis/subjectAnchor/emphasisColor) ao editar/limpar os tracks.
  const prev = clip.captionPlan && typeof clip.captionPlan === 'object' ? clip.captionPlan : {};
  const rest = { ...prev };
  delete rest.tracks;
  const hasEmphasis = Array.isArray(rest.emphasis) && rest.emphasis.length;
  if (rawPlan === null || (rawPlan && Array.isArray(rawPlan.tracks) && !rawPlan.tracks.length)) {
    // limpar tracks = volta ao estilo único, mas mantém os Destaques se houver.
    await clip.update({ captionPlan: hasEmphasis ? rest : null });
    return { tracks: [] };
  }
  const raw = (rawPlan && Array.isArray(rawPlan.tracks)) ? rawPlan.tracks : [];
  const tracks = normalizeTracks(
    raw.map((t) => ({ ...t, startSeconds: t.start, endSeconds: t.end })),
    { clipStart, clipEnd },
  );
  const next = { ...rest };
  if (tracks.length) next.tracks = tracks;
  const hasContent = tracks.length || hasEmphasis;
  await clip.update({ captionPlan: hasContent ? next : null });
  return { tracks };
}

module.exports = {
  generateCaptionPlan,
  setCaptionPlan,
  normalizeTracks,
  ANIMS,
};
