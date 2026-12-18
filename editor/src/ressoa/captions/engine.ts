import { DEFAULT_TEXT } from "../../core/defaults";
import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import type { Clip, Keyframe, MediaAsset, TextStyle, TimelineContent, Track } from "../../core/types";
import { avoidFaceTop, type FaceZone } from "./faceZone";
import { capitalize, properNounIndexes } from "./properNouns";
import { DEFAULT_WORD_SPACING, type CaptionTemplate } from "./templates";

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
  /** Volume da voz na palavra, 0 (baixo) a 1 (alto), relativo ao trecho. Sem medida: meio. */
  energy?: number;
  /** Nome de pessoa ou lugar: fica com maiúscula mesmo no estilo em minúsculas. */
  proper?: boolean;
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
  /** Identidade da palavra (a mesma de CaptionWord.key). */
  key: string;
  role: WordRole;
  /** Centro da palavra relativo ao centro do quadro (como o transform do editor; +y = para baixo). */
  x: number;
  y: number;
  style: Omit<TextStyle, "text">;
  start: number;
  end: number;
  /** Quando a palavra é falada (karaokê acende aqui). */
  spokenAt: number;
  /** Volume da voz na palavra (0–1). */
  energy: number;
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

// Números por extenso que viram destaque ("um"/"uma" ficam de fora: quase sempre são artigo).
const NUMBER_WORDS = new Set([
  "dois", "duas", "três", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze",
  "catorze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove", "vinte", "trinta", "quarenta",
  "cinquenta", "sessenta", "setenta", "oitenta", "noventa", "cem", "cento", "duzentos", "trezentos", "quatrocentos",
  "quinhentos", "mil", "milhão", "milhões", "bilhão", "bilhões", "metade", "dobro", "triplo",
]);

