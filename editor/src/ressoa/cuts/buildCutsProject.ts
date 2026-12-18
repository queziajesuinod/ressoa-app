import { DEFAULT_TEXT } from "../../core/defaults";
import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import { subtitleAnimation } from "../../core/subtitleWorkflow";
import type { Clip, MediaAsset, Project, ProjectTimeline, TextStyle, Track } from "../../core/types";
import { RAW_CAPTION_STYLE, type CutStyle, type VideoType } from "./cutStyles";
import { capitalize, properNounIndexes } from "../captions/properNouns";
import { hideJoins } from "./joins";
import { snapToSilence, type Silence } from "./pauses";

// RESSOA (Fase 2b): monta UM projeto do ReaCut com UM timeline por corte (9:16), a partir do
// vídeo baixado, das palavras da transcrição e dos trechos escolhidos pela IA.
// Função pura: o resultado é um Project comum (validado pelo validateProject do ReaCut).

export const CUT_CANVAS = { width: 1080, height: 1920, fps: 30, background: "#000000" } as const;
/** Ferramenta de Reels: nenhum corte passa de 1 minuto (o ideal é 35–60 s). */
export const MAX_CUT_SECONDS = 60;
export const FULL_VIDEO_TIMELINE_NAME = "Vídeo completo — corte manual";
/** Corte que sobra com menos que isto dentro da fala é descartado. */
const MIN_CUT_IN_SPEECH_SECONDS = 10;
const MAX_TIMELINE_NAME = 120;
const MIN_BLOCK_SECONDS = 0.3;

export interface Word {
  word: string;
  start: number;
  end: number;
}

export interface SuggestedCut {
  /** Segundos no vídeo original (do 1º ao último trecho). */
  start: number;
  end: number;
  title: string;
  /** Corte montado (corte-viral): trechos na ordem em que tocam. Sem isso, o trecho contínuo start–end. */
  segments?: TimeRange[];
}

/** Corte pronto para virar timeline: trechos do vídeo original, na ordem em que tocam. */
export interface PreparedCut {
  title: string;
  pieces: TimeRange[];
}

export interface CaptionBlock {
  text: string;
  /** Segundos relativos ao início do corte. */
  start: number;
  end: number;
}

/**
 * Agrupa as palavras do trecho em blocos curtos de legenda (uma linha cada).
 * Fecha o bloco ao atingir o limite de palavras/caracteres, numa pausa ou em pontuação final.
 */
export function buildCaptionBlocks(words: Word[], cut: { start: number; end: number }, style: Pick<CutStyle, "maxWords" | "maxChars" | "pauseGap">): CaptionBlock[] {
  const inside = words
    .filter((w) => w.word.trim() && w.end > cut.start && w.start < cut.end)
    .sort((a, b) => a.start - b.start);
  const blocks: CaptionBlock[] = [];
  let current: Word[] = [];
  // Nomes de pessoas e lugares com maiúscula (o whisper às vezes escreve "mar da galiléia").
  const proper = properNounIndexes(inside);
  const shown = new Map(inside.map((w, i) => [w, proper.has(i) ? capitalize(w.word.trim()) : w.word.trim()]));

  const flush = () => {
    if (!current.length) return;
    blocks.push({
      text: current.map((w) => shown.get(w) ?? w.word.trim()).join(" "),
      start: Math.max(0, current[0].start - cut.start),
      end: Math.min(cut.end, current[current.length - 1].end) - cut.start,
    });
    current = [];
  };

  for (const word of inside) {
    const last = current[current.length - 1];
    const nextText = [...current, word].map((w) => w.word.trim()).join(" ");
    const pause = last ? word.start - last.end : 0;
    if (current.length && (current.length >= style.maxWords || nextText.length > style.maxChars || pause > style.pauseGap)) flush();
    current.push(word);
    if (/[.!?…]$/.test(word.word.trim())) flush();
  }
  flush();

  // Cada bloco fica na tela até o próximo começar (sem "piscar"), com duração mínima.
  const duration = cut.end - cut.start;
  return blocks
    .map((block, i) => {
      const next = blocks[i + 1];
      const end = next ? Math.max(block.end, Math.min(next.start, block.end + 0.6)) : block.end;
      return { ...block, end: Math.min(duration, Math.max(end, block.start + MIN_BLOCK_SECONDS)) };
    })
    .filter((block) => block.end > block.start);
}

