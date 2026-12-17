// RESSOA: galeria de cortes e Publicar.
import { describe, expect, it } from "vitest";
import type { ExportProgress, MediaAsset, Project } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { cutCards, cutsToPublish, projectForCut, publishFileName } from "../src/ressoa/workspace/cuts";
import { publishCuts } from "../src/ressoa/workspace/publish";

const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
const words = Array.from({ length: 1200 }, (_, i) => ({ word: `p${i}`, start: i * 0.45, end: i * 0.45 + 0.35 }));
const project = () => buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [
  { start: 100, end: 140, title: "Deus não desiste" }, { start: 200, end: 245, title: "A/pedra: de Jacó?" }, { start: 300, end: 340, title: "Fé" },
] });

describe("galeria de cortes", () => {
  it("lista os cortes com título, duração e situação; o vídeo completo é separado", () => {
    const p = project();
    const ids = cutCards(p, {}).map((c) => c.id);
    const cards = cutCards(p, { [ids[1]]: "aprovado", [ids[2]]: "descartado" });
    expect(cards).toHaveLength(4);
    expect(cards[0]).toMatchObject({ title: "Deus não desiste", status: "revisar", active: true, isFull: false });
    expect(cards[0].duration).toBeGreaterThan(30);
    expect(cards[1].status).toBe("aprovado");
    expect(cards[3].isFull).toBe(true);
    expect(cards[0].preview.length).toBeGreaterThan(0);
  });

  it("publica os aprovados; sem aprovados, todos os não descartados (nunca o vídeo completo)", () => {
    const p = project();
    const ids = cutCards(p, {}).map((c) => c.id);
    expect(cutsToPublish(cutCards(p, { [ids[1]]: "aprovado" })).map((c) => c.id)).toEqual([ids[1]]);
    expect(cutsToPublish(cutCards(p, { [ids[2]]: "descartado" })).map((c) => c.id)).toEqual([ids[0], ids[1]]);
  });

  it("nome de arquivo seguro e abrir outro corte sem mexer no projeto", () => {
    expect(publishFileName(1, 'A/pedra: de "Jacó"?')).toBe("02 - A pedra de Jacó");
    expect(publishFileName(0, "   ")).toBe("01 - corte");
    const p = project();
    const second = cutCards(p, {})[1];
    const opened = projectForCut(p, second.id);
    expect(opened.activeTimeline!.id).toBe(second.id);
    expect(p.activeTimeline!.id).not.toBe(second.id);
  });
});

describe("Publicar", () => {
  function fakeApi(failOn?: number) {
    const listeners = new Set<(e: ExportProgress) => void>();
    const exported: { project: Project; path: string }[] = [];
    let n = 0;
    return {
      exported,
      api: {
        publishFolder: async (names: string[]) => ({ folder: "D:\\Cortes", paths: names.map((x) => `D:\\Cortes\\${x}.mp4`) }),
        onExportProgress: (cb: (e: ExportProgress) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
        exportProject: async (proj: Project, options: { path: string }) => {
          const jobId = `job${n++}`;
          exported.push({ project: proj, path: options.path });
          const fail = failOn === exported.length - 1;
          setTimeout(() => {
            for (const l of [...listeners]) l({ jobId, progress: 0.5, status: "rendering" });
            for (const l of [...listeners]) l({ jobId, progress: 1, status: fail ? "error" : "complete", message: fail ? "disco cheio" : undefined });
          }, 0);
          return { jobId };
        },
      },
    };
  }

  it("exporta um arquivo por corte, em fila; um erro não para os outros", async () => {
    const p = project();
    const ids = cutCards(p, {}).filter((c) => !c.isFull).map((c) => c.id);
    const { api, exported } = fakeApi(1);
    const states: string[] = [];
    const result = await publishCuts({ api: api as never, project: p, statuses: {}, ids, quality: "high", onProgress: (x) => states.push(`${x.id}:${x.status}`), isCancelled: () => false });
    expect(result).toEqual({ folder: "D:\\Cortes" });
    expect(exported.map((e) => e.path)).toEqual(["D:\\Cortes\\01 - Deus não desiste.mp4", "D:\\Cortes\\02 - A pedra de Jacó.mp4", "D:\\Cortes\\03 - Fé.mp4"]);
    expect(exported.map((e) => e.project.activeTimeline!.id)).toEqual(ids); // cada arquivo é o seu corte
    expect(states.filter((x) => x.endsWith(":pronto"))).toHaveLength(2);
    expect(states.filter((x) => x.endsWith(":erro"))).toEqual([`${ids[1]}:erro`]);
  });

  it("cancelar a escolha da pasta não exporta nada", async () => {
    const { api, exported } = fakeApi();
    const p = project();
    const result = await publishCuts({ api: { ...api, publishFolder: async () => null } as never, project: p, statuses: {}, ids: [cutCards(p, {})[0].id], quality: "high", onProgress: () => {}, isCancelled: () => false });
    expect(result).toBeNull();
    expect(exported).toHaveLength(0);
  });
});
