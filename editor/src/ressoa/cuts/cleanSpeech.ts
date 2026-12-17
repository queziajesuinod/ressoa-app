import { id, snapToFrame } from "../../core/model";
import { timelineContent } from "../../core/projectTimelines";
import type { Clip, MediaAsset, Project, TimelineContent } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "./buildCutsProject";
import { hideJoins } from "./joins";

// RESSOA (Fase 8): LIMPEZA DA FALA para reflexão e tutorial — tira os respiros, as muletas ("ahn",
// "hum", o "é" de hesitação), as repetições coladas ("eu fui, eu fui lá") e as frases refeitas (a
// pessoa erra, para e diz de novo: fica a segunda). Ideias estudadas no apara_pausas/clean_edl da
// fabrica (os limiares e as regras); o código é nosso. A legenda continua alinhada porque ela é
// tirada dos trechos que ficam no timeline.

export interface CleanWord {
  word: string;
  /** Segundos no vídeo original. */
  start: number;
  end: number;
}

export interface Range {
  start: number;
  end: number;
}

export type CleanPace = "natural" | "dinamico";

export interface CleanOptions {
  pace: CleanPace;
  /** "ahn", "hum", "né" solto, o "é" de hesitação. */
  fillers: boolean;
  /** Palavras repetidas logo em seguida ("eu fui, eu fui lá"): fica a última. */
  repeats: boolean;
  /** Frase refeita com outras palavras depois de uma pausa: fica a segunda. */
  retakes: boolean;
}

export const DEFAULT_CLEAN: CleanOptions = { pace: "natural", fillers: true, repeats: true, retakes: true };

/**
 * Ritmo: `keep` = quanto de pausa fica entre duas frases (o resto sai); `padIn`/`padOut` = folga
 * antes da primeira e depois da última palavra (protege o "s"/"t" do fim que o transcritor corta).
 */
export const PACES: Record<CleanPace, { keep: number; padIn: number; padOut: number }> = {
  natural: { keep: 0.5, padIn: 0.1, padOut: 0.16 },
  dinamico: { keep: 0.18, padIn: 0.05, padOut: 0.09 },
};
/** Folga junto de uma palavra que SAIU (pequena: senão a palavra cortada volta). */
const CUT_PAD = 0.02;

export type RemovalKind = "muleta" | "repeticao" | "retomada";

export interface Removal {
  id: string;
  kind: RemovalKind;
  start: number;
  end: number;
  text: string;
  /** Índices das palavras (na lista ordenada por início) que saem. */
  words: number[];
}

// ---- Muletas -------------------------------------------------------------------------------

const plain = (w: string) => w.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]/gu, "");
/** Sons de hesitação: saem sempre (os ambíguos só esticados e isolados). */
const HESITATIONS = new Set(["hum", "hmm", "hm", "humm", "a", "ah", "ahn", "ehm", "eh", "uh", "uhm", "um"].map(plain));
/** Muletas que podem ser palavra de verdade: só saem com silêncio depois. */
const SOFT_FILLERS = new Set(["ne", "viu"].map(plain));
/** "a", "ah", "um" são artigo/interjeição comuns: só contam como hesitação se esticados e isolados. */
const AMBIGUOUS = new Set(["a", "ah", "um"]);
const FILLER_SILENCE = 0.18;

function gapBefore(words: CleanWord[], i: number): number {
  return i > 0 ? words[i].start - words[i - 1].end : Infinity;
}
function gapAfter(words: CleanWord[], i: number): number {
  return i + 1 < words.length ? words[i + 1].start - words[i].end : Infinity;
}

