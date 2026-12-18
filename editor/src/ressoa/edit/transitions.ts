import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import type { Clip, Keyframe, MediaAsset, TimelineContent, Track } from "../../core/types";

// RESSOA (Fase 6b): ACENTOS DE TRANSIÇÃO. Nos cortes o vídeo é contínuo; a "transição" das
// referências é um acento sobre ele: um painel de cor que atravessa a tela cobrindo o quadro no
// instante da troca de enquadramento (esconde o pulo), ou um flash de cor rápido. Regras: nunca o
// mesmo tipo seguido, nada de flash branco, nada colado no começo/fim, poucos por corte.

/** "overlay": vídeos da biblioteca da pessoa; "misto": overlay alternando com painel/flash. */
export type AccentStyle = "painel" | "flash" | "alternar" | "overlay" | "misto";
export const ACCENT_STYLES: readonly AccentStyle[] = ["painel", "flash", "alternar", "overlay", "misto"];

export interface TransitionOptions {
  enabled: boolean;
  style: AccentStyle;
  /** Cor do painel/flash (#RRGGBB). Branco é trocado por um tom quente (flash branco é proibido). */
  color: string;
  maxPerCut: number;
  /** Fase 7: as emendas do corte montado (trecho → outro trecho) recebem o acento primeiro. */
  onJoins?: boolean;
  /** Fase 7: overlays escolhidos da biblioteca (ids). Vazio = todos os de transição. */
  overlays?: string[];
  /** Silhueta branca da pessoa na primeira troca de cada corte (das referências de culto). */
  silhouette?: boolean;
}

/** Overlay já importado, com o segundo em que mais cobre a tela. */
export interface OverlayAccent {
  id: string;
  asset: MediaAsset;
  peak: number;
}

export const TRANSITION_TRACK_NAME = "Transições";
const MIN_GAP = 6;
const EDGE = 1.5;
const PANEL_SECONDS = 0.36;
const FLASH_SECONDS = 0.2;
const FLASH_OPACITY = 0.7;
const SAFE_WHITE = "#F26B21";
const OVERLAY_TRIM_FADE = 0.15;

/** Cor segura para o acento (sem branco puro). */
export function accentColor(color: string): string {
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : SAFE_WHITE;
  return c === "#FFFFFF" ? SAFE_WHITE : c;
}

/**
 * Instantes dos acentos: emendas do corte montado primeiro (quando pedido — é onde o acento mais
 * esconde), depois a entrada do momento P&B e as trocas de enquadramento espaçadas.
 */
export function chooseAccentTimes(beats: number[], pb: { start: number } | null, start: number, end: number, max: number, joins: number[] = []): number[] {
  if (max <= 0) return [];
  const ok = (t: number) => t >= start + EDGE && t <= end - EDGE;
  const chosen: number[] = [];
  const take = (t: number) => {
    if (chosen.length < max && ok(t) && chosen.every((c) => Math.abs(c - t) >= MIN_GAP)) chosen.push(t);
  };
  [...joins].sort((x, y) => x - y).forEach(take);
  if (pb) take(pb.start);
  [...beats].sort((x, y) => x - y).forEach(take);
  return chosen.sort((x, y) => x - y);
}

/** Emendas do corte montado: onde um trecho de vídeo encosta noutro que não continua o anterior. */
export function joinTimes(videos: Pick<Clip, "start" | "duration" | "sourceIn" | "speed" | "assetId">[], fps: number): number[] {
  const sorted = [...videos].sort((a, b) => a.start - b.start);
  const tol = 1.5 / fps;
  const out: number[] = [];
  sorted.forEach((c, i) => {
    const prev = sorted[i - 1];
    if (!prev) return;
    const touching = Math.abs(prev.start + prev.duration - c.start) < tol;
    const continues = prev.assetId === c.assetId && Math.abs(prev.sourceIn + prev.duration * (prev.speed || 1) - c.sourceIn) < tol;
    if (touching && !continues) out.push(c.start);
  });
  return out;
}

/**
 * Um overlay da biblioteca posicionado para o PICO (onde mais cobre a tela) cair em `at`. Não passa
 * do fim do timeline nem entra no próximo acento.
 */
export function overlayClip(o: OverlayAccent, at: number, trackId: string, canvas: { fps: number }, limit: { start: number; end: number }): Clip | null {
  const length = Math.max(1 / canvas.fps, o.asset.duration);
  // O pico fica sempre na troca: o que sobraria antes do começo ou depois do limite é aparado.
  const start = Math.max(limit.start, at - o.peak);
  const sourceIn = Math.max(0, start - (at - o.peak));
  const full = length - sourceIn;
  const duration = Math.min(full, limit.end - start);
  if (duration < 2 / canvas.fps || start + duration <= at) return null;
  const base = createClip(o.asset, trackId, start, canvas.fps);
  // Aparado no fim: some em 0,15 s em vez de sumir de uma vez.
  const trimmed = duration < full - 1 / canvas.fps;
  return {
    ...base,
    name: o.asset.name,
    sourceIn: snapToFrame(sourceIn, canvas.fps),
    duration: snapToFrame(duration, canvas.fps),
    muted: true,
    volume: 0,
    fadeOut: trimmed ? Math.min(OVERLAY_TRIM_FADE, Math.max(0, start + duration - at) / 2) : 0,
    transform: { ...base.transform, scale: 1, x: 0, y: 0, opacity: 1 },
  };
}

