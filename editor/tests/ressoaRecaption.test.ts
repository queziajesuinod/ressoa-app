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

  it("still finds the cut's video after the edit adds music at 0 s, a background image and the person layer", () => {
    const base = project();
    const music: MediaAsset = { id: "mu", name: "trilha.mp3", path: "C:\\m\\trilha.mp3", url: "reacut-media://mu", kind: "audio", duration: 300, width: 0, height: 0, fps: 0, hasAudio: true };
    const image: MediaAsset = { id: "im", name: "fundo.png", path: "C:\\m\\fundo.png", url: "reacut-media://im", kind: "image", duration: 5, width: 1080, height: 1920, fps: 30, hasAudio: false };
    const person: MediaAsset = { id: "pe", name: "p.alpha.webm", path: "C:\\m\\p.alpha.webm", url: "reacut-media://pe", kind: "video", duration: 40, width: 720, height: 720, fps: 30, hasAudio: false };
    const video = base.clips.find((c) => c.assetId === asset.id)!;
    const tracks = [
      { id: "tp", kind: "video" as const, name: "Pessoa", muted: true, hidden: false, locked: false },
      ...base.tracks,
      { id: "ta", kind: "audio" as const, name: "Trilha", muted: false, hidden: false, locked: false },
      { id: "tf", kind: "video" as const, name: "Fundo", muted: true, hidden: false, locked: false },
    ];
    const clip = (id: string, trackId: string, assetId: string, duration: number) => ({ ...video, id, trackId, assetId, start: 0, duration });
    const edited = {
      ...base,
      assets: [...base.assets, music, image, person],
      tracks,
      // trilha, fundo e pessoa começam no 0 s, antes do vídeo na lista
      clips: [clip("m", "ta", "mu", video.duration), clip("i", "tf", "im", video.duration), clip("p", "tp", "pe", video.duration), ...base.clips],
    };
    expect(timelineVideoPath(edited)).toBe(asset.path);
    expect(timelineVideoPath({ ...base, clips: base.clips.filter((c) => c.text) })).toBeNull();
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
