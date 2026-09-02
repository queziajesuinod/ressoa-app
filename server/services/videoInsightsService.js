const llmJson = require('./llmJsonService');

// Análise de conteúdo (Fases 13/14): a partir dos segmentos com timestamps + as
// instruções de análise do usuário, produz CAPÍTULOS temáticos (separar o vídeo por
// assunto) e GANCHOS pontuados (momentos de maior potencial de retenção).
// Puro (sem DB): recebe segments, devolve { chapters, hooks } normalizados.
// Uma única chamada de LLM gera os dois (mais barato e mantém coerência entre eles).

// minHookSeconds: cada gancho precisa render um trecho utilizável como recorte (não uma
// frase solta de 3s). Configurável por env (VIDEO_HOOK_MIN_SECONDS).
const DEFAULTS = {
  maxChapters: 8,
  maxHooks: 8,
  maxEmotions: 8,
  minHookSeconds: Number(process.env.VIDEO_HOOK_MIN_SECONDS) || 30,
  // Duração mínima da "essência" do capítulo (o trecho que vira recorte do tema).
  minChapterClipSeconds: Number(process.env.VIDEO_CHAPTER_CLIP_MIN_SECONDS) || Number(process.env.VIDEO_HOOK_MIN_SECONDS) || 30,
  // Duração mínima do momento de emoção (também vira recorte).
  minEmotionSeconds: Number(process.env.VIDEO_EMOTION_CLIP_MIN_SECONDS) || Number(process.env.VIDEO_HOOK_MIN_SECONDS) || 30,
};
const MAX_TOKENS = 4096;
const HOOK_TYPES = ['pergunta', 'afirmacao', 'historia', 'estatistica', 'tensao', 'ensino', 'outro'];
// Categorias de emoção (amplas; a IA escolhe a que melhor descreve o trecho).
const EMOTIONS = [
  'alegria', 'gratidao', 'esperanca', 'amor', 'fe', 'inspiracao', 'surpresa', 'curiosidade',
  'tensao', 'medo', 'tristeza', 'indignacao', 'urgencia', 'humor', 'seriedade', 'compaixao',
];

const TOOL = {
  name: 'salvar_analise',
  description: 'Salva os capítulos temáticos e os ganchos de maior retenção identificados no vídeo.',
  input_schema: {
    type: 'object',
    properties: {
      chapters: {
        type: 'array',
        description: 'Divisão do vídeo em capítulos/temas sequenciais, em ordem cronológica.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Título curto do capítulo (o assunto tratado).' },
            theme: { type: 'string', description: 'Tema/tópico em 1-3 palavras (ex.: "introdução", "aplicação prática").' },
            startSeconds: { type: 'number', description: 'Início do capítulo em segundos (alinhe ao começo de uma fala).' },
            endSeconds: { type: 'number', description: 'Fim do capítulo em segundos.' },
            summary: { type: 'string', description: 'Resumo de 1 frase do que é dito neste capítulo.' },
            clipStart: { type: 'number', description: 'Início da ESSÊNCIA do tema (o melhor trecho DENTRO do capítulo para virar recorte). Entre startSeconds e endSeconds.' },
            clipEnd: { type: 'number', description: 'Fim da essência do tema. Deve dar um trecho de ~30-90s que representa o tema sozinho.' },
          },
          required: ['title', 'startSeconds', 'endSeconds'],
        },
      },
      hooks: {
        type: 'array',
        description: 'Momentos de maior potencial de retenção (ganchos), em ordem de relevância.',
        items: {
          type: 'object',
          properties: {
            startSeconds: { type: 'number', description: 'Início do gancho em segundos.' },
            endSeconds: { type: 'number', description: 'Fim do gancho em segundos.' },
            quote: { type: 'string', description: 'A frase de impacto do próprio trecho (texto puro, fiel à fala).' },
            score: { type: 'number', description: 'Nota de 0 a 100 do potencial de retenção deste gancho.' },
            type: { type: 'string', description: `Tipo do gancho: ${HOOK_TYPES.join(', ')}.` },
            reason: { type: 'string', description: 'Por que este momento prende a atenção.' },
          },
          required: ['startSeconds', 'endSeconds', 'quote', 'score'],
        },
      },
      emotions: {
        type: 'array',
        description: 'Ranking dos momentos de maior carga emocional, do mais intenso ao menos, para segmentar o vídeo por emoção.',
        items: {
          type: 'object',
          properties: {
            emotion: { type: 'string', description: `Emoção dominante do momento: ${EMOTIONS.join(', ')}.` },
            intensity: { type: 'number', description: 'Intensidade da emoção de 0 a 100.' },
            theme: { type: 'string', description: 'Tema/contexto do momento em poucas palavras.' },
            startSeconds: { type: 'number', description: 'Início do momento em segundos.' },
            endSeconds: { type: 'number', description: 'Fim do momento em segundos.' },
            quote: { type: 'string', description: 'Frase representativa do momento (fiel à fala).' },
          },
          required: ['emotion', 'intensity', 'startSeconds', 'endSeconds'],
        },
      },
    },
    required: ['chapters', 'hooks', 'emotions'],
  },
};

