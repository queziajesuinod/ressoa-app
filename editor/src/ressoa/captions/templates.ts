// RESSOA (Fase 5): MODELO DE LEGENDA. Um modelo vale para a transcrição inteira e pode ser editado
// em massa depois. Todo modelo define SEMPRE duas fontes: a padrão (texto corrido) e a de destaque.

export interface CaptionFontSpec {
  family: string;
  weight: number;
  italic: boolean;
  color: string;
}

export type CaptionEntrance = "corte" | "fade" | "desfoque" | "pop" | "sobe";
export type CaptionLayout = "linha" | "empilhado" | "espalhado";
export type CaptionCase = "original" | "minusculas" | "maiusculas";

export interface CaptionTemplate {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  /** Obrigatórias: fonte padrão e fonte das palavras de destaque. */
  fonts: { base: CaptionFontSpec; emphasis: CaptionFontSpec };
  sizes: {
    /** Tamanho da palavra normal (px num quadro de 1080×1920). */
    body: number;
    /** Destaque = corpo × isto. */
    emphasisScale: number;
    /** Palavras de ligação ("o", "de", "em um") = corpo × isto. */
    connectorScale: number;
  };
  textCase: CaptionCase;
  /** Espaçamento entre letras, em fração do tamanho (ex.: -0.03 = mais junto). */
  letterSpacing: number;
  stroke: { color: string; width: number };
  shadow: { color: string; blur: number; offsetY: number } | null;
  /** Caixa atrás de cada palavra (null = sem caixa). */
  box: string | null;
  layout: CaptionLayout;
  /** Centro do bloco, em fração da altura (0 = topo, 1 = base). */
  positionY: number;
  /** Largura máxima da linha, em fração da largura. */
  maxLineWidth: number;
  grouping: {
    /** Palavras de conteúdo por bloco (ligação não conta). */
    maxWords: number;
    /** Silêncio maior que isto fecha o bloco. */
    pauseSeconds: number;
    /** Bloco nunca fica mais que isto na tela. */
    maxSeconds: number;
    /** A palavra de destaque fica sozinha no bloco. */
    emphasisAlone: boolean;
  };
  animation: {
    entrance: CaptionEntrance;
    /** Segundos da entrada. */
    duration: number;
    /** "palavra" = cada palavra aparece quando é falada; "bloco" = o bloco inteiro de uma vez. */
    reveal: "palavra" | "bloco";
    exit: "corte" | "fade";
    /** Karaokê: o bloco aparece apagado e cada palavra acende quando é falada. */
    karaoke: boolean;
    /** Opacidade das palavras ainda não faladas (karaokê). */
    dimOpacity: number;
  };
  /** Quantas palavras de destaque por corte (escolha automática; dá para trocar à mão). */
  emphasisPerCut: number;
}

const WHITE = "#FAF9F6";

