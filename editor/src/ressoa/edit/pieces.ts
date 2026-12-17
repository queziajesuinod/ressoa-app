import { createClip, createTrack, snapToFrame } from "../../core/model";
import type { Clip, MediaAsset, TimelineContent, Track } from "../../core/types";

// RESSOA (Fase 8): as animações da biblioteca da pessoa, já renderizadas, entram numa faixa própria
// ("Animações") logo abaixo da legenda e acima do vídeo/transições. Aplicar de novo troca as peças.

export const PIECES_TRACK_NAME = "Animações";

export interface PlacedPiece {
  asset: MediaAsset;
  /** Segundo do timeline em que a peça entra. */
  at: number;
  duration: number;
}

/** Troca as peças da faixa "Animações" (sem peças, só limpa a faixa). */
export function applyPiecesToContent(content: TimelineContent, placed: PlacedPiece[]): { content: TimelineContent; pieces: number } {
  const fps = content.fps;
  const existing = content.tracks.find((t) => t.kind === "video" && t.name === PIECES_TRACK_NAME);
  const withoutOld = content.clips.filter((c) => !existing || c.trackId !== existing.id);
  if (!placed.length) return { content: { ...content, clips: withoutOld }, pieces: 0 };
  const track: Track = { ...(existing ?? createTrack("video", PIECES_TRACK_NAME)), muted: true };
  // Logo depois das faixas de texto (a legenda fica por cima de tudo).
  let tracks = content.tracks.filter((t) => t.id !== track.id);
  const firstVisual = tracks.findIndex((t) => t.kind !== "text");
  tracks = firstVisual >= 0 ? [...tracks.slice(0, firstVisual), track, ...tracks.slice(firstVisual)] : [...tracks, track];
  const end = Math.max(0, ...withoutOld.filter((c) => !c.text).map((c) => c.start + c.duration));
  const clips: Clip[] = [];
  for (const p of [...placed].sort((a, b) => a.at - b.at)) {
    const start = snapToFrame(Math.max(0, p.at), fps);
    const prev = clips[clips.length - 1];
    if (prev && start < prev.start + prev.duration) continue; // nunca encavala
    const duration = snapToFrame(Math.min(p.duration, p.asset.duration, (end || Infinity) - start), fps);
    if (duration < 2 / fps) continue;
    const base = createClip(p.asset, track.id, start, fps);
    clips.push({
      ...base,
      name: p.asset.name,
      duration,
      muted: true,
      volume: 0,
      transform: { ...base.transform, scale: 1, x: 0, y: 0, opacity: 1 },
    });
  }
  return { content: { ...content, tracks, clips: [...withoutOld, ...clips] }, pieces: clips.length };
}
