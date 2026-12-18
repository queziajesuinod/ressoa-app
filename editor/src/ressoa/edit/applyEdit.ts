import { timelineContent } from "../../core/projectTimelines";
import type { Clip, MediaAsset, Project, ProjectTimeline } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import { finalEmphasis, timelineWords, type CaptionEdits, type TranscriptWord } from "../captions/engine";
import type { CaptionTemplate } from "../captions/templates";
import type { FaceSample } from "./recorte";
import { applyVideoEffectsToContent, LOOKS, type Density, type LookId, type VideoEffectsOptions, type ZoomStrength } from "./videoEffects";
import { accentColor, ACCENT_STYLES, applyTransitionsToContent, chooseAccentTimes, joinTimes, type OverlayAccent, type TransitionOptions } from "./transitions";
import { applyMusicToContent, MOODS, NO_MUSIC, type MoodId, type MusicOptions } from "./music";
import { applySoundsToContent, findSound, NO_SOUNDS, planSoundCues, type SoundId, type SoundOptions, type SoundSlot } from "./sounds";

// RESSOA (Fase 6): MODELO DE EDIÇÃO — o que vai além da legenda (6a: cor, zoom, momento P&B; depois
// transições, sons e trilha). Aplicado em todos os cortes de uma vez, como a legenda.

export interface EditTemplate {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  video: VideoEffectsOptions;
  /** Fase 6b: acentos de transição (painel/flash de cor). */
  transitions: TransitionOptions;
  /** Fase 6c: sons de efeito nas transições, destaques e momento P&B. */
  sounds: SoundOptions;
  /** Fase 6d: trilha de fundo (o clima; a música em si é escolhida por projeto). */
  music: MusicOptions;
}

const ORANGE = "#F26B21";
const NO_TRANSITIONS: TransitionOptions = { enabled: false, style: "alternar", color: ORANGE, maxPerCut: 2 };

