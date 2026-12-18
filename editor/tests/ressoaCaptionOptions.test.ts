// RESSOA (Fase 7): opções a mais da legenda — palavra falada, rodízio, soco, números, alinhamento,
// entradas novas, sombra dura e caixa com cantos.
import { describe, expect, it, vi } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import {
  applyTemplateToContent, entranceKeyframes, finalEmphasis, groupBlocks, isNumberWord, layoutBlock, punchWordKey,
  styledCaptionClips, type CaptionWord, type Measure,
} from "../src/ressoa/captions/engine";
import { BUILT_IN_TEMPLATES, normalizeTemplate, type CaptionTemplate } from "../src/ressoa/captions/templates";
import { applyTextShadow, fillTextBackground, shadowPadding } from "../src/ressoa/captions/textFont";

const byId = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!;
const SIMPLES = byId("simples");
const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;
const W = (word: string, start: number, end = start + 0.3, energy?: number): CaptionWord =>
  ({ word, start, end, key: start.toFixed(2), ...(energy !== undefined ? { energy } : {}) });
const CANVAS = { width: 1080, height: 1920, fps: 30 };
const with_ = (patch: Partial<CaptionTemplate>): CaptionTemplate => normalizeTemplate({ ...SIMPLES, ...patch }, SIMPLES);

describe("modelos da Fase 7", () => {
  it("modelos antigos continuam sem os campos novos (nada muda neles)", () => {
    const t = normalizeTemplate(SIMPLES, SIMPLES);
    for (const k of ["highlight", "colorCycle", "punch", "align", "lineSpacing", "boxRadius", "emphasizeNumbers"]) {
      expect(k in t, k).toBe(false);
    }
  });

  it("valida os campos novos vindos de fora", () => {
    const t = normalizeTemplate({
      highlight: { mode: "xyz", color: "#FF0000", box: "javascript:x" },
      colorCycle: { colors: ["#111111", "nope"], target: "todas" },
      punch: { color: "#00FF00", scale: 99 },
      align: "diagonal", lineSpacing: 9, boxRadius: -1,
      animation: { entrance: "giro" },
      shadow: { color: "#000000", blur: 0, offsetY: 5, offsetX: 500 },
    }, SIMPLES);
    expect(t.highlight).toEqual({ mode: "atual", color: "#FF0000", box: null });
    expect(t.colorCycle).toBeNull(); // só uma cor válida: rodízio precisa de duas
    expect(t.punch).toEqual({ color: "#00FF00", scale: 3.5 });
    expect(t.align).toBe("centro");
    expect(t.lineSpacing).toBe(1.8);
    expect(t.boxRadius).toBe(0);
    expect(t.animation.entrance).toBe("giro");
    expect(t.shadow!.offsetX).toBe(40);
  });

  it("realce sem cor nem caixa é desligado", () => {
    expect(normalizeTemplate({ highlight: { mode: "atual", color: null, box: null } }, SIMPLES).highlight).toBeNull();
  });

  it("todos os modelos novos geram um projeto válido", () => {
    const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
    const transcript = Array.from({ length: 400 }, (_, i) => ({ word: i % 9 === 0 ? "doze" : i % 7 === 0 ? "de" : `palavra${i}`, start: i * 0.45, end: i * 0.45 + 0.35, energy: (i % 5) / 4 }));
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 20, end: 50, title: "A" }] });
    for (const id of ["contorno-forte", "pilula", "caixa-na-fala", "ciclo-de-cores", "condensada-neon", "fita-amarela", "gigante-elastico", "documentario-esquerda"]) {
      const { content } = applyTemplateToContent(project, asset, transcript, byId(id), measure);
      expect(() => validateProject(JSON.parse(JSON.stringify({ ...project, ...content }))), id).not.toThrow();
    }
  });
});

