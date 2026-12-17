import { mergeAudioIntervals, MAX_DUCK_REGIONS, type AudioInterval } from "../../core/audioMix";
import { createClip, createTrack, snapToFrame } from "../../core/model";
import type { Clip, MediaAsset, TimelineContent, Track } from "../../core/types";

// RESSOA (Fase 6d): TRILHA DE FUNDO em cada corte. A música entra baixinho, sobe nas pausas e
// abaixa sozinha enquanto alguém fala (ducking calculado pelas próprias palavras da transcrição,
// sem precisar analisar o áudio), com entrada e saída suaves. Se a música for mais curta que o
// corte, ela repete com uma emenda suave.

export type MoodId = "inspirador" | "reflexivo" | "tenso" | "energetico" | "leve" | "epico";

export interface Mood {
  id: MoodId;
  name: string;
  /** Busca padrão nas bibliotecas livres (Incompetech / Openverse), em inglês. */
  query: string;
  hint: string;
}

export const MOODS: readonly Mood[] = [
  { id: "inspirador", name: "Inspirador", query: "inspiring piano", hint: "Piano que cresce, para mensagens de esperança." },
  { id: "reflexivo", name: "Reflexivo", query: "calm ambient", hint: "Fundo calmo e espaçoso, para oração e ensino." },
  { id: "tenso", name: "Tenso", query: "dark suspense", hint: "Grave e suspense, para perguntas fortes e alertas." },
  { id: "epico", name: "Épico", query: "epic cinematic", hint: "Orquestra de cinema, para trailers e chamadas." },
  { id: "energetico", name: "Energético", query: "upbeat energetic", hint: "Ritmo para cortes rápidos." },
  { id: "leve", name: "Leve", query: "happy acoustic", hint: "Violão e alegria, para humor e bastidores." },
];

export interface MusicOptions {
  enabled: boolean;
  mood: MoodId;
  /** Volume da música nas pausas, 0–1. */
  volume: number;
  /** Quanto a música abaixa enquanto alguém fala (dB). */
  duckDb: number;
  fadeIn: number;
  fadeOut: number;
}

export const NO_MUSIC: MusicOptions = { enabled: false, mood: "reflexivo", volume: 0.5, duckDb: 13, fadeIn: 0.6, fadeOut: 1.5 };

export const MUSIC_TRACK_NAME = "Trilha";
/** Pausa mais curta que isso não faz a música subir (evita "bombar" entre palavras). */
const SPEECH_GAP = 0.6;
const ATTACK = 0.15;
const RELEASE = 0.45;
const LOOP_FADE = 0.4;
/** Música curta demais para repetir: não vale a pena. */
const MIN_LOOP = 3;
/**
 * Respiro real (pausa medida no áudio) a partir do qual a música sobe no meio da fala — como na
 * fabrica: a cama aparece justamente nos vãos, que é onde ela serve. Mais curto bombearia.
 */
export const BREATH_SECONDS = 0.45;

/** Tira das regiões de fala os respiros reais (tempo do timeline) — a música sobe neles. */
export function openBreaths(regions: AudioInterval[], breaths: AudioInterval[]): AudioInterval[] {
  const gaps = breaths.filter((b) => b.end - b.start >= BREATH_SECONDS).sort((a, b) => a.start - b.start);
  if (!gaps.length) return regions;
  const out: AudioInterval[] = [];
  for (const r of regions) {
    let cursor = r.start;
    for (const g of gaps) {
      if (g.end <= cursor || g.start >= r.end) continue;
      if (g.start > cursor) out.push({ start: cursor, end: g.start });
      cursor = Math.max(cursor, g.end);
    }
    if (r.end > cursor) out.push({ start: cursor, end: r.end });
  }
  return out.filter((r) => r.end - r.start > 0.05).slice(0, MAX_DUCK_REGIONS);
}

