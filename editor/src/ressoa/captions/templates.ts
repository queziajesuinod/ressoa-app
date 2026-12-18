// RESSOA (Fase 5): MODELO DE LEGENDA. Um modelo vale para a transcrição inteira e pode ser editado
// em massa depois. Todo modelo define SEMPRE duas fontes: a padrão (texto corrido) e a de destaque.

export interface CaptionFontSpec {
  family: string;
  weight: number;
  italic: boolean;
  color: string;
}

/** "mola": entra mexendo escala, altura e opacidade juntas, passa um pouco do ponto e assenta. */
export type CaptionEntrance = "corte" | "fade" | "desfoque" | "pop" | "sobe" | "mola" | "voar" | "giro" | "elastico" | "queda";
export const ENTRANCE_IDS: readonly CaptionEntrance[] = ["corte", "fade", "desfoque", "pop", "sobe", "mola", "voar", "giro", "elastico", "queda"];
export type CaptionAlign = "centro" | "esquerda" | "direita";

/** Fase 7: a palavra que está sendo FALADA ganha cor e/ou caixa própria. */
export interface CaptionHighlight {
  /** "atual": só a palavra dita agora; "acumula": fica acesa depois de dita. */
  mode: "atual" | "acumula";
  /** Cor da palavra falada (null = mantém a cor). */
  color: string | null;
  /** Caixa atrás da palavra falada (null = sem caixa). */
  box: string | null;
}

/** Fase 7: a cor de acento troca a cada bloco (rodízio). */
export interface CaptionColorCycle {
  colors: string[];
  /** "destaque": destaques e palavra falada; "todas": todas as palavras do bloco. */
  target: "destaque" | "todas";
}

/** Fase 7: a palavra mais forte do corte (dita mais alto entre os destaques) vira "soco". */
export interface CaptionPunch {
  color: string;
  /** Tamanho = corpo × isto. */
  scale: number;
}
/** "rapida": some em metade do tempo da entrada, e só quando há respiro antes do próximo bloco. */
export type CaptionExit = "corte" | "fade" | "rapida";
export type CaptionLayout = "linha" | "empilhado" | "espalhado" | "cascata" | "comparacao";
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
  /** offsetX (Fase 7): com desfoque 0 vira a "sombra dura" deslocada. */
  shadow: { color: string; blur: number; offsetY: number; offsetX?: number } | null;
  /** Caixa atrás de cada palavra (null = sem caixa). Palavras vizinhas encostam: vira uma faixa. */
  box: string | null;
  /** Fase 7: cantos da caixa, em fração do tamanho (0 = reto, 0,5 = pílula). */
  boxRadius?: number;
  /** Fase 7: alinhamento das linhas (o centro respeita a zona segura). */
  align?: CaptionAlign;
  /** Fase 7: espaço entre linhas (multiplica o espaçamento do layout). */
  lineSpacing?: number;
  /** Espaço entre as palavras, em fração do tamanho da letra (padrão 0,26). */
  wordSpacing?: number;
  /** Fase 7: cor/caixa na palavra que está sendo falada. */
  highlight?: CaptionHighlight | null;
  /** Fase 7: rodízio da cor de acento a cada bloco. */
  colorCycle?: CaptionColorCycle | null;
  /** Fase 7: palavra-soco (o destaque dito mais alto do corte). */
  punch?: CaptionPunch | null;
  /** Fase 7: números ("3", "mil", "doze") entram como destaque. */
  emphasizeNumbers?: boolean;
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
    exit: CaptionExit;
    /** Karaokê: o bloco aparece apagado e cada palavra acende quando é falada. */
    karaoke: boolean;
    /** Opacidade das palavras ainda não faladas (karaokê). */
    dimOpacity: number;
    /** Bloco inteiro: cada palavra entra este tanto (s) depois da anterior. 0 = todas juntas. */
    stagger?: number;
    /** A força da entrada acompanha o volume da voz naquela palavra (dita mais alto, entra mais forte). */
    followVolume?: boolean;
    /** Quem fala rápido: a entrada encurta para a frase ficar inteira na tela. Padrão: ligado. */
    paceToSpeech?: boolean;
  };
  /** Quantas palavras de destaque por corte (escolha automática; dá para trocar à mão). */
  emphasisPerCut: number;
  /** A legenda sai de cima do rosto de quem fala (acha o rosto no vídeo). Padrão: ligado. */
  avoidFace?: boolean;
  /** Fase 6b: efeitos na legenda. */
  vfx: CaptionVfx;
}

