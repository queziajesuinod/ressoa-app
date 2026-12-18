import { timelineContent } from "../../core/projectTimelines";
import type { MediaAsset, Project, ProjectTimeline, TextStyle } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import { applyTemplateToContent, type CaptionEdits, type CaptionSpecial, type Measure, type TranscriptWord } from "./engine";
import type { FaceZone } from "./faceZone";
import { applyTextFont } from "./textFont";
import { BUILT_IN_TEMPLATES, normalizeTemplate, type CaptionTemplate } from "./templates";

// RESSOA (Fase 5): aplica o modelo de legenda ao projeto — no timeline aberto ou em TODOS os cortes
// de uma vez (edição em massa). O vídeo completo de 2 h fica com a legenda simples.

export type StyleScope = "atual" | "cortes";

/** Timelines que recebem a legenda neste escopo (os cortes com o vídeo; nunca o vídeo completo em "cortes"). */
export function styleTargets(project: Project, asset: Pick<MediaAsset, "id">, scope: StyleScope): { id: string; name: string; content: ReturnType<typeof timelineContent> }[] {
  const out: { id: string; name: string; content: ReturnType<typeof timelineContent> }[] = [];
  const active = project.activeTimeline;
  const activeName = active?.name ?? "";
  if (active && (scope === "atual" || activeName !== FULL_VIDEO_TIMELINE_NAME) && hasVideo(project.clips, asset)) {
    out.push({ id: active.id, name: activeName, content: timelineContent(project) });
  }
  if (scope === "cortes") {
    for (const t of project.otherTimelines ?? []) {
      if (t.name !== FULL_VIDEO_TIMELINE_NAME && hasVideo(t.clips, asset)) out.push({ id: t.id, name: t.name, content: timelineContent(t) });
    }
  }
  return out;
}

export interface ApplyResult {
  project: Project;
  timelines: number;
  words: number;
  skipped: string[];
}

const hasVideo = (clips: ProjectTimeline["clips"], asset: Pick<MediaAsset, "id">) => clips.some((c) => c.assetId === asset.id && !c.text);

export function applyStyleToProject(project: Project, input: {
  asset: Pick<MediaAsset, "id">;
  transcript: TranscriptWord[];
  template: CaptionTemplate;
  measure: Measure;
  edits?: CaptionEdits;
  scope: StyleScope;
  /** Faixa do rosto de cada timeline (por id): a legenda sai de cima dela. */
  faceZones?: Map<string, FaceZone>;
  /**
   * Só em trechos: `template` vai nos trechos de cada timeline (por id) e `base` no resto.
   * Timeline sem trecho fica como estava.
   */
  trechos?: { base: CaptionTemplate; ranges: Map<string, { start: number; end: number }[]> };
}): ApplyResult {
  const { asset, transcript, template, measure, edits, scope, faceZones, trechos } = input;
  const skipped: string[] = [];
  let words = 0;
  let timelines = 0;
  const activeName = project.activeTimeline?.name ?? "";

  const run = (name: string, content: ReturnType<typeof timelineContent>, timelineId?: string) => {
    const zone = timelineId ? faceZones?.get(timelineId) : undefined;
    let result: { content: typeof content; words: number };
    if (trechos) {
      const ranges = timelineId ? trechos.ranges.get(timelineId) ?? [] : [];
      const special: CaptionSpecial = { template, ranges };
      result = ranges.length ? applyTemplateToContent(content, asset, transcript, trechos.base, measure, edits, zone, special) : { content, words: 0 };
    } else {
      result = applyTemplateToContent(content, asset, transcript, template, measure, edits, zone);
    }
    if (!result.words) skipped.push(name);
    else {
      words += result.words;
      timelines += 1;
    }
    return result.content;
  };

  let root = timelineContent(project);
  const wantsActive = scope === "atual" || activeName !== FULL_VIDEO_TIMELINE_NAME;
  if (wantsActive && hasVideo(project.clips, asset)) root = run(activeName, root, project.activeTimeline?.id);
  else if (scope === "cortes") skipped.push(activeName);

  const others = (project.otherTimelines ?? []).map((t) => {
    if (scope !== "cortes") return t;
    if (t.name === FULL_VIDEO_TIMELINE_NAME || !hasVideo(t.clips, asset)) {
      skipped.push(t.name);
      return t;
    }
    return { ...t, ...run(t.name, timelineContent(t), t.id) };
  });

  return { project: { ...project, ...root, otherTimelines: others }, timelines, words, skipped };
}

// ---- Medida real do texto (canvas do navegador, mesma fonte do desenho) ----
let measureCtx: CanvasRenderingContext2D | null = null;
export const canvasMeasure: Measure = (text, style) => {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * style.fontSize * 0.55;
  applyTextFont(measureCtx, { ...(style as TextStyle), text });
  return measureCtx.measureText(text).width;
};

// ---- Onde fica guardado ----
const STYLE_KEY = (projectId: string) => `ressoa.captionStyle.${projectId}`;
const SAVED_KEY = "ressoa.captionTemplates";
const MAX_SAVED = 50;

/** Modelo em uso no projeto (o último aplicado) — ponto de partida da edição em massa. */
export function loadProjectStyle(projectId: string): CaptionTemplate {
  try {
    const raw = localStorage.getItem(STYLE_KEY(projectId));
    if (raw) return normalizeTemplate(JSON.parse(raw));
  } catch {
    /* estilo corrompido: volta ao padrão */
  }
  return BUILT_IN_TEMPLATES[0];
}

/** A pessoa já aplicou um estilo neste projeto (senão os cortes estão com a legenda simples). */
export function hasProjectStyle(projectId: string): boolean {
  return localStorage.getItem(STYLE_KEY(projectId)) !== null;
}

export function saveProjectStyle(projectId: string, template: CaptionTemplate): void {
  localStorage.setItem(STYLE_KEY(projectId), JSON.stringify(template));
}

/** Modelos salvos pela pessoa (aparecem junto dos prontos). */
export function loadSavedTemplates(): CaptionTemplate[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
    return Array.isArray(list) ? list.slice(0, MAX_SAVED).map((t) => normalizeTemplate(t)) : [];
  } catch {
    return [];
  }
}

export function saveTemplate(template: CaptionTemplate): CaptionTemplate[] {
  const list = loadSavedTemplates().filter((t) => t.id !== template.id);
  const next = [{ ...template, builtIn: false }, ...list].slice(0, MAX_SAVED);
  localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  return next;
}

export function deleteSavedTemplate(id: string): CaptionTemplate[] {
  const next = loadSavedTemplates().filter((t) => t.id !== id);
  localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  return next;
}
