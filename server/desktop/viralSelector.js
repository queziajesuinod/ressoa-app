// Ressoa Desktop: seleção de cortes no método CORTE-VIRAL.
//  - O MODELO decide contexto, narrativa, gancho, desenvolvimento, fechamento e dá as notas.
//  - O SCRIPT (este arquivo) aplica as reprovações (hard fails), calcula o ranking, encaixa as
//    bordas nas frases, garante 35–60 s e tira sobreposições. Nunca cria corte para encher a
//    quantidade: N é TETO, não meta.

const { CUT_MIN_SECONDS, CUT_MAX_SECONDS } = require('./videoTypes');

const MAX_TOKENS = 8192;
const MAX_CANDIDATES = 30;
const MERGE_ABOVE_SEGMENTS = 2500; // transcrições enormes: agrupa em blocos para caber no prompt
const BLOCK_SECONDS = 8;
const DURATION_TOLERANCE = 2;

const PROFILES = Object.freeze({
  story: 'história: consequência → contexto mínimo → obstáculo → virada → resolução',
  revelation: 'revelação: algo que poucos sabem → explicação → por que importa',
  fast_answer: 'resposta direta: resposta → motivo → exemplo → implicação',
  tutorial: 'ensino: problema → passo a passo → resultado',
  contrarian: 'quebra de crença: crença comum → quebra → mecanismo → prova → nova regra',
  transformation: 'transformação: antes/depois → ponto de mudança → processo → significado',
  authority: 'autoridade: afirmação forte → base/experiência → aplicação',
  exhortation: 'exortação: verdade bíblica → aplicação prática → chamada à ação',
  opinion: 'opinião: posição → razão → consequência',
  humor: 'humor: setup mínimo → expectativa → ruptura → reação',
  conflict: 'conflito: tensão → lados → desfecho',
});

const HARD_FAILS = Object.freeze({
  sem_assunto: 'o assunto central não dá para entender sem o resto do vídeo',
  comeca_dependendo: 'a frase inicial depende do que veio antes ("isso", "ele", "como eu falei")',
  promessa_nao_paga: 'o gancho promete algo que o trecho não entrega',
  final_corta_resolucao: 'o final corta a conclusão/resolução',
  opiniao_sem_razao: 'é só uma opinião, sem razão, consequência ou tensão',
  suspense_generico: 'suspense genérico ("você precisa ouvir isso") em vez de promessa específica',
  depende_de_imagem: 'só faz sentido vendo algo que a fala não descreve',
  distorce_sentido: 'fora do contexto muda o sentido (inclusive de um versículo)',
});

// Pesos do ranking (corte-viral §5.6, sem os itens visuais). truthfulness é gate, não peso.
const WEIGHTS = Object.freeze({
  hook: 0.10,
  proposition_clarity: 0.10,
  first_value_speed: 0.09,
  context_efficiency: 0.10,
  curiosity_integrity: 0.08,
  progression: 0.10,
  payoff: 0.13,
  self_contained: 0.10,
  shareability: 0.08,
  novelty: 0.04,
});
const SCORE_KEYS = [...Object.keys(WEIGHTS), 'truthfulness'];
const MIN_TRUTHFULNESS = 7;
const MIN_CRITICAL = 5;

// Sinais de trecho forte (corte-viral: digest) — ordem de leitura, não seleção.
const SIGNALS = [
  /\b\d[\d.,]*\s*(mil|milh(a|o)|bilh|%|reais|anos|dias|vezes)/i,
  /\bporque\b|\bpor isso\b|\bo motivo\b|\bacontece que\b/i,
  /\bmas na verdade\b|\btodo mundo (acha|pensa|fala)\b|\bmentira\b|\bengano\b|\bo contr[aá]rio\b|\bningu[eé]m (fala|conta)\b/i,
  /\bquando eu\b|\bum dia\b|\bna [eé]poca\b|\beu lembro\b|\baconteceu\b/i,
  /\beu nunca (contei|falei)\b|\bvou ser sincero\b|\bconfesso\b|\bpela primeira vez\b|\berrei\b|\bfracass/i,
  /\bquebr(ei|ou|amos)\b|\bfali\b|\bd[ií]vida\b|\bmedo\b|\bdoen[cç]a\b|\bmorr/i,
  /\b(cap[ií]tulo|vers[ií]culo|diz a palavra|est[aá] escrito)\b/i,
];
const ORPHAN_START = /^\s*(isso|isso a[ií]|ele|ela|aquilo|esse|essa|a[ií] ele|como eu (falei|disse))\b/i;

