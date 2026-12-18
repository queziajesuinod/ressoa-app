// RESSOA (Fase 2b): montagem do projeto de cortes (1 timeline por corte).
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCaptionBlocks, buildCutsProject, coverScale, CUT_CANVAS, FULL_VIDEO_TIMELINE_NAME, MAX_CUT_SECONDS, snapToWords, type Word } from "../src/ressoa/cuts/buildCutsProject";
import { CUT_STYLES, RAW_CAPTION_STYLE, VIDEO_TYPES } from "../src/ressoa/cuts/cutStyles";
import { projectForTimeline } from "../src/ressoa/edit/levels";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";

const asset: MediaAsset = {
  id: "asset-1", name: "Culto domingo.mp4", path: "C:\\Videos\\Ressoa\\Culto domingo.mp4", url: "reacut-media://asset-1",
  kind: "video", duration: 3600, width: 1920, height: 1080, fps: 30, hasAudio: true,
};

// Uma palavra a cada 0,4 s, com uma pausa longa em 112 s e um ponto final em "fé.".
function wordsBetween(start: number, end: number): Word[] {
  const out: Word[] = [];
  let i = 0;
  for (let t = start; t < end; t += 0.4, i += 1) {
    const gap = t >= 112 && t < 113.5 ? 1.2 : 0;
    out.push({ word: i % 9 === 8 ? "fé." : `p${i}`, start: t + gap, end: t + gap + 0.3 });
  }
  return out;
}

const WORDS = wordsBetween(95, 260);
const CUTS = [
  { start: 100, end: 140, title: "Fé que move montanhas" },
  { start: 200, end: 250, title: "Graça" },
];

describe("buildCaptionBlocks", () => {
  it("groups words into short blocks relative to the cut start", () => {
    const blocks = buildCaptionBlocks(WORDS, { start: 100, end: 140 }, CUT_STYLES.podcast);
    expect(blocks.length).toBeGreaterThan(10);
    for (const b of blocks) {
      expect(b.text.split(" ").length).toBeLessThanOrEqual(3);
      expect(b.text.length).toBeLessThanOrEqual(18);
      expect(b.start).toBeGreaterThanOrEqual(0);
      expect(b.end).toBeLessThanOrEqual(40);
      expect(b.end).toBeGreaterThan(b.start);
    }
  });

  it("closes a block on final punctuation and on long pauses", () => {
    const blocks = buildCaptionBlocks(WORDS, { start: 100, end: 140 }, { maxWords: 20, maxChars: 200, pauseGap: 0.5 });
    expect(blocks.some((b) => b.text.endsWith("fé."))).toBe(true);
    expect(blocks.every((b) => !b.text.includes("fé. "))).toBe(true);
  });

  it("returns nothing when the cut has no words", () => {
    expect(buildCaptionBlocks(WORDS, { start: 3000, end: 3010 }, CUT_STYLES.aula)).toEqual([]);
  });
});

describe("coverScale", () => {
  it("fills 9:16 with a 16:9 source and keeps 9:16 sources as is", () => {
    expect(coverScale({ width: 1920, height: 1080 })).toBeCloseTo((1920 / 1080) ** 2, 5);
    expect(coverScale({ width: 1080, height: 1920 })).toBe(1);
  });
});