export interface CaptionVfx {
  /** Brilho em volta das letras (cor) — substitui a sombra. null = sem brilho. */
  glow: string | null;
  /** Sublinhado nas palavras de destaque (cor). null = sem. */
  underlineEmphasis: string | null;
  /** Palavra de destaque entra com impacto e tremor curto ("carimbo"). */
  stamp: boolean;
  /** Palavra de destaque "respira" (pulsa de leve) enquanto está na tela. */
  breathe?: boolean;
}

/** Espaço entre palavras quando o modelo não diz (fração do tamanho da letra). */
export const DEFAULT_WORD_SPACING = 0.26;

export const NO_VFX: CaptionVfx = { glow: null, underlineEmphasis: null, stamp: false };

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
    animation: { entrance: "desfoque", duration: 0.22, reveal: "palavra", exit: "rapida", karaoke: false, dimOpacity: 0.45, followVolume: true },
    emphasisPerCut: 3,
    vfx: { ...NO_VFX, breathe: true },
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
    vfx: NO_VFX,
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
    animation: { entrance: "mola", duration: 0.26, reveal: "bloco", exit: "rapida", karaoke: false, dimOpacity: 0.45, stagger: 0.067, followVolume: true },
    emphasisPerCut: 4,
    vfx: { glow: null, underlineEmphasis: null, stamp: true },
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
    animation: { entrance: "sobe", duration: 0.2, reveal: "bloco", exit: "fade", karaoke: false, dimOpacity: 0.45, stagger: 0.05 },
    emphasisPerCut: 3,
    vfx: { glow: null, underlineEmphasis: "#EEBE22", stamp: false },
  },
  {
    id: "espalhado",
    name: "Espalhado",
    description: "Das suas referências: a frase toda em volta da pessoa, uma palavra por linha alternando esquerda e direita, cada uma aparecendo quando é falada.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: WHITE },
      emphasis: { family: "Inter", weight: 800, italic: false, color: WHITE },
    },
    sizes: { body: 96, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.045,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000080", blur: 12, offsetY: 3 },
    box: null,
    layout: "espalhado",
    positionY: 0.5,
    maxLineWidth: 0.42,
    grouping: { maxWords: 12, pauseSeconds: 0.7, maxSeconds: 6, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.25, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
    vfx: NO_VFX,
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
    vfx: NO_VFX,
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
    animation: { entrance: "mola", duration: 0.24, reveal: "bloco", exit: "rapida", karaoke: false, dimOpacity: 0.45, followVolume: true },
    emphasisPerCut: 4,
    vfx: { ...NO_VFX, breathe: true },
  },
  {
    id: "trailer",
    name: "Trailer",
    description: "Cinema: letras condensadas, espaçadas e em maiúsculas; o destaque cresce em serifa; entra e sai devagar.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Narrow", weight: 700, italic: false, color: "#F4EFE6" },
      emphasis: { family: "Fraunces", weight: 900, italic: false, color: "#F4EFE6" },
    },
    sizes: { body: 66, emphasisScale: 1.6, connectorScale: 0.8 },
    textCase: "maiusculas",
    letterSpacing: 0.09,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#000000A6", blur: 20, offsetY: 4 },
    box: null,
    layout: "linha",
    positionY: 0.6,
    maxLineWidth: 0.8,
    grouping: { maxWords: 3, pauseSeconds: 0.5, maxSeconds: 2.4, emphasisAlone: true },
    animation: { entrance: "fade", duration: 0.3, reveal: "bloco", exit: "fade", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
    vfx: { glow: null, underlineEmphasis: null, stamp: false },
  },
  {
    id: "documentario",
    name: "Documentário",
    description: "Sóbrio: frase inteira embaixo, letra limpa; o destaque em serifa itálica clara.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 600, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Fraunces Italic", weight: 600, italic: true, color: "#F2D7A0" },
    },
    sizes: { body: 52, emphasisScale: 1.15, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#000000B3", blur: 12, offsetY: 3 },
    box: null,
    layout: "linha",
    positionY: 0.76,
    maxLineWidth: 0.86,
    grouping: { maxWords: 6, pauseSeconds: 0.5, maxSeconds: 3, emphasisAlone: false },
    animation: { entrance: "fade", duration: 0.18, reveal: "bloco", exit: "fade", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 2,
    vfx: { glow: null, underlineEmphasis: null, stamp: false },
  },
  {
    id: "thriller",
    name: "Thriller",
    description: "Tensão: maiúsculas frias, poucas palavras por vez; o destaque vermelho entra como carimbo.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Narrow", weight: 700, italic: false, color: "#E6E8EB" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#D7263D" },
    },
    sizes: { body: 70, emphasisScale: 1.3, connectorScale: 0.85 },
    textCase: "maiusculas",
    letterSpacing: 0.03,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#000000CC", blur: 16, offsetY: 2 },
    box: null,
    layout: "linha",
    positionY: 0.62,
    maxLineWidth: 0.78,
    grouping: { maxWords: 2, pauseSeconds: 0.35, maxSeconds: 1.4, emphasisAlone: true },
    animation: { entrance: "corte", duration: 0, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
    vfx: { glow: null, underlineEmphasis: null, stamp: true },
  },
  {
    id: "revista",
    name: "Revista",
    description: "Editorial de capa: serifa forte empilhada; o destaque em itálico colorido e sublinhado.",
    builtIn: true,
    fonts: {
      base: { family: "Fraunces", weight: 800, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Fraunces Italic", weight: 700, italic: true, color: "#F25C54" },
    },
    sizes: { body: 84, emphasisScale: 1.5, connectorScale: 0.55 },
    textCase: "minusculas",
    letterSpacing: -0.03,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000099", blur: 14, offsetY: 4 },
    box: null,
    layout: "empilhado",
    positionY: 0.5,
    maxLineWidth: 0.82,
    grouping: { maxWords: 3, pauseSeconds: 0.45, maxSeconds: 3, emphasisAlone: false },
    animation: { entrance: "sobe", duration: 0.22, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
    vfx: { glow: null, underlineEmphasis: "#F25C54", stamp: false },
  },
  {
    id: "comedia",
    name: "Comédia",
    description: "Leve e rápida: letras grossas com contorno, duas palavras por vez, destaque amarelo com pop.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#FFD23F" },
    },
    sizes: { body: 80, emphasisScale: 1.25, connectorScale: 0.9 },
    textCase: "minusculas",
    letterSpacing: -0.02,
    stroke: { color: "#000000", width: 8 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.64,
    maxLineWidth: 0.84,
    grouping: { maxWords: 2, pauseSeconds: 0.35, maxSeconds: 1.2, emphasisAlone: false },
    animation: { entrance: "mola", duration: 0.24, reveal: "bloco", exit: "rapida", karaoke: false, dimOpacity: 0.45, stagger: 0.067, followVolume: true },
    emphasisPerCut: 4,
    vfx: { glow: null, underlineEmphasis: null, stamp: true },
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
    vfx: NO_VFX,
  },
  {
    id: "no-peito",
    name: "No peito",
    description: "Da referência de culto: legenda pequena no meio da tela, poucas palavras, cada uma entrando com desfoque; as palavras fortes crescem em serifa.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 700, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Playfair Display Italic", weight: 700, italic: true, color: "#FFFFFF" },
    },
    sizes: { body: 54, emphasisScale: 2.2, connectorScale: 0.85 },
    textCase: "original",
    letterSpacing: -0.035,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000080", blur: 10, offsetY: 3 },
    box: null,
    layout: "linha",
    positionY: 0.5,
    maxLineWidth: 0.55,
    avoidFace: false,
    grouping: { maxWords: 3, pauseSeconds: 0.35, maxSeconds: 1.6, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.18, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 2,
    vfx: NO_VFX,
  },
  {
    id: "palavra-grande",
    name: "Palavra grande",
    description: "Da referência de culto (abertura): as palavras pequenas em volta e a palavra forte enorme no meio — \"quando PREGAMOS o evangelho\".",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 700, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Inter", weight: 900, italic: false, color: "#FFFFFF" },
    },
    sizes: { body: 56, emphasisScale: 2.4, connectorScale: 0.85 },
    textCase: "original",
    letterSpacing: -0.045,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000080", blur: 12, offsetY: 3 },
    box: null,
    layout: "empilhado",
    positionY: 0.48,
    maxLineWidth: 0.7,
    avoidFace: false,
    grouping: { maxWords: 4, pauseSeconds: 0.4, maxSeconds: 2.2, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.2, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 4,
    vfx: NO_VFX,
  },
  {
    id: "cascata",
    name: "Cascata",
    description: "Da referência de culto (abertura): a frase em grupos empilhados que trocam de lado e descem em zigue-zague — esquerda no alto, direita no meio, esquerda embaixo —, com a palavra forte em serifa.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Playfair Display Italic", weight: 700, italic: true, color: "#FFFFFF" },
    },
    sizes: { body: 88, emphasisScale: 1.5, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.045,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000080", blur: 12, offsetY: 3 },
    box: null,
    layout: "cascata",
    positionY: 0.47,
    maxLineWidth: 0.42,
    avoidFace: false,
    grouping: { maxWords: 10, pauseSeconds: 0.6, maxSeconds: 4.5, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.2, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 3,
    vfx: NO_VFX,
  },
  {
    id: "comparacao",
    name: "Comparação",
    description: "Da referência de culto: \"1% de oração ——— 1% de sucesso\" — dois rótulos pequenos, um em cada borda, com uma linha entre eles que aparece antes do segundo. Para usar em trechos.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" },
    },
    sizes: { body: 34, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.04,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000099", blur: 10, offsetY: 2 },
    box: null,
    layout: "comparacao",
    positionY: 0.5,
    maxLineWidth: 0.86,
    avoidFace: false,
    grouping: { maxWords: 10, pauseSeconds: 0.8, maxSeconds: 6, emphasisAlone: false },
    animation: { entrance: "fade", duration: 0.2, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
    vfx: NO_VFX,
  },
  {
    id: "neon",
    name: "Neon",
    description: "Da referência de culto (momento P&B): legenda pequena amarelo-limão no meio da tela, que salta no preto e branco.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 700, italic: false, color: "#D4FF3A" },
      emphasis: { family: "Inter", weight: 800, italic: false, color: "#D4FF3A" },
    },
    sizes: { body: 54, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.035,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#00000099", blur: 10, offsetY: 3 },
    box: null,
    layout: "linha",
    positionY: 0.5,
    maxLineWidth: 0.6,
    avoidFace: false,
    grouping: { maxWords: 3, pauseSeconds: 0.35, maxSeconds: 1.6, emphasisAlone: false },
    animation: { entrance: "desfoque", duration: 0.18, reveal: "palavra", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
    vfx: NO_VFX,
  },
  // ——— Fase 7: modelos com as opções novas (cor na palavra falada, caixa, sombra dura, rodízio, soco) ———
  {
    id: "contorno-forte",
    name: "Contorno forte",
    description: "Maiúsculas grossas com contorno e sombra dura; a palavra falada fica vermelha e a mais forte do corte vira soco verde-limão.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#FFE14D" },
    },
    sizes: { body: 76, emphasisScale: 1.25, connectorScale: 0.85 },
    textCase: "maiusculas",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 9 },
    shadow: { color: "#000000", blur: 0, offsetY: 7, offsetX: 5 },
    box: null,
    layout: "linha",
    positionY: 0.64,
    maxLineWidth: 0.84,
    grouping: { maxWords: 3, pauseSeconds: 0.4, maxSeconds: 1.6, emphasisAlone: false },
    animation: { entrance: "pop", duration: 0.18, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45, followVolume: true },
    emphasisPerCut: 3,
    vfx: NO_VFX,
    highlight: { mode: "atual", color: "#FF3B30", box: null },
    punch: { color: "#C6FF00", scale: 1.6 },
    emphasizeNumbers: true,
  },
  {
    id: "pilula",
    name: "Pílula",
    description: "Texto escuro numa pílula clara de cantos redondos, duas palavras por vez, sem animação. Limpo e legível.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#1B1B1F" },
      emphasis: { family: "Inter", weight: 900, italic: false, color: "#C2185B" },
    },
    sizes: { body: 64, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 0 },
    shadow: null,
    box: "#FFE3EC",
    boxRadius: 0.5,
    layout: "linha",
    positionY: 0.7,
    maxLineWidth: 0.8,
    grouping: { maxWords: 2, pauseSeconds: 0.4, maxSeconds: 1.4, emphasisAlone: false },
    animation: { entrance: "corte", duration: 0, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 2,
    vfx: NO_VFX,
  },
  {
    id: "caixa-na-fala",
    name: "Caixa na fala",
    description: "Uma caixa colorida pula para a palavra que está sendo dita. Bom para aula e explicação.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Inter", weight: 900, italic: false, color: "#FFFFFF" },
    },
    sizes: { body: 66, emphasisScale: 1.1, connectorScale: 0.9 },
    textCase: "original",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#0000008C", blur: 12, offsetY: 3 },
    box: null,
    boxRadius: 0.22,
    layout: "linha",
    positionY: 0.68,
    maxLineWidth: 0.84,
    grouping: { maxWords: 3, pauseSeconds: 0.4, maxSeconds: 2, emphasisAlone: false },
    animation: { entrance: "fade", duration: 0.14, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
    vfx: NO_VFX,
    highlight: { mode: "atual", color: null, box: "#E0218A" },
  },
  {
    id: "ciclo-de-cores",
    name: "Ciclo de cores",
    description: "Karaokê com contorno: as palavras acendem quando faladas e a cor troca a cada bloco (ciano, rosa, limão).",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Black", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#2EE6D6" },
    },
    sizes: { body: 74, emphasisScale: 1.2, connectorScale: 0.85 },
    textCase: "maiusculas",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 7 },
    shadow: null,
    box: null,
    layout: "linha",
    positionY: 0.64,
    maxLineWidth: 0.84,
    grouping: { maxWords: 3, pauseSeconds: 0.4, maxSeconds: 1.8, emphasisAlone: false },
    animation: { entrance: "fade", duration: 0.12, reveal: "bloco", exit: "corte", karaoke: true, dimOpacity: 0.55 },
    emphasisPerCut: 2,
    vfx: NO_VFX,
    highlight: { mode: "acumula", color: "#2EE6D6", box: null },
    colorCycle: { colors: ["#2EE6D6", "#FF4FA3", "#C6FF00"], target: "destaque" },
  },
  {
    id: "condensada-neon",
    name: "Condensada neon",
    description: "Letras altas e estreitas com sombra dura; o destaque em verde neon entra voando.",
    builtIn: true,
    fonts: {
      base: { family: "Archivo Narrow", weight: 700, italic: false, color: "#F4F4F4" },
      emphasis: { family: "Archivo Black", weight: 900, italic: false, color: "#39FF14" },
    },
    sizes: { body: 92, emphasisScale: 1.15, connectorScale: 0.75 },
    textCase: "maiusculas",
    letterSpacing: 0.01,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#000000E6", blur: 0, offsetY: 6, offsetX: 5 },
    box: null,
    layout: "empilhado",
    positionY: 0.56,
    maxLineWidth: 0.8,
    lineSpacing: 0.95,
    grouping: { maxWords: 3, pauseSeconds: 0.4, maxSeconds: 2.2, emphasisAlone: false },
    animation: { entrance: "voar", duration: 0.2, reveal: "palavra", exit: "rapida", karaoke: false, dimOpacity: 0.45, followVolume: true },
    emphasisPerCut: 3,
    vfx: NO_VFX,
  },
  {
    id: "fita-amarela",
    name: "Fita amarela",
    description: "Texto escuro numa fita amarela contínua; a palavra falada fica azul.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 800, italic: false, color: "#111111" },
      emphasis: { family: "Inter", weight: 900, italic: false, color: "#111111" },
    },
    sizes: { body: 62, emphasisScale: 1, connectorScale: 1 },
    textCase: "original",
    letterSpacing: -0.01,
    stroke: { color: "#000000", width: 0 },
    shadow: null,
    box: "#FFE500",
    boxRadius: 0.06,
    layout: "linha",
    positionY: 0.72,
    maxLineWidth: 0.86,
    grouping: { maxWords: 4, pauseSeconds: 0.45, maxSeconds: 2.2, emphasisAlone: false },
    animation: { entrance: "sobe", duration: 0.16, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 0,
    vfx: NO_VFX,
    highlight: { mode: "atual", color: "#1F4FFF", box: null },
  },
  {
    id: "gigante-elastico",
    name: "Gigante elástico",
    description: "Uma palavra por vez, enorme, alternando branco e amarelo, com contorno e sombra dura; entra elástica.",
    builtIn: true,
    fonts: {
      base: { family: "Fraunces", weight: 900, italic: false, color: "#FFFFFF" },
      emphasis: { family: "Fraunces Italic", weight: 900, italic: true, color: "#FFD23F" },
    },
    sizes: { body: 140, emphasisScale: 1.15, connectorScale: 0.7 },
    textCase: "minusculas",
    letterSpacing: -0.03,
    stroke: { color: "#000000", width: 8 },
    shadow: { color: "#000000", blur: 0, offsetY: 8, offsetX: 6 },
    box: null,
    layout: "linha",
    positionY: 0.55,
    maxLineWidth: 0.86,
    grouping: { maxWords: 1, pauseSeconds: 0.35, maxSeconds: 1, emphasisAlone: true },
    animation: { entrance: "elastico", duration: 0.26, reveal: "bloco", exit: "corte", karaoke: false, dimOpacity: 0.45, followVolume: true },
    emphasisPerCut: 3,
    vfx: NO_VFX,
    colorCycle: { colors: ["#FFFFFF", "#FFD23F"], target: "todas" },
  },
  {
    id: "documentario-esquerda",
    name: "Documentário à esquerda",
    description: "Sóbrio, alinhado à esquerda, letra leve; o destaque em serifa itálica cai no lugar. Números destacados.",
    builtIn: true,
    fonts: {
      base: { family: "Inter", weight: 400, italic: false, color: "#F2F2F2" },
      emphasis: { family: "Fraunces Italic", weight: 600, italic: true, color: "#F2C14E" },
    },
    sizes: { body: 60, emphasisScale: 1.3, connectorScale: 1 },
    textCase: "original",
    letterSpacing: 0,
    stroke: { color: "#000000", width: 0 },
    shadow: { color: "#000000A6", blur: 14, offsetY: 3 },
    box: null,
    layout: "linha",
    align: "esquerda",
    lineSpacing: 1.1,
    positionY: 0.74,
    maxLineWidth: 0.78,
    grouping: { maxWords: 5, pauseSeconds: 0.45, maxSeconds: 2.6, emphasisAlone: false },
    animation: { entrance: "queda", duration: 0.22, reveal: "palavra", exit: "fade", karaoke: false, dimOpacity: 0.45 },
    emphasisPerCut: 2,
    vfx: NO_VFX,
    emphasizeNumbers: true,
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
      ? {
        color: shadow.color, blur: clampNum(shadow.blur, 0, 60, 10), offsetY: clampNum(shadow.offsetY, -40, 40, 4),
        ...(shadow.offsetX !== undefined ? { offsetX: clampNum(shadow.offsetX, -40, 40, 0) } : {}),
      }
      : null,
    box: t.box === null ? null : isColor(t.box) ? String(t.box) : base.box,
    ...optionalExtras(t, base),
    layout: pick(t.layout, ["linha", "empilhado", "espalhado", "cascata", "comparacao"] as const, base.layout),
    positionY: clampNum(t.positionY, 0.12, 0.86, base.positionY),
    maxLineWidth: clampNum(t.maxLineWidth, 0.3, 0.9, base.maxLineWidth),
    grouping: {
      maxWords: Math.round(clampNum(grouping.maxWords, 1, 12, base.grouping.maxWords)),
      pauseSeconds: clampNum(grouping.pauseSeconds, 0.15, 2, base.grouping.pauseSeconds),
      maxSeconds: clampNum(grouping.maxSeconds, 0.4, 6, base.grouping.maxSeconds),
      emphasisAlone: typeof grouping.emphasisAlone === "boolean" ? grouping.emphasisAlone : base.grouping.emphasisAlone,
    },
    animation: {
      entrance: pick(animation.entrance, ENTRANCE_IDS, base.animation.entrance),
      duration: clampNum(animation.duration, 0, 1, base.animation.duration),
      reveal: pick(animation.reveal, ["palavra", "bloco"] as const, base.animation.reveal),
      exit: pick(animation.exit, ["corte", "fade", "rapida"] as const, base.animation.exit),
      karaoke: typeof animation.karaoke === "boolean" ? animation.karaoke : base.animation.karaoke,
      dimOpacity: clampNum(animation.dimOpacity, 0.1, 0.9, base.animation.dimOpacity),
      // Campos novos (opcionais): só aparecem se o modelo ou a base os têm — modelos antigos ficam iguais.
      ...("stagger" in animation || base.animation.stagger !== undefined
        ? { stagger: clampNum(animation.stagger, 0, 0.2, base.animation.stagger ?? 0) } : {}),
      ...("followVolume" in animation || base.animation.followVolume !== undefined
        ? { followVolume: typeof animation.followVolume === "boolean" ? animation.followVolume : base.animation.followVolume ?? false } : {}),
      ...("paceToSpeech" in animation || base.animation.paceToSpeech !== undefined
        ? { paceToSpeech: typeof animation.paceToSpeech === "boolean" ? animation.paceToSpeech : base.animation.paceToSpeech ?? true } : {}),
    },
    emphasisPerCut: Math.round(clampNum(t.emphasisPerCut, 0, 12, base.emphasisPerCut)),
    ...("avoidFace" in t || base.avoidFace !== undefined ? { avoidFace: typeof t.avoidFace === "boolean" ? t.avoidFace : base.avoidFace ?? true } : {}),
    vfx: normalizeVfx(t.vfx, base.vfx ?? NO_VFX),
  };
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const color = (v: unknown, fallback: string | null) => (v === null ? null : isColor(v) ? String(v) : fallback);