/** A palavra `i` é muleta (hesitação), não fala? */
export function isFiller(words: CleanWord[], i: number): boolean {
  const raw = words[i].word.trim();
  const p = plain(raw);
  if (!p) return false;
  const dur = words[i].end - words[i].start;
  const trailing = /(\.\.\.|…)$/.test(raw);
  if (HESITATIONS.has(p)) {
    if (AMBIGUOUS.has(p)) return (dur >= 0.3 || trailing) && gapBefore(words, i) >= 0.12 && gapAfter(words, i) >= 0.12;
    return true;
  }
  if (SOFT_FILLERS.has(p)) return gapAfter(words, i) >= FILLER_SILENCE || /[?,.]$/.test(raw);
  // "é" de hesitação (o verbo fica): reticências, ou esticado e seguido de pausa, ou ilhado entre pausas.
  if (p === "e" && raw.toLowerCase().startsWith("é")) {
    return trailing
      || (dur >= 0.3 && gapAfter(words, i) >= 0.25)
      || (gapAfter(words, i) >= 0.4 && gapBefore(words, i) >= FILLER_SILENCE);
  }
  return false;
}

// ---- Repetições coladas -------------------------------------------------------------------------

/** Palavras que se repete de propósito ("muito, muito"). */
const EMPHATIC = new Set(["muito", "bem", "mais", "nunca", "sempre", "nao", "sim", "ja", "cada", "tao", "nada", "todo", "toda"].map(plain));
const sentenceEnd = (w: string) => /[.!?…]$/.test(w.trim());
/** Vírgula/ponto e vírgula/dois-pontos: o transcritor marca assim a repetição de propósito. */
const clauseEnd = (w: string) => /[,;:]$/.test(w.trim());
const range = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);

function occurrences(tokens: string[], gram: string[], at: number): number {
  const key = gram.join(" ");
  let n = 0;
  for (let j = Math.max(0, at - 14); j <= Math.min(tokens.length - gram.length, at + 14); j += 1) {
    if (tokens.slice(j, j + gram.length).join(" ") === key) n += 1;
  }
  return n;
}

/**
 * Repetições logo em seguida: um trecho de 5, 4, 3 ou 2 palavras dito duas vezes seguidas — sai a
 * PRIMEIRA vez. Curtas (até 3) só se a segunda começa até 1,2 s depois da primeira; longas só com
 * pausa ≤ 0,8 s entre elas e sem começar frase nova. Se o trecho aparece 3+ vezes perto, é de
 * propósito (anáfora): fica. Uma palavra repetida colada ("esse esse") também sai.
 */
export function findRepeats(words: CleanWord[], skip: Set<number> = new Set()): Removal[] {
  const t = words.map((w) => plain(w.word));
  const out: Removal[] = [];
  const taken = new Set(skip);
  let i = 0;
  while (i < words.length) {
    let found = 0;
    let anaphora = 0;
    for (const m of [5, 4, 3, 2]) {
      if (i + 2 * m > words.length) continue;
      const a = t.slice(i, i + m);
      const b = t.slice(i + m, i + 2 * m);
      if (a.some((x) => !x) || a.join(" ") !== b.join(" ")) continue;
      if (range(i, 2 * m).some((k) => taken.has(k))) continue;
      if (occurrences(t, a, i) >= 3) {
        // De propósito: pula a sequência inteira (senão um pedaço deslocado dela parece repetição).
        let runs = 1;
        while (i + (runs + 1) * m <= words.length && t.slice(i + runs * m, i + (runs + 1) * m).join(" ") === a.join(" ")) runs += 1;
        anaphora = runs * m;
        break;
      }
      if (m <= 3 && words[i + m].start - words[i].start > 1.2) continue;
      if (m >= 4 && (words[i + m].start - words[i + m - 1].end > 0.8 || sentenceEnd(words[i + m - 1].word))) continue;
      // Ênfase ("tão salgadas, tão salgadas"): a 1ª vez termina em vírgula — é de propósito, fica.
      if (clauseEnd(words[i + m - 1].word)) continue;
      found = m;
      break;
    }
    if (anaphora) {
      i += anaphora;
      continue;
    }
    if (found) {
      out.push(removal("repeticao", words, range(i, found)));
      range(i, found).forEach((k) => taken.add(k));
      i += found;
      continue;
    }
    // Uma palavra só: "esse esse", "eu eu".
    if (i + 1 < words.length && t[i] && t[i] === t[i + 1] && !EMPHATIC.has(t[i]) && !taken.has(i) && !taken.has(i + 1)
      && words[i + 1].start - words[i].end <= 0.8 && !sentenceEnd(words[i].word) && !clauseEnd(words[i].word)) {
      out.push(removal("repeticao", words, [i]));
      taken.add(i);
    }
    i += 1;
  }
  return out;
}

