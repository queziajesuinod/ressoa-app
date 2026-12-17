// RESSOA: pausas REAIS da fala, medidas no áudio — onde uma emenda pode cair sem decepar palavra.
// O whisper (principalmente o local) marca o tempo das palavras coladas umas nas outras e termina a
// palavra na vogal: a consoante final ("s", "t") ainda soa 0,2–0,3 s depois. Cortar no tempo dele
// corta a fala no ar. Aqui o volume é lido a cada 10 ms e o que fica abaixo do limiar LOCAL (entre o
// fundo e a voz daquele trecho) por um tempinho é pausa. Puro: testável sem áudio.

export interface Silence { start: number; end: number }
export interface PausedWord { word: string; start: number; end: number; pause?: boolean; energy?: number }

/** Volume lido a cada 10 ms. */
export const PAUSE_HOP_SECONDS = 0.01;
/** Silêncio mais curto que isto é só o vão entre sílabas, não pausa. */
const MIN_SILENCE_SECONDS = 0.12;
/** Limiar recalculado a cada bloco, olhando a vizinhança (o culto muda de volume: fala, banda, oração). */
const BLOCK_SECONDS = 10;
const NEIGHBORHOOD_SECONDS = 30;
/** Limiar = fundo + 30% do caminho até a voz (fundo = p10, voz = p90 da vizinhança). */
const THRESHOLD_SHARE = 0.3;
/** Pausa fica pelo menos isto abaixo da voz: num trecho sem respiro (p10 = voz), sílaba fraca não vira pausa. */
const MIN_DIP_DB = 12;
const FLOOR_DB = -70;

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fundo (p10) e voz (p90) de cada bloco de 10 s, olhando a vizinhança de 30 s. */
function localRanges(levelsDb: ArrayLike<number>, hop: number): { block: number; low: number[]; high: number[] } {
  const n = levelsDb.length;
  const block = Math.max(1, Math.round(BLOCK_SECONDS / hop));
  const half = Math.round(NEIGHBORHOOD_SECONDS / hop / 2);
  const step = Math.max(1, Math.round(0.05 / hop)); // amostra a vizinhança a cada 50 ms (rápido em vídeo de 2 h)
  const low: number[] = [];
  const high: number[] = [];
  for (let b = 0; b * block < n; b += 1) {
    const center = b * block + block / 2;
    const from = Math.max(0, Math.round(center - half));
    const to = Math.min(n, Math.round(center + half));
    const sample: number[] = [];
    for (let i = from; i < to; i += step) sample.push(Math.max(FLOOR_DB, levelsDb[i]));
    sample.sort((x, y) => x - y);
    low.push(percentile(sample, 0.1));
    high.push(percentile(sample, 0.9));
  }
  return { block, low, high };
}

/** Trechos de silêncio (segundos) a partir do volume em dB por quadro de `hop` segundos. */
export function silencesFromLevels(levelsDb: ArrayLike<number>, hop = PAUSE_HOP_SECONDS): Silence[] {
  const n = levelsDb.length;
  if (!n) return [];
  const { block, low, high } = localRanges(levelsDb, hop);
  const thresholds = low.map((l, b) => Math.min(l + THRESHOLD_SHARE * (high[b] - l), high[b] - MIN_DIP_DB));
  const minFrames = Math.round(MIN_SILENCE_SECONDS / hop);
  const silences: Silence[] = [];
  let runStart = -1;
  for (let i = 0; i <= n; i += 1) {
    const quiet = i < n && levelsDb[i] < thresholds[Math.floor(i / block)];
    if (quiet && runStart < 0) runStart = i;
    if (!quiet && runStart >= 0) {
      if (i - runStart >= minFrames) silences.push({ start: round2(runStart * hop), end: round2(i * hop) });
      runStart = -1;
    }
  }
  return silences;
}

/**
 * Volume da voz em cada palavra, de 0 (baixo) a 1 (alto) RELATIVO ao trecho: a mesma palavra dita
 * mais alto que o normal daquele pedaço entra com mais força na legenda. Usa o pico (p80) dos quadros
 * da palavra — o whisper erra a borda, e a média puxaria o silêncio para dentro.
 */
export function wordEnergy<T extends PausedWord>(words: T[], levelsDb: ArrayLike<number>, hop = PAUSE_HOP_SECONDS): T[] {
  const n = levelsDb.length;
  if (!n) return words;
  const { block, low, high } = localRanges(levelsDb, hop);
  return words.map((w) => {
    const from = Math.max(0, Math.floor(w.start / hop));
    const to = Math.min(n, Math.max(from + 1, Math.ceil(w.end / hop)));
    if (from >= n) return w;
    const frames: number[] = [];
    for (let i = from; i < to; i += 1) frames.push(levelsDb[i]);
    frames.sort((x, y) => x - y);
    const peak = percentile(frames, 0.8);
    const b = Math.min(low.length - 1, Math.floor(from / block));
    // Voz normal do trecho (p90) = 0,5; LOUDER_DB acima = 1; do fundo até a voz normal = 0 a 0,5.
    const voice = high[b];
    const floor = Math.max(low[b], voice - 30);
    const energy = peak >= voice
      ? 0.5 + 0.5 * Math.min(1, (peak - voice) / LOUDER_DB)
      : voice > floor ? 0.5 * Math.max(0, (peak - floor) / (voice - floor)) : 0.5;
    return { ...w, energy: Math.round(Math.min(1, Math.max(0, energy)) * 100) / 100 };
  });
}

