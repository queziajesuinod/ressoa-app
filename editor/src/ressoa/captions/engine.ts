import { DEFAULT_TEXT } from "../../core/defaults";
import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import type { Clip, Keyframe, MediaAsset, TextStyle, TimelineContent, Track } from "../../core/types";
import type { CaptionTemplate } from "./templates";

// RESSOA (Fase 5): motor da legenda estilizada. Cada palavra vira um texto próprio (fonte, tamanho,
// posição e animação dela) — assim o preview e a exportação do editor desenham sem renderer novo.
// Regras de bloco vindas da motion-vox/fabrica: pausa fecha bloco, ligação não fica sozinha,
// destaque pode ficar sozinho, blocos nunca se sobrepõem.

export interface CaptionWord {
  word: string;
  /** Segundos no TIMELINE. */
  start: number;
  end: number;
  /** Identidade da palavra na transcrição (tempo no vídeo original), para destaques e correções. */
  key: string;
}

export type WordRole = "ligacao" | "normal" | "destaque";

export interface CaptionBlockWord extends CaptionWord {
  role: WordRole;
}

export interface StyledBlock {
  words: CaptionBlockWord[];
  start: number;
  end: number;
}

export interface PlacedWord {
  text: string;
  role: WordRole;
  /** Centro da palavra relativo ao centro do quadro (como o transform do editor; +y = para baixo). */
  x: number;
  y: number;
  style: Omit<TextStyle, "text">;
  start: number;
  end: number;
  /** Quando a palavra é falada (karaokê acende aqui). */
  spokenAt: number;
}

export type Measure = (text: string, style: Omit<TextStyle, "text">) => number;

export const CAPTION_TRACK_NAME = "Legenda";
/** Acima disso (ex.: vídeo completo de 2 h) a legenda estilizada pesaria demais: fica a simples. */
export const MAX_STYLED_WORDS = 3000;

// Palavras de ligação em português (artigos, preposições, conjunções curtas).
const CONNECTORS = new Set([
  "o", "a", "os", "as", "um", "uma", "uns", "umas", "e", "ou", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
  "num", "numa", "ao", "aos", "à", "às", "pra", "pro", "pras", "pros", "para", "por", "pelo", "pela", "pelos", "pelas",
  "com", "que", "se", "lhe", "me", "te", "vos", "mas", "nem", "é",
]);
const SAFE = { top: 140, bottom: 260, side: 96 };
const MIN_BLOCK = 0.3;
const CLOSE_PAD = 0.25;

const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const wordKey = (sourceStart: number) => sourceStart.toFixed(2);

export function isConnector(word: string): boolean {
  return CONNECTORS.has(bare(word));
}

/** Escolha automática de destaques: palavras longas de conteúdo, bem espaçadas no tempo. */
export function autoEmphasis(words: CaptionWord[], count: number, minGapSeconds = 6): Set<string> {
  if (count <= 0) return new Set();
  const candidates = words
    .map((w, i) => ({
      w,
      score: bare(w.word).length + (/[.!?…]$/.test(w.word) ? 2 : 0) + (words[i + 1] && words[i + 1].start - w.end > 0.4 ? 2 : 0),
    }))
    .filter(({ w }) => bare(w.word).length >= 5 && !isConnector(w.word))
    .sort((a, b) => b.score - a.score || a.w.start - b.w.start);
  const chosen: CaptionWord[] = [];
  for (const { w } of candidates) {
    if (chosen.length >= count) break;
    if (chosen.every((c) => Math.abs(c.start - w.start) >= minGapSeconds)) chosen.push(w);
  }
  return new Set(chosen.map((w) => w.key));
}

function applyCase(text: string, c: CaptionTemplate["textCase"]): string {
  if (c === "minusculas") return text.toLocaleLowerCase("pt-BR");
  if (c === "maiusculas") return text.toLocaleUpperCase("pt-BR");
  return text;
}

