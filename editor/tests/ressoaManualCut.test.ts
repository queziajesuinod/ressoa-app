// RESSOA: corte manual no "Vídeo completo" (Entrada/Saída como no Premiere).
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import { activateTimeline, timelineContent } from "../src/core/projectTimelines";
import type { Clip, MediaAsset, Project, ProjectTimeline } from "../src/core/types";
import { buildCutsProject, FULL_VIDEO_TIMELINE_NAME, type Word } from "../src/ressoa/cuts/buildCutsProject";
import { addManualCut, isFullVideoTimeline, manualCutTitle, markedRange, NO_MARKS, setMark, sourcePieces } from "../src/ressoa/cuts/manualCut";
import { cutCards, cutsToPublish } from "../src/ressoa/workspace/cuts";

const asset: MediaAsset = {
  id: "a1", name: "culto.mp4", path: "C:\\Videos\\culto.mp4", url: "reacut-media://a1", kind: "video", duration: 900, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
// Palavras sintéticas: "p0" em 0–0,3 s, "p1" em 0,4–0,7 s…
const words: Word[] = Array.from({ length: 2000 }, (_, i) => ({ word: `p${i}`, start: i * 0.4, end: i * 0.4 + 0.3 }));

const all = (p: Project): ProjectTimeline[] =>
  [{ ...p.activeTimeline!, ...timelineContent(p) }, ...(p.otherTimelines ?? [])].sort((a, b) => a.index - b.index);

/** Projeto com 2 cortes da IA + o vídeo completo (só fala: 100–200 s e 300–400 s), com o vídeo completo aberto. */
function fullVideoOpen(): Project {
  const project = buildCutsProject({
    asset, words, videoType: "culto", projectName: "x",
    cuts: [{ start: 110, end: 140, title: "A" }, { start: 310, end: 340, title: "B" }],
    speech: [{ start: 100, end: 200 }, { start: 300, end: 400 }],
  });
  const full = project.otherTimelines!.find((t) => t.name === FULL_VIDEO_TIMELINE_NAME)!;
  return activateTimeline(project, full.id);
}

const video = (over: Partial<Clip>): Clip => ({
  id: "v", trackId: "t", assetId: "a1", name: "v", start: 0, duration: 10, sourceIn: 0, speed: 1,
  ...over,
} as Clip);

describe("setMark / markedRange", () => {
  it("marks In and Out at the playhead, inside the timeline", () => {
    const marks = setMark(setMark(NO_MARKS, "in", 12.5, 100), "out", 40, 100);
    expect(marks).toEqual({ in: 12.5, out: 40 });
    expect(markedRange(marks)).toEqual({ start: 12.5, end: 40 });
    expect(setMark(NO_MARKS, "out", 500, 100).out).toBe(100);
    expect(setMark(NO_MARKS, "in", -3, 100).in).toBe(0);
    expect(setMark(NO_MARKS, "in", Number.NaN, 100)).toBe(NO_MARKS);
  });

  it("a new mark that crosses the other one clears the other (like Premiere)", () => {
    expect(setMark({ in: 10, out: 20 }, "in", 25, 100)).toEqual({ in: 25, out: null });
    expect(setMark({ in: 10, out: 20 }, "out", 5, 100)).toEqual({ in: null, out: 5 });
    expect(setMark({ in: 10, out: 20 }, "out", 30, 100)).toEqual({ in: 10, out: 30 });
  });

  it("needs both marks, Out after In", () => {
    expect(markedRange({ in: 10, out: null })).toBeNull();
    expect(markedRange({ in: null, out: 10 })).toBeNull();
    expect(markedRange({ in: 10, out: 10 })).toBeNull();
  });
});

describe("sourcePieces", () => {
  it("maps a timeline range to the original video through the joined speech clips", () => {
    // Timeline: 0–10 s toca 10–20 s do original; 10–20 s toca 30–40 s.
    const clips = [video({ id: "1", start: 0, sourceIn: 10 }), video({ id: "2", start: 10, sourceIn: 30 })];
    const pieces = sourcePieces(clips, "a1", { start: 5, end: 15 }, 30);
    expect(pieces.map((p) => [p.start, p.end].map((n) => +n.toFixed(3)))).toEqual([[15, 20], [30, 35]]);
  });

  it("joins pieces that are continuous in the original (a clip split by hand)", () => {
    const clips = [video({ id: "1", start: 0, duration: 4, sourceIn: 50 }), video({ id: "2", start: 4, duration: 6, sourceIn: 54 })];
    expect(sourcePieces(clips, "a1", { start: 1, end: 8 }, 30)).toEqual([{ start: 51, end: 58 }]);
  });

  it("ignores captions, other media and speed-ups correctly", () => {
    const clips = [
      video({ id: "t", text: { text: "oi" } as Clip["text"], start: 0 }),
      video({ id: "x", assetId: "other", start: 0 }),
      video({ id: "1", start: 0, sourceIn: 100, speed: 2 }),
    ];
    expect(sourcePieces(clips, "a1", { start: 1, end: 3 }, 30)).toEqual([{ start: 102, end: 106 }]);
  });
});

describe("manualCutTitle", () => {
  it("uses the first spoken words of the cut", () => {
    expect(manualCutTitle(words, [{ start: 40, end: 50 }])).toBe("p100 p101 p102 p103 p104 p105…");
    expect(manualCutTitle(words, [{ start: 5000, end: 5010 }])).toBe("Corte manual");
  });
});

describe("addManualCut", () => {
  it("creates a 9:16 cut timeline before the full video, captioned from the existing words", () => {
    const project = fullVideoOpen();
    expect(isFullVideoTimeline(project)).toBe(true);
    const fullId = project.activeTimeline!.id;
    // Timeline do vídeo completo: 0–100 s = original 100–200 s. Marca 20–50 s → original 120–150 s.
    const result = addManualCut(project, { asset, words, range: { start: 20, end: 50 } });
    validateProject(JSON.parse(JSON.stringify(result.project)));

    expect(result.project.activeTimeline!.id).toBe(fullId); // segue no vídeo completo
    const names = all(result.project).map((t) => t.name);
    expect(names).toHaveLength(4);
    expect(names[2]).toBe(result.name);
    expect(result.name).toMatch(/^Corte 3 — p300 p301/);
    expect(names[3]).toBe(FULL_VIDEO_TIMELINE_NAME);
    expect(result.duration).toBeCloseTo(30, 3);

    const cut = result.project.otherTimelines!.find((t) => t.id === result.id)!;
    expect(cut).toMatchObject({ width: 1080, height: 1920 });
    const videos = cut.clips.filter((c) => c.assetId === asset.id && !c.text);
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ start: 0 });
    expect(videos[0].sourceIn).toBeCloseTo(120, 0); // a fala começa 0,08 s antes da 1ª palavra
    expect(videos[0].duration).toBeCloseTo(30, 1);

    const captions = cut.clips.filter((c) => c.text).sort((a, b) => a.start - b.start);
    expect(captions.length).toBeGreaterThan(0);
    expect(captions[0].text!.text.startsWith("p300")).toBe(true); // 120 s / 0,4 = palavra 300
    expect(captions.every((c) => c.start >= 0 && c.start + c.duration <= 30.05)).toBe(true);
    const text = captions.map((c) => c.text!.text).join(" ");
    expect(text).not.toMatch(/\bp299\b/);
    expect(text).not.toMatch(/\bp375\b/); // 150 s / 0,4 = 375: fora
  });

  it("a range over a join of the full video becomes a montage cut", () => {
    const project = fullVideoOpen();
    // 90–110 s do timeline = original 190–200 s + 300–310 s.
    const result = addManualCut(project, { asset, words, range: { start: 90, end: 110 } });
    const cut = result.project.otherTimelines!.find((t) => t.id === result.id)!;
    const videos = cut.clips.filter((c) => c.assetId === asset.id && !c.text).sort((a, b) => a.start - b.start);
    expect(videos.map((v) => Math.round(v.sourceIn))).toEqual([190, 300]);
    expect(result.duration).toBeCloseTo(20, 3);
  });

  it("shows up in the cuts gallery and in Publicar", () => {
    const result = addManualCut(fullVideoOpen(), { asset, words, range: { start: 20, end: 50 }, title: "Meu corte" });
    expect(result.name).toBe("Corte 3 — Meu corte");
    const cards = cutCards(result.project, {});
    const card = cards.find((c) => c.id === result.id)!;
    expect(card).toMatchObject({ title: "Meu corte", isFull: false });
    expect(card.duration).toBeCloseTo(30, 1);
    expect(cutsToPublish(cards).map((c) => c.id)).toContain(result.id);
  });

  it("dresses only the new cut with the style in use, when given", () => {
    const project = fullVideoOpen();
    const result = addManualCut(project, {
      asset, words, range: { start: 20, end: 50 },
      style: (content) => ({ ...content, clips: content.clips.map((c) => (c.text ? { ...c, text: { ...c.text, color: "#ffcc00" } } : c)) }),
    });
    const cut = result.project.otherTimelines!.find((t) => t.id === result.id)!;
    expect(cut.clips.filter((c) => c.text).every((c) => c.text!.color === "#ffcc00")).toBe(true);
    const others = all(result.project).filter((t) => t.id !== result.id);
    expect(others.flatMap((t) => t.clips).some((c) => c.text?.color === "#ffcc00")).toBe(false);
  });

  it("refuses an empty or too short range", () => {
    const project = fullVideoOpen();
    expect(() => addManualCut(project, { asset, words, range: { start: 20, end: 20 } })).toThrow(/Entrada/);
    expect(() => addManualCut(project, { asset, words, range: { start: 20, end: 20.5 } })).toThrow(/1 segundo/);
    expect(() => addManualCut(project, { asset, words, range: { start: 5000, end: 5100 } })).toThrow(/1 segundo/);
  });
});
