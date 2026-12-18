// RESSOA: Recorte — o vídeo dentro de uma caixa arredondada sobre um fundo de cor ou de imagem (como na edição
// de referência "primavera"). A caixa é alta no plano fechado e larga no plano aberto (automático pelo tamanho
// do rosto), acompanha a pessoa e tem um zoom lento; cortar uma faixa de cima/de baixo do vídeo some com o texto
// que já vinha gravado nele (a legenda nova fica fora da caixa).
import { id, snapToFrame } from "../../core/model";
import type { Adjustments, Clip, ClipFrame, Keyframe, MediaAsset, TimelineContent, Track } from "../../core/types";

export type BoxShape = "alta" | "quadrada" | "larga" | "cartao" | "personalizada";
type PresetShape = Exclude<BoxShape, "personalizada">;
export type BoxChoice = "auto" | BoxShape;

export type RecorteBackground =
  | { kind: "cor"; color: string }
  | { kind: "imagem"; path: string; name: string; color: string };

export interface RecorteSettings {
  shape: BoxChoice;
  /** Fração da altura do vídeo cortada em cima / embaixo (texto que já vinha no vídeo). */
  cropTop: number;
  cropBottom: number;
  background: RecorteBackground;
  /** Raio dos cantos, em pixels de um quadro de 1080 de largura. */
  radius: number;
  shadow: boolean;
  /** Acompanhar a pessoa (pelo rosto). */
  follow: boolean;
  /** Zoom lento e contínuo ("respiração"). */
  breathe: boolean;
  /** Preto e branco na primeira frase / na última frase do corte. */
  bwIntro: boolean;
  bwOutro: boolean;
  /** Pessoa saindo por cima da caixa (cabeça e mãos passam da borda de cima). */
  popOut: boolean;
  /** Caixa medida no vídeo de referência (pixels de 1080×1920), usada com shape = "personalizada". */
  customBox?: { x: number; y: number; w: number; h: number };
  /** Só uma parte de cada corte (fração da duração, ex.: 0,32 a 0,66): como no vídeo de referência. */
  span?: { start: number; end: number };
}

export const DEFAULT_RECORTE: RecorteSettings = {
  shape: "auto", cropTop: 0, cropBottom: 0, background: { kind: "cor", color: "#FDEFF3" },
  radius: 80, shadow: true, follow: true, breathe: true, bwIntro: false, bwOutro: false, popOut: false,
};
export const MAX_CROP = 0.4;
export const MAX_RADIUS = 160;
export const BACKGROUND_SWATCHES = ["#FDEFF3", "#F7E4EE", "#FFF4E6", "#FFFDF5", "#EAF4FF", "#EEF7EE", "#F2F0FF", "#141518"];

const REF_W = 1080;
const REF_H = 1920;
/** Caixas num quadro 1080×1920 (como na referência): alta no plano fechado, larga (16:9) no aberto. */
export const BOX_PRESETS: Record<PresetShape, { x: number; y: number; w: number; h: number; label: string }> = {
  alta: { x: 40, y: 410, w: 1000, h: 1100, label: "Alta" },
  quadrada: { x: 90, y: 510, w: 900, h: 900, label: "Quadrada" },
  larga: { x: 40, y: 679, w: 1000, h: 562, label: "Larga (16:9)" },
  /** Cartão mais estreito e alto na tela (como na referência azul): sobra fundo dos lados e espaço embaixo. */
  cartao: { x: 120, y: 370, w: 840, h: 820, label: "Cartão" },
};

/** Rosto (no quadro inteiro do vídeo) menor que isto, ou nenhum, = plano aberto (palco). */
export const CLOSE_FACE_HEIGHT = 0.11;
/** Plano mais curto que isto não troca a caixa (evita piscar). */
export const MIN_SHOT_SECONDS = 1.5;
const KEY_STEP = 1;
const BREATHE = { amount: 0.035, period: 7 };
/** No plano fechado o rosto fica a 40% da altura da caixa (sobra espaço para gesto e corpo). */
const FACE_TARGET_Y = 0.4;
const BW: Adjustments = { brightness: 0, contrast: 1.25, saturation: 0, temperature: 0, blur: 0 };
const INTRO_MAX = 4.5;
const OUTRO_MAX = 5;
export const BACKGROUND_TRACK = "Fundo";
/** Faixa com o vídeo só da pessoa (saindo por cima da caixa). */
export const PERSON_TRACK = "Pessoa";
/** Com a pessoa saindo da caixa, o rosto fica perto do topo (a borda passa na metade da cabeça). */
const POP_TARGET_Y = 0.16;
/**
 * Onde a borda de cima da caixa passa: na METADE DA CABEÇA (o padrão; mais da pessoa aparece saindo da caixa).
 * Em fração da altura do rosto, acima do centro do rosto: o rosto detectado vai da testa ao queixo e o cabelo
 * sobe mais ~1/4 disso, então a cabeça vai de -0,75 a +0,5 do centro e a metade fica ~0,12 acima dele.
 */