describe("buildCutsProject", () => {
  it("creates one valid 9:16 timeline per cut, with video, captions and names", () => {
    const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, videoType: "culto", projectName: "Culto domingo" });
    const validated = validateProject(JSON.parse(JSON.stringify(project)));
    expect(validated.width).toBe(CUT_CANVAS.width);
    expect(validated.height).toBe(CUT_CANVAS.height);
    expect(validated.otherTimelines).toHaveLength(2); // corte 2 + vídeo completo
    expect(validated.activeTimeline?.name).toBe("Corte 1 — Fé que move montanhas");
    expect(validated.otherTimelines![0].name).toBe("Corte 2 — Graça");

    const video = validated.clips.find((c) => c.assetId === asset.id)!;
    // bordas alinhadas às palavras: começa no início da palavra que cruzava 100 s
    expect(video.sourceIn).toBeGreaterThan(99.5);
    expect(video.sourceIn).toBeLessThanOrEqual(100);
    expect(Math.abs(video.duration - 40)).toBeLessThan(0.8);
    expect(video.transform.scale).toBeCloseTo(coverScale(asset), 5);

    const captions = validated.clips.filter((c) => c.text);
    expect(captions.length).toBeGreaterThan(5);
    expect(captions[0].text!.color).toBe(RAW_CAPTION_STYLE.caption.color);
    expect(captions[0].transform.y).toBe(RAW_CAPTION_STYLE.captionY);
    expect(captions.every((c) => c.start + c.duration <= video.duration + 1e-6)).toBe(true);
  });

  it("gives every timeline its own tracks (no cross-timeline references)", () => {
    const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, videoType: "podcast", projectName: "P" });
    const first = new Set(project.tracks.map((t) => t.id));
    const second = project.otherTimelines![0];
    expect(second.tracks.some((t) => first.has(t.id))).toBe(false);
    expect(second.clips.every((c) => second.tracks.some((t) => t.id === c.trackId))).toBe(true);
  });

  it("uses the same raw captions for every type: no animation, no headline (style comes later)", () => {
    for (const videoType of VIDEO_TYPES) {
      const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, videoType, projectName: "A" });
      validateProject(JSON.parse(JSON.stringify(project)));
      const captions = project.clips.filter((c) => c.text);
      expect(captions.every((c) => c.keyframes.length === 0), videoType).toBe(true);
      expect(captions.every((c) => c.text!.fontSize === RAW_CAPTION_STYLE.caption.fontSize), videoType).toBe(true);
      expect(project.clips.some((c) => c.text?.text === "Fé que move montanhas"), videoType).toBe(false); // sem título no topo
    }
  });

  it("clamps cuts to the video length and drops invalid ones", () => {
    const project = buildCutsProject({
      asset, words: WORDS, videoType: "palestra", projectName: "x",
      cuts: [{ start: 3590, end: 3700, title: "fim" }, { start: 50, end: 50.5, title: "curto" }, { start: NaN, end: 10, title: "nan" }],
    });
    expect(project.otherTimelines!.map((t) => t.name)).toEqual([FULL_VIDEO_TIMELINE_NAME]);
    expect(project.clips.find((c) => c.assetId)!.duration).toBe(10);
  });

  it("refuses when no cut is usable", () => {
    expect(() => buildCutsProject({ asset, cuts: [], words: WORDS, videoType: "aula", projectName: "x" })).toThrow(/Nenhum corte/);
  });

  it("never makes a cut longer than 1 minute", () => {
    const project = buildCutsProject({ asset, words: WORDS, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 250, title: "longo" }] });
    expect(MAX_CUT_SECONDS).toBe(60);
    const longVideo = project.clips.find((c) => c.assetId)!;
    expect(longVideo.duration).toBeLessThanOrEqual(60);
    expect(longVideo.duration).toBeGreaterThan(59);
    expect(project.clips.every((c) => c.start + c.duration <= 60 + 1e-6)).toBe(true);
  });

  it("adds a last timeline with the whole video for manual cuts", () => {
    const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, videoType: "podcast", projectName: "P" });
    validateProject(JSON.parse(JSON.stringify(project)));
    const full = project.otherTimelines!.at(-1)!;
    expect(full.name).toBe(FULL_VIDEO_TIMELINE_NAME);
    expect(full.index).toBe(2);
    expect(full.width).toBe(1080);
    expect(full.height).toBe(1920);
    const video = full.clips.find((c) => c.assetId === asset.id)!;
    expect(video.sourceIn).toBe(0);
    expect(video.duration).toBe(asset.duration);
    expect(video.transform.scale).toBeCloseTo(coverScale(asset), 5);
    // O vídeo bruto vem transcrito: legenda do vídeo inteiro, no tempo original.
    const captions = full.clips.filter((c) => c.text);
    expect(captions.length).toBeGreaterThan(20);
    expect(captions.every((c) => c.keyframes.length === 0)).toBe(true); // leve: sem animação
    expect(captions[0].start).toBeCloseTo(95, 0);
    expect(captions.at(-1)!.start).toBeGreaterThan(250);
  });

  it("keeps a 2-hour transcribed video under the editor's 30 MB project limit", () => {
    const longAsset = { ...asset, duration: 2 * 3600 };
    const words: Word[] = [];
    for (let t = 0; t < longAsset.duration - 1; t += 0.4) words.push({ word: `palavra${Math.round(t * 10)}`, start: t, end: t + 0.3 });
    const started = Date.now();
    const project = buildCutsProject({ asset: longAsset, cuts: CUTS, words, videoType: "podcast", projectName: "longo" });
    const json = JSON.stringify(project);
    validateProject(JSON.parse(json));
    expect(json.length).toBeLessThan(30 * 1024 * 1024);
    const fullCaptions = project.otherTimelines!.at(-1)!.clips.filter((c) => c.text);
    expect(fullCaptions.length).toBeLessThanOrEqual(1500); // vídeo completo leve para não travar o editor
    expect(Date.now() - started).toBeLessThan(15000);
  });

  it("builds the full timeline only from speech moments, joined and captioned", () => {
    const speech = [{ start: 100, end: 160 }, { start: 200, end: 250 }];
    const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, speech, videoType: "culto", projectName: "C" });
    validateProject(JSON.parse(JSON.stringify(project)));
    const full = project.otherTimelines!.at(-1)!;
    const videos = full.clips.filter((c) => c.assetId);
    expect(videos).toHaveLength(2);
    expect(videos[0].start).toBe(0);
    expect(Math.abs(videos[0].sourceIn - 100)).toBeLessThan(0.5);
    expect(Math.abs(videos[1].sourceIn - 200)).toBeLessThan(0.5);
    expect(videos[1].start).toBeCloseTo(videos[0].duration, 1); // emendados
    const captions = full.clips.filter((c) => c.text);
    const total = videos.reduce((sum, v) => sum + v.duration, 0);
    expect(captions.every((c) => c.start >= 0 && c.start + c.duration <= total + 1e-6)).toBe(true);
    expect(captions.some((c) => c.start >= 60)).toBe(true); // legenda do 2º momento vem depois do 1º
  });

  it("keeps each cut inside one speech moment and drops cuts that fall on songs", () => {
    const speech = [{ start: 100, end: 160 }, { start: 200, end: 250 }];
    const project = buildCutsProject({
      asset, words: WORDS, speech, videoType: "culto", projectName: "C",
      cuts: [{ start: 140, end: 195, title: "atravessa o louvor" }, { start: 165, end: 199, title: "só louvor" }, { start: 205, end: 245, title: "dentro" }],
    });
    const timelines = [project, ...project.otherTimelines!.slice(0, -1)];
    const videos = timelines.map((t) => t.clips.find((c) => c.assetId)!);
    expect(videos).toHaveLength(2); // o corte só sobre louvor caiu
    expect(Math.abs(videos[0].sourceIn - 140)).toBeLessThan(0.5);
    expect(videos[0].sourceIn + videos[0].duration).toBeLessThanOrEqual(160.5);
    expect(Math.abs(videos[1].sourceIn - 205)).toBeLessThan(0.5);
  });
});

