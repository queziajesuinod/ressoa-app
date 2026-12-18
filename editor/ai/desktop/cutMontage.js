// Ressoa Desktop: montagem de um corte com VÁRIOS trechos reais (método corte-viral, clip-builder).
// O corte não precisa ser contínuo: pode pular enrolação/repetição e abrir com o highlight.
// Este arquivo só confere e encaixa o que a IA propôs — nunca inventa trecho.

const { CUT_MIN_SECONDS, CUT_MAX_SECONDS } = require('./videoTypes');

const MAX_PIECES = 6;
/** Trecho menor que isto não é uma frase: é picote (no meio, cai; na ponta, reprova). */
const MIN_PIECE_SECONDS = 3;
/** Todos os trechos do corte vêm da mesma fala: no máximo esta distância entre o 1º e o último. */
const MAX_SPAN_SECONDS = 600;
/** Trechos seguidos com folga menor que isto viram um só (não é salto de verdade). */
const JOIN_GAP_SECONDS = 0.6;
const DURATION_TOLERANCE = 2;
const EDGE = 0.5;

const ROLES = Object.freeze(['gancho', 'contexto', 'desenvolvimento', 'prova', 'virada', 'payoff']);

const pieceLength = (p) => p.end - p.start;
const totalLength = (pieces) => pieces.reduce((sum, p) => sum + pieceLength(p), 0);
const overlaps = (a, b) => Math.max(a.start, b.start) < Math.min(a.end, b.end) - EDGE;

// A IA às vezes devolve o papel em inglês ou com outra palavra: aceita os sinônimos comuns.
const ROLE_ALIASES = Object.freeze({
  hook: 'gancho', abertura: 'gancho', highlight: 'gancho', destaque: 'gancho',
  context: 'contexto', setup: 'contexto',
  development: 'desenvolvimento', desenvolve: 'desenvolvimento', mecanismo: 'desenvolvimento',
  proof: 'prova', evidencia: 'prova', exemplo: 'prova',
  turn: 'virada', twist: 'virada',
  fechamento: 'payoff', closing: 'payoff', conclusao: 'payoff', resolucao: 'payoff',
});

function normalizeRole(role) {
  if (typeof role !== 'string') return null;
  const key = role.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (ROLES.includes(key)) return key;
  return ROLE_ALIASES[key] || null;
}

/** Trechos propostos pela IA (ordem em que tocam). Sem `segments`, usa start/end (corte contínuo). */
function proposedPieces(moment) {
  const raw = Array.isArray(moment?.segments) && moment.segments.length
    ? moment.segments
    : [{ start: moment?.start, end: moment?.end }];
  return raw.map((p) => ({
    start: Number(p?.start),
    end: Number(p?.end),
    role: normalizeRole(p?.role),
  }));
}

/** Índices da frase onde o trecho começa (início da 1ª frase) e termina (fim da última frase). */
function sentenceSpan(piece, sentences) {
  let startIdx = 0;
  for (let i = 0; i < sentences.length && sentences[i].start <= piece.start + EDGE; i += 1) startIdx = i;
  let endIdx = sentences.findIndex((s, i) => i >= startIdx && s.end >= piece.end - EDGE);
  if (endIdx < 0) endIdx = sentences.length - 1;
  return { startIdx, endIdx: Math.max(startIdx, endIdx) };
}

const toRange = (span, sentences, role = null) => ({ start: sentences[span.startIdx].start, end: sentences[span.endIdx].end, role });
const spanLength = (span, sentences) => sentences[span.endIdx].end - sentences[span.startIdx].start;
const spansTotal = (spans, sentences) => spans.reduce((sum, s) => sum + spanLength(s, sentences), 0);

/** Emenda trechos em sequência no vídeo (o 2º começa na frase seguinte, sem pausa): não é salto. */
function joinAdjacent(spans, roles, sentences) {
  const joined = [];
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    const last = joined[joined.length - 1];
    const follows = last && (span.startIdx === last.span.endIdx + 1 || span.startIdx === last.span.endIdx)
      && sentences[span.startIdx].start - sentences[last.span.endIdx].end < JOIN_GAP_SECONDS;
    if (follows) joined[joined.length - 1] = { span: { ...last.span, endIdx: Math.max(last.span.endIdx, span.endIdx) }, role: last.role };
    else joined.push({ span, role: roles[i] });
  }
  return joined;
}

