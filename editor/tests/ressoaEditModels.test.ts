import { beforeEach, describe, expect, it } from "vitest";
import { bigFrameArgs, compactVideoArgs, MAX_STUDY_IMAGES, parseSceneCuts, planWholeStudy, sceneArgs, wholeSheetArgs } from "../electron/ressoa/captions/study";
import { applyRecorteToProject } from "../src/ressoa/edit/recorteProject";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import type { MediaAsset } from "../src/core/types";
import { deleteEditModel, editFromStudy, loadEditModels, modelFromStudy, saveEditModel, studyCaptions } from "../src/ressoa/edit/editModels";
import { similarCaption, similarEdit } from "../src/ressoa/edit/studyParts";
import { BUILT_IN_STYLES } from "../src/ressoa/edit/styles";
import { BUILT_IN_EDITS, deleteCustomEdit, loadProjectEdit, loadSavedEdits, normalizeEdit, saveCustomEdit } from "../src/ressoa/edit/applyEdit";
import { BUILT_IN_TEMPLATES, normalizeTemplate } from "../src/ressoa/captions/templates";
import { DEFAULT_RECORTE, frameFor, normalizeRecorte } from "../src/ressoa/edit/recorte";

// RESSOA: Estudar edição — o modelo que a IA devolve (campos do servidor) vira recorte + legenda do editor.

const STUDY = {
  name: "Cartão azul",
  description: "Pessoa saindo do cartão sobre fundo azul.",
  recorte: {
    usar: true, caixa: { x: 120, y: 370, largura: 840, altura: 820 }, automatica: false, cantos: 48, sombra: true,
    fundo: "#0B2C8C", pessoaSaindo: true, pbAbertura: false, pbFechamento: true, cortarEmCima: 0, cortarEmbaixo: 0.2,
  },
  legenda: {
    name: "x", fonts: { base: { family: "Inter", weight: 800, italic: false, color: "#FFFFFF" }, emphasis: { family: "Inter", weight: 900, italic: false, color: "#FFFFFF" } },
    textCase: "minusculas", positionY: 0.62,
  },
};

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
}

beforeEach(() => {
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
});

describe("modelo vindo do Estudar edição", () => {
  it("vira recorte com a caixa medida, fundo, pessoa saindo, P&B e faixa cortada + legenda", () => {
    const m = modelFromStudy(STUDY, new Date("2026-12-17T12:00:00Z"));
    expect(m.name).toBe("Cartão azul");
    expect(m.recorte).toMatchObject({
      shape: "personalizada", customBox: { x: 120, y: 370, w: 840, h: 820 }, radius: 48, shadow: true,
      background: { kind: "cor", color: "#0B2C8C" }, popOut: true, bwIntro: false, bwOutro: true, cropBottom: 0.2,
    });
    expect(m.legenda).toMatchObject({ name: "Cartão azul", textCase: "minusculas", builtIn: false });
    expect(m.legenda!.id).toBe(`${m.id}-legenda`);
    // a caixa medida vale no recorte
    const frame = frameFor("personalizada", m.recorte!);
    expect(frame.x * 1080).toBeCloseTo(120, 5);
    expect(frame.height * 1920).toBeCloseTo(820, 5);
  });

  it("caixa automática usa as caixas do app; sem caixa = tela cheia", () => {
    expect(modelFromStudy({ ...STUDY, recorte: { ...STUDY.recorte, automatica: true } }).recorte!.shape).toBe("auto");
    expect(modelFromStudy({ ...STUDY, recorte: { usar: false } }).recorte).toBeNull();
    expect(modelFromStudy({ name: "só legenda", legenda: STUDY.legenda }).recorte).toBeNull();
  });

  it("caixa fora do quadro volta para dentro; personalizada sem caixa vira alta", () => {
    const s = normalizeRecorte({ ...DEFAULT_RECORTE, shape: "personalizada", customBox: { x: 1050, y: -20, w: 5000, h: 10 } });
    expect(s.customBox).toEqual({ x: 980, y: 0, w: 100, h: 100 });
    expect(normalizeRecorte({ ...DEFAULT_RECORTE, shape: "personalizada" }).shape).toBe("alta");
  });
});