/** Agrupa as palavras em blocos (o que fica junto na tela). */
export function groupBlocks(words: CaptionWord[], template: CaptionTemplate, emphasis: Set<string>): StyledBlock[] {
  const g = template.grouping;
  const sorted = [...words].filter((w) => w.word.trim()).sort((a, b) => a.start - b.start);
  const raw: CaptionBlockWord[][] = [];
  let current: CaptionBlockWord[] = [];
  const content = () => current.filter((w) => w.role !== "ligacao").length;
  const flush = () => {
    if (current.length) raw.push(current);
    current = [];
  };
  for (const w of sorted) {
    const role: WordRole = emphasis.has(w.key) ? "destaque" : isConnector(w.word) ? "ligacao" : "normal";
    const last = current[current.length - 1];
    const tooLong = current.length > 0 && w.end - current[0].start > g.maxSeconds;
    const pause = last ? w.start - last.end > g.pauseSeconds : false;
    const full = role !== "ligacao" && content() >= g.maxWords;
    if (pause || tooLong || full || (g.emphasisAlone && role === "destaque")) flush();
    current.push({ ...w, role });
    if (/[.!?…;:,]$/.test(w.word.trim()) || (g.emphasisAlone && role === "destaque")) flush();
  }
  flush();
  // Bloco só de palavras de ligação junta com o seguinte (ou o anterior, no fim).
  const merged: CaptionBlockWord[][] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw[i];
    if (b.every((w) => w.role === "ligacao")) {
      if (raw[i + 1]) {
        raw[i + 1] = [...b, ...raw[i + 1]];
        continue;
      }
      if (merged.length) {
        merged[merged.length - 1] = [...merged[merged.length - 1], ...b];
        continue;
      }
    }
    merged.push(b);
  }
  const blocks = merged.map((b, i) => {
    const next = merged[i + 1];
    const lastEnd = b[b.length - 1].end;
    const gapToNext = next ? next[0].start - lastEnd : Infinity;
    // Encosta no próximo quando a pausa é curta; senão some um pouco depois da última palavra.
    let end = next && gapToNext <= g.pauseSeconds ? next[0].start : lastEnd + CLOSE_PAD;
    if (next) end = Math.min(end, next[0].start);
    return { words: b, start: b[0].start, end: Math.max(end, b[0].start + MIN_BLOCK) };
  });
  // Nunca se sobrepõem.
  return blocks
    .map((block, i) => (blocks[i + 1] ? { ...block, end: Math.min(block.end, blocks[i + 1].start) } : block))
    .filter((block) => block.end > block.start);
}

function styleFor(role: WordRole, template: CaptionTemplate): Omit<TextStyle, "text"> {
  const f = role === "destaque" ? template.fonts.emphasis : template.fonts.base;
  const scale = role === "destaque" ? template.sizes.emphasisScale : role === "ligacao" ? template.sizes.connectorScale : 1;
  return {
    ...DEFAULT_TEXT,
    fontSize: Math.round(template.sizes.body * scale),
    fontFamily: f.family,
    color: f.color,
    background: template.box ?? "transparent",
    align: "center",
    bold: f.weight >= 600,
    weight: f.weight,
    italic: f.italic,
    stroke: template.stroke.color,
    strokeWidth: template.stroke.width,
    letterSpacing: template.letterSpacing,
    shadow: template.shadow ?? undefined,
  };
}

/** Linhas do bloco: "empilhado" = cada palavra de conteúdo numa linha (ligação vai junto da seguinte). */
function linesOf(
  block: StyledBlock,
  template: CaptionTemplate,
  maxWidth: number,
  widthOf: (w: CaptionBlockWord) => number,
  space: number,
): CaptionBlockWord[][] {
  const lines: CaptionBlockWord[][] = [];
  let line: CaptionBlockWord[] = [];
  const lineWidth = (l: CaptionBlockWord[]) => l.reduce((s, w) => s + widthOf(w), 0) + space * Math.max(0, l.length - 1);
  for (const w of block.words) {
    const stacked = template.layout !== "linha" && line.some((x) => x.role !== "ligacao");
    if (line.length > 0 && (stacked || lineWidth([...line, w]) > maxWidth)) {
      lines.push(line);
      line = [];
    }
    line.push(w);
  }
  if (line.length) lines.push(line);
  return lines;
}