/** Escala que faz o vídeo PREENCHER o canvas 9:16 (o ReaCut encaixa "contain" e multiplica pela escala). */
export function coverScale(asset: Pick<MediaAsset, "width" | "height">, canvas = CUT_CANVAS): number {
  if (!asset.width || !asset.height) return 1;
  const sx = canvas.width / asset.width;
  const sy = canvas.height / asset.height;
  return Math.max(sx, sy) / Math.min(sx, sy);
}

function textClip(trackId: string, text: string, style: Omit<TextStyle, "text">, start: number, duration: number, y: number, fps: number): Clip {
  const clip = createClip(undefined, trackId, start, fps);
  return {
    ...clip,
    name: text.slice(0, 60),
    duration: Math.max(1 / fps, snapToFrame(duration, fps)),
    text: { ...DEFAULT_TEXT, ...style, text },
    transform: { ...clip.transform, y },
  };
}

/** Aplica a animação do estilo só se couber (o ReaCut exige ao menos 1 quadro parado entre entrada e saída). */
function animate(clip: Clip, animation: CutStyle["animation"], fps: number): Clip {
  const minHold = 2 / fps;
  if (clip.duration >= animation.inDuration + animation.outDuration + minHold) return subtitleAnimation(clip, animation, fps);
  if (clip.duration >= animation.inDuration + minHold) {
    return subtitleAnimation(clip, { ...animation, exit: "none", outDuration: 0 }, fps);
  }
  return clip;
}

/**
 * Põe os trechos do vídeo um depois do outro (preenchendo o 9:16) e a legenda de cada trecho
 * no lugar certo da linha do tempo.
 */
function placeRanges(asset: MediaAsset, ranges: TimeRange[], tracks: { video: string; text: string }, words: Word[], style: CutStyle, name: string) {
  const { fps } = CUT_CANVAS;
  const videos: Clip[] = [];
  const captions: Clip[] = [];
  let at = 0;
  for (const range of ranges) {
    const duration = snapToFrame(range.end - range.start, fps);
    if (duration < 1 / fps) continue;
    const base = createClip(asset, tracks.video, at, fps);
    videos.push({ ...base, name, sourceIn: range.start, duration, transform: { ...base.transform, scale: coverScale(asset) } });
    for (const clip of captionClips(tracks.text, words, range, style, false)) captions.push({ ...clip, start: snapToFrame(clip.start + at, fps) });
    at = snapToFrame(at + duration, fps);
  }
  return { videos, captions, duration: at };
}

export function cutTimeline(asset: MediaAsset, cut: PreparedCut, index: number, words: Word[], style: CutStyle): ProjectTimeline {
  const { fps } = CUT_CANVAS;
  const textTrack: Track = createTrack("text", "Legenda");
  const videoTrack: Track = createTrack("video", "Vídeo");
  const tracks: Track[] = style.headline ? [createTrack("text", "Título"), textTrack, videoTrack] : [textTrack, videoTrack];
  const placed = placeRanges(asset, cut.pieces, { video: videoTrack.id, text: textTrack.id }, words, style, cut.title || asset.name);
  const { captions, duration } = placed;
  // Corte montado: cada emenda ganha enquadramento que assenta devagar e som sem estalo.
  const videos = hideJoins(placed.videos, fps, { zoom: true });

  const headline = style.headline && cut.title
    ? [textClip(tracks[0].id, cut.title, style.headline.style, 0, duration, style.headline.y, fps)]
    : [];

  return {
    id: id(),
    name: `Corte ${index + 1} — ${cut.title || "sem título"}`.slice(0, MAX_TIMELINE_NAME),
    index,
    ...CUT_CANVAS,
    tracks,
    clips: [...videos, ...captions, ...headline],
  };
}

