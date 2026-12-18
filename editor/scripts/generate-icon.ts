// RESSOA: ícones do RessoaApp a partir do logo do site (../public/images/logo.png).
// Recorta o símbolo (coração + balão em "R" + ondas), pinta de branco e põe num quadrado arredondado
// na cor do app. Gera build/icon.png (512), build/icon.ico (Windows), build/icon.icns (Mac) e
// public/icons/ressoa.png (cabeçalho e "Sobre"). Rodar com: npm run icons
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const LOGO = path.resolve("../public/images/logo.png");
const BUILD = path.resolve("build");
const ICONS = path.resolve("public/icons");
/** Faixa de colunas vazias que separa o símbolo do texto "RESSOA". */
const GAP_COLUMNS = 25;
const MARK_SHARE = 0.7;
const CORNER = 0.2246;
const MARGIN = 0.04;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICNS_TYPES: ReadonlyArray<readonly [string, number]> = [
  ["ic11", 32], ["ic12", 64], ["ic07", 128], ["ic08", 256], ["ic13", 256], ["ic09", 512], ["ic10", 1024],
];

/** Símbolo do logo em branco (a opacidade vem do quão escuro é o traço). */
async function whiteMark(): Promise<Canvas> {
  const image = await loadImage(await readFile(LOGO));
  const source = createCanvas(image.width, image.height);
  const sctx = source.getContext("2d");
  sctx.drawImage(image, 0, 0);
  const { data, width, height } = sctx.getImageData(0, 0, image.width, image.height);
  const ink = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return data[i + 3] > 40 && data[i] + data[i + 1] + data[i + 2] < 300;
  };
  const columnHasInk = (x: number) => {
    for (let y = 0; y < height; y++) if (ink(x, y)) return true;
    return false;
  };
  let x0 = 0;
  while (x0 < width && !columnHasInk(x0)) x0++;
  let x1 = x0;
  for (let x = x0, empty = 0; x < width; x++) {
    if (columnHasInk(x)) { x1 = x; empty = 0; } else if (++empty > GAP_COLUMNS) break;
  }
  let y0 = height, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = x0; x <= x1; x++) if (ink(x, y)) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 <= x0 || y1 <= y0) throw new Error(`Símbolo não encontrado em ${LOGO}`);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const mark = createCanvas(w, h);
  const mctx = mark.getContext("2d");
  const out = mctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y + y0) * width + (x + x0)) * 4, o = (y * w + x) * 4;
    const dark = 1 - (data[i] + data[i + 1] + data[i + 2]) / 765;
    out.data[o] = out.data[o + 1] = out.data[o + 2] = 255;
    out.data[o + 3] = Math.round(Math.min(1, dark * 1.15) * data[i + 3]);
  }
  mctx.putImageData(out, 0, 0);
  return mark;
}

function icon(mark: Canvas, size: number): Buffer {
  const canvas = createCanvas(size, size), ctx = canvas.getContext("2d");
  const pad = size * MARGIN;
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - 2 * pad, size - 2 * pad, size * CORNER);
  const fill = ctx.createLinearGradient(0, 0, size, size);
  fill.addColorStop(0, "#22D3D9");
  fill.addColorStop(1, "#0E8F96");
  ctx.fillStyle = fill;
  ctx.fill();
  const scale = Math.min((size * MARK_SHARE) / mark.width, (size * MARK_SHARE) / mark.height);
  const w = mark.width * scale, h = mark.height * scale;
  // Em ícone pequeno o traço fino some: desenha com leve deslocamento para engrossar.
  const thick = size <= 48 ? Math.max(0.6, size / 48) : 0;
  const offsets = thick ? [[0, 0], [thick, 0], [0, thick], [-thick, 0], [0, -thick]] : [[0, 0]];
  for (const [dx, dy] of offsets) ctx.drawImage(mark, (size - w) / 2 + dx, (size - h) / 2 + dy, w, h);
  return canvas.toBuffer("image/png");
}

function ico(png: Map<number, Buffer>): Buffer {
  const header = Buffer.alloc(6 + 16 * ICO_SIZES.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(ICO_SIZES.length, 4);
  let offset = header.length;
  ICO_SIZES.forEach((size, i) => {
    const at = 6 + 16 * i, bytes = png.get(size)!;
    header[at] = header[at + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(bytes.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += bytes.length;
  });
  return Buffer.concat([header, ...ICO_SIZES.map((size) => png.get(size)!)]);
}

function icns(png: Map<number, Buffer>): Buffer {
  const body = Buffer.concat(ICNS_TYPES.map(([type, size]) => {
    const bytes = png.get(size)!, head = Buffer.alloc(8);
    head.write(type, 0, "ascii");
    head.writeUInt32BE(8 + bytes.length, 4);
    return Buffer.concat([head, bytes]);
  }));
  const head = Buffer.alloc(8);
  head.write("icns", 0, "ascii");
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

const mark = await whiteMark();
const sizes = [...new Set([...ICO_SIZES, ...ICNS_TYPES.map(([, size]) => size), 512])];
const png = new Map(sizes.map((size) => [size, icon(mark, size)] as const));
await mkdir(BUILD, { recursive: true });
await mkdir(ICONS, { recursive: true });
await writeFile(path.join(BUILD, "icon.png"), png.get(512)!);
await writeFile(path.join(BUILD, "icon.ico"), ico(png));
await writeFile(path.join(BUILD, "icon.icns"), icns(png));
await writeFile(path.join(ICONS, "ressoa.png"), png.get(256)!);
console.log("Ícones do RessoaApp gerados em build/ e public/icons/ressoa.png");