const TOOL = {
  name: 'marcar_momentos',
  description: 'Registra os momentos que funcionam como corte vertical independente (Reels/Shorts).',
  input_schema: {
    type: 'object',
    properties: {
      moments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            start: { type: 'number', description: 'Início em segundos: começo da frase do gancho.' },
            end: { type: 'number', description: 'Fim em segundos: fim da frase que fecha (payoff).' },
            title: { type: 'string', description: 'Título curto e específico (máx. 60 caracteres).' },
            hook_quote: { type: 'string', description: 'Frase LITERAL do gancho, copiada da transcrição.' },
            hook: { type: 'string', description: 'O que prende quem caiu aqui sem contexto.' },
            development: { type: 'string', description: 'O que sustenta: mecanismo, prova, história, virada.' },
            payoff: { type: 'string', description: 'O que fecha a promessa do gancho.' },
            profile: { type: 'string', enum: Object.keys(PROFILES) },
            scores: {
              type: 'object',
              description: 'Notas de 0 a 10.',
              properties: Object.fromEntries(SCORE_KEYS.map((k) => [k, { type: 'number' }])),
              required: SCORE_KEYS,
            },
            hard_fails: { type: 'array', items: { type: 'string', enum: Object.keys(HARD_FAILS) } },
          },
          required: ['start', 'end', 'title', 'hook_quote', 'hook', 'development', 'payoff', 'profile', 'scores', 'hard_fails'],
        },
      },
    },
    required: ['moments'],
  },
};

/** Cortes já sugeridos antes, para a IA não repetir nem a mesma ideia com outras palavras. */
function existingBlock(existing) {
  if (!existing.length) return '';
  const lines = existing.map((e) => `- [${e.start.toFixed(1)}–${e.end.toFixed(1)}] ${e.title || '(sem título)'}${e.hook ? ` — gancho: "${e.hook}"` : ''}`);
  return `\n\nJÁ SUGERIDOS (a pessoa já viu e quer OUTROS): NÃO repita esses trechos, não se sobreponha a eles e NÃO traga a mesma ideia/história com outras palavras. Procure outras partes do vídeo.\n${lines.join('\n')}`;
}

function buildSystem({ instructions, count, candidates }) {
  const profiles = Object.entries(PROFILES).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const fails = Object.entries(HARD_FAILS).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  return `Você é um editor de cortes virais (método corte-viral). Trabalha SÓ sobre a transcrição com tempos.

O critério de escolha NÃO é a importância do trecho dentro do vídeo. É a chance de alguém cair nele
pelo feed, SEM contexto nenhum, e continuar assistindo até o fim.

SOBRE O VÍDEO
${instructions}

PARA CADA MOMENTO, responda pelo TEXTO as três perguntas (sem as três, NÃO é candidato):
1. GANCHO — que frase/fato específico prende sem contexto anterior? Copie a frase literal em hook_quote.
2. DESENVOLVIMENTO — o que sustenta entre o gancho e o fechamento: mecanismo, prova, história, virada.
3. FECHAMENTO (payoff) — o que paga a promessa do gancho. O corte termina DEPOIS dele, nunca antes.

REGRAS
- Duração de ${CUT_MIN_SECONDS} a ${CUT_MAX_SECONDS} segundos. Comece no início da frase do gancho e termine no fim da frase do fechamento.
- A primeira frase não pode depender do que veio antes ("isso", "ele", "como eu falei"). Linhas com ⚠ começam assim.
- Linhas com » têm sinais fortes (número, "porque", história, confissão, contradição, versículo): leia-as primeiro, mas momento bom sem palavra-chave também existe.
- Abrir com âncora: consequência, número, pergunta respondida, afirmação forte, história já em andamento. Nada de "bom, então…", saudação ou aviso.
- Nunca invente palavras. Nunca escolha trecho que, fora do contexto, mude o sentido (inclusive de versículos).
- Não repita a mesma história/ideia em dois momentos. Momentos não podem se sobrepor.
- Nada de música/louvor cantado ou trechos [MÚSICA].
- Traga até ${candidates} candidatos (vou ranquear e ficar com até ${count}). NÃO force quantidade: se o vídeo tem menos momentos bons, traga menos.

PERFIS (profile)
${profiles}

NOTAS (scores, 0 a 10, seja exigente): hook, proposition_clarity (a proposta fica clara), first_value_speed (rapidez até o primeiro valor),
context_efficiency (pouco contexto necessário), curiosity_integrity (curiosidade honesta, sem enganar), progression (cada frase avança),
payoff, self_contained (entende sozinho), shareability, novelty, truthfulness (fiel ao que foi dito).

REPROVAÇÕES (hard_fails) — marque todas que se aplicam (lista vazia se nenhuma):
${fails}

RESPOSTA: só um objeto JSON válido (sem markdown):
{"moments":[{"start":number,"end":number,"title":string,"hook_quote":string,"hook":string,"development":string,"payoff":string,"profile":string,"scores":{${SCORE_KEYS.map((k) => `"${k}":number`).join(',')}},"hard_fails":[string]}]}`;
}