describe("palavra falada", () => {
  const words = [W("nós", 1.0, 1.3), W("estamos", 1.4, 1.8), W("aqui", 1.9, 2.2)];

  it("'atual': acende só enquanto é dita e volta ao normal quando a próxima começa", () => {
    const t = with_({ highlight: { mode: "atual", color: "#FF3B30", box: null }, grouping: { ...SIMPLES.grouping, maxWords: 3 } });
    const clips = styledCaptionClips("t", words, t, new Set(), measure, CANVAS);
    const middle = clips.filter((c) => c.text!.text === "estamos").sort((a, b) => a.start - b.start);
    expect(middle.map((c) => c.text!.color)).toEqual(["#FFFFFF", "#FF3B30", "#FFFFFF"]);
    expect(middle[1].start).toBeCloseTo(1.4, 2); // acende quando é dita
    expect(middle[1].start + middle[1].duration).toBeCloseTo(1.9, 2); // apaga quando "aqui" começa
    const last = clips.filter((c) => c.text!.text === "aqui");
    expect(last[last.length - 1].text!.color).toBe("#FF3B30"); // a última fica acesa até o bloco sair
  });

  it("caixa na palavra falada usa os cantos do modelo", () => {
    const t = with_({ highlight: { mode: "atual", color: null, box: "#E0218A" }, boxRadius: 0.3 });
    const lit = styledCaptionClips("t", words, t, new Set(), measure, CANVAS).filter((c) => c.text!.background === "#E0218A");
    expect(lit.length).toBe(3);
    expect(lit.every((c) => c.text!.backgroundRadius === 0.3)).toBe(true);
  });

  it("'acumula' com karaokê: apagada → acesa até o fim", () => {
    const t = with_({ highlight: { mode: "acumula", color: "#2EE6D6", box: null }, animation: { ...SIMPLES.animation, karaoke: true, dimOpacity: 0.5 } });
    const first = styledCaptionClips("t", words, t, new Set(), measure, CANVAS).filter((c) => c.text!.text === "estamos");
    expect(first).toHaveLength(2);
    expect(first[0].transform.opacity).toBe(0.5);
    expect(first[1].text!.color).toBe("#2EE6D6");
  });
});

describe("destaques", () => {
  it("rodízio troca a cor do destaque a cada bloco", () => {
    const t = with_({ colorCycle: { colors: ["#111111", "#222222"], target: "destaque" }, grouping: { ...SIMPLES.grouping, maxWords: 1 } });
    const words = [W("primeira", 0), W("segunda", 1), W("terceira", 2)];
    const emphasis = new Set(words.map((w) => w.key));
    const colors = styledCaptionClips("t", words, t, emphasis, measure, CANVAS).map((c) => c.text!.color);
    expect(colors).toEqual(["#111111", "#222222", "#111111"]);
  });

  it("palavra-soco: o destaque dito mais alto fica maior e na cor do soco", () => {
    const words = [W("baixinho", 0, 0.3, 0.2), W("GRITANDO", 1, 1.3, 0.95), W("médio", 2, 2.3, 0.5)];
    const emphasis = new Set(words.map((w) => w.key));
    expect(punchWordKey(words, emphasis)).toBe(words[1].key);
    const t = with_({ punch: { color: "#C6FF00", scale: 2 }, grouping: { ...SIMPLES.grouping, maxWords: 1 } });
    const clips = styledCaptionClips("t", words, t, emphasis, measure, CANVAS);
    const punch = clips.find((c) => c.text!.text === "GRITANDO")!;
    expect(punch.text!.color).toBe("#C6FF00");
    expect(punch.text!.fontSize).toBe(SIMPLES.sizes.body * 2);
  });

  it("números viram destaque quando a opção está ligada", () => {
    expect(isNumberWord("3")).toBe(true);
    expect(isNumberWord("doze,")).toBe(true);
    expect(isNumberWord("um")).toBe(false); // quase sempre artigo
    const words = [W("foram", 0), W("doze", 1), W("apóstolos", 2), W("e", 3), W("40%", 4)];
    const on = finalEmphasis(words, with_({ emphasizeNumbers: true, emphasisPerCut: 0 }), {});
    expect([...on].sort()).toEqual([words[1].key, words[4].key].sort());
    expect(finalEmphasis(words, with_({ emphasisPerCut: 0 }), {}).size).toBe(0);
  });
});