/** "3", "40%", "R$ 100", "mil", "doze"… */
export function isNumberWord(word: string): boolean {
  return /\d/.test(word) || NUMBER_WORDS.has(bare(word));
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

function applyCase(text: string, c: CaptionTemplate["textCase"], proper = false): string {
  if (c === "maiusculas") return text.toLocaleUpperCase("pt-BR");
  const cased = c === "minusculas" ? text.toLocaleLowerCase("pt-BR") : text;
  return proper ? capitalize(cased) : cased;
}

/** Chaves (início da palavra) dos nomes próprios na transcrição inteira, já com as correções da pessoa. */
export function properNounKeys(transcript: TranscriptWord[], corrections: Record<string, string> = {}): Set<string> {
  const sorted = [...transcript].sort((a, b) => a.start - b.start);
  const corrected = new Set<number>();
  const words = sorted.map((w, i) => {
    const fix = corrections[wordKey(w.start)];
    if (fix) corrected.add(i);
    return { word: fix ?? w.word };
  });
  const idx = properNounIndexes(words, corrected);
  return new Set([...idx].map((i) => wordKey(sorted[i].start)));
}

/**
 * ANTECIPAÇÃO da legenda estilizada (ideia da fabrica: o bloco entra 0,10 s antes da 1ª palavra; a
 * palavra revelada, 0,05 s antes). A entrada leva tempo para ficar legível (aparecer, crescer,
 * assentar): começando exatamente na palavra, o texto só ficava legível depois da fala — "atrasada".
 * Antecipa o suficiente para a palavra estar legível quando é dita.
 */
const MIN_LEAD_SECONDS = 0.05;
const MAX_LEAD_SECONDS = 0.2;
/** Fração da entrada até o texto ficar legível (opacidade quase cheia, tamanho perto do final). */
const READABLE_AT: Record<CaptionTemplate["animation"]["entrance"], number> = {
  corte: 0, fade: 0.6, desfoque: 0.6, pop: 0.5, sobe: 0.6, mola: 0.35, voar: 0.5, giro: 0.45, elastico: 0.35, queda: 0.4,
};

export function captionLead(template: Pick<CaptionTemplate, "animation">, pace = 1): number {
  const a = template.animation;
  const readable = (READABLE_AT[a.entrance] ?? 0.5) * (a.duration || 0) * pace;
  return Math.round(Math.min(MAX_LEAD_SECONDS, MIN_LEAD_SECONDS + readable) * 1000) / 1000;
}

/** Agrupa as palavras em blocos (o que fica junto na tela). `lead`: quanto o bloco entra antes da 1ª palavra. */
export function groupBlocks(words: CaptionWord[], template: CaptionTemplate, emphasis: Set<string>, lead = 0): StyledBlock[] {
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
  // Começo de cada bloco, antecipado (nunca antes do zero nem antes do bloco anterior ter aparecido).
  const starts: number[] = [];
  merged.forEach((b, i) => {
    const floor = i ? starts[i - 1] + MIN_BLOCK : 0;
    starts.push(Math.max(0, floor, b[0].start - lead));
  });
  const blocks = merged.map((b, i) => {
    const next = merged[i + 1];
    const lastEnd = b[b.length - 1].end;
    const gapToNext = next ? next[0].start - lastEnd : Infinity;
    // Encosta no próximo quando a pausa é curta; senão some um pouco depois da última palavra.
    let end = next && gapToNext <= g.pauseSeconds ? starts[i + 1] : lastEnd + CLOSE_PAD;
    if (next) end = Math.min(end, starts[i + 1]);
    return { words: b, start: starts[i], end: Math.max(end, starts[i] + MIN_BLOCK) };
  });
  // Nunca se sobrepõem.
  return blocks
    .map((block, i) => (blocks[i + 1] ? { ...block, end: Math.min(block.end, blocks[i + 1].start) } : block))
    .filter((block) => block.end > block.start);
}

/** Extras de um bloco: cor do rodízio e a palavra-soco do corte. */
export interface BlockExtras {
  accent?: string;
  punchKey?: string;
}

function styleFor(role: WordRole, template: CaptionTemplate, accent?: string, punch = false): Omit<TextStyle, "text"> {
  const f = role === "destaque" ? template.fonts.emphasis : template.fonts.base;
  const scale = punch && template.punch
    ? template.punch.scale
    : role === "destaque" ? template.sizes.emphasisScale : role === "ligacao" ? template.sizes.connectorScale : 1;
  const cycled = accent && (template.colorCycle?.target === "todas" ? role !== "destaque" : role === "destaque") ? accent : undefined;
  return {
    ...DEFAULT_TEXT,
    fontSize: Math.round(template.sizes.body * scale),
    fontFamily: f.family,
    color: punch && template.punch ? template.punch.color : cycled ?? f.color,
    background: template.box ?? "transparent",
    ...(template.box && template.boxRadius ? { backgroundRadius: template.boxRadius } : {}),
    align: "center",
    bold: f.weight >= 600,
    weight: f.weight,
    italic: f.italic,
    stroke: template.stroke.color,
    strokeWidth: template.stroke.width,
    letterSpacing: template.letterSpacing,
    // Brilho = sombra colorida sem deslocamento (substitui a sombra).
    shadow: template.vfx.glow ? { color: template.vfx.glow, blur: 18, offsetY: 0 } : template.shadow ?? undefined,
    underline: role === "destaque" && template.vfx.underlineEmphasis ? { color: template.vfx.underlineEmphasis, thickness: 0.07 } : undefined,
  };
}

/** Estilo da palavra enquanto é falada (Fase 7): cor e/ou caixa do realce; com rodízio, a cor do bloco. */
export function spokenStyle(style: Omit<TextStyle, "text">, template: CaptionTemplate, accent?: string): Omit<TextStyle, "text"> {
  const h = template.highlight;
  if (!h) return style;
  const color = h.color ? (accent && template.colorCycle?.target === "destaque" ? accent : h.color) : style.color;
  return {
    ...style,
    color,
    ...(h.box ? { background: h.box, backgroundRadius: template.boxRadius ?? 0.2 } : {}),
  };
}

/** "Carimbo": entra grande, bate um pouco abaixo do tamanho, treme e assenta (~0,22 s). */
export function stampKeyframes(baseX: number, duration: number): Keyframe[] {
  const d = Math.min(0.22, duration * 0.5);
  if (d <= 0) return [];
  return [
    kf(0, "opacity", 0, "linear"), kf(d * 0.2, "opacity", 1, "linear"),
    kf(0, "scale", 1.7, "easeIn"), kf(d * 0.45, "scale", 0.94, "easeIn"), kf(d, "scale", 1, "easeOut"),
    kf(0, "rotation", -6, "linear"), kf(d * 0.45, "rotation", 3, "easeOut"), kf(d, "rotation", 0, "easeOut"),
    kf(d * 0.45, "x", baseX + 10, "linear"), kf(d * 0.7, "x", baseX - 6, "linear"), kf(d, "x", baseX, "easeOut"),
  ].sort((a, b) => a.time - b.time);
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

// Espalhado (das referências): cada palavra numa linha, alternando esquerda/direita, as colunas
// nas bordas da tela (em volta da pessoa) e as linhas bem abertas, ocupando a altura.
const SCATTER = { left: 0.15, right: 0.885, rowGap: 0.135, minGap: 0.06 };

function scatterRows(
  words: CaptionBlockWord[],
  canvas: { width: number; height: number },
  widthOf: (w: CaptionBlockWord) => number,
): { left: CaptionBlockWord; right?: CaptionBlockWord; scale: number }[] {
  const rows: { left: CaptionBlockWord; right?: CaptionBlockWord; scale: number }[] = [];
  const leftX = Math.max(SAFE.side, SCATTER.left * canvas.width);
  const rightX = Math.min(canvas.width - SAFE.side, SCATTER.right * canvas.width);
  const room = rightX - leftX - SCATTER.minGap * canvas.width;
  for (let i = 0; i < words.length; i += 2) {
    const left = words[i];
    const right = words[i + 1];
    // Palavras compridas lado a lado: a linha diminui para as duas colunas não se encostarem.
    const used = widthOf(left) + (right ? widthOf(right) : 0);
    const alone = rightX - leftX;
    const scale = Math.min(1, (right ? room : alone) / Math.max(1, used));
    rows.push({ left, right, scale });
  }
  return rows;
}

// Cascata (das referências): a frase em grupos de até 3 palavras empilhadas, cada grupo de um lado
// (esquerda, direita, esquerda…) e descendo — "você/quer/ver" no alto à esquerda, "Deus/agindo" no meio à
// direita, "na/sua/vida?" embaixo à esquerda. Até 3 linhas por grupo; a palavra de destaque fecha o grupo dela.
const CASCADE = { left: 0.17, right: 0.87, gap: 0.12, line: 1, maxLines: 3 };

/** Grupos da cascata e, dentro de cada um, as linhas: uma palavra por linha; as de uma letra ("o", "e") vão junto da seguinte. */
export function cascadeGroups(words: CaptionBlockWord[]): CaptionBlockWord[][][] {
  const tiny = (w: CaptionBlockWord) => w.word.trim().replace(/[^\p{L}\p{N}]/gu, "").length <= 1;
  const lines: CaptionBlockWord[][] = [];
  let pending: CaptionBlockWord[] = [];
  for (const w of words) {
    if (tiny(w)) {
      pending.push(w);
      continue;
    }
    // Uma palavrinha vai com a seguinte ("o seu"); duas seguidas ("e o") ficam numa linha só delas.
    if (pending.length >= 2) lines.push(pending, [w]);
    else lines.push([...pending, w]);
    pending = [];
  }
  if (pending.length) {
    if (lines.length) lines[lines.length - 1].push(...pending);
    else lines.push(pending);
  }
  const groups: CaptionBlockWord[][][] = [];
  let group: CaptionBlockWord[][] = [];
  for (const line of lines) {
    group.push(line);
    if (group.length >= CASCADE.maxLines || line.some((w) => w.role === "destaque")) {
      groups.push(group);
      group = [];
    }
  }
  if (group.length) groups.push(group);
  return groups;
}

// Comparação (das referências): "1% de oração ——— 1% de sucesso" — dois rótulos na mesma altura, um em cada
// borda, com uma linha entre eles que aparece antes do segundo.
const COMPARE = { left: 0.07, right: 0.93, gap: 0.03, maxLabel: 0.4, line: "—" };

/** As duas metades: divide onde a primeira palavra se repete ("1% … 1% …"); senão, ao meio. */
export function comparisonHalves(words: CaptionBlockWord[]): [CaptionBlockWord[], CaptionBlockWord[]] {
  if (words.length < 2) return [words, []];
  const first = bare(words[0].word);
  const again = first ? words.findIndex((w, i) => i > 0 && bare(w.word) === first) : -1;
  const at = again > 0 ? again : Math.ceil(words.length / 2);
  return [words.slice(0, at), words.slice(at)];
}

/** Posição de cada palavra do bloco (centro do bloco em positionY, dentro da zona segura do Reels). */
export function layoutBlock(
  block: StyledBlock,
  template: CaptionTemplate,
  canvas: { width: number; height: number },
  measure: Measure,
  pace = 1,
  /** Faixa do rosto na tela deste corte: o bloco sai de cima dela. */
  faceZone?: FaceZone,
  extras: BlockExtras = {},
): PlacedWord[] {
  // Bloco inteiro: as palavras entram escalonadas (nunca depois de serem faladas nem perto do fim).
  const stagger = template.animation.reveal === "bloco" && !template.animation.karaoke ? (template.animation.stagger ?? 0) * pace : 0;
  // A palavra (revelada ou escalonada) entra um pouco antes de ser dita: está legível quando a voz chega.
  const lead = captionLead(template, pace);
  let order = 0;
  const styles = new Map(block.words.map((w) => [w, styleFor(w.role, template, extras.accent, !!extras.punchKey && w.key === extras.punchKey)] as const));
  const text = (w: CaptionBlockWord) => applyCase(w.word.trim(), template.textCase, !!w.proper);
  const widthOf = (w: CaptionBlockWord) => measure(text(w), styles.get(w)!);
  const space = template.sizes.body * (template.wordSpacing ?? DEFAULT_WORD_SPACING);
  const maxWidth = Math.min(template.maxLineWidth * canvas.width, canvas.width - SAFE.side * 2);
  if (template.layout === "comparacao") {
    const [left, right] = comparisonHalves(block.words);
    const labelW = (ws: CaptionBlockWord[]) => ws.reduce((a, w) => a + widthOf(w), 0) + space * Math.max(0, ws.length - 1);
    const limit = COMPARE.maxLabel * canvas.width;
    const shrink = Math.min(1, limit / Math.max(1, labelW(left)), right.length ? limit / Math.max(1, labelW(right)) : 1);
    const y = Math.round(Math.max(SAFE.top, Math.min(canvas.height - SAFE.bottom, template.positionY * canvas.height)) - canvas.height / 2);
    const out: PlacedWord[] = [];
    const place = (ws: CaptionBlockWord[], x0: number) => {
      let x = x0;
      for (const w of ws) {
        const base = styles.get(w)!;
        const style = shrink < 1 ? { ...base, fontSize: Math.round(base.fontSize * shrink) } : base;
        const wW = widthOf(w) * shrink;
        out.push({
          text: text(w), key: w.key, role: w.role, x: Math.round(x + wW / 2 - canvas.width / 2), y, style,
          start: Math.max(block.start, Math.min(w.start - lead, block.end - MIN_BLOCK)), end: block.end,
          spokenAt: Math.max(block.start, w.start),
          energy: Number.isFinite(w.energy) ? Math.min(1, Math.max(0, w.energy as number)) : DEFAULT_ENERGY,
        });
        x += wW + space * shrink;
      }
      return x - space * shrink;
    };
    const leftX = Math.max(SAFE.side * 0.5, COMPARE.left * canvas.width);
    const leftEnd = place(left, leftX);
    if (!right.length) return out;
    const rightW = labelW(right) * shrink;
    const rightX = Math.min(canvas.width - SAFE.side * 0.5, COMPARE.right * canvas.width) - rightW;
    place(right, rightX);
    // A linha entre os dois (travessões colados), entrando um pouco antes do segundo rótulo.
    const lineStyle = { ...styles.get(left[left.length - 1])!, letterSpacing: -0.2 };
    if (shrink < 1) lineStyle.fontSize = Math.round(lineStyle.fontSize * shrink);
    const from = leftEnd + COMPARE.gap * canvas.width;
    const to = rightX - COMPARE.gap * canvas.width;
    const dash = Math.max(1, measure(COMPARE.line, lineStyle));
    const count = Math.floor((to - from) / dash);
    if (count >= 2) {
      const lineText = COMPARE.line.repeat(count);
      const lastLeft = left[left.length - 1];
      const start = Math.max(block.start, Math.min(right[0].start - lead - 0.25, block.end - MIN_BLOCK), Math.min(lastLeft.start, block.end - MIN_BLOCK));
      out.push({
        text: lineText, key: `${right[0].key}~linha`, role: "ligacao",
        x: Math.round(from + (to - from) / 2 - canvas.width / 2), y, style: lineStyle,
        start, end: block.end, spokenAt: start, energy: DEFAULT_ENERGY,
      });
    }
    return out;
  }
  if (template.layout === "cascata") {
    const groups = cascadeGroups(block.words);
    const lineH = (l: CaptionBlockWord[]) => Math.max(...l.map((w) => styles.get(w)!.fontSize)) * CASCADE.line * (template.lineSpacing ?? 1);
    const heights = groups.map((g) => g.reduce((h, l) => h + lineH(l), 0));
    const pad = template.sizes.body * 0.12;
    const bandTop = SAFE.top + pad;
    const bandBottom = canvas.height - SAFE.bottom - pad;
    const content = heights.reduce((a, b) => a + b, 0);
    const gap = groups.length > 1 ? Math.max(0, Math.min(CASCADE.gap * canvas.height, (bandBottom - bandTop - content) / (groups.length - 1))) : 0;
    const total = content + gap * (groups.length - 1);
    let top = Math.max(bandTop, Math.min(template.positionY * canvas.height - total / 2, bandBottom - total));
    const leftX = Math.max(SAFE.side, CASCADE.left * canvas.width);
    const rightX = Math.min(canvas.width - SAFE.side, CASCADE.right * canvas.width);
    const out: PlacedWord[] = [];
    groups.forEach((g, gi) => {
      const right = gi % 2 === 1;
      for (const line of g) {
        const h = lineH(line);
        const maxSize = Math.max(...line.map((w) => styles.get(w)!.fontSize));
        const widths = line.map(widthOf);
        const lineW = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
        let x = right ? rightX - lineW : leftX;
        const baseline = top + h / 2 + maxSize * 0.34;
        line.forEach((w, wi) => {
          const style = styles.get(w)!;
          out.push({
            text: text(w), key: w.key, role: w.role,
            x: Math.round(x + widths[wi] / 2 - canvas.width / 2),
            y: Math.round(baseline - style.fontSize * 0.34 - canvas.height / 2),
            style,
            start: Math.max(block.start, Math.min(w.start - lead, block.end - MIN_BLOCK)),
            end: block.end,
            spokenAt: Math.max(block.start, w.start),
            energy: Number.isFinite(w.energy) ? Math.min(1, Math.max(0, w.energy as number)) : DEFAULT_ENERGY,
          });
          x += widths[wi] + space;
        });
        top += h;
      }
      top += gap;
    });
    return out;
  }
  if (template.layout === "espalhado") {
    const rows = scatterRows(block.words, canvas, widthOf);
    const pad = template.sizes.body * 0.12;
    const bandTop = SAFE.top + pad + template.sizes.body / 2;
    const bandBottom = canvas.height - SAFE.bottom - pad - template.sizes.body / 2;
    const gap = rows.length > 1 ? Math.min(SCATTER.rowGap * canvas.height * (template.lineSpacing ?? 1), (bandBottom - bandTop) / (rows.length - 1)) : 0;
    const span = gap * (rows.length - 1);
    const first = Math.max(bandTop, Math.min(template.positionY * canvas.height - span / 2, bandBottom - span));
    const leftX = Math.max(SAFE.side, SCATTER.left * canvas.width);
    const rightX = Math.min(canvas.width - SAFE.side, SCATTER.right * canvas.width);
    const out: PlacedWord[] = [];
    rows.forEach((row, ri) => {
      const cy = first + gap * ri;
      for (const [w, side] of [[row.left, "left"], ...(row.right ? [[row.right, "right"]] : [])] as [CaptionBlockWord, "left" | "right"][]) {
        const base = styles.get(w)!;
        const style = row.scale < 1 ? { ...base, fontSize: Math.round(base.fontSize * row.scale) } : base;
        const width = widthOf(w) * row.scale;
        const cx = side === "left" ? leftX + width / 2 : rightX - width / 2;
        out.push({
          text: text(w), key: w.key, role: w.role,
          x: Math.round(cx - canvas.width / 2), y: Math.round(cy - canvas.height / 2), style,
          start: Math.max(block.start, Math.min(w.start - lead, block.end - MIN_BLOCK)),
          end: block.end,
          spokenAt: Math.max(block.start, w.start),
          energy: Number.isFinite(w.energy) ? Math.min(1, Math.max(0, w.energy as number)) : DEFAULT_ENERGY,
        });
      }
    });
    return out;
  }
  const lines = linesOf(block, template, maxWidth, widthOf, space);
  const tight = (template.layout === "empilhado" ? 0.92 : 1.12) * (template.lineSpacing ?? 1);
  const heights = lines.map((l) => Math.max(...l.map((w) => styles.get(w)!.fontSize)) * tight);
  const total = heights.reduce((a, b) => a + b, 0);
  // Folga para a sombra/descendentes não encostarem na borda da zona segura.
  const pad = template.sizes.body * 0.12;
  let top = template.positionY * canvas.height - total / 2;
  top = Math.max(SAFE.top + pad, Math.min(top, canvas.height - SAFE.bottom - total - pad));
  if (template.avoidFace !== false) top = avoidFaceTop(top, total, faceZone, { top: SAFE.top + pad, bottom: canvas.height - SAFE.bottom - pad });
  const placed: PlacedWord[] = [];
  lines.forEach((line, li) => {
    const lineH = heights[li];
    const maxSize = Math.max(...line.map((w) => styles.get(w)!.fontSize));
    const widths = line.map(widthOf);
    const lineW = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
    let x = canvas.width / 2 - lineW / 2;
    // Alinhamento (Fase 7): a coluna tem a largura máxima da linha, centrada no quadro.
    if (template.align && template.align !== "centro") {
      const left = Math.max(SAFE.side, (canvas.width - maxWidth) / 2);
      x = template.align === "esquerda" ? left : canvas.width - left - lineW;
    }
    x = Math.max(SAFE.side, Math.min(x, canvas.width - SAFE.side - lineW));
    // Palavras de tamanhos diferentes na mesma linha alinham pela base (como nas referências).
    const baseline = top + lineH / 2 + maxSize * 0.34;
    line.forEach((w, wi) => {
      const style = styles.get(w)!;
      const cx = x + widths[wi] / 2;
      const cy = baseline - style.fontSize * 0.34;
      placed.push({
        text: text(w),
        key: w.key,
        role: w.role,
        x: Math.round(cx - canvas.width / 2),
        y: Math.round(cy - canvas.height / 2),
        style,
        start: template.animation.reveal === "palavra"
          ? Math.max(block.start, w.start - lead)
          : Math.min(block.start + order * stagger, Math.max(block.start, w.start - lead), block.start + MAX_STAGGER_SECONDS, block.end - MIN_BLOCK),
        end: block.end,
        spokenAt: Math.max(block.start, w.start),
        energy: Number.isFinite(w.energy) ? Math.min(1, Math.max(0, w.energy as number)) : DEFAULT_ENERGY,
      });
      order += 1;
      x += widths[wi] + space;
    });
    top += lineH;
  });
  return placed;
}

const kf = (time: number, property: Keyframe["property"], value: number, easing: Keyframe["easing"] = "easeOut"): Keyframe => ({
  id: id(), time, property, value, easing,
});

// Ideias de movimento estudadas na fabrica (só o princípio; o código é nosso):
// entrada é mola amortecida (nunca reta) e mexe escala, altura e opacidade juntas; as palavras de um
// bloco entram escalonadas; a saída é mais rápida que a entrada e só existe se há respiro; a força da
// entrada segue o volume da voz; quem fala rápido ganha entrada mais curta; destaque respira.
const DEFAULT_ENERGY = 0.5;
const MAX_STAGGER_SECONDS = 0.4;
/** Buraco até o próximo bloco que justifica animar a saída (sem isso, corte seco: não pisca). */
const EXIT_GAP_SECONDS = 0.12;
const MIN_EXIT_SECONDS = 1 / 30;
const MAX_EXIT_SECONDS = 0.12;
/** Ritmo de referência (palavras por minuto) para o qual as durações dos modelos foram feitas. */
const REFERENCE_WPM = 150;
const MIN_PACE = 0.55;
const BREATHE_SCALE = 1.035;
const BREATHE_HALF_PERIOD = 0.35;
const MAX_BREATHS = 8;

/** Mola amortecida: 0 → passa ~13% do ponto → assenta em 1. */
const spring = (p: number) => 1 - Math.exp(-6 * p) * Math.cos(3 * Math.PI * p);
const SPRING_STEPS = [0, 0.12, 0.25, 0.38, 0.52, 0.7, 1];

function springKeyframes(d: number, property: Keyframe["property"], from: number, to: number): Keyframe[] {
  return SPRING_STEPS.map((p) => kf(p * d, property, p === 1 ? to : from + (to - from) * spring(p), "easeInOut"));
}

/** Elástico: mola mais solta — passa do ponto duas vezes antes de assentar. */
const elastic = (p: number) => 1 - Math.exp(-4.2 * p) * Math.cos(4.6 * Math.PI * p);
const ELASTIC_STEPS = [0, 0.08, 0.17, 0.27, 0.38, 0.5, 0.62, 0.76, 1];

function elasticKeyframes(d: number, property: Keyframe["property"], from: number, to: number): Keyframe[] {
  return ELASTIC_STEPS.map((p) => kf(p * d, property, p === 1 ? to : from + (to - from) * elastic(p), "easeInOut"));
}

/** Afastamento (px) de onde a palavra "voa" até o lugar dela. */
const FLY_PX = 140;

/** Força da entrada pelo volume: palavra baixa entra mais contida, alta entra mais forte. */
export function energyAmplitude(template: CaptionTemplate, energy: number): number {
  return template.animation.followVolume ? 0.7 + 0.6 * energy : 1;
}

/** Fator de ritmo (≤ 1): quem fala mais rápido que a referência ganha entradas mais curtas. */
export function paceFactor(words: Pick<CaptionWord, "start" | "end">[]): number {
  if (words.length < 8) return 1;
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const minutes = (sorted[sorted.length - 1].end - sorted[0].start) / 60;
  if (minutes <= 0) return 1;
  return Math.min(1, Math.max(MIN_PACE, REFERENCE_WPM / (words.length / minutes)));
}

export interface MotionOptions {
  /** Força da entrada (1 = normal). */
  amp?: number;
  /** Ritmo (≤ 1 encurta a entrada). */
  pace?: number;
  /** Segundos até o próximo bloco aparecer (saída rápida só com respiro). */
  gapAfter?: number;
}

/** Quadros-chave da entrada/saída (tempo relativo ao início do texto). */
export function entranceKeyframes(template: CaptionTemplate, duration: number, baseY: number, opacity = 1, motion: MotionOptions = {}, baseX = 0): Keyframe[] {
  const a = template.animation;
  const amp = motion.amp ?? 1;
  const d = Math.min(a.duration * (motion.pace ?? 1), duration * 0.5);
  const out: Keyframe[] = [];
  if (d > 0 && a.entrance !== "corte") {
    if (a.entrance === "mola") {
      out.push(kf(0, "opacity", 0), kf(d * 0.35, "opacity", opacity));
      out.push(...springKeyframes(d, "scale", 1 - 0.35 * amp, 1), ...springKeyframes(d, "y", baseY + 46 * amp, baseY));
    } else if (a.entrance === "voar") {
      // Chega deslizando da direita, rápido no começo e freando no lugar.
      out.push(kf(0, "opacity", 0), kf(d * 0.4, "opacity", opacity));
      out.push(kf(0, "x", baseX + FLY_PX * amp, "easeOut"), kf(d, "x", baseX, "easeOut"));
      out.push(kf(0, "scale", 1 + 0.06 * amp), kf(d, "scale", 1));
    } else if (a.entrance === "giro") {
      out.push(kf(0, "opacity", 0), kf(d * 0.3, "opacity", opacity));
      out.push(...springKeyframes(d, "rotation", -16 * amp, 0), ...springKeyframes(d, "scale", 1 - 0.45 * amp, 1));
    } else if (a.entrance === "elastico") {
      out.push(kf(0, "opacity", 0), kf(d * 0.25, "opacity", opacity));
      out.push(...elasticKeyframes(d, "scale", 1 - 0.6 * amp, 1));
    } else if (a.entrance === "queda") {
      out.push(kf(0, "opacity", 0), kf(d * 0.35, "opacity", opacity));
      out.push(...springKeyframes(d, "y", baseY - 60 * amp, baseY));
    } else {
      out.push(kf(0, "opacity", 0), kf(a.entrance === "pop" ? d * 0.5 : d, "opacity", opacity));
      if (a.entrance === "desfoque") out.push(kf(0, "scale", 1 + 0.14 * amp), kf(d, "scale", 1));
      if (a.entrance === "pop") out.push(kf(0, "scale", 1 - 0.4 * amp), kf(d * 0.65, "scale", 1 + 0.08 * amp), kf(d, "scale", 1, "easeInOut"));
      if (a.entrance === "sobe") out.push(kf(0, "y", baseY + 36 * amp), kf(d, "y", baseY));
    }
  }
  out.push(...exitKeyframes(template, duration, d, opacity, motion.gapAfter ?? Infinity));
  return out.sort((x, y) => x.time - y.time);
}

/** Saída: "fade" como antes; "rapida" em metade do tempo da entrada, só com respiro depois. */
function exitKeyframes(template: CaptionTemplate, duration: number, entrance: number, opacity: number, gapAfter: number): Keyframe[] {
  const a = template.animation;
  if (a.exit === "fade" && duration > entrance + 0.2) {
    return [kf(duration - 0.12, "opacity", opacity, "linear"), kf(duration, "opacity", 0, "linear")];
  }
  if (a.exit === "rapida" && gapAfter >= EXIT_GAP_SECONDS) {
    const e = Math.min(MAX_EXIT_SECONDS, Math.max(MIN_EXIT_SECONDS, (a.duration || 0.2) / 2));
    if (duration <= entrance + e + 0.05) return [];
    return [
      kf(duration - e, "opacity", opacity, "linear"), kf(duration, "opacity", 0, "easeIn"),
      kf(duration - e, "scale", 1, "linear"), kf(duration, "scale", 0.94, "easeIn"),
    ];
  }
  return [];
}

/** Destaque "respira": pulsa de leve entre o fim da entrada e o começo da saída. */
export function breatheKeyframes(from: number, to: number): Keyframe[] {
  const out: Keyframe[] = [];
  let t = from;
  let up = true;
  while (t + BREATHE_HALF_PERIOD <= to && out.length < MAX_BREATHS * 2) {
    t += BREATHE_HALF_PERIOD;
    out.push(kf(t, "scale", up ? BREATHE_SCALE : 1, "easeInOut"));
    up = !up;
  }
  if (out.length && out[out.length - 1].value !== 1) out.push(kf(Math.min(to, t + 0.15), "scale", 1, "easeInOut"));
  return out;
}

/** Textos (clips) da legenda estilizada para as palavras dadas (tempos do timeline). */
export function styledCaptionClips(
  trackId: string,
  words: CaptionWord[],
  template: CaptionTemplate,
  emphasis: Set<string>,
  measure: Measure,
  canvas: { width: number; height: number; fps: number },
  faceZone?: FaceZone,
): Clip[] {
  const clips: Clip[] = [];
  const pace = template.animation.paceToSpeech === false ? 1 : paceFactor(words);
  const blocks = groupBlocks(words, template, emphasis, captionLead(template, pace));
  const punchKey = template.punch ? punchWordKey(words, emphasis) : undefined;
  const cycle = template.colorCycle?.colors ?? [];
  const frame = 1 / canvas.fps;
  blocks.forEach((block, bi) => {
    const gapAfter = blocks[bi + 1] ? blocks[bi + 1].start - block.end : Infinity;
    const accent = cycle.length ? cycle[bi % cycle.length] : undefined;
    const placed = layoutBlock(block, template, canvas, measure, pace, faceZone, { accent, punchKey });
    placed.forEach((p, pi) => {
      const start = snapToFrame(p.start, canvas.fps);
      const end = snapToFrame(p.end, canvas.fps);
      if (end - start < frame) return;
      const motion: MotionOptions = { amp: energyAmplitude(template, p.energy), pace, gapAfter };
      const breathes = p.role === "destaque" && !!template.vfx.breathe;
      // `enters`: anima a entrada; `last`: é o texto que fica até o fim (respira e sai).
      const make = (from: number, to: number, opacity: number, enters: boolean, last: boolean, style = p.style): Clip => {
        const base = createClip(undefined, trackId, from, canvas.fps);
        const duration = snapToFrame(to - from, canvas.fps);
        const entrance = enters
          ? p.role === "destaque" && template.vfx.stamp
            ? [...stampKeyframes(p.x, duration), ...(last ? exitKeyframes(template, duration, 0.22, opacity, gapAfter) : [])]
            : entranceKeyframes(template, duration, p.y, opacity, last ? motion : { ...motion, gapAfter: 0 }, p.x)
          : last ? exitKeyframes(template, duration, 0, opacity, gapAfter) : [];
        const settled = enters ? Math.min(duration * 0.5, p.role === "destaque" && template.vfx.stamp ? 0.22 : template.animation.duration * pace) : 0;
        const exitStart = duration - (template.animation.exit === "corte" ? 0 : MAX_EXIT_SECONDS + 0.03);
        const breath = breathes && last ? breatheKeyframes(settled, exitStart) : [];
        return {
          ...base,
          name: p.text.slice(0, 60),
          duration,
          text: { ...style, text: p.text },
          transform: { ...base.transform, x: p.x, y: p.y, opacity },
          keyframes: [...entrance, ...breath].sort((x, y) => x.time - y.time),
        };
      };
      const lightAt = snapToFrame(p.spokenAt, canvas.fps);
      if (template.highlight) {
        clips.push(...highlightSegments(p, placed[pi + 1], start, end, lightAt, template, accent, frame, make));
        return;
      }
      // Karaokê: apagada até ser falada, acesa depois (dois textos, sem renderer novo).
      if (template.animation.karaoke && lightAt - start >= frame && end - lightAt >= frame) {
        clips.push(make(start, lightAt, template.animation.dimOpacity, true, false), make(lightAt, end, 1, false, true));
      } else clips.push(make(start, end, 1, true, true));
    });
  });
  return clips;
}

type MakeClip = (from: number, to: number, opacity: number, enters: boolean, last: boolean, style?: Omit<TextStyle, "text">) => Clip;

/**
 * Palavra falada em realce (Fase 7): antes de dita (apagada no karaokê), acesa enquanto é dita e —
 * no modo "atual" — volta ao normal quando a próxima palavra do bloco começa. Até três textos.
 */
function highlightSegments(
  p: PlacedWord, next: PlacedWord | undefined, start: number, end: number, lightAt: number,
  template: CaptionTemplate, accent: string | undefined, frame: number, make: MakeClip,
): Clip[] {
  const lit = spokenStyle(p.style, template, accent);
  const litEnd = template.highlight?.mode === "atual" && next ? Math.min(end, Math.max(lightAt, snapToFrame(next.spokenAt, frame ? 1 / frame : 30))) : end;
  const karaoke = template.animation.karaoke;
  // Sem karaokê, um "antes" mais curto que a entrada só a espremeria: a palavra já entra acesa.
  const entranceSeconds = Math.max(frame, template.animation.duration);
  const before = lightAt - start >= (karaoke ? frame : entranceSeconds) && litEnd - lightAt >= frame;
  const after = end - litEnd >= frame;
  const segments: { from: number; to: number; opacity: number; style: Omit<TextStyle, "text"> }[] = [];
  if (before) segments.push({ from: start, to: lightAt, opacity: karaoke ? template.animation.dimOpacity : 1, style: p.style });
  segments.push({ from: before ? lightAt : start, to: litEnd, opacity: 1, style: lit });
  if (after) segments.push({ from: litEnd, to: end, opacity: 1, style: p.style });
  return segments
    .filter((s) => s.to - s.from >= frame)
    .map((s, i, all) => make(s.from, s.to, s.opacity, i === 0, i === all.length - 1, s.style));
}

/** A palavra-soco do corte: entre os destaques, a dita mais alto (empate: a mais longa). */
export function punchWordKey(words: CaptionWord[], emphasis: Set<string>): string | undefined {
  let best: CaptionWord | undefined;
  const loud = (w: CaptionWord) => (Number.isFinite(w.energy) ? (w.energy as number) : DEFAULT_ENERGY);
  for (const w of words) {
    if (!emphasis.has(w.key)) continue;
    if (!best || loud(w) > loud(best) + 1e-9 || (Math.abs(loud(w) - loud(best)) <= 1e-9 && bare(w.word).length > bare(best.word).length)) best = w;
  }
  return best?.key;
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
  if (template.emphasizeNumbers) for (const w of words) if (isNumberWord(w.word)) out.add(w.key);
  for (const k of edits.emphasisOn ?? []) if (inside.has(k)) out.add(k);
  for (const k of off) out.delete(k);
  return out;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  /** Volume da voz na palavra (0–1), medido no áudio quando os cortes foram gerados. */
  energy?: number;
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
        ...(Number.isFinite(w.energy) ? { energy: w.energy } : {}),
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
/** Legenda especial só em alguns trechos (tempo do timeline); o resto fica com o modelo de sempre. */
export interface CaptionSpecial {
  template: CaptionTemplate;
  ranges: { start: number; end: number }[];
}

/** Antecedência com que a palavra do outro estilo entra: o texto daqui sai antes dela. */
const HANDOFF_SECONDS = 0.1;

/** Corta os clipes de um estilo onde começa a próxima palavra do outro (nada de dois blocos juntos). */
function handOff(clips: Clip[], foreign: CaptionWord[], fps: number): Clip[] {
  const starts = foreign.map((w) => w.start).sort((a, b) => a - b);
  const out: Clip[] = [];
  for (const clip of clips) {
    const next = starts.find((t) => t > clip.start + 1e-3);
    const end = clip.start + clip.duration;
    if (next === undefined || end <= next - HANDOFF_SECONDS) {
      out.push(clip);
      continue;
    }
    const duration = snapToFrame(next - HANDOFF_SECONDS - clip.start, fps);
    if (duration < 1 / fps) continue;
    out.push({ ...clip, duration, keyframes: clip.keyframes.filter((k) => k.time <= duration) });
  }
  return out;
}

export function applyTemplateToContent(
  content: TimelineContent,
  asset: Pick<MediaAsset, "id">,
  transcript: TranscriptWord[],
  template: CaptionTemplate,
  measure: Measure,
  edits: CaptionEdits = {},
  faceZone?: FaceZone,
  special?: CaptionSpecial,
): { content: TimelineContent; words: number } {
  const proper = properNounKeys(transcript, edits.corrections);
  const words = timelineWords(content, asset, transcript, edits.corrections).map((w) => (proper.has(w.key) ? { ...w, proper: true } : w));
  if (!words.length) return { content, words: 0 };
  if (words.length > MAX_STYLED_WORDS) {
    throw new Error(`Este timeline tem ${words.length} palavras: a legenda estilizada é para os cortes (até ${MAX_STYLED_WORDS}).`);
  }
  const existing = content.tracks.find((t) => t.kind === "text" && t.name === CAPTION_TRACK_NAME);
  const track: Track = existing ?? createTrack("text", CAPTION_TRACK_NAME);
  let clips: Clip[];
  if (special?.ranges.length) {
    const inside = (w: CaptionWord) => special.ranges.some((r) => w.start >= r.start - 0.05 && w.start < r.end - 0.01);
    const chosen = words.filter(inside);
    const rest = words.filter((w) => !inside(w));
    clips = [
      ...handOff(styledCaptionClips(track.id, rest, template, finalEmphasis(rest, template, edits), measure, content, faceZone), chosen, content.fps),
      ...handOff(styledCaptionClips(track.id, chosen, special.template, finalEmphasis(chosen, special.template, edits), measure, content, faceZone), rest, content.fps),
    ];
  } else {
    clips = styledCaptionClips(track.id, words, template, finalEmphasis(words, template, edits), measure, content, faceZone);
  }
  return {
    words: words.length,
    content: {
      ...content,
      tracks: existing ? content.tracks : [track, ...content.tracks],
      clips: [...content.clips.filter((c) => c.trackId !== track.id), ...clips],
    },
  };
}