const EDGE_ABOVE_FACE_CENTER = 0.12;
const POP_TARGET_MIN = 0.01;
const POP_TARGET_MAX = 0.22;
/** Zoom máximo para a borda passar na metade da cabeça sem deixar a caixa sem vídeo embaixo. */
const POP_ZOOM_MAX = 2.2;
/** ...e o enquadramento fecha um pouco: sobra vídeo acima da caixa para a cabeça e as mãos passarem. */
const POP_ZOOM = 1.3;

/** Rosto num instante do vídeo (segundos do vídeo original), em fração do quadro inteiro. */
export interface FaceSample {
  t: number;
  face: { x: number; y: number; width: number; height: number } | null;
}
export interface Shot { start: number; end: number; shape: BoxShape }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function frameFor(shape: BoxShape, settings: Pick<RecorteSettings, "radius" | "shadow" | "customBox">): ClipFrame {
  const b = shape === "personalizada" ? settings.customBox ?? BOX_PRESETS.alta : BOX_PRESETS[shape];
  return {
    x: b.x / REF_W, y: b.y / REF_H, width: b.w / REF_W, height: b.h / REF_H,
    radius: clamp(settings.radius, 0, MAX_RADIUS) / REF_W, shadow: settings.shadow ? 1 : 0,
  };
}

/** Normaliza o que veio do armazenamento (valores fora do lugar voltam ao padrão). */
export function normalizeRecorte(input: unknown): RecorteSettings {
  const r = (input && typeof input === "object" ? input : {}) as Partial<RecorteSettings>;
  const color = (v: unknown, fallback: string) => (typeof v === "string" && /^#[\da-f]{6}$/i.test(v) ? v : fallback);
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fallback);
  const bg = (r.background && typeof r.background === "object" ? r.background : {}) as { kind?: unknown; color?: unknown; path?: unknown; name?: unknown };
  const bgColor = color(bg.color, DEFAULT_RECORTE.background.color);
  // Caixa medida: dentro do quadro e com pelo menos 100 px de cada lado.
  const cb = (r.customBox && typeof r.customBox === "object" ? r.customBox : null) as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | null;
  const sp = (r.span && typeof r.span === "object" ? r.span : null) as { start?: unknown; end?: unknown } | null;
  const span = sp && Number(sp.end) - Number(sp.start) >= 0.1
    ? { start: num(sp.start, 0, 1, 0), end: num(sp.end, 0, 1, 1) }
    : null;
  const customBox = cb ? (() => {
    const x = Math.round(num(cb.x, 0, REF_W - 100, 40)), y = Math.round(num(cb.y, 0, REF_H - 100, 410));
    return { x, y, w: Math.round(num(cb.w, 100, REF_W - x, 1000)), h: Math.round(num(cb.h, 100, REF_H - y, 1100)) };
  })() : null;
  const background: RecorteBackground = bg.kind === "imagem" && typeof bg.path === "string" && bg.path
    ? { kind: "imagem", path: bg.path, name: typeof bg.name === "string" ? bg.name : "imagem", color: bgColor }
    : { kind: "cor", color: bgColor };
  return {
    shape: r.shape === "personalizada" ? (customBox ? "personalizada" : "alta")
      : (["auto", "alta", "quadrada", "larga", "cartao"] as const).includes(r.shape as "auto") ? (r.shape as BoxChoice) : DEFAULT_RECORTE.shape,
    ...(customBox ? { customBox } : {}),
    ...(span ? { span } : {}),
    cropTop: num(r.cropTop, 0, MAX_CROP, 0),
    cropBottom: num(r.cropBottom, 0, MAX_CROP, 0),
    background,
    radius: num(r.radius, 0, MAX_RADIUS, DEFAULT_RECORTE.radius),
    shadow: typeof r.shadow === "boolean" ? r.shadow : DEFAULT_RECORTE.shadow,
    follow: typeof r.follow === "boolean" ? r.follow : DEFAULT_RECORTE.follow,
    breathe: typeof r.breathe === "boolean" ? r.breathe : DEFAULT_RECORTE.breathe,
    bwIntro: r.bwIntro === true,
    bwOutro: r.bwOutro === true,
    popOut: r.popOut === true,
  };
}

const isClose = (s: FaceSample) => !!s.face && s.face.height >= CLOSE_FACE_HEIGHT;

/**
 * Planos de um trecho do vídeo (segundos do original): fechado (rosto grande) = caixa alta, aberto = larga.
 * Maioria entre vizinhos tira o ruído; plano curto demais some dentro do vizinho.
 */