/** Trechos com fala (para a música abaixar), juntando pausas curtas. */
export function speechRegions(words: { start: number; end: number }[], start: number, end: number): AudioInterval[] {
  const inside = words
    .map((w) => ({ start: Math.max(start, w.start), end: Math.min(end, w.end) }))
    .filter((w) => w.end - w.start > 1e-3);
  let gap = SPEECH_GAP;
  let regions = mergeAudioIntervals(inside, gap);
  while (regions.length > MAX_DUCK_REGIONS) {
    gap *= 1.5;
    regions = mergeAudioIntervals(inside, gap);
  }
  return regions.map((r) => ({ start: Math.round(r.start * 1000) / 1000, end: Math.round(r.end * 1000) / 1000 }))
    .filter((r) => r.end > r.start);
}

/** Pedaços da música cobrindo o corte (repete se for curta), com entrada/saída suaves. */
export function musicClips(asset: MediaAsset, trackId: string, options: MusicOptions, range: { start: number; end: number }, fps: number): Clip[] {
  const length = asset.duration;
  const total = range.end - range.start;
  if (!(length > 0) || total <= 0) return [];
  if (length < total && length < MIN_LOOP) return [];
  const volume = Math.round(Math.min(1, Math.max(0, options.volume)) * 1000) / 1000;
  const clips: Clip[] = [];
  let at = range.start;
  while (range.end - at > 1 / fps) {
    const begin = snapToFrame(at, fps);
    const duration = snapToFrame(Math.min(length, range.end - begin), fps);
    if (duration <= 0) break;
    const first = clips.length === 0;
    const last = begin + duration >= range.end - 1 / fps;
    const half = duration / 2;
    clips.push({
      ...createClip(asset, trackId, begin, fps),
      name: asset.name,
      start: begin,
      duration,
      sourceIn: 0,
      volume,
      audioFadeIn: Math.min(half, first ? options.fadeIn : LOOP_FADE),
      audioFadeOut: Math.min(half, last ? options.fadeOut : LOOP_FADE),
    });
    at = begin + duration;
  }
  return clips;
}

/**
 * Troca a faixa "Trilha" do corte pela música nova, com o ducking pelas falas.
 * `asset` null: desligado limpa a faixa; ligado sem música escolhida deixa a faixa como está.
 */
export function applyMusicToContent(
  content: TimelineContent,
  asset: MediaAsset | null,
  options: MusicOptions,
  range: { start: number; end: number },
  words: { start: number; end: number }[],
  /** Pausas reais da fala no tempo do timeline: a música sobe nelas. */
  breaths: AudioInterval[] = [],
): { content: TimelineContent; placed: boolean } {
  const existing = content.tracks.find((t) => t.kind === "audio" && t.name === MUSIC_TRACK_NAME);
  if (options.enabled && !asset) return { content, placed: false };
  const withoutOld = content.clips.filter((c) => !existing || c.trackId !== existing.id);
  const base: Track = existing ?? createTrack("audio", MUSIC_TRACK_NAME);
  const clips = options.enabled && asset ? musicClips(asset, base.id, options, range, content.fps) : [];
  if (!clips.length) {
    const tracks = existing ? content.tracks.map((t) => (t.id === existing.id ? { ...t, audioDucking: undefined } : t)) : content.tracks;
    return { content: { ...content, tracks, clips: withoutOld }, placed: false };
  }
  const regions = openBreaths(speechRegions(words, range.start, range.end), breaths);
  const track: Track = {
    ...base,
    muted: false,
    audioDucking: regions.length
      ? { reductionDb: Math.min(24, Math.max(6, options.duckDb)), attack: ATTACK, release: RELEASE, thresholdDb: -40, regions }
      : undefined,
  };
  const tracks = existing ? content.tracks.map((t) => (t.id === existing.id ? track : t)) : [...content.tracks, track];
  return { content: { ...content, tracks, clips: [...withoutOld, ...clips] }, placed: true };
}
