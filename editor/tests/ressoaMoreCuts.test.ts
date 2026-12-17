// RESSOA: "Mais cortes" — histórico por vídeo e acréscimo de timelines sem repetir.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { addSuggested, MAX_SUGGESTED, parseSaved, withoutSuggested } from "../electron/ressoa/cuts/videoStore";
import { appendCutsToProject, buildCutsProject, FULL_VIDEO_TIMELINE_NAME, type Word } from "../src/ressoa/cuts/buildCutsProject";

const asset: MediaAsset = {
  id: "a1", name: "culto.mp4", path: "C:\\Videos\\culto.mp4", url: "reacut-media://a1", kind: "video", duration: 900, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const words: Word[] = Array.from({ length: 2000 }, (_, i) => ({ word: `p${i}`, start: i * 0.4, end: i * 0.4 + 0.3 }));

describe("video store", () => {
  it("reads old files (words only) and new files with the suggestion history", () => {
    const old = parseSaved({ version: 1, videoType: "culto", words: [{ word: "a", start: 0, end: 1 }] }, "C:\\v.mp4")!;
    expect(old).toMatchObject({ version: 2, videoType: "culto", segments: [], suggested: [] });
    expect(parseSaved({ version: 3, words: [] }, "x")).toBeNull();
    expect(parseSaved(null, "x")).toBeNull();
  });

  it("keeps everything already suggested, without duplicates, and drops repeats from new answers", () => {
    const saved = parseSaved({ version: 2, words: [], suggested: [{ start: 10, end: 50, title: "A", hook: "" }] }, "v")!;
    const next = addSuggested(saved, [{ start: 10.2, end: 50.1, title: "A de novo", hook: "" }, { start: 100, end: 140, title: "B", hook: "" }]);
    expect(next.suggested.map((s) => s.title)).toEqual(["A", "B"]);
    expect(withoutSuggested(next, [{ start: 30, end: 70 }, { start: 200, end: 240 }])).toEqual([{ start: 200, end: 240 }]);
    const many = addSuggested(saved, Array.from({ length: 400 }, (_, i) => ({ start: 1000 + i * 60, end: 1040 + i * 60, title: `${i}`, hook: "" })));
    expect(many.suggested).toHaveLength(MAX_SUGGESTED);
  });
});

describe("appendCutsToProject", () => {
  it("adds new cut timelines before the full video, keeps the open timeline and numbering", () => {
    const project = buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }, { start: 300, end: 340, title: "B" }] });
    const openId = project.activeTimeline!.id;
    const { project: next, added } = appendCutsToProject(project, { asset, words, cuts: [{ start: 500, end: 540, title: "Nova" }] });
    validateProject(JSON.parse(JSON.stringify(next)));
    expect(added).toBe(1);
    expect(next.activeTimeline!.id).toBe(openId);
    const names = [next.activeTimeline!, ...next.otherTimelines!].sort((a, b) => a.index - b.index).map((t) => t.name);
    expect(names).toHaveLength(4);
    expect(names[2]).toMatch(/^Corte 3 — Nova/);
    expect(names[3]).toBe(FULL_VIDEO_TIMELINE_NAME);
    expect(new Set([next.activeTimeline!, ...next.otherTimelines!].map((t) => t.index)).size).toBe(4);
  });

  it("adds nothing when every new cut is invalid", () => {
    const project = buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
    const { project: same, added } = appendCutsToProject(project, { asset, words, cuts: [{ start: 50, end: 50.5, title: "x" }] });
    expect(added).toBe(0);
    expect(same).toBe(project);
  });
});
