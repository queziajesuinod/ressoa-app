import { id } from "../../core/model";
import type { Clip, Keyframe } from "../../core/types";

// RESSOA: esconder a EMENDA de um corte montado (dois trechos de lugares diferentes do vídeo, um
// colado no outro). Ideia estudada no "corte suave" da fabrica, reimplementada sem o interpolador
// de quadros: o trecho que entra começa num enquadramento um pouco mais fechado e assenta DEVAGAR
// (nada de chicote), variando a força e a direção a cada emenda; e o som ganha um fade curtinho
// nos dois lados, sem estalo. O salto passa a ler como troca de câmera.

/** Quanto o trecho que entra começa mais fechado (multiplica a escala que enche o 9:16). Nunca repete o anterior. */
export const JOIN_ZOOMS = [1.06, 1.1, 1.08, 1.12] as const;
/** O assentamento é lento: entra e sai suave. */
export const JOIN_SETTLE_SECONDS = 1.8;
/** Fade do som em cada lado da emenda (só para não estalar; as bordas já caem em pausas). */
export const JOIN_AUDIO_FADE_SECONDS = 0.02;

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"]): Keyframe => ({
  id: id(), time, property, value, easing,
});

/** `next` vem logo depois de `prev` no timeline, mas de outro lugar do vídeo (é uma emenda). */
export function isJoin(prev: Clip, next: Clip, fps: number): boolean {
  if (!prev.assetId || prev.assetId !== next.assetId || prev.text || next.text || prev.trackId !== next.trackId) return false;
  const tol = 1.5 / fps;
  const adjacent = Math.abs(prev.start + prev.duration - next.start) < tol;
  const continuous = Math.abs(prev.sourceIn + prev.duration * (prev.speed || 1) - next.sourceIn) < tol;
  return adjacent && !continuous;
}

/**
 * Quadros-chave de escala do trecho que entra depois da emenda: começa em base×zoom e assenta
 * devagar — "abre" (volta para a base) ou "aproxima" (fecha mais um pouco), alternando.
 */
export function joinZoomKeyframes(clip: Clip, zoom: number, opening: boolean, fps: number): Keyframe[] {
  const base = clip.transform.scale;
  const settle = Math.min(JOIN_SETTLE_SECONDS, clip.duration - 1 / fps);
  if (settle <= 2 / fps) return [];
  const end = opening ? base : base * (zoom + 0.03);
  return [kf(0, "scale", base * zoom, "linear"), kf(settle, "scale", end, "easeInOut")];
}

/**
 * Esconde as emendas dos trechos de vídeo de um timeline: som com fade curto dos dois lados e,
 * se `zoom` (sem o zoom da Edição, que já troca o enquadramento), o enquadramento que assenta.
 */
export function hideJoins(clips: Clip[], fps: number, { zoom }: { zoom: boolean }): Clip[] {
  const out = [...clips].sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start).map((c) => ({ ...c }));
  let joins = 0;
  let lastZoom = 0;
  for (let i = 1; i < out.length; i += 1) {
    const prev = out[i - 1];
    const next = out[i];
    if (!isJoin(prev, next, fps)) continue;
    out[i - 1] = { ...prev, audioFadeOut: Math.max(prev.audioFadeOut ?? 0, JOIN_AUDIO_FADE_SECONDS) };
    out[i] = { ...next, audioFadeIn: Math.max(next.audioFadeIn ?? 0, JOIN_AUDIO_FADE_SECONDS) };
    if (zoom) {
      let z: number = JOIN_ZOOMS[joins % JOIN_ZOOMS.length];
      if (z === lastZoom) z = JOIN_ZOOMS[(joins + 1) % JOIN_ZOOMS.length];
      lastZoom = z;
      const keys = joinZoomKeyframes(out[i], z, joins % 2 === 0, fps);
      out[i] = { ...out[i], keyframes: [...out[i].keyframes.filter((k) => k.property !== "scale"), ...keys] };
    }
    joins += 1;
  }
  return out;
}
