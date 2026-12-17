// RESSOA: partes puras da transcrição local com whisper.cpp (sem Electron/rede — testáveis).

export interface Word {
  word: string;
  start: number;
  end: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
}

/** Binário oficial do whisper.cpp (release com executáveis prontos) + modelo, ambos com SHA-256 fixo. */
export const WHISPER_RELEASE = "b5907";
const RELEASE_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}`;

export interface WhisperAsset {
  url: string;
  sha256: string;
  /** Tamanho aproximado (só para mostrar o progresso quando o servidor não informa). */
  approxBytes: number;
}

const BINARIES: Record<string, WhisperAsset> = {
  // CPU com OpenBLAS (mais rápido que o CPU puro) — Windows x64.
  "win32-x64": {
    url: `${RELEASE_URL}/whisper-blas-bin-x64.zip`,
    sha256: "98a4691eb23a3a2afe91b0773bea5b2b4bcd5e7432a49e588724e84268711f11",
    approxBytes: 21955392,
  },
};

/** Modelo multilíngue "large-v3-turbo" quantizado (q5_0): boa qualidade em português, ~574 MB. */
export const WHISPER_MODEL: WhisperAsset & { file: string } = {
  file: "ggml-large-v3-turbo-q5_0.bin",
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
  sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  approxBytes: 574 * 1024 * 1024,
};

/** Executável para esta plataforma, ou null (ainda sem versão local: usa a nuvem). */
export function whisperBinary(platform: string, arch: string): WhisperAsset | null {
  return BINARIES[`${platform}-${arch}`] ?? null;
}

export function cliName(platform: string): string {
  return platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
}

/** Threads: o whisper rende melhor perto do nº de núcleos físicos (≈ metade dos lógicos). */
export function whisperThreads(logicalCpus: number): number {
  return Math.max(2, Math.min(12, Math.floor(logicalCpus / 2)));
}

/** Argumentos: português, uma palavra por segmento (tempo por palavra), JSON em arquivo, progresso. */
export function whisperArgs(opts: { model: string; input: string; outBase: string; threads: number; language?: string }): string[] {
  return [
    "-m", opts.model,
    "-f", opts.input,
    "-l", opts.language ?? "pt",
    "-t", String(opts.threads),
    "-ml", "1", "-sow", // um segmento por palavra = tempo de cada palavra
    "-oj", "-of", opts.outBase,
    "-pp",
  ];
}

/** "whisper_print_progress_callback: progress =  45%" -> 45 (último valor do pedaço). */
export function parseProgress(chunk: string): number | null {
  const all = [...chunk.matchAll(/progress\s*=\s*(\d{1,3})%/g)];
  if (!all.length) return null;
  return Math.min(100, Number(all[all.length - 1][1]));
}

const NOISE = /^\s*[[(].*[\])]\s*$/; // [MÚSICA], (risos), [_BEG_]…

/** JSON do whisper-cli (-oj com -ml 1) -> palavras com tempo, em segundos. */
export function parseWhisperJson(json: unknown): { language: string | null; words: Word[] } {
  const root = (json && typeof json === "object" ? json : {}) as {
    result?: { language?: unknown };
    transcription?: { offsets?: { from?: unknown; to?: unknown }; text?: unknown }[];
  };
  const items = Array.isArray(root.transcription) ? root.transcription : [];
  const words: Word[] = [];
  for (const item of items) {
    const text = typeof item?.text === "string" ? item.text.trim() : "";
    const from = Number(item?.offsets?.from);
    const to = Number(item?.offsets?.to);
    if (!text || NOISE.test(text) || !Number.isFinite(from) || !Number.isFinite(to)) continue;
    const start = from / 1000;
    const end = Math.max(start, to / 1000);
    // "-sow" às vezes deixa duas palavras juntas: divide o tempo entre elas.
    const parts = text.split(/\s+/).filter(Boolean);
    const step = (end - start) / parts.length;
    parts.forEach((word, i) => words.push({ word, start: start + i * step, end: start + (i + 1) * step }));
  }
  words.sort((a, b) => a.start - b.start);
  const language = typeof root.result?.language === "string" ? root.result.language : null;
  return { language, words };
}

const SENTENCE_END = /[.!?…]["')\]]*$/;
const PAUSE_SECONDS = 1.2;
const MAX_SEGMENT_WORDS = 40;

/** Agrupa as palavras em frases (para a IA escolher os cortes): fim de frase, pausa ou tamanho. */
export function wordsToSegments(words: Word[]): Segment[] {
  const segments: Segment[] = [];
  let current: Word[] = [];
  const flush = () => {
    if (!current.length) return;
    segments.push({ start: current[0].start, end: current[current.length - 1].end, text: current.map((w) => w.word).join(" ") });
    current = [];
  };
  words.forEach((w, i) => {
    const prev = current[current.length - 1];
    if (prev && w.start - prev.end > PAUSE_SECONDS) flush();
    current.push(w);
    const next = words[i + 1];
    if (SENTENCE_END.test(w.word) || current.length >= MAX_SEGMENT_WORDS || !next) flush();
  });
  return segments;
}
