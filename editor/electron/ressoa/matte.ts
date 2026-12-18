import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { MediaAsset } from "../../src/core/types";
import { findMediaTool } from "../media";

// RESSOA: "pessoa saindo da caixa" do Recorte — um vídeo com transparência só da pessoa, por trecho do corte.
// O processo principal lê os quadros do trecho (um quadrado em volta de quem fala, 256×256) com o ffmpeg; a
// tela separa a pessoa com o MediaPipe (no computador) e devolve a máscara; aqui o ffmpeg junta máscara e
// vídeo num WebM VP9 com alfa (o mesmo formato dos overlays). Fica guardado: o mesmo trecho não é refeito.

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

export const MATTE_INPUT = 256;
export const MATTE_OUTPUT = 720;
export const MATTE_FPS = 30;
export const MATTE_FRAME_BYTES = MATTE_INPUT * MATTE_INPUT * 4;
export const MATTE_MASK_BYTES = MATTE_INPUT * MATTE_INPUT;
const MAX_SECONDS = 180;
const MAX_READ_FRAMES = 60;
const QUEUE_HIGH = 120 * MATTE_FRAME_BYTES;
const VERSION = 1;

/** Trecho do vídeo e o quadrado (pixels do vídeo original) onde está quem fala. "branca" = só a silhueta, em branco. */
export interface MatteRequest { filepath: string; start: number; duration: number; x: number; y: number; side: number; fill?: "branca" }

export function parseMatteRequest(input: unknown, isAllowed: (file: unknown) => file is string): MatteRequest {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (!isAllowed(r.filepath)) throw new Error("Vídeo não autorizado.");
  const start = Number(r.start), duration = Number(r.duration);
  const x = Number(r.x), y = Number(r.y), side = Number(r.side);
  if (!Number.isFinite(start) || start < 0) throw new Error("Início inválido.");
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) throw new Error(`O trecho para recortar a pessoa precisa ter até ${MAX_SECONDS} s.`);
  if (![x, y, side].every(Number.isInteger) || x < 0 || y < 0 || side < 16 || side > 8192) throw new Error("Área inválida.");
  return { filepath: r.filepath as string, start, duration, x, y, side, ...(r.fill === "branca" ? { fill: "branca" as const } : {}) };
}

const crop = (r: MatteRequest) => `crop=${r.side}:${r.side}:${r.x}:${r.y}`;
const num = (n: number) => n.toFixed(3);

/** Quadros que o modelo olha (RGBA 256×256, 30 por segundo). */
export function decodeArgs(r: MatteRequest): string[] {
  return ["-v", "error", "-nostdin", "-ss", num(r.start), "-t", num(r.duration), "-i", r.filepath, "-an",
    "-vf", `fps=${MATTE_FPS},${crop(r)},scale=${MATTE_INPUT}:${MATTE_INPUT}:flags=area,format=rgba`,
    "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"];
}

/** Vídeo da pessoa com alfa: o mesmo quadrado em 720×720 + a máscara (cinza) que chega pela entrada padrão. */
export function encodeArgs(r: MatteRequest, out: string): string[] {
  // Silhueta branca: a cor sólida no lugar do vídeo (a máscara é a mesma).
  const source = r.fill === "branca"
    ? ["-f", "lavfi", "-i", `color=c=white:s=${MATTE_OUTPUT}x${MATTE_OUTPUT}:r=${MATTE_FPS}:d=${num(r.duration)}`]
    : ["-ss", num(r.start), "-t", num(r.duration), "-i", r.filepath];
  const video = r.fill === "branca"
    ? `[0:v]format=yuva420p[v];`
    : `[0:v]fps=${MATTE_FPS},${crop(r)},scale=${MATTE_OUTPUT}:${MATTE_OUTPUT}:flags=lanczos,format=yuva420p[v];`;
  return ["-v", "error", "-nostdin", "-y",
    ...source,
    "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${MATTE_INPUT}x${MATTE_INPUT}`, "-framerate", String(MATTE_FPS), "-i", "pipe:0",
    "-filter_complex",
    video +
    `[1:v]scale=${MATTE_OUTPUT}:${MATTE_OUTPUT}:flags=bicubic,gblur=sigma=1.6,format=gray[m];[v][m]alphamerge[o]`,
    "-map", "[o]", "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "4M",
    "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-auto-alt-ref", "0", "-f", "webm", out];
}

export function matteKey(r: MatteRequest, mtimeMs: number, size: number): string {
  return createHash("sha1").update(JSON.stringify([VERSION, path.resolve(r.filepath), mtimeMs, size, num(r.start), num(r.duration), r.x, r.y, r.side, ...(r.fill ? [r.fill] : [])])).digest("hex").slice(0, 24);
}

interface Job {
  decoder: ChildProcess;
  encoder: ChildProcess;
  queue: Buffer[];
  queued: number;
  ended: boolean;
  failure: string;
  encodeDone: Promise<void>;
  waiting: (() => void) | null;
  tmp: string;
  out: string;
}