/**
 * Campos da Fase 7 (todos opcionais): só entram no modelo se ele ou a base os têm — modelos
 * antigos continuam iguais, byte a byte.
 */
function optionalExtras(t: Partial<CaptionTemplate>, base: CaptionTemplate): Partial<CaptionTemplate> {
  const out: Partial<CaptionTemplate> = {};
  if (has(t, "boxRadius") || base.boxRadius !== undefined) out.boxRadius = clampNum(t.boxRadius, 0, 1, base.boxRadius ?? 0);
  if (has(t, "align") || base.align !== undefined) out.align = pick(t.align, ["centro", "esquerda", "direita"] as const, base.align ?? "centro");
  if (has(t, "lineSpacing") || base.lineSpacing !== undefined) out.lineSpacing = clampNum(t.lineSpacing, 0.7, 1.8, base.lineSpacing ?? 1);
  if (has(t, "wordSpacing") || base.wordSpacing !== undefined) out.wordSpacing = clampNum(t.wordSpacing, 0.1, 1.2, base.wordSpacing ?? DEFAULT_WORD_SPACING);
  if (has(t, "emphasizeNumbers") || base.emphasizeNumbers !== undefined) {
    out.emphasizeNumbers = typeof t.emphasizeNumbers === "boolean" ? t.emphasizeNumbers : base.emphasizeNumbers ?? false;
  }
  if (has(t, "highlight") || base.highlight !== undefined) {
    const h = t.highlight === null ? null : (t.highlight && typeof t.highlight === "object" ? t.highlight : base.highlight) ?? null;
    const fallback = base.highlight ?? { mode: "atual", color: null, box: null };
    const hl: CaptionHighlight | null = h
      ? { mode: pick(h.mode, ["atual", "acumula"] as const, fallback.mode), color: color(h.color, fallback.color), box: color(h.box, fallback.box) }
      : null;
    // Sem cor nem caixa não há o que acender.
    out.highlight = hl && (hl.color || hl.box) ? hl : null;
  }
  if (has(t, "colorCycle") || base.colorCycle !== undefined) {
    const c = t.colorCycle === null ? null : (t.colorCycle && typeof t.colorCycle === "object" ? t.colorCycle : base.colorCycle) ?? null;
    const colors = c && Array.isArray(c.colors) ? c.colors.filter(isColor).map(String).slice(0, 6) : [];
    out.colorCycle = c && colors.length >= 2 ? { colors, target: pick(c.target, ["destaque", "todas"] as const, "destaque") } : null;
  }
  if (has(t, "punch") || base.punch !== undefined) {
    const p = t.punch === null ? null : (t.punch && typeof t.punch === "object" ? t.punch : base.punch) ?? null;
    out.punch = p && isColor(p.color) ? { color: String(p.color), scale: clampNum(p.scale, 0.8, 3.5, 2) } : null;
  }
  return out;
}

function normalizeVfx(input: unknown, base: CaptionVfx): CaptionVfx {
  const v = (input && typeof input === "object" ? input : {}) as Partial<CaptionVfx>;
  return {
    glow: v.glow === null ? null : isColor(v.glow) ? String(v.glow) : base.glow,
    underlineEmphasis: v.underlineEmphasis === null ? null : isColor(v.underlineEmphasis) ? String(v.underlineEmphasis) : base.underlineEmphasis,
    stamp: typeof v.stamp === "boolean" ? v.stamp : base.stamp,
    ...("breathe" in v || base.breathe !== undefined ? { breathe: typeof v.breathe === "boolean" ? v.breathe : base.breathe ?? false } : {}),
  };
}
