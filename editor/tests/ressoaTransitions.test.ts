// RESSOA (Fase 6b): acentos de transição e efeitos na legenda.
import { describe, expect, it } from "vitest";
import { evaluateKeyframes, validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { applyTemplateToContent, stampKeyframes, type Measure } from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES, normalizeTemplate } from "../src/ressoa/captions/templates";
import { applyEditToProject, BUILT_IN_EDITS } from "../src/ressoa/edit/applyEdit";
import { accentClip, accentColor, chooseAccentTimes, TRANSITION_TRACK_NAME } from "../src/ressoa/edit/transitions";

const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
const solid: MediaAsset = { id: "s1", name: "solid-f26b21.png", path: "C:\\solid.png", url: "y", kind: "image", duration: 5, width: 1080, height: 1920, fps: 30, hasAudio: false };
const transcript = Array.from({ length: 1200 }, (_, i) => {
  const end = i % 6 === 5;
  const question = end && Math.floor(i / 6) % 8 === 3;
  return { word: `palavra${i}${end ? (question ? "?" : ".") : ""}`, start: i * 0.4 + Math.floor(i / 6) * 0.5, end: i * 0.4 + Math.floor(i / 6) * 0.5 + 0.32 };
});
const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;

describe("acentos de transição", () => {
  it("ficam espaçados, longe das bordas, com o momento P&B primeiro", () => {
    const times = chooseAccentTimes([2, 3, 9, 10, 20, 39.5], { start: 14 }, 0, 40, 3);
    expect(times).toEqual([2, 14, 20]);
    expect(chooseAccentTimes([0.5, 39.9], null, 0, 40, 3)).toEqual([]); // colados nas bordas
    expect(chooseAccentTimes([5], null, 0, 40, 0)).toEqual([]);
  });

  it("o painel cobre o quadro exatamente no instante da troca; flash branco vira cor quente", () => {
    const clip = accentClip("painel", 10, solid, "t", { width: 1080, fps: 30 });
    expect(Math.abs(evaluateKeyframes(clip, 10 - clip.start).transform.x)).toBeLessThan(1);
    expect(evaluateKeyframes(clip, 0).transform.x).toBeGreaterThan(1000);
    expect(accentColor("#ffffff")).not.toBe("#FFFFFF");
  });

  it("modelo Pregação: acentos numa faixa entre legenda e vídeo; reaplicar não duplica; projeto válido", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const run = (p: typeof project) => applyEditToProject(p, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: BUILT_IN_EDITS[0], scope: "atual", solidAsset: solid });
    const once = run(project);
    expect(once.accents).toBeGreaterThan(0);
    expect(once.accents).toBeLessThanOrEqual(BUILT_IN_EDITS[0].transitions.maxPerCut);
    validateProject(JSON.parse(JSON.stringify(once.project)));
    const names = once.project.tracks.map((t) => t.name);
    expect(names.indexOf(TRANSITION_TRACK_NAME)).toBeGreaterThan(names.indexOf("Legenda"));
    expect(names.indexOf(TRANSITION_TRACK_NAME)).toBeLessThan(names.indexOf("Vídeo"));
    const twice = run(once.project);
    const count = (p: typeof project) => p.clips.filter((c) => c.assetId === solid.id).length;
    expect(count(twice.project)).toBe(count(once.project));
    expect(twice.project.assets.filter((a) => a.id === solid.id)).toHaveLength(1);
    const off = applyEditToProject(twice.project, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: BUILT_IN_EDITS.find((e) => e.id === "sem-efeitos")!, scope: "atual" });
    expect(count(off.project)).toBe(0);
  });
});

describe("efeitos na legenda", () => {
  const project = () => buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });

  it("brilho vira sombra colorida sem deslocamento; sublinhado só nos destaques", () => {
    const t = normalizeTemplate({ ...BUILT_IN_TEMPLATES[0], vfx: { glow: "#FFD400", underlineEmphasis: "#EEBE22", stamp: false } }, BUILT_IN_TEMPLATES[0]);
    const { content } = applyTemplateToContent(project(), asset, transcript, t, measure);
    const captions = content.clips.filter((c) => c.text);
    expect(captions.every((c) => c.text!.shadow?.color === "#FFD400" && c.text!.shadow?.offsetY === 0)).toBe(true);
    const underlined = captions.filter((c) => c.text!.underline);
    expect(underlined.length).toBeGreaterThan(0);
    expect(underlined.every((c) => c.text!.fontFamily === t.fonts.emphasis.family)).toBe(true);
    validateProject(JSON.parse(JSON.stringify({ ...project(), ...content })));
  });

  it("carimbo: destaque entra grande, treme e assenta na posição", () => {
    const k = stampKeyframes(40, 1);
    const at = (time: number) => evaluateKeyframes({ keyframes: k, transform: { x: 40, y: 0, scale: 1, rotation: 0, opacity: 1, flipX: false, flipY: false } } as never, time).transform;
    expect(at(0).scale).toBeGreaterThan(1.5);
    expect(at(0.22).scale).toBeCloseTo(1, 5);
    expect(at(0.22).x).toBeCloseTo(40, 5);
    expect(at(0.22).rotation).toBeCloseTo(0, 5);
    const t = normalizeTemplate({ ...BUILT_IN_TEMPLATES[0], vfx: { glow: null, underlineEmphasis: null, stamp: true } }, BUILT_IN_TEMPLATES[0]);
    const { content } = applyTemplateToContent(project(), asset, transcript, t, measure);
    const emph = content.clips.filter((c) => c.text?.fontFamily === t.fonts.emphasis.family);
    expect(emph.every((c) => c.keyframes.some((kf) => kf.property === "rotation"))).toBe(true);
  });
});

describe("modelos por gênero (do Ressoa)", () => {
  const GENEROS = ["trailer", "documentario", "thriller", "revista", "comedia"];

  it("cada gênero existe como legenda e como edição, com fonte padrão e de destaque", () => {
    for (const id of GENEROS) {
      const cap = BUILT_IN_TEMPLATES.find((t) => t.id === id);
      const ed = BUILT_IN_EDITS.find((e) => e.id === id);
      expect(cap, id).toBeTruthy();
      expect(ed, id).toBeTruthy();
      expect(cap!.fonts.base.family && cap!.fonts.emphasis.family, id).toBeTruthy();
      expect(normalizeTemplate(cap, cap!), id).toEqual({ ...cap, builtIn: false }); // valores dentro das faixas
    }
  });

  it("todos os modelos de edição prontos deixam o projeto válido", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    for (const edit of BUILT_IN_EDITS) {
      const result = applyEditToProject(project, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit, scope: "atual", solidAsset: solid });
      validateProject(JSON.parse(JSON.stringify(result.project)));
      expect(result.accents <= edit.transitions.maxPerCut, edit.id).toBe(true);
    }
  });
});