export function classifyShots(samples: FaceSample[], range: { start: number; end: number }, choice: BoxChoice): Shot[] {
  if (choice !== "auto") return [{ start: range.start, end: range.end, shape: choice }];
  const inRange = samples.filter((s) => s.t >= range.start - 0.25 && s.t <= range.end + 0.25).sort((a, b) => a.t - b.t);
  if (!inRange.length) return [{ start: range.start, end: range.end, shape: "alta" }];
  const raw = inRange.map(isClose);
  const voted = raw.map((_, i) => {
    const window = raw.slice(Math.max(0, i - 1), i + 2);
    return window.filter(Boolean).length * 2 > window.length;
  });
  const runs: Shot[] = [];
  voted.forEach((close, i) => {
    const shape: BoxShape = close ? "alta" : "larga";
    const last = runs[runs.length - 1];
    if (last && last.shape === shape) return;
    const start = i === 0 ? range.start : (inRange[i - 1].t + inRange[i].t) / 2;
    if (last) last.end = start;
    runs.push({ start, end: range.end, shape });
  });
  const merged: Shot[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (!prev) merged.push({ ...run });
    else if (run.end - run.start < MIN_SHOT_SECONDS) prev.end = run.end;
    else if (merged.length === 1 && prev.end - prev.start < MIN_SHOT_SECONDS) merged[0] = { ...run, start: prev.start };
    else if (prev.shape === run.shape) prev.end = run.end;
    else merged.push({ ...run });
  }
  return merged
    .map((s) => ({ ...s, start: clamp(s.start, range.start, range.end), end: clamp(s.end, range.start, range.end) }))
    .filter((s) => s.end - s.start > 1e-3);
}

/** Fim da primeira frase e início da última (tempo do timeline), para o preto e branco da abertura/fechamento. */
export function introOutro(words: { word: string; start: number; end: number }[]): { introEnd: number | null; outroStart: number | null } {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  if (sorted.length < 4) return { introEnd: null, outroStart: null };
  const breakAfter = (i: number) => /[.?!,;:…]$/.test(sorted[i].word.trim()) || (i + 1 < sorted.length && sorted[i + 1].start - sorted[i].end > 0.35);
  let introEnd: number | null = null;
  for (let i = 2; i < sorted.length - 1; i += 1) {
    if (sorted[i].end - sorted[0].start > INTRO_MAX) break;
    if (breakAfter(i)) { introEnd = sorted[i].end; break; }
  }
  if (introEnd === null) introEnd = Math.min(sorted[0].start + INTRO_MAX, sorted[Math.min(5, sorted.length - 1)].end);
  let outroStart: number | null = null;
  const lastEnd = sorted[sorted.length - 1].end;
  for (let i = sorted.length - 3; i > 0; i -= 1) {
    if (lastEnd - sorted[i].start > OUTRO_MAX) break;
    if (/[.?!…]$/.test(sorted[i - 1].word.trim()) || sorted[i].start - sorted[i - 1].end > 0.35) { outroStart = sorted[i].start; break; }
  }
  if (outroStart === null) outroStart = sorted.find((w) => lastEnd - w.start <= OUTRO_MAX)?.start ?? null;
  if (outroStart !== null && introEnd !== null && outroStart < introEnd) outroStart = null;
  return { introEnd, outroStart };
}

/** Junta pedaços contínuos do mesmo vídeo (desfaz divisões de um recorte anterior). */
function mergeSource(clips: Clip[], fps: number): Clip[] {
  const tol = 1.5 / fps;
  const out: Clip[] = [];
  for (const c of [...clips].sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start)) {
    const prev = out[out.length - 1];
    const joinable = !!prev && prev.trackId === c.trackId && prev.assetId === c.assetId && !prev.speedCurve && !c.speedCurve
      && Math.abs(prev.speed - c.speed) < 1e-6
      && Math.abs(prev.start + prev.duration - c.start) < tol
      && Math.abs(prev.sourceIn + prev.duration * prev.speed - c.sourceIn) < tol;
    if (joinable) out[out.length - 1] = { ...prev, duration: snapToFrame(c.start + c.duration - prev.start, fps), fadeOut: c.fadeOut, audioFadeOut: c.audioFadeOut };
    else out.push({ ...c });
  }
  return out;
}