/** Palavra este tanto acima da voz normal do trecho já entra com força máxima. */
const LOUDER_DB = 10;

/** Primeiro silêncio que termina em ou depois de t (busca binária; lista em ordem). */
function firstEndingAfter(silences: Silence[], t: number): number {
  let lo = 0;
  let hi = silences.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (silences[mid].end < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Pausa de pelo menos isto entre duas palavras conta como lugar de emenda. */
const WORD_PAUSE_SECONDS = 0.15;
/** Folga ao redor da fronteira entre as palavras (o tempo do whisper não é exato). */
const BOUNDARY_SLACK_SECONDS = 0.3;

/**
 * Marca `pause: true` na palavra seguida de uma pausa real no áudio (as outras ficam sem o campo).
 * Cada pausa pertence a UMA fronteira: a da palavra cujo fim está mais perto do COMEÇO do silêncio
 * (onde a voz parou). Medido num culto: o whisper põe palavra curta ("o", "e") antes da pausa que na
 * fala vem depois dela ("mares ‖ o chamado" saía "mares o ‖ chamado"); pelo meio da pausa errava.
 */
export function markWordPauses<T extends PausedWord>(words: T[], silences: Silence[]): T[] {
  const sorted = [...words].sort((a, b) => a.start - b.start).map((w) => {
    const { pause: _old, ...rest } = w;
    return rest as T;
  });
  if (!sorted.length) return sorted;
  const ends = sorted.map((w) => w.end);
  const flagged = new Set<number>();
  for (const s of silences) {
    if (s.end - s.start < WORD_PAUSE_SECONDS) continue;
    const mid = s.start;
    let lo = 0;
    let hi = ends.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ends[m] < mid) lo = m + 1;
      else hi = m;
    }
    const i = [lo - 1, lo].filter((k) => k >= 0).sort((x, y) => Math.abs(ends[x] - mid) - Math.abs(ends[y] - mid))[0];
    if (Math.abs(ends[i] - mid) <= BOUNDARY_SLACK_SECONDS) flagged.add(i);
  }
  return sorted.map((w, i) => (flagged.has(i) ? { ...w, pause: true } : w));
}

/** Respiro de silêncio que fica antes da 1ª palavra e depois da última (a emenda não fica "colada"). */
const LEAD_SECONDS = 0.1;
const TAIL_SECONDS = 0.15;
/** Até onde a borda procura o silêncio (o "s" final arrasta; o começo pode ter vindo atrasado). */
const START_SEARCH_SECONDS = 0.5;
const END_SEARCH_SECONDS = 0.6;

/**
 * Encosta as bordas do trecho no silêncio de verdade: o começo logo antes da voz começar e o fim
 * logo depois da voz acabar (nunca no meio da fala). Sem silêncio perto, a borda fica onde estava.
 * `floor`/`ceil` impedem invadir o trecho vizinho.
 */
export function snapToSilence<T extends { start: number; end: number }>(piece: T, silences: Silence[], floor = 0, ceil = Infinity): T {
  if (!silences.length) return piece;
  let start = piece.start;
  let end = piece.end;
  // Começo: o último silêncio que acaba até onde a voz começa (procurando um pouco para trás).
  let before: Silence | null = null;
  for (let k = firstEndingAfter(silences, piece.start - START_SEARCH_SECONDS); k < silences.length && silences[k].end <= piece.start + 0.15; k += 1) {
    before = silences[k];
  }
  if (before) start = Math.max(floor, before.start, before.end - LEAD_SECONDS);
  // Fim: o primeiro silêncio depois de onde o whisper diz que a palavra acaba (o "s" final ainda soa).
  for (let k = firstEndingAfter(silences, piece.end - 0.15); k < silences.length && silences[k].start <= piece.end + END_SEARCH_SECONDS; k += 1) {
    end = Math.min(ceil, silences[k].end, Math.max(piece.end, silences[k].start) + TAIL_SECONDS);
    break;
  }
  return end - start > 0.2 ? { ...piece, start, end } : piece;
}

/** Pausa a partir da qual a fala é "outro trecho" para o alinhamento. */
const ALIGN_SILENCE_SECONDS = 0.2;
/** Folga para casar a pausa com a palavra cujo fim está perto do começo dela. */
const ALIGN_SLACK_SECONDS = 0.5;
/** Uma palavra precisa de pelo menos isto de voz. */
const MIN_WORD_SECONDS = 0.08;
/** O começo medido pelo DTW chega em média isto depois de a voz começar. */
const MEASURED_ONSET_LAG = 0.12;

