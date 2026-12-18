import { DEFAULT_ADJUSTMENTS } from "../../core/defaults";
import { id, snapToFrame } from "../../core/model";
import type { Adjustments, Clip, Keyframe, MediaAsset, TimelineContent } from "../../core/types";
import type { CaptionWord } from "../captions/engine";
import { hideJoins } from "../cuts/joins";
import { isRecorteBw, type FaceSample } from "./recorte"; // RESSOA: a Edição respeita o recorte
import { followKeyframes } from "./followSpeaker"; // RESSOA: sempre enquadrar quem fala

// RESSOA (Fase 6a): efeitos no VÍDEO dos cortes — cor (look), zoom preso às frases e o "momento
// P&B" numa pergunta forte. Regras de contenção (estudo fabrica/motion-vox, reimplementadas): todo
// efeito se prende a uma palavra; a densidade limita o tempo sem mudança; nada se mexe só por mexer.

export type LookId = "neutro" | "cinema-quente" | "contraste" | "frio" | "pb";
export type Density = "calma" | "media" | "intensa";
export type ZoomStrength = "suave" | "media" | "forte";

export const LOOKS: Record<LookId, { name: string; adjustments: Adjustments }> = {
  neutro: { name: "Neutro", adjustments: { ...DEFAULT_ADJUSTMENTS } },
  "cinema-quente": {
    name: "Cinema quente",
    adjustments: { ...DEFAULT_ADJUSTMENTS, brightness: -0.04, contrast: 1.12, saturation: 0.86, temperature: 0.16 },
  },
  contraste: { name: "Contraste", adjustments: { ...DEFAULT_ADJUSTMENTS, contrast: 1.2, saturation: 1.06 } },
  frio: { name: "Frio", adjustments: { ...DEFAULT_ADJUSTMENTS, contrast: 1.08, saturation: 0.9, temperature: -0.14 } },
  pb: { name: "Preto e branco", adjustments: { ...DEFAULT_ADJUSTMENTS, contrast: 1.15, saturation: 0 } },
};

/** Maior tempo sem mudança na tela (s) e menor intervalo entre mudanças. */
export const DENSITY: Record<Density, { maxGap: number; minGap: number }> = {
  calma: { maxGap: 6, minGap: 3 },
  media: { maxGap: 3.5, minGap: 2 },
  intensa: { maxGap: 2.2, minGap: 1.3 },
};

/** Níveis de enquadramento (multiplicam a escala que já enche o 9:16) — ciclo aberto/fechado. */
export const ZOOM_LEVELS: Record<ZoomStrength, number[]> = {
  suave: [1, 1.06, 1, 1.1],
  media: [1, 1.1, 1.04, 1.16],
  forte: [1, 1.14, 1.06, 1.22],
};
/** Aproximação lenta dentro de cada trecho (fração da escala). */
const PUSH = 0.035;
/** "Batida" na palavra de destaque: entra rápido (~5 quadros). */
const PUNCH = { seconds: 0.17, factor: 1.06 };
export const PB_ACCENT = "#D4FF3A";

export interface VideoEffectsOptions {
  look: LookId;
  zoom: { enabled: boolean; density: Density; strength: ZoomStrength; punchOnEmphasis: boolean };
  /** Uma pergunta forte do corte fica em preto e branco, com a legenda em destaque. */
  momentoPB: boolean;
  /** Esconde as emendas do corte montado (enquadramento que assenta devagar + som sem estalo). Padrão: ligado. */
  hideJoins?: boolean;
  /** Sempre enquadrar quem fala: o quadro acompanha a pessoa principal quando ela anda. Padrão: ligado. */
  follow?: boolean;
}

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"] = "easeInOut"): Keyframe => ({
  id: id(), time, property, value, easing,
});

/**
 * Pontos de troca de enquadramento: começos de frase (depois de pausa ou pontuação), respeitando a
 * densidade — nunca mais perto que minGap; se passar de maxGap sem frase, usa o próximo começo de palavra.
 */
export function chooseBeats(words: CaptionWord[], start: number, end: number, density: Density): number[] {
  const { minGap, maxGap } = DENSITY[density];
  const sorted = [...words].filter((w) => w.start >= start && w.start < end).sort((a, b) => a.start - b.start);
  const beats: number[] = [];
  let last = start;
  sorted.forEach((w, i) => {
    const prev = sorted[i - 1];
    const sentenceStart = !!prev && (w.start - prev.end > 0.3 || /[.!?…;:,]$/.test(prev.word.trim()));
    const gap = w.start - last;
    if (end - w.start < minGap) return; // sem pulo perto do fim
    if ((sentenceStart && gap >= minGap) || gap >= maxGap) {
      beats.push(w.start);
      last = w.start;
    }
  });
  return beats;
}

