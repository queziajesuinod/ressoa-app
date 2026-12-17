import { spawn } from "node:child_process";

// RESSOA: quadros pequenos do vídeo em alguns instantes, para a tela achar o rosto do pregador
// (MediaPipe, no computador) e tirar a legenda de cima dele. Nada sai do computador.

/** Quadros por pedido (um corte tem ~10). */
export const MAX_FACE_FRAMES = 40;
/**
 * Largura do quadro. O modelo é de rosto PERTO: no quadro inteiro 16:9 de um culto o pregador sai
 * pequeno e não é achado; recortado só no que aparece no 9:16, é achado (medido: 3 de 3 quadros).
 */
const FRAME_WIDTH = 360;

/** Recorte do quadro, em fração do vídeo (0–1): a parte que aparece na tela do corte. */
export interface FrameCrop { x: number; y: number; w: number; h: number }

/** Valida o recorte pedido pela tela; inválido = quadro inteiro. */
export function parseCrop(input: unknown): FrameCrop | null {
  const c = (input && typeof input === "object" ? input : null) as Partial<FrameCrop> | null;
  if (!c) return null;
  const v = [c.x, c.y, c.w, c.h].map(Number);
  if (v.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return null;
  const [x, y, w, h] = v;
  return w > 0.05 && h > 0.05 && x + w <= 1.0001 && y + h <= 1.0001 ? { x, y, w, h } : null;
}
const FRAME_TIMEOUT_MS = 20_000;

/** Valida os instantes pedidos pela tela (segundos do vídeo original). */
export function parseFrameTimes(input: unknown, duration = Infinity): number[] {
  if (!Array.isArray(input)) throw new Error("Instantes inválidos.");
  return input
    .map(Number)
    .filter((t) => Number.isFinite(t) && t >= 0 && t <= duration)
    .slice(0, MAX_FACE_FRAMES);
}

/** Um quadro JPEG (base64) no instante `seconds`, com busca rápida (-ss antes de -i). */
function grabFrame(ffmpegPath: string, file: string, seconds: number, crop: FrameCrop | null, signal?: AbortSignal): Promise<string | null> {
  const f = (n: number) => n.toFixed(4);
  const cropFilter = crop ? `crop=iw*${f(crop.w)}:ih*${f(crop.h)}:iw*${f(crop.x)}:ih*${f(crop.y)},` : "";
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, [
      "-nostdin", "-hide_banner", "-loglevel", "error",
      "-ss", seconds.toFixed(3), "-i", file, "-frames:v", "1",
      "-vf", `${cropFilter}scale=${FRAME_WIDTH}:-2`, "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "6", "-",
    ], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => proc.kill(), FRAME_TIMEOUT_MS);
    const onAbort = () => proc.kill();
    signal?.addEventListener("abort", onAbort, { once: true });
    proc.stdout.on("data", (c: Buffer) => chunks.push(c));
    proc.on("error", () => resolve(null));
    proc.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      const data = Buffer.concat(chunks);
      resolve(code === 0 && data.length ? data.toString("base64") : null);
    });
  });
}

/** Quadros nos instantes pedidos, 3 por vez. Quadro que falhar vem null (o rosto é estimado pelos outros). */
export async function grabFrames(ffmpegPath: string, file: string, times: number[], crop: FrameCrop | null = null, signal?: AbortSignal): Promise<{ t: number; jpeg: string | null }[]> {
  const out: { t: number; jpeg: string | null }[] = new Array(times.length);
  let next = 0;
  const worker = async () => {
    while (next < times.length) {
      const i = next;
      next += 1;
      // eslint-disable-next-line no-await-in-loop
      out[i] = { t: times[i], jpeg: signal?.aborted ? null : await grabFrame(ffmpegPath, file, times[i], crop, signal) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, times.length) }, worker));
  return out;
}