/** Divide em `cuts` (tempo do timeline); cada pedaço tem pelo menos 2 quadros. */
function splitAtTimes(clip: Clip, cuts: number[], fps: number): Clip[] {
  const points = [...new Set(cuts.map((t) => snapToFrame(t, fps)))]
    .filter((t) => t - clip.start >= 2 / fps && clip.start + clip.duration - t >= 2 / fps)
    .sort((a, b) => a - b);
  if (clip.speedCurve || !points.length) return [clip];
  const bounds = [clip.start, ...points, snapToFrame(clip.start + clip.duration, fps)];
  return bounds.slice(0, -1).map((from, i) => {
    const to = bounds[i + 1];
    const first = i === 0, last = i === bounds.length - 2;
    return {
      ...clip,
      id: first ? clip.id : id(),
      start: from,
      duration: snapToFrame(to - from, fps),
      sourceIn: clip.sourceIn + (from - clip.start) * clip.speed,
      fadeIn: first ? clip.fadeIn : 0,
      audioFadeIn: first ? clip.audioFadeIn : 0,
      fadeOut: last ? clip.fadeOut : 0,
      audioFadeOut: last ? clip.audioFadeOut : 0,
      videoFadeWindow: undefined,
      audioFadeWindow: undefined,
    };
  });
}

export interface Geometry {
  canvas: { width: number; height: number };
  layer: { width: number; height: number };
  box: { x: number; y: number; w: number; h: number };
}

/** Posição e escala para o ponto (u, v) do vídeo (fração da parte que sobra do corte) cair no alvo da caixa. */
export function placement(g: Geometry, u: number, v: number, zoom: number, targetV: number): { x: number; y: number; scale: number } {
  const { canvas, layer, box } = g;
  const contain = Math.min(canvas.width / layer.width, canvas.height / layer.height);
  const dw0 = layer.width * contain, dh0 = layer.height * contain;
  const scale = Math.max(box.w / dw0, box.h / dh0) * zoom;
  const dw = dw0 * scale, dh = dh0 * scale;
  // O vídeo sempre cobre a caixa: a posição fica entre os limites em que a borda dele encosta na borda da caixa.
  const x = clamp(box.x + box.w / 2 - canvas.width / 2 - (u - 0.5) * dw, box.x + box.w - canvas.width / 2 - dw / 2, box.x - canvas.width / 2 + dw / 2);
  const y = clamp(box.y + targetV * box.h - canvas.height / 2 - (v - 0.5) * dh, box.y + box.h - canvas.height / 2 - dh / 2, box.y - canvas.height / 2 + dh / 2);
  return { x, y, scale };
}

const kf = (time: number, property: Keyframe["property"], value: number): Keyframe => ({ id: id(), time, property, value, easing: "linear" });

/** Média móvel simples (o rosto oscila de amostra em amostra). */
function smooth(values: number[], radius = 2): number[] {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - radius), i + radius + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
}

export interface RecorteInput {
  content: TimelineContent;
  asset: Pick<MediaAsset, "id" | "width" | "height">;
  settings: RecorteSettings;
  /** Rostos no vídeo original (vazio = sem análise: caixa alta, centro). */
  samples: FaceSample[];
  /** Palavras no tempo do timeline (para o preto e branco da abertura/fechamento). */
  words?: { word: string; start: number; end: number }[];
  /** Imagem do fundo já importada (quando o fundo é imagem). */
  backgroundAsset?: Pick<MediaAsset, "id" | "name" | "width" | "height" | "kind"> | null;
  /** Só um trecho do corte (tempo do timeline); fora dele o vídeo fica em tela cheia. Sem isso: o corte inteiro. */
  range?: { start: number; end: number } | null;
}
export interface RecorteResult { content: TimelineContent; pieces: number; shots: Record<BoxShape, number> }

