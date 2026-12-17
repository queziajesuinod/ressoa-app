// RESSOA (Fase 5): motor da legenda estilizada.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import {
  applyTemplateToContent, autoEmphasis, captionLead, entranceKeyframes, groupBlocks, layoutBlock, timelineWords,
  CAPTION_TRACK_NAME, type CaptionWord, type Measure,
} from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES, normalizeTemplate } from "../src/ressoa/captions/templates";

const PREGACAO = BUILT_IN_TEMPLATES.find((t) => t.id === "pregacao")!;
const CORTE_SECO = BUILT_IN_TEMPLATES.find((t) => t.id === "corte-seco")!;
const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;
const W = (word: string, start: number, end = start + 0.3): CaptionWord => ({ word, start, end, key: start.toFixed(2) });
const CANVAS = { width: 1080, height: 1920, fps: 30 };

describe("modelos", () => {
  it("todo modelo define a fonte padrão e a de destaque", () => {
    for (const t of BUILT_IN_TEMPLATES) {
      expect(t.fonts.base.family, t.id).toBeTruthy();
      expect(t.fonts.emphasis.family, t.id).toBeTruthy();
    }
  });

  it("normalizeTemplate completa e prende valores vindos de fora", () => {
    const t = normalizeTemplate({ name: "Meu", sizes: { body: 9999 }, fonts: { emphasis: { family: "Fraunces Italic", color: "javascript:x" } }, layout: "xyz" });
    expect(t.sizes.body).toBe(220);
    expect(t.fonts.emphasis.family).toBe("Fraunces Italic");
    expect(t.fonts.emphasis.color).toBe(PREGACAO.fonts.emphasis.color); // cor inválida -> padrão
    expect(t.fonts.base.family).toBe(PREGACAO.fonts.base.family);
    expect(t.layout).toBe(PREGACAO.layout);
    expect(t.builtIn).toBe(false);
  });
});

describe("blocos", () => {
  it("fecha em pausa e pontuação, e ligação nunca fica sozinha", () => {
    const words = [W("nós", 0), W("estamos", 0.35), W("em", 0.7), W("um", 0.85), W("tempo.", 1.0), W("o", 2.5), W("Reino", 2.7)];
    const blocks = groupBlocks(words, PREGACAO, new Set());
    expect(blocks.map((b) => b.words.map((w) => w.word).join(" "))).toEqual(["nós estamos em um tempo.", "o Reino"]);
    expect(blocks[0].end).toBeLessThanOrEqual(blocks[1].start);
  });

  it("no corte seco o destaque fica sozinho no bloco", () => {
    const words = [W("eu", 0), W("creio", 0.3), W("milagres", 0.6), W("hoje", 0.9)];
    const blocks = groupBlocks(words, CORTE_SECO, new Set(["0.60"]));
    expect(blocks.map((b) => b.words.map((w) => w.word).join(" "))).toEqual(["eu creio", "milagres", "hoje"]);
  });

  it("os destaques automáticos são palavras longas e espaçadas", () => {
    const words = [W("o", 0), W("evangelho", 1), W("transforma", 2), W("vidas", 10), W("completamente", 20)];
    const chosen = autoEmphasis(words, 2);
    expect(chosen.size).toBe(2);
    expect(chosen.has("0.00")).toBe(false);
  });
});

describe("layout", () => {
  it("empilhado: cada palavra de conteúdo numa linha, ligação ao lado da seguinte, alinhadas pela base", () => {
    const words = [W("nós", 0), W("estamos", 0.35), W("em", 0.7), W("um", 0.85), W("tempo", 1.0)];
    const [block] = groupBlocks(words, PREGACAO, new Set(["1.00"]));
    const placed = layoutBlock(block, PREGACAO, CANVAS, measure);
    const ys = placed.map((p) => p.y);
    expect(ys[0]).toBeLessThan(ys[1]); // "nós" acima de "estamos"
    const emUm = placed.filter((p) => p.text === "em" || p.text === "um");
    const tempo = placed.find((p) => p.text === "tempo")!;
    expect(tempo.role).toBe("destaque");
    expect(tempo.style.fontFamily).toBe("Playfair Display Italic");
    expect(emUm.every((p) => p.style.fontSize < tempo.style.fontSize / 2)).toBe(true);
    expect(emUm.every((p) => p.x < tempo.x)).toBe(true); // na mesma linha, antes
    // Base alinhada: centro da pequena mais baixo que o da grande.
    expect(emUm[0].y).toBeGreaterThan(tempo.y);
  });

  it("revela palavra por palavra quando o modelo pede", () => {
    const [block] = groupBlocks([W("quando", 0), W("pregamos", 0.4)], PREGACAO, new Set());
    const placed = layoutBlock(block, PREGACAO, CANVAS, measure);
    // Cada palavra entra um pouco ANTES de ser dita (a entrada termina legível na hora da fala).
    expect(placed[0].start).toBe(0);
    expect(placed[1].start).toBeCloseTo(0.4 - captionLead(PREGACAO), 5);
    expect(placed[1].start).toBeLessThan(0.4);
    expect(new Set(placed.map((p) => p.end)).size).toBe(1); // somem juntas
  });

  it("respeita a zona segura do Reels (nada nos 260 px de baixo)", () => {
    const low = normalizeTemplate({ ...PREGACAO, positionY: 0.86 }, PREGACAO);
    const [block] = groupBlocks([W("palavra", 0), W("outra", 0.3), W("mais", 0.6)], low, new Set());
    const placed = layoutBlock(block, low, CANVAS, measure);
    for (const p of placed) expect(p.y + CANVAS.height / 2 + p.style.fontSize / 2).toBeLessThanOrEqual(CANVAS.height - 260 + 1);
  });
});