// ---- Frases refeitas ------------------------------------------------------------------------------

const RETAKE_PAUSE = 0.45;
const RETAKE_MIN_WORDS = 4;
const RETAKE_MAX_WORDS = 30;
const RETAKE_CONTAINMENT = 0.7;

/**
 * Frase refeita: a fala é dividida nas pausas (≥ 0,45 s); se uma frase e a seguinte dividem quase
 * todas as palavras (≥ 70% da menor — pega o "começo errado" que é o início da frase certa), a
 * primeira sai e fica a segunda.
 */
export function findRetakes(words: CleanWord[], skip: Set<number> = new Set()): Removal[] {
  const phrases: number[][] = [];
  let current: number[] = [];
  words.forEach((_, i) => {
    if (current.length && words[i].start - words[i - 1].end >= RETAKE_PAUSE) {
      phrases.push(current);
      current = [];
    }
    current.push(i);
  });
  if (current.length) phrases.push(current);
  const out: Removal[] = [];
  const bag = (p: number[]) => new Set(p.filter((i) => !skip.has(i)).map((i) => plain(words[i].word)).filter(Boolean));
  for (let k = 0; k + 1 < phrases.length; k += 1) {
    const a = phrases[k].filter((i) => !skip.has(i));
    if (!a.length || a.length > RETAKE_MAX_WORDS) continue;
    const A = bag(phrases[k]);
    const B = bag(phrases[k + 1]);
    if (A.size < RETAKE_MIN_WORDS || B.size < RETAKE_MIN_WORDS) continue;
    const common = [...A].filter((x) => B.has(x)).length;
    if (common / Math.min(A.size, B.size) < RETAKE_CONTAINMENT) continue;
    // Paralelismo ("já tive vontade de PARAR, já tive vontade de DESISTIR") não é erro: quem refaz
    // a frase diz de novo até onde tinha parado — a última palavra da tentativa volta na segunda.
    const lastWord = plain(words[a[a.length - 1]].word);
    if (!B.has(lastWord)) continue;
    out.push(removal("retomada", words, a));
  }
  return out;
}

function removal(kind: RemovalKind, words: CleanWord[], idx: number[]): Removal {
  const first = words[idx[0]];
  const last = words[idx[idx.length - 1]];
  return { id: `${kind}-${first.start.toFixed(2)}`, kind, start: first.start, end: last.end, text: idx.map((i) => words[i].word.trim()).join(" "), words: idx };
}

/** Tudo que a limpeza tiraria, na ordem da fala (as palavras devem vir ordenadas por início). */
export function findRemovals(words: CleanWord[], options: CleanOptions): Removal[] {
  const out: Removal[] = [];
  const taken = new Set<number>();
  if (options.fillers) {
    words.forEach((_, i) => {
      if (isFiller(words, i)) {
        out.push(removal("muleta", words, [i]));
        taken.add(i);
      }
    });
  }
  if (options.repeats) for (const r of findRepeats(words, taken)) { out.push(r); r.words.forEach((i) => taken.add(i)); }
  if (options.retakes) for (const r of findRetakes(words, taken)) { out.push(r); r.words.forEach((i) => taken.add(i)); }
  return out.sort((a, b) => a.start - b.start);
}

// ---- Trechos que ficam ------------------------------------------------------------------------------

/**
 * Trechos do vídeo (tempo original) que ficam dentro de `within`: as palavras que não saíram,
 * juntas enquanto a pausa entre elas é curta. Numa pausa longa ficam `keep` segundos (metade de
 * cada lado, nunca mais que 45% da pausa); junto de palavra cortada, só uma folguinha.
 */
