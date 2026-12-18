import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import { timelineContent } from "../../core/projectTimelines";
import type { Clip, Keyframe, MediaAsset, Project, TimelineContent, Track } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import { matteAligner, type FaceSample, type PopOutRequest } from "./recorte";
import { TRANSITION_TRACK_NAME } from "./transitions";

// RESSOA: TRANSIÇÃO EM SILHUETA BRANCA (das referências de culto): na troca, a pessoa vira uma silhueta branca
// por um instante, exatamente por cima dela (mesma posição e zoom do vídeo), e some. A silhueta é o vídeo só da
// pessoa (a mesma separação do "pessoa saindo da caixa") pintado de branco.

export const SILHOUETTE_TRACK = "Silhueta";
/** Quanto a silhueta fica antes e depois do instante da troca (s). */
export const SILHOUETTE = { before: 0.12, after: 0.3, fadeIn: 0.05, fadeOut: 0.12 };

export interface SilhouetteRequest extends PopOutRequest {
  /** Instante da troca, no tempo do timeline. */
  at: number;
  /** Começo da silhueta no timeline. */
  timelineStart: number;
}

const isVideoOf = (content: TimelineContent, asset: Pick<MediaAsset, "id">) => (c: Clip) =>
  c.assetId === asset.id && !c.text && content.tracks.find((t) => t.id === c.trackId)?.kind === "video";

const SOLID_ACCENTS = new Set(["Painel de cor", "Flash de cor"]);

/** Instantes das trocas para a silhueta: o meio do primeiro acento de cor de cada timeline (como na referência). */
export function silhouetteTimes(content: TimelineContent, max = 1): number[] {
  const track = content.tracks.find((t) => t.kind === "video" && t.name === TRANSITION_TRACK_NAME);
  if (!track) return [];
  const accents = content.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
  // A silhueta branca aparece melhor sobre cor (painel/flash) do que sobre um overlay claro: esses vêm primeiro.
  const solid = accents.filter((c) => SOLID_ACCENTS.has(c.name));
  const chosen = [...solid, ...accents.filter((c) => !SOLID_ACCENTS.has(c.name))].slice(0, max).sort((a, b) => a.start - b.start);
  return chosen.map((c) => Math.round((c.start + c.duration / 2) * 1000) / 1000);
}

/** O quadrado em volta de quem fala (vídeo deitado: a altura toda; em pé: a largura toda). */
function square(asset: Pick<MediaAsset, "width" | "height">, faces: FaceSample[]): { x: number; y: number; side: number } {
  const w = asset.width, h = asset.height;
  const side = Math.round(Math.min(w, h));
  const seen = faces.filter((f) => f.face).map((f) => f.face!);
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : 0.5);
  const cx = median(seen.map((f) => f.x + f.width / 2)) * w;
  const cy = median(seen.map((f) => f.y + f.height / 2)) * h;
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  return {
    x: w > side ? Math.round(clamp(cx - side / 2, 0, w - side)) : 0,
    // Em pé: o quadrado desce um pouco abaixo do rosto (pega ombros e mãos).
    y: h > side ? Math.round(clamp(cy - side * 0.35, 0, h - side)) : 0,
    side,
  };
}

/** Um pedido de silhueta por instante (o clipe de vídeo que está na tela ali, sem mudança de velocidade). */
export function silhouetteRequests(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id" | "width" | "height">,
  times: number[],
  faces: FaceSample[] = [],
): SilhouetteRequest[] {
  if (!asset.width || !asset.height) return [];
  const videos = content.clips.filter(isVideoOf(content, asset));
  const out: SilhouetteRequest[] = [];
  for (const at of times) {
    const v = videos.find((c) => at >= c.start && at < c.start + c.duration);
    if (!v || v.speedCurve || Math.abs(v.speed - 1) > 1e-6) continue;
    const start = Math.max(v.start, at - SILHOUETTE.before);
    const end = Math.min(v.start + v.duration, at + SILHOUETTE.after);
    if (end - start < 0.15) continue;
    const source = v.sourceIn + (start - v.start);
    const near = faces.filter((f) => Math.abs(f.t - (v.sourceIn + (at - v.start))) <= 2);
    out.push({ clipId: v.id, at, timelineStart: start, start: Math.round(source * 1000) / 1000, duration: Math.round((end - start) * 1000) / 1000, ...square(asset, near.length ? near : faces) });
  }
  return out;
}

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"] = "linear"): Keyframe => ({
  id: id(), time, property, value, easing,
});