describe("animação", () => {
  it("desfoque = aparece e assenta; corte seco = sem quadros-chave", () => {
    const k = entranceKeyframes(PREGACAO, 1, 0);
    expect(k.find((x) => x.property === "opacity" && x.time === 0)!.value).toBe(0);
    expect(k.some((x) => x.property === "scale")).toBe(true);
    expect(entranceKeyframes(CORTE_SECO, 1, 0)).toEqual([]);
  });
});

describe("aplicar ao timeline", () => {
  const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const transcript = Array.from({ length: 1200 }, (_, i) => ({ word: i % 7 === 0 ? "de" : `palavra${i}`, start: i * 0.45, end: i * 0.45 + 0.35 }));

  it("troca a legenda pelos textos estilizados e o projeto continua válido", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
    const { content, words } = applyTemplateToContent(project, asset, transcript, PREGACAO, measure);
    expect(words).toBeGreaterThan(50);
    const next = { ...project, ...content };
    validateProject(JSON.parse(JSON.stringify(next)));
    const captions = next.clips.filter((c) => c.text);
    expect(captions.length).toBeGreaterThanOrEqual(words); // uma por palavra
    expect(next.tracks.filter((t) => t.name === CAPTION_TRACK_NAME)).toHaveLength(1);
    expect(captions.some((c) => c.text!.fontFamily === "Playfair Display Italic")).toBe(true); // destaques automáticos
  });

  it("destaques ligados/desligados à mão valem sobre os automáticos; correções trocam o texto", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
    const words = timelineWords(project, asset, transcript);
    const key = words[3].key;
    const none = { ...PREGACAO, emphasisPerCut: 0 };
    const { content } = applyTemplateToContent(project, asset, transcript, none, measure, { emphasisOn: [key], corrections: { [key]: "Jesus" } });
    const emph = content.clips.filter((c) => c.text?.fontFamily === "Playfair Display Italic");
    expect(emph.map((c) => c.text!.text)).toEqual(["Jesus"]); // nome próprio fica com maiúscula até no modelo em minúsculas
    const auto = applyTemplateToContent(project, asset, transcript, PREGACAO, measure).content.clips.filter((c) => c.text?.fontFamily === "Playfair Display Italic");
    const offKey = words.find((w) => auto.some((c) => c.text!.text === w.word.toLowerCase()))!.key;
    const off = applyTemplateToContent(project, asset, transcript, PREGACAO, measure, { emphasisOff: [offKey] }).content.clips
      .filter((c) => c.text?.fontFamily === "Playfair Display Italic");
    expect(off.some((c) => c.text!.text === words.find((w) => w.key === offKey)!.word.toLowerCase())).toBe(false);
  });
});

describe("aplicar ao projeto (em massa)", () => {
  const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 900, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const transcript = Array.from({ length: 1800 }, (_, i) => ({ word: `palavra${i}`, start: i * 0.45, end: i * 0.45 + 0.35 }));

  it("'todos os cortes' estiliza cada corte e deixa o vídeo completo com a legenda simples", async () => {
    const { applyStyleToProject } = await import("../src/ressoa/captions/applyStyle");
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }, { start: 300, end: 340, title: "B" }] });
    const full = project.otherTimelines!.find((t) => t.name.startsWith("Vídeo completo"))!;
    const { project: next, timelines, skipped } = applyStyleToProject(project, { asset, transcript, template: PREGACAO, measure, scope: "cortes" });
    expect(timelines).toBe(2);
    expect(skipped).toEqual([full.name]);
    validateProject(JSON.parse(JSON.stringify(next)));
    const styled = (clips: typeof next.clips) => clips.some((c) => c.text?.fontFamily === "Archivo Black");
    expect(styled(next.clips)).toBe(true);
    expect(styled(next.otherTimelines!.find((t) => t.name.startsWith("Corte 2"))!.clips)).toBe(true);
    expect(next.otherTimelines!.find((t) => t.id === full.id)).toBe(full); // intocado
  });
});

