// RESSOA: refazer a legenda depois de estender/encurtar um corte à mão.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject, type Word } from "../src/ressoa/cuts/buildCutsProject";
import { recaptionTimeline, timelineVideoPath } from "../src/ressoa/cuts/recaption";

const asset: MediaAsset = {
  id: "a1", name: "culto.mp4", path: "C:\\Videos\\Ressoa\\culto.mp4", url: "reacut-media://a1", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const words: Word[] = Array.from({ length: 1400 }, (_, i) => ({ word: `p${i}`, start: i * 0.4, end: i * 0.4 + 0.3 }));
const transcript = { assetPath: "c:/videos/ressoa/CULTO.mp4", videoType: "culto" as const, words };

function project() {
  return buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
}

describe("recaptionTimeline", () => {
  it("finds the video of the open timeline", () => {
    expect(timelineVideoPath(project())).toBe(asset.path);
  });

  it("captions the part that was added when the cut is extended by hand", () => {
    const p = project();
    const video = p.clips.find((c) => c.assetId)!;
    // Estende 5 s para trás e 5 s para frente (como arrastar as bordas no editor)
    const extended = { ...p, clips: p.clips.map((c) => (c.id === video.id ? { ...c, sourceIn: c.sourceIn - 5, duration: c.duration + 10 } : c)) };
    const after = recaptionTimeline(extended, transcript);
    validateProject(JSON.parse(JSON.stringify(after)));
    const captions = after.clips.filter((c) => c.text);
    const newVideo = after.clips.find((c) => c.assetId)!;
    expect(captions[0].start).toBeLessThan(0.5); // já tem legenda no comecinho (parte acrescentada)
    expect(captions.at(-1)!.start + captions.at(-1)!.duration).toBeGreaterThan(newVideo.duration - 1); // e no fim acrescentado
    expect(captions.every((c) => c.start + c.duration <= newVideo.duration + 1e-6)).toBe(true);
    expect(after.tracks.filter((t) => t.name === "Legenda")).toHaveLength(1); // substitui, não duplica
  });

  it("drops captions of the part that was trimmed away", () => {
    const p = project();
    const video = p.clips.find((c) => c.assetId)!;
    const trimmed = { ...p, clips: p.clips.map((c) => (c.id === video.id ? { ...c, duration: 10 } : c)) };
    const captions = recaptionTimeline(trimmed, transcript).clips.filter((c) => c.text);
    expect(captions.length).toBeGreaterThan(0);
    expect(captions.every((c) => c.start + c.duration <= 10 + 1e-6)).toBe(true);
  });

  it("refuses a transcript of another video", () => {
    expect(() => recaptionTimeline(project(), { ...transcript, assetPath: "C:\\outro.mp4" })).toThrow(/não é o que foi transcrito/);
  });
});