function mark(text) {
  if (ORPHAN_START.test(text)) return '⚠ ';
  return SIGNALS.some((re) => re.test(text)) ? '» ' : '';
}

/** Agrupa segmentos curtos em blocos (só quando a transcrição é enorme). */
function compactSegments(segments) {
  if (segments.length <= MERGE_ABOVE_SEGMENTS) return segments;
  const blocks = [];
  for (const seg of segments) {
    const last = blocks[blocks.length - 1];
    if (last && seg.start - last.start < BLOCK_SECONDS) {
      blocks[blocks.length - 1] = { ...last, end: seg.end, text: `${last.text} ${seg.text}` };
    } else blocks.push({ ...seg });
  }
  return blocks;
}

/** Transcrição para a IA: "[123.4] » texto" (tempo de início em segundos, com marcas). */
function buildDigest(segments) {
  return compactSegments(segments)
    .map((s) => `[${Number(s.start).toFixed(1)}] ${mark(s.text)}${String(s.text).trim()}`)
    .join('\n');
}

function clampScore(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(10, Math.max(0, v)) : 0;
}

/** Nota final (corte-viral §5.6): média ponderada × penalidade pelo menor score crítico. */
function rankScore(scores) {
  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const weighted = Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + clampScore(scores[k]) * w, 0) / total;
  const floor = Math.min(...['proposition_clarity', 'payoff', 'self_contained', 'truthfulness'].map((k) => clampScore(scores[k])));
  return weighted * (0.7 + (0.3 * floor) / 10);
}

/** Motivo de reprovação (gate) ou null. Média alta nunca esconde hard fail. */
function gateFailure(moment) {
  const fails = (Array.isArray(moment.hard_fails) ? moment.hard_fails : []).filter((f) => HARD_FAILS[f]);
  if (fails.length) return fails.map((f) => HARD_FAILS[f]).join('; ');
  const s = moment.scores || {};
  if (clampScore(s.truthfulness) < MIN_TRUTHFULNESS) return 'pouco fiel ao que foi dito';
  const critical = ['proposition_clarity', 'payoff', 'self_contained'].find((k) => clampScore(s[k]) < MIN_CRITICAL);
  if (critical) return `nota crítica baixa (${critical})`;
  if (![moment.hook, moment.development, moment.payoff].every((t) => typeof t === 'string' && t.trim())) {
    return 'sem gancho, desenvolvimento e fechamento';
  }
  return null;
}

/**
 * Encaixa as bordas nas frases (início da frase do gancho, fim da frase do fechamento) e
 * garante 35–60 s. Devolve null se não couber.
 */
function fitToSentences(range, segments) {
  if (!segments.length) return null;
  const first = [...segments].reverse().find((s) => s.start <= range.start + 0.5) || segments[0];
  const lastIdx = segments.findIndex((s) => s.end >= range.end - 0.5);
  let endIdx = lastIdx < 0 ? segments.length - 1 : lastIdx;
  const { start } = first;
  while (endIdx > 0 && segments[endIdx].end - start > CUT_MAX_SECONDS) endIdx -= 1;
  while (segments[endIdx].end - start < CUT_MIN_SECONDS && endIdx + 1 < segments.length
    && segments[endIdx + 1].end - start <= CUT_MAX_SECONDS) endIdx += 1;
  const { end } = segments[endIdx];
  const length = end - start;
  if (length < CUT_MIN_SECONDS - DURATION_TOLERANCE || length > CUT_MAX_SECONDS + 0.001) return null;
  return { start, end };
}