/** Posição de cada palavra do bloco (centro do bloco em positionY, dentro da zona segura do Reels). */
export function layoutBlock(
  block: StyledBlock,
  template: CaptionTemplate,
  canvas: { width: number; height: number },
  measure: Measure,
): PlacedWord[] {
  const styles = new Map(block.words.map((w) => [w, styleFor(w.role, template)] as const));
  const text = (w: CaptionBlockWord) => applyCase(w.word.trim(), template.textCase);
  const widthOf = (w: CaptionBlockWord) => measure(text(w), styles.get(w)!);
  const space = template.sizes.body * 0.26;
  const maxWidth = Math.min(template.maxLineWidth * canvas.width, canvas.width - SAFE.side * 2);
  const lines = linesOf(block, template, maxWidth, widthOf, space);
  const tight = template.layout === "empilhado" ? 0.92 : template.layout === "espalhado" ? 1.25 : 1.12;
  const heights = lines.map((l) => Math.max(...l.map((w) => styles.get(w)!.fontSize)) * tight);
  const total = heights.reduce((a, b) => a + b, 0);
  // Folga para a sombra/descendentes não encostarem na borda da zona segura.
  const pad = template.sizes.body * 0.12;
  let top = template.positionY * canvas.height - total / 2;
  top = Math.max(SAFE.top + pad, Math.min(top, canvas.height - SAFE.bottom - total - pad));
  const placed: PlacedWord[] = [];
  lines.forEach((line, li) => {
    const lineH = heights[li];
    const maxSize = Math.max(...line.map((w) => styles.get(w)!.fontSize));
    const widths = line.map(widthOf);
    const lineW = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
    // Espalhado: linhas alternam entre a coluna da esquerda e a da direita.
    const column = template.layout === "espalhado" ? (li % 2 === 0 ? -1 : 1) * canvas.width * 0.2 : 0;
    let x = canvas.width / 2 + column - lineW / 2;
    x = Math.max(SAFE.side, Math.min(x, canvas.width - SAFE.side - lineW));
    // Palavras de tamanhos diferentes na mesma linha alinham pela base (como nas referências).
    const baseline = top + lineH / 2 + maxSize * 0.34;
    line.forEach((w, wi) => {
      const style = styles.get(w)!;
      const cx = x + widths[wi] / 2;
      const cy = baseline - style.fontSize * 0.34;
      placed.push({
        text: text(w),
        role: w.role,
        x: Math.round(cx - canvas.width / 2),
        y: Math.round(cy - canvas.height / 2),
        style,
        start: template.animation.reveal === "palavra" ? Math.max(block.start, w.start) : block.start,
        end: block.end,
        spokenAt: Math.max(block.start, w.start),
      });
      x += widths[wi] + space;
    });
    top += lineH;
  });
  return placed;
}

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"] = "easeOut"): Keyframe => ({
  id: id(), time, property, value, easing,
});

/** Quadros-chave da entrada/saída (tempo relativo ao início do texto). */
export function entranceKeyframes(template: CaptionTemplate, duration: number, baseY: number, opacity = 1): Keyframe[] {
  const a = template.animation;
  const d = Math.min(a.duration, duration * 0.5);
  const out: Keyframe[] = [];
  if (d > 0 && a.entrance !== "corte") {
    out.push(kf(0, "opacity", 0), kf(a.entrance === "pop" ? d * 0.5 : d, "opacity", opacity));
    if (a.entrance === "desfoque") out.push(kf(0, "scale", 1.14), kf(d, "scale", 1));
    if (a.entrance === "pop") out.push(kf(0, "scale", 0.6), kf(d * 0.65, "scale", 1.08), kf(d, "scale", 1, "easeInOut"));
    if (a.entrance === "sobe") out.push(kf(0, "y", baseY + 36), kf(d, "y", baseY));
  }
  if (a.exit === "fade" && duration > d + 0.2) out.push(kf(duration - 0.12, "opacity", opacity, "linear"), kf(duration, "opacity", 0, "linear"));
  return out.sort((x, y) => x.time - y.time);
}

