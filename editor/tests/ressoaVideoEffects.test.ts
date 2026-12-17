// RESSOA (Fase 6a): cor, zoom nas frases e momento P&B nos cortes.
import { describe, expect, it } from "vitest";
import { evaluateKeyframes, validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import type { CaptionWord } from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";
import { applyEditToProject, BUILT_IN_EDITS, normalizeEdit } from "../src/ressoa/edit/applyEdit";
import { chooseBeats, DENSITY, findPbMoment, LOOKS, mergeContinuous } from "../src/ressoa/edit/videoEffects";

const W = (word: string, start: number, end = start + 0.3): CaptionWord => ({ word, start, end, key: start.toFixed(2) });
const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
// Frases de 6 palavras; a 4ª frase é uma pergunta.
const transcript = Array.from({ length: 1200 }, (_, i) => {
  const end = i % 6 === 5;
  const question = end && Math.floor(i / 6) % 8 === 3;
  return { word: `palavra${i}${end ? (question ? "?" : ".") : ""}`, start: i * 0.4 + Math.floor(i / 6) * 0.5, end: i * 0.4 + Math.floor(i / 6) * 0.5 + 0.32 };
});
const PREGACAO = BUILT_IN_EDITS[0];

describe("batidas (trocas de enquadramento)", () => {
  it("caem em começos de frase e respeitam a densidade", () => {
    const words = transcript.slice(0, 120).map((w) => W(w.word, w.start, w.end));
    for (const density of ["calma", "media", "intensa"] as const) {
      const beats = chooseBeats(words, 0, 60, density);
      const gaps = beats.map((b, i) => b - (i ? beats[i - 1] : 0));
      expect(gaps.every((g) => g >= DENSITY[density].minGap - 1e-6), density).toBe(true);
      expect(gaps.every((g) => g <= DENSITY[density].maxGap + 2.6), density).toBe(true); // até o próximo começo de palavra
    }
    expect(chooseBeats(words, 0, 60, "intensa").length).toBeGreaterThan(chooseBeats(words, 0, 60, "calma").length);
  });

  it("o momento P&B pega uma pergunta", () => {
    const words = [W("eu", 0), W("creio.", 0.4), W("por", 1), W("que", 1.4), W("não", 1.8), W("agora?", 2.2), W("amém", 3.5)];
    expect(findPbMoment(words, new Set())).toEqual({ start: 1, end: 2.2 + 0.3 + 0.15 });
    expect(findPbMoment([W("sem", 0), W("pergunta.", 0.5)], new Set())).toBeNull();
  });
});

describe("aplicar o modelo de edição", () => {
  const project = () => buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }, { start: 300, end: 345, title: "B" }] });

  it("aplica cor e zoom em todos os cortes, deixa o vídeo completo como está, e o projeto continua válido", () => {
    const p = project();
    const full = p.otherTimelines!.find((t) => t.name.startsWith("Vídeo completo"))!;
    const result = applyEditToProject(p, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: PREGACAO, scope: "cortes" });
    validateProject(JSON.parse(JSON.stringify(result.project)));
    expect(result.timelines).toBe(2);
    expect(result.skipped).toEqual([full.name]);
    expect(result.beats).toBeGreaterThan(4);
    const video = result.project.clips.find((c) => c.assetId && !c.text)!;
    expect(video.adjustments.temperature).toBeCloseTo(LOOKS["cinema-quente"].adjustments.temperature);
    // O zoom muda o enquadramento ao longo do corte (escala varia), partindo da escala que enche o 9:16.
    const videos = result.project.clips.filter((c) => c.assetId && !c.text);
    const at = (t: number) => { const c = videos.find((v) => t >= v.start && t < v.start + v.duration)!; return evaluateKeyframes(c, t - c.start).transform.scale; };
    const scales = [0.5, 5, 10, 20, 30, 40].map(at);
    expect(new Set(scales.map((s) => s.toFixed(3))).size).toBeGreaterThan(2);
    expect(Math.min(...scales)).toBeGreaterThanOrEqual(video.transform.scale - 1e-6);
    expect(result.project.otherTimelines!.find((t) => t.id === full.id)).toBe(full);
  });

  it("momento P&B: um pedaço sem cor e a legenda daquele trecho em destaque", () => {
    const result = applyEditToProject(project(), { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: PREGACAO, scope: "atual" });
    expect(result.pbMoments).toBe(1);
    const videos = result.project.clips.filter((c) => c.assetId && !c.text);
    expect(videos.some((c) => c.adjustments.saturation === 0)).toBe(true);
    expect(videos.some((c) => c.adjustments.saturation > 0)).toBe(true);
  });

  it("reaplicar não divide de novo, e 'Sem efeitos' desfaz cor, zoom e P&B", () => {
    const once = applyEditToProject(project(), { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: PREGACAO, scope: "atual" }).project;
    const twice = applyEditToProject(once, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: PREGACAO, scope: "atual" }).project;
    const count = (p: typeof once) => p.clips.filter((c) => c.assetId && !c.text).length;
    expect(count(twice)).toBe(count(once));
    const none = applyEditToProject(twice, { asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: BUILT_IN_EDITS.find((e) => e.id === "sem-efeitos")!, scope: "atual" }).project;
    const videos = none.clips.filter((c) => c.assetId && !c.text);
    expect(videos).toHaveLength(1); // pedaços juntados de volta
    expect(videos[0].keyframes.filter((k) => k.property === "scale")).toEqual([]);
    expect(videos[0].adjustments.saturation).toBe(1);
  });

  it("mergeContinuous não junta trechos que não são contínuos no vídeo", () => {
    const p = project();
    const full = p.otherTimelines!.find((t) => t.name.startsWith("Vídeo completo"))!;
    const before = full.clips.filter((c) => c.assetId && !c.text);
    expect(mergeContinuous(before, 30)).toHaveLength(before.length);
  });

  it("normalizeEdit completa e corrige valores vindos de fora", () => {
    const e = normalizeEdit({ name: "X", video: { look: "neon", zoom: { density: "louca", enabled: true } } });
    expect(e.video.look).toBe(PREGACAO.video.look);
    expect(e.video.zoom.density).toBe(PREGACAO.video.zoom.density);
    expect(e.video.zoom.enabled).toBe(true);
  });
});