describe("Meus modelos", () => {
  it("salva (o mais novo primeiro, sem repetir), carrega de novo e apaga", () => {
    const a = modelFromStudy(STUDY, new Date(1));
    const b = modelFromStudy({ ...STUDY, name: "Outro" }, new Date(2));
    saveEditModel(a);
    saveEditModel(b);
    saveEditModel(a);
    const list = loadEditModels();
    expect(list.map((m) => m.name)).toEqual(["Cartão azul", "Outro"]);
    expect(list[0].recorte!.customBox).toEqual({ x: 120, y: 370, w: 840, h: 820 });
    expect(deleteEditModel(a.id).map((m) => m.name)).toEqual(["Outro"]);
  });

  it("lixo no armazenamento não quebra", () => {
    localStorage.setItem("ressoa.editModels", "{nada");
    expect(loadEditModels()).toEqual([]);
    localStorage.setItem("ressoa.editModels", JSON.stringify([{ id: 1 }, null, { id: "ok", name: "Bom", recorte: null, legenda: null }]));
    expect(loadEditModels().map((m) => m.name)).toEqual(["Bom"]);
  });
});

describe("quadros para o estudo", () => {
  it("quadro grande de 540 de largura no instante pedido", () => {
    const args = bigFrameArgs("C:\\ref.mp4", "C:\\out.jpg", 12.345).join(" ");
    expect(args).toContain("-ss 12.35 -i C:\\ref.mp4");
    expect(args).toContain("scale=540:-2");
    expect(bigFrameArgs("a", "b", -3).join(" ")).toContain("-ss 0.00");
  });
});

describe("o estudo vê o vídeo inteiro", () => {
  it("as folhas cobrem do começo ao fim; tiras nas trocas de cena; nunca passa de 12 imagens", () => {
    const p = planWholeStudy(25, [3.2, 8.1, 16.4, 20.2], 1);
    expect(p.sheets * 20 * p.step).toBeGreaterThanOrEqual(25 - 1e-9);
    expect(p.step).toBe(0.5);
    expect(p.strips.length).toBeGreaterThan(0);
    expect(p.strips.every((t) => [3.2, 8.1, 16.4, 20.2].includes(t))).toBe(true);
    expect(p.sheets + p.strips.length + p.bigs.length).toBeLessThanOrEqual(MAX_STUDY_IMAGES);
    const long = planWholeStudy(170, [], 1);
    expect(long.sheets * 20 * long.step).toBeGreaterThanOrEqual(170 - 1e-9);
    for (const refs of [2, 3, 6]) {
      const q = planWholeStudy(60, [5, 10, 30], refs);
      expect((q.sheets + q.strips.length + q.bigs.length) * refs).toBeLessThanOrEqual(MAX_STUDY_IMAGES + 2 * refs);
    }
  });

  it("lê as trocas de cena do ffmpeg (sem repetir quadros colados)", () => {
    const log = '[Parsed_showinfo_2] n:0 pts:96 pts_time:3.2 duration:1\n[Parsed_showinfo_2] n:1 pts_time:3.3\nx pts_time:8.05 y\n';
    expect(parseSceneCuts(log)).toEqual([3.2, 8.05]);
    expect(sceneArgs("C:\\ref.mp4").join(" ")).toContain("select='gt(scene,0.3)',showinfo");
  });

  it("folhas, vídeo pequeno e limites de tempo", () => {
    expect(wholeSheetArgs("a.mp4", "f-%02d.jpg", 0.5, 3).join(" ")).toContain("fps=1/0.500,scale=216:-2,tile=5x4");
    const v = compactVideoArgs("a.mp4", "b.mp4").join(" ");
    expect(v).toContain("-t 180");
    expect(v).toContain("-ac 1");
    expect(v).toContain("fps=15");
  });
});