export function applyRecorteToContent({ content, asset, settings, samples, words = [], backgroundAsset, range = null }: RecorteInput): RecorteResult {
  const canvas = { width: content.width, height: content.height };
  if (Math.abs(canvas.width / canvas.height - REF_W / REF_H) > 0.02) throw new Error("O recorte é para cortes em 9:16 (vertical).");
  if (!asset.width || !asset.height) throw new Error("Não sei o tamanho deste vídeo.");
  const fps = content.fps;
  const isVideo = (c: Clip) => c.assetId === asset.id && !c.text;
  const videos = mergeSource(content.clips.filter(isVideo), fps);
  if (!videos.length) throw new Error("Este timeline não tem o vídeo do corte.");
  const person = content.tracks.find((t) => t.kind === "video" && t.name === PERSON_TRACK);
  const keep = content.clips.filter((c) => !isVideo(c) && (!person || c.trackId !== person.id));
  const crop = { top: clamp(settings.cropTop, 0, MAX_CROP), bottom: clamp(settings.cropBottom, 0, MAX_CROP) };
  const layer = { width: asset.width, height: asset.height * (1 - crop.top - crop.bottom) };
  const { introEnd, outroStart } = introOutro(words);
  const bwRanges = [
    ...(settings.bwIntro && introEnd !== null ? [{ start: -Infinity, end: introEnd }] : []),
    ...(settings.bwOutro && outroStart !== null ? [{ start: outroStart, end: Infinity }] : []),
  ];
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  const shots: Record<BoxShape, number> = { alta: 0, quadrada: 0, larga: 0, cartao: 0, personalizada: 0 };
  const placed: Clip[] = [];
  const outside: Clip[] = [];
  if (range && !(range.end - range.start >= 2 / fps)) throw new Error("O trecho do recorte precisa ter início antes do fim.");
  const inRange = (c: Clip) => !range || (c.start + c.duration / 2 > range.start && c.start + c.duration / 2 < range.end);

  for (const clip of videos) {
    const speed = clip.speed > 0 ? clip.speed : 1;
    const toTimeline = (src: number) => clip.start + (src - clip.sourceIn) / speed;
    const source = { start: clip.sourceIn, end: clip.sourceIn + clip.duration * speed };
    const clipShots = classifyShots(sorted, source, settings.shape);
    const cuts = [
      ...clipShots.slice(1).map((s) => toTimeline(s.start)),
      ...bwRanges.flatMap((r) => [r.start, r.end]).filter(Number.isFinite),
      ...(range ? [range.start, range.end] : []),
    ];
    for (const piece of splitAtTimes(clip, cuts, fps)) {
      if (!inRange(piece)) { outside.push(fullScreen(piece, content, asset)); continue; }
      const srcMid = piece.sourceIn + (piece.duration / 2) * speed;
      const shape = clipShots.find((s) => srcMid >= s.start && srcMid <= s.end)?.shape ?? clipShots[0].shape;
      shots[shape] += 1;
      const frame = frameFor(shape, settings);
      const box = { x: frame.x * canvas.width, y: frame.y * canvas.height, w: frame.width * canvas.width, h: frame.height * canvas.height };
      const geometry: Geometry = { canvas, layer, box };
      // Rosto dentro do pedaço -> ponto a seguir (no plano aberto mostra o palco inteiro: centro).
      const faces = sorted.filter((s) => s.face && s.t >= piece.sourceIn - 0.25 && s.t <= piece.sourceIn + piece.duration * speed + 0.25);
      const keepH = 1 - crop.top - crop.bottom;
      const pop = settings.popOut && shape !== "larga"
        ? popFit(geometry, faces.map((s) => ({ height: s.face!.height / keepH, center: (s.face!.y + s.face!.height / 2 - crop.top) / keepH })))
        : null;
      const targetV = shape === "larga" ? 0.5 : pop ? pop.targetV : FACE_TARGET_Y;
      const follow = settings.follow && shape !== "larga" && faces.length > 0;
      const us = follow ? smooth(faces.map((s) => s.face!.x + s.face!.width / 2)) : [];
      const vs = follow ? smooth(faces.map((s) => clamp((s.face!.y + s.face!.height / 2 - crop.top) / (1 - crop.top - crop.bottom), 0, 1))) : [];
      const at = (src: number, values: number[], fallback: number) => {
        if (!values.length) return fallback;
        const i = faces.findIndex((s) => s.t >= src);
        if (i < 0) return values[values.length - 1];
        if (i === 0) return values[0];
        const a = faces[i - 1], b = faces[i];
        const k = b.t > a.t ? (src - a.t) / (b.t - a.t) : 0;
        return values[i - 1] + (values[i] - values[i - 1]) * k;
      };
      const zoomAt = (timelineT: number) => (settings.breathe ? 1 + BREATHE.amount * (0.5 - 0.5 * Math.cos((2 * Math.PI * timelineT) / BREATHE.period)) : 1);
      const times: number[] = [];
      if (follow || settings.breathe) {
        for (let t = 0; t < piece.duration - 1e-6; t += KEY_STEP) times.push(t);
        times.push(piece.duration);
      } else times.push(0);
      const poses = times.map((t) => {
        const src = piece.sourceIn + t * speed;
        const zoom = zoomAt(piece.start + t) * (pop ? pop.zoom : 1);
        return { t, ...placement(geometry, at(src, us, 0.5), at(src, vs, shape === "larga" ? 0.5 : 0.45), zoom, targetV) };
      });
      const keyframes = poses.length > 1
        ? poses.flatMap((p) => [kf(p.t, "x", p.x), kf(p.t, "y", p.y), kf(p.t, "scale", p.scale)])
        : [];
      const mid = piece.start + piece.duration / 2;
      const inBw = bwRanges.some((r) => mid > r.start && mid < r.end);
      placed.push({
        ...piece,
        crop: crop.top || crop.bottom ? { x: 0, y: crop.top, width: 1, height: 1 - crop.top - crop.bottom } : undefined,
        frame,
        transform: { ...piece.transform, x: poses[0].x, y: poses[0].y, scale: poses[0].scale, rotation: 0, flipX: false, flipY: false },
        keyframes: [...piece.keyframes.filter((k) => k.property !== "x" && k.property !== "y" && k.property !== "scale"), ...keyframes],
        adjustments: inBw ? { ...BW, blur: piece.adjustments.blur } : isRecorteBw(piece.adjustments) ? { ...piece.adjustments, saturation: 1, contrast: 1 } : piece.adjustments,
      });
    }
  }

  if (!placed.length) throw new Error("Nenhum pedaço do vídeo cai dentro do trecho escolhido.");
  const background = backgroundLayer(content, settings.background, backgroundAsset ?? null, keep, placed);
  return {
    content: { ...content, background: settings.background.color, tracks: background.tracks.filter((t) => t.id !== person?.id), clips: [...background.clips, ...outside, ...placed] },
    pieces: placed.length,
    shots,
  };
}

