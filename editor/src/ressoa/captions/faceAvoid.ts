import type { MediaAsset, Project } from "../../core/types";
import { FULL_VIDEO_TIMELINE_NAME } from "../cuts/buildCutsProject";
import type { StyleScope } from "./applyStyle";
import { detectFaceBoxes } from "./faceDetect";
import { faceSampleTimes, faceZoneOnCanvas, fromCrop, visibleSourceRect, type FaceZone, type SourceRect } from "./faceZone";

// RESSOA: no "Aplicar" da legenda, acha o rosto de quem fala em cada corte (alguns quadros, no
// computador) e devolve a faixa da tela que a legenda deve evitar. Só a tela usa (MediaPipe).

/** O mesmo corte não é analisado de novo (mesmo vídeo, mesmos instantes). */
const cache = new Map<string, FaceZone | null>();

export async function findFaceZones(
  project: Project,
  asset: MediaAsset,
  scope: StyleScope,
  frames: (request: { filepath: string; times: number[]; crop?: SourceRect }) => Promise<{ t: number; jpeg: string | null }[]>,
): Promise<Map<string, FaceZone>> {
  const timelines = [
    { id: project.activeTimeline?.id, name: project.activeTimeline?.name ?? "", clips: project.clips },
    ...(scope === "cortes" ? project.otherTimelines ?? [] : []),
  ];
  const canvas = { width: project.width, height: project.height };
  const zones = new Map<string, FaceZone>();
  for (const t of timelines) {
    if (!t.id || t.name === FULL_VIDEO_TIMELINE_NAME) continue;
    const videos = t.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);
    if (!videos.length) continue;
    const times = faceSampleTimes(videos);
    const key = `${asset.path}|${videos[0].transform.scale}|${times.join(",")}`;
    try {
      if (!cache.has(key)) {
        // eslint-disable-next-line no-await-in-loop
        // Só a parte que aparece no 9:16: o rosto fica grande o bastante para o modelo de rosto perto.
        const crop = visibleSourceRect(videos[0], asset, canvas);
        // eslint-disable-next-line no-await-in-loop
        const shots = await frames({ filepath: asset.path, times, crop });
        // eslint-disable-next-line no-await-in-loop
        const boxes = (await detectFaceBoxes(shots.map((s) => s.jpeg))).map((b) => (b ? fromCrop(b, crop) : null));
        cache.set(key, faceZoneOnCanvas(boxes, videos[0], asset, canvas));
      }
      const zone = cache.get(key);
      if (zone) zones.set(t.id, zone);
    } catch (err) {
      console.warn("[ressoa] rosto não encontrado neste corte:", t.name, err);
    }
  }
  return zones;
}
