// RESSOA: esconder a emenda de um corte montado (ideia do "corte suave" da fabrica, código nosso).
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { hideJoins, isJoin, JOIN_AUDIO_FADE_SECONDS, JOIN_ZOOMS } from "../src/ressoa/cuts/joins";

const asset: MediaAsset = { id: "a", name: "v.mp4", path: "C:\\v.mp4", url: "reacut-media://a", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
const words = Array.from({ length: 1000 }, (_, i) => ({ word: `p${i}`, start: 90 + i * 0.4, end: 90 + i * 0.4 + 0.3 }));
const montage = buildCutsProject({
  asset, words, videoType: "culto", projectName: "x",
  cuts: [{ start: 100, end: 300, title: "M", segments: [{ start: 280, end: 290 }, { start: 100, end: 115 }, { start: 200, end: 220 }] }],
});
const videos = () => montage.clips.filter((c) => c.assetId === "a" && !c.text).sort((x, y) => x.start - y.start);

describe("emendas do corte montado", () => {
  it("each join gets a framing that settles slowly, varying, never the same twice in a row", () => {
    const [first, second, third] = videos();
    expect(isJoin(first, second, 30)).toBe(true);
    expect(first.keyframes.filter((k) => k.property === "scale")).toHaveLength(0); // o 1º trecho não tem emenda antes
    const startZoom = (c: typeof second) => c.keyframes.find((k) => k.property === "scale" && k.time === 0)!.value / c.transform.scale;
    expect(JOIN_ZOOMS).toContain(Math.round(startZoom(second) * 100) / 100);
    expect(startZoom(third)).not.toBeCloseTo(startZoom(second), 3);
    const settle = second.keyframes.filter((k) => k.property === "scale").map((k) => k.time);
    expect(Math.max(...settle)).toBeGreaterThanOrEqual(1.5); // devagar: nada de chicote
  });

  it("the sound fades for a moment on both sides of every join (no click), and the project stays valid", () => {
    const [first, second, third] = videos();
    expect(first.audioFadeOut).toBe(JOIN_AUDIO_FADE_SECONDS);
    expect(second.audioFadeIn).toBe(JOIN_AUDIO_FADE_SECONDS);
    expect(third.audioFadeIn).toBe(JOIN_AUDIO_FADE_SECONDS);
    expect(() => validateProject(JSON.parse(JSON.stringify(montage)))).not.toThrow();
  });

  it("a continuous cut has no join to hide", () => {
    const plain = buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "C" }] });
    const v = plain.clips.filter((c) => c.assetId === "a" && !c.text);
    expect(v).toHaveLength(1);
    expect(v[0].keyframes).toHaveLength(0);
    expect(hideJoins(v, 30, { zoom: true })).toEqual(v);
  });

  it("with the Edição zoom on, only the sound is touched (the zoom already changes the framing)", () => {
    const out = hideJoins(videos().map((c) => ({ ...c, keyframes: [] })), 30, { zoom: false });
    expect(out.every((c) => c.keyframes.length === 0)).toBe(true);
    expect(out[1].audioFadeIn).toBe(JOIN_AUDIO_FADE_SECONDS);
  });
});
