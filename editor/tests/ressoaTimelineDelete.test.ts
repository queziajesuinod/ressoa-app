// RESSOA: excluir o timeline aberto.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { canDeleteTimeline, deleteActiveTimeline } from "../src/ressoa/timelineDelete";
import { activateTimeline, projectTimelineLabels } from "../src/core/projectTimelines";

const asset: MediaAsset = {
  id: "a1", name: "v.mp4", path: "C:\\v.mp4", url: "reacut-media://a1", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const words = Array.from({ length: 1000 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.3 }));
const project = () => buildCutsProject({
  asset, words, videoType: "culto", projectName: "x",
  cuts: [{ start: 10, end: 50, title: "A" }, { start: 100, end: 140, title: "B" }, { start: 200, end: 240, title: "C" }],
});
const names = (p: ReturnType<typeof project>) => projectTimelineLabels(p).map((t) => `${t.index}:${t.name}`);

describe("deleteActiveTimeline", () => {
  it("deletes the open timeline, opens the next one and renumbers", () => {
    const start = project();
    const second = start.otherTimelines![0];
    const opened = activateTimeline(start, second.id);
    const after = deleteActiveTimeline(opened);
    validateProject(JSON.parse(JSON.stringify(after)));
    expect(names(after)).toEqual(["0:Corte 1 — A", "1:Corte 3 — C", "2:Vídeo completo — corte manual"]);
    expect(after.activeTimeline!.name).toBe("Corte 3 — C");
    expect(after.assets).toHaveLength(1);
  });

  it("opens the previous one when deleting the last timeline", () => {
    const start = project();
    const last = start.otherTimelines!.at(-1)!;
    const after = deleteActiveTimeline(activateTimeline(start, last.id));
    expect(after.activeTimeline!.name).toBe("Corte 3 — C");
    expect(names(after)).toHaveLength(3);
  });

  it("never deletes the only timeline", () => {
    let p = project();
    while (canDeleteTimeline(p)) p = deleteActiveTimeline(p);
    expect(names(p)).toHaveLength(1);
    expect(deleteActiveTimeline(p)).toBe(p);
  });
});
