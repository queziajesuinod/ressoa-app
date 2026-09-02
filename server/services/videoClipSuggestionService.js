const llmJson = require('./llmJsonService');

// Sugestao de RECORTES (Fase 9): a partir dos segmentos com timestamps + as instrucoes
// de analise do usuario, seleciona os melhores trechos curtos para virar Reels/Shorts.
// Puro (sem DB): recebe segments, devolve clips normalizados [{startSeconds,endSeconds,title,caption,reason}].

// count: null = sem número fixo (a IA traz QUANTOS trechos o vídeo tiver).
// maxSeconds: null = sem teto (o corte tem a duração necessária para a ideia completa).
const DEFAULTS = { count: null, minSeconds: 12, maxSeconds: null };
// Teto de segurança só para não estourar (não é um "limite" percebido pelo usuário).
const HARD_CAP = 40;
const MAX_TOKENS = 4096;

const TOOL = {
  name: 'salvar_recortes',
  description: 'Salva os trechos selecionados do vídeo para virarem Reels/Shorts verticais.',
  input_schema: {
    type: 'object',
    properties: {
      clips: {
        type: 'array',
        description: 'Lista de trechos selecionados, em ordem de relevância.',
        items: {
          type: 'object',
          properties: {
            startSeconds: { type: 'number', description: 'Início do trecho em segundos (alinhe ao começo de uma fala).' },
            endSeconds: { type: 'number', description: 'Fim do trecho em segundos.' },
            title: { type: 'string', description: 'Título curto e chamativo do recorte (máx. ~60 caracteres).' },
            caption: { type: 'string', description: 'Frase de destaque/legenda do trecho, em texto puro.' },
            reason: { type: 'string', description: 'Por que este trecho funciona como recorte (gancho, emoção, ensino).' },
          },
          required: ['startSeconds', 'endSeconds', 'title', 'caption', 'reason'],
        },
      },
    },
    required: ['clips'],
  },
};