const overlaps = (a, b) => Math.max(a.start, b.start) < Math.min(a.end, b.end) - 0.5;

/**
 * Do retorno da IA à lista final: gate → nota → bordas nas frases → sem sobreposição → até N.
 * @returns {{ clips: object[], rejected: { title: string, reason: string }[] }}
 */
function selectMoments(moments, segments, { count, durationSeconds, existing = [] }) {
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  const rejected = [];
  const ranked = [];
  for (const m of Array.isArray(moments) ? moments : []) {
    const title = typeof m?.title === 'string' ? m.title.trim().slice(0, 100) : '';
    const start = Number(m?.start);
    const end = Number(m?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      rejected.push({ title, reason: 'tempos inválidos' });
      continue;
    }
    const failure = gateFailure(m);
    if (failure) {
      rejected.push({ title, reason: failure });
      continue;
    }
    const range = fitToSentences({ start, end: Math.min(end, durationSeconds || end) }, sorted);
    if (!range) {
      rejected.push({ title, reason: `não cabe em ${CUT_MIN_SECONDS}–${CUT_MAX_SECONDS} s` });
      continue;
    }
    ranked.push({ ...range, m, title, score: rankScore(m.scores || {}) });
  }
  ranked.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of ranked) {
    if (chosen.length >= count) break;
    if (existing.some((o) => overlaps(o, c))) {
      rejected.push({ title: c.title, reason: 'já sugerido antes' });
      continue;
    }
    if (chosen.some((o) => overlaps(o, c))) {
      rejected.push({ title: c.title, reason: 'sobrepõe um corte melhor' });
      continue;
    }
    chosen.push(c);
  }
  const clips = chosen
    .sort((a, b) => a.start - b.start)
    .map((c, i) => ({
      startSeconds: Math.round(c.start * 1000) / 1000,
      endSeconds: Math.round(c.end * 1000) / 1000,
      title: c.title || null,
      caption: typeof c.m.hook_quote === 'string' ? c.m.hook_quote.trim().slice(0, 300) : null,
      reason: `Gancho: ${c.m.hook} | Desenvolvimento: ${c.m.development} | Fechamento: ${c.m.payoff}`.slice(0, 1000),
      profile: PROFILES[c.m.profile] ? c.m.profile : null,
      score: Math.round(c.score * 10) / 10,
      position: i,
    }));
  return { clips, rejected };
}

/**
 * Mesma interface do videoClipSuggestionService.suggestClips, no método corte-viral.
 * @param {{ generateJson: Function }} llm
 */
function createViralSelector(llm) {
  return async function suggestClips(segments, opts = {}) {
    if (!Array.isArray(segments) || !segments.length) throw new Error('Transcrição vazia: não há trechos para analisar.');
    const count = Math.max(1, Math.min(20, Number(opts.count) || 5));
    const candidates = Math.min(MAX_CANDIDATES, Math.max(count + 4, count * 2));
    const system = buildSystem({ instructions: opts.instructions || 'Conteúdo geral.', count, candidates });
    const existing = Array.isArray(opts.existing) ? opts.existing : [];
    const user = `Título do vídeo: ${opts.title || '(sem título)'}\nDuração: ${Math.round(Number(opts.durationSeconds) || 0)} s${existingBlock(existing)}\n\nTranscrição ([início em segundos] texto):\n${buildDigest(segments)}`;
    const { parsed, provider } = await llm.generateJson({
      system, user, tool: TOOL, maxTokens: MAX_TOKENS,
    });
    const { clips, rejected } = selectMoments(parsed && parsed.moments, segments, {
      count, durationSeconds: Number(opts.durationSeconds) || 0, existing,
    });
    return { clips, provider, rejected };
  };
}

module.exports = {
  createViralSelector, selectMoments, rankScore, gateFailure, fitToSentences, buildDigest, PROFILES, HARD_FAILS,
};