/** Timeline com o vídeo inteiro (9:16, preenchendo a tela), para cortes manuais. */
/** Legenda do trecho [range] no estilo do tipo, com tempos relativos ao início do trecho. */
export function captionClips(trackId: string, words: Word[], range: { start: number; end: number }, style: CutStyle, animated = true): Clip[] {
  const { fps } = CUT_CANVAS;
  return buildCaptionBlocks(words, range, style).map((block) => {
    const clip = textClip(trackId, block.text, style.caption, snapToFrame(block.start, fps), block.end - block.start, style.captionY, fps);
    return animated ? animate(clip, style.animation, fps) : clip;
  });
}

// O ReaCut aceita até 10.000 clipes por timeline; o vídeo completo deixa folga para o vídeo e edições.
// Vídeo completo LEVE (milhares de blocos animados travavam o editor): blocos grandes, sem animação,
// no máximo MAX_FULL_CAPTIONS. Depois de cortar à mão, o botão "Legendar" refaz no estilo do corte.
const MAX_FULL_CAPTIONS = 1500;
const MAX_WORDS_PER_BLOCK = 40;
const FULL_MIN_WORDS = 10;
const FULL_MIN_CHARS = 60;

/** Vídeo longo: aumenta o tamanho dos blocos até a legenda inteira caber no limite do editor. */
function fullCaptionStyle(words: Word[], range: { start: number; end: number }, style: CutStyle): CutStyle {
  let current = { ...style, maxWords: Math.max(style.maxWords, FULL_MIN_WORDS), maxChars: Math.max(style.maxChars, FULL_MIN_CHARS) };
  while (buildCaptionBlocks(words, range, current).length > MAX_FULL_CAPTIONS && current.maxWords < MAX_WORDS_PER_BLOCK) {
    current = { ...current, maxWords: current.maxWords * 2, maxChars: current.maxChars * 2 };
  }
  return current;
}

export interface TimeRange {
  start: number;
  end: number;
}

/**
 * Timeline com o vídeo bruto JÁ LEGENDADO (9:16, preenchendo a tela), para cortes manuais.
 * Com `speech`: só os momentos de fala, emendados (sem louvor cantado nem vídeos informativos).
 */
function fullVideoTimeline(asset: MediaAsset, index: number, words: Word[], style: CutStyle, speech?: TimeRange[]): ProjectTimeline {
  const textTrack: Track = createTrack("text", "Legenda");
  const videoTrack: Track = createTrack("video", "Vídeo");
  const lastWordEnd = words.reduce((end, w) => Math.max(end, w.end), 0);
  // Bordas de cada momento de fala também alinhadas às palavras (sem cortar palavra ao meio).
  const ranges = speech && speech.length
    ? speech.map((r) => snapToWords(r, words))
    : [{ start: 0, end: asset.duration || lastWordEnd }];
  const captionStyle = fullCaptionStyle(words, { start: ranges[0].start, end: ranges[ranges.length - 1].end }, style);

  const { videos, captions } = placeRanges(asset, ranges, { video: videoTrack.id, text: textTrack.id }, words, captionStyle, asset.name);
  return {
    id: id(),
    name: FULL_VIDEO_TIMELINE_NAME,
    index,
    ...CUT_CANVAS,
    tracks: [textTrack, videoTrack],
    clips: [...videos, ...captions.slice(0, MAX_FULL_CAPTIONS - videos.length)], // nunca passa do limite do editor
  };
}

// Folgas nas bordas: um respiro antes da 1ª palavra e depois da última (sem invadir as vizinhas).
const WORD_PAD_IN = 0.08;
const WORD_PAD_OUT = 0.15;
const WORD_EDGE_TOLERANCE = 0.05;

