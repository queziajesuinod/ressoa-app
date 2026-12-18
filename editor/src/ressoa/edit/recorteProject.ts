// RESSOA: Recorte no projeto inteiro — escolhe os timelines (este corte ou todos, nunca o vídeo completo de 2 h),
// diz quais instantes do vídeo olhar (rosto) e aplica/tira o recorte em cada um. Sem tela: dá para testar.
import { timelineContent } from "../../core/projectTimelines";
import type { MediaAsset, Project, TimelineContent } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import {
  addPopOutClips, applyRecorteToContent, popOutRequests, removeRecorteFromContent, type BoxShape, type FaceSample, type PopOutRequest, type RecorteSettings,
} from "./recorte";

export type RecorteScope = "atual" | "cortes";
type Word = { word: string; start: number; end: number };

/** Máximo de quadros olhados por corte (um corte de 1 min fica a cada 0,5 s). */
export const MAX_FACE_SAMPLES = 160;
const STEP = 0.5;

interface Target { name: string; content: TimelineContent; active: boolean; id: string }

function targets(project: Project, scope: RecorteScope): Target[] {
  const list: Target[] = [{ name: project.activeTimeline?.name ?? "", content: timelineContent(project), active: true, id: project.activeTimeline?.id ?? "" }];
  if (scope === "cortes") for (const t of project.otherTimelines ?? []) list.push({ name: t.name, content: timelineContent(t), active: false, id: t.id });
  return list.filter((t) => t.name !== FULL_VIDEO_TIMELINE_NAME);
}

const videoClips = (content: TimelineContent, asset: Pick<MediaAsset, "id">) =>
  content.clips.filter((c) => c.assetId === asset.id && !c.text);

/** Instantes do vídeo original para olhar o rosto nos cortes escolhidos (a cada 0,5 s, com teto por corte). */
export function recorteSampleTimes(project: Project, asset: Pick<MediaAsset, "id">, scope: RecorteScope, every = STEP): number[] {
  const times = new Set<number>();
  for (const t of targets(project, scope)) {
    const ranges = videoClips(t.content, asset).map((c) => ({ start: c.sourceIn, end: c.sourceIn + c.duration * (c.speed > 0 ? c.speed : 1) }));
    const total = ranges.reduce((a, r) => a + (r.end - r.start), 0);
    const step = Math.max(every, total / MAX_FACE_SAMPLES);
    for (const r of ranges) for (let s = r.start + step / 2; s < r.end; s += step) times.add(Math.round(s * 100) / 100);
  }
  return [...times].sort((a, b) => a - b);
}

/** Palavras da transcrição no tempo do timeline (onde cada uma aparece no corte montado). */
export function timelineWords(content: TimelineContent, asset: Pick<MediaAsset, "id">, transcript: Word[]): Word[] {
  const out: Word[] = [];
  for (const c of videoClips(content, asset)) {
    const speed = c.speed > 0 ? c.speed : 1;
    const end = c.sourceIn + c.duration * speed;
    for (const w of transcript) {
      if (w.start < c.sourceIn - 0.02 || w.start >= end) continue;
      out.push({ word: w.word, start: c.start + (w.start - c.sourceIn) / speed, end: c.start + (Math.min(w.end, end) - c.sourceIn) / speed });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export interface RecorteProjectResult { project: Project; timelines: number; shots: Record<BoxShape, number>; skipped: string[] }

function replace(project: Project, target: Target, content: TimelineContent): Project {
  if (target.active) return { ...project, ...content };
  return { ...project, otherTimelines: (project.otherTimelines ?? []).map((t) => (t.id === target.id ? { ...t, ...content } : t)) };
}

export function applyRecorteToProject(project: Project, input: {
  asset: Pick<MediaAsset, "id" | "width" | "height">;
  transcript: Word[];
  settings: RecorteSettings;
  scope: RecorteScope;
  /** Só um trecho (do timeline aberto). */
  range?: { start: number; end: number } | null;
  samples: FaceSample[];
  backgroundAsset?: Pick<MediaAsset, "id" | "name" | "width" | "height" | "kind"> | null;
}): RecorteProjectResult {
  const { asset, transcript, settings, range = null, samples, backgroundAsset } = input;
  const scope = range ? "atual" : input.scope;
  const shots: Record<BoxShape, number> = { alta: 0, quadrada: 0, larga: 0, cartao: 0, personalizada: 0 };
  const skipped: string[] = [];
  let next = project;
  let timelines = 0;
  for (const t of targets(project, scope)) {
    if (!videoClips(t.content, asset).length) { skipped.push(t.name); continue; }
    // Trecho do modelo (fração): vale em cada corte, do tamanho dele. Um trecho marcado à mão tem prioridade.
    const end = Math.max(...videoClips(t.content, asset).map((c) => c.start + c.duration));
    const span = !range && settings.span ? { start: end * settings.span.start, end: end * settings.span.end } : null;
    const result = applyRecorteToContent({
      content: t.content, asset, settings, samples, words: timelineWords(t.content, asset, transcript), backgroundAsset, range: range ?? span,
    });
    next = replace(next, t, result.content);
    timelines += 1;
    for (const k of Object.keys(shots) as BoxShape[]) shots[k] += result.shots[k];
  }
  if (!timelines) throw new Error("Nenhum corte com este vídeo para pôr no recorte (o vídeo completo não recebe recorte).");
  return { project: next, timelines, shots, skipped };
}

export function removeRecorteFromProject(project: Project, asset: Pick<MediaAsset, "id" | "width" | "height">, scope: RecorteScope): { project: Project; timelines: number } {
  let next = project;
  let timelines = 0;
  for (const t of targets(project, scope)) {
    if (!videoClips(t.content, asset).some((c) => c.frame || c.crop)) continue;
    next = replace(next, t, removeRecorteFromContent(t.content, asset));
    timelines += 1;
  }
  if (!timelines) throw new Error(scope === "atual" ? "Este corte não tem recorte." : "Nenhum corte tem recorte.");
  return { project: next, timelines };
}

/** Pedaços (de todos os timelines escolhidos) que ganham a pessoa saindo da caixa. */
export function popOutPlan(project: Project, asset: Pick<MediaAsset, "id" | "width" | "height">, scope: RecorteScope, samples: FaceSample[]): PopOutRequest[] {
  return targets(project, scope).flatMap((t) => popOutRequests(t.content, asset, samples));
}

/** Põe os vídeos da pessoa (já prontos) na faixa "Pessoa" dos timelines que têm esses pedaços. */
export function applyPopOutToProject(
  project: Project,
  asset: Pick<MediaAsset, "id" | "width" | "height">,
  mattes: Map<string, { asset: Pick<MediaAsset, "id" | "name" | "width" | "height">; request: PopOutRequest }>,
): { project: Project; clips: number } {
  let next = project;
  let clips = 0;
  const all: Target[] = [
    { name: project.activeTimeline?.name ?? "", content: timelineContent(project), active: true, id: project.activeTimeline?.id ?? "" },
    ...(project.otherTimelines ?? []).map((t) => ({ name: t.name, content: timelineContent(t), active: false, id: t.id })),
  ];
  for (const t of all) {
    if (!t.content.clips.some((c) => mattes.has(c.id))) continue;
    const result = addPopOutClips(t.content, asset, mattes);
    next = replace(next, t, result.content);
    clips += result.clips;
  }
  return { project: next, clips };
}
