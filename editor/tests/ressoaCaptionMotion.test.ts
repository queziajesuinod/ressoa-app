// RESSOA: movimento da legenda (ideias estudadas na fabrica, código nosso): mola, palavras
// escalonadas, saída rápida só com respiro, força pelo volume, ritmo pela fala, destaque respira.
import { describe, expect, it } from "vitest";
import type { Keyframe } from "../src/core/types";
import {
  breatheKeyframes, captionLead, energyAmplitude, entranceKeyframes, groupBlocks, layoutBlock, paceFactor, styledCaptionClips,
  type CaptionWord, type Measure,
} from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES, normalizeTemplate } from "../src/ressoa/captions/templates";
import { wordEnergy, type PausedWord } from "../src/ressoa/cuts/pauses";

const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;
const CANVAS = { width: 1080, height: 1920, fps: 30 };
const W = (word: string, start: number, end = start + 0.3, energy?: number): CaptionWord => ({ word, start, end, key: start.toFixed(2), ...(energy === undefined ? {} : { energy }) });
const BASE = BUILT_IN_TEMPLATES.find((t) => t.id === "contorno")!;
const tpl = (animation: object, vfx: object = {}) => normalizeTemplate({ ...BASE, animation: { ...BASE.animation, ...animation }, vfx: { ...BASE.vfx, stamp: false, ...vfx } }, BASE);
const of = (kfs: Keyframe[], p: Keyframe["property"]) => kfs.filter((k) => k.property === p).sort((a, b) => a.time - b.time);

describe("entrada com mola", () => {
  it("moves scale, height and opacity together, overshoots and settles", () => {
    const kfs = entranceKeyframes(tpl({ entrance: "mola", duration: 0.26, exit: "corte" }), 1.2, 100);
    const scale = of(kfs, "scale");
    expect(scale[0].value).toBeLessThan(0.8);
    expect(Math.max(...scale.map((k) => k.value))).toBeGreaterThan(1.02); // passa do ponto
    expect(scale[scale.length - 1].value).toBe(1);
    expect(of(kfs, "y")[0].value).toBeGreaterThan(100);
    expect(of(kfs, "y").at(-1)!.value).toBe(100);
    expect(of(kfs, "opacity")[0].value).toBe(0);
  });

  it("a louder word enters with more strength (follow the voice)", () => {
    const t = tpl({ entrance: "mola", followVolume: true });
    const soft = of(entranceKeyframes(t, 1, 0, 1, { amp: energyAmplitude(t, 0) }), "scale")[0].value;
    const loud = of(entranceKeyframes(t, 1, 0, 1, { amp: energyAmplitude(t, 1) }), "scale")[0].value;
    expect(loud).toBeLessThan(soft);
    expect(energyAmplitude(tpl({ followVolume: false }), 1)).toBe(1);
  });
});

describe("saída rápida", () => {
  const t = tpl({ entrance: "fade", duration: 0.2, exit: "rapida" });
  it("exits in half the entrance time when there is a breath before the next block", () => {
    const op = of(entranceKeyframes(t, 1.5, 0, 1, { gapAfter: 0.5 }), "opacity");
    expect(op.at(-1)).toMatchObject({ time: 1.5, value: 0 });
    expect(1.5 - op.at(-2)!.time).toBeCloseTo(0.1, 5);
  });
  it("does not blink when the next block comes right away", () => {
    const op = of(entranceKeyframes(t, 1.5, 0, 1, { gapAfter: 0.02 }), "opacity");
    expect(op.at(-1)!.value).toBe(1);
  });
});

describe("palavras escalonadas e ritmo", () => {
  it("words of a whole block come in one after the other", () => {
    const t = tpl({ entrance: "mola", reveal: "bloco", stagger: 0.067, karaoke: false });
    const [block] = groupBlocks([W("Deus", 1), W("pode", 1.05), W("tudo", 1.1)], t, new Set());
    const starts = layoutBlock(block, t, CANVAS, measure).map((p) => p.start);
    // Palavras ditas em seguida: entram juntas no começo do bloco (já antecipadas, nunca depois de faladas).
    expect(starts[0]).toBe(1);
    for (const [i, at] of [1, 1.05, 1.1].entries()) expect(starts[i]).toBeLessThanOrEqual(at);
    const slow = layoutBlock(groupBlocks([W("Deus", 1), W("pode", 1.5), W("tudo", 2)], t, new Set())[0], t, CANVAS, measure).map((p) => p.start);
    expect(slow[1] - slow[0]).toBeCloseTo(0.067, 5);
    expect(slow[2] - slow[0]).toBeCloseTo(0.134, 5);
  });

  it("fast speech gets a shorter entrance", () => {
    const fast = Array.from({ length: 40 }, (_, i) => W(`p${i}`, i * 0.2, i * 0.2 + 0.18)); // 300 palavras/min
    const calm = Array.from({ length: 40 }, (_, i) => W(`p${i}`, i * 0.5, i * 0.5 + 0.4)); // 120 palavras/min
    expect(paceFactor(fast)).toBeCloseTo(0.55, 2);
    expect(paceFactor(calm)).toBe(1);
  });
});

