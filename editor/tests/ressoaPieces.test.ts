// RESSOA (Fase 8): biblioteca de animações da pessoa — catálogo, endereço da peça, tema e faixa.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { parseCatalog, parseQuery, pieceKeys, pieceQuery, withKeys } from "../electron/ressoa/pieces/catalog";
import { isThemed, safeEstilo, themeCss, DEFAULT_THEME } from "../electron/ressoa/pieces/theme";
import { applyPiecesToContent, PIECES_TRACK_NAME } from "../src/ressoa/edit/pieces";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";

const CATALOG = {
  pecas: [
    { id: "t_frase", arquivo: "pecas/t_frase.html", familia: "t", tipo: "Destacar uma frase ou palavra", nome: "Frase", linha: "Uma frase enche a tela", formato: "1080x1920", alfa: false, exemplo: "?l1=Oi&l2=tudo&ac=2&dur=5&alfa=1" },
    { id: "d_linha", arquivo: "pecas/d_linha.html", familia: "d", tipo: "Mostrar um número", nome: "Linha", formato: "1080x1920", alfa: true, exemplo: "?pts=1,2,3&dur=5.5" },
    { id: "e_fundo", arquivo: "pecas/e_fundo.html", familia: "e", tipo: "Efeito", nome: "Fundo", formato: "1080x1920", alfa: false, exemplo: "?cor=ac" }, // tela cheia que precisa da pessoa: fora
    { id: "h_aula", arquivo: "pecas/h_aula.html", familia: "h", tipo: "Aula", nome: "Aula", formato: "1920x1080", alfa: true, exemplo: "" }, // deitada: fora
    { id: "v_camadas", arquivo: "pecas/v_camadas.html", familia: "v", tipo: "Ensaio", nome: "Camadas", formato: "1080x1920", alfa: true, camadas: true, exemplo: "" }, // camadas: fora
    { id: "g_semtipo", arquivo: "pecas/g_semtipo.html", familia: "g", nome: "Sem tipo", formato: "1080x1920", alfa: true, exemplo: "" }, // fora da biblioteca
    { id: "../x", arquivo: "../../x.html", tipo: "Mal", formato: "1080x1920", alfa: true },
  ],
};

describe("catálogo", () => {
  it("fica só com as peças verticais que servem por cima da fala (ou tela cheia de texto)", () => {
    const pieces = parseCatalog(CATALOG);
    expect(pieces.map((p) => p.id)).toEqual(["t_frase", "d_linha"]);
    expect(pieces[0].params).toEqual({ l1: "Oi", l2: "tudo", ac: "2", dur: "5" }); // "alfa" é do app
    expect(parseCatalog(null)).toEqual([]);
  });

  it("endereço: só as chaves da peça, textos da IA, duração presa, transparência e tema do app", () => {
    const [frase, linha] = parseCatalog(CATALOG);
    const q = new URLSearchParams(pieceQuery(frase, { l1: "Deus não desiste", hack: "x", l2: 42 }, { dur: 30, themed: true }).slice(1));
    expect([...q.keys()]).toEqual(["l1", "l2", "ac", "dur", "tema"]);
    expect(q.get("l1")).toBe("Deus não desiste");
    expect(q.get("l2")).toBe("42");
    expect(q.get("ac")).toBe("2"); // o que a IA não mandou fica com o exemplo
    expect(q.get("dur")).toBe("8");
    expect(q.has("alfa")).toBe(false); // tela cheia
    expect(new URLSearchParams(pieceQuery(linha, {}, { dur: 3, themed: false }).slice(1)).get("alfa")).toBe("1");
    expect(parseQuery("?tema=x&vivo=1&a=1")).toEqual({ a: "1" });
  });
});

describe("chaves da peça", () => {
  it("lê as chaves que a peça usa no HTML e não manda as vazias (fica o padrão da peça)", () => {
    const html = "const l = D.q('l', 'Frase'); const k = D.q(\"kick\"); const d = D.n('dur', 3); const a = D.q('ar'); D.b('fundo')";
    expect(pieceKeys(html)).toEqual(["l", "kick", "dur", "fundo"]);
    const [frase] = parseCatalog(CATALOG);
    const full = withKeys(frase, pieceKeys(html));
    expect(Object.keys(full.params)).toEqual(["l1", "l2", "ac", "dur", "l", "kick", "fundo"]);
    const q = new URLSearchParams(pieceQuery(full, { l: "Quem me|*chamou" }, { dur: 3, themed: false }).slice(1));
    expect(q.get("l")).toBe("Quem me|*chamou");
    expect(q.has("kick")).toBe(false);
    expect(q.has("fundo")).toBe(false);
  });
});

