import { createClip, createTrack, snapToFrame } from "../../core/model";
import type { Clip, MediaAsset, TimelineContent, Track } from "../../core/types";
import { SYNTH_DURATIONS, type SynthSoundId } from "./soundSynth";

// RESSOA (Fase 6c): SONS DE EFEITO colocados sozinhos em cada corte, presos ao que a edição já
// marcou: whoosh na troca/transição, um toque nas palavras de destaque, um grave na entrada do
// momento P&B. Regras: no máximo 3 sons "de cinema" por corte, destaques espaçados, nada
// encavalado, e o ponto forte de cada som cai exatamente no instante marcado.

type ReaCutSoundId =
  | "sound-whoosh" | "sound-pop" | "sound-click" | "sound-chime" | "sound-rise"
  | "sound-complete" | "sound-shutter" | "sound-impact" | "sound-twinkle" | "sound-fall";
export type SoundId = ReaCutSoundId | SynthSoundId;
export type SoundSlot = SoundId | "nenhum";

export interface SoundDef {
  id: SoundId;
  name: string;
  duration: number;
  /** Segundos dentro do arquivo em que está o ponto forte (é ele que cai no instante marcado). */
  peak: number;
  /** Sons longos/graves: no máximo MAX_CINEMA por corte. */
  cinema: boolean;
  /** Volume padrão do som (0–1), antes do volume geral do modelo. Substituído pela calibração medida. */
  gain: number;
  /** Pico de volume momentâneo do arquivo (LUFS, janela de 400 ms), medido com o ffmpeg (ebur128). */
  lufs: number;
  /** Feito pelo Ressoa (sintetizado) ou vindo do ReaCut (MIT). */
  origin: "ressoa" | "reacut";
}

const synth = (id: SynthSoundId, name: string, peak: number, cinema: boolean, gain: number, lufs: number): SoundDef => ({
  id, name, duration: SYNTH_DURATIONS[id], peak, cinema, gain, lufs, origin: "ressoa",
});
const reacut = (id: ReaCutSoundId, name: string, duration: number, peak: number, cinema: boolean, gain: number, lufs: number): SoundDef => ({
  id, name, duration, peak, cinema, gain, lufs, origin: "reacut",
});

// Calibração MEDIDA (ideia da fabrica: um ganho por som, não no chute). Medido em 17/12/2026: o banco
// ia de −28,4 (clique) a −11,0 LUFS (subida) — 17 dB de diferença. Cada som é levado a um alvo
// abaixo da voz (−16 LUFS): impacto/transição 5 dB abaixo, detalhe 8 dB abaixo.
const CINEMA_TARGET_LUFS = -21;
const DETAIL_TARGET_LUFS = -24;

/** Ganho (dB) que leva o som ao alvo dele. O volume da aba Sons vale por cima. */
export const soundCalibrationDb = (def: Pick<SoundDef, "lufs" | "cinema">): number =>
  Math.round(((def.cinema ? CINEMA_TARGET_LUFS : DETAIL_TARGET_LUFS) - def.lufs) * 10) / 10;

export const SOUND_BANK: readonly SoundDef[] = [
  reacut("sound-whoosh", "Whoosh", 0.8, 0.4, true, 0.6, -14),
  synth("ressoa-swoosh", "Swoosh grave", 0.35, true, 0.6, -11.5),
  synth("ressoa-riser", "Subida", 1.28, true, 0.55, -11),
  reacut("sound-rise", "Subida curta", 0.65, 0.45, true, 0.5, -13.7),
  reacut("sound-fall", "Descida", 0.65, 0.1, true, 0.5, -13.7),
  synth("ressoa-boom", "Grave de cinema", 0.02, true, 0.9, -14),
  reacut("sound-impact", "Impacto", 0.5, 0.01, true, 0.8, -18.9),
  synth("ressoa-hit", "Batida", 0.01, false, 0.7, -19.1),
  reacut("sound-pop", "Pop", 0.25, 0.01, false, 0.5, -21.4),
  synth("ressoa-tick", "Toque", 0, false, 0.45, -26.9),
  reacut("sound-click", "Clique", 0.12, 0, false, 0.5, -28.4),
  reacut("sound-shutter", "Obturador", 0.22, 0, false, 0.5, -23.7),
  reacut("sound-chime", "Sino", 1.2, 0, false, 0.35, -12.6),
  reacut("sound-twinkle", "Brilho", 1.5, 0, false, 0.35, -15.8),
  reacut("sound-complete", "Conclusão", 1.4, 0, false, 0.35, -17.3),
];

export const findSound = (id: string): SoundDef | undefined => SOUND_BANK.find((s) => s.id === id);

export interface SoundOptions {
  enabled: boolean;
  /** Som das transições (ou das trocas de enquadramento quando não há transição). */
  transition: SoundSlot;
  /** Som das palavras de destaque. */
  emphasis: SoundSlot;
  /** Som da entrada do momento P&B. */
  pb: SoundSlot;
  /** Volume geral dos efeitos, 0–1. */
  volume: number;
  /** Quantos destaques ganham som em cada corte (0–6). */
  maxEmphasis: number;
}

export const NO_SOUNDS: SoundOptions = {
  enabled: false, transition: "nenhum", emphasis: "nenhum", pb: "nenhum", volume: 0.7, maxEmphasis: 0,
};