describe("destaque respira", () => {
  it("pulses gently between the entrance and the exit and rests at normal size", () => {
    const kfs = breatheKeyframes(0.3, 2.2);
    expect(kfs.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...kfs.map((k) => k.value))).toBeLessThan(1.06);
    expect(kfs.at(-1)!.value).toBe(1);
    expect(kfs.at(-1)!.time).toBeLessThanOrEqual(2.2);
  });

  it("only the emphasis word breathes, on the clip that stays until the end", () => {
    const t = tpl({ entrance: "mola", reveal: "bloco", exit: "corte" }, { breathe: true });
    const words = [W("graça", 1, 1.4), W("de", 3, 3.2), W("Deus", 3.2, 3.6)];
    const clips = styledCaptionClips("t", words, t, new Set(["1.00"]), measure, CANVAS);
    const emphasis = clips.find((c) => c.text?.text.toLocaleLowerCase("pt-BR").includes("graça"))!;
    const others = clips.filter((c) => c !== emphasis);
    expect(of(emphasis.keyframes ?? [], "scale").filter((k) => k.value > 1.01 && k.time > 0.3).length).toBeGreaterThan(0);
    for (const c of others) expect(of(c.keyframes ?? [], "scale").filter((k) => k.time > 0.4).length).toBe(0);
  });
});

describe("volume por palavra", () => {
  it("a word said louder than its surroundings gets more energy", () => {
    const levels: number[] = [];
    for (let i = 0; i < 1000; i += 1) levels.push(i >= 400 && i < 450 ? -8 : i % 50 < 40 ? -22 : -55);
    const input: PausedWord[] = [{ word: "a", start: 1, end: 1.3 }, { word: "b", start: 4, end: 4.4 }];
    const [calm, loud] = wordEnergy(input, Float32Array.from(levels));
    expect(calm.energy!).toBeCloseTo(0.5, 1); // voz normal do trecho
    expect(loud.energy!).toBeGreaterThan(calm.energy!);
    expect(loud.energy!).toBeLessThanOrEqual(1);
  });
});

describe("projeto válido com o movimento novo", () => {
  it("every built-in template with spring, stagger, quick exit and breathing makes a valid project", async () => {
    const { buildCutsProject } = await import("../src/ressoa/cuts/buildCutsProject");
    const { applyTemplateToContent } = await import("../src/ressoa/captions/engine");
    const { validateProject } = await import("../src/core/model");
    const asset = { id: "a", name: "v.mp4", path: "C:\\v.mp4", url: "reacut-media://a", kind: "video" as const, duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
    const words = Array.from({ length: 200 }, (_, i) => ({ word: i % 9 === 8 ? `fim${i}.` : `palavra${i}`, start: 100 + i * 0.3, end: 100 + i * 0.3 + 0.25, energy: (i % 10) / 10 }));
    const project = buildCutsProject({ asset, words, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 150, title: "T", segments: [{ start: 130, end: 150 }, { start: 100, end: 120 }] }] });
    for (const t of BUILT_IN_TEMPLATES) {
      const { content } = applyTemplateToContent(project, asset, words, normalizeTemplate({ ...t, vfx: { ...t.vfx, breathe: true } }, t), measure);
      expect(() => validateProject(JSON.parse(JSON.stringify({ ...project, ...content }))), t.id).not.toThrow();
    }
  });
});

describe("legenda antecipada (não fica atrasada com estilo)", () => {
  it("the lead follows how long each entrance takes to become readable, from 0.05 to 0.2 s", () => {
    expect(captionLead(tpl({ entrance: "corte", duration: 0 }))).toBe(0.05);
    expect(captionLead(tpl({ entrance: "mola", duration: 0.26 }))).toBeCloseTo(0.141, 3);
    expect(captionLead(tpl({ entrance: "fade", duration: 0.3 }))).toBe(0.2);
  });

  it("styled caption blocks start before their first word, without overlapping each other", () => {
    const t = tpl({ entrance: "mola", duration: 0.26, reveal: "bloco" });
    const words = [W("Deus", 1, 1.3), W("pode.", 1.3, 1.6), W("Ele", 3, 3.3), W("faz.", 3.3, 3.6)];
    const clips = styledCaptionClips("t", words, t, new Set(), measure, CANVAS).sort((a, b) => a.start - b.start);
    const deus = clips.find((c) => c.text!.text.toLowerCase().startsWith("deus"))!;
    const ele = clips.find((c) => c.text!.text.toLowerCase().startsWith("ele"))!;
    expect(deus.start).toBeLessThan(1);
    expect(ele.start).toBeLessThan(3);
    expect(ele.start).toBeGreaterThan(2.7);
    expect(deus.start + deus.duration).toBeLessThanOrEqual(ele.start + 1e-6);
  });
});