/**
 * Pessoa saindo da caixa: o zoom e onde o centro do rosto fica na caixa (fração da altura) para a borda de cima
 * passar na METADE DA CABEÇA, do tamanho e da altura que o rosto tem no pedaço (fração do vídeo já cortado). O zoom cresce
 * o bastante para o vídeo ainda cobrir a caixa até embaixo (rosto alto no quadro pede mais zoom). Sem rosto: padrão.
 */
export function popFit(g: Geometry, faces: { height: number; center: number }[]): { zoom: number; targetV: number } {
  if (!faces.length) return { zoom: POP_ZOOM, targetV: POP_TARGET_Y };
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const height = median(faces.map((f) => f.height));
  const edge = clamp(median(faces.map((f) => f.center)) - EDGE_ABOVE_FACE_CENTER * height, 0, 0.9);
  const contain = Math.min(g.canvas.width / g.layer.width, g.canvas.height / g.layer.height);
  const dh0 = g.layer.height * contain;
  const base = Math.max(g.box.w / (g.layer.width * contain), g.box.h / dh0);
  // Da borda para baixo o vídeo precisa ter a altura da caixa: (1 - borda) × altura do vídeo >= caixa.
  const zoom = clamp(Math.max(POP_ZOOM, g.box.h / ((1 - edge) * dh0 * base)), POP_ZOOM, POP_ZOOM_MAX);
  const targetV = clamp((EDGE_ABOVE_FACE_CENTER * height * dh0 * base * zoom) / g.box.h, POP_TARGET_MIN, POP_TARGET_MAX);
  return { zoom, targetV };
}

/** O preto e branco do recorte (a Edição o mantém; desligar a opção devolve a cor). */
export function isRecorteBw(a: Adjustments): boolean {
  return a.saturation === BW.saturation && a.contrast === BW.contrast;
}

/** Faixa "Fundo" (a última = embaixo de tudo) com a imagem cobrindo o quadro; com fundo de cor, a faixa sai. */
function backgroundLayer(
  content: TimelineContent,
  bg: RecorteBackground,
  asset: Pick<MediaAsset, "id" | "name" | "width" | "height" | "kind"> | null,
  others: Clip[],
  videos: Clip[],
): { tracks: Track[]; clips: Clip[] } {
  const old = content.tracks.find((t) => t.kind === "video" && t.name === BACKGROUND_TRACK);
  const clips = old ? others.filter((c) => c.trackId !== old.id) : others;
  const tracks = old ? content.tracks.filter((t) => t.id !== old.id) : content.tracks;
  if (bg.kind !== "imagem" || !asset || asset.kind !== "image" || !asset.width || !asset.height) return { tracks, clips };
  // A imagem só aparece onde há recorte (num trecho, fora dele o vídeo cobre a tela).
  const start = Math.min(...videos.map((c) => c.start));
  const end = Math.max(...videos.map((c) => c.start + c.duration));
  const track: Track = old ?? { id: id(), kind: "video", name: BACKGROUND_TRACK, muted: true, hidden: false, locked: false };
  const contain = Math.min(content.width / asset.width, content.height / asset.height);
  const cover = Math.max(content.width / (asset.width * contain), content.height / (asset.height * contain));
  const image: Clip = {
    id: id(), trackId: track.id, assetId: asset.id, name: asset.name, start: snapToFrame(start, content.fps), duration: snapToFrame(end - start, content.fps),
    sourceIn: 0, speed: 1, volume: 0, muted: true,
    transform: { x: 0, y: 0, scale: cover, rotation: 0, opacity: 1, flipX: false, flipY: false },
    adjustments: { brightness: 0, contrast: 1, saturation: 1, temperature: 0, blur: 0 },
    fadeIn: 0, fadeOut: 0, audioFadeIn: 0, audioFadeOut: 0, keyframes: [],
  };
  return { tracks: [...tracks, { ...track, muted: true }], clips: [...clips, image] };
}

