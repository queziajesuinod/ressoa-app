import type { SubtitleAnimation } from "../../core/subtitleWorkflow";
import type { TextStyle } from "../../core/types";

// RESSOA (Fase 2b): estilo visual de cada tipo de vídeo nos cortes 9:16.
// Ponto de partida editável: tudo vira texto/keyframe comum do ReaCut.

export const VIDEO_TYPES = ["podcast", "palestra", "culto", "aula"] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

export const VIDEO_TYPE_LABELS: Record<VideoType, string> = {
  podcast: "Podcast",
  palestra: "Palestra",
  culto: "Culto",
  aula: "Aula",
};

export interface CutStyle {
  /** Legenda: palavras e caracteres por bloco (uma linha). */
  maxWords: number;
  maxChars: number;
  /** Pausa (s) entre palavras que fecha um bloco. */
  pauseGap: number;
  caption: Omit<TextStyle, "text">;
  /** Deslocamento vertical da legenda a partir do centro (px do canvas 1080x1920; + = para baixo). */
  captionY: number;
  animation: SubtitleAnimation;
  /** Título do corte no topo durante todo o corte (palestra/aula). */
  headline: false | { style: Omit<TextStyle, "text">; y: number };
}

const FONT = "Noto Sans SC";

/**
 * Legenda BRUTA usada ao gerar os cortes: só o conteúdo, simples e legível, igual para todos os
 * tipos. Animação, posição e layout são definidos depois, na etapa de estilo (CUT_STYLES abaixo
 * ficam como pontos de partida dessa etapa).
 */
export const RAW_CAPTION_STYLE: CutStyle = {
  maxWords: 6,
  maxChars: 32,
  pauseGap: 0.45,
  caption: { fontSize: 60, fontFamily: FONT, color: "#ffffff", background: "transparent", align: "center", bold: true, stroke: "#000000", strokeWidth: 4 },
  captionY: 600,
  animation: { entrance: "none", exit: "none", inDuration: 0, outDuration: 0, distance: 0, hold: "still" },
  headline: false,
};

/** Estilos por tipo — para a etapa de estilo (ainda não aplicados na geração dos cortes). */
export const CUT_STYLES: Record<VideoType, CutStyle> = {
  podcast: {
    maxWords: 3,
    maxChars: 18,
    pauseGap: 0.35,
    caption: { fontSize: 82, fontFamily: FONT, color: "#ffffff", background: "transparent", align: "center", bold: true, stroke: "#000000", strokeWidth: 6 },
    captionY: 520,
    animation: { entrance: "zoom", exit: "none", inDuration: 0.12, outDuration: 0, distance: 0, hold: "still" },
    headline: false,
  },
  palestra: {
    maxWords: 5,
    maxChars: 28,
    pauseGap: 0.4,
    caption: { fontSize: 62, fontFamily: FONT, color: "#ffffff", background: "#000000a0", align: "center", bold: true, stroke: "#000000", strokeWidth: 0 },
    captionY: 600,
    animation: { entrance: "fade", exit: "fade", inDuration: 0.12, outDuration: 0.08, distance: 0, hold: "still" },
    headline: { style: { fontSize: 54, fontFamily: FONT, color: "#ffffff", background: "#000000b0", align: "center", bold: true, stroke: "#000000", strokeWidth: 0 }, y: -720 },
  },
  culto: {
    maxWords: 5,
    maxChars: 26,
    pauseGap: 0.45,
    caption: { fontSize: 66, fontFamily: FONT, color: "#fff7e0", background: "transparent", align: "center", bold: true, stroke: "#1a1206", strokeWidth: 5 },
    captionY: 560,
    animation: { entrance: "fade", exit: "fade", inDuration: 0.18, outDuration: 0.12, distance: 0, hold: "still" },
    headline: false,
  },
  aula: {
    maxWords: 6,
    maxChars: 30,
    pauseGap: 0.4,
    caption: { fontSize: 56, fontFamily: FONT, color: "#ffffff", background: "#111827d0", align: "center", bold: true, stroke: "#000000", strokeWidth: 0 },
    captionY: 640,
    animation: { entrance: "slide-up", exit: "none", inDuration: 0.15, outDuration: 0, distance: 40, hold: "still" },
    headline: { style: { fontSize: 50, fontFamily: FONT, color: "#111827", background: "#facc15", align: "center", bold: true, stroke: "#000000", strokeWidth: 0 }, y: -720 },
  },
};