describe("snapToWords (bordas dos cortes nas palavras)", () => {
  // palavras: [10.0-10.6] [10.8-11.5] [12.0-12.9] ... (sem sobreposição)
  const words: Word[] = [
    { word: "Deus", start: 10.0, end: 10.6 },
    { word: "é", start: 10.8, end: 11.5 },
    { word: "fiel", start: 12.0, end: 12.9 },
    { word: "sempre", start: 13.4, end: 14.2 },
  ];

  it("moves a start that falls inside a word back to that word's beginning", () => {
    const r = snapToWords({ start: 11.0, end: 14.0 }, words);
    expect(r.start).toBeCloseTo(10.72, 5); // "é" começa 10.8 (folga 0.08, sem invadir "Deus")
  });

  it("extends an end that falls inside a word to that word's end", () => {
    const r = snapToWords({ start: 10.0, end: 12.5 }, words);
    expect(r.end).toBeCloseTo(13.05, 5); // "fiel" termina 12.9 (+0.15 de folga)
  });

  it("never invades the neighbouring words with the padding", () => {
    const tight: Word[] = [{ word: "a", start: 0, end: 1 }, { word: "b", start: 1.02, end: 2 }, { word: "c", start: 2.05, end: 3 }];
    const r = snapToWords({ start: 1.5, end: 2.02 }, tight); // fim entre "b" e "c"
    expect(r.start).toBe(1); // termina "a" em 1.0: não entra nela
    expect(r.end).toBe(2.05); // começa "c" em 2.05: não entra nela
  });

  it("respects the 1-minute limit by ending on the last whole word that fits", () => {
    const many: Word[] = Array.from({ length: 200 }, (_, i) => ({ word: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));
    const r = snapToWords({ start: 0.2, end: 80 }, many, 60);
    expect(r.end - r.start).toBeLessThanOrEqual(60);
    const inside = many.filter((w) => w.start < r.end && w.end > r.start);
    expect(inside.every((w) => w.start >= r.start - 1e-9 && w.end <= r.end + 1e-9)).toBe(true);
  });

  it("keeps cuts in the project aligned to whole words", () => {
    const project = buildCutsProject({ asset, words: WORDS, videoType: "culto", projectName: "x", cuts: [{ start: 100.15, end: 139.9, title: "A" }] });
    const video = project.clips.find((c) => c.assetId)!;
    const inEdge = (t: number) => WORDS.some((w) => t > w.start + 1e-6 && t < w.end - 1e-6);
    expect(inEdge(video.sourceIn)).toBe(false);
    expect(inEdge(video.sourceIn + video.duration)).toBe(false);
  });
});

// RESSOA: o volume de cada corte é medido num projeto só com aquele timeline; antes ele levava a ordem
// original (ex.: 4) e a validação recusava — o "Aplicar" da Edição não media o volume de nenhum corte além do 1º.
describe("projectForTimeline", () => {
  it("gera um projeto válido para qualquer corte, ativo ou não", () => {
    const project = buildCutsProject({ asset, cuts: CUTS, words: WORDS, videoType: "culto", projectName: "Culto" });
    const ids = [project.activeTimeline!.id, ...project.otherTimelines!.map((t) => t.id)];
    for (const id of ids) {
      const single = projectForTimeline(project, id);
      const validated = validateProject(JSON.parse(JSON.stringify(single)));
      expect(validated.activeTimeline).toMatchObject({ id, index: 0 });
    }
    const activeLast = { ...project, activeTimeline: { ...project.activeTimeline!, index: 2 } };
    expect(() => validateProject(JSON.parse(JSON.stringify(projectForTimeline(activeLast, activeLast.activeTimeline.id))))).not.toThrow();
  });
});

describe("modelos de legenda", () => {
  it("cada modelo tem um identificador só dele (repetido, escolher um aplicava o outro)", () => {
    const ids = BUILT_IN_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