/** Passou de 60 s: tira frases do fim do trecho mais longo que não é o fechamento (o último). */
function trimToMax(spans, sentences, maxSeconds) {
  let current = spans;
  while (spansTotal(current, sentences) > maxSeconds + 0.001) {
    const longest = current
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => (i < current.length - 1 || current.length === 1) && s.endIdx > s.startIdx)
      .sort((a, b) => spanLength(b.s, sentences) - spanLength(a.s, sentences))[0];
    if (!longest) return null;
    current = current.map((s, k) => (k === longest.i ? { ...s, endIdx: s.endIdx - 1 } : s));
  }
  return current;
}

/** Curto demais: estende o fechamento com as frases seguintes (sem invadir outro trecho). */
function extendToMin(spans, sentences, maxSeconds) {
  let current = spans;
  const lastIdx = current.length - 1;
  while (spansTotal(current, sentences) < CUT_MIN_SECONDS) {
    const last = current[lastIdx];
    const next = last.endIdx + 1;
    if (next >= sentences.length) break;
    const nextRange = { start: sentences[next].start, end: sentences[next].end };
    if (current.some((s, k) => k !== lastIdx && overlaps(toRange(s, sentences), nextRange))) break;
    if (spansTotal(current, sentences) + (sentences[next].end - sentences[last.endIdx].end) > maxSeconds) break;
    current = current.map((s, k) => (k === lastIdx ? { ...last, endIdx: next } : s));
  }
  return current;
}

/**
 * Confere e encaixa nas frases os trechos de um corte (1 trecho = corte contínuo).
 * `maxSeconds` maior que 60 = rascunho: o ajuste palavra a palavra (3ª passada) reduz depois.
 * @returns {{ pieces: { start: number, end: number, role: string|null }[] } | { error: string }}
 */
function fitPieces(moment, sentences, durationSeconds, { maxSeconds = CUT_MAX_SECONDS } = {}) {
  if (!sentences.length) return { error: 'transcrição vazia' };
  // Trecho com tempo quebrado sai; o corte só é recusado se não sobrar nenhum.
  const proposed = proposedPieces(moment).filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.end > p.start);
  if (!proposed.length) return { error: 'tempos inválidos' };
  if (proposed.length > MAX_PIECES) return { error: `mais de ${MAX_PIECES} trechos (picotado demais)` };
  const limit = durationSeconds > 0 ? durationSeconds : Infinity;
  const joined = joinAdjacent(
    proposed.map((p) => sentenceSpan({ start: p.start, end: Math.min(p.end, limit) }, sentences)),
    proposed.map((p) => p.role),
    sentences,
  );
  let spans = joined.map((j) => j.span);
  const ranges = spans.map((s) => toRange(s, sentences));
  if (ranges.some((r, i) => ranges.slice(0, i).some((o) => overlaps(o, r)))) return { error: 'a montagem repete um trecho' };
  const reach = Math.max(...ranges.map((r) => r.end)) - Math.min(...ranges.map((r) => r.start));
  if (spans.length > 1 && reach > MAX_SPAN_SECONDS) return { error: 'junta trechos distantes demais (contextos diferentes)' };

  spans = trimToMax(spans, sentences, maxSeconds);
  if (!spans) return { error: `não cabe em ${CUT_MIN_SECONDS}–${maxSeconds} s` };
  spans = extendToMin(spans, sentences, maxSeconds);
  const all = spans.map((s, i) => toRange(s, sentences, joined[i].role));
  // Enchimento solto no meio ("sabe, queridos") sai; gancho ou fechamento curto demais reprova.
  const pieces = all.filter((p, i) => i === 0 || i === all.length - 1 || pieceLength(p) >= MIN_PIECE_SECONDS);
  if (pieces.length > 1 && pieces.some((p) => pieceLength(p) < MIN_PIECE_SECONDS)) {
    return { error: `trecho com menos de ${MIN_PIECE_SECONDS} s (picote)` };
  }
  const total = totalLength(pieces);
  if (total < CUT_MIN_SECONDS - DURATION_TOLERANCE || total > maxSeconds + 0.001) {
    return { error: `não cabe em ${CUT_MIN_SECONDS}–${maxSeconds} s` };
  }
  return { pieces };
}

/** Algum trecho de A se sobrepõe a algum trecho de B? */
function piecesOverlap(a, b) {
  return a.some((x) => b.some((y) => overlaps(x, y)));
}

module.exports = {
  fitPieces, piecesOverlap, proposedPieces, totalLength, normalizeRole, ROLES, MAX_PIECES, MAX_SPAN_SECONDS, MIN_PIECE_SECONDS,
};