export const BUILT_IN_EDITS: readonly EditTemplate[] = [

  {
    id: "pregacao",
    name: "Pregação",
    description: "Cor de cinema quente, zoom nas frases com batida nas palavras de destaque e um momento P&B numa pergunta forte.",
    builtIn: true,
    video: { look: "cinema-quente", zoom: { enabled: true, density: "media", strength: "media", punchOnEmphasis: true }, momentoPB: true },
    transitions: { enabled: true, style: "alternar", color: ORANGE, maxPerCut: 2 },
    sounds: { enabled: true, transition: "sound-whoosh", emphasis: "nenhum", pb: "ressoa-boom", volume: 0.7, maxEmphasis: 0 },
    music: { enabled: true, mood: "inspirador", volume: 0.45, duckDb: 14, fadeIn: 0.8, fadeOut: 1.8 },
  },
  {
    id: "calmo",
    name: "Calmo",
    description: "Cor neutra e zoom suave e espaçado. Para ensino e momentos de oração.",
    builtIn: true,
    video: { look: "neutro", zoom: { enabled: true, density: "calma", strength: "suave", punchOnEmphasis: false }, momentoPB: false },
    transitions: NO_TRANSITIONS,
    sounds: NO_SOUNDS,
    music: { enabled: true, mood: "reflexivo", volume: 0.4, duckDb: 14, fadeIn: 1, fadeOut: 2 },
  },
  {
    id: "intenso",
    name: "Intenso",
    description: "Contraste forte, trocas de enquadramento frequentes e batidas nos destaques.",
    builtIn: true,
    video: { look: "contraste", zoom: { enabled: true, density: "intensa", strength: "forte", punchOnEmphasis: true }, momentoPB: true },
    transitions: { enabled: true, style: "alternar", color: ORANGE, maxPerCut: 4 },
    sounds: { enabled: true, transition: "sound-whoosh", emphasis: "sound-pop", pb: "sound-impact", volume: 0.8, maxEmphasis: 4 },
    music: { enabled: true, mood: "energetico", volume: 0.5, duckDb: 12, fadeIn: 0.4, fadeOut: 1.2 },
  },
  {
    id: "trailer",
    name: "Trailer",
    description: "Contraste de cinema, aproximações lentas e fortes, painéis escuros nas trocas.",
    builtIn: true,
    video: { look: "contraste", zoom: { enabled: true, density: "calma", strength: "forte", punchOnEmphasis: true }, momentoPB: false },
    transitions: { enabled: true, style: "painel", color: "#111111", maxPerCut: 2 },
    sounds: { enabled: true, transition: "ressoa-riser", emphasis: "ressoa-boom", pb: "ressoa-boom", volume: 0.8, maxEmphasis: 1 },
    music: { enabled: true, mood: "epico", volume: 0.55, duckDb: 12, fadeIn: 0.6, fadeOut: 2 },
  },
  {
    id: "documentario",
    name: "Documentário",
    description: "Cor natural, zoom quase imperceptível e sem acentos: o conteúdo fala.",
    builtIn: true,
    video: { look: "neutro", zoom: { enabled: true, density: "calma", strength: "suave", punchOnEmphasis: false }, momentoPB: false },
    transitions: { enabled: false, style: "alternar", color: "#F26B21", maxPerCut: 0 },
    sounds: NO_SOUNDS,
    music: { enabled: true, mood: "reflexivo", volume: 0.35, duckDb: 15, fadeIn: 1, fadeOut: 2 },
  },
  {
    id: "thriller",
    name: "Thriller",
    description: "Cor fria, trocas de enquadramento firmes, momento P&B e flash vermelho.",
    builtIn: true,
    video: { look: "frio", zoom: { enabled: true, density: "media", strength: "forte", punchOnEmphasis: true }, momentoPB: true },
    transitions: { enabled: true, style: "flash", color: "#B3001B", maxPerCut: 3 },
    sounds: { enabled: true, transition: "ressoa-swoosh", emphasis: "nenhum", pb: "ressoa-boom", volume: 0.8, maxEmphasis: 0 },
    music: { enabled: true, mood: "tenso", volume: 0.5, duckDb: 13, fadeIn: 0.8, fadeOut: 1.8 },
  },
  {
    id: "revista",
    name: "Revista",
    description: "Contraste limpo, zoom médio com batida nos destaques e painel coral.",
    builtIn: true,
    video: { look: "contraste", zoom: { enabled: true, density: "media", strength: "media", punchOnEmphasis: true }, momentoPB: false },
    transitions: { enabled: true, style: "painel", color: "#F25C54", maxPerCut: 2 },
    sounds: { enabled: true, transition: "sound-whoosh", emphasis: "sound-click", pb: "nenhum", volume: 0.7, maxEmphasis: 3 },
    music: { enabled: true, mood: "energetico", volume: 0.45, duckDb: 13, fadeIn: 0.5, fadeOut: 1.5 },
  },
  {
    id: "comedia",
    name: "Comédia",
    description: "Ritmo rápido: trocas frequentes, batidas nos destaques e acentos amarelos.",
    builtIn: true,
    video: { look: "neutro", zoom: { enabled: true, density: "intensa", strength: "forte", punchOnEmphasis: true }, momentoPB: false },
    transitions: { enabled: true, style: "alternar", color: "#FFD23F", maxPerCut: 4 },
    sounds: { enabled: true, transition: "sound-whoosh", emphasis: "sound-pop", pb: "sound-fall", volume: 0.8, maxEmphasis: 5 },
    music: { enabled: true, mood: "leve", volume: 0.5, duckDb: 12, fadeIn: 0.4, fadeOut: 1.2 },
  },
  {
    id: "sem-efeitos",
    name: "Sem efeitos",
    description: "Vídeo como foi gravado (tira cor e zoom aplicados antes).",
    builtIn: true,
    video: { look: "neutro", zoom: { enabled: false, density: "media", strength: "suave", punchOnEmphasis: false }, momentoPB: false },
    transitions: NO_TRANSITIONS,
    sounds: NO_SOUNDS,
    music: NO_MUSIC,
  },
  {
    id: "palco-vibrante",
    name: "Palco vibrante",
    description: "Da referência de culto: contraste quente, trocas de enquadramento perto/longe a cada frase, acentos de cor laranja (ou seus overlays) com whoosh nas trocas, a pessoa em silhueta branca na primeira troca e um momento P&B fechado numa pergunta, com a legenda em neon.",
    builtIn: true,
    video: { look: "contraste", zoom: { enabled: true, density: "media", strength: "forte", punchOnEmphasis: false }, momentoPB: true },
    transitions: { enabled: true, style: "misto", color: ORANGE, maxPerCut: 5, onJoins: true, silhouette: true },
    sounds: { enabled: true, transition: "sound-whoosh", emphasis: "nenhum", pb: "sound-impact", volume: 0.75, maxEmphasis: 0 },
    music: { enabled: true, mood: "inspirador", volume: 0.35, duckDb: 14, fadeIn: 0.8, fadeOut: 1.8 },
  },
];

