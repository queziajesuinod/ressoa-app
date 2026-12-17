// RESSOA: corte montado (método corte-viral) — vários trechos reais do vídeo num corte só.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject, MAX_CUT_SECONDS, type Word } from "../src/ressoa/cuts/buildCutsProject";
import { recaptionTimeline } from "../src/ressoa/cuts/recaption";
import { parseSaved, withoutSuggested } from "../electron/ressoa/cuts/videoStore";

const asset: MediaAsset = {
  id: "asset-1", name: "Culto.mp4", path: "C:\\Videos\\Culto.mp4", url: "reacut-media://asset-1",
  kind: "video", duration: 3600, width: 1920, height: 1080, fps: 30, hasAudio: true,
};

const WORDS: Word[] = Array.from({ length: 1200 }, (_, i) => ({ word: `p${i}`, start: 90 + i * 0.4, end: 90 + i * 0.4 + 0.3 }));

const MONTAGE = {
  start: 100, end: 300, title: "Montado",
  // Abre com o highlight (280 s), volta ao contexto (100 s) e fecha no payoff (200 s).
  segments: [{ start: 280, end: 290 }, { start: 100, end: 115 }, { start: 200, end: 220 }],
};

const videosOf = (project: ReturnType<typeof buildCutsProject>) =>
  project.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);

describe("corte montado", () => {
  it("places each piece back to back, in play order, with its own captions", () => {
    const project = buildCutsProject({ asset, cuts: [MONTAGE], words: WORDS, videoType: "culto", projectName: "x" });
    expect(() => validateProject(JSON.parse(JSON.stringify(project)))).not.toThrow();
    const videos = videosOf(project);
    expect(videos.map((v) => Math.round(v.sourceIn))).toEqual([280, 100, 200]);
    for (let i = 1; i < videos.length; i += 1) {
      expect(videos[i].start).toBeCloseTo(videos[i - 1].start + videos[i - 1].duration, 3);
    }
    const end = videos[2].start + videos[2].duration;
    const captions = project.clips.filter((c) => c.text);
    expect(captions.length).toBeGreaterThan(10);
    expect(captions.every((c) => c.start >= 0 && c.start + c.duration <= end + 0.05)).toBe(true);
    // A 1ª legenda é a fala do highlight (280 s), não a de 100 s.
    const first = [...captions].sort((a, b) => a.start - b.start)[0];
    const firstWord = WORDS.find((w) => w.start >= 279.9)!;
    expect(first.text!.text.startsWith(firstWord.word)).toBe(true);
  });

  it("keeps the whole montage within 1 minute, cutting from the end", () => {
    const long = { ...MONTAGE, segments: [{ start: 100, end: 130 }, { start: 200, end: 230 }, { start: 300, end: 330 }] };
    const project = buildCutsProject({ asset, cuts: [long], words: WORDS, videoType: "culto", projectName: "x" });
    const videos = videosOf(project);
    const total = videos.reduce((s, v) => s + v.duration, 0);
    expect(total).toBeLessThanOrEqual(MAX_CUT_SECONDS + 0.05);
    expect(Math.round(videos[0].sourceIn)).toBe(100);
  });

  it("drops a piece that falls on a song and keeps the rest", () => {
    const speech = [{ start: 90, end: 250 }];
    const project = buildCutsProject({ asset, cuts: [MONTAGE], words: WORDS, speech, videoType: "culto", projectName: "x" });
    expect(videosOf(project).map((v) => Math.round(v.sourceIn))).toEqual([100, 200]);
  });

  it("recaptions a montage piece by piece", () => {
    const project = buildCutsProject({ asset, cuts: [MONTAGE], words: WORDS, videoType: "culto", projectName: "x" });
    const again = recaptionTimeline(project, { assetPath: asset.path, videoType: "culto", words: WORDS });
    expect(again.clips.filter((c) => c.text).length).toBe(project.clips.filter((c) => c.text).length);
  });

  it("\"more cuts\" never reuses a piece of a montage already suggested, but the gaps stay free", () => {
    const saved = parseSaved({ version: 2, words: [], suggested: [{ ...MONTAGE, hook: "" }] }, "v")!;
    expect(saved.suggested[0].segments).toEqual(MONTAGE.segments);
    expect(withoutSuggested(saved, [{ start: 140, end: 190 }, { start: 205, end: 240 }])).toEqual([{ start: 140, end: 190 }]);
  });
});

describe("\"Mais cortes\" com corte montado", () => {
  it("appends a montage as a new cut timeline, before the full video", async () => {
    const { appendCutsToProject, FULL_VIDEO_TIMELINE_NAME } = await import("../src/ressoa/cuts/buildCutsProject");
    const base = buildCutsProject({ asset, cuts: [{ start: 400, end: 440, title: "Contínuo" }], words: WORDS, videoType: "culto", projectName: "x" });
    const { project, added } = appendCutsToProject(base, { asset, cuts: [MONTAGE], words: WORDS });
    expect(added).toBe(1);
    expect(() => validateProject(JSON.parse(JSON.stringify(project)))).not.toThrow();
    const names = (project.otherTimelines ?? []).sort((a, b) => a.index - b.index).map((t) => t.name);
    expect(names[0]).toMatch(/^Corte 2 — Montado/);
    expect(names[names.length - 1]).toBe(FULL_VIDEO_TIMELINE_NAME);
    const fresh = project.otherTimelines!.find((t) => t.name.startsWith("Corte 2"))!;
    const videos = fresh.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);
    expect(videos.map((v) => Math.round(v.sourceIn))).toEqual([280, 100, 200]);
  });
});