function buildSystem(instructions, { count, minSeconds, maxSeconds }) {
  const domain = (instructions && instructions.trim())
    ? instructions.trim()
    : 'Conteúdo geral. Identifique o tema central e o que mais prende a atenção.';
  return `Você é um editor de vídeo especialista em cortes para redes sociais (Reels, Shorts, TikTok).
A partir da transcrição com timestamps de um vídeo, selecione os melhores trechos curtos para publicar na vertical.

═══════════════════════════════════════════════════════════════════
CONTEXTO E ORIENTAÇÕES DO USUÁRIO
═══════════════════════════════════════════════════════════════════
${domain}

═══════════════════════════════════════════════════════════════════
COMO ESCOLHER OS TRECHOS
═══════════════════════════════════════════════════════════════════
- ${count ? `Selecione os trechos mais fortes (em geral ${count}), priorizando qualidade.` : 'Selecione TODOS os trechos que funcionam como corte independente — quantos o vídeo tiver. NÃO limite a um número fixo: um vídeo longo pode render muitos cortes. Só descarte partes fracas/repetitivas.'}
- IMPORTANTE — DURAÇÃO: cada trecho deve ter EXATAMENTE a duração necessária para apresentar UMA ideia COMPLETA, do gancho até o fecho do raciocínio. Não há tamanho fixo: pode ter 20 segundos ou vários minutos. NUNCA corte no meio de uma ideia só para encurtar, nem estique com enrolação.
- O corte precisa se sustentar sozinho: quem assiste sem contexto entende a proposta do começo ao fim.
- Comece num gancho e termine quando a ideia se fecha (conclusão, virada ou chamada).
- Duração mínima: ~${minSeconds}s.${maxSeconds ? ` Duração máxima: ${maxSeconds}s.` : ' Sem duração máxima — deixe a ideia respirar.'}
- Alinhe início e fim aos limites das falas (use os timestamps dos segmentos). Não corte no meio de uma frase.
- startSeconds e endSeconds devem ficar dentro da duração do vídeo, com endSeconds > startSeconds.
- "caption": uma frase curta e forte do próprio trecho (texto puro, sem aspas desnecessárias).
- Nunca invente conteúdo que não esteja na transcrição.
- NÃO REPITA: se houver "TRECHOS JÁ ESCOLHIDOS" na mensagem, traga trechos DIFERENTES e que NÃO se sobreponham a eles. Explore outras partes do vídeo.

═══════════════════════════════════════════════════════════════════
FORMATO DA RESPOSTA
═══════════════════════════════════════════════════════════════════
Responda APENAS com um objeto JSON válido (sem markdown, sem crases) com a chave "clips":
{"clips":[{"startSeconds":number,"endSeconds":number,"title":string,"caption":string,"reason":string}]}`;
}

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function buildUser(segments, { title, durationSeconds, existing }) {
  const lines = segments.map((s) => `[${fmt(s.start)}-${fmt(s.end)} | ${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  let usados = '';
  if (Array.isArray(existing) && existing.length) {
    const ranges = existing
      .filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end))
      .map((e) => `${fmt(e.start)}-${fmt(e.end)} (${Number(e.start).toFixed(1)}s–${Number(e.end).toFixed(1)}s)`);
    if (ranges.length) usados = `\n\nTRECHOS JÁ ESCOLHIDOS (NÃO repita nem sobreponha — traga trechos DIFERENTES):\n${ranges.join('\n')}`;
  }
  return `Título do vídeo: ${title || '(sem título)'}\nDuração total: ${durationSeconds ? `${durationSeconds}s` : '(desconhecida)'}${usados}\n\nSegmentos (mm:ss e segundos absolutos):\n${lines.join('\n')}`;
}

// Dois intervalos se sobrepõem se o maior início < o menor fim (com folga de 0.5s).
function overlaps(a, b) {
  return Math.max(a.start, b.start) < Math.min(a.end, b.end) - 0.5;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

// Normaliza/valida os clips da LLM contra a duracao e as restricoes de tempo. `existing`
// (opcional) = trechos já existentes: qualquer sobreposição é descartada (não repete).
function normalize(clips, {
  durationSeconds, minSeconds, maxSeconds, count, existing,
}) {
  const upperBound = durationSeconds && durationSeconds > 0 ? durationSeconds : Number.MAX_SAFE_INTEGER;
  const used = (Array.isArray(existing) ? existing : [])
    .map((e) => ({ start: Number(e.start), end: Number(e.end) }))
    .filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end));
  const out = [];
  for (const c of Array.isArray(clips) ? clips : []) {
    let start = clamp(Number(c.startSeconds), 0, upperBound);
    let end = clamp(Number(c.endSeconds), 0, upperBound);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    if (end - start < Math.max(3, minSeconds * 0.5)) continue;
    if (maxSeconds && end - start > maxSeconds) end = start + maxSeconds;
    start = Math.round(start * 1000) / 1000;
    end = Math.round(end * 1000) / 1000;
    // Descarta se sobrepõe algo já escolhido OU um recém-adicionado (sem duplicar).
    const range = { start, end };
    if (used.some((e) => overlaps(range, e)) || out.some((e) => overlaps(range, { start: e.startSeconds, end: e.endSeconds }))) continue;
    out.push({
      startSeconds: start,
      endSeconds: end,
      title: c.title ? String(c.title).trim().slice(0, 200) : null,
      caption: c.caption ? String(c.caption).trim() : null,
      reason: c.reason ? String(c.reason).trim() : null,
    });
  }
  out.sort((a, b) => a.startSeconds - b.startSeconds);
  // count truthy = respeita o número pedido; null = sem limite (só o teto de segurança).
  const limit = count || HARD_CAP;
  return out.slice(0, limit).map((c, i) => ({ ...c, position: i }));
}

/**
 * Sugere recortes a partir dos segmentos.
 * @param {Array<{start:number,end:number,text:string}>} segments
 * @param {object} opts { title, durationSeconds, instructions, count, minSeconds, maxSeconds }
 * @returns {Promise<{clips:Array, provider:string}>}
 */
async function suggestClips(segments, opts = {}) {
  if (!Array.isArray(segments) || !segments.length) {
    throw new Error('Vídeo sem segmentos com timestamps para recortar. Rode a transcrição primeiro.');
  }
  // count só é limitado se o usuário pedir um número; sem pedido = sem limite (null).
  const requested = Number(opts.count);
  const cfg = {
    count: Number.isFinite(requested) && requested > 0 ? Math.min(requested, HARD_CAP) : null,
    minSeconds: Number(opts.minSeconds) || DEFAULTS.minSeconds,
    maxSeconds: Number(opts.maxSeconds) || DEFAULTS.maxSeconds,
  };
  const system = buildSystem(opts.instructions, cfg);
  const user = buildUser(segments, { title: opts.title, durationSeconds: opts.durationSeconds, existing: opts.existing });

  const { parsed, provider } = await llmJson.generateJson({
    system, user, tool: TOOL, maxTokens: MAX_TOKENS,
  });

  const clips = normalize(parsed.clips, { durationSeconds: opts.durationSeconds, existing: opts.existing, ...cfg });
  if (!clips.length) throw new Error('A IA não trouxe trechos novos (diferentes dos que já existem). Tente ajustar as instruções.');
  return { clips, provider };
}

module.exports = {
  suggestClips,
  DEFAULTS,
  // exportados para teste
  normalize,
  buildSystem,
};