export const BUILT_IN_TEMPLATES: readonly CaptionTemplate[] = [
  {
    id: "pregacao",
    name: "Pregação",
    description: "Das suas referências: palavras empilhadas, aparecem quando são faladas, destaque em serifa itálica.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: WHITE },
      emphasis: { family: "Playfair Display Italic", weight: 700, italic: true, color: WHITE },
    },
    sizes: { body: 92, emphasisScale: 1.7, connectorScale: 0.5 },
    textCase: "minusculas",
    letterSpacing: -0.035,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#0000008C", blur: 16, offsetY: 4 },
    box: null,
    layout: "empilhado",
    positionY: 0.5,
    maxLineWidth: 0.82,
    grouping: { maxWords: 3, pauseSeconds: 0.45, maxSeconds: 3.2, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.22, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
  },
  {
    id: "corte-seco",
    name: "Corte seco",
    description: "Uma linha por vez, entra sem animação no ritmo da fala; destaque grande e sozinho.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: WHITE },
      emphasis: { family: "Playfair Display Italic", weight: 700, italic: true, color: WHITE },
    },
    sizes: { body: 80, emphasisScale: 2.1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.022,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#0000009E", blur: 7, offsetY: 5 },
    box: null,
    layout: "linha",
    positionY: 0.69,
    maxLineWidth: 0.52,
    grouping: { maxWords: 3, pauseSeconds: 0.34, maxSeconds: 0.9, emphasisAlone: true },
    animation: { entrance: "corte", duration: 0, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
  },
  {
    id: "contorno",
    name: "Contorno",
    description: "Maiúsculas com contorno preto, destaque amarelo, entrada com pop.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Inter", weight: 900, italic: false, color: "#F6FF14" },
    },
    sizes: { body: 78, emphasisScale: 1.2, connectorScale: 1 },
    textCase: "maiusculas",
    letterSpacing: 0,
    stroke: { color: "#000000", width: 8 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.62,
    maxLineWidth: 0.86,
    grouping: { maxWords: 3, pauseSeconds: 0.4, maxSeconds: 1.6, emphasisAlone: false },
    animation: { entrance: "pop", duration: 0.18, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 4,
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Sans limpa com destaque em serifa itálica dourada, entra subindo.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Fraunces Italic", weight: 600, italic: true, color: "#EEBE22" },
    },
    sizes: { body: 70, emphasisScale: 1.35, connectorScale: 0.85 },
    textCase: "original",
    letterSpacing: -0.02,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000099", blur: 12, offsetY: 3 },
    box: null,
    layout: "linha",
    positionY: 0.64,
    maxLineWidth: 0.84,
    grouping: { maxWords: 4, pauseSeconds: 0.4, maxSeconds: 2, emphasisAlone: false },
    animation: { entrance: "sobe", duration: 0.2, reveal: "bloco", exit: "fade", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
  },
  {
    id: "espalhado",
    name: "Espalhado",
    description: "Das suas referências: palavras em duas colunas, uma por linha, aparecendo quando são faladas.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: WHITE },
      emphasis: { family: "Playfair Display Italic", weight: 700, italic: true, color: WHITE },
    },
    sizes: { body: 62, emphasisScale: 1.9, connectorScale: 0.75 },
    textCase: "original",
    letterSpacing: -0.03,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#0000008C", blur: 14, offsetY: 4 },
    box: null,
    layout: "espalhado",
    positionY: 0.42,
    maxLineWidth: 0.42,
    grouping: { maxWords: 5, pauseSeconds: 0.5, maxSeconds: 3.6, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.2, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 2,
  },
  {
    id: "karaoke",
    name: "Karaokê",
    description: "A frase aparece apagada e cada palavra acende quando é falada; destaque em ciano.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#22E0FF" },
    },
    sizes: { body: 74, emphasisScale: 1.15, connectorScale: 1 },
    textCase: "maiusculas",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 7 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.64,
    maxLineWidth: 0.86,
    grouping: { maxWords: 4, pauseSeconds: 0.45, maxSeconds: 2.2, emphasisAlone: false },
    animation: { entrance: "pop", duration: 0.16, reveal: "bloco", exit: "corte", karaoke: true, dimOpacity: 0.4 },
    emphasisPerCut: 3,
  },
  {
    id: "gigante",
    name: "Gigante",
    description: "Uma palavra por vez, enorme, com pop; destaques em amarelo.",
    builtIn: true,
    fonts: {
      base: { family: "Fraunces", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Fraunces", weight: 900, italic: false, color: "#FFD400" },
    },
    sizes: { body: 150, emphasisScale: 1.1, connectorScale: 0.7 },
    textCase: "minusculas",
    letterSpacing: -0.03,
    stroke: { color: "#000000", width: 10 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.55,
    maxLineWidth: 0.9,
    grouping: { maxWords: 1, pauseSeconds: 0.35, maxSeconds: 0.9, emphasisAlone: true },
    animation: { entrance: "pop", duration: 0.14, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 4,
  },
  {
    id: "simples",
    name: "Simples",
    description: "Legenda clássica embaixo, contorno preto, sem animação.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 700, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Inter", weight: 800, italic: false, color: "#FFE14D" },
    },
    sizes: { body: 60, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: 0,
    stroke: { color: "#000000", width: 4 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.8,
    maxLineWidth: 0.86,
    grouping: { maxWords: 6, pauseSeconds: 0.45, maxSeconds: 2.5, emphasisAlone: false },
    animation: { entrance: "corte", duration: 0, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
  },
];

const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
// Mesmo formato que o validador do projeto aceita: #RRGGBB ou #RRGGBBAA (alfa).
const isColor = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v.trim());
const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

function font(v: unknown, fallback: CaptionFontSpec): CaptionFontSpec {
  const f = (v && typeof v === "object" ? v : {}) as Partial<CaptionFontSpec>;
  return {
    family: typeof f.family === "string" && f.family.trim() ? f.family.trim().slice(0, 80) : fallback.family,
    weight: Math.round(clampNum(f.weight, 100, 900, fallback.weight)),
    italic: typeof f.italic === "boolean" ? f.italic : fallback.italic,
    color: isColor(f.color) ? String(f.color) : fallback.color,
  };
}

/**
 * Valida um modelo vindo de fora (arquivo salvo, IA, edição em massa): completa o que faltar com o
 * modelo base e prende cada número numa faixa segura. Fontes padrão e de destaque sempre existem.
 */
export function normalizeTemplate(input: unknown, base: CaptionTemplate = BUILT_IN_TEMPLATES[0]): CaptionTemplate {
  const t = (input && typeof input === "object" ? input : {}) as Partial<CaptionTemplate> & Record<string, unknown>;
  const fonts = (t.fonts && typeof t.fonts === "object" ? t.fonts : {}) as Partial<CaptionTemplate["fonts"]>;
  const sizes = (t.sizes && typeof t.sizes === "object" ? t.sizes : {}) as Partial<CaptionTemplate["sizes"]>;
  const grouping = (t.grouping && typeof t.grouping === "object" ? t.grouping : {}) as Partial<CaptionTemplate["grouping"]>;
  const animation = (t.animation && typeof t.animation === "object" ? t.animation : {}) as Partial<CaptionTemplate["animation"]>;
  const stroke = (t.stroke && typeof t.stroke === "object" ? t.stroke : {}) as Partial<CaptionTemplate["stroke"]>;
  const shadow = t.shadow === null ? null : (t.shadow && typeof t.shadow === "object" ? t.shadow : base.shadow) as CaptionTemplate["shadow"];
  return {
    id: typeof t.id === "string" && t.id.trim() ? t.id.trim().slice(0, 60) : base.id,
    name: typeof t.name === "string" && t.name.trim() ? t.name.trim().slice(0, 60) : base.name,
    description: typeof t.description === "string" ? t.description.slice(0, 300) : base.description,
    builtIn: false,
    fonts: { base: font(fonts.base, base.fonts.base), emphasis: font(fonts.emphasis, base.fonts.emphasis) },
    sizes: {
      body: Math.round(clampNum(sizes.body, 24, 220, base.sizes.body)),
      emphasisScale: clampNum(sizes.emphasisScale, 0.5, 3, base.sizes.emphasisScale),
      connectorScale: clampNum(sizes.connectorScale, 0.3, 1.5, base.sizes.connectorScale),
    },
    textCase: pick(t.textCase, ["original", "minusculas", "maiusculas"] as const, base.textCase),
    letterSpacing: clampNum(t.letterSpacing, -0.1, 0.3, base.letterSpacing),
    stroke: {
      color: isColor(stroke.color) ? String(stroke.color) : base.stroke.color,
      width: clampNum(stroke.width, 0, 30, base.stroke.width),
    },
    shadow: shadow && isColor(shadow.color)
      ? { color: shadow.color, blur: clampNum(shadow.blur, 0, 60, 10), offsetY: clampNum(shadow.offsetY, -40, 40, 4) }
      : null,
    box: t.box === null ? null : isColor(t.box) ? String(t.box) : base.box,
    layout: pick(t.layout, ["linha", "empilhado", "espalhado"] as const, base.layout),
    positionY: clampNum(t.positionY, 0.12, 0.86, base.positionY),
    maxLineWidth: clampNum(t.maxLineWidth, 0.3, 0.9, base.maxLineWidth),
    grouping: {
      maxWords: Math.round(clampNum(grouping.maxWords, 1, 8, base.grouping.maxWords)),
      pauseSeconds: clampNum(grouping.pauseSeconds, 0.15, 2, base.grouping.pauseSeconds),
      maxSeconds: clampNum(grouping.maxSeconds, 0.4, 6, base.grouping.maxSeconds),
      emphasisAlone: typeof grouping.emphasisAlone === "boolean" ? grouping.emphasisAlone : base.grouping.emphasisAlone,
    },
    animation: {
      entrance: pick(animation.entrance, ["corte", "fade", "desfoque", "pop", "sobe"] as const, base.animation.entrance),
      duration: clampNum(animation.duration, 0, 1, base.animation.duration),
      reveal: pick(animation.reveal, ["palavra", "bloco"] as const, base.animation.reveal),
      exit: pick(animation.exit, ["corte", "fade"] as const, base.animation.exit),
      karaoke: typeof animation.karaoke === "boolean" ? animation.karaoke : base.animation.karaoke,
      dimOpacity: clampNum(animation.dimOpacity, 0.1, 0.9, base.animation.dimOpacity),
    },
    emphasisPerCut: Math.round(clampNum(t.emphasisPerCut, 0, 12, base.emphasisPerCut)),
  };
}