describe("tema", () => {
  it("sem mudança não pede o tema; estilo, cor, fundo liso ou fonte pedem", () => {
    expect(isThemed(DEFAULT_THEME)).toBe(false);
    expect(isThemed({ ...DEFAULT_THEME, colors: { fundo: "#112233" } })).toBe(true);
    expect(isThemed({ ...DEFAULT_THEME, textura: false })).toBe(true);
    expect(isThemed({ ...DEFAULT_THEME, estilo: "lousa" })).toBe(true);
    expect(safeEstilo("../x")).toBeNull();
    expect(safeEstilo("neobrutalista")).toBe("neobrutalista");
  });

  it("CSS: fontes do estilo apontam para o computador; cores, fundo e fontes do Ressoa por cima", () => {
    const estilo = "@font-face{font-family:'Marca';src:url(fontes/Fraunces.ttf) format('truetype')}\nhtml.marca{--pp:#F5F2EB}";
    const css = themeCss({
      estilo: "editorial",
      colors: { fundo: "#101010", texto: "#FAFAFA", bloco: "nope" },
      textura: false,
      fonts: { titulo: { family: "Archivo Black", url: "file:///C:/fonts/ArchivoBlack.ttf" } },
    }, estilo, (file) => `file:///D:/lib/fontes/${file}`);
    expect(css).toContain('url("file:///D:/lib/fontes/Fraunces.ttf")');
    expect(css).toContain("@font-face{font-family:'RessoaTitulo'");
    expect(css).toContain("--fd:'RessoaTitulo','Archivo Black'");
    expect(css).toContain("--pp:#101010");
    expect(css).toContain("--ink:#FAFAFA");
    expect(css).not.toContain("nope");
    expect(css).toContain("--tex:none");
    // As cores do Ressoa vêm DEPOIS do estilo (ganham).
    expect(css.indexOf("--pp:#101010")).toBeGreaterThan(css.indexOf("--pp:#F5F2EB"));
  });
});

describe("faixa de animações", () => {
  const video: MediaAsset = { id: "v1", name: "aula.mp4", path: "C:\\aula.mp4", url: "x", kind: "video", duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const piece = (id: string, duration = 3): MediaAsset => ({ id, name: id, path: `C:\\cache\\${id}.alpha.webm`, url: "x", kind: "video", duration, width: 1080, height: 1920, fps: 30, hasAudio: false });
  const words = Array.from({ length: 80 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));

  it("entra abaixo da legenda e acima do vídeo, sem encavalar, e troca ao aplicar de novo", () => {
    const project = buildSingleCutProject({ asset: video, words, projectName: "aula" });
    const a = piece("a");
    const b = piece("b");
    const first = applyPiecesToContent(project, [{ asset: a, at: 2, duration: 3 }, { asset: b, at: 3, duration: 3 }, { asset: b, at: 10, duration: 3 }]);
    expect(first.pieces).toBe(2); // a de 3 s encavalaria
    const tracks = first.content.tracks;
    const pieceTrack = tracks.findIndex((t) => t.name === PIECES_TRACK_NAME);
    expect(tracks[pieceTrack - 1].kind).toBe("text");
    expect(tracks.slice(pieceTrack + 1).some((t) => t.kind === "video")).toBe(true);
    const next = { ...project, ...first.content, assets: [...project.assets, a, b] };
    expect(() => validateProject(JSON.parse(JSON.stringify(next)))).not.toThrow();
    const again = applyPiecesToContent(first.content, [{ asset: a, at: 20, duration: 3 }]);
    const track = again.content.tracks.find((t) => t.name === PIECES_TRACK_NAME)!;
    expect(again.content.clips.filter((c) => c.trackId === track.id).map((c) => c.start)).toEqual([20]);
    const cleared = applyPiecesToContent(again.content, []);
    expect(cleared.content.clips.some((c) => c.trackId === track.id)).toBe(false);
  });
});
