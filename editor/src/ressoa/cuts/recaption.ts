import { createTrack, snapToFrame } from "../../core/model";
import type { Clip, Project, Track } from "../../core/types";
import { captionClips, CUT_CANVAS, type Word } from "./buildCutsProject";
import { RAW_CAPTION_STYLE, type VideoType } from "./cutStyles";

// RESSOA (Fase 2b): refaz a legenda do timeline aberto a partir da transcrição guardada.
// Para quando a pessoa estende/encurta um corte à mão: a legenda passa a cobrir exatamente os
// trechos de vídeo que estão no timeline agora (sem chamar a IA de novo).

export interface SavedTranscript {
  assetPath: string;
  videoType: VideoType;
  words: Word[];
}

const CAPTION_TRACK_NAME = "Legenda";
const samePath = (a: string, b: string) => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();

/** Vídeo do timeline aberto que tem transcrição (o 1º clipe de vídeo da linha do tempo). */
export function timelineVideoPath(project: Project): string | null {
  const clip = [...project.clips].filter((c) => c.assetId && !c.text).sort((a, b) => a.start - b.start)[0];
  const asset = clip && project.assets.find((a) => a.id === clip.assetId && a.kind === "video");
  return asset ? asset.path : null;
}

export function recaptionTimeline(project: Project, transcript: SavedTranscript): Project {
  const asset = project.assets.find((a) => a.kind === "video" && samePath(a.path, transcript.assetPath));
  if (!asset) throw new Error("O vídeo deste timeline não é o que foi transcrito.");
  const videos = project.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);
  if (!videos.length) throw new Error("Este timeline não tem trechos do vídeo transcrito.");

  const style = RAW_CAPTION_STYLE; // legenda bruta; o estilo é aplicado depois
  const existing = project.tracks.find((t) => t.kind === "text" && t.name === CAPTION_TRACK_NAME);
  const track: Track = existing ?? createTrack("text", CAPTION_TRACK_NAME);
  const words = [...transcript.words].sort((a, b) => a.start - b.start);
  const { fps } = CUT_CANVAS;

  const captions: Clip[] = [];
  for (const video of videos) {
    const speed = video.speed > 0 ? video.speed : 1;
    const range = { start: video.sourceIn, end: video.sourceIn + video.duration * speed };
    for (const clip of captionClips(track.id, words, range, style, false)) {
      const start = snapToFrame(video.start + clip.start / speed, fps);
      const end = Math.min(video.start + video.duration, start + clip.duration / speed);
      if (end - start >= 1 / fps) captions.push({ ...clip, start, duration: snapToFrame(end - start, fps) });
    }
  }

  return {
    ...project,
    tracks: existing ? project.tracks : [track, ...project.tracks],
    clips: [...project.clips.filter((c) => c.trackId !== track.id), ...captions],
  };
}
