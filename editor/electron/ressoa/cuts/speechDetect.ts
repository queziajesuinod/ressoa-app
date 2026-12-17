import { spawn } from "node:child_process";

// RESSOA (Fase 2b): separa FALA de CANTO/MÚSICA no áudio do culto, antes de transcrever.
// Regra simples (por enquanto): fala tem pausas curtas e muita variação de volume (sílabas);
// louvor/banda é som contínuo. Pregação com teclado ao fundo ainda tem as pausas da voz.
// Plano: trocar por uma IA de áudio local (YAMNet/ONNX) — ver docs/PLANO-DESKTOP.md.

export interface TimeRange {
  start: number;
  end: number;
}

export const FRAME_SECONDS = 0.05; // 50 ms por quadro de volume
const SAMPLE_RATE = 8000;

export const SPEECH_RULES = Object.freeze({
  windowSeconds: 3,
  /** Quadros abaixo de (pico da janela − dipDb) contam como "pausa". */
  dipDb: 15,
  /** Fala: pelo menos esta fração de pausas na janela… */
  minPauseRatio: 0.12,
  /** …ou variação de volume (desvio padrão em dB) acima disto. */
  minStdDb: 7,
  /** Janela mais baixa que isto (dB) é silêncio. */
  silenceDb: -45,
  /** Suavização: rótulo de cada segundo pela maioria em ±smoothSeconds. */
  smoothSeconds: 4,
  /** Trechos de fala separados por menos que isto (s) viram um só. */
  mergeGapSeconds: 12,
  /** Fala mais curta que isto (s) entre músicas é descartada (ex.: "vamos orar" do ministro de louvor). */
  minSpeechSeconds: 30,
});

type Label = "speech" | "music" | "silence";

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

/** Classifica cada segundo do áudio a partir do volume (dB) por quadro de 50 ms. */
export function classifySeconds(frameDb: ArrayLike<number>, rules = SPEECH_RULES): Label[] {
  const perSecond = Math.round(1 / FRAME_SECONDS);
  const windowFrames = rules.windowSeconds * perSecond;
  const seconds = Math.floor(frameDb.length / perSecond);
  const raw: Label[] = [];
  for (let s = 0; s < seconds; s += 1) {
    const center = s * perSecond + perSecond / 2;
    const from = Math.max(0, Math.round(center - windowFrames / 2));
    const to = Math.min(frameDb.length, from + windowFrames);
    const values: number[] = [];
    for (let i = from; i < to; i += 1) values.push(frameDb[i]);
    const sorted = [...values].sort((a, b) => a - b);
    const peak = percentile(sorted, 0.9);
    if (peak < rules.silenceDb) {
      raw.push("silence");
      continue;
    }
    const pauseRatio = values.filter((v) => v < peak - rules.dipDb).length / values.length;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const std = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
    raw.push(pauseRatio >= rules.minPauseRatio || std >= rules.minStdDb ? "speech" : "music");
  }
  // Suavização: maioria entre fala e música na vizinhança (silêncio não vota).
  return raw.map((label, s) => {
    if (label === "silence") return label;
    let speech = 0;
    let music = 0;
    for (let k = Math.max(0, s - rules.smoothSeconds); k <= Math.min(raw.length - 1, s + rules.smoothSeconds); k += 1) {
      if (raw[k] === "speech") speech += 1;
      else if (raw[k] === "music") music += 1;
    }
    return speech >= music ? "speech" : "music";
  });
}

/** Trechos de fala (segundos do vídeo original), já unidos e sem pedaços curtos demais. */
export function speechRegions(labels: Label[], rules = SPEECH_RULES): TimeRange[] {
  const raw: TimeRange[] = [];
  labels.forEach((label, s) => {
    if (label !== "speech") return;
    const last = raw[raw.length - 1];
    if (last && s - last.end <= rules.mergeGapSeconds) last.end = s + 1;
    else raw.push({ start: s, end: s + 1 });
  });
  return raw.filter((r) => r.end - r.start >= rules.minSpeechSeconds);
}

