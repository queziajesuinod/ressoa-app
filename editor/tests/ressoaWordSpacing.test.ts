import { describe, expect, it } from "vitest";
import { groupBlocks, layoutBlock, type CaptionWord, type Measure } from "../src/ressoa/captions/engine";
import { applyTextFont } from "../src/ressoa/captions/textFont";
import { BUILT_IN_TEMPLATES, DEFAULT_WORD_SPACING, normalizeTemplate } from "../src/ressoa/captions/templates";
import type { TextStyle } from "../src/core/types";

// RESSOA: espaço entre as palavras da legenda. Na exportação as palavras se encostavam com Fraunces/Inter: o
// navegador usa o tamanho óptico da fonte = tamanho da letra (corte estreito) e a exportação usava o padrão (largo).

const measure: Measure = (text, style) => text.length * style.fontSize * 0.55;
const W = (word: string, start: number): CaptionWord => ({ word, start, end: start + 0.3, key: start.toFixed(2) });
const CANVAS = { width: 1080, height: 1920, fps: 30 };
const LINHA = { ...BUILT_IN_TEMPLATES.find((t) => t.layout === "linha")!, emphasisPerCut: 0 };

/** Espaço entre a borda direita de uma palavra e a esquerda da seguinte (mesma linha). */
function gaps(template: typeof LINHA): number[] {
  const words = [W("nós", 0), W("estamos", 0.3), W("aqui", 0.6)];
  const [block] = groupBlocks(words, { ...template, grouping: { ...template.grouping, maxWords: 3 } }, new Set());
  const placed = layoutBlock(block, template, CANVAS, measure).sort((a, b) => a.x - b.x);
  const out: number[] = [];
  for (const y of new Set(placed.map((p) => p.y))) {
    const line = placed.filter((p) => p.y === y);
    for (let i = 1; i < line.length; i += 1) out.push((line[i].x - measure(line[i].text, line[i].style) / 2) - (line[i - 1].x + measure(line[i - 1].text, line[i - 1].style) / 2));
  }
  expect(out.length).toBeGreaterThan(0);
  return out;
}

describe("espaço entre palavras", () => {
  it("padrão: 0,26 do tamanho da letra (como antes)", () => {
    for (const g of gaps(LINHA)) expect(g).toBeCloseTo(LINHA.sizes.body * DEFAULT_WORD_SPACING, -0.5);
  });

  it("o modelo pode afastar ou aproximar as palavras", () => {
    for (const g of gaps({ ...LINHA, wordSpacing: 0.6 })) expect(g).toBeCloseTo(LINHA.sizes.body * 0.6, -0.5);
    for (const g of gaps({ ...LINHA, wordSpacing: 0.12 })) expect(g).toBeCloseTo(LINHA.sizes.body * 0.12, -0.5);
  });

  it("valores fora do lugar voltam para dentro (0,1 a 1,2); sem valor, fica sem o campo", () => {
    expect(normalizeTemplate({ ...LINHA, wordSpacing: 9 }).wordSpacing).toBe(1.2);
    expect(normalizeTemplate({ ...LINHA, wordSpacing: 0 }).wordSpacing).toBe(0.1);
    expect(normalizeTemplate({ ...LINHA }).wordSpacing).toBeUndefined();
  });
});

describe("fonte igual na tela e na exportação", () => {
  it("o tamanho óptico da fonte acompanha o tamanho da letra (eixo opsz)", () => {
    const ctx = { font: "", letterSpacing: "", fontVariationSettings: "" };
    applyTextFont(ctx as never, { fontSize: 84, fontFamily: "Fraunces", weight: 800, text: "x" } as TextStyle);
    expect(ctx.fontVariationSettings).toBe('"wght" 800, "opsz" 84');
    applyTextFont(ctx as never, { fontSize: 2.4, fontFamily: "Inter", weight: 400, text: "x" } as TextStyle);
    expect(ctx.fontVariationSettings).toContain('"opsz" 6');
  });
});