const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** Valida um modelo de edição vindo de fora (arquivo salvo, IA): completa com o base. */
export function normalizeEdit(input: unknown, base: EditTemplate = BUILT_IN_EDITS[0]): EditTemplate {
  const t = (input && typeof input === "object" ? input : {}) as Partial<EditTemplate>;
  const v = (t.video && typeof t.video === "object" ? t.video : {}) as Partial<VideoEffectsOptions>;
  const z = (v.zoom && typeof v.zoom === "object" ? v.zoom : {}) as Partial<VideoEffectsOptions["zoom"]>;
  return {
    id: typeof t.id === "string" && t.id.trim() ? t.id.trim().slice(0, 60) : base.id,
    name: typeof t.name === "string" && t.name.trim() ? t.name.trim().slice(0, 60) : base.name,
    description: typeof t.description === "string" ? t.description.slice(0, 300) : base.description,
    builtIn: false,
    video: {
      look: pick(v.look, Object.keys(LOOKS) as LookId[], base.video.look),
      zoom: {
        enabled: typeof z.enabled === "boolean" ? z.enabled : base.video.zoom.enabled,
        density: pick(z.density, ["calma", "media", "intensa"] as Density[], base.video.zoom.density),
        strength: pick(z.strength, ["suave", "media", "forte"] as ZoomStrength[], base.video.zoom.strength),
        punchOnEmphasis: typeof z.punchOnEmphasis === "boolean" ? z.punchOnEmphasis : base.video.zoom.punchOnEmphasis,
      },
      momentoPB: typeof v.momentoPB === "boolean" ? v.momentoPB : base.video.momentoPB,
      // Opcional: só aparece se veio ou se a base tem (edições salvas antes continuam iguais).
      ...("hideJoins" in v || base.video.hideJoins !== undefined ? { hideJoins: typeof v.hideJoins === "boolean" ? v.hideJoins : base.video.hideJoins ?? true } : {}),
      ...("follow" in v || base.video.follow !== undefined ? { follow: typeof v.follow === "boolean" ? v.follow : base.video.follow ?? true } : {}),
    },
    transitions: normalizeTransitions(t.transitions, base.transitions ?? NO_TRANSITIONS),
    sounds: normalizeSounds(t.sounds, soundsBase(t, base)),
    music: normalizeMusic(t.music, t.music ? (base.music ?? NO_MUSIC) : (BUILT_IN_EDITS.find((b) => b.id === t.id)?.music ?? NO_MUSIC)),
  };
}

function normalizeMusic(input: unknown, base: MusicOptions): MusicOptions {
  const t = (input && typeof input === "object" ? input : {}) as Partial<MusicOptions>;
  const num = (v: unknown, min: number, max: number, fallback: number, step: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n)) / step) * step : fallback;
  };
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : base.enabled,
    mood: pick(t.mood, MOODS.map((m) => m.id) as MoodId[], base.mood),
    volume: num(t.volume, 0, 1, base.volume, 0.01),
    duckDb: num(t.duckDb, 6, 24, base.duckDb, 1),
    fadeIn: num(t.fadeIn, 0, 4, base.fadeIn, 0.1),
    fadeOut: num(t.fadeOut, 0, 6, base.fadeOut, 0.1),
  };
}

