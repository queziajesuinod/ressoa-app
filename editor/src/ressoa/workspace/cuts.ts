import { activateTimeline, projectTimelineLabels } from "../../core/projectTimelines";
import type { Project, TimelineContent } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";

// RESSOA: a galeria de cortes e o "Publicar". Cada timeline é um corte (o "Vídeo completo" é o
// timeline de corte manual). A pessoa marca cada corte como aprovado ou descartado.

export type CutStatus = "revisar" | "aprovado" | "descartado";

export interface CutCard {
  id: string;
  /** Nome do timeline ("Corte 3 — Deus não desiste"). */
  name: string;
  /** Título sem o "Corte N — ". */
  title: string;
  index: number;
  duration: number;
  status: CutStatus;
  isFull: boolean;
  active: boolean;
  /** Primeiras palavras da legenda (prévia em texto). */
  preview: string;
}

const contentDuration = (c: Pick<TimelineContent, "clips">) => c.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);

function captionPreview(c: Pick<TimelineContent, "clips">): string {
  return c.clips
    .filter((clip) => clip.text)
    .sort((a, b) => a.start - b.start)
    .slice(0, 8)
    .map((clip) => clip.text!.text.trim())
    .join(" ")
    .slice(0, 80);
}

export function cutCards(project: Project, statuses: Record<string, CutStatus>): CutCard[] {
  const active = project.activeTimeline?.id ?? project.id;
  return projectTimelineLabels(project).map((label) => {
    const content = label.id === active ? project : project.otherTimelines?.find((t) => t.id === label.id) ?? project;
    return {
      id: label.id,
      name: label.name,
      title: label.name.replace(/^Corte \d+\s*—\s*/, "") || label.name,
      index: label.index,
      duration: contentDuration(content),
      status: statuses[label.id] ?? "revisar",
      isFull: label.name === FULL_VIDEO_TIMELINE_NAME,
      active: label.id === active,
      preview: captionPreview(content),
    };
  });
}

/** O projeto com o corte `id` aberto (para exportar sem mexer no que está na tela). */
export function projectForCut(project: Project, id: string): Project {
  return activateTimeline(project, id);
}

/** Nome de arquivo seguro: "01 - Deus não desiste". */
export function publishFileName(index: number, title: string): string {
  const clean = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "corte";
  return `${String(index + 1).padStart(2, "0")} - ${clean}`;
}

/** Cortes que vão para publicação: os aprovados; se nenhum foi aprovado, todos que não foram descartados. */
export function cutsToPublish(cards: CutCard[]): CutCard[] {
  const cuts = cards.filter((c) => !c.isFull);
  const approved = cuts.filter((c) => c.status === "aprovado");
  return approved.length ? approved : cuts.filter((c) => c.status !== "descartado");
}

// ---- Onde fica guardado ----
const KEY = (projectId: string) => `ressoa.cutStatus.${projectId}`;

export function loadCutStatuses(projectId: string): Record<string, CutStatus> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(projectId)) || "{}") as Record<string, unknown>;
    const out: Record<string, CutStatus> = {};
    for (const [k, v] of Object.entries(raw)) if (v === "aprovado" || v === "descartado") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function saveCutStatus(projectId: string, timelineId: string, status: CutStatus): Record<string, CutStatus> {
  const next = { ...loadCutStatuses(projectId) };
  if (status === "revisar") delete next[timelineId];
  else next[timelineId] = status;
  localStorage.setItem(KEY(projectId), JSON.stringify(next));
  return next;
}