/** Textos (clips) da legenda estilizada para as palavras dadas (tempos do timeline). */
export function styledCaptionClips(
  trackId: string,
  words: CaptionWord[],
  template: CaptionTemplate,
  emphasis: Set<string>,
  measure: Measure,
  canvas: { width: number; height: number; fps: number },
): Clip[] {
  const clips: Clip[] = [];
  for (const block of groupBlocks(words, template, emphasis)) {
    for (const p of layoutBlock(block, template, canvas, measure)) {
      const start = snapToFrame(p.start, canvas.fps);
      const end = snapToFrame(p.end, canvas.fps);
      if (end - start < 1 / canvas.fps) continue;
      const make = (from: number, to: number, opacity: number, animated: boolean): Clip => {
        const base = createClip(undefined, trackId, from, canvas.fps);
        const duration = snapToFrame(to - from, canvas.fps);
        return {
          ...base,
          name: p.text.slice(0, 60),
          duration,
          text: { ...p.style, text: p.text },
          transform: { ...base.transform, x: p.x, y: p.y, opacity },
          keyframes: animated ? entranceKeyframes(template, duration, p.y, opacity) : [],
        };
      };
      // Karaokê: apagada até ser falada, acesa depois (dois textos, sem renderer novo).
      const lightAt = snapToFrame(p.spokenAt, canvas.fps);
      if (template.animation.karaoke && lightAt - start >= 1 / canvas.fps && end - lightAt >= 1 / canvas.fps) {
        clips.push(make(start, lightAt, template.animation.dimOpacity, true), make(lightAt, end, 1, false));
      } else clips.push(make(start, end, 1, true));
    }
  }
  return clips;
}

/** Edições da pessoa sobre a transcrição (valem em todos os cortes do vídeo). */
export interface CaptionEdits {
  emphasisOn?: string[];
  emphasisOff?: string[];
  corrections?: Record<string, string>;
}

/** Destaques finais de um timeline: automáticos + ligados à mão − desligados à mão. */
export function finalEmphasis(words: CaptionWord[], template: CaptionTemplate, edits: CaptionEdits): Set<string> {
  const inside = new Set(words.map((w) => w.key));
  const off = new Set(edits.emphasisOff ?? []);
  const out = autoEmphasis(words.filter((w) => !off.has(w.key)), template.emphasisPerCut);
  for (const k of edits.emphasisOn ?? []) if (inside.has(k)) out.add(k);
  for (const k of off) out.delete(k);
  return out;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

/**
 * Palavras que aparecem no timeline: para cada trecho de vídeo do arquivo transcrito, pega as
 * palavras do intervalo e converte para o tempo do timeline (respeitando cortes e velocidade).
 */
export function timelineWords(
  content: Pick<TimelineContent, "clips">,
  asset: Pick<MediaAsset, "id">,
  transcript: TranscriptWord[],
  corrections: Record<string, string> = {},
): CaptionWord[] {
  const videos = content.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);
  const out: CaptionWord[] = [];
  for (const v of videos) {
    const speed = v.speed > 0 ? v.speed : 1;
    const from = v.sourceIn;
    const to = v.sourceIn + v.duration * speed;
    for (const w of transcript) {
      if (w.start < from - 0.02 || w.start >= to) continue;
      const key = wordKey(w.start);
      out.push({
        word: corrections[key] ?? w.word,
        key,
        start: v.start + Math.max(0, w.start - from) / speed,
        end: Math.min(v.start + v.duration, v.start + (Math.min(w.end, to) - from) / speed),
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Aplica o modelo a UM timeline: troca a faixa "Legenda" pelos textos estilizados.
 * Destaques = automáticos + ligados à mão (emphasisOn) − desligados à mão (emphasisOff).
 */
export function applyTemplateToContent(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id">,
  transcript: TranscriptWord[],
  template: CaptionTemplate,
  measure: Measure,
  edits: CaptionEdits = {},
): { content: TimelineContent; words: number } {
  const words = timelineWords(content, asset, transcript, edits.corrections);
  if (!words.length) return { content, words: 0 };
  if (words.length > MAX_STYLED_WORDS) {
    throw new Error(`Este timeline tem ${words.length} palavras: a legenda estilizada é para os cortes (até ${MAX_STYLED_WORDS}).`);
  }
  const emphasis = finalEmphasis(words, template, edits);
  const existing = content.tracks.find((t) => t.kind === "text" && t.name === CAPTION_TRACK_NAME);
  const track: Track = existing ?? createTrack("text", CAPTION_TRACK_NAME);
  const clips = styledCaptionClips(track.id, words, template, emphasis, measure, content);
  return {
    words: words.length,
    content: {
      ...content,
      tracks: existing ? content.tracks : [track, ...content.tracks],
      clips: [...content.clips.filter((c) => c.trackId !== track.id), ...clips],
    },
  };
}