/**
 * Alinha início e fim às palavras da transcrição: nunca começa nem termina no meio de uma palavra.
 * Respeita `maxSeconds` terminando na última palavra que cabe. Sem palavras no trecho, não muda.
 */
export function snapToWords<T extends TimeRange>(range: T, words: Word[], maxSeconds = Infinity): T {
  const firstIdx = words.findIndex((w) => w.end > range.start + WORD_EDGE_TOLERANCE);
  if (firstIdx < 0 || words[firstIdx].start >= range.end) return range;
  const prevEnd = firstIdx > 0 ? words[firstIdx - 1].end : 0;
  const start = Math.max(0, prevEnd, words[firstIdx].start - WORD_PAD_IN);

  let lastIdx = -1;
  for (let i = firstIdx; i < words.length && words[i].start < range.end - WORD_EDGE_TOLERANCE; i += 1) lastIdx = i;
  if (lastIdx < 0) lastIdx = firstIdx;
  while (lastIdx > firstIdx && words[lastIdx].end + WORD_PAD_OUT - start > maxSeconds) lastIdx -= 1;
  const nextStart = lastIdx + 1 < words.length ? words[lastIdx + 1].start : Infinity;
  const end = Math.min(nextStart, words[lastIdx].end + WORD_PAD_OUT, start + maxSeconds);
  return { ...range, start, end };
}

/** Mantém o trecho dentro do momento de fala em que ele mais cai (não pega louvor nem aviso). */
function fitIntoSpeech<T extends TimeRange>(cut: T, speech: TimeRange[] | undefined, minOverlap = MIN_CUT_IN_SPEECH_SECONDS): T | null {
  if (!speech || !speech.length) return cut;
  let best: TimeRange | null = null;
  let bestOverlap = 0;
  for (const r of speech) {
    const overlap = Math.min(cut.end, r.end) - Math.max(cut.start, r.start);
    if (overlap > bestOverlap) {
      best = r;
      bestOverlap = overlap;
    }
  }
  if (!best || bestOverlap < minOverlap) return null;
  return { ...cut, start: Math.max(cut.start, best.start), end: Math.min(cut.end, best.end) };
}

const sortWords = (words: Word[]) =>
  [...words].filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end)).sort((a, b) => a.start - b.start);

/** Trecho de montagem mais curto que isto é descartado (sobra de borda, não frase). */
const MIN_PIECE_SECONDS = 0.5;
/** Trecho de montagem precisa cair pelo menos isto dentro de um momento de fala. */
const MIN_PIECE_IN_SPEECH_SECONDS = 1;

const isRange = (r: TimeRange) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start;

/**
 * Corte válido: cada trecho dentro de um momento de fala e com bordas nas palavras;
 * a soma dos trechos até 1 minuto (o que passa sai do fim). null = nada aproveitável.
 */
/** Com as pausas reais, a borda pode passar um pouco de 1 min (o "s" final, o respiro): melhor que decepar. */
const SILENCE_EDGE_TOLERANCE_SECONDS = 2.5;

