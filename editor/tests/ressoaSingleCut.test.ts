// RESSOA: "já tenho o corte" — só transcreve e monta um projeto 9:16 para legenda e edição.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildSingleCutProject, coverScale, FULL_VIDEO_TIMELINE_NAME } from "../src/ressoa/cuts/buildCutsProject";
import { applyStyleToProject } from "../src/ressoa/captions/applyStyle";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";

const words = Array.from({ length: 120 }, (_, i) => ({ word: i % 8 === 7 ? `fim${i}.` : `palavra${i}`, start: 0.5 + i * 0.4, end: 0.5 + i * 0.4 + 0.3 }));
const horizontal: MediaAsset = { id: "h", name: "corte.mp4", path: "C:\\corte.mp4", url: "x", kind: "video", duration: 50, width: 1920, height: 1080, fps: 30, hasAudio: true };
const vertical: MediaAsset = { ...horizontal, id: "v", path: "C:\\reels.mp4", width: 1080, height: 1920 };

describe("projeto de um corte pronto", () => {
  it("one 9:16 timeline with the whole video filling the screen and the raw caption, no full-video timeline", () => {
    const p = buildSingleCutProject({ asset: horizontal, words, projectName: "Meu corte" });
    expect(() => validateProject(JSON.parse(JSON.stringify(p)))).not.toThrow();
    expect([p.width, p.height]).toEqual([1080, 1920]);
    expect(p.otherTimelines).toEqual([]);
    expect(p.activeTimeline!.name).not.toBe(FULL_VIDEO_TIMELINE_NAME);
    const video = p.clips.filter((c) => c.assetId === "h" && !c.text);
    expect(video).toHaveLength(1);
    expect(video[0]).toMatchObject({ sourceIn: 0, duration: 50 });
    expect(video[0].transform.scale).toBeCloseTo(coverScale(horizontal), 5);
    expect(p.clips.filter((c) => c.text).length).toBeGreaterThan(5);
  });

  it("a vertical video stays at its own size", () => {
    const p = buildSingleCutProject({ asset: vertical, words, projectName: "Reels" });
    expect(p.clips.find((c) => c.assetId === "v")!.transform.scale).toBe(1);
  });

  it("the caption styles apply to it like to any cut", () => {
    const p = buildSingleCutProject({ asset: horizontal, words, projectName: "x" });
    const measure = (text: string, style: { fontSize: number }) => text.length * style.fontSize * 0.55;
    const r = applyStyleToProject(p, { asset: horizontal, transcript: words, template: BUILT_IN_TEMPLATES[2], measure, scope: "cortes" });
    expect(r.timelines).toBe(1);
    expect(() => validateProject(JSON.parse(JSON.stringify(r.project)))).not.toThrow();
  });
});
