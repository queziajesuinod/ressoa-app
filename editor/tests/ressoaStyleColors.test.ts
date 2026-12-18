// RESSOA: cores no "Tudo de uma vez" — letra, destaque e fundos mudam; a edição do estilo não.
import { describe, expect, it } from "vitest";
import { BUILT_IN_STYLES } from "../src/ressoa/edit/styles";
import { copyStyle, customizeStyle, hasColorChanges, keepAlpha, pickerColor, styleLibrary, updateStyle } from "../src/ressoa/edit/styleColors";

const boxed = BUILT_IN_STYLES.find((s) => s.recorte)!;
const full = BUILT_IN_STYLES.find((s) => !s.recorte && s.legenda)!;

describe("customizeStyle", () => {
  it("changes text and highlight colors and keeps the edit part as the style says", () => {
    const out = customizeStyle(full, { text: "#ff0000", emphasis: "#00ff00" });
    expect(out.legenda!.fonts.base.color).toBe("#FF0000");
    expect(out.legenda!.fonts.emphasis.color).toBe("#00FF00");
    expect(out.legenda!.fonts.base.family).toBe(full.legenda!.fonts.base.family);
    expect(out.edit).toBe(full.edit);
    expect(out.recorte).toBe(full.recorte);
    expect(out.especial).toEqual(full.especial);
    expect(out.id).toBe(full.id);
    // o estilo pronto não muda
    expect(full.legenda!.fonts.base.color).not.toBe("#FF0000");
  });

  it("changes the video background only for styles with a box", () => {
    const out = customizeStyle(boxed, { background: "#123456" });
    expect(out.recorte!.background).toEqual({ kind: "cor", color: "#123456" });
    expect(out.recorte!.shape).toBe(boxed.recorte!.shape);
    expect(customizeStyle(full, { background: "#123456" }).recorte).toBeNull();
    const withImage = { ...boxed, recorte: { ...boxed.recorte!, background: { kind: "imagem" as const, path: "C:\\x.png", name: "x", color: "#000000" } } };
    expect(customizeStyle(withImage, { background: "#123456" }).recorte!.background.kind).toBe("imagem");
  });

  it("caption background: keeps transparency, adds one, or removes it", () => {
    const withBox = { ...full, legenda: { ...full.legenda!, box: "#000000B3" } };
    expect(customizeStyle(withBox, { captionBox: "#ff0000" }).legenda!.box).toBe("#FF0000B3");
    const noBox = { ...full, legenda: { ...full.legenda!, box: null } };
    expect(customizeStyle(noBox, { captionBox: "#ff0000" }).legenda!.box).toBe("#FF0000D9");
    expect(customizeStyle(withBox, { captionBox: null }).legenda!.box).toBeNull();
    expect(customizeStyle(withBox, {}).legenda!.box).toBe("#000000B3");
  });

  it("ignores invalid colors and returns the same style with no changes", () => {
    expect(customizeStyle(full, {})).toBe(full);
    expect(hasColorChanges({})).toBe(false);
    const out = customizeStyle(full, { text: "red" });
    expect(out.legenda!.fonts.base.color).toBe(full.legenda!.fonts.base.color);
  });
});

describe("color helpers", () => {
  it("pickerColor drops the alpha; keepAlpha keeps it", () => {
    expect(pickerColor("#0000008C")).toBe("#000000");
    expect(pickerColor("#FFFFFF")).toBe("#ffffff");
    expect(pickerColor(null, "#111111")).toBe("#111111");
    expect(keepAlpha("#abcdef", "#00000080")).toBe("#ABCDEF80");
    expect(keepAlpha("#abcdef", null)).toBe("#ABCDEF");
    expect(keepAlpha("xx", "#000000")).toBe("#000000");
  });
});

describe("editable built-in styles", () => {
  it("a saved style with a built-in id replaces it (edited); others are my styles", () => {
    const edited = { ...customizeStyle(full, { text: "#ff0000" }), name: "Pregação vermelha" };
    const mine = { ...full, id: "meu-1", name: "Meu" };
    const lib = styleLibrary(BUILT_IN_STYLES, [edited, mine]);
    expect(lib.ready).toHaveLength(BUILT_IN_STYLES.length);
    const slot = lib.ready.find((s) => s.id === full.id)!;
    expect(slot).toMatchObject({ name: "Pregação vermelha", edited: true, builtIn: true });
    expect(slot.legenda!.fonts.base.color).toBe("#FF0000");
    expect(lib.mine.map((m) => m.id)).toEqual(["meu-1"]);
  });

  it("copyStyle makes a new style; updateStyle keeps the id", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const copy = copyStyle({ ...full, edited: true } as never, "  Novo  ", now);
    expect(copy.id).not.toBe(full.id);
    expect(copy).toMatchObject({ name: "Novo", builtIn: false, createdAt: now.toISOString() });
    expect("edited" in copy).toBe(false);
    expect(copyStyle(full, "", now).name).toBe(`${full.name} (meu)`);
    expect(updateStyle(full, "Outro nome")).toMatchObject({ id: full.id, name: "Outro nome" });
    expect(updateStyle(full, " ").name).toBe(full.name);
  });
});