export const SOUND_TRACK_NAME = "Efeitos sonoros";
export const MAX_CINEMA = 3;
const EMPHASIS_GAP = 2.5;
const CLEAR = 0.6;
const EDGE_START = 0.2;
const EDGE_END = 0.3;
/** Sem transição, as trocas de enquadramento que ganham som (mesma régua dos acentos). */
const BEAT_SOUNDS = 2;
const BEAT_GAP = 6;
const BEAT_EDGE = 1.5;

/** Os sons que o modelo usa (para importar antes de aplicar). */
export function soundsInUse(options: SoundOptions): SoundId[] {
  if (!options.enabled) return [];
  const slots = [options.transition, options.pb, ...(options.maxEmphasis > 0 ? [options.emphasis] : [])];
  return [...new Set(slots.filter((s): s is SoundId => s !== "nenhum" && !!findSound(s)))];
}

export interface SoundCue {
  sound: SoundId;
  at: number;
  kind: "transicao" | "destaque" | "pb";
}

/** Onde tocar cada som num corte. Tempos em segundos do timeline. */
export function planSoundCues(input: {
  options: SoundOptions;
  start: number;
  end: number;
  /** Instantes das transições colocadas (painel/flash). */
  accentTimes: number[];
  /** Trocas de enquadramento do zoom (usadas quando não há transição). */
  beatTimes: number[];
  emphasisTimes: number[];
  pbStart: number | null;
}): SoundCue[] {
  const { options, start, end, accentTimes, beatTimes, emphasisTimes, pbStart } = input;
  if (!options.enabled) return [];
  const cues: SoundCue[] = [];
  let cinema = 0;
  const free = (at: number) => cues.every((c) => Math.abs(c.at - at) >= CLEAR);
  const inside = (at: number) => at >= start + EDGE_START && at <= end - EDGE_END;
  const add = (slot: SoundSlot, at: number, kind: SoundCue["kind"]) => {
    const def = slot === "nenhum" ? undefined : findSound(slot);
    if (!def || !inside(at) || !free(at)) return false;
    if (def.cinema && cinema >= MAX_CINEMA) return false;
    if (def.cinema) cinema += 1;
    cues.push({ sound: def.id, at, kind });
    return true;
  };

  if (pbStart !== null) add(options.pb, pbStart, "pb");
  const transitions = accentTimes.length
    ? accentTimes
    : [...beatTimes].sort((a, b) => a - b)
      .filter((t) => t >= start + BEAT_EDGE && t <= end - BEAT_EDGE)
      .reduce<number[]>((kept, t) => (kept.length < BEAT_SOUNDS && kept.every((k) => t - k >= BEAT_GAP) ? [...kept, t] : kept), []);
  for (const t of transitions) add(options.transition, t, "transicao");

  let emphasized = 0;
  let last = -Infinity;
  for (const t of [...emphasisTimes].sort((a, b) => a - b)) {
    if (emphasized >= options.maxEmphasis) break;
    if (t - last < EMPHASIS_GAP) continue;
    if (add(options.emphasis, t, "destaque")) {
      emphasized += 1;
      last = t;
    }
  }
  return cues.sort((a, b) => a.at - b.at);
}

/** Um som posicionado para que o ponto forte caia em `cue.at` (cortado nas bordas do corte). */
export function soundClip(cue: SoundCue, asset: MediaAsset, trackId: string, options: SoundOptions, range: { start: number; end: number }, fps: number): Clip | null {
  const def = findSound(cue.sound);
  if (!def) return null;
  const length = asset.duration > 0 ? asset.duration : def.duration;
  const wanted = cue.at - def.peak;
  const sourceIn = Math.max(0, range.start - wanted);
  const begin = snapToFrame(Math.max(range.start, wanted), fps);
  const duration = snapToFrame(Math.min(length - sourceIn, range.end - begin), fps);
  if (duration <= 0) return null;
  const base = createClip(asset, trackId, begin, fps);
  return {
    ...base,
    name: def.name,
    start: begin,
    duration,
    sourceIn,
    volume: Math.round(Math.min(1, Math.max(0, options.volume)) * 1000) / 1000,
    audioGainDb: soundCalibrationDb(def),
  };
}

/**
 * Troca a faixa "Efeitos sonoros" pelos sons novos (no fim da lista: abaixo das outras faixas).
 * Sem sons, só limpa a faixa.
 */
export function applySoundsToContent(
  content: TimelineContent,
  cues: SoundCue[],
  assets: Partial<Record<SoundId, MediaAsset>>,
  options: SoundOptions,
  range: { start: number; end: number },
): { content: TimelineContent; sounds: number } {
  const existing = content.tracks.find((t) => t.kind === "audio" && t.name === SOUND_TRACK_NAME);
  const withoutOld = content.clips.filter((c) => !existing || c.trackId !== existing.id);
  const placeable = cues.filter((c) => assets[c.sound]);
  if (!options.enabled || !placeable.length) {
    return { content: { ...content, clips: withoutOld }, sounds: 0 };
  }
  const track: Track = existing ?? createTrack("audio", SOUND_TRACK_NAME);
  const tracks = existing ? content.tracks : [...content.tracks, track];
  const clips = placeable
    .map((cue) => soundClip(cue, assets[cue.sound]!, track.id, options, range, content.fps))
    .filter((c): c is Clip => !!c);
  return { content: { ...content, tracks, clips: [...withoutOld, ...clips] }, sounds: clips.length };
}
