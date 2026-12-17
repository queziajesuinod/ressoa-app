// RESSOA (Fase 8): limpeza da fala — respiros, muletas, repetições coladas e frases refeitas.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import {
  cleanContent, findRemovals, findRepeats, findRetakes, isFiller, keptSegments, PACES, wordsInClips, type CleanWord,
} from "../src/ressoa/cuts/cleanSpeech";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";
import { timelineWords } from "../src/ressoa/captions/engine";

/** Frase com palavras de 0,25 s e 0,08 s entre elas (a partir de `t`). */
function say(text: string, t: number): CleanWord[] {
  return text.split(" ").map((word, i) => ({ word, start: t + i * 0.33, end: t + i * 0.33 + 0.25 }));
}
const texts = (ws: CleanWord[], idx: number[]) => idx.map((i) => ws[i].word).join(" ");

describe("muletas", () => {
  it("tira 'ahn'/'hum' e o 'é' de hesitação, mas não o verbo 'é'", () => {
    const ws = [...say("isso é importante", 0), { word: "ahn", start: 1.2, end: 1.5 }, ...say("é...", 1.9), ...say("vamos lá", 2.6)];
    expect(ws.filter((_, i) => isFiller(ws, i)).map((w) => w.word)).toEqual(["ahn", "é..."]);
  });

  it("'né' só sai solto (com pausa depois); no meio da frase fica", () => {
    const loose = [...say("foi difícil", 0), { word: "né", start: 0.7, end: 0.9 }, ...say("mas passou", 1.5)];
    expect(isFiller(loose, 2)).toBe(true);
    const inside = [...say("foi difícil", 0), { word: "né", start: 0.7, end: 0.9 }, { word: "mas", start: 0.95, end: 1.1 }];
    expect(isFiller(inside, 2)).toBe(false);
  });
});

describe("repetições", () => {
  it("trecho repetido colado: sai a primeira vez", () => {
    const ws = say("eu fui eu fui lá ontem", 0);
    const r = findRepeats(ws);
    expect(r).toHaveLength(1);
    expect(texts(ws, r[0].words)).toBe("eu fui");
  });

  it("palavra repetida sai, mas a ênfase ('muito muito') fica", () => {
    expect(findRepeats(say("esse esse caminho", 0)).map((r) => r.text)).toEqual(["esse"]);
    expect(findRepeats(say("é muito muito bom", 0))).toEqual([]);
  });

  it("anáfora de propósito (3+ vezes) fica", () => {
    expect(findRepeats(say("Deus é bom Deus é bom Deus é bom", 0))).toEqual([]);
  });

  it("frase refeita depois de pausa: sai a primeira tentativa", () => {
    const ws = [...say("hoje eu quero falar sobre", 0), ...say("hoje eu quero falar com vocês sobre fé", 2.4)];
    const r = findRetakes(ws);
    expect(r).toHaveLength(1);
    expect(r[0].text).toBe("hoje eu quero falar sobre");
    expect(r[0].kind).toBe("retomada");
  });

  it("ênfase de pregação fica: repetição com vírgula ('tão grandes, tão grandes,')", () => {
    expect(findRepeats(say("ficam tão grandes, tão grandes, que", 0))).toEqual([]);
    expect(findRepeats(say("ele foi sofrendo, sofrendo, até", 0))).toEqual([]);
    expect(findRepeats(say("para ser uma uma ajuda", 0)).map((r) => r.text)).toEqual(["uma"]); // gaguejo sai
  });

  it("paralelismo não é frase refeita (a última palavra muda)", () => {
    expect(findRetakes([...say("eu já pensei em ir embora,", 0), ...say("já pensei em largar tudo,", 2.6)])).toEqual([]);
    expect(findRetakes([...say("quem me guiou não foram amigos,", 0), ...say("quem me guiou não foram as tristezas,", 2.6)])).toEqual([]);
  });

  it("frases diferentes não são retomada", () => {
    expect(findRetakes([...say("o reino de Deus é como", 0), ...say("uma semente pequena que cresce", 2.4)])).toEqual([]);
  });

  it("findRemovals junta tudo na ordem e respeita as opções", () => {
    const ws = [...say("ahn eu fui eu fui", 0), ...say("lá na igreja", 2)];
    expect(findRemovals(ws, { pace: "natural", fillers: true, repeats: true, retakes: true }).map((r) => r.kind)).toEqual(["muleta", "repeticao"]);
    expect(findRemovals(ws, { pace: "natural", fillers: false, repeats: false, retakes: false })).toEqual([]);
  });
});

