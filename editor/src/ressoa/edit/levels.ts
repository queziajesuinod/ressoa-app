import { timelineContent } from "../../core/projectTimelines";
import type { Project, ProjectTimeline } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import { MUSIC_TRACK_NAME } from "./music";

// RESSOA: NÍVEIS MEDIDOS, como no mixa.py da fabrica (ideia, não código): a voz de cada corte vai a
// um alvo fixo (dois cortes com 2 dB de diferença soam como falha de gravação quando emendados) e a
// trilha fica 13 dB abaixo da voz — onde ela sustenta sem disputar. Medido, não chutado: o volume
// dos clipes é lido pelo ffmpeg (ebur128, a mesma análise do "normalizar volume" do editor).

/** Alvo da voz (LUFS). A exportação depois leva o corte inteiro a −14 (padrão das redes). */
export const VOICE_LUFS = -16;
/** A trilha fica este tanto abaixo da voz. */
export const MUSIC_BELOW_VOICE_DB = 13;
/** O volume 0,5 da trilha (padrão do controle) é a referência: o ganho medido compensa os −6 dB dele. */
const REFERENCE_MUSIC_VOLUME = 0.5;
/** Faixa aceita pelo editor para o ganho medido. */
const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 18;

export interface LevelPlan {
  timelineId: string;
  /** Trechos de voz (o vídeo do corte). */
  voiceIds: string[];
  /** Pedaços da trilha. */
  musicIds: string[];
}

const clampGain = (db: number) => Math.round(Math.min(MAX_GAIN_DB, Math.max(MIN_GAIN_DB, db)) * 100) / 100;

/** Ganho final da trilha: o que leva ao alvo, compensando o volume de referência do controle. */
export const musicGainDb = (measuredGainDb: number) => clampGain(measuredGainDb + 20 * Math.log10(1 / REFERENCE_MUSIC_VOLUME));
export const voiceGainDb = (measuredGainDb: number) => clampGain(measuredGainDb);

function planFor(id: string, name: string, content: ReturnType<typeof timelineContent>, assetId: string): LevelPlan | null {
  if (name === FULL_VIDEO_TIMELINE_NAME) return null;
  const musicTrack = content.tracks.find((t) => t.kind === "audio" && t.name === MUSIC_TRACK_NAME);
  const voiceIds = content.clips.filter((c) => c.assetId === assetId && !c.text && !c.muted).map((c) => c.id);
  const musicIds = musicTrack ? content.clips.filter((c) => c.trackId === musicTrack.id && c.assetId).map((c) => c.id) : [];
  return voiceIds.length ? { timelineId: id, voiceIds, musicIds } : null;
}

/** O que medir em cada corte do alcance (o aberto, ou todos os cortes). */
export function levelPlans(project: Project, assetId: string, scope: "atual" | "cortes"): LevelPlan[] {
  const plans: (LevelPlan | null)[] = [];
  if (project.activeTimeline) plans.push(planFor(project.activeTimeline.id, project.activeTimeline.name, timelineContent(project), assetId));
  if (scope === "cortes") {
    for (const t of project.otherTimelines ?? []) plans.push(planFor(t.id, t.name, timelineContent(t), assetId));
  }
  return plans.filter((p): p is LevelPlan => !!p);
}

/** Projeto com UM timeline (o pedido) na raiz: a análise do editor mede os clipes da raiz. */
export function projectForTimeline(project: Project, timelineId: string): Project {
  // Um timeline só: a ordem dele vira 0 (com a ordem original, ex. 4, a validação recusava e o volume não era medido).
  if (project.activeTimeline?.id === timelineId) return { ...project, activeTimeline: { ...project.activeTimeline, index: 0 }, otherTimelines: [] };
  const t = (project.otherTimelines ?? []).find((x) => x.id === timelineId);
  if (!t) throw new Error("Timeline não encontrado.");
  return {
    ...project,
    ...timelineContent(t),
    activeTimeline: { id: t.id, name: t.name, index: 0 },
    otherTimelines: [],
  };
}

/** Grava os ganhos medidos nos clipes (em qualquer timeline). */
export function applyLevels(project: Project, gains: Map<string, number>, volumes: Map<string, number> = new Map()): Project {
  if (!gains.size) return project;
  const patch = <T extends { clips: Project["clips"] }>(c: T): T => ({
    ...c,
    clips: c.clips.map((clip) => (gains.has(clip.id)
      ? { ...clip, audioGainDb: gains.get(clip.id), ...(volumes.has(clip.id) ? { volume: volumes.get(clip.id)! } : {}) }
      : clip)),
  });
  return {
    ...patch(project),
    otherTimelines: (project.otherTimelines ?? []).map((t: ProjectTimeline) => patch(t)),
  };
}

type Analyze = (jobId: string, project: Project, request: { mode: "normalize"; clipIds: string[]; targetLufs: number }) =>
  Promise<{ mode: string; measurements?: { clipId: string; gainDb: number }[] }>;

/**
 * Mede voz e trilha de cada corte e devolve o projeto com os ganhos: voz no alvo, trilha 13 dB abaixo.
 * Um corte que falhar fica como estava (os outros seguem).
 */
export async function levelAudio(
  project: Project, assetId: string, scope: "atual" | "cortes", analyze: Analyze,
  /** Volume da trilha escolhido no controle (o ajuste fixo por faixa deixa de valer: agora é medido). */
  musicVolume?: number,
): Promise<{ project: Project; leveled: number }> {
  const volumes = new Map<string, number>();
  const gains = new Map<string, number>();
  let leveled = 0;
  for (const plan of levelPlans(project, assetId, scope)) {
    try {
      const temp = projectForTimeline(project, plan.timelineId);
      // eslint-disable-next-line no-await-in-loop
      const voice = await analyze(crypto.randomUUID(), temp, { mode: "normalize", clipIds: plan.voiceIds, targetLufs: VOICE_LUFS });
      for (const m of voice.measurements ?? []) if (Number.isFinite(m.gainDb)) gains.set(m.clipId, voiceGainDb(m.gainDb));
      if (plan.musicIds.length) {
        // eslint-disable-next-line no-await-in-loop
        const music = await analyze(crypto.randomUUID(), temp, { mode: "normalize", clipIds: plan.musicIds, targetLufs: VOICE_LUFS - MUSIC_BELOW_VOICE_DB });
        for (const m of music.measurements ?? []) {
          if (!Number.isFinite(m.gainDb)) continue;
          gains.set(m.clipId, musicGainDb(m.gainDb));
          if (musicVolume !== undefined) volumes.set(m.clipId, Math.min(1, Math.max(0, musicVolume)));
        }
      }
      leveled += 1;
    } catch (err) {
      console.warn("[ressoa] não deu para medir o volume deste corte:", plan.timelineId, err);
    }
  }
  return { project: applyLevels(project, gains, volumes), leveled };
}
