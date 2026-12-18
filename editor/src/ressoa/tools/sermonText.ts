import { createClip, createTrack, id, snapToFrame } from "../../core/model";
import type { Clip, Keyframe, Project, TextStyle, Track } from "../../core/types";
import type { CaptionFontSpec } from "../captions/templates";

// RESSOA: TEXTOS PRONTOS PARA CORTE DE PREGAÇÃO (aba Texto das Ferramentas). Cada modelo já sabe
// onde entra (início, ponto atual ou fim do corte), quanto tempo fica e onde fica na tela — fora da
// faixa da legenda. Os dados do projeto (quem fala, igreja, série, @) ficam guardados por projeto.

export interface SermonInfo {
  speaker: string;
  church: string;
  series: string;
  handle: string;
  verse: string;
  reference: string;
}

export type SermonTextKind = "gancho" | "nome" | "versiculo" | "pergunta" | "serie" | "siga" | "amem" | "envie";

export interface SermonTextDef {
  id: SermonTextKind;
  name: string;
  hint: string;
  /** Onde o texto entra no corte. */
  when: "inicio" | "ponto" | "fim";
}

export const SERMON_TEXTS: readonly SermonTextDef[] = [
  { id: "gancho", name: "Gancho", hint: "Título grande nos 3 primeiros segundos (vem do título do corte).", when: "inicio" },
  { id: "nome", name: "Quem fala", hint: "Nome e igreja no alto, por 4 segundos.", when: "ponto" },
  { id: "versiculo", name: "Versículo", hint: "Texto bíblico com a referência, num cartão.", when: "ponto" },
  { id: "pergunta", name: "Pergunta forte", hint: "Frase em destaque amarelo, com entrada em pop.", when: "ponto" },
  { id: "serie", name: "Série ou tema", hint: "Etiqueta pequena no topo, no começo do corte.", when: "inicio" },
  { id: "siga", name: "Siga para mais", hint: "Chamada nos 3 últimos segundos (com o @, se tiver).", when: "fim" },
  { id: "amem", name: "Comente AMÉM", hint: "Chamada nos 3 últimos segundos.", when: "fim" },
  { id: "envie", name: "Envie para alguém", hint: "Chamada nos 3 últimos segundos.", when: "fim" },
];

export const TEXT_TRACK_NAME = "Textos";
export const EMPTY_SERMON_INFO: SermonInfo = { speaker: "", church: "", series: "", handle: "", verse: "", reference: "" };

const KEY = (projectId: string) => `ressoa.textInfo.${projectId}`;
const LIMITS: Record<keyof SermonInfo, number> = { speaker: 60, church: 80, series: 60, handle: 40, verse: 400, reference: 40 };

/** Limpa o que veio do armazenamento (só texto, com tamanho máximo). */
export function normalizeSermonInfo(input: unknown): SermonInfo {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = { ...EMPTY_SERMON_INFO };
  for (const key of Object.keys(LIMITS) as (keyof SermonInfo)[]) {
    const v = raw[key];
    out[key] = typeof v === "string" ? v.slice(0, LIMITS[key]) : "";
  }
  return out;
}

export function loadSermonInfo(projectId: string): SermonInfo {
  try {
    const saved = localStorage.getItem(KEY(projectId));
    return saved ? normalizeSermonInfo(JSON.parse(saved)) : { ...EMPTY_SERMON_INFO };
  } catch {
    return { ...EMPTY_SERMON_INFO };
  }
}

export function saveSermonInfo(projectId: string, info: SermonInfo): void {
  localStorage.setItem(KEY(projectId), JSON.stringify(normalizeSermonInfo(info)));
}

/** "Corte 3 — Jesus não disse" ou "3 — Jesus não disse" → "Jesus não disse". */
export function hookFromTimeline(name: string | undefined): string {
  return (name ?? "").replace(/^\s*(corte\s*)?\d+\s*[—–:-]\s*/i, "").trim();
}

/** Quebra o texto em linhas de até `max` letras (o texto do editor não quebra sozinho). */
export function wrapLines(text: string, max: number): string {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > max) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
  }
  return lines.join("\n");
}

const handleText = (handle: string) => {
  const h = handle.trim().replace(/^@+/, "");
  return h ? `@${h}` : "";
};

export interface SermonTextContext {
  width: number;
  height: number;
  fps: number;
  playhead: number;
  /** Fim do corte (segundos). */
  end: number;
  /** Título do corte, para o gancho. */
  hook: string;
  /** Fontes da legenda do projeto (os textos combinam com ela). */
  fonts: { base: CaptionFontSpec; emphasis: CaptionFontSpec };
}

interface Layout {
  text: string;
  start: number;
  duration: number;
  /** Altura em fração da tela, a partir do centro (negativo = acima). */
  y: number;
  style: Partial<TextStyle>;
  pop?: boolean;
}

const FINAL_SECONDS = 3;