describe("respiros", () => {
  const ws = [...say("primeira frase", 1), ...say("segunda frase", 4)]; // pausa de ~2,4 s entre elas
  /** Quanto da pausa entre as frases sobrou (fim da 1ª parte + começo da 2ª). */
  const kept = (s: { start: number; end: number }[]) => (s[0].end - ws[1].end) + (ws[2].start - s[1].start);

  it("pausa longa vira o respiro do ritmo (natural maior que dinâmico); silêncio das pontas sai", () => {
    const n = keptSegments(ws, new Set(), { start: 0, end: 10 }, "natural");
    const d = keptSegments(ws, new Set(), { start: 0, end: 10 }, "dinamico");
    expect(n).toHaveLength(2);
    expect(kept(n)).toBeCloseTo(PACES.natural.keep, 2);
    expect(kept(d)).toBeCloseTo(PACES.dinamico.keep, 2);
    expect(n[0].start).toBeCloseTo(1 - PACES.natural.padIn, 2);
    expect(n[1].end).toBeCloseTo(ws[3].end + PACES.natural.padOut, 2);
  });

  it("pausa curta dentro da frase fica como está", () => {
    expect(keptSegments(say("uma frase só", 0), new Set(), { start: 0, end: 10 }, "dinamico")).toHaveLength(1);
  });

  it("palavra cortada não volta pela folga", () => {
    const words = say("eu fui eu fui lá", 0);
    const segs = keptSegments(words, new Set([0, 1]), { start: 0, end: 10 }, "natural");
    expect(segs[0].start).toBeGreaterThan(words[1].end - 0.001);
  });
});

describe("aplicar ao timeline", () => {
  const asset: MediaAsset = { id: "v1", name: "aula.mp4", path: "C:\\aula.mp4", url: "x", kind: "video", duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const transcript = [
    ...say("hoje eu quero falar sobre", 1), ...say("hoje eu quero falar com vocês sobre fé", 4),
    { word: "ahn", start: 7.6, end: 7.9 }, ...say("a fé que move", 9), ...say("montanhas", 14),
  ];

  it("tira o que foi marcado, fica mais curto, sem buracos, e a legenda continua alinhada", () => {
    const project = buildSingleCutProject({ asset, words: transcript, projectName: "aula" });
    const words = wordsInClips(project, asset, transcript);
    const removals = findRemovals(words, { pace: "dinamico", fillers: true, repeats: true, retakes: true });
    expect(removals.map((r) => r.kind)).toEqual(["retomada", "muleta"]);
    const removed = new Set(removals.flatMap((r) => r.words));
    const result = cleanContent(project, asset, words, removed, "dinamico");
    expect(result.after).toBeLessThan(result.before - 8);
    const videos = result.content.clips.filter((c) => c.assetId === asset.id).sort((a, b) => a.start - b.start);
    videos.forEach((c, i) => { if (i) expect(Math.abs(c.start - (videos[i - 1].start + videos[i - 1].duration))).toBeLessThan(1 / 30 + 1e-9); });
    const next = { ...project, ...result.content };
    expect(() => validateProject(JSON.parse(JSON.stringify(next)))).not.toThrow();
    // Palavras que ficaram no timeline: sem a primeira tentativa e sem o "ahn".
    const shown = timelineWords(next, asset, transcript).map((w) => w.word).join(" ");
    expect(shown).toBe("hoje eu quero falar com vocês sobre fé a fé que move montanhas");
  });
});