/** Modelo salvo antes da 6c: um modelo pronto volta com os sons dele; um próprio, sem sons. */
function soundsBase(t: Partial<EditTemplate>, base: EditTemplate): SoundOptions {
  if (t.sounds) return base.sounds ?? NO_SOUNDS;
  return BUILT_IN_EDITS.find((b) => b.id === t.id)?.sounds ?? NO_SOUNDS;
}

function normalizeSounds(input: unknown, base: SoundOptions): SoundOptions {
  const t = (input && typeof input === "object" ? input : {}) as Partial<SoundOptions>;
  const slot = (v: unknown, fallback: SoundSlot): SoundSlot =>
    v === "nenhum" ? "nenhum" : typeof v === "string" && findSound(v) ? (v as SoundId) : fallback;
  const volume = Number(t.volume);
  const max = Number(t.maxEmphasis);
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : base.enabled,
    transition: slot(t.transition, base.transition),
    emphasis: slot(t.emphasis, base.emphasis),
    pb: slot(t.pb, base.pb),
    volume: Number.isFinite(volume) ? Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100 : base.volume,
    maxEmphasis: Number.isFinite(max) ? Math.round(Math.min(6, Math.max(0, max))) : base.maxEmphasis,
  };
}

function normalizeTransitions(input: unknown, base: TransitionOptions): TransitionOptions {
  const t = (input && typeof input === "object" ? input : {}) as Partial<TransitionOptions>;
  const max = Number(t.maxPerCut);
  const overlays = Array.isArray(t.overlays) ? t.overlays.filter((x): x is string => typeof x === "string" && /^[a-f0-9]{16}$/.test(x)).slice(0, 60) : base.overlays;
  return {
    enabled: typeof t.enabled === "boolean" ? t.enabled : base.enabled,
    style: pick(t.style, ACCENT_STYLES, base.style),
    color: typeof t.color === "string" ? accentColor(t.color) : base.color,
    maxPerCut: Number.isFinite(max) ? Math.round(Math.min(6, Math.max(0, max))) : base.maxPerCut,
    // Fase 7 (opcionais: modelos salvos antes continuam iguais).
    ...("onJoins" in t || base.onJoins !== undefined ? { onJoins: typeof t.onJoins === "boolean" ? t.onJoins : base.onJoins ?? false } : {}),
    ...(overlays !== undefined ? { overlays } : {}),
    ...("silhouette" in t || base.silhouette !== undefined ? { silhouette: typeof t.silhouette === "boolean" ? t.silhouette : base.silhouette ?? false } : {}),
  };
}

export type EditScope = "atual" | "cortes";

export interface EditResult {
  project: Project;
  timelines: number;
  beats: number;
  pbMoments: number;
  accents: number;
  /** Fase 7: overlays diferentes da biblioteca usados. */
  overlays: number;
  sounds: number;
  /** Cortes que receberam a trilha. */
  music: number;
  skipped: string[];
}

const hasVideo = (clips: ProjectTimeline["clips"], asset: Pick<MediaAsset, "id">) => clips.some((c) => c.assetId === asset.id && !c.text);

