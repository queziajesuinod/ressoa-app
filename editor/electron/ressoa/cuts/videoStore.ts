// RESSOA: o que fica guardado por vídeo depois de gerar cortes (userData/transcripts/<sha>.json).
// Serve ao "Legendar" (palavras) e ao "Mais cortes" (frases, momentos de fala e o que a IA já
// sugeriu — para nunca sugerir de novo). Partes puras: testáveis sem Electron.

export interface TimedWord { word: string; start: number; end: number }
export interface TimedSegment { start: number; end: number; text: string }
export interface Range { start: number; end: number }
export interface SuggestedCut { start: number; end: number; title: string; hook: string }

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
  /** Tudo que a IA já sugeriu para este vídeo, inclusive cortes que a pessoa apagou. */
  suggested: SuggestedCut[];
}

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
    suggested: Array.isArray(d.suggested)
      ? (d.suggested as SuggestedCut[]).filter(isRange).map((s) => ({ start: s.start, end: s.end, title: text(s.title, 200), hook: text(s.hook, 300) }))
      : [],
  };
}

/** Tira os cortes que se sobrepõem a algo já sugerido (garantia do lado do app). */
export function withoutSuggested<T extends Range>(saved: SavedVideo, cuts: T[]): T[] {
  const overlaps = (a: Range, b: Range) => Math.max(a.start, b.start) < Math.min(a.end, b.end) - 0.5;
  return cuts.filter((c) => !saved.suggested.some((s) => overlaps(s, c)));
}

/** Acrescenta os novos cortes ao histórico (sem duplicar o mesmo intervalo), mantendo os mais recentes. */
export function addSuggested(saved: SavedVideo, cuts: SuggestedCut[]): SavedVideo {
  const same = (a: Range, b: Range) => Math.abs(a.start - b.start) < 0.5 && Math.abs(a.end - b.end) < 0.5;
  const fresh = cuts.filter((c) => isRange(c) && !saved.suggested.some((s) => same(s, c)));
  return { ...saved, suggested: [...saved.suggested, ...fresh].slice(-MAX_SUGGESTED) };
}
