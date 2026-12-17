// RESSOA: nomes de pessoas e lugares com MAIÚSCULA na legenda — mesmo nos estilos em minúsculas
// (Pregação) e quando o whisper escreve o nome em minúscula ("mar da galiléia").
// Três fontes: (1) o próprio whisper — palavra com maiúscula no MEIO da frase é nome, e isso vale
// para o vídeo todo; (2) uma lista de nomes bíblicos e lugares (sem palavras comuns ambíguas como
// "atos", "números", "pai"); (3) a correção que a pessoa escreveu com maiúscula. Puro.

const strip = (w: string) => w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Nomes que o whisper costuma escrever em minúscula (chave sem acento, em minúscula). */
const KNOWN_NAMES = new Set([
  // Deus e a fé
  "deus", "jesus", "cristo", "biblia", "jeova", "emanuel", "messias",
  // pessoas da Bíblia
  "pedro", "paulo", "joao", "tiago", "maria", "jose", "moises", "abraao", "isaque", "jaco", "davi", "salomao",
  "elias", "eliseu", "isaias", "jeremias", "ezequiel", "daniel", "jo", "noe", "adao", "eva", "josue", "samuel",
  "saul", "gideao", "sansao", "rute", "ester", "neemias", "esdras", "judas", "lucas", "mateus", "timoteo",
  "filipe", "andre", "tome", "lazaro", "marta", "zaqueu", "nicodemos", "pilatos", "herodes", "barnabe",
  "silas", "lidia", "naama", "jonas", "oseias", "miqueias", "habacuque", "malaquias", "zacarias", "estevao",
  "abel", "caim", "sara", "rebeca", "raquel", "boaz", "absalao", "golias", "jezabel",
  // lugares
  "israel", "jerusalem", "galileia", "jordao", "egito", "babilonia", "samaria", "belem", "nazare", "getsemani",
  "getsemane", "golgota", "calvario", "siao", "judeia", "canaa", "betania", "cafarnaum", "jerico", "sinai",
  "nilo", "roma", "corinto", "efeso", "antioquia", "damasco", "ninive", "sodoma", "gomorra", "eden",
  "brasil", "portugal",
  // livros (os que não são palavras comuns)
  "genesis", "exodo", "levitico", "deuteronomio", "proverbios", "eclesiastes", "apocalipse", "romanos",
  "corintios", "galatas", "efesios", "filipenses", "colossenses", "hebreus", "tessalonicenses",
]);

/** Nomes de duas ou mais palavras: cada palavra (menos ligação) com maiúscula. */
const KNOWN_PHRASES: string[][] = [
  ["espirito", "santo"], ["mar", "morto"], ["mar", "vermelho"], ["mar", "da", "galileia"], ["rio", "jordao"],
  ["monte", "sinai"], ["monte", "das", "oliveiras"], ["sao", "paulo"], ["novo", "testamento"], ["velho", "testamento"],
  ["antigo", "testamento"], ["terra", "prometida"],
];
const LINKS = new Set(["da", "das", "de", "do", "dos"]);

const SENTENCE_END = /[.!?…:]["')\]]*$/;
const startsUpper = (w: string) => /^\p{Lu}/u.test(w.trim().replace(/^[^\p{L}]+/u, ""));

/**
 * Quais palavras são nome próprio (índices, na ordem dada). `corrected`: índices cuja palavra veio
 * de uma correção da pessoa (maiúscula escrita por ela vale).
 */
export function properNounIndexes(words: { word: string }[], corrected: Set<number> = new Set()): Set<number> {
  const out = new Set<number>();
  // (1) aprendidos do whisper: maiúscula no meio da frase (não depois de ponto) em pelo menos metade das vezes
  const seen = new Map<string, { upper: number; total: number }>();
  words.forEach((w, i) => {
    const key = strip(w.word);
    if (key.length < 3) return;
    const sentenceStart = i === 0 || SENTENCE_END.test(words[i - 1].word.trim());
    if (sentenceStart) return;
    const s = seen.get(key) ?? { upper: 0, total: 0 };
    s.total += 1;
    if (startsUpper(w.word)) s.upper += 1;
    seen.set(key, s);
  });
  const learned = new Set([...seen].filter(([, s]) => s.upper > 0 && s.upper * 2 >= s.total).map(([k]) => k));
  words.forEach((w, i) => {
    const key = strip(w.word);
    if (KNOWN_NAMES.has(key) || learned.has(key) || (corrected.has(i) && startsUpper(w.word))) out.add(i);
  });
  // (2) nomes compostos
  for (let i = 0; i < words.length; i += 1) {
    for (const phrase of KNOWN_PHRASES) {
      if (phrase.every((p, k) => strip(words[i + k]?.word ?? "") === p)) {
        phrase.forEach((p, k) => { if (!LINKS.has(p)) out.add(i + k); });
      }
    }
  }
  return out;
}

/** Primeira letra maiúscula (depois de aspas/parênteses), o resto como está. */
export function capitalize(text: string): string {
  return text.replace(/\p{L}/u, (c) => c.toLocaleUpperCase("pt-BR"));
}