export function keptSegments(words: CleanWord[], removed: Set<number>, within: Range, pace: CleanPace): Range[] {
  const p = PACES[pace];
  const idx = words.map((_, i) => i).filter((i) => words[i].start >= within.start - 0.02 && words[i].start < within.end);
  const kept = idx.filter((i) => !removed.has(i));
  if (!kept.length) return [];
  type Group = { first: number; last: number; cutBefore: number | null; cutAfter: number | null };
  const groups: Group[] = [];
  const removedBetween = (a: number, b: number) => idx.filter((j) => j > a && j < b && removed.has(j));
  for (const i of kept) {
    const g = groups[groups.length - 1];
    const cut = g ? removedBetween(g.last, i) : [];
    if (g && !cut.length && words[i].start - words[g.last].end <= p.keep) {
      g.last = i;
      continue;
    }
    if (g && cut.length) g.cutAfter = cut[0];
    groups.push({ first: i, last: i, cutBefore: cut.length ? cut[cut.length - 1] : null, cutAfter: null });
  }
  // Palavras cortadas no começo/fim do trecho também encostam com folga pequena.
  const head = idx.filter((j) => j < groups[0].first && removed.has(j));
  if (head.length) groups[0].cutBefore = head[head.length - 1];
  const lastGroup = groups[groups.length - 1];
  const tailCut = idx.find((j) => j > lastGroup.last && removed.has(j));
  if (tailCut !== undefined) lastGroup.cutAfter = tailCut;

  const out: Range[] = groups.map((g, k) => {
    const prev = groups[k - 1];
    const next = groups[k + 1];
    const w0 = words[g.first];
    const w1 = words[g.last];
    // Antes: palavra cortada → folguinha até ela; pausa → metade do respiro (≤ 45% da pausa).
    let lead = p.padIn;
    if (g.cutBefore !== null) lead = Math.min(p.padIn, Math.max(CUT_PAD, (w0.start - words[g.cutBefore].end) * 0.8));
    else if (prev) lead = Math.min(Math.max(p.padIn, p.keep / 2), 0.45 * (w0.start - words[prev.last].end));
    let tail = p.padOut;
    if (g.cutAfter !== null) tail = Math.min(p.padOut, Math.max(CUT_PAD, (words[g.cutAfter].start - w1.end) * 0.8));
    else if (next) tail = Math.min(Math.max(p.padOut, p.keep / 2), 0.45 * (words[next.first].start - w1.end));
    return { start: Math.max(within.start, w0.start - Math.max(0, lead)), end: Math.min(within.end, w1.end + Math.max(0, tail)) };
  });
  // Junta o que encostou (folgas que se tocaram) e descarta pedaços vazios.
  const merged: Range[] = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r.start - last.end < 0.04) last.end = Math.max(last.end, r.end);
    else if (r.end - r.start > 0.04) merged.push({ ...r });
  }
  return merged;
}

// ---- Aplicar ao timeline ------------------------------------------------------------------------------

/** Faixas presas ao tempo antigo e refeitas pela Edição: somem na limpeza (aplicar a Edição de novo). */
const RETIMED_TRACKS = new Set(["Transições", "Efeitos sonoros"]);

export interface CleanResult {
  content: TimelineContent;
  /** Segundos tirados. */
  removedSeconds: number;
  before: number;
  after: number;
  pieces: number;
}

/**
 * Troca os trechos de vídeo de `asset` pelos trechos limpos (em sequência, sem buracos) e esconde
 * as emendas (som sem estalo, enquadramento que assenta). Legenda e Edição são refeitas depois —
 * a legenda sai dos trechos que ficaram, então continua alinhada.
 */
