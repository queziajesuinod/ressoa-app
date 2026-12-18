// RESSOA (Fase 5): motor da legenda estilizada.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import {
  applyTemplateToContent, autoEmphasis, captionLead, cascadeGroups, comparisonHalves, entranceKeyframes, groupBlocks, layoutBlock, timelineWords,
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

  it("trechos: o estilo escolhido só nos trechos da IA, a legenda do projeto no resto, sem os dois juntos na tela", async () => {
    const { applyStyleToProject, styleTargets } = await import("../src/ressoa/captions/applyStyle");
    const ESPALHADO = BUILT_IN_TEMPLATES.find((t) => t.id === "espalhado")!;
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 140, title: "A" }, { start: 300, end: 340, title: "B" }] });
    const targets = styleTargets(project, asset, "cortes");
    expect(targets.map((t) => t.name).some((n) => n.startsWith("Vídeo completo"))).toBe(false);
    expect(targets).toHaveLength(2);
    // Só o primeiro corte tem trecho: de 10 s a 14 s do corte.
    const ranges = new Map([[targets[0].id, [{ start: 10, end: 14 }]]]);
    const { project: next, timelines, skipped } = applyStyleToProject(project, {
      asset, transcript, template: ESPALHADO, measure, scope: "cortes", trechos: { base: PREGACAO, ranges },
    });
    expect(timelines).toBe(1);
    expect(skipped).toContain(targets[1].name); // sem trecho: ficou como estava
    validateProject(JSON.parse(JSON.stringify(next)));
    const first = targets[0].id === next.activeTimeline?.id ? next.clips : next.otherTimelines!.find((t) => t.id === targets[0].id)!.clips;
    const captions = first.filter((c) => c.text);
    const special = captions.filter((c) => c.text!.fontFamily === "Inter");
    const normal = captions.filter((c) => c.text!.fontFamily === "Archivo Black");
    expect(special.length).toBeGreaterThan(3);
    expect(normal.length).toBeGreaterThan(3);
    for (const c of special) {
      expect(c.start).toBeGreaterThanOrEqual(10 - 0.5);
      expect(c.start).toBeLessThan(14);
    }
    // Nenhum clipe da legenda normal fica na tela enquanto há legenda especial (e vice-versa).
    const firstSpecial = Math.min(...special.map((c) => c.start));
    const lastSpecial = Math.max(...special.map((c) => c.start + c.duration));
    for (const c of normal) expect(c.start + c.duration <= firstSpecial + 1e-6 || c.start >= lastSpecial - 0.15).toBe(true);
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

  it("espalhado: a frase inteira, uma palavra por linha, alternando as bordas da tela (como a referência)", () => {
    const frase = "o Reino de Deus chega através da pessoa de Jesus Cristo".split(" ").map((w, i) => W(w, i * 0.35));
    const blocks = groupBlocks(frase, ESPALHADO, new Set());
    expect(blocks).toHaveLength(1); // a frase toda num bloco só
    const placed = layoutBlock(blocks[0], ESPALHADO, CANVAS, measure);
    expect(placed.map((p) => p.text)).toEqual(frase.map((w) => w.word));
    const half = CANVAS.width / 2;
    const width = (p: (typeof placed)[number]) => measure(p.text, p.style);
    placed.forEach((p, i) => {
      if (i % 2 === 0) expect(p.x - width(p) / 2 + half).toBeCloseTo(CANVAS.width * 0.15, 0); // esquerda, alinhada à esquerda
      else expect(p.x + width(p) / 2 + half).toBeCloseTo(CANVAS.width * 0.885, 0); // direita, alinhada à direita
      if (i % 2 === 1) expect(p.y).toBe(placed[i - 1].y); // o par fica na mesma linha
    });
    const rows = [...new Set(placed.map((p) => p.y))];
    expect(rows).toHaveLength(6);
    expect(rows[1] - rows[0]).toBeGreaterThan(CANVAS.height * 0.1); // linhas bem abertas
    for (const p of placed) {
      expect(p.y + half * 0 + CANVAS.height / 2).toBeGreaterThan(140);
      expect(p.y + CANVAS.height / 2).toBeLessThan(CANVAS.height - 260);
      expect(p.start).toBeLessThanOrEqual(frase.find((w) => w.key === p.key)!.start); // aparece quando é falada
      expect(p.end).toBe(blocks[0].end); // e fica até a frase acabar
    }
  });

  it("cascata: a frase em grupos de até 3 linhas que trocam de lado e descem (como a referência)", () => {
    const CASCATA = BUILT_IN_TEMPLATES.find((t) => t.id === "cascata")!;
    const frase = "você quer ver Deus agindo na sua vida?".split(" ").map((w, i) => W(w, i * 0.3));
    const [block] = groupBlocks(frase, CASCATA, new Set([frase[4].key]));
    expect(block.words).toHaveLength(8);
    expect(cascadeGroups(block.words).map((g) => g.map((l) => l.map((w) => w.word).join(" ")))).toEqual([["você", "quer", "ver"], ["Deus", "agindo"], ["na", "sua", "vida?"]]);
    const placed = layoutBlock(block, CASCATA, CANVAS, measure);
    const at = (t: string) => placed.find((p) => p.text === t)!;
    const left = (t: string) => at(t).x - measure(t, at(t).style) / 2 + CANVAS.width / 2;
    const right = (t: string) => at(t).x + measure(t, at(t).style) / 2 + CANVAS.width / 2;
    expect(left("você")).toBeCloseTo(CANVAS.width * 0.17, 0); // 1º grupo: esquerda
    expect(right("Deus")).toBeCloseTo(CANVAS.width * 0.87, 0); // 2º grupo: direita
    expect(right("agindo")).toBeCloseTo(CANVAS.width * 0.87, 0);
    expect(left("na")).toBeCloseTo(CANVAS.width * 0.17, 0); // 3º: esquerda de novo
    expect(at("quer").y).toBeGreaterThan(at("você").y); // empilhado
    expect(at("Deus").y).toBeGreaterThan(at("ver").y); // e descendo
    expect(at("na").y).toBeGreaterThan(at("agindo").y);
    expect(at("agindo").style.fontFamily).toBe("Playfair Display Italic");
    for (const p of placed) expect(p.end).toBe(block.end);
  });

  it("comparação: dois rótulos nas bordas, na mesma altura, e a linha entre eles antes do segundo", () => {
    const COMP = BUILT_IN_TEMPLATES.find((t) => t.id === "comparacao")!;
    const frase = "1% de oração 1% de sucesso".split(" ").map((w, i) => W(w, i * 0.4));
    expect(comparisonHalves(frase as never).map((h) => h.map((w) => w.word).join(" "))).toEqual(["1% de oração", "1% de sucesso"]);
    expect(comparisonHalves([W("fé", 0), W("é", 0.3), W("confiança", 0.6), W("total", 0.9)] as never).map((h) => h.length)).toEqual([2, 2]); // sem repetição: ao meio
    const [block] = groupBlocks(frase, COMP, new Set());
    const placed = layoutBlock(block, COMP, CANVAS, measure);
    const line = placed.find((p) => p.text.startsWith("—"))!;
    expect(line).toBeDefined();
    expect(new Set(placed.map((p) => p.y)).size).toBe(1); // tudo na mesma altura
    const at = (t: string, n = 0) => placed.filter((p) => p.text === t)[n];
    const leftEdge = at("1%").x - measure("1%", at("1%").style) / 2 + CANVAS.width / 2;
    expect(leftEdge).toBeCloseTo(CANVAS.width * 0.07, 0);
    const right = at("sucesso");
    expect(right.x + measure("sucesso", right.style) / 2 + CANVAS.width / 2).toBeCloseTo(CANVAS.width * 0.93, 0);
    expect(line.x).toBeGreaterThan(at("oração").x);
    expect(line.x).toBeLessThan(at("1%", 1).x);
    expect(line.start).toBeLessThan(at("1%", 1).start); // a linha chega antes do segundo rótulo
    expect(line.start).toBeGreaterThanOrEqual(at("oração").start - 0.5);
  });

  it("cascata: palavrinha vai com a seguinte e duas seguidas viram linha própria", () => {
    const words = "uma conexão entre o seu coração e o coração de Deus".split(" ").map((w, i) => ({ ...W(w, i * 0.3), role: "conteudo" as const }));
    expect(cascadeGroups(words as never).map((g) => g.map((l) => l.map((w) => w.word).join(" ")))).toEqual([
      ["uma", "conexão", "entre"], ["o seu", "coração", "e o"], ["coração", "de", "Deus"],
    ]);
  });

  it("espalhado: palavras compridas lado a lado diminuem para não se encostarem", () => {
    const [block] = groupBlocks([W("completamente", 0), W("transformado", 0.4)], ESPALHADO, new Set());
    const [a, b] = layoutBlock(block, ESPALHADO, CANVAS, measure);
    expect(a.style.fontSize).toBeLessThan(ESPALHADO.sizes.body);
    const aRight = a.x + measure(a.text, a.style) / 2;
    const bLeft = b.x - measure(b.text, b.style) / 2;
    expect(bLeft - aRight).toBeGreaterThan(CANVAS.width * 0.05);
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