describe("5b: karaokê, espalhado e modelos novos", () => {
  const KARAOKE = BUILT_IN_TEMPLATES.find((t) => t.id === "karaoke")!;
  const ESPALHADO = BUILT_IN_TEMPLATES.find((t) => t.id === "espalhado")!;

  it("karaokê: cada palavra fica apagada até ser falada e acende depois", async () => {
    const { styledCaptionClips } = await import("../src/ressoa/captions/engine");
    const clips = styledCaptionClips("t", [W("eu", 0), W("creio", 0.5), W("hoje", 1.0)], KARAOKE, new Set(), measure, CANVAS);
    const creio = clips.filter((c) => c.text!.text === "CREIO").sort((a, b) => a.start - b.start);
    expect(creio).toHaveLength(2);
    expect(creio[0].transform.opacity).toBeCloseTo(KARAOKE.animation.dimOpacity);
    expect(creio[1].start).toBeCloseTo(0.5, 1);
    expect(creio[1].transform.opacity).toBe(1);
    expect(creio[0].start + creio[0].duration).toBeCloseTo(creio[1].start, 5); // sem buraco
  });

  it("espalhado: uma palavra por linha alternando colunas, dentro da tela", () => {
    const [block] = groupBlocks([W("o", 0), W("Reino", 0.2), W("de", 0.5), W("Deus", 0.6), W("chega", 0.9)], ESPALHADO, new Set());
    const placed = layoutBlock(block, ESPALHADO, CANVAS, measure);
    const reino = placed.find((p) => p.text === "Reino")!;
    const deus = placed.find((p) => p.text === "Deus")!;
    expect(Math.sign(reino.x)).not.toBe(Math.sign(deus.x)); // colunas opostas
    expect(deus.y).toBeGreaterThan(reino.y);
    for (const p of placed) expect(Math.abs(p.x) + 1).toBeLessThan(CANVAS.width / 2);
  });

  it("todos os modelos prontos geram legendas válidas no projeto", async () => {
    const { applyStyleToProject } = await import("../src/ressoa/captions/applyStyle");
    const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
    const transcript = Array.from({ length: 1200 }, (_, i) => ({ word: i % 9 === 0 ? "de" : `palavra${i}`, start: i * 0.45, end: i * 0.45 + 0.35 }));
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
    for (const template of BUILT_IN_TEMPLATES) {
      const { project: next, timelines } = applyStyleToProject(project, { asset, transcript, template, measure, scope: "atual" });
      expect(timelines, template.id).toBe(1);
      validateProject(JSON.parse(JSON.stringify(next)));
    }
  });
});

describe("nomes de pessoas e lugares", () => {
  it("keep their capital letter even in a lowercase style, from the list, from the whisper and from corrections", async () => {
    const { properNounIndexes } = await import("../src/ressoa/captions/properNouns");
    const words = ["Ele", "foi", "ao", "mar", "da", "galiléia", "com", "Getsemane", "e", "depois", "o", "getsemane", "ficou", "longe.", "Ninguém", "viu", "jesus", "nem", "os", "atos", "dele"]
      .map((word) => ({ word }));
    const proper = properNounIndexes(words);
    const pick = [...proper].sort((a, b) => a - b).map((i) => words[i].word);
    expect(pick).toEqual(["mar", "galiléia", "Getsemane", "getsemane", "jesus"]); // "da" (ligação), "Ninguém" (começo de frase) e "atos" (comum) ficam
    const corrected = properNounIndexes([{ word: "o" }, { word: "Arão" }], new Set([1]));
    expect([...corrected]).toEqual([1]); // correção escrita com maiúscula
  });

  it("the styled caption shows them capitalized in the lowercase Pregação style", () => {
    const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
    const words = [W("o", 1), W("mar", 1.3), W("morto", 1.6), W("de", 1.9), W("israel", 2.2)];
    const content = buildCutsProject({ asset, words: words.map((w) => ({ word: w.word, start: w.start + 100, end: w.end + 100 })), videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }] });
    const r = applyTemplateToContent(content, asset, words.map((w) => ({ word: w.word, start: w.start + 100, end: w.end + 100 })), PREGACAO, measure);
    const texts = r.content.clips.filter((c) => c.text && c.trackId === r.content.tracks.find((t) => t.name === CAPTION_TRACK_NAME)!.id).map((c) => c.text!.text);
    expect(texts).toEqual(expect.arrayContaining(["Mar", "Morto", "Israel", "o"]));
  });
});
