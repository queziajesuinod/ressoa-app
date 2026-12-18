import { timelineContent } from "../../core/projectTimelines";
import type { Clip, MediaAsset, Project, TimelineContent } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME, insertCuts, type TimeRange, type Word } from "./buildCutsProject";

// RESSOA: corte manual no "Vídeo completo", como no Premiere — I marca a Entrada, O marca a Saída
// (no tempo do timeline) e "Criar corte" vira um timeline 9:16 novo, igual aos da IA, com a legenda
// tirada da transcrição que já existe (sem transcrever de novo).

export interface InOutMarks {
  /** Segundos no timeline (não no vídeo original). null = sem marca. */
  in: number | null;
  out: number | null;
}

export const NO_MARKS: InOutMarks = { in: null, out: null };
/** Corte manual mais curto que isto não é criado. */
export const MIN_MANUAL_CUT_SECONDS = 1;
const TITLE_WORDS = 6;
const MAX_TITLE_CHARS = 60;
const FALLBACK_TITLE = "Corte manual";

const finite = (n: number | null): n is number => n !== null && Number.isFinite(n);

/**
 * Marca Entrada ou Saída na posição dada (como no Premiere): a marca nova que cruza a outra
 * apaga a outra. O tempo fica entre 0 e a duração do timeline.
 */
export function setMark(marks: InOutMarks, which: "in" | "out", time: number, duration: number): InOutMarks {
  if (!Number.isFinite(time)) return marks;
  const at = Math.min(Math.max(0, time), Math.max(0, duration));
  if (which === "in") return { in: at, out: finite(marks.out) && marks.out <= at ? null : marks.out };
  return { in: finite(marks.in) && marks.in >= at ? null : marks.in, out: at };
}

/** Trecho marcado, só quando as duas marcas existem e a Saída vem depois da Entrada. */
export function markedRange(marks: InOutMarks): TimeRange | null {
  if (!finite(marks.in) || !finite(marks.out) || marks.out <= marks.in) return null;
  return { start: marks.in, end: marks.out };
}

const isVideoOf = (clip: Clip, assetId: string) => clip.assetId === assetId && !clip.text;

/**
 * Converte um trecho do TIMELINE nos trechos do VÍDEO ORIGINAL que tocam nele, na ordem.
 * O vídeo completo pode ter só os momentos de fala emendados (e cortes feitos à mão), então
 * um trecho marcado pode cair em mais de um clipe. Trechos contínuos no original viram um só.
 */
export function sourcePieces(clips: Clip[], assetId: string, range: TimeRange, fps: number): TimeRange[] {
  const frame = 1 / Math.max(1, fps);
  const pieces: TimeRange[] = [];
  const videos = clips.filter((c) => isVideoOf(c, assetId)).sort((a, b) => a.start - b.start);
  for (const clip of videos) {
    const from = Math.max(range.start, clip.start);
    const to = Math.min(range.end, clip.start + clip.duration);
    if (to - from < frame) continue;
    const speed = clip.speed > 0 ? clip.speed : 1;
    const piece = { start: clip.sourceIn + (from - clip.start) * speed, end: clip.sourceIn + (to - clip.start) * speed };
    const last = pieces[pieces.length - 1];
    if (last && Math.abs(piece.start - last.end) < frame) pieces[pieces.length - 1] = { start: last.start, end: piece.end };
    else pieces.push(piece);
  }
  return pieces;
}

/** Título do corte: as primeiras palavras faladas no trecho (a pessoa troca depois, se quiser). */
export function manualCutTitle(words: Word[], pieces: TimeRange[]): string {
  const spoken = pieces
    .flatMap((p) => words.filter((w) => w.word.trim() && w.start >= p.start - 0.05 && w.start < p.end))
    .slice(0, TITLE_WORDS)
    .map((w) => w.word.trim());
  const title = spoken.join(" ").replace(/[\s,;:.!?…-]+$/, "").slice(0, MAX_TITLE_CHARS).trim();
  return title ? `${title}…` : FALLBACK_TITLE;
}

export const isFullVideoTimeline = (project: Pick<Project, "activeTimeline">) =>
  project.activeTimeline?.name === FULL_VIDEO_TIMELINE_NAME;

export interface ManualCutResult {
  project: Project;
  /** Id e nome do timeline novo. */
  id: string;
  name: string;
  /** Duração do corte, em segundos. */
  duration: number;
}

/**
 * Cria o corte manual: um timeline novo (antes do "Vídeo completo", numerado depois dos outros)
 * com os trechos do vídeo que tocam no intervalo marcado e a legenda deles, no mesmo formato dos
 * cortes da IA. `style`, se vier, veste a legenda do corte novo (o estilo em uso no projeto).
 * O timeline aberto continua o mesmo, para a pessoa seguir marcando.
 */
export function addManualCut(project: Project, input: {
  asset: MediaAsset;
  words: Word[];
  range: TimeRange;
  title?: string;
  style?: (content: TimelineContent) => TimelineContent;
}): ManualCutResult {
  const { asset, words, range } = input;
  if (!(range.end > range.start)) throw new Error("Marque a Entrada (I) e a Saída (O) do corte.");
  const pieces = sourcePieces(project.clips, asset.id, range, project.fps);
  const duration = pieces.reduce((sum, p) => sum + p.end - p.start, 0);
  if (duration < MIN_MANUAL_CUT_SECONDS) throw new Error("O trecho marcado não tem vídeo suficiente (mínimo de 1 segundo).");
  const title = input.title?.trim() || manualCutTitle(words, pieces);
  const inserted = insertCuts(project, asset, [{ title, pieces }], words);
  const id = inserted.ids[0];
  const others = inserted.project.otherTimelines ?? [];
  const timeline = others.find((t) => t.id === id);
  if (!timeline) throw new Error("Não deu para criar o timeline do corte.");
  const styled = input.style ? { ...timeline, ...input.style(timelineContent(timeline)) } : timeline;
  return {
    id,
    name: styled.name,
    duration,
    project: { ...inserted.project, otherTimelines: others.map((t) => (t.id === id ? styled : t)) },
  };
}
