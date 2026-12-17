// RESSOA: o que fica guardado por vídeo depois de gerar cortes (userData/transcripts/<sha>.json).
// Serve ao "Legendar" (palavras) e ao "Mais cortes" (frases, momentos de fala e o que a IA já
// sugeriu — para nunca sugerir de novo). Partes puras: testáveis sem Electron.

/** `pause`: pausa real depois da palavra; `energy`: volume da voz (0–1) — medidos no áudio. */
export interface TimedWord { word: string; start: number; end: number; pause?: boolean; energy?: number }
export interface TimedSegment { start: number; end: number; text: string }
export interface Range { start: number; end: number }
/** `segments`: corte montado (trechos na ordem em que tocam). Sem isso, o trecho contínuo start–end. */
export interface SuggestedCut { start: number; end: number; title: string; hook: string; segments?: Range[] }

/** Até quantos trechos um corte montado pode ter. */
export const MAX_CUT_PIECES = 10;

/** Trechos do corte (montado ou contínuo). */
export const cutPieces = (c: Range & { segments?: Range[] }): Range[] =>
  (Array.isArray(c.segments) && c.segments.length ? c.segments : [{ start: c.start, end: c.end }]);

/** Trechos válidos vindos de fora (arquivo ou servidor), na ordem original. */
export function parsePieces(input: unknown): Range[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, MAX_CUT_PIECES)
    .map((p) => ({ start: Number((p as Range)?.start), end: Number((p as Range)?.end) }))
    .filter((p) => p.start >= 0 && isRange(p));
}

export interface SavedVideo {
  version: 2;
  assetPath: string;
  videoType: string;
  title: string;
  duration: number;
  language: string | null;
  words: TimedWord[];
  /** Frases com tempo (o que a IA lê). Vazio em arquivos antigos (versão 1). */
  segments: TimedSegment[];
  /** Momentos de fala (sem louvor/avisos). */
  speech: Range[];
  /** Pausas reais medidas no áudio (onde uma emenda pode cair). Vazio em arquivos antigos. */
  pauses: Range[];
  /** Tempos das palavras já alinhados ao áudio (legenda no tempo da fala). */
  aligned?: boolean;
  /** Tudo que a IA já sugeriu para este vídeo, inclusive cortes que a pessoa apagou. */
  suggested: SuggestedCut[];
  /** Fase 5: edições da legenda (chave = início da palavra no vídeo, "12.34"). */
  edits: CaptionEdits;
}

export interface CaptionEdits {
  emphasisOn: string[];
  emphasisOff: string[];
  corrections: Record<string, string>;
}

const MAX_EDIT_KEYS = 5000;
const KEY = /^\d{1,6}\.\d{2}$/;

/** Valida as edições vindas da tela (chaves de tempo, textos curtos). */
export function parseEdits(input: unknown): CaptionEdits {
  const e = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && KEY.test(k)).slice(0, MAX_EDIT_KEYS) : []);
  const corrections: Record<string, string> = {};
  if (e.corrections && typeof e.corrections === "object") {
    for (const [k, v] of Object.entries(e.corrections as Record<string, unknown>).slice(0, MAX_EDIT_KEYS)) {
      if (KEY.test(k) && typeof v === "string" && v.trim() && v.length <= 60) corrections[k] = v.trim();
    }
  }
  return { emphasisOn: keys(e.emphasisOn), emphasisOff: keys(e.emphasisOff), corrections };
}

/** Vídeo de 6 h tem algumas dezenas de milhares de pausas. */
const MAX_PAUSES = 200000;

/** O serviço aceita até 300 cortes já sugeridos por vídeo. */
export const MAX_SUGGESTED = 300;

