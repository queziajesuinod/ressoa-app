import type { Clip } from "../core/types";
import { applyTextFont, applyTextShadow, drawUnderline, fillTextBackground, shadowPadding } from "../ressoa/captions/textFont"; // RESSOA (Fase 5)
import { getCropPixels, applyChromaKey, applyShapeMask } from "../core/visual";
import { applyColorAdjustments } from "../core/color";
interface Layer {
  canvas: HTMLCanvasElement;
  key: string;
  width: number;
  height: number;
}
const cache = new Map<string, Layer>();
export function clearPreviewLayers(keepIds: Set<string>) {
  for (const id of cache.keys()) if (!keepIds.has(id)) cache.delete(id);
}
function canvasFor(
  clip: Clip,
  key: string,
  width: number,
  height: number,
): Layer {
  let layer = cache.get(clip.id);
  if (!layer) {
    layer = {
      canvas: document.createElement("canvas"),
      key: "",
      width,
      height,
    };
    cache.set(clip.id, layer);
  }
  if (layer.canvas.width !== width || layer.canvas.height !== height) {
    layer.canvas.width = width;
    layer.canvas.height = height;
    layer.key = "";
  }
  layer.width = width;
  layer.height = height;
  return layer;
}
function adjust(layer: Layer, clip: Clip) {
  const a = clip.adjustments;
  if (
    !clip.chromaKey?.enabled &&
    !clip.mask &&
    a.brightness === 0 &&
    a.contrast === 1 &&
    a.saturation === 1 &&
    a.temperature === 0
  )
    return;
  const context = layer.canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = context.getImageData(
    0,
    0,
    layer.canvas.width,
    layer.canvas.height,
  );
  applyChromaKey(pixels.data, clip.chromaKey);
  applyShapeMask(
    pixels.data,
    layer.canvas.width,
    layer.canvas.height,
    clip.mask,
  );
  applyColorAdjustments(pixels.data, a);
  context.putImageData(pixels, 0, 0);
}
export function imagePreviewLayer(
  clip: Clip,
  source: HTMLImageElement | HTMLVideoElement,
  nativeWidth: number,
  nativeHeight: number,
  frame?: number,
): HTMLCanvasElement {
  const crop = getCropPixels(
    { width: nativeWidth, height: nativeHeight },
    clip.crop,
  );
  const width = crop.width,
    height = crop.height;
  const clock =
    frame ?? (source instanceof HTMLVideoElement ? source.currentTime : 0);
  const key = JSON.stringify([
    source.src,
    Math.floor(clock * 120) / 120,
    clip.crop,
    clip.chromaKey,
    clip.mask,
    clip.adjustments,
    width,
    height,
  ]);
  const layer = canvasFor(clip, key, width, height);
  if (layer.key !== key) {
    const context = layer.canvas.getContext("2d", {
      willReadFrequently: true,
    })!;
    context.clearRect(0, 0, width, height);
    context.drawImage(source, -crop.x, -crop.y, nativeWidth, nativeHeight);
    adjust(layer, clip);
    layer.key = key;
  }
  return layer.canvas;
}
// RESSOA (Fase 5): o canvas não espera a fonte carregar — conta as cargas para invalidar o cache.
let fontGeneration = 0;
if (typeof document !== "undefined" && document.fonts) {
  document.fonts.addEventListener("loadingdone", () => { fontGeneration += 1; });
}

export function textPreviewLayer(clip: Clip): {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
} {
  const style = clip.text!;
  const cachedKey = JSON.stringify([
    fontGeneration, // RESSOA (Fase 5): redesenha quando uma fonte termina de carregar
    style,
    clip.crop,
    clip.chromaKey,
    clip.mask,
    clip.adjustments,
  ]);
  const cached = cache.get(clip.id);
  if (cached?.key === cachedKey) return cached;
  // RESSOA (Fase 5): fonte, peso, itálico, espaçamento e sombra iguais aos da exportação.
  const context = document.createElement("canvas").getContext("2d")!;
  applyTextFont(context, style);
  const lines = style.text.split("\n");
  const padding = Math.ceil(style.fontSize * 0.25 + style.strokeWidth) + shadowPadding(style),
    width = Math.max(
      2,
      Math.ceil(
        Math.max(...lines.map((line) => context.measureText(line).width), 1),
      ) +
        padding * 2,
    ),
    lineHeight = style.fontSize * 1.3,
    height = Math.max(2, Math.ceil(lineHeight * lines.length + padding * 2));
  const key = cachedKey;
  const crop = getCropPixels({ width, height }, clip.crop);
  const layer = canvasFor(
    clip,
    key,
    Math.min(8192, crop.width),
    Math.min(8192, crop.height),
  );
  if (layer.key !== key) {
    const ctx = layer.canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    ctx.save();
    ctx.translate(-crop.x, -crop.y);
    fillTextBackground(ctx, style, width, height); // RESSOA (Fase 7): cantos arredondados
    applyTextFont(ctx, style);
    ctx.textAlign = style.align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = style.color;
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = style.strokeWidth * 2;
    ctx.lineJoin = "round";
    const x =
      style.align === "left"
        ? padding
        : style.align === "right"
          ? width - padding
          : width / 2;
    lines.forEach((line, i) => {
      const y = padding + lineHeight * (i + 0.5);
      applyTextShadow(ctx, style);
      if (style.strokeWidth > 0) ctx.strokeText(line, x, y);
      if (style.strokeWidth > 0) applyTextShadow(ctx, { ...style, shadow: undefined });
      ctx.fillText(line, x, y);
      drawUnderline(ctx, style, line, x, y); // RESSOA (Fase 6b)
      ctx.fillStyle = style.color;
    });
    ctx.restore();
    adjust(layer, clip);
    layer.key = key;
  }
  return { canvas: layer.canvas, width: crop.width, height: crop.height };
}
