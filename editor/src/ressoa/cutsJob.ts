// RESSOA: o trabalho da etapa "Vídeo" (abrir, baixar, gerar cortes ou transcrever) vive aqui, fora da tela.
// Antes ficava dentro do componente: fechar a tela ou trocar de etapa escondia o trabalho (que seguia rodando)
// e a nova tentativa só dizia "já existe uma geração em andamento", sem % nem sinal de vida.
import { useSyncExternalStore } from "react";
import type { CutsProgressEvent, YoutubeProgressEvent } from "./types";

export type JobPhase = "idle" | "opening" | "download" | "cuts";
export type JobGoal = "cortes" | "legendar";

export interface CutsJob {
  phase: JobPhase;
  goal: JobGoal;
  /** Início do trabalho e da etapa atual (ms). */
  startedAt: number;
  stageAt: number;
  /** Último sinal de vida: evento de progresso ou troca de etapa (ms). */
  lastEventAt: number;
  download: YoutubeProgressEvent | null;
  cutStage: CutsProgressEvent | null;
  /** Pediram para cancelar: a etapa atual para e nada novo começa. */
  cancelRequested: boolean;
  /** Erro do último trabalho — fica guardado para quem reabrir a tela. */
  error: string;
}

export const IDLE_JOB: CutsJob = {
  phase: "idle", goal: "cortes", startedAt: 0, stageAt: 0, lastEventAt: 0,
  download: null, cutStage: null, cancelRequested: false, error: "",
};

export function jobStarted(goal: JobGoal, now: number): CutsJob {
  return { ...IDLE_JOB, phase: "opening", goal, startedAt: now, stageAt: now, lastEventAt: now };
}

export function jobPhase(job: CutsJob, phase: Exclude<JobPhase, "idle">, now: number): CutsJob {
  if (job.phase === "idle" || job.phase === phase) return job;
  return { ...job, phase, stageAt: now, lastEventAt: now, download: null, cutStage: null };
}

export function jobCutProgress(job: CutsJob, event: CutsProgressEvent, now: number): CutsJob {
  if (job.phase !== "cuts") return job;
  const stageChanged = event.stage !== job.cutStage?.stage;
  return { ...job, cutStage: event, stageAt: stageChanged ? now : job.stageAt, lastEventAt: now };
}

export function jobDownloadProgress(job: CutsJob, event: YoutubeProgressEvent, now: number): CutsJob {
  if (job.phase !== "download") return job;
  return { ...job, download: event, lastEventAt: now };
}

export function jobFinished(error = ""): CutsJob {
  return { ...IDLE_JOB, error };
}

/** % da etapa atual, quando ela informa (download, transcritor, transcrição no computador). */
export function jobPercent(job: CutsJob): number | null {
  if (job.phase === "download" && job.download?.type === "progress") return job.download.percent ?? 0;
  if (job.phase === "cuts" && typeof job.cutStage?.percent === "number") return job.cutStage.percent;
  return null;
}

let current: CutsJob = IDLE_JOB;
const listeners = new Set<() => void>();

export const cutsJob = {
  get: (): CutsJob => current,
  update(change: (job: CutsJob) => CutsJob): void {
    const next = change(current);
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Os eventos de progresso chegam mesmo com a tela fechada: escuta uma vez, para o app inteiro.
let wired = false;
function wireProgress(): void {
  if (wired || typeof window === "undefined" || !window.ressoaAPI) return;
  wired = true;
  window.ressoaAPI.onCutsProgress((event) => cutsJob.update((job) => jobCutProgress(job, event, Date.now())));
  window.ressoaAPI.onYoutubeProgress((event) => cutsJob.update((job) => jobDownloadProgress(job, event, Date.now())));
}

export function useCutsJob(): CutsJob {
  wireProgress();
  return useSyncExternalStore(subscribe, cutsJob.get);
}
