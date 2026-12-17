import type { ExportOptions, ExportProgress, Project } from "../../core/types";
import { cutCards, projectForCut, publishFileName, type CutStatus } from "./cuts";
import type { PublishProgress, PublishQuality } from "./PublishPanel";

// RESSOA: exporta os cortes escolhidos, um por vez, cada um num arquivo da pasta escolhida.

export interface PublishApi {
  publishFolder: (names: string[]) => Promise<{ folder: string; paths: string[] } | null>;
  exportProject: (project: Project, options: ExportOptions) => Promise<{ jobId: string }>;
  onExportProgress: (callback: (event: ExportProgress) => void) => () => void;
}

/** Exporta UM projeto e espera terminar (o progresso chega por evento). */
export function exportAndWait(api: PublishApi, project: Project, options: ExportOptions, onProgress: (p: number) => void, onJob: (id: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let jobId: string | null = null;
    const off = api.onExportProgress((event) => {
      if (jobId && event.jobId !== jobId) return;
      if (Number.isFinite(event.progress)) onProgress(Math.max(0, Math.min(1, event.progress)));
      if (event.status === "complete") { off(); resolve(); }
      else if (event.status === "error" || event.status === "cancelled") {
        off();
        reject(new Error(event.status === "cancelled" ? "cancelado" : event.message ?? "a exportação falhou"));
      }
    });
    api.exportProject(project, options)
      .then((r) => { jobId = r.jobId; onJob(r.jobId); })
      .catch((err) => { off(); reject(err); });
  });
}

/** Alvo de volume do Instagram/YouTube/TikTok. */
export const SOCIAL_LUFS = -14;

export async function publishCuts(input: {
  api: PublishApi;
  project: Project;
  statuses: Record<string, CutStatus>;
  ids: string[];
  quality: PublishQuality;
  onProgress: (p: PublishProgress) => void;
  isCancelled: () => boolean;
  onJob?: (id: string) => void;
  /** Volume padrão das redes (-14 LUFS). */
  loudness?: boolean;
}): Promise<{ folder: string } | null> {
  const { api, project, statuses, ids, quality, onProgress, isCancelled, onJob = () => {}, loudness = false } = input;
  const cards = cutCards(project, statuses);
  const chosen = ids.map((id) => cards.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c && !c.isFull);
  if (!chosen.length) throw new Error("Escolha ao menos um corte.");
  const target = await api.publishFolder(chosen.map((c, i) => publishFileName(i, c.title)));
  if (!target) return null;
  for (const [i, card] of chosen.entries()) {
    if (isCancelled()) break;
    onProgress({ id: card.id, status: "exportando", progress: 0 });
    const cut = projectForCut(project, card.id);
    const options: ExportOptions = {
      path: target.paths[i],
      width: cut.width + (cut.width % 2),
      height: cut.height + (cut.height % 2),
      fps: cut.fps,
      quality,
      format: "mp4",
      encoder: "software",
      ...(loudness ? { loudnessLufs: SOCIAL_LUFS } : {}),
    };
    try {
      await exportAndWait(api, cut, options, (p) => onProgress({ id: card.id, status: "exportando", progress: p }), onJob);
      onProgress({ id: card.id, status: "pronto", progress: 1 });
    } catch (err) {
      onProgress({ id: card.id, status: "erro", progress: 0, message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { folder: target.folder };
}