function layout(kind: SermonTextKind, info: SermonInfo, ctx: SermonTextContext): Layout {
  const base = ctx.fonts.base;
  const strong: Partial<TextStyle> = { fontFamily: base.family, weight: Math.max(700, base.weight), bold: true, italic: false };
  const card = { background: "#0A0C12B8", backgroundRadius: 0.35, strokeWidth: 0, stroke: "#000000" };
  const finalStart = Math.max(0, ctx.end - FINAL_SECONDS);
  switch (kind) {
    case "gancho": {
      const text = ctx.hook.trim();
      if (!text) throw new Error("Este corte não tem título. Escreva o gancho depois de adicionar, ou dê um nome ao corte.");
      return { text: wrapLines(text.toUpperCase(), 18), start: 0, duration: 3, y: -0.3, pop: true, style: { ...strong, ...card, fontSize: 78, color: "#FFFFFF" } };
    }
    case "nome": {
      const speaker = info.speaker.trim();
      if (!speaker) throw new Error("Escreva quem fala (em Dados do corte) para usar este texto.");
      const text = [speaker.toUpperCase(), info.church.trim()].filter(Boolean).join("\n");
      return { text, start: ctx.playhead, duration: 4, y: -0.36, style: { ...strong, ...card, fontSize: 46, color: "#FFFFFF" } };
    }
    case "versiculo": {
      const verse = info.verse.trim();
      if (!verse) throw new Error("Escreva o versículo (em Dados do corte) para usar este texto.");
      const reference = info.reference.trim();
      const body = wrapLines(`“${verse.replace(/^["“]|["”]$/g, "")}”`, 28);
      const words = verse.split(/\s+/).length;
      return {
        text: reference ? `${body}\n— ${reference}` : body,
        start: ctx.playhead, duration: Math.min(12, Math.max(5, words * 0.4)), y: -0.2,
        style: { ...card, fontFamily: ctx.fonts.emphasis.family, weight: ctx.fonts.emphasis.weight, bold: ctx.fonts.emphasis.weight >= 600, italic: true, fontSize: 48, color: "#FFFFFF" },
      };
    }
    case "pergunta":
      return {
        text: "E SE DEUS ESTIVER\nESPERANDO POR VOCÊ?", start: ctx.playhead, duration: 3.5, y: -0.26, pop: true,
        style: { ...strong, fontSize: 72, color: "#FFD84D", stroke: "#000000", strokeWidth: 7, background: "transparent" },
      };
    case "serie": {
      const series = info.series.trim();
      if (!series) throw new Error("Escreva a série ou o tema (em Dados do corte) para usar este texto.");
      return { text: series.toUpperCase(), start: 0, duration: 4, y: -0.42, style: { ...strong, fontSize: 36, color: "#111111", background: "#FFD84D", backgroundRadius: 0.5, strokeWidth: 0, letterSpacing: 0.06 } };
    }
    case "siga": {
      const handle = handleText(info.handle);
      return { text: handle ? `SIGA ${handle}\nPARA MAIS` : "SIGA PARA MAIS", start: finalStart, duration: ctx.end - finalStart, y: -0.28, pop: true, style: { ...strong, fontSize: 64, color: "#111111", background: "#FFFFFF", backgroundRadius: 0.35, strokeWidth: 0 } };
    }
    case "amem":
      return { text: "COMENTE\nAMÉM", start: finalStart, duration: ctx.end - finalStart, y: -0.28, pop: true, style: { ...strong, fontSize: 72, color: "#111111", background: "#FFFFFF", backgroundRadius: 0.35, strokeWidth: 0 } };
    case "envie":
      return { text: "ENVIE PARA ALGUÉM\nQUE PRECISA OUVIR ISSO", start: finalStart, duration: ctx.end - finalStart, y: -0.28, pop: true, style: { ...strong, fontSize: 54, color: "#111111", background: "#FFFFFF", backgroundRadius: 0.35, strokeWidth: 0 } };
  }
}

const popKeys = (): Keyframe[] => [
  { id: id(), time: 0, property: "scale", value: 0.6, easing: "easeOut" },
  { id: id(), time: 0.25, property: "scale", value: 1.06, easing: "easeInOut" },
  { id: id(), time: 0.4, property: "scale", value: 1, easing: "linear" },
];

/** O clipe de texto do modelo, pronto para a faixa `trackId`. Erro claro se faltar um dado. */
export function sermonTextClip(kind: SermonTextKind, info: SermonInfo, ctx: SermonTextContext, trackId: string): Clip {
  const l = layout(kind, info, ctx);
  const start = snapToFrame(Math.max(0, l.start), ctx.fps);
  const duration = snapToFrame(Math.max(0.5, l.duration), ctx.fps);
  const clip = createClip(undefined, trackId, start, ctx.fps);
  const scale = Math.min(ctx.width / 1080, ctx.height / 1920);
  clip.text = {
    ...clip.text!,
    align: "center",
    ...l.style,
    text: l.text,
    fontSize: Math.round((l.style.fontSize ?? 60) * scale),
    strokeWidth: (l.style.strokeWidth ?? 0) * scale,
  };
  clip.name = l.text.replaceAll("\n", " ");
  clip.duration = duration;
  clip.transform = { ...clip.transform, y: Math.round(l.y * ctx.height) };
  clip.fadeIn = 0.25;
  clip.fadeOut = 0.3;
  if (l.pop) clip.keyframes = popKeys();
  return clip;
}

/** Põe o texto na faixa "Textos" (criada no topo, acima da legenda, se ainda não existir). */
export function addSermonText(project: Project, kind: SermonTextKind, info: SermonInfo, ctx: SermonTextContext): { project: Project; clip: Clip } {
  const existing = project.tracks.find((t) => t.kind === "text" && t.name === TEXT_TRACK_NAME && !t.locked);
  const track: Track = existing ?? createTrack("text", TEXT_TRACK_NAME);
  const clip = sermonTextClip(kind, info, ctx, track.id);
  return {
    project: { ...project, tracks: existing ? project.tracks : [track, ...project.tracks], clips: [...project.clips, clip] },
    clip,
  };
}