export function registerMatteIPC({ handle, isAllowedFile, root, importAsset }: {
  handle: Handle;
  isAllowedFile: (file: unknown) => file is string;
  /** Pasta onde ficam os vídeos da pessoa. */
  root: () => string;
  /** Importa o arquivo pronto como mídia autorizada do projeto. */
  importAsset: (file: string) => Promise<MediaAsset>;
}) {
  const jobs = new Map<string, Job>();
  const job = (id: unknown): Job => {
    const found = typeof id === "string" ? jobs.get(id) : undefined;
    if (!found) throw new Error("Recorte da pessoa não encontrado (foi cancelado?).");
    return found;
  };
  const stop = async (id: string) => {
    const j = jobs.get(id);
    if (!j) return;
    jobs.delete(id);
    j.decoder.kill();
    j.encoder.kill();
    j.waiting?.();
    await rm(j.tmp, { force: true }).catch(() => {});
  };

  handle("ressoa:matte-start", async (input: unknown) => {
    const r = parseMatteRequest(input, isAllowedFile);
    const info = await stat(r.filepath);
    const dir = root();
    await mkdir(dir, { recursive: true });
    const out = path.join(dir, `${matteKey(r, info.mtimeMs, info.size)}.alpha.webm`);
    if (await stat(out).then((s) => s.size > 0, () => false)) return { asset: await importAsset(out) };
    const ffmpeg = await findMediaTool("ffmpeg");
    const tmp = path.join(dir, `${randomUUID()}.tmp.webm`);
    const decoder = spawn(ffmpeg, decodeArgs(r), { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const encoder = spawn(ffmpeg, encodeArgs(r, tmp), { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    const id = randomUUID();
    let encodeErr = "";
    encoder.stderr?.on("data", (d: Buffer) => { encodeErr = (encodeErr + d.toString()).slice(-2000); });
    const j: Job = {
      decoder, encoder, queue: [], queued: 0, ended: false, failure: "", tmp, out, waiting: null,
      encodeDone: new Promise<void>((resolve, reject) => {
        encoder.on("error", reject);
        encoder.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Não deu para gravar o vídeo da pessoa (${encodeErr.trim().split("\n").pop() || code}).`))));
      }),
    };
    j.encodeDone.catch(() => {});
    let decodeErr = "";
    decoder.stderr?.on("data", (d: Buffer) => { decodeErr = (decodeErr + d.toString()).slice(-2000); });
    decoder.stdout?.on("data", (chunk: Buffer) => {
      j.queue.push(chunk);
      j.queued += chunk.length;
      if (j.queued > QUEUE_HIGH) decoder.stdout?.pause();
      j.waiting?.();
    });
    decoder.on("error", (err) => { j.failure = err.message; j.ended = true; j.waiting?.(); });
    decoder.on("close", (code) => {
      if (code !== 0 && !j.failure) j.failure = `Não deu para ler o vídeo (${decodeErr.trim().split("\n").pop() || code}).`;
      j.ended = true;
      j.waiting?.();
    });
    jobs.set(id, j);
    return { jobId: id, frames: Math.max(1, Math.round(r.duration * MATTE_FPS)) };
  });

  // Quadros para a tela (vazio = acabou). A tela pede de pouco em pouco: a memória não enche.
  handle("ressoa:matte-read", async (id: unknown, max: unknown) => {
    const j = job(id);
    const limit = Math.max(1, Math.min(MAX_READ_FRAMES, Math.floor(Number(max)) || 1)) * MATTE_FRAME_BYTES;
    while (j.queued < MATTE_FRAME_BYTES && !j.ended) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => { j.waiting = resolve; });
      j.waiting = null;
      if (!jobs.has(id as string)) throw new Error("Recorte da pessoa cancelado.");
    }
    if (j.failure) throw new Error(j.failure);
    const whole = Math.min(limit, Math.floor(j.queued / MATTE_FRAME_BYTES) * MATTE_FRAME_BYTES);
    if (!whole) return new Uint8Array(0);
    const all = Buffer.concat(j.queue);
    j.queue = [all.subarray(whole)];
    j.queued = all.length - whole;
    if (j.queued < QUEUE_HIGH / 2) j.decoder.stdout?.resume();
    return new Uint8Array(all.subarray(0, whole));
  });

  handle("ressoa:matte-write", async (id: unknown, masks: unknown) => {
    const j = job(id);
    if (!(masks instanceof Uint8Array) || masks.length % MATTE_MASK_BYTES !== 0) throw new Error("Máscara inválida.");
    const stdin = j.encoder.stdin;
    if (!stdin || stdin.destroyed) throw new Error("O gravador do vídeo da pessoa parou.");
    if (!stdin.write(Buffer.from(masks.buffer, masks.byteOffset, masks.byteLength))) await new Promise<void>((resolve) => stdin.once("drain", resolve));
    return true;
  });

  handle("ressoa:matte-finish", async (id: unknown) => {
    const j = job(id);
    j.encoder.stdin?.end();
    try {
      await j.encodeDone;
      await rename(j.tmp, j.out);
    } finally {
      jobs.delete(id as string);
      await rm(j.tmp, { force: true }).catch(() => {});
    }
    return importAsset(j.out);
  });

  handle("ressoa:matte-cancel", async (id: unknown) => {
    if (typeof id === "string") await stop(id);
    return true;
  });

  return {
    cancelAll() {
      for (const id of [...jobs.keys()]) void stop(id);
    },
  };
}