describe("trecho do modelo", () => {
  const asset: MediaAsset = { id: "v", name: "v.mp4", path: "C:\\v.mp4", url: "reacut-media://v", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const words = Array.from({ length: 1100 }, (_, i) => ({ word: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));

  it("o trecho da referência (ex.: do 1/3 aos 2/3) vira um trecho de cada corte, do tamanho dele", () => {
    const m = modelFromStudy({ ...STUDY, recorte: { ...STUDY.recorte, trecho: { inicio: 0.32, fim: 0.66 } } });
    expect(m.recorte!.span).toEqual({ start: 0.32, end: 0.66 });
    const cuts = buildCutsProject({ asset, words, videoType: "culto", projectName: "C", cuts: [{ start: 100, end: 140, title: "A" }, { start: 300, end: 350, title: "B" }] });
    const r = applyRecorteToProject(cuts, { asset, transcript: words, settings: m.recorte!, scope: "cortes", samples: [] });
    for (const content of [r.project, r.project.otherTimelines!.find((t) => t.name.startsWith("Corte 2"))!]) {
      const videos = content.clips.filter((c) => c.assetId === "v").sort((a, b) => a.start - b.start);
      const end = Math.max(...videos.map((c) => c.start + c.duration));
      const framed = videos.filter((c) => c.frame);
      expect(framed.length).toBeGreaterThan(0);
      expect(framed[0].start / end).toBeCloseTo(0.32, 1);
      expect((framed[framed.length - 1].start + framed[framed.length - 1].duration) / end).toBeCloseTo(0.66, 1);
      expect(videos.filter((c) => !c.frame).length).toBeGreaterThan(0);
    }
  });
});

describe("Palco vibrante (referência de culto destrinchada)", () => {
  const style = BUILT_IN_STYLES.find((x) => x.id === "estilo-palco-vibrante")!;

  it("é um estilo de tela cheia com a legenda No peito, a edição Palco vibrante e o Espalhado num trecho da IA", () => {
    expect(style.recorte).toBeNull();
    expect(style.legenda?.id).toBe("no-peito");
    expect(style.edit?.id).toBe("palco-vibrante");
    expect(style.especial).toEqual({ templateId: "espalhado", perCut: 1 });
    expect(BUILT_IN_TEMPLATES.some((t) => t.id === style.especial!.templateId)).toBe(true);
  });

  it("a legenda e a edição passam pela validação sem mudar", () => {
    const { builtIn: _a, ...legenda } = style.legenda!;
    const { builtIn: _b, music, ...edicao } = style.edit!;
    expect(normalizeTemplate(style.legenda!)).toMatchObject(legenda);
    expect(normalizeEdit(style.edit!)).toMatchObject(edicao);
    expect(normalizeEdit(style.edit!).music.volume).toBeCloseTo(music.volume, 6);
    // Como a referência: no meio da tela, poucas palavras, desfoque; P&B, acentos mistos com whoosh.
    expect(style.legenda!.positionY).toBe(0.5);
    expect(style.legenda!.grouping.maxWords).toBe(3);
    expect(style.edit!.video.momentoPB).toBe(true);
    expect(style.edit!.transitions.style).toBe("misto");
    expect(style.edit!.sounds.transition).toBe("sound-whoosh");
  });

  it("não troca a edição padrão dos projetos", () => {
    expect(BUILT_IN_EDITS[0].id).toBe("pregacao");
    expect(loadProjectEdit("projeto-sem-edicao").id).toBe("pregacao");
  });

  it("o trecho especial vai e volta de Meus estilos (e é validado)", () => {
    saveEditModel({ ...style, id: "meu-palco", builtIn: false, especial: { templateId: "espalhado", perCut: 9 } });
    expect(loadEditModels().find((m) => m.id === "meu-palco")!.especial).toEqual({ templateId: "espalhado", perCut: 4 });
    saveEditModel({ ...style, id: "sem-especial", builtIn: false, especial: undefined });
    expect(loadEditModels().find((m) => m.id === "sem-especial")!.especial).toBeNull();
  });
});

describe("peças do estudo (cada tipo de legenda e o módulo de edição)", () => {
  const espalhada = { ...BUILT_IN_TEMPLATES.find((t) => t.id === "espalhado")!, id: "x", name: "Espalhada", sizes: { body: 100, emphasisScale: 1, connectorScale: 1 } };
  const raw = {
    name: "Culto", description: "d", recorte: { usar: false },
    legenda: BUILT_IN_TEMPLATES.find((t) => t.id === "no-peito")!,
    legendasExtras: [
      { papel: "trechos", quando: "3–7 s", porCorte: 2, legenda: espalhada },
      { papel: "pb", quando: "13–17 s", porCorte: 1, legenda: { ...BUILT_IN_TEMPLATES.find((t) => t.id === "neon")!, layout: "empilhado", fonts: { base: { family: "Bebas Neue", weight: 400, italic: false, color: "#D4FF3A" }, emphasis: { family: "Bebas Neue", weight: 400, italic: false, color: "#D4FF3A" } } } },
      { papel: "inventado", quando: "", porCorte: 1, legenda: BUILT_IN_TEMPLATES[0] },
      { papel: "destaque", quando: "sem legenda" },
    ],
    edicao: {
      visual: "contraste", zoom: { ativo: true, ritmo: "media", forca: "forte", batidaNosDestaques: false }, momentoPB: true,
      transicoes: { ativo: true, tipo: "misto", cor: "#F26B21", quantidade: 5, nasEmendas: true, silhueta: true }, sons: true,
      somDetalhe: { transicao: "impacto", destaque: "pop", pb: "grave" }, trilha: { ativo: true, clima: "inspirador", volume: "baixa" },
    },
  };

  it("separa a principal e cada tipo extra num modelo de legenda próprio, com papel, quando e quantos por corte", () => {
    const caps = studyCaptions(raw, "estudo-1", "Culto");
    expect(caps.map((c) => c.role)).toEqual(["principal", "trechos", "pb", "outro"]);
    expect(caps[1]).toMatchObject({ when: "3–7 s", perCut: 2 });
    expect(caps[1].template).toMatchObject({ id: "estudo-1-trechos-0", name: "Culto · Trechos fortes", layout: "espalhado", builtIn: false });
    expect(new Set(caps.map((c) => c.template.id)).size).toBe(caps.length);
  });

  it("o modelo leva o tipo 'trechos' como legenda especial (com o modelo junto)", () => {
    const model = modelFromStudy(raw, new Date(1000));
    expect(model.legenda?.positionY).toBe(0.5);
    expect(model.especial).toMatchObject({ perCut: 2, templateId: model.especial!.template!.id });
    expect(model.especial!.template!.layout).toBe("espalhado");
    // O modelo com a legenda especial embutida vai e volta de Meus estilos.
    saveEditModel(model);
    expect(loadEditModels().find((m) => m.id === model.id)!.especial!.template!.layout).toBe("espalhado");
  });

  it("a edição lida vira módulo com quantos acentos, emendas, som de cada momento e trilha baixa", () => {
    const e = editFromStudy(raw.edicao, "m", "Culto")!;
    expect(e.transitions).toMatchObject({ enabled: true, style: "misto", maxPerCut: 5, onJoins: true, silhouette: true });
    expect(e.sounds).toMatchObject({ enabled: true, transition: "sound-impact", emphasis: "sound-pop", pb: "ressoa-boom", maxEmphasis: 3 });
    expect(e.music.volume).toBe(0.3);
  });

  it("diz o que já existe (parecido) e o que é novo", () => {
    const caps = studyCaptions(raw, "estudo-1", "Culto");
    const known = BUILT_IN_TEMPLATES;
    expect(similarCaption(caps[0].template, known)?.id).toBe("no-peito");
    expect(similarCaption(caps[1].template, known)?.id).toBe("espalhado");
    expect(similarCaption(caps[2].template, known)).toBeNull(); // Bebas empilhada em neon: tipo novo
    const e = editFromStudy(raw.edicao, "m", "Culto")!;
    expect(similarEdit(e, BUILT_IN_EDITS)?.id).toBe("palco-vibrante");
    expect(similarEdit({ ...e, video: { ...e.video, look: "frio" } }, BUILT_IN_EDITS)).toBeNull();
  });

  it("Minhas edições: grava, lista, troca e apaga módulos de edição", () => {
    const e = { ...editFromStudy(raw.edicao, "m", "Culto")!, id: "minha-1" };
    saveCustomEdit(e);
    saveCustomEdit({ ...e, name: "Culto 2" });
    expect(loadSavedEdits().map((x) => [x.id, x.name, x.builtIn])).toEqual([["minha-1", "Culto 2", false]]);
    expect(deleteCustomEdit("minha-1")).toEqual([]);
    localStorage.setItem("ressoa.savedEdits", "{quebrado");
    expect(loadSavedEdits()).toEqual([]);
  });

  it("as legendas do Palco vibrante existem separadas em Legenda", () => {
    expect(BUILT_IN_EDITS.find((t) => t.id === "palco-vibrante")!.transitions.silhouette).toBe(true);
    for (const id of ["no-peito", "espalhado", "palavra-grande", "neon", "cascata", "comparacao"]) expect(BUILT_IN_TEMPLATES.some((t) => t.id === id)).toBe(true);
    expect(BUILT_IN_EDITS.some((t) => t.id === "palco-vibrante")).toBe(true);
  });
});
