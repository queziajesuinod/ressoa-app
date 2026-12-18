import type { TextStyle } from "../../core/types";

// RESSOA (Fase 5): fontes da legenda e o "jeito de desenhar" compartilhado pelo preview (canvas do
// navegador) e pela exportação (@napi-rs/canvas) — os dois precisam dar o MESMO resultado.

export interface CaptionFont {
  family: string;
  file: string;
  /** Faixa de peso (fontes variáveis) ou peso único. */
  weights: [number, number];
  /** A própria face já é itálica (não aplicar itálico sintético). */
  italicFace?: boolean;
  kind: "sans" | "serif" | "condensada" | "manuscrita";
}

/** Fontes embutidas (licença OFL/Apache, em public/fonts/ressoa). */
export const CAPTION_FONTS: readonly CaptionFont[] = [
  { family: "Archivo Black", file: "ArchivoBlack-Regular.ttf", weights: [900, 900], kind: "sans" },
  { family: "Inter", file: "Inter.ttf", weights: [100, 900], kind: "sans" },
  { family: "Archivo Narrow", file: "ArchivoNarrow.ttf", weights: [400, 700], kind: "condensada" },
  { family: "Playfair Display Italic", file: "PlayfairDisplay-Italic.ttf", weights: [400, 900], italicFace: true, kind: "serif" },
  { family: "Fraunces", file: "Fraunces.ttf", weights: [100, 900], kind: "serif" },
  { family: "Fraunces Italic", file: "Fraunces-Italic.ttf", weights: [100, 900], italicFace: true, kind: "serif" },
  { family: "Permanent Marker", file: "PermanentMarker-Regular.ttf", weights: [400, 400], kind: "manuscrita" },
];

const FALLBACKS = `"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Arial Unicode MS", sans-serif`;

export function textWeight(style: TextStyle): number {
  const w = Number(style.weight);
  return Number.isFinite(w) && w >= 100 && w <= 1000 ? Math.round(w) : style.bold ? 700 : 400;
}

/** Itálico sintético só quando a face não é itálica de fábrica. */
export function wantsItalic(style: TextStyle): boolean {
  if (!style.italic) return false;
  return !CAPTION_FONTS.some((f) => f.family === style.fontFamily && f.italicFace);
}

/** String `font` do canvas (igual no preview e na exportação). */
export function canvasFont(style: TextStyle): string {
  const family = style.fontFamily.replace(/["'\\;\n\r]/g, "").trim() || "sans-serif";
  return `${wantsItalic(style) ? "italic " : ""}${textWeight(style)} ${style.fontSize}px "${family}", ${FALLBACKS}`;
}

/** Espaçamento entre letras em px (o modelo guarda em "em": fração do tamanho da fonte). */
export function letterSpacingPx(style: TextStyle): number {
  const em = Number(style.letterSpacing);
  return Number.isFinite(em) ? Math.max(-0.2, Math.min(0.5, em)) * style.fontSize : 0;
}

/** Margem extra para a sombra não ser cortada. */
export function shadowPadding(style: TextStyle): number {
  const s = style.shadow;
  if (!s) return 0;
  return Math.ceil(Math.max(0, s.blur) * 2 + Math.max(Math.abs(s.offsetY), Math.abs(s.offsetX ?? 0)));
}

type BoxCtx = {
  fillStyle: unknown;
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  arcTo: (x1: number, y1: number, x2: number, y2: number, r: number) => void;
  closePath: () => void;
  fill: () => void;
  fillRect: (x: number, y: number, w: number, h: number) => void;
};

/** Caixa de fundo do texto (cantos arredondados opcionais) — mesmo desenho no preview e na exportação. */
export function fillTextBackground(ctx: BoxCtx, style: TextStyle, width: number, height: number): void {
  if (!style.background || style.background === "transparent") return;
  ctx.fillStyle = style.background;
  const fraction = Number(style.backgroundRadius);
  const r = Number.isFinite(fraction) && fraction > 0 ? Math.min(fraction * style.fontSize, width / 2, height / 2) : 0;
  if (r < 0.5) {
    ctx.fillRect(0, 0, width, height);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(width, 0, width, height, r);
  ctx.arcTo(width, height, 0, height, r);
  ctx.arcTo(0, height, 0, 0, r);
  ctx.arcTo(0, 0, width, 0, r);
  ctx.closePath();
  ctx.fill();
}

type Ctx = {
  font: string;
  letterSpacing: string;
  fontVariationSettings?: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
};

/** Pré-carrega as fontes da legenda no navegador (o canvas não dispara o download sozinho). */
export function preloadCaptionFonts(): Promise<unknown> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return Promise.allSettled(CAPTION_FONTS.map((f) => document.fonts.load(`${f.weights[1]} 48px "${f.family}"`)));
}

/** Aplica fonte, peso variável e espaçamento ao contexto (medida e desenho). */
export function applyTextFont(ctx: Ctx, style: TextStyle): void {
  ctx.font = canvasFont(style);
  ctx.letterSpacing = `${letterSpacingPx(style)}px`;
  // Tamanho óptico ("opsz") = tamanho da letra, como o navegador faz sozinho. Sem isso a exportação desenhava
  // Fraunces/Inter no corte de texto pequeno (bem mais largo) e as palavras da legenda se encostavam.
  if ("fontVariationSettings" in ctx) ctx.fontVariationSettings = `"wght" ${textWeight(style)}, "opsz" ${Math.max(6, Math.min(200, Math.round(style.fontSize)))}`;
}

type UnderlineCtx = Ctx & {
  fillStyle: unknown;
  measureText: (text: string) => { width: number };
  fillRect: (x: number, y: number, w: number, h: number) => void;
};

/** Sublinhado sob uma linha já desenhada (mesmo cálculo no preview e na exportação). */
export function drawUnderline(ctx: UnderlineCtx, style: TextStyle, line: string, x: number, y: number): void {
  const u = style.underline;
  if (!u || !line.trim()) return;
  const width = ctx.measureText(line).width;
  const left = style.align === "left" ? x : style.align === "right" ? x - width : x - width / 2;
  const thickness = Math.max(1, style.fontSize * Math.min(0.25, Math.max(0.02, u.thickness)));
  ctx.fillStyle = u.color;
  ctx.fillRect(left, y + style.fontSize * 0.42, width, thickness);
}

/** Liga a sombra (antes do fillText) — sem sombra, zera. */
export function applyTextShadow(ctx: Ctx, style: TextStyle): void {
  const s = style.shadow;
  ctx.shadowColor = s ? s.color : "transparent";
  ctx.shadowBlur = s ? Math.max(0, s.blur) : 0;
  ctx.shadowOffsetX = s ? s.offsetX ?? 0 : 0;
  ctx.shadowOffsetY = s ? s.offsetY : 0;
}
