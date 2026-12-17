// RESSOA: frases curtas, com tempo, para a IA escolher os cortes.
// A transcrição local (whisper.cpp) quase não tem pontuação e as palavras vêm coladas (sem pausa
// entre elas): agrupar só por ponto final gerava "frases" de 40 palavras (20 s ou mais), e a IA não
// tinha onde começar nem terminar um trecho. Aqui cada linha é uma frase curta (até ~7 s).
// Puro: testável sem Electron.

/** `pause`: pausa real no áudio depois da palavra (medida em pauses.ts). */
export interface PhraseWord { word: string; start: number; end: number; pause?: boolean }
export interface Phrase { start: number; end: number; text: string }

const SENTENCE_END = /[.!?…]["')\]]*$/;
const CLAUSE_END = /[,;:]["')\]]*$/;
/** Pausa entre palavras que já separa uma frase. */
const PAUSE_SECONDS = 0.35;
const MAX_WORDS = 14;
const MAX_SECONDS = 7;
/** Vírgula só fecha a frase se ela já tiver pelo menos isto de palavras. */
const MIN_WORDS_AT_COMMA = 6;
/**
 * Sem pontuação, a frase quebra ANTES de um conectivo que costuma abrir oração (depois de algumas
 * palavras): as bordas caem no começo das ideias, não no meio delas.
 */
const STARTERS = new Set(["mas", "porque", "porém", "então", "quando", "sabe", "olha", "agora", "isso", "e", "ou", "se", "como", "ele", "ela", "eu", "você", "nós", "deus", "jesus", "irmãos", "queridos"]);
const MIN_WORDS_BEFORE_STARTER = 7;
/** Pausa real só fecha a frase com pelo menos isto de palavras e se a última não for artigo/conectivo. */
const MIN_WORDS_AT_PAUSE = 3;
const DANGLING = new Set(["mas", "e", "se", "que", "porque", "o", "a", "os", "as", "um", "uma", "de", "do", "da", "dos", "das", "em", "no", "na", "pra", "para", "com", "por", "ao"]);
/** Palavra "esticada" além disto é erro de tempo do whisper (música/silêncio): fica sozinha. */
const STRETCHED_WORD_SECONDS = 2.5;

export function wordsToPhrases(words: PhraseWord[]): Phrase[] {
  const sorted = words
    .filter((w) => w && typeof w.word === "string" && w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
    .sort((a, b) => a.start - b.start);
  const phrases: Phrase[] = [];
  let current: PhraseWord[] = [];
  const flush = () => {
    if (!current.length) return;
    phrases.push({ start: current[0].start, end: current[current.length - 1].end, text: current.map((w) => w.word.trim()).join(" ") });
    current = [];
  };

  for (const w of sorted) {
    const prev = current[current.length - 1];
    const stretched = w.end - w.start > STRETCHED_WORD_SECONDS;
    const startsClause = current.length >= MIN_WORDS_BEFORE_STARTER && STARTERS.has(w.word.trim().toLowerCase().replace(/[^\p{L}]/gu, ""));
    if (prev && (w.start - prev.end > PAUSE_SECONDS || stretched || startsClause || w.end - current[0].start > MAX_SECONDS)) flush();
    current.push(w);
    const text = w.word.trim();
    // Pausa real no áudio depois da palavra fecha a frase (sem picotar nem parar em artigo/conectivo).
    const pauseCloses = w.pause && current.length >= MIN_WORDS_AT_PAUSE && !DANGLING.has(text.toLowerCase().replace(/[^\p{L}]/gu, ""));
    if (stretched || SENTENCE_END.test(text) || current.length >= MAX_WORDS || pauseCloses
      || (CLAUSE_END.test(text) && current.length >= MIN_WORDS_AT_COMMA)) flush();
  }
  flush();
  return phrases;
}

/** Frase da transcrição até este tamanho fica como está (mantém a pontuação da nuvem). */
const KEEP_SEGMENT_SECONDS = 8;

/**
 * O que a IA lê: as frases da transcrição, quebrando as longas demais em frases curtas
 * pelas palavras (sem palavras dentro, a frase fica como está).
 */
export function phrasesForAi(segments: Phrase[], words: PhraseWord[]): Phrase[] {
  if (!segments.length) return wordsToPhrases(words);
  const sorted = [...words].sort((a, b) => a.start - b.start);
  let cursor = 0;
  const out: Phrase[] = [];
  for (const seg of [...segments].sort((a, b) => a.start - b.start)) {
    if (seg.end - seg.start <= KEEP_SEGMENT_SECONDS) {
      out.push(seg);
      continue;
    }
    while (cursor < sorted.length && sorted[cursor].start < seg.start - 0.05) cursor += 1;
    const inside: PhraseWord[] = [];
    for (let i = cursor; i < sorted.length && sorted[i].start < seg.end; i += 1) inside.push(sorted[i]);
    out.push(...(inside.length ? wordsToPhrases(inside) : [seg]));
  }
  return out;
}
