// RESSOA: rosto em vários instantes do vídeo para o Recorte (caixa alta/larga e acompanhar quem fala).
// Pega quadros pequenos do miolo do vídeo (60% do meio, onde fica quem fala) e acha o rosto com o MediaPipe,
// no computador; nenhuma imagem sai dele. Falhou? O recorte usa a caixa alta e o centro.
import { detectFaceBoxes } from "../captions/faceDetect";
import { fromCrop, type SourceRect } from "../captions/faceZone";
import type { FaceSample } from "./recorte";
import { needsSideLook } from "./followSpeaker";

type Frames = (request: { filepath: string; times: number[]; crop?: SourceRect }) => Promise<{ t: number; jpeg: string | null }[]>;

/** Pedido do processo principal: até 40 quadros por vez. */
const BATCH = 40;
const CENTER: SourceRect = { x: 0.2, y: 0, w: 0.6, h: 1 };
const cache = new Map<string, FaceSample>();

export async function analyzeRecorteFaces(
  filepath: string,
  times: number[],
  frames: Frames,
  onProgress?: (done: number, total: number) => void,
  region: SourceRect = CENTER,
): Promise<FaceSample[]> {
  const key = (t: number) => `${filepath}|${region.x},${region.w}|${t}`;
  const missing = times.filter((t) => !cache.has(key(t)));
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH);
    // eslint-disable-next-line no-await-in-loop
    const shots = await frames({ filepath, times: batch, crop: region });
    // eslint-disable-next-line no-await-in-loop
    const boxes = await detectFaceBoxes(shots.map((s) => s.jpeg));
    batch.forEach((t, j) => {
      const box = boxes[j];
      cache.set(key(t), { t, face: box ? fromCrop(box, region) : null });
    });
    onProgress?.(Math.min(missing.length, i + BATCH), missing.length);
  }
  return times.map((t) => cache.get(key(t))).filter((s): s is FaceSample => !!s);
}

const LEFT: SourceRect = { x: 0, y: 0, w: 0.6, h: 1 };
const RIGHT: SourceRect = { x: 0.4, y: 0, w: 0.6, h: 1 };

/**
 * Onde está a pessoa principal em cada instante, no quadro INTEIRO (para sempre enquadrar quem fala): olha o meio e,
 * só onde o rosto sumiu ou chegou perto da borda, também a esquerda e a direita; fica com o maior rosto.
 */
export async function analyzeSpeakerTrack(
  filepath: string,
  times: number[],
  frames: Frames,
  onProgress?: (done: number, total: number) => void,
): Promise<FaceSample[]> {
  const center = await analyzeRecorteFaces(filepath, times, frames, onProgress);
  const edge = center.filter(needsSideLook).map((s) => s.t);
  if (!edge.length) return center;
  const [left, right] = [await analyzeRecorteFaces(filepath, edge, frames, undefined, LEFT), await analyzeRecorteFaces(filepath, edge, frames, undefined, RIGHT)];
  const area = (s?: FaceSample) => (s?.face ? s.face.width * s.face.height : 0);
  const byTime = (list: FaceSample[]) => new Map(list.map((s) => [s.t, s]));
  const l = byTime(left), r = byTime(right);
  return center.map((s) => {
    if (!needsSideLook(s)) return s;
    let best = s;
    for (const x of [l.get(s.t), r.get(s.t)]) if (x && area(x) > area(best)) best = x;
    return best;
  });
}