/** A pergunta do "momento P&B": a frase terminada em "?" com mais palavras de destaque (ou a mais longa). */
export function findPbMoment(words: CaptionWord[], emphasis: Set<string>): { start: number; end: number } | null {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  let best: { start: number; end: number; score: number } | null = null;
  let from = 0;
  sorted.forEach((w, i) => {
    const prev = sorted[i - 1];
    if (prev && (/[.!?…]$/.test(prev.word.trim()) || w.start - prev.end > 0.6)) from = i;
    if (!/\?$/.test(w.word.trim())) return;
    const sentence = sorted.slice(from, i + 1);
    const length = w.end - sentence[0].start;
    if (length < 0.8 || length > 6) return;
    const score = sentence.filter((s) => emphasis.has(s.key)).length * 10 + sentence.length;
    if (!best || score > best.score) best = { start: sentence[0].start, end: w.end + 0.15, score };
  });
  const found = best as { start: number; end: number } | null;
  return found ? { start: found.start, end: found.end } : null;
}

/** Junta pedaços contínuos do mesmo vídeo (desfaz divisões de aplicações anteriores). */
export function mergeContinuous(clips: Clip[], fps: number): Clip[] {
  const out: Clip[] = [];
  const tol = 1.5 / fps;
  for (const c of [...clips].sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start)) {
    const prev = out[out.length - 1];
    const joinable = !!prev && !c.text && !prev.text && !!prev.assetId && prev.assetId === c.assetId && prev.trackId === c.trackId
      && !prev.speedCurve && !c.speedCurve && Math.abs(prev.speed - c.speed) < 1e-6
      && Math.abs(prev.start + prev.duration - c.start) < tol
      && Math.abs(prev.sourceIn + prev.duration * prev.speed - c.sourceIn) < tol
      && prev.transform.x === c.transform.x && prev.transform.y === c.transform.y
      // Recorte: caixa diferente (plano aberto/fechado) é outro pedaço.
      && JSON.stringify(prev.frame ?? null) === JSON.stringify(c.frame ?? null);
    if (joinable) {
      out[out.length - 1] = {
        ...prev,
        duration: snapToFrame(c.start + c.duration - prev.start, fps),
        fadeOut: c.fadeOut,
        audioFadeOut: c.audioFadeOut,
      };
    } else out.push(c);
  }
  return out;
}

/** Divide um trecho de vídeo (velocidade constante) em `at` (tempo do timeline). */
function splitAt(clip: Clip, at: number, fps: number): [Clip, Clip] | null {
  const t = snapToFrame(at, fps);
  const left = t - clip.start;
  if (clip.speedCurve || left < 2 / fps || clip.start + clip.duration - t < 2 / fps) return null;
  return [
    { ...clip, duration: left, fadeOut: 0, audioFadeOut: 0, keyframes: [] },
    {
      ...clip,
      id: id(),
      start: t,
      duration: snapToFrame(clip.duration - left, fps),
      sourceIn: clip.sourceIn + left * clip.speed,
      fadeIn: 0,
      audioFadeIn: 0,
      keyframes: [],
    },
  ];
}

/**
 * Quadros-chave de escala de UM trecho: cada batida troca o enquadramento de uma vez (dois quadros-chave
 * a 1 quadro de distância = pulo, como um corte), com aproximação lenta entre as batidas e uma
 * "batida" rápida nas palavras de destaque.
 */
export function zoomKeyframes(
  clip: Clip,
  baseScale: number,
  beats: number[],
  punches: number[],
  strength: ZoomStrength,
  fps: number,
  levelOffset = 0,
): Keyframe[] {
  const levels = ZOOM_LEVELS[strength];
  const frame = 1 / fps;
  const local = (t: number) => Math.max(0, Math.min(clip.duration, t - clip.start));
  const inside = beats.filter((b) => b > clip.start + frame && b < clip.start + clip.duration - frame);
  const edges = [clip.start, ...inside, clip.start + clip.duration];
  const keys: Keyframe[] = [];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const s0 = baseScale * levels[(i + levelOffset) % levels.length];
    const s1 = s0 * (1 + PUSH);
    const a = local(edges[i]);
    const b = local(edges[i + 1]);
    keys.push(kf(i === 0 ? a : a + frame, "scale", s0, "linear"));
    const punch = punches.find((p) => p > edges[i] + 0.3 && p < edges[i + 1] - PUNCH.seconds - 0.2);
    if (punch !== undefined) {
      const p = local(punch);
      const mid = s0 + (s1 - s0) * ((p - a) / Math.max(b - a, frame));
      keys.push(
        kf(p, "scale", mid, "easeInOut"),
        kf(p + PUNCH.seconds, "scale", mid * PUNCH.factor, "easeOut"),
        kf(b, "scale", s1 * PUNCH.factor, "easeInOut"),
      );
    } else keys.push(kf(b, "scale", s1, "easeInOut"));
  }
  // Tempos únicos e crescentes.
  return keys.filter((k, i, all) => i === 0 || k.time > all[i - 1].time + 1e-6);
}