function prepareCut(asset: MediaAsset, cut: SuggestedCut, sortedWords: Word[], speech?: TimeRange[], silences: Silence[] = []): PreparedCut | null {
  const montage = Array.isArray(cut.segments) && cut.segments.filter(isRange).length > 1;
  const proposed = montage ? cut.segments!.filter(isRange) : [{ start: cut.start, end: cut.end }];
  const inSpeech = proposed
    .filter((p) => isRange(p) && p.end - p.start >= (montage ? MIN_PIECE_SECONDS : 1))
    .map((p) => fitIntoSpeech({ start: p.start, end: p.end }, speech, montage ? MIN_PIECE_IN_SPEECH_SECONDS : MIN_CUT_IN_SPEECH_SECONDS))
    .filter((p): p is TimeRange => p !== null);

  // Com pausas medidas: cada borda encosta no silêncio de verdade (nunca no meio da fala).
  if (silences.length) {
    const snapped = inSpeech
      .map((p) => ({ start: Math.max(0, p.start), end: Math.min(asset.duration || p.end, p.end) }))
      .filter((p) => p.end - p.start >= MIN_PIECE_SECONDS)
      .map((p) => snapToSilence(snapToWords(p, sortedWords), silences, 0, asset.duration || Infinity));
    const sum = snapped.reduce((s, p) => s + p.end - p.start, 0);
    if (sum >= 1 && sum <= MAX_CUT_SECONDS + SILENCE_EDGE_TOLERANCE_SECONDS) return { title: cut.title, pieces: snapped };
  }

  const pieces: TimeRange[] = [];
  let remaining = MAX_CUT_SECONDS;
  for (const p of inSpeech) {
    if (remaining < MIN_PIECE_SECONDS) break;
    const start = Math.max(0, p.start);
    const end = Math.min(asset.duration || p.end, p.end, start + remaining);
    if (end - start < MIN_PIECE_SECONDS) continue;
    // Começo e fim nas bordas das palavras (nunca no meio de uma palavra).
    const snapped = snapToWords({ start, end }, sortedWords, remaining);
    const piece = { start: snapped.start, end: Math.min(asset.duration || snapped.end, snapped.end) };
    if (piece.end - piece.start < MIN_PIECE_SECONDS) continue;
    pieces.push(piece);
    remaining -= piece.end - piece.start;
  }
  const total = pieces.reduce((sum, p) => sum + p.end - p.start, 0);
  return total >= 1 ? { title: cut.title, pieces } : null;
}

function prepareCuts(asset: MediaAsset, cuts: SuggestedCut[], sortedWords: Word[], speech?: TimeRange[], silences: Silence[] = []): PreparedCut[] {
  const sortedSilences = [...silences].filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start).sort((a, b) => a.start - b.start);
  return cuts
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end))
    .map((c) => prepareCut(asset, c, sortedWords, speech, sortedSilences))
    .filter((c): c is PreparedCut => c !== null);
}

/**
 * "Mais cortes": acrescenta timelines de corte ao projeto ABERTO (antes do "Vídeo completo"),
 * continuando a numeração. O timeline aberto continua o mesmo.
 */
export function appendCutsToProject(project: Project, { asset, cuts, words, speech, silences }: {
  asset: MediaAsset;
  cuts: SuggestedCut[];
  words: Word[];
  speech?: TimeRange[];
  /** Pausas reais do áudio: as bordas encostam nelas. */
  silences?: Silence[];
}): { project: Project; added: number } {
  const valid = prepareCuts(asset, cuts, sortWords(words), speech, silences);
  if (!valid.length) return { project, added: 0 };
  const { project: next, ids } = insertCuts(project, asset, valid, words);
  return { project: next, added: ids.length };
}

/**
 * Acrescenta cortes já preparados como timelines novos, antes do "Vídeo completo", continuando a
 * numeração ("Corte N — título"), com a legenda bruta. O timeline aberto continua o mesmo.
 * Usado pelo "Mais cortes" (IA) e pelo corte manual (Entrada/Saída no vídeo completo).
 */