/** Volta um pedaço que tinha recorte para a tela cheia (sem caixa, sem faixa cortada, sem o P&B do recorte). */
function fullScreen(clip: Clip, canvas: { width: number; height: number }, asset: Pick<MediaAsset, "width" | "height">): Clip {
  if (!clip.frame && !clip.crop) return clip;
  const sx = canvas.width / asset.width, sy = canvas.height / asset.height;
  return {
    ...clip,
    frame: undefined,
    crop: undefined,
    transform: { ...clip.transform, x: 0, y: 0, scale: Math.max(sx, sy) / Math.min(sx, sy) },
    keyframes: clip.keyframes.filter((k) => k.property !== "x" && k.property !== "y" && k.property !== "scale"),
    adjustments: isRecorteBw(clip.adjustments) ? { ...clip.adjustments, saturation: 1, contrast: 1 } : clip.adjustments,
  };
}

/** Tira o recorte do timeline: vídeo em tela cheia de novo e sem a faixa "Fundo". */
export function removeRecorteFromContent(content: TimelineContent, asset: Pick<MediaAsset, "id" | "width" | "height">): TimelineContent {
  const isVideo = (c: Clip) => c.assetId === asset.id && !c.text;
  if (!content.clips.some((c) => isVideo(c) && (c.frame || c.crop))) throw new Error("Este timeline não tem recorte.");
  const videos = mergeSource(content.clips.filter(isVideo), content.fps).map((c) => fullScreen(c, content, asset));
  const gone = new Set(content.tracks.filter((t) => t.kind === "video" && (t.name === BACKGROUND_TRACK || t.name === PERSON_TRACK)).map((t) => t.id));
  const others = content.clips.filter((c) => !isVideo(c) && !gone.has(c.trackId));
  return { ...content, background: "#000000", tracks: content.tracks.filter((t) => !gone.has(t.id)), clips: [...others, ...videos] };
}

// ---------- pessoa saindo da caixa ----------

/** Trecho do vídeo original e o quadrado (pixels) em volta de quem fala, para gerar o vídeo só da pessoa. */
export interface PopOutRequest { clipId: string; start: number; duration: number; x: number; y: number; side: number }

const isTallBox = (c: Clip, canvas: { width: number; height: number }) =>
  !!c.frame && (c.frame.height * canvas.height) / (c.frame.width * canvas.width) > 0.75;

/** Pedaços com caixa alta/quadrada (no plano aberto a pessoa é pequena: não sai da caixa). */
export function popOutRequests(content: TimelineContent, asset: Pick<MediaAsset, "id" | "width" | "height">, samples: FaceSample[]): PopOutRequest[] {
  if (!asset.width || !asset.height || asset.width < asset.height) return [];
  const side = Math.round(asset.height);
  return content.clips
    .filter((c) => c.assetId === asset.id && !c.text && isTallBox(c, content) && !c.speedCurve && Math.abs(c.speed - 1) < 1e-6)
    .map((c) => {
      const faces = samples.filter((s) => s.face && s.t >= c.sourceIn && s.t <= c.sourceIn + c.duration).map((s) => s.face!.x + s.face!.width / 2).sort((a, b) => a - b);
      const u = faces.length ? faces[Math.floor(faces.length / 2)] : 0.5;
      const x = Math.round(clamp(u * asset.width - side / 2, 0, asset.width - side));
      return { clipId: c.id, start: c.sourceIn, duration: c.duration, x, y: 0, side };
    });
}

/** Valor de uma propriedade no instante (quadros-chave com interpolação linear, como o editor). */
export function valueAt(clip: Clip, property: "x" | "y" | "scale", t: number): number {
  const keys = clip.keyframes.filter((k) => k.property === property).sort((a, b) => a.time - b.time);
  if (!keys.length) return clip.transform[property];
  if (t <= keys[0].time) return keys[0].value;
  const last = keys[keys.length - 1];
  if (t >= last.time) return last.value;
  const i = keys.findIndex((k) => k.time >= t);
  const a = keys[i - 1], b = keys[i];
  return a.value + (b.value - a.value) * ((t - a.time) / (b.time - a.time));
}

/**
 * Onde pôr o vídeo só da pessoa (quadrado `request` do vídeo original, em `matte`) para cair exatamente sobre o
 * clipe de vídeo `v` no instante `t` (tempo do clipe): mesma escala, mesma posição, seguindo o zoom.
 */
export function matteAligner(
  v: Clip,
  asset: Pick<MediaAsset, "width" | "height">,
  matte: Pick<MediaAsset, "width" | "height">,
  request: Pick<PopOutRequest, "x" | "side">,
  canvas: { width: number; height: number },
): (t: number) => { x: number; y: number; scale: number } {
  const W = canvas.width, H = canvas.height;
  const keep = v.crop?.height ?? 1;
  const m = matte.width || 720;
  const containV = Math.min(W / asset.width, H / (asset.height * keep));
  const containM = Math.min(W / m, H / ((matte.height || m) * keep));
  const k = (containV * request.side) / (m * containM);
  const offset = request.x + request.side / 2 - asset.width / 2;
  return (t: number) => {
    const scale = valueAt(v, "scale", t);
    return { x: valueAt(v, "x", t) + offset * containV * scale, y: valueAt(v, "y", t), scale: scale * k };
  };
}

