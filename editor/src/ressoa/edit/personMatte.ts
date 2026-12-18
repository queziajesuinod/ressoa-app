import { ImageSegmenter } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import type { MediaAsset } from "../../core/types";

// RESSOA: separa a pessoa do fundo, quadro a quadro, para o efeito "pessoa saindo da caixa" do Recorte.
// O MediaPipe Image Segmenter (selfie, Apache 2.0) roda aqui no computador (WebAssembly no pacote, modelo em
// public/ressoa-models); o processo principal manda os quadros e grava o vídeo com transparência.

const MODEL_PATH = `${import.meta.env.BASE_URL}ressoa-models/selfie_segmenter.tflite`;
export const MATTE_INPUT = 256;
const FRAME_BYTES = MATTE_INPUT * MATTE_INPUT * 4;
const MASK_BYTES = MATTE_INPUT * MATTE_INPUT;
const READ_FRAMES = 30;
/** Quanto do quadro anterior fica na máscara (tira o "piscar" da borda). */
const TEMPORAL = 0.35;

let segmenter: Promise<ImageSegmenter> | null = null;
function getSegmenter(): Promise<ImageSegmenter> {
  if (!segmenter) {
    segmenter = ImageSegmenter.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" }, runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false },
    );
    segmenter.catch(() => { segmenter = null; }); // tenta de novo na próxima vez
  }
  return segmenter;
}

/** Máscara da pessoa (0 = fundo, 255 = pessoa) num quadro RGBA 256×256. */
export async function personMask(rgba: Uint8Array): Promise<Uint8Array> {
  const s = await getSegmenter();
  const pixels = new Uint8ClampedArray(FRAME_BYTES);
  pixels.set(rgba.subarray(0, FRAME_BYTES));
  const image = new ImageData(pixels, MATTE_INPUT, MATTE_INPUT);
  const result = s.segment(image);
  try {
    const masks = result.confidenceMasks ?? [];
    // O modelo selfie tem uma saída só (pessoa); se vier [fundo, pessoa], usa a última.
    const person = masks[masks.length - 1];
    if (!person) throw new Error("O modelo não devolveu a máscara.");
    const values = person.getAsFloat32Array();
    const out = new Uint8Array(MASK_BYTES);
    for (let i = 0; i < MASK_BYTES; i += 1) out[i] = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
    return out;
  } finally {
    result.close();
  }
}

export interface MatteRequest { filepath: string; start: number; duration: number; x: number; y: number; side: number; fill?: "branca" }
export interface MatteApi {
  matteStart: (request: MatteRequest) => Promise<{ jobId: string; frames: number } | { asset: MediaAsset }>;
  matteRead: (jobId: string, max: number) => Promise<Uint8Array>;
  matteWrite: (jobId: string, masks: Uint8Array) => Promise<boolean>;
  matteFinish: (jobId: string) => Promise<MediaAsset>;
  matteCancel: (jobId: string) => Promise<boolean>;
}

/** Vídeo com transparência só da pessoa no trecho (já importado e autorizado); o mesmo trecho vem do cache. */
export async function makePersonMatte(api: MatteApi, request: MatteRequest, onProgress?: (done: number, total: number) => void): Promise<MediaAsset> {
  const started = await api.matteStart(request);
  if ("asset" in started) return started.asset;
  const { jobId, frames } = started;
  try {
    let done = 0;
    let previous: Uint8Array | null = null;
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const chunk = await api.matteRead(jobId, READ_FRAMES);
      if (!chunk.length) break;
      const count = Math.floor(chunk.length / FRAME_BYTES);
      const masks = new Uint8Array(count * MASK_BYTES);
      for (let i = 0; i < count; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const mask = await personMask(chunk.subarray(i * FRAME_BYTES, (i + 1) * FRAME_BYTES));
        if (previous) for (let p = 0; p < MASK_BYTES; p += 1) mask[p] = Math.round(mask[p] * (1 - TEMPORAL) + previous[p] * TEMPORAL);
        previous = mask;
        masks.set(mask, i * MASK_BYTES);
      }
      // eslint-disable-next-line no-await-in-loop
      await api.matteWrite(jobId, masks);
      done += count;
      onProgress?.(Math.min(done, frames), frames);
    }
    return await api.matteFinish(jobId);
  } catch (err) {
    await api.matteCancel(jobId).catch(() => false);
    throw err;
  }
}