export function insertCuts(project: Project, asset: MediaAsset, cuts: PreparedCut[], words: Word[]): { project: Project; ids: string[] } {
  if (!cuts.length) return { project, ids: [] };
  const active = project.activeTimeline;
  const current: ProjectTimeline = {
    id: active?.id ?? id(), name: active?.name ?? "Timeline", index: active?.index ?? 0,
    width: project.width, height: project.height, fps: project.fps, background: project.background,
    tracks: project.tracks, clips: project.clips,
  };
  const all = [current, ...(project.otherTimelines ?? [])].sort((a, b) => a.index - b.index);
  const full = all.filter((t) => t.name === FULL_VIDEO_TIMELINE_NAME);
  const rest = all.filter((t) => t.name !== FULL_VIDEO_TIMELINE_NAME);
  const style = RAW_CAPTION_STYLE;
  const fresh = cuts.map((cut, i) => cutTimeline(asset, cut, rest.length + i, words, style));
  const order = [...rest, ...fresh, ...full].map((t, index) => ({ ...t, index }));
  const activeNow = order.find((t) => t.id === current.id)!;
  const hasAsset = project.assets.some((a) => a.id === asset.id);
  return {
    ids: fresh.map((t) => t.id),
    project: {
      ...project,
      assets: hasAsset ? project.assets : [...project.assets, asset],
      activeTimeline: { id: activeNow.id, name: activeNow.name, index: activeNow.index },
      otherTimelines: order.filter((t) => t.id !== current.id),
    },
  };
}

/**
 * "Já tenho o corte": projeto 9:16 com UM timeline — o vídeo inteiro (preenchendo a tela) e a
 * legenda simples. Fica como um corte comum: Legenda, Edição e Publicar funcionam nele.
 */
export function buildSingleCutProject({ asset, words, projectName }: {
  asset: MediaAsset;
  words: Word[];
  projectName: string;
}): Project {
  const sortedWords = sortWords(words);
  const end = asset.duration || sortedWords.reduce((e, w) => Math.max(e, w.end), 0);
  if (!(end > 0)) throw new Error("Duração do vídeo desconhecida.");
  const title = projectName.trim().slice(0, 200) || asset.name;
  const timeline = cutTimeline(asset, { title, pieces: [{ start: 0, end }] }, 0, sortedWords, RAW_CAPTION_STYLE);
  const now = new Date().toISOString();
  return {
    version: 1,
    id: id(),
    name: title,
    width: timeline.width,
    height: timeline.height,
    fps: timeline.fps,
    background: timeline.background,
    tracks: timeline.tracks,
    clips: timeline.clips,
    assets: [asset],
    activeTimeline: { id: timeline.id, name: timeline.name, index: timeline.index },
    otherTimelines: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * @param asset o vídeo baixado, já importado (MediaAsset do ReaCut)
 * @param cuts trechos escolhidos pela IA (segundos no vídeo original)
 * @param words palavras da transcrição com tempo (segundos no vídeo original)
 */
export function buildCutsProject({ asset, cuts, words, speech, silences, videoType, projectName }: {
  asset: MediaAsset;
  cuts: SuggestedCut[];
  words: Word[];
  /** Momentos de fala (sem louvor/avisos). Sem isso, usa o vídeo inteiro. */
  speech?: TimeRange[];
  /** Pausas reais do áudio: as bordas encostam nelas (sem decepar palavra). */
  silences?: Silence[];
  videoType: VideoType;
  projectName: string;
}): Project {
  const sortedWords = sortWords(words);
  const valid = prepareCuts(asset, cuts, sortedWords, speech, silences);
  if (!valid.length) throw new Error("Nenhum corte válido para montar o projeto.");

  // Legenda bruta (sem animação/layout): o estilo é escolhido depois. O tipo só guia a IA.
  const style = RAW_CAPTION_STYLE;
  void videoType;
  const cutTimelines = valid.map((cut, i) => cutTimeline(asset, cut, i, words, style));
  // Por último, o vídeo inteiro: para quem quiser fazer cortes manuais além dos automáticos.
  const [first, ...others] = [...cutTimelines, fullVideoTimeline(asset, cutTimelines.length, sortedWords, style, speech)];
  const now = new Date().toISOString();
  return {
    version: 1,
    id: id(),
    name: projectName.trim().slice(0, 200) || "Cortes",
    width: first.width,
    height: first.height,
    fps: first.fps,
    background: first.background,
    tracks: first.tracks,
    clips: first.clips,
    assets: [asset],
    activeTimeline: { id: first.id, name: first.name, index: first.index },
    otherTimelines: others,
    createdAt: now,
    updatedAt: now,
  };
}
