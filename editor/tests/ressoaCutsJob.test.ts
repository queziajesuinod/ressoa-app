import { describe, expect, it } from "vitest";
import { IDLE_JOB, cutsJob, jobCutProgress, jobDownloadProgress, jobFinished, jobPercent, jobPhase, jobStarted } from "../src/ressoa/cutsJob";

// RESSOA: o trabalho da etapa Vídeo fica fora da tela — fechar e reabrir mostra onde parou.

describe("andamento do trabalho da etapa Vídeo", () => {
  it("começa abrindo o vídeo e guarda quando começou", () => {
    const job = jobStarted("cortes", 1000);
    expect(job).toMatchObject({ phase: "opening", goal: "cortes", startedAt: 1000, stageAt: 1000, lastEventAt: 1000, error: "" });
  });

  it("troca de etapa zera o progresso da anterior e conta o tempo da nova", () => {
    const downloading = jobPhase(jobStarted("cortes", 0), "download", 5000);
    const withPercent = jobDownloadProgress(downloading, { type: "progress", part: 1, downloaded: null, percent: 40, total: null, speed: null, eta: null }, 6000);
    expect(jobPercent(withPercent)).toBe(40);
    const cutting = jobPhase(withPercent, "cuts", 9000);
    expect(cutting).toMatchObject({ phase: "cuts", stageAt: 9000, download: null, cutStage: null });
    expect(jobPercent(cutting)).toBeNull();
  });

  it("mostra a % da transcrição e só reinicia o tempo da etapa quando a etapa muda", () => {
    const cutting = jobPhase(jobStarted("cortes", 0), "cuts", 1000);
    const a = jobCutProgress(cutting, { stage: "transcribe", percent: 10 }, 2000);
    const b = jobCutProgress(a, { stage: "transcribe", percent: 35 }, 8000);
    expect(jobPercent(b)).toBe(35);
    expect(b.stageAt).toBe(2000);
    expect(b.lastEventAt).toBe(8000);
    const c = jobCutProgress(b, { stage: "suggest" }, 9000);
    expect(c.stageAt).toBe(9000);
    expect(jobPercent(c)).toBeNull();
  });

  it("ignora progresso que não é desta etapa (ex.: Retranscrever em outra tela)", () => {
    expect(jobCutProgress(IDLE_JOB, { stage: "transcribe", percent: 50 }, 1)).toBe(IDLE_JOB);
    const opening = jobStarted("cortes", 0);
    expect(jobCutProgress(opening, { stage: "audio" }, 5)).toBe(opening);
    expect(jobPhase(IDLE_JOB, "cuts", 5)).toBe(IDLE_JOB);
  });

  it("ao terminar volta a parado e guarda o erro para quem reabrir a tela", () => {
    expect(jobFinished("Geração de cortes cancelada.")).toEqual({ ...IDLE_JOB, error: "Geração de cortes cancelada." });
    expect(jobFinished()).toEqual(IDLE_JOB);
  });

  it("o estado é síncrono (um 2º clique já vê que está ocupado)", () => {
    cutsJob.update(() => jobStarted("legendar", 0));
    expect(cutsJob.get().phase).toBe("opening");
    cutsJob.update((j) => ({ ...j, cancelRequested: true }));
    expect(cutsJob.get().cancelRequested).toBe(true);
    cutsJob.update(() => jobFinished());
    expect(cutsJob.get()).toEqual(IDLE_JOB);
  });
});