/** Põe as silhuetas (vídeos brancos já prontos) na faixa "Silhueta", acima da cor da transição. Troca as antigas. */
export function addSilhouetteClips(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id" | "width" | "height">,
  items: { asset: Pick<MediaAsset, "id" | "width" | "height">; request: SilhouetteRequest }[],
): { content: TimelineContent; clips: number } {
  const old = content.tracks.find((t) => t.kind === "video" && t.name === SILHOUETTE_TRACK);
  const base: TimelineContent = {
    ...content,
    tracks: old ? content.tracks.filter((t) => t.id !== old.id) : content.tracks,
    clips: old ? content.clips.filter((c) => c.trackId !== old.id) : content.clips,
  };
  const videos = new Map(base.clips.filter(isVideoOf(base, asset)).map((c) => [c.id, c]));
  const usable = items.filter((i) => videos.has(i.request.clipId));
  if (!usable.length) return { content: base, clips: 0 };
  const track: Track = { ...(old ?? createTrack("video", SILHOUETTE_TRACK)), muted: true, hidden: false, locked: false };
  // Por cima da cor da transição (como na referência: a silhueta branca sobre o acento), senão logo acima do vídeo.
  const videoTrackId = videos.get(usable[0].request.clipId)!.trackId;
  const accents = base.tracks.findIndex((t) => t.kind === "video" && t.name === TRANSITION_TRACK_NAME);
  const tracks = [...base.tracks];
  tracks.splice(accents >= 0 ? accents : Math.max(0, tracks.findIndex((t) => t.id === videoTrackId)), 0, track);
  const fps = content.fps;
  const neutral = createClip(undefined, track.id, 0, fps).adjustments;
  const added: Clip[] = usable.map(({ asset: matte, request }) => {
    const v = videos.get(request.clipId)!;
    const align = matteAligner(v, asset, matte, request, content);
    const start = snapToFrame(request.timelineStart, fps);
    const duration = snapToFrame(request.duration, fps);
    const offset = start - v.start;
    // Segue o zoom do vídeo: um ponto a cada ~0,1 s.
    const steps = Math.max(1, Math.round(duration / 0.1));
    const motion = Array.from({ length: steps + 1 }, (_, i) => {
      const t = (duration * i) / steps;
      const p = align(offset + t);
      return [kf(t, "x", p.x), kf(t, "y", p.y), kf(t, "scale", p.scale)];
    }).flat();
    const first = align(offset);
    const fade = [
      kf(0, "opacity", 0), kf(Math.min(SILHOUETTE.fadeIn, duration / 3), "opacity", 1),
      kf(Math.max(duration - SILHOUETTE.fadeOut, duration / 2), "opacity", 1), kf(duration, "opacity", 0, "easeOut"),
    ];
    return {
      id: id(), trackId: track.id, assetId: matte.id, name: "Silhueta branca", start, duration,
      sourceIn: 0, speed: 1, volume: 0, muted: true,
      transform: { ...v.transform, x: first.x, y: first.y, scale: first.scale, opacity: 1 },
      adjustments: { ...neutral },
      fadeIn: 0, fadeOut: 0, audioFadeIn: 0, audioFadeOut: 0,
      keyframes: [...motion, ...fade],
      crop: v.crop ? { ...v.crop } : undefined,
      frame: v.frame ? { ...v.frame } : undefined,
    };
  });
  return { content: { ...base, tracks, clips: [...base.clips, ...added] }, clips: added.length };
}

interface Target { id: string; active: boolean; content: TimelineContent }

/** Timelines que recebem a silhueta (este corte ou todos; nunca o vídeo completo). */
export function silhouetteTargets(project: Project, scope: "atual" | "cortes"): Target[] {
  const list: Target[] = [{ id: project.activeTimeline?.id ?? "", active: true, content: timelineContent(project) }];
  if (scope === "cortes") for (const t of project.otherTimelines ?? []) list.push({ id: t.id, active: false, content: timelineContent(t) });
  const names = new Map([[project.activeTimeline?.id ?? "", project.activeTimeline?.name ?? ""], ...(project.otherTimelines ?? []).map((t) => [t.id, t.name] as const)]);
  return list.filter((t) => names.get(t.id) !== FULL_VIDEO_TIMELINE_NAME);
}

/** Aplica as silhuetas prontas em cada timeline (por id). */
export function applySilhouettesToProject(
  project: Project,
  asset: Pick<MediaAsset, "id" | "width" | "height">,
  byTimeline: Map<string, { asset: Pick<MediaAsset, "id" | "width" | "height">; request: SilhouetteRequest }[]>,
): { project: Project; clips: number } {
  let next = project;
  let clips = 0;
  for (const t of silhouetteTargets(project, "cortes")) {
    const items = byTimeline.get(t.id);
    if (!items?.length) continue;
    const result = addSilhouetteClips(t.content, asset, items);
    clips += result.clips;
    next = t.active
      ? { ...next, ...result.content }
      : { ...next, otherTimelines: (next.otherTimelines ?? []).map((o) => (o.id === t.id ? { ...o, ...result.content } : o)) };
  }
  return { project: next, clips };
}
