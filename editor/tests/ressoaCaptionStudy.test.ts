// RESSOA (Fase 5c): referências de legenda — quadros tirados no computador e o modelo devolvido pela IA.
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ dialog: {} }));
import { imageArgs, referenceKind, sheetArgs, stripArgs } from "../electron/ressoa/captions/study";
import { BUILT_IN_TEMPLATES, normalizeTemplate } from "../src/ressoa/captions/templates";

describe("quadros das referências", () => {
  it("aceita só vídeos e imagens", () => {
    expect(referenceKind("C:\\a\\culto.MP4")).toBe("video");
    expect(referenceKind("/x/print.png")).toBe("imagem");
    expect(referenceKind("/x/nota.txt")).toBeNull();
    expect(referenceKind("/x/script.exe")).toBeNull();
  });

  it("folha = 8 momentos em grade 4x2; tira = 16 quadros seguidos a 10 por segundo", () => {
    const sheet = sheetArgs("in.mp4", "out.jpg", 40);
    expect(sheet[sheet.indexOf("-vf") + 1]).toBe("fps=1/5.000,scale=270:-2,tile=4x2");
    const strip = stripArgs("in.mp4", "out.jpg", 40);
    expect(strip.slice(strip.indexOf("-ss"), strip.indexOf("-ss") + 4)).toEqual(["-ss", "6.00", "-t", "1.6"]);
    expect(strip[strip.indexOf("-vf") + 1]).toBe("fps=10,scale=160:-2,tile=8x2");
    // vídeo curtinho: a tira não passa do fim
    expect(Number(stripArgs("in.mp4", "o.jpg", 2)[stripArgs("in.mp4", "o.jpg", 2).indexOf("-ss") + 1])).toBeLessThanOrEqual(0.3);
    expect(imageArgs("a.png", "b.jpg")).toContain("scale='min(1024,iw)':-2");
  });
});

describe("modelo vindo da IA", () => {
  it("vira um modelo válido, com as duas fontes, mesmo se vier incompleto ou com lixo", () => {
    const fromAi = {
      name: "Estudo", fonts: { base: { family: "Archivo Black", weight: 900, italic: false, color: "#FFFFFF" } },
      sizes: { body: 500, emphasisScale: 9 }, layout: "espalhado", positionY: 0.99, animation: { entrance: "explodir" },
    };
    const t = normalizeTemplate(fromAi, BUILT_IN_TEMPLATES[0]);
    expect(t.fonts.base.family).toBe("Archivo Black");
    expect(t.fonts.emphasis.family).toBe(BUILT_IN_TEMPLATES[0].fonts.emphasis.family); // completou o destaque
    expect(t.sizes.body).toBe(220);
    expect(t.sizes.emphasisScale).toBe(3);
    expect(t.positionY).toBeLessThanOrEqual(0.86);
    expect(t.layout).toBe("espalhado");
    expect(t.animation.entrance).toBe(BUILT_IN_TEMPLATES[0].animation.entrance);
  });
});
