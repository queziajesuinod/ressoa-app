// RESSOA: legenda longe do rosto (a caixa do rosto vem do MediaPipe; aqui só a conta, pura).
import { describe, expect, it } from "vitest";
import { avoidFaceTop, faceSampleTimes, faceZoneOnCanvas, fromCrop, visibleSourceRect } from "../src/ressoa/captions/faceZone";
import { groupBlocks, layoutBlock, type CaptionWord, type Measure } from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";
import { coverScale } from "../src/ressoa/cuts/buildCutsProject";

const canvas = { width: 1080, height: 1920 };
const asset = { width: 1920, height: 1080 };
const clip = { transform: { x: 0, y: 0, scale: coverScale(asset), rotation: 0, opacity: 1 } } as never;
// Medido no culto (quadro recortado no 9:16, 360×640): rosto em x 191, y 119, 99×99.
const realFace = { x: 191 / 360, y: 119 / 640, width: 99 / 360, height: 99 / 640 };

describe("rosto na tela do corte", () => {
  it("the visible part of a 16:9 video in a 9:16 cut is the middle third", () => {
    const r = visibleSourceRect(clip, asset, canvas);
    expect(r.x).toBeCloseTo(0.342, 2);
    expect(r.w).toBeCloseTo(0.316, 2);
    expect(r).toMatchObject({ y: 0, h: 1 });
  });

  it("maps the face found on the crop back to the screen, with room for the mouth and the zoom", () => {
    const crop = visibleSourceRect(clip, asset, canvas);
    const boxes = Array.from({ length: 10 }, () => fromCrop(realFace, crop));
    const zone = faceZoneOnCanvas(boxes, clip, asset, canvas)!;
    expect(zone.top).toBeGreaterThan(250);
    expect(zone.top).toBeLessThan(360);
    expect(zone.bottom).toBeGreaterThan(660);
    expect(zone.bottom).toBeLessThan(760);
  });

  it("no zone when the face shows up in too few frames", () => {
    expect(faceZoneOnCanvas([realFace, null, null, null, null], clip, asset, canvas)).toBeNull();
  });

  it("the caption block leaves the face: below it if it fits, else above; untouched if it does not overlap", () => {
    const zone = { top: 300, bottom: 720 };
    const safe = { top: 150, bottom: 1650 };
    expect(avoidFaceTop(900, 200, zone, safe)).toBe(900);
    expect(avoidFaceTop(600, 200, zone, safe)).toBe(744);
    expect(avoidFaceTop(600, 200, { top: 300, bottom: 1500 }, safe)).toBe(600); // rosto na tela toda: fica
    expect(avoidFaceTop(600, 200, undefined, safe)).toBe(600);
  });

  it("samples spread over every piece of a montage, in source time", () => {
    const times = faceSampleTimes([{ sourceIn: 280, duration: 10, speed: 1 }, { sourceIn: 100, duration: 10, speed: 1 }], 4);
    expect(times).toEqual([282.5, 287.5, 102.5, 107.5]);
  });
});

describe("legenda posicionada fora do rosto", () => {
  const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;
  const W = (word: string, start: number): CaptionWord => ({ word, start, end: start + 0.3, key: start.toFixed(2) });
  it("a block that would sit on the face moves below it", () => {
    const base = BUILT_IN_TEMPLATES.find((t) => t.id === "pregacao")!;
    const t = { ...base, positionY: 0.27 };
    const [block] = groupBlocks([W("Deus", 1), W("pode", 1.3)], t, new Set());
    const plain = layoutBlock(block, t, canvas, measure);
    const moved = layoutBlock(block, t, canvas, measure, 1, { top: 300, bottom: 720 });
    const topOf = (ws: typeof plain) => Math.min(...ws.map((w) => w.y + canvas.height / 2 - w.style.fontSize / 2));
    expect(topOf(plain)).toBeLessThan(720);
    expect(topOf(moved)).toBeGreaterThan(720);
    const off = layoutBlock(block, { ...t, avoidFace: false }, canvas, measure, 1, { top: 300, bottom: 720 });
    expect(off.map((w) => w.y)).toEqual(plain.map((w) => w.y));
  });
});