export function cleanContent(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id">,
  words: CleanWord[],
  removed: Set<number>,
  pace: CleanPace,
): CleanResult {
  const fps = content.fps;
  const isVideo = (c: Clip) => c.assetId === asset.id && !c.text;
  const videos = content.clips.filter(isVideo).sort((a, b) => a.start - b.start);
  if (!videos.length) return { content, removedSeconds: 0, before: 0, after: 0, pieces: 0 };
  const before = videos.reduce((s, c) => s + c.duration, 0);
  let cursor = videos[0].start;
  const rebuilt: Clip[] = [];
  for (const v of videos) {
    const speed = v.speed > 0 ? v.speed : 1;
    const within = { start: v.sourceIn, end: v.sourceIn + v.duration * speed };
    for (const seg of keptSegments(words, removed, within, pace)) {
      const duration = snapToFrame((seg.end - seg.start) / speed, fps);
      if (duration < 2 / fps) continue;
      rebuilt.push({
        ...v,
        id: id(),
        start: snapToFrame(cursor, fps),
        sourceIn: seg.start,
        duration,
        keyframes: [],
        fadeIn: 0, fadeOut: 0, audioFadeIn: 0, audioFadeOut: 0,
        videoFadeWindow: undefined, audioFadeWindow: undefined,
      });
      cursor += duration;
    }
  }
  if (!rebuilt.length) return { content, removedSeconds: 0, before, after: before, pieces: 0 };
  const after = rebuilt.reduce((s, c) => s + c.duration, 0);
  const end = rebuilt[0].start + after;
  const dropTracks = new Set(content.tracks.filter((t) => RETIMED_TRACKS.has(t.name)).map((t) => t.id));
  const others = content.clips
    .filter((c) => !isVideo(c) && !dropTracks.has(c.trackId))
    .filter((c) => c.start < end - 1 / fps)
    .map((c) => (c.start + c.duration > end ? { ...c, duration: snapToFrame(end - c.start, fps) } : c));
  const clips = hideJoins(rebuilt, fps, { zoom: true });
  return {
    content: { ...content, clips: [...clips, ...others] },
    removedSeconds: Math.round((before - after) * 10) / 10,
    before,
    after,
    pieces: rebuilt.length,
  };
}

export interface CleanProjectResult {
  project: Project;
  timelines: number;
  removedSeconds: number;
  removals: number;
  skipped: string[];
}

/**
 * Limpa o timeline aberto ("atual") ou todos os cortes. `excluded`: ids de remoções que a pessoa
 * desmarcou na lista (ficam no vídeo). O vídeo completo de 2 h fica como está.
 */
export function cleanProject(project: Project, input: {
  asset: Pick<MediaAsset, "id">;
  transcript: CleanWord[];
  options: CleanOptions;
  excluded?: Set<string>;
  scope: "atual" | "cortes";
}): CleanProjectResult {
  const { asset, transcript, options, excluded = new Set(), scope } = input;
  let timelines = 0;
  let removedSeconds = 0;
  let removals = 0;
  const skipped: string[] = [];
  const run = (name: string, content: TimelineContent): TimelineContent | null => {
    if (name === FULL_VIDEO_TIMELINE_NAME || !content.clips.some((c) => c.assetId === asset.id && !c.text)) {
      skipped.push(name);
      return null;
    }
    const words = wordsInClips(content, asset, transcript);
    const chosen = findRemovals(words, options).filter((r) => !excluded.has(r.id));
    const result = cleanContent(content, asset, words, new Set(chosen.flatMap((r) => r.words)), options.pace);
    if (!result.pieces) return null;
    timelines += 1;
    removedSeconds += result.removedSeconds;
    removals += chosen.length;
    return result.content;
  };
  const root = run(project.activeTimeline?.name ?? "", timelineContent(project));
  const others = (project.otherTimelines ?? []).map((t) => {
    if (scope !== "cortes") return t;
    const content = run(t.name, timelineContent(t));
    return content ? { ...t, ...content } : t;
  });
  return {
    project: { ...project, ...(root ?? {}), otherTimelines: others },
    timelines, removedSeconds: Math.round(removedSeconds * 10) / 10, removals, skipped,
  };
}

/** Palavras do vídeo nos trechos de um timeline (tempo original), ordenadas — base da análise. */
export function wordsInClips(content: Pick<TimelineContent, "clips">, asset: Pick<MediaAsset, "id">, transcript: CleanWord[]): CleanWord[] {
  const ranges = content.clips.filter((c) => c.assetId === asset.id && !c.text)
    .map((c) => ({ start: c.sourceIn, end: c.sourceIn + c.duration * (c.speed > 0 ? c.speed : 1) }));
  return [...transcript]
    .filter((w) => ranges.some((r) => w.start >= r.start - 0.02 && w.start < r.end))
    .sort((a, b) => a.start - b.start);
}
