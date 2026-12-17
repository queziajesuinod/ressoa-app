// RESSOA: pausas reais do áudio — as emendas dos cortes caem nelas, sem decepar palavra.
import { describe, expect, it } from "vitest";
import { markWordPauses, silencesFromLevels, snapToSilence, type PausedWord } from "../src/ressoa/cuts/pauses";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import type { MediaAsset } from "../src/core/types";

// Volume a cada 10 ms: voz a -20 dB, fundo a -55 dB.
function levels(spec: [number, number][]): Float32Array {
  const out: number[] = [];
  for (const [seconds, db] of spec) for (let i = 0; i < Math.round(seconds / 0.01); i += 1) out.push(db + (i % 7) * 0.3);
  return Float32Array.from(out);
}

describe("silencesFromLevels", () => {
  it("finds real pauses and ignores gaps between syllables", () => {
    const db = levels([[3, -20], [0.05, -55], [2, -20], [0.4, -55], [3, -20], [0.8, -55], [2, -20]]);
    const s = silencesFromLevels(db);
    expect(s.map((x) => [x.start, x.end])).toEqual([[5.05, 5.45], [8.45, 9.25]]);
  });

  it("adapts to a louder room (threshold follows the neighbourhood)", () => {
    const db = levels([[5, -8], [0.3, -30], [5, -8]]);
    expect(silencesFromLevels(db)).toEqual([{ start: 5, end: 5.3 }]);
  });
});

describe("markWordPauses", () => {
  it("flags only the words followed by a real pause, even when whisper glues the words", () => {
    const words: PausedWord[] = ["Deus", "pode", "tudo", "mas"].map((w, i) => ({ word: w, start: i * 0.5, end: (i + 1) * 0.5 }));
    const marked = markWordPauses(words, [{ start: 1.55, end: 1.9 }]);
    expect(marked.map((w) => Boolean(w.pause))).toEqual([false, false, true, false]);
  });
});

describe("snapToSilence", () => {
  const silences = [{ start: 9.6, end: 10.2 }, { start: 20.25, end: 21 }];
  it("moves the end past the trailing consonant into the pause, and the start just before the voice", () => {
    expect(snapToSilence({ start: 10.25, end: 20.1 }, silences)).toEqual({ start: 10.1, end: 20.4 });
  });
  it("leaves the edge alone when there is no pause nearby", () => {
    expect(snapToSilence({ start: 13, end: 17 }, silences)).toEqual({ start: 13, end: 17 });
  });
});

describe("cortes com pausas medidas", () => {
  const asset: MediaAsset = {
    id: "a", name: "v.mp4", path: "C:\\v.mp4", url: "reacut-media://a", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true,
  };
  const words = Array.from({ length: 1000 }, (_, i) => ({ word: `p${i}`, start: i * 0.4, end: (i + 1) * 0.4 }));
  it("every piece of a montage starts and ends inside a real pause", () => {
    const silences = [{ start: 99.8, end: 100.3 }, { start: 120.05, end: 120.6 }, { start: 199.9, end: 200.4 }, { start: 230.1, end: 230.7 }];
    const project = buildCutsProject({
      asset, words, silences, videoType: "culto", projectName: "x",
      cuts: [{ start: 100, end: 230, title: "M", segments: [{ start: 200.2, end: 230 }, { start: 100.2, end: 120 }] }],
    });
    const videos = project.clips.filter((c) => c.assetId === "a" && !c.text).sort((a, b) => a.start - b.start);
    const edges = videos.map((v) => [v.sourceIn, v.sourceIn + v.duration]);
    const inPause = (t: number) => silences.some((s) => t >= s.start - 0.04 && t <= s.end + 0.04);
    expect(edges.flat().every(inPause)).toBe(true);
  });
});
