import type { Clip, MediaAsset } from "../../core/types";

// RESSOA: onde o rosto do pregador fica NA TELA 9:16 de um corte — para a legenda não sentar em
// cima da boca nem dos olhos (ideia estudada na fabrica: "o texto não senta em cima da boca").
// Puro: recebe as caixas do rosto (achadas pelo MediaPipe em alguns quadros) e devolve a faixa
// vertical a evitar, em pixels do quadro do corte.

/** Caixa do rosto num quadro do vídeo original, em fração (0–1) da largura/altura. */
export interface FaceBox { x: number; y: number; width: number; height: number }
/** Faixa vertical da tela a evitar (px no quadro do corte, ex.: 1080×1920). */
export interface FaceZone { top: number; bottom: number }

/** Amostras por corte: o bastante para achar o rosto sem demorar. */
export const FACE_SAMPLES_PER_CUT = 10;
/** O rosto precisa aparecer em pelo menos esta fração dos quadros (senão, sem desvio). */
const MIN_FACE_SHARE = 0.4;
/** Folga em volta do rosto: a boca está no fim da caixa e o zoom da Edição aproxima até ~15%. */
const ZONE_MARGIN = 0.18;

/** Parte do vídeo original (fração 0–1) que aparece na tela do corte. */
export interface SourceRect { x: number; y: number; w: number; h: number }

/** O que do vídeo aparece no quadro do corte (a imagem cabe inteira e é multiplicada pela escala). */
export function visibleSourceRect(clip: Pick<Clip, "transform">, asset: Pick<MediaAsset, "width" | "height">, canvas: { width: number; height: number }): SourceRect {
  if (!asset.width || !asset.height) return { x: 0, y: 0, w: 1, h: 1 };
  const fit = Math.min(canvas.width / asset.width, canvas.height / asset.height);
  const w = asset.width * fit * (clip.transform.scale || 1);
  const h = asset.height * fit * (clip.transform.scale || 1);
  const left = canvas.width / 2 + (clip.transform.x || 0) - w / 2;
  const top = canvas.height / 2 + (clip.transform.y || 0) - h / 2;
  const x0 = Math.max(0, -left / w);
  const x1 = Math.min(1, (canvas.width - left) / w);
  const y0 = Math.max(0, -top / h);
  const y1 = Math.min(1, (canvas.height - top) / h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Caixa achada num quadro RECORTADO (fração do recorte) → fração do vídeo original. */
export function fromCrop(box: FaceBox, crop: SourceRect): FaceBox {
  return { x: crop.x + box.x * crop.w, y: crop.y + box.y * crop.h, width: box.width * crop.w, height: box.height * crop.h };
}

/** Instantes (segundos do vídeo original) para amostrar o rosto, espalhados pelos trechos do corte. */
export function faceSampleTimes(videoClips: Pick<Clip, "sourceIn" | "duration" | "speed">[], samples = FACE_SAMPLES_PER_CUT): number[] {
  const pieces = videoClips.map((c) => ({ from: c.sourceIn, length: c.duration * (c.speed > 0 ? c.speed : 1) })).filter((p) => p.length > 0);
  const total = pieces.reduce((s, p) => s + p.length, 0);
  if (!total) return [];
  const out: number[] = [];
  for (let k = 0; k < samples; k += 1) {
    let at = ((k + 0.5) / samples) * total;
    for (const p of pieces) {
      if (at <= p.length) { out.push(Math.round((p.from + at) * 100) / 100); break; }
      at -= p.length;
    }
  }
  return out;
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];

/**
 * Faixa do rosto na tela do corte. `boxes` tem uma entrada por quadro amostrado (null = sem rosto).
 * A imagem é desenhada como no editor: cabe inteira ("contain") e é multiplicada pela escala do clipe.
 */
export function faceZoneOnCanvas(
  boxes: (FaceBox | null)[],
  clip: Pick<Clip, "transform">,
  asset: Pick<MediaAsset, "width" | "height">,
  canvas: { width: number; height: number },
): FaceZone | null {
  const found = boxes.filter((b): b is FaceBox => !!b && b.height > 0);
  if (!boxes.length || found.length / boxes.length < MIN_FACE_SHARE || !asset.width || !asset.height) return null;
  const fit = Math.min(canvas.width / asset.width, canvas.height / asset.height);
  const shownHeight = asset.height * fit * (clip.transform.scale || 1);
  const centerY = canvas.height / 2 + (clip.transform.y || 0);
  const toCanvas = (fy: number) => centerY + (fy - 0.5) * shownHeight;
  const tops = found.map((b) => toCanvas(b.y)).sort((a, b) => a - b);
  const bottoms = found.map((b) => toCanvas(b.y + b.height)).sort((a, b) => a - b);
  const faceHeight = percentile(bottoms, 0.5) - percentile(tops, 0.5);
  const top = Math.max(0, percentile(tops, 0.15) - faceHeight * ZONE_MARGIN);
  const bottom = Math.min(canvas.height, percentile(bottoms, 0.85) + faceHeight * ZONE_MARGIN);
  return bottom > top ? { top: Math.round(top), bottom: Math.round(bottom) } : null;
}

/**
 * Onde o bloco de legenda começa (topo, px) para não cobrir o rosto: fica onde o modelo quer se não
 * encosta no rosto; senão vai para baixo do rosto (se couber) ou para cima, o mais perto possível.
 */
export function avoidFaceTop(preferredTop: number, blockHeight: number, zone: FaceZone | undefined, safe: { top: number; bottom: number }, gap = 24): number {
  if (!zone) return preferredTop;
  const overlaps = preferredTop < zone.bottom + gap && preferredTop + blockHeight > zone.top - gap;
  if (!overlaps) return preferredTop;
  const below = zone.bottom + gap;
  const above = zone.top - gap - blockHeight;
  const fitsBelow = below + blockHeight <= safe.bottom;
  const fitsAbove = above >= safe.top;
  if (fitsBelow && fitsAbove) return Math.abs(below - preferredTop) <= Math.abs(above - preferredTop) ? below : above;
  if (fitsBelow) return below;
  if (fitsAbove) return above;
  return preferredTop; // rosto ocupa a tela inteira (close): fica onde estava
}