function buildSystem(instructions, {
  maxChapters, maxHooks, maxEmotions, minHookSeconds, minChapterClipSeconds, minEmotionSeconds,
}) {
  const domain = (instructions && instructions.trim())
    ? instructions.trim()
    : 'Conteúdo geral. Identifique o tema central e o que mais prende a atenção.';
  return `Você é um analista de conteúdo audiovisual especialista em decupagem e em cortes para redes sociais.
A partir da transcrição com timestamps de um vídeo, produza TRÊS coisas: capítulos temáticos, ganchos de retenção e um ranking de emoções.

═══════════════════════════════════════════════════════════════════
CONTEXTO E ORIENTAÇÕES DO USUÁRIO
═══════════════════════════════════════════════════════════════════
${domain}

═══════════════════════════════════════════════════════════════════
CAPÍTULOS (separar o vídeo por tema)
═══════════════════════════════════════════════════════════════════
- Divida o vídeo em capítulos SEQUENCIAIS e SEM buracos: o fim de um capítulo é o início do próximo.
- O primeiro capítulo começa em 0 (ou no início da fala) e o último termina no fim do vídeo.
- Em geral ${maxChapters} capítulos ou menos — agrupe por MUDANÇA DE ASSUNTO, não por parágrafo.
- Cada capítulo tem um título claro do que é tratado + um tema curto (1-3 palavras) + resumo de 1 frase.
- Alinhe os tempos aos limites das falas (use os timestamps dos segmentos).
- ESSÊNCIA (clipStart/clipEnd): dentro de cada capítulo, marque o MELHOR trecho de ${minChapterClipSeconds}-90s que captura a ESSÊNCIA do tema e funciona sozinho como recorte (o miolo/ponto alto do assunto, não o capítulo inteiro nem só uma frase). clipStart/clipEnd devem ficar DENTRO de startSeconds..endSeconds e ter no mínimo ${minChapterClipSeconds}s.

═══════════════════════════════════════════════════════════════════
GANCHOS (momentos de maior retenção)
═══════════════════════════════════════════════════════════════════
- Selecione até ${maxHooks} momentos com maior potencial de virar corte/reel ou de prender quem assiste.
- DURAÇÃO MÍNIMA: cada gancho deve ter PELO MENOS ${minHookSeconds} segundos (idealmente ${minHookSeconds}-90s). Não marque só a frase de impacto: inclua o MOMENTO COMPLETO — a preparação/gancho, o desenvolvimento e o fechamento da ideia — para que o trecho funcione sozinho como um recorte. Ajuste start/end aos limites das falas para cobrir a ideia inteira.
- "quote": a frase mais forte do trecho (fiel à transcrição, texto puro) — mas o intervalo start→end cobre a ideia toda, não só essa frase.
- "score": 0 a 100 — quão forte é o gancho. Ordene do maior para o menor.
- "type": um de: ${HOOK_TYPES.join(', ')}.
- Nunca invente conteúdo que não esteja na transcrição.

═══════════════════════════════════════════════════════════════════
EMOÇÕES (ranking para segmentar por emoção/contexto)
═══════════════════════════════════════════════════════════════════
- Liste até ${maxEmotions} momentos de maior carga emocional, do mais intenso ao menos.
- "emotion": a emoção dominante — use uma de: ${EMOTIONS.join(', ')}.
- "intensity": 0 a 100. Ordene do maior para o menor.
- "theme": o tema/contexto do momento (ex.: "testemunho pessoal", "chamado à ação").
- DURAÇÃO: cada momento aponta um trecho de PELO MENOS ${minEmotionSeconds}s (o momento emocional completo, não só a frase), com uma frase representativa — para funcionar sozinho como recorte.

═══════════════════════════════════════════════════════════════════
FORMATO DA RESPOSTA
═══════════════════════════════════════════════════════════════════
Responda APENAS com um objeto JSON válido (sem markdown, sem crases):
{"chapters":[{"title":string,"theme":string,"startSeconds":number,"endSeconds":number,"summary":string}],"hooks":[{"startSeconds":number,"endSeconds":number,"quote":string,"score":number,"type":string,"reason":string}],"emotions":[{"emotion":string,"intensity":number,"theme":string,"startSeconds":number,"endSeconds":number,"quote":string}]}`;
}

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function buildUser(segments, { title, durationSeconds }) {
  const lines = segments.map((s) => `[${fmt(s.start)}-${fmt(s.end)} | ${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  return `Título do vídeo: ${title || '(sem título)'}\nDuração total: ${durationSeconds ? `${durationSeconds}s` : '(desconhecida)'}\n\nSegmentos (mm:ss e segundos absolutos):\n${lines.join('\n')}`;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

function normalizeChapters(raw, { durationSeconds, maxChapters, minChapterClipSeconds = 30 }) {
  const upper = durationSeconds && durationSeconds > 0 ? durationSeconds : Number.MAX_SAFE_INTEGER;
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const start = clamp(Number(c.startSeconds), 0, upper);
    let end = clamp(Number(c.endSeconds), 0, upper);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) end = start + 1;

    // Essência: melhor trecho DENTRO do capítulo para virar recorte do tema.
    const chapLen = end - start;
    const target = Math.min(minChapterClipSeconds || 30, chapLen); // não pode passar do capítulo
    let cs = Number(c.clipStart);
    let ce = Number(c.clipEnd);
    if (!Number.isFinite(cs) || cs < start || cs >= end) cs = start; // fallback: início do capítulo
    if (!Number.isFinite(ce) || ce <= cs || ce > end) ce = Math.min(end, cs + target);
    if ((ce - cs) < target) { // garante a duração mínima (dentro do capítulo)
      ce = Math.min(end, cs + target);
      if ((ce - cs) < target) cs = Math.max(start, ce - target);
    }

    out.push({
      startSeconds: Math.round(start * 1000) / 1000,
      endSeconds: Math.round(end * 1000) / 1000,
      clipStart: Math.round(cs * 1000) / 1000,
      clipEnd: Math.round(ce * 1000) / 1000,
      title: c.title ? String(c.title).trim().slice(0, 200) : 'Trecho',
      theme: c.theme ? String(c.theme).trim().slice(0, 60) : null,
      summary: c.summary ? String(c.summary).trim().slice(0, 400) : null,
    });
  }
  out.sort((a, b) => a.startSeconds - b.startSeconds);
  return out.slice(0, Math.max(1, maxChapters)).map((c, i) => ({ ...c, index: i }));
}

function normalizeHooks(raw, { durationSeconds, maxHooks, minHookSeconds = 0 }) {
  const upper = durationSeconds && durationSeconds > 0 ? durationSeconds : Number.MAX_SAFE_INTEGER;
  const out = [];
  for (const h of Array.isArray(raw) ? raw : []) {
    let start = clamp(Number(h.startSeconds), 0, upper);
    let end = clamp(Number(h.endSeconds), 0, upper);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) end = start + 1;
    // Garante a duração mínima do gancho: estende o fim (e, se estourar o vídeo, recua o início).
    if (minHookSeconds > 0 && (end - start) < minHookSeconds) {
      end = Math.min(upper, start + minHookSeconds);
      if ((end - start) < minHookSeconds) start = Math.max(0, end - minHookSeconds);
    }
    const type = HOOK_TYPES.includes(String(h.type)) ? String(h.type) : 'outro';
    out.push({
      startSeconds: Math.round(start * 1000) / 1000,
      endSeconds: Math.round(end * 1000) / 1000,
      quote: h.quote ? String(h.quote).trim().slice(0, 400) : null,
      score: Math.round(clamp(Number(h.score), 0, 100)) || 0,
      type,
      reason: h.reason ? String(h.reason).trim().slice(0, 400) : null,
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, Math.max(1, maxHooks));
}

function normalizeEmotions(raw, { durationSeconds, maxEmotions, minEmotionSeconds = 0 }) {
  const upper = durationSeconds && durationSeconds > 0 ? durationSeconds : Number.MAX_SAFE_INTEGER;
  const out = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    let start = clamp(Number(e.startSeconds), 0, upper);
    let end = clamp(Number(e.endSeconds), 0, upper);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) end = start + 1;
    // Garante a duração mínima do momento (para virar recorte utilizável).
    if (minEmotionSeconds > 0 && (end - start) < minEmotionSeconds) {
      end = Math.min(upper, start + minEmotionSeconds);
      if ((end - start) < minEmotionSeconds) start = Math.max(0, end - minEmotionSeconds);
    }
    const emotion = EMOTIONS.includes(String(e.emotion)) ? String(e.emotion)
      : (e.emotion ? String(e.emotion).trim().toLowerCase().slice(0, 30) : 'outro');
    out.push({
      startSeconds: Math.round(start * 1000) / 1000,
      endSeconds: Math.round(end * 1000) / 1000,
      emotion,
      intensity: Math.round(clamp(Number(e.intensity), 0, 100)) || 0,
      theme: e.theme ? String(e.theme).trim().slice(0, 80) : null,
      quote: e.quote ? String(e.quote).trim().slice(0, 400) : null,
    });
  }
  out.sort((a, b) => b.intensity - a.intensity);
  return out.slice(0, Math.max(1, maxEmotions));
}

/**
 * Gera capítulos + ganchos a partir dos segmentos.
 * @param {Array<{start:number,end:number,text:string}>} segments
 * @param {object} opts { title, durationSeconds, instructions, maxChapters, maxHooks }
 * @returns {Promise<{chapters:Array, hooks:Array, provider:string}>}
 */
async function generateInsights(segments, opts = {}) {
  if (!Array.isArray(segments) || !segments.length) {
    throw new Error('Vídeo sem segmentos com timestamps. Rode a transcrição (Whisper) antes de analisar.');
  }
  const cfg = {
    maxChapters: Math.min(Math.max(Number(opts.maxChapters) || DEFAULTS.maxChapters, 1), 20),
    maxHooks: Math.min(Math.max(Number(opts.maxHooks) || DEFAULTS.maxHooks, 1), 20),
    maxEmotions: Math.min(Math.max(Number(opts.maxEmotions) || DEFAULTS.maxEmotions, 1), 20),
    minHookSeconds: Math.max(Number(opts.minHookSeconds) || DEFAULTS.minHookSeconds, 0),
    minChapterClipSeconds: Math.max(Number(opts.minChapterClipSeconds) || DEFAULTS.minChapterClipSeconds, 0),
    minEmotionSeconds: Math.max(Number(opts.minEmotionSeconds) || DEFAULTS.minEmotionSeconds, 0),
  };
  const system = buildSystem(opts.instructions, cfg);
  const user = buildUser(segments, { title: opts.title, durationSeconds: opts.durationSeconds });

  const { parsed, provider } = await llmJson.generateJson({
    system, user, tool: TOOL, maxTokens: MAX_TOKENS,
  });

  const chapters = normalizeChapters(parsed.chapters, { durationSeconds: opts.durationSeconds, ...cfg });
  const hooks = normalizeHooks(parsed.hooks, { durationSeconds: opts.durationSeconds, ...cfg });
  const emotions = normalizeEmotions(parsed.emotions, { durationSeconds: opts.durationSeconds, ...cfg });
  return {
    chapters, hooks, emotions, provider,
  };
}

module.exports = {
  generateInsights,
  DEFAULTS,
  HOOK_TYPES,
  EMOTIONS,
  // exportados para teste
  normalizeChapters,
  normalizeHooks,
  normalizeEmotions,
  buildSystem,
};