export interface VideoEffectsResult {
  content: TimelineContent;
  beats: number;
  /** Instantes das trocas de enquadramento (para os acentos de transição). */
  beatTimes: number[];
  pb: { start: number; end: number } | null;
}

/** Aplica cor, zoom e momento P&B aos trechos do vídeo `asset` num timeline de corte. */
export function applyVideoEffectsToContent(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id">,
  words: CaptionWord[],
  emphasis: Set<string>,
  options: VideoEffectsOptions,
  /** Rostos medidos no vídeo (maior rosto por instante) e o tamanho do vídeo: para acompanhar quem fala. */
  follow?: { asset: Pick<MediaAsset, "width" | "height">; faces: FaceSample[] },
): VideoEffectsResult {
  const fps = content.fps;
  const isVideo = (c: Clip) => c.assetId === asset.id && !c.text;
  let clips = mergeContinuous(content.clips.filter(isVideo), fps);
  if (!clips.length) return { content, beats: 0, beatTimes: [], pb: null };
  const others = content.clips.filter((c) => !isVideo(c));
  const look = (LOOKS[options.look] ?? LOOKS.neutro).adjustments;

  // Momento P&B: divide nas bordas da pergunta e tira a cor só daquele pedaço.
  const pb = options.momentoPB ? findPbMoment(words, emphasis) : null;
  if (pb) {
    for (const at of [pb.start, pb.end]) {
      clips = clips.flatMap((c) => (at > c.start && at < c.start + c.duration ? splitAt(c, at, fps) ?? [c] : [c]));
    }
  }
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map((c) => c.start + c.duration));
  const beats = options.zoom.enabled ? chooseBeats(words, start, end, options.zoom.density) : [];
  const punches = options.zoom.enabled && options.zoom.punchOnEmphasis
    ? words.filter((w) => emphasis.has(w.key)).map((w) => w.start)
    : [];

  let levelOffset = 0;
  clips = clips.sort((a, b) => a.start - b.start).map((c) => {
    const inPb = !!pb && c.start >= pb.start - 1 / fps && c.start + c.duration <= pb.end + 1 / fps;
    const base = c.transform.scale; // a escala que enche o 9:16 (o zoom vai nos quadros-chave)
    const keyframes = options.zoom.enabled ? zoomKeyframes(c, base, beats, punches, options.zoom.strength, fps, levelOffset) : [];
    levelOffset += 1 + beats.filter((b) => b > c.start && b < c.start + c.duration).length;
    return {
      ...c,
      // O preto e branco da abertura/fechamento do recorte fica (o visual vale para o resto).
      adjustments: { ...(inPb ? LOOKS.pb.adjustments : c.frame && isRecorteBw(c.adjustments) ? c.adjustments : look), blur: c.adjustments.blur },
      keyframes: [...c.keyframes.filter((k) => k.property !== "scale"), ...keyframes],
    };
  });

  // Emendas: o zoom da Edição já troca o enquadramento em cada trecho; sem ele, o assentamento lento faz isso.
  if (options.hideJoins !== false) clips = hideJoins(clips, fps, { zoom: !options.zoom.enabled });

  // Sempre enquadrar quem fala: a posição acompanha o rosto (depois do zoom, que ela respeita).
  if (options.follow !== false && follow?.faces.length) {
    clips = clips.map((c) => {
      const keys = followKeyframes(c, follow.asset, content, follow.faces);
      return keys ? { ...c, transform: { ...c.transform, x: keys[0].value }, keyframes: [...c.keyframes.filter((k) => k.property !== "x"), ...keys] } : c;
    });
  }

  // Legenda do momento P&B em cor de destaque (como na referência: "muitas vezes?" em amarelo-limão).
  const recolored = pb
    ? others.map((c) => (c.text && c.start >= pb.start - 0.05 && c.start < pb.end ? { ...c, text: { ...c.text, color: PB_ACCENT } } : c))
    : others;

  return { content: { ...content, clips: [...clips, ...recolored] }, beats: beats.length, beatTimes: beats, pb };
}