describe("posição e entradas", () => {
  it("alinhamento à esquerda começa na margem da coluna", () => {
    const words = [W("uma", 0), W("frase", 0.4)];
    const center = layoutBlock(groupBlocks(words, SIMPLES, new Set())[0], SIMPLES, CANVAS, measure);
    const left = layoutBlock(groupBlocks(words, with_({ align: "esquerda" }), new Set())[0], with_({ align: "esquerda" }), CANVAS, measure);
    expect(left[0].x).toBeLessThan(center[0].x);
    const leftEdge = left[0].x + CANVAS.width / 2 - measure("uma", left[0].style) / 2;
    expect(Math.abs(leftEdge - Math.max(96, (CANVAS.width - SIMPLES.maxLineWidth * CANVAS.width) / 2))).toBeLessThanOrEqual(1); // x é arredondado ao pixel
  });

  it("espaço entre linhas afasta as linhas empilhadas", () => {
    const stacked = { ...SIMPLES, layout: "empilhado" as const };
    const words = [W("nossa", 0), W("frase", 0.4), W("longa", 0.8)];
    const gap = (t: CaptionTemplate) => {
      const p = layoutBlock(groupBlocks(words, t, new Set())[0], t, CANVAS, measure);
      return p[1].y - p[0].y;
    };
    expect(gap({ ...stacked, lineSpacing: 1.5 })).toBeGreaterThan(gap(stacked));
  });

  it("voar desliza no x; giro gira; elástico passa do ponto e volta; queda vem de cima", () => {
    const base = (entrance: CaptionTemplate["animation"]["entrance"]) => with_({ animation: { ...SIMPLES.animation, entrance, duration: 0.3 } });
    const fly = entranceKeyframes(base("voar"), 2, 0, 1, {}, 50).filter((k) => k.property === "x");
    expect(fly[0].value).toBeGreaterThan(50);
    expect(fly[fly.length - 1].value).toBe(50);
    expect(entranceKeyframes(base("giro"), 2, 0).some((k) => k.property === "rotation" && k.value < 0)).toBe(true);
    const el = entranceKeyframes(base("elastico"), 2, 0).filter((k) => k.property === "scale").map((k) => k.value);
    expect(Math.max(...el)).toBeGreaterThan(1);
    expect(el[el.length - 1]).toBe(1);
    const drop = entranceKeyframes(base("queda"), 2, 100).filter((k) => k.property === "y");
    expect(drop[0].value).toBeLessThan(100);
  });
});

describe("desenho do texto", () => {
  const style = { text: "x", fontSize: 60, fontFamily: "Inter", color: "#fff", background: "#FFE500", align: "center" as const, bold: true, stroke: "#000", strokeWidth: 0 };

  it("caixa com cantos desenha um caminho arredondado; sem cantos, retângulo", () => {
    const ctx = { fillStyle: "" as unknown, beginPath: vi.fn(), moveTo: vi.fn(), arcTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), fillRect: vi.fn() };
    fillTextBackground(ctx, { ...style, backgroundRadius: 0.5 }, 200, 100);
    expect(ctx.arcTo).toHaveBeenCalledTimes(4);
    expect(ctx.fillRect).not.toHaveBeenCalled();
    fillTextBackground(ctx, style, 200, 100);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 200, 100);
    fillTextBackground(ctx, { ...style, background: "transparent" }, 200, 100);
    expect(ctx.fillRect).toHaveBeenCalledTimes(1);
  });

  it("sombra dura: deslocamento lateral entra no desenho e na margem", () => {
    const hard = { ...style, background: "transparent", shadow: { color: "#000000", blur: 0, offsetY: 2, offsetX: 9 } };
    const ctx = { font: "", letterSpacing: "", shadowColor: "", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 };
    applyTextShadow(ctx, hard);
    expect(ctx.shadowOffsetX).toBe(9);
    expect(shadowPadding(hard)).toBe(9);
  });

  it("o projeto aceita os campos novos do texto e recusa valores fora da faixa", () => {
    const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true };
    const transcript = Array.from({ length: 60 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 2, end: 20, title: "A" }] });
    const { content } = applyTemplateToContent(project, asset, transcript, byId("pilula"), measure);
    const next = JSON.parse(JSON.stringify({ ...project, ...content }));
    expect(() => validateProject(next)).not.toThrow();
    const text = next.clips.find((c: { text?: { backgroundRadius?: number } }) => c.text?.backgroundRadius);
    expect(text).toBeTruthy();
    text.text.backgroundRadius = 5;
    expect(() => validateProject(next)).toThrow();
  });
});