/**
 * Junta quadros finos em quadros `factor` vezes maiores (média da potência, em dB).
 * Uma leitura de 10 ms serve às pausas (10 ms) e à separação fala/canto (50 ms).
 */
export function aggregateLevels(levelsDb: ArrayLike<number>, factor: number): Float32Array {
  const out = new Float32Array(Math.floor(levelsDb.length / factor));
  for (let i = 0; i < out.length; i += 1) {
    let power = 0;
    for (let k = 0; k < factor; k += 1) power += 10 ** (levelsDb[i * factor + k] / 10);
    out[i] = 10 * Math.log10(power / factor + 1e-12);
  }
  return out;
}

/** Lê o volume por quadro (padrão 50 ms) decodificando o áudio com o ffmpeg (PCM 8 kHz mono). */
export function readFrameLevels(ffmpegPath: string, audioPath: string, signal?: AbortSignal, frameSeconds = FRAME_SECONDS): Promise<Float32Array> {
  const SAMPLES_PER_FRAME = Math.max(1, Math.round(SAMPLE_RATE * frameSeconds));
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ["-nostdin", "-hide_banner", "-loglevel", "error", "-i", audioPath, "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-"], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const levels: number[] = [];
    let carry: Buffer = Buffer.alloc(0);
    let sumSquares = 0;
    let count = 0;
    let stderr = "";
    const onAbort = () => proc.kill();
    signal?.addEventListener("abort", onAbort, { once: true });

    proc.stdout.on("data", (chunk: Buffer) => {
      const data = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const usable = data.length - (data.length % 2);
      for (let i = 0; i < usable; i += 2) {
        const sample = data.readInt16LE(i) / 32768;
        sumSquares += sample * sample;
        count += 1;
        if (count === SAMPLES_PER_FRAME) {
          levels.push(20 * Math.log10(Math.sqrt(sumSquares / count) + 1e-6));
          sumSquares = 0;
          count = 0;
        }
      }
      carry = data.subarray(usable);
    });
    proc.stderr.on("data", (c: Buffer) => { stderr = (stderr + c.toString()).slice(-2000); });
    proc.on("error", reject);
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) return reject(new Error("Geração de cortes cancelada."));
      if (code !== 0) return reject(new Error(`Falha ao analisar o áudio: ${stderr.trim().slice(-300)}`));
      resolve(Float32Array.from(levels));
    });
  });
}

/** Filtro do ffmpeg que junta só os trechos de fala (para transcrever só a fala). */
export function speechSelectFilter(regions: TimeRange[]): string {
  const parts = regions.map((r) => `between(t,${r.start.toFixed(3)},${r.end.toFixed(3)})`).join("+");
  return `aselect='${parts}',asetpts=N/SR/TB`;
}

/** Converte um tempo do áudio "só fala" (emendado) de volta para o tempo do vídeo original. */
export function createTimeMap(regions: TimeRange[]): (t: number) => number {
  const offsets: number[] = [];
  let total = 0;
  for (const r of regions) {
    offsets.push(total);
    total += r.end - r.start;
  }
  return (t: number) => {
    for (let i = regions.length - 1; i >= 0; i -= 1) {
      if (t >= offsets[i]) return Math.min(regions[i].end, regions[i].start + (t - offsets[i]));
    }
    return regions.length ? regions[0].start : t;
  };
}

/** Tira de `ranges` os trechos de `remove` (ex.: fala menos vídeos informativos). */
export function subtractRanges(ranges: TimeRange[], remove: TimeRange[]): TimeRange[] {
  let out = ranges.map((r) => ({ ...r }));
  for (const cut of remove) {
    out = out.flatMap((r) => {
      if (cut.end <= r.start || cut.start >= r.end) return [r];
      return [{ start: r.start, end: cut.start }, { start: cut.end, end: r.end }].filter((x) => x.end - x.start >= 1);
    });
  }
  return out;
}