/**
 * Alinha os tempos das palavras ao ÁUDIO. Medido num corte transcrito no computador: o whisper põe
 * palavras dentro das pausas ("Israel ‖ existe algo" saía com "existe algo" no meio do silêncio) e
 * termina a palavra em média 0,19 s depois de a voz parar — a legenda não acompanhava a fala.
 * As pausas reais dividem a fala em trechos com voz; as palavras de cada trecho são encaixadas nele
 * (mesma ordem e mesma proporção de duração). Sem pausas medidas, nada muda.
 */
export function alignWordsToSpeech<T extends PausedWord>(words: T[], silences: Silence[], opts: { measuredStarts?: boolean } = {}): T[] {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  if (sorted.length < 2 || !silences.length) return sorted;
  const ends = sorted.map((w) => w.end);
  const starts = sorted.map((w) => w.start);
  // Fronteira = índice da última palavra antes de cada pausa (fim mais perto do começo dela), em ordem.
  const cuts: { k: number; silence: Silence }[] = [];
  for (const s of [...silences].sort((a, b) => a.start - b.start)) {
    if (s.end - s.start < ALIGN_SILENCE_SECONDS) continue;
    let k: number | undefined;
    if (opts.measuredStarts) {
      // Começos MEDIDOS (DTW, chegam ~0,1 s depois da voz): a fronteira é a última palavra que começa
      // antes da pausa — a seguinte tem de começar perto do fim dela.
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (starts[m] < s.start + MEASURED_ONSET_LAG) lo = m + 1;
        else hi = m;
      }
      const cand = lo - 1;
      if (cand >= 0 && cand < sorted.length - 1 && Math.abs(starts[cand + 1] - s.end) <= ALIGN_SLACK_SECONDS + 0.3) k = cand;
    } else {
      let lo = 0;
      let hi = ends.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (ends[m] < s.start) lo = m + 1;
        else hi = m;
      }
      k = [lo - 1, lo].filter((i) => i >= 0 && i < sorted.length - 1)
        .sort((x, y) => Math.abs(ends[x] - s.start) - Math.abs(ends[y] - s.start))[0];
      if (k !== undefined && Math.abs(ends[k] - s.start) > ALIGN_SLACK_SECONDS) k = undefined;
    }
    if (k === undefined) continue;
    const last = cuts[cuts.length - 1];
    if (last && (k <= last.k || s.start < last.silence.end)) continue;
    cuts.push({ k, silence: s });
  }
  if (!cuts.length) return sorted;
  // Trecho com voz curto demais para as palavras dele (a pausa casou com a palavra errada): junta
  // com o próximo em vez de espremer — melhor um trecho maior que palavras de 10 ms.
  const kept: typeof cuts = [];
  let segFirst = 0;
  for (const cut of cuts) {
    const voicedStart = kept.length ? kept[kept.length - 1].silence.end : sorted[0].start;
    const count = cut.k - segFirst + 1;
    if (cut.silence.start - voicedStart >= MIN_WORD_SECONDS * count) {
      kept.push(cut);
      segFirst = cut.k + 1;
    }
  }
  const out = sorted.map((w) => ({ ...w }));
  let first = 0;
  for (let c = 0; c <= kept.length; c += 1) {
    const lastIdx = c < kept.length ? kept[c].k : sorted.length - 1;
    if (lastIdx < first) continue;
    let voicedStart = c === 0 ? sorted[first].start : kept[c - 1].silence.end;
    let voicedEnd = c < kept.length ? kept[c].silence.start : Math.max(sorted[lastIdx].end, voicedStart + MIN_WORD_SECONDS * (lastIdx - first + 1));
    // Começo do vídeo: o whisper põe as primeiras palavras dentro do silêncio de abertura; fim idem.
    if (c === 0) {
      const opening = silences.find((s) => s.end - s.start >= ALIGN_SILENCE_SECONDS && s.start <= voicedStart + 0.05 && s.end > voicedStart && s.end < voicedEnd - MIN_WORD_SECONDS * (lastIdx - first + 1));
      if (opening) voicedStart = opening.end;
    }
    if (c === kept.length) {
      const closing = silences.find((s) => s.end - s.start >= ALIGN_SILENCE_SECONDS && s.start < voicedEnd && s.end >= voicedEnd - 0.05 && s.start > voicedStart + MIN_WORD_SECONDS * (lastIdx - first + 1));
      if (closing) voicedEnd = closing.start;
    }
    const from = sorted[first].start;
    const to = sorted[lastIdx].end;
    if (to > from && voicedEnd > voicedStart) {
      const scale = (voicedEnd - voicedStart) / (to - from);
      for (let i = first; i <= lastIdx; i += 1) {
        out[i] = {
          ...out[i],
          start: round3(voicedStart + (sorted[i].start - from) * scale),
          end: round3(voicedStart + (sorted[i].end - from) * scale),
        };
      }
    }
    first = lastIdx + 1;
  }
  return out;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