type AccentKind = "painel" | "flash" | "overlay";

/** O tipo de cada acento (nunca o mesmo seguido no alternar/misto). Sem overlays, cai para painel/flash. */
export function accentKinds(style: AccentStyle, count: number, hasOverlays: boolean): AccentKind[] {
  const alternate = (i: number): AccentKind => (i % 2 === 0 ? "painel" : "flash");
  return Array.from({ length: count }, (_, i): AccentKind => {
    if (style === "overlay") return hasOverlays ? "overlay" : alternate(i);
    // Misto: overlay, painel, overlay, flash… (sem overlays, como o alternar).
    if (style === "misto") return !hasOverlays ? alternate(i) : i % 2 === 0 ? "overlay" : alternate((i - 1) / 2);
    if (style === "alternar") return alternate(i);
    return style;
  });
}

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"]): Keyframe => ({
  id: id(), time, property, value, easing,
});

/** Um acento centrado no instante `at` (o quadro fica coberto exatamente em `at`). */
export function accentClip(kind: "painel" | "flash", at: number, asset: MediaAsset, trackId: string, canvas: { width: number; fps: number }): Clip {
  const seconds = kind === "painel" ? PANEL_SECONDS : FLASH_SECONDS;
  const start = snapToFrame(Math.max(0, at - seconds / 2), canvas.fps);
  const duration = snapToFrame(seconds, canvas.fps);
  const base = createClip(asset, trackId, start, canvas.fps);
  const mid = at - start;
  const keyframes = kind === "painel"
    ? [
      kf(0, "x", canvas.width * 1.02, "linear"),
      kf(mid, "x", 0, "easeOut"),
      kf(Math.min(duration, mid + 1 / canvas.fps), "x", 0, "linear"),
      kf(duration, "x", -canvas.width * 1.02, "easeIn"),
    ]
    : [
      kf(0, "opacity", 0, "linear"),
      kf(Math.min(mid, duration * 0.4), "opacity", FLASH_OPACITY, "linear"),
      kf(duration, "opacity", 0, "easeOut"),
    ];
  return {
    ...base,
    name: kind === "painel" ? "Painel de cor" : "Flash de cor",
    duration,
    muted: true,
    volume: 0,
    transform: { ...base.transform, scale: 1, x: 0, y: 0, opacity: 1 },
    keyframes: keyframes.filter((k, i, all) => i === 0 || k.time > all[i - 1].time + 1e-6),
  };
}

/**
 * Troca a faixa "Transições" pelos acentos novos (fica logo acima do vídeo, abaixo da legenda).
 * Sem opções ligadas, só limpa a faixa.
 */
export function applyTransitionsToContent(
  content: TimelineContent,
  times: number[],
  options: TransitionOptions,
  solid: MediaAsset | null,
  videoTrackId: string | undefined,
  overlays: OverlayAccent[] = [],
  /** Muda o primeiro overlay de cada corte (cortes diferentes não começam com o mesmo). */
  seed = 0,
): { content: TimelineContent; accents: number; overlaysUsed: string[] } {
  const existing = content.tracks.find((t) => t.kind === "video" && t.name === TRANSITION_TRACK_NAME);
  const withoutOld = content.clips.filter((c) => !existing || c.trackId !== existing.id);
  const kinds = accentKinds(options.style, times.length, overlays.length > 0);
  const needsSolid = kinds.some((k) => k !== "overlay");
  if (!options.enabled || !times.length || (needsSolid && !solid)) {
    return { content: { ...content, clips: withoutOld }, accents: 0, overlaysUsed: [] };
  }
  const track: Track = { ...(existing ?? createTrack("video", TRANSITION_TRACK_NAME)), muted: true };
  let tracks = content.tracks.filter((t) => t.id !== track.id);
  const videoIndex = videoTrackId ? tracks.findIndex((t) => t.id === videoTrackId) : -1;
  tracks = videoIndex >= 0 ? [...tracks.slice(0, videoIndex), track, ...tracks.slice(videoIndex)] : [track, ...tracks];
  const videoEnd = Math.max(0, ...content.clips.filter((c) => !c.text && c.trackId === videoTrackId).map((c) => c.start + c.duration));
  const used: string[] = [];
  let next = 0;
  const accents: Clip[] = [];
  times.forEach((t, i) => {
    if (kinds[i] !== "overlay") {
      accents.push(accentClip(kinds[i], t, solid!, track.id, content));
      return;
    }
    const o = overlays[(seed + next) % overlays.length];
    next += 1;
    // Termina antes do próximo acento e do fim do vídeo.
    const limitEnd = Math.min(videoEnd || Infinity, i + 1 < times.length ? times[i + 1] - PANEL_SECONDS : Infinity);
    const clip = overlayClip(o, t, track.id, content, { start: accents.length ? accents[accents.length - 1].start + accents[accents.length - 1].duration : 0, end: limitEnd });
    if (clip) {
      accents.push(clip);
      used.push(o.id);
    }
  });
  return { content: { ...content, tracks, clips: [...withoutOld, ...accents] }, accents: accents.length, overlaysUsed: used };
}
