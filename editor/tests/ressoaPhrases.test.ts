// RESSOA: frases curtas para a IA escolher os cortes (transcrição local quase sem pontuação).
import { describe, expect, it } from "vitest";
import { phrasesForAi, wordsToPhrases } from "../electron/ressoa/cuts/phrases";

// Palavras coladas (sem pausa), como o whisper.cpp devolve, e sem pontuação.
const glued = (n: number, from = 0, step = 0.4) =>
  Array.from({ length: n }, (_, i) => ({ word: `p${i}`, start: from + i * step, end: from + (i + 1) * step }));

describe("wordsToPhrases", () => {
  it("splits unpunctuated glued words into short phrases", () => {
    const phrases = wordsToPhrases(glued(100));
    expect(phrases.length).toBeGreaterThanOrEqual(8);
    for (const p of phrases) {
      expect(p.text.split(" ").length).toBeLessThanOrEqual(14);
      expect(p.end - p.start).toBeLessThanOrEqual(7.01);
    }
    expect(phrases.map((p) => p.text).join(" ").split(" ")).toHaveLength(100);
  });

  it("closes on sentence end, on a comma after a few words and on a pause", () => {
    const words = [
      { word: "Deus", start: 0, end: 0.3 }, { word: "pode.", start: 0.3, end: 0.6 },
      ...["eu", "perdi", "tudo", "naquele", "ano", "difícil,"].map((w, i) => ({ word: w, start: 1 + i * 0.3, end: 1.3 + i * 0.3 })),
      { word: "mas", start: 2.8, end: 3 }, { word: "depois", start: 4, end: 4.3 },
    ];
    expect(wordsToPhrases(words).map((p) => p.text)).toEqual(["Deus pode.", "eu perdi tudo naquele ano difícil,", "mas", "depois"]);
  });

  it("isolates a word stretched over music or silence", () => {
    const words = [...glued(3), { word: "Senhor", start: 1.2, end: 200 }, ...glued(3, 200)];
    const phrases = wordsToPhrases(words);
    expect(phrases.find((p) => p.text === "Senhor")).toEqual({ start: 1.2, end: 200, text: "Senhor" });
  });
});

describe("phrasesForAi", () => {
  it("keeps short (punctuated) segments and splits only the long ones", () => {
    const words = glued(60);
    const segments = [{ start: 0, end: 4, text: "Frase curta, com pontuação." }, { start: 4, end: 24, text: "bloco longo" }];
    const out = phrasesForAi(segments, words);
    expect(out[0].text).toBe("Frase curta, com pontuação.");
    expect(out.length).toBeGreaterThan(3);
    expect(out.slice(1).every((p) => p.end - p.start <= 7.01)).toBe(true);
  });
});

describe("frases sem pontuação", () => {
  it("break before a clause starter instead of in the middle of an idea", () => {
    const text = "a igreja sempre foi o exemplo no mundo de pessoas mas Deus olha o coração";
    const words = text.split(" ").map((w, i) => ({ word: w, start: i * 0.3, end: (i + 1) * 0.3 }));
    expect(wordsToPhrases(words).map((p) => p.text)).toEqual(["a igreja sempre foi o exemplo no mundo de pessoas", "mas Deus olha o coração"]);
  });
});
