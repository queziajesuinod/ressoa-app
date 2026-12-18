import { createTrack } from "../../core/model";
import type { Clip, MediaAsset, Project } from "../../core/types";
import { timelineSilences } from "../edit/applyEdit";
import { applyMusicToContent, NO_MUSIC, type MoodId } from "../edit/music";
import { NO_SOUNDS, SOUND_TRACK_NAME, soundClip, type SoundId } from "../edit/sounds";

// RESSOA: a aba Áudio das Ferramentas põe trilha e efeitos sonoros direto no corte aberto, com as
// mesmas regras da Edição (trilha abaixa na fala, som calibrado abaixo da voz).

/** Os clipes do vídeo do corte (no tempo do timeline). */
export const cutVideoClips = (project: Pick<Project, "clips" | "tracks">, assetId: string): Clip[] =>
  project.clips.filter((c) => c.assetId === assetId && !c.text && project.tracks.find((t) => t.id === c.trackId)?.kind === "video");

/** Início e fim do corte: do vídeo, ou do projeto inteiro se não houver vídeo. */
export function cutRange(project: Pick<Project, "clips" | "tracks">, assetId: string | undefined): { start: number; end: number } {
  const videos = assetId ? cutVideoClips(project, assetId) : [];
  const source = videos.length ? videos : project.clips;
  if (!source.length) return { start: 0, end: 0 };
  return { start: Math.min(...source.map((c) => c.start)), end: Math.max(...source.map((c) => c.start + c.duration)) };
}

const withAsset = (project: Project, asset: MediaAsset): { project: Project; asset: MediaAsset } => {
  const existing = project.assets.find((a) => a.id === asset.id || (a.path === asset.path && !a.missing));
  return existing ? { project, asset: existing } : { project: { ...project, assets: [...project.assets, asset] }, asset };
};

export interface MusicPlacement {
  videoAssetId: string;
  /** Palavras no tempo do timeline: a trilha abaixa nelas. */
  words: { start: number; end: number }[];
  /** Pausas da fala no tempo do vídeo (a trilha sobe nelas). */
  pauses: { start: number; end: number }[];
  mood: MoodId;
  /** Ganho próprio da faixa (para igualar as faixas incluídas). */
  gain: number;
}

export const TOOL_MUSIC = { volume: 0.45, duckDb: 14, fadeIn: 0.8, fadeOut: 1.8 };

/** Troca a trilha do corte pela música (corte inteiro, abaixando na fala). */
export function placeMusicInCut(project: Project, music: MediaAsset, p: MusicPlacement): { project: Project; placed: boolean } {
  const range = cutRange(project, p.videoAssetId);
  if (range.end - range.start < 0.5) throw new Error("Abra um corte com vídeo para colocar a trilha.");
  const added = withAsset(project, music);
  const videos = cutVideoClips(added.project, p.videoAssetId);
  const options = { ...NO_MUSIC, ...TOOL_MUSIC, enabled: true, mood: p.mood, volume: Math.round(TOOL_MUSIC.volume * p.gain * 100) / 100 };
  const result = applyMusicToContent(added.project, added.asset, options, range, p.words, timelineSilences(videos, p.pauses));
  if (!result.placed) return { project, placed: false };
  return { project: { ...added.project, tracks: result.content.tracks, clips: result.content.clips }, placed: true };
}

/** Põe o som com o ponto forte dele em `at`, na faixa "Efeitos sonoros". */
export function placeSoundAt(project: Project, sound: MediaAsset, soundId: SoundId, at: number): { project: Project; clip: Clip } {
  const added = withAsset(project, sound);
  const existing = added.project.tracks.find((t) => t.kind === "audio" && t.name === SOUND_TRACK_NAME && !t.locked);
  const track = existing ?? createTrack("audio", SOUND_TRACK_NAME);
  const end = Math.max(at + 3, cutRange(added.project, undefined).end);
  const clip = soundClip({ sound: soundId, at, kind: "destaque" }, added.asset, track.id, NO_SOUNDS, { start: 0, end }, project.fps);
  if (!clip) throw new Error("Não deu para pôr este som aqui. Mova o ponto atual para dentro do corte.");
  return {
    project: { ...added.project, tracks: existing ? added.project.tracks : [...added.project.tracks, track], clips: [...added.project.clips, clip] },
    clip,
  };
}