/**
 * Área da tela onde a pessoa aparece por cima da caixa: do topo da tela até a borda de BAIXO da caixa, na largura
 * toda — a cabeça passa por cima e os braços pelos lados (o "chroma em volta"); abaixo da caixa ela não aparece.
 * Dentro da caixa o vídeo da pessoa cai exatamente sobre o vídeo (mesmos pixels).
 */
export function popOutWindow(box: ClipFrame): ClipFrame {
  return { x: 0, y: 0, width: 1, height: clamp(box.y + box.height, 0.01, 1), radius: 0, shadow: 0 };
}

/**
 * Faixa "Pessoa" logo acima do vídeo: o vídeo só da pessoa, posto exatamente sobre o vídeo da caixa (mesma
 * escala e posição, quadro a quadro) e mostrado em volta da caixa — a cabeça e as mãos passam da borda.
 */
export function addPopOutClips(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id" | "width" | "height">,
  mattes: Map<string, { asset: Pick<MediaAsset, "id" | "name" | "width" | "height">; request: PopOutRequest }>,
): { content: TimelineContent; clips: number } {
  const videos = content.clips.filter((c) => c.assetId === asset.id && !c.text && mattes.has(c.id));
  const old = content.tracks.find((t) => t.kind === "video" && t.name === PERSON_TRACK);
  const base = { ...content, tracks: old ? content.tracks.filter((t) => t.id !== old.id) : content.tracks, clips: old ? content.clips.filter((c) => c.trackId !== old.id) : content.clips };
  if (!videos.length) return { content: base, clips: 0 };
  const track: Track = { id: old?.id ?? id(), kind: "video", name: PERSON_TRACK, muted: true, hidden: false, locked: false };
  const videoTrackIndex = base.tracks.findIndex((t) => t.id === videos[0].trackId);
  const tracks = [...base.tracks];
  tracks.splice(Math.max(0, videoTrackIndex), 0, track);
  const W = content.width, H = content.height;
  const added: Clip[] = videos.map((v) => {
    const { asset: matte, request } = mattes.get(v.id)!;
    const at = matteAligner(v, asset, matte, request, { width: W, height: H });
    const times = [...new Set(v.keyframes.filter((kf) => kf.property === "x" || kf.property === "y" || kf.property === "scale").map((kf) => kf.time))].sort((a, b) => a - b);
    const first = at(0);
    return {
      id: id(), trackId: track.id, assetId: matte.id, name: PERSON_TRACK, start: v.start, duration: v.duration,
      sourceIn: 0, speed: 1, volume: 0, muted: true,
      transform: { ...v.transform, x: first.x, y: first.y, scale: first.scale },
      adjustments: { ...v.adjustments },
      fadeIn: v.fadeIn, fadeOut: v.fadeOut, audioFadeIn: 0, audioFadeOut: 0,
      keyframes: times.flatMap((t) => {
        const p = at(t);
        return [kf(t, "x", p.x), kf(t, "y", p.y), kf(t, "scale", p.scale)];
      }),
      crop: v.crop ? { ...v.crop } : undefined,
      frame: popOutWindow(v.frame!),
    };
  });
  return { content: { ...base, tracks, clips: [...base.clips, ...added] }, clips: added.length };
}

/** Modelos prontos de recorte (as cores e as opções continuam editáveis depois de escolher). */
export const RECORTE_PRESETS: { id: string; name: string; description: string; settings: RecorteSettings }[] = [
  {
    id: "primavera", name: "Primavera", description: "Fundo rosa claro, caixa automática (alta/larga), preto e branco na abertura e no fechamento.",
    settings: { ...DEFAULT_RECORTE, shape: "auto", background: { kind: "cor", color: "#FDEFF3" }, radius: 90, bwIntro: true, bwOutro: true },
  },
  {
    id: "cartao-azul", name: "Cartão azul", description: "Fundo azul, cartão com a pessoa saindo por cima (cabeça e mãos passam da borda).",
    settings: { ...DEFAULT_RECORTE, shape: "cartao", background: { kind: "cor", color: "#0B2C8C" }, radius: 48, shadow: true, popOut: true, breathe: true },
  },
  {
    id: "noite", name: "Noite", description: "Fundo quase preto, caixa alta, sem preto e branco: o vídeo em destaque.",
    settings: { ...DEFAULT_RECORTE, shape: "alta", background: { kind: "cor", color: "#141518" }, radius: 70 },
  },
];