/** Pausas do vídeo original levadas ao tempo do timeline, dentro de cada trecho de vídeo. */
export function timelineSilences(videos: Pick<Clip, "start" | "duration" | "sourceIn" | "speed">[], silences: { start: number; end: number }[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const v of videos) {
    const speed = v.speed > 0 ? v.speed : 1;
    const from = v.sourceIn;
    const to = v.sourceIn + v.duration * speed;
    for (const s of silences) {
      if (s.end <= from || s.start >= to) continue;
      out.push({ start: v.start + (Math.max(s.start, from) - from) / speed, end: v.start + (Math.min(s.end, to) - from) / speed });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Aplica o modelo de edição aos cortes (o vídeo completo de 2 h fica como está). */
export function applyEditToProject(project: Project, input: {
  asset: Pick<MediaAsset, "id"> & Partial<Pick<MediaAsset, "width" | "height">>;
  /** Maior rosto em cada instante do vídeo (para sempre enquadrar quem fala). */
  faces?: FaceSample[];
  transcript: TranscriptWord[];
  captionTemplate: CaptionTemplate;
  edits?: CaptionEdits;
  edit: EditTemplate;
  scope: EditScope;
  /** Imagem de cor sólida já importada (necessária se houver acentos de transição). */
  solidAsset?: MediaAsset | null;
  /** Sons de efeito já importados (os de soundsInUse). */
  soundAssets?: Partial<Record<SoundId, MediaAsset>>;
  /** Música escolhida para a trilha (null: sem música escolhida). */
  musicAsset?: MediaAsset | null;
  /** Pausas reais da fala (segundos do vídeo original), medidas no áudio: a trilha sobe nelas. */
  silences?: { start: number; end: number }[];
  /** Fase 7: overlays da biblioteca já importados (com o pico de cada um). */
  overlays?: OverlayAccent[];
}): EditResult {
  const { asset, transcript, captionTemplate, edits = {}, edit, scope, solidAsset = null } = input;
  // Som já presente no projeto (mesmo arquivo) é reaproveitado em vez de duplicado.
  const soundAssets = Object.fromEntries(Object.entries(input.soundAssets ?? {}).map(([k, a]) =>
    [k, a && (project.assets.find((p) => p.path === a.path) ?? a)])) as Partial<Record<SoundId, MediaAsset>>;
  const musicAsset = input.musicAsset
    ? (project.assets.find((p) => p.path === input.musicAsset!.path) ?? input.musicAsset)
    : null;
  // Overlay já presente no projeto (mesmo arquivo) é reaproveitado em vez de duplicado.
  const overlays = (input.overlays ?? []).map((o) => ({ ...o, asset: project.assets.find((p) => p.path === o.asset.path) ?? o.asset }));
  const usedOverlays = new Set<string>();
  let accents = 0;
  let sounds = 0;
  let music = 0;
  const skipped: string[] = [];
  let timelines = 0;
  let beats = 0;
  let pbMoments = 0;

  /** Conteúdo novo, ou null quando o timeline fica como está. */
  const run = (name: string, content: ReturnType<typeof timelineContent>) => {
    if (name === FULL_VIDEO_TIMELINE_NAME || !hasVideo(content.clips, asset)) {
      skipped.push(name);
      return null;
    }
    const words = timelineWords(content, asset, transcript, edits.corrections);
    const emphasis = finalEmphasis(words, captionTemplate, edits);
    const follow = input.faces?.length && asset.width && asset.height ? { asset: { width: asset.width, height: asset.height }, faces: input.faces } : undefined;
    const result = applyVideoEffectsToContent(content, asset, words, emphasis, edit.video, follow);
    timelines += 1;
    beats += result.beats;
    if (result.pb) pbMoments += 1;
    const videos = result.content.clips.filter((c) => c.assetId === asset.id && !c.text);
    const start = Math.min(...videos.map((c) => c.start));
    const end = Math.max(...videos.map((c) => c.start + c.duration));
    const joins = edit.transitions.onJoins ? joinTimes(videos, result.content.fps) : [];
    const times = edit.transitions.enabled ? chooseAccentTimes(result.beatTimes, result.pb, start, end, edit.transitions.maxPerCut, joins) : [];
    const withAccents = applyTransitionsToContent(result.content, times, edit.transitions, solidAsset, videos[0]?.trackId, overlays, timelines);
    accents += withAccents.accents;
    withAccents.overlaysUsed.forEach((id) => usedOverlays.add(id));
    const cues = planSoundCues({
      options: edit.sounds, start, end, accentTimes: withAccents.accents ? times : [], beatTimes: result.beatTimes,
      emphasisTimes: words.filter((w) => emphasis.has(w.key)).map((w) => w.start), pbStart: result.pb?.start ?? null,
    });
    const withSounds = applySoundsToContent(withAccents.content, cues, soundAssets, edit.sounds, { start, end });
    sounds += withSounds.sounds;
    const withMusic = applyMusicToContent(withSounds.content, musicAsset, edit.music, { start, end }, words, timelineSilences(videos, input.silences ?? []));
    if (withMusic.placed) music += 1;
    return withMusic.content;
  };

  const root = run(project.activeTimeline?.name ?? "", timelineContent(project));
  const others = (project.otherTimelines ?? []).map((t) => {
    if (scope !== "cortes") return t;
    const content = run(t.name, timelineContent(t));
    return content ? { ...t, ...content } : t;
  });
  const usesSolid = (content: { clips: Clip[] }) => !!solidAsset && content.clips.some((c) => c.assetId === solidAsset.id);
  const needsSolid = accents > 0 && solidAsset && !project.assets.some((a) => a.id === solidAsset.id)
    && [root ?? project, ...others].some((c) => usesSolid(c as { clips: Clip[] }));
  const overlayAssets = overlays.filter((o) => usedOverlays.has(o.id) && !project.assets.some((p) => p.id === o.asset.id)).map((o) => o.asset);
  const added = [
    ...(needsSolid ? [solidAsset] : []),
    ...overlayAssets.filter((a, i, all) => all.findIndex((x) => x.id === a.id) === i),
    ...(sounds > 0 ? Object.values(soundAssets).filter((a): a is MediaAsset => !!a && !project.assets.some((p) => p.id === a.id)) : []),
    ...(music > 0 && musicAsset && !project.assets.some((p) => p.id === musicAsset.id) ? [musicAsset] : []),
  ];
  const assets = added.length ? [...project.assets, ...added] : project.assets;
  return { project: { ...project, ...(root ?? {}), assets, otherTimelines: others }, timelines, beats, pbMoments, accents, overlays: usedOverlays.size, sounds, music, skipped };
}

// ---- Minhas edições (módulos de edição salvos, ex.: vindos do Estudar edição) ----
const SAVED_EDITS_KEY = "ressoa.savedEdits";
export const MAX_SAVED_EDITS = 30;

export function loadSavedEdits(): EditTemplate[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_EDITS_KEY) || "[]");
    return Array.isArray(list)
      ? list.filter((t) => t && typeof t === "object" && typeof t.id === "string").slice(0, MAX_SAVED_EDITS).map((t) => ({ ...normalizeEdit(t), builtIn: false }))
      : [];
  } catch {
    return [];
  }
}

export function saveCustomEdit(edit: EditTemplate): EditTemplate[] {
  const next = [{ ...edit, builtIn: false }, ...loadSavedEdits().filter((t) => t.id !== edit.id)].slice(0, MAX_SAVED_EDITS);
  localStorage.setItem(SAVED_EDITS_KEY, JSON.stringify(next));
  return next;
}

export function deleteCustomEdit(id: string): EditTemplate[] {
  const next = loadSavedEdits().filter((t) => t.id !== id);
  localStorage.setItem(SAVED_EDITS_KEY, JSON.stringify(next));
  return next;
}

// ---- Onde fica guardado ----
const EDIT_KEY = (projectId: string) => `ressoa.editStyle.${projectId}`;

export function loadProjectEdit(projectId: string): EditTemplate {
  try {
    const raw = localStorage.getItem(EDIT_KEY(projectId));
    if (raw) return normalizeEdit(JSON.parse(raw));
  } catch {
    /* modelo corrompido: volta ao padrão */
  }
  return BUILT_IN_EDITS[0];
}

export function saveProjectEdit(projectId: string, edit: EditTemplate): void {
  localStorage.setItem(EDIT_KEY(projectId), JSON.stringify(edit));
}