const isRange = (r: unknown): r is Range => {
  const v = r as Range;
  return !!v && Number.isFinite(v.start) && Number.isFinite(v.end) && v.end > v.start;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Lê o arquivo guardado (versão 1 ou 2). null = inválido. */
export function parseSaved(data: unknown, assetPath: string): SavedVideo | null {
  const d = (data && typeof data === "object" ? data : null) as Record<string, unknown> | null;
  if (!d || (d.version !== 1 && d.version !== 2) || !Array.isArray(d.words)) return null;
  return {
    version: 2,
    assetPath,
    videoType: text(d.videoType, 40),
    title: text(d.title, 300),
    duration: Number.isFinite(d.duration) ? Number(d.duration) : 0,
    language: typeof d.language === "string" ? d.language : null,
    words: (d.words as TimedWord[]).filter((w) => isRange(w) && typeof w.word === "string"),
    segments: Array.isArray(d.segments) ? (d.segments as TimedSegment[]).filter((s) => isRange(s) && typeof s.text === "string") : [],
    speech: Array.isArray(d.speech) ? (d.speech as Range[]).filter(isRange) : [],
    pauses: Array.isArray(d.pauses) ? (d.pauses as Range[]).slice(0, MAX_PAUSES).filter(isRange) : [],
    ...(d.aligned === true ? { aligned: true } : {}),
    suggested: Array.isArray(d.suggested)
      ? (d.suggested as SuggestedCut[]).filter(isRange).map((s) => {
        const segments = parsePieces(s.segments);
        return { start: s.start, end: s.end, title: text(s.title, 200), hook: text(s.hook, 300), ...(segments.length ? { segments } : {}) };
      })
      : [],
    edits: parseEdits(d.edits),
  };
}

/**
 * As edições da legenda são guardadas pela chave "início da palavra" ("12.34"). Quando os tempos das
 * palavras mudam (alinhamento ao áudio), as chaves acompanham — nada do que a pessoa marcou se perde.
 */
export function remapEditKeys(edits: CaptionEdits, before: TimedWord[], after: TimedWord[]): CaptionEdits {
  const key = (t: number) => t.toFixed(2);
  const map = new Map<string, string>();
  before.forEach((w, i) => { if (after[i]) map.set(key(w.start), key(after[i].start)); });
  const move = (k: string) => map.get(k) ?? k;
  return {
    emphasisOn: edits.emphasisOn.map(move),
    emphasisOff: edits.emphasisOff.map(move),
    corrections: Object.fromEntries(Object.entries(edits.corrections).map(([k, v]) => [move(k), v])),
  };
}

/**
 * Retranscreveu: as palavras mudaram (tempos e às vezes a grafia). Cada edição vai para a palavra
 * nova com o mesmo texto mais perto no tempo (até 1 s); sem ela, para a palavra mais perto (até 0,3 s).
 * O que não achar par fica de fora (a palavra não existe mais).
 */
export function carryEdits(edits: CaptionEdits, before: TimedWord[], after: TimedWord[]): CaptionEdits {
  const key = (t: number) => t.toFixed(2);
  const bare = (w: string) => w.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
  const byKey = new Map(before.map((w) => [key(w.start), w]));
  const move = (k: string): string | null => {
    const old = byKey.get(k);
    if (!old) return null;
    const near = (limit: number, same: boolean) => after
      .filter((w) => Math.abs(w.start - old.start) <= limit && (!same || bare(w.word) === bare(old.word)))
      .sort((a, b) => Math.abs(a.start - old.start) - Math.abs(b.start - old.start))[0];
    const found = near(1, true) ?? near(0.3, false);
    return found ? key(found.start) : null;
  };
  const list = (ks: string[]) => [...new Set(ks.map(move).filter((k): k is string => !!k))];
  const corrections: Record<string, string> = {};
  for (const [k, v] of Object.entries(edits.corrections)) {
    const moved = move(k);
    if (moved) corrections[moved] = v;
  }
  return { emphasisOn: list(edits.emphasisOn), emphasisOff: list(edits.emphasisOff), corrections };
}

/** Tira os cortes que se sobrepõem a algo já sugerido (garantia do lado do app). */
export function withoutSuggested<T extends Range & { segments?: Range[] }>(saved: SavedVideo, cuts: T[]): T[] {
  const overlaps = (a: Range, b: Range) => Math.max(a.start, b.start) < Math.min(a.end, b.end) - 0.5;
  const shares = (a: Range[], b: Range[]) => a.some((x) => b.some((y) => overlaps(x, y)));
  return cuts.filter((c) => !saved.suggested.some((s) => shares(cutPieces(s), cutPieces(c))));
}

/** Acrescenta os novos cortes ao histórico (sem duplicar o mesmo intervalo), mantendo os mais recentes. */
export function addSuggested(saved: SavedVideo, cuts: SuggestedCut[]): SavedVideo {
  const same = (a: Range, b: Range) => Math.abs(a.start - b.start) < 0.5 && Math.abs(a.end - b.end) < 0.5;
  const fresh = cuts.filter((c) => isRange(c) && !saved.suggested.some((s) => same(s, c)));
  return { ...saved, suggested: [...saved.suggested, ...fresh].slice(-MAX_SUGGESTED) };
}
