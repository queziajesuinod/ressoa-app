// RESSOA: prévia do recorte num canvas pequeno (aba Recorte e Estudar edição) — fundo, sombra e a caixa com um
// quadro do corte, com as mesmas contas do Aplicar.
import { drawFrameShadow, framePixels } from "../../core/visual";
import { frameFor, placement, type RecorteSettings } from "./recorte";

export function drawRecortePreview(
  ctx: CanvasRenderingContext2D,
  settings: RecorteSettings,
  frame: HTMLImageElement | null,
  bgImage: HTMLImageElement | null,
  width: number,
): void {
  const k = width / 1080;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = settings.background.color;
  ctx.fillRect(0, 0, 1080, 1920);
  if (settings.background.kind === "imagem" && bgImage) {
    const s = Math.max(1080 / bgImage.naturalWidth, 1920 / bgImage.naturalHeight);
    const w = bgImage.naturalWidth * s, h = bgImage.naturalHeight * s;
    ctx.drawImage(bgImage, (1080 - w) / 2, (1920 - h) / 2, w, h);
  }
  const shape = settings.shape === "auto" ? "alta" : settings.shape;
  const fr = frameFor(shape, settings);
  const px = framePixels(fr, 1080, 1920);
  drawFrameShadow(ctx, px, fr.shadow, 1080, k);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(px.x, px.y, px.w, px.h, px.r);
  ctx.clip();
  if (frame) {
    const keep = 1 - settings.cropTop - settings.cropBottom;
    const layer = { width: frame.naturalWidth, height: frame.naturalHeight * keep };
    const p = placement({ canvas: { width: 1080, height: 1920 }, layer, box: { x: px.x, y: px.y, w: px.w, h: px.h } }, 0.5, 0.45, 1, shape === "larga" ? 0.5 : 0.4);
    const contain = Math.min(1080 / layer.width, 1920 / layer.height);
    const dw = layer.width * contain * p.scale, dh = layer.height * contain * p.scale;
    ctx.drawImage(frame, 0, frame.naturalHeight * settings.cropTop, layer.width, layer.height, 540 + p.x - dw / 2, 960 + p.y - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = "#3a3d46";
    ctx.fillRect(px.x, px.y, px.w, px.h);
  }
  ctx.restore();
}
