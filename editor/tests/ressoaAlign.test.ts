// RESSOA: tempos das palavras alinhados ao áudio (a legenda acompanha a fala).
import { describe, expect, it } from "vitest";
import { alignWordsToSpeech } from "../src/ressoa/cuts/pauses";
import { remapEditKeys } from "../electron/ressoa/cuts/videoStore";

// Medido no corte "Mar da Galileia x Mar Morto" (whisper no computador) e as pausas reais do áudio.
const whisper = [
  ["Na", 0.04, 0.13], ["terra", 0.13, 0.48], ["de", 0.48, 0.69], ["Israel", 0.69, 1.04],
  ["existe", 1.04, 1.65], ["algo", 1.65, 2.16], ["interessante,", 2.16, 3.46],
  ["eu", 3.46, 3.62], ["não", 3.62, 3.87], ["conheço", 3.87, 4.53],
].map(([word, start, end]) => ({ word: word as string, start: start as number, end: end as number }));
const silences = [{ start: 1.08, end: 2.13 }, { start: 3.27, end: 4.27 }];

describe("alinhamento das palavras ao áudio", () => {
  it("takes the words out of the pauses and fits each phrase in its voiced stretch", () => {
    const out = alignWordsToSpeech(whisper, silences);
    const at = (w: string) => out.find((x) => x.word === w)!;
    expect(at("Israel").end).toBeCloseTo(1.08, 2); // a voz parou aqui
    expect(at("existe").start).toBeCloseTo(2.13, 2); // e voltou aqui (o whisper dizia 1,04)
    expect(at("interessante,").end).toBeCloseTo(3.27, 2);
    expect(at("eu").start).toBeCloseTo(4.27, 2); // o whisper dizia 3,46, dentro da pausa
    // ordem e proporção mantidas
    for (let i = 1; i < out.length; i += 1) expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].start);
    expect(at("interessante,").end - at("interessante,").start).toBeGreaterThan(at("algo").end - at("algo").start);
  });

  it("changes nothing without measured pauses", () => {
    expect(alignWordsToSpeech(whisper, [])).toEqual(whisper);
  });

  it("the person's caption edits follow the new times", () => {
    const out = alignWordsToSpeech(whisper, silences);
    const edits = remapEditKeys({ emphasisOn: ["1.04"], emphasisOff: ["3.46"], corrections: { "0.69": "Israel" } }, whisper, out);
    expect(edits).toEqual({ emphasisOn: ["2.13"], emphasisOff: ["4.27"], corrections: { "0.72": "Israel" } });
  });
});

describe("retranscrever leva as edições", () => {
  it("each edit goes to the same word in the new transcript (nearest in time), lost only if the word is gone", async () => {
    const { carryEdits } = await import("../electron/ressoa/cuts/videoStore");
    const before = [{ word: "Deus", start: 1.0, end: 1.3 }, { word: "pode", start: 1.3, end: 1.6 }, { word: "tudo", start: 1.6, end: 1.9 }];
    const after = [{ word: "Deus,", start: 1.12, end: 1.4 }, { word: "pode", start: 1.45, end: 1.7 }, { word: "fazer", start: 1.7, end: 2.0 }];
    const out = carryEdits({ emphasisOn: ["1.00"], emphasisOff: ["1.60"], corrections: { "1.30": "Pode" } }, before, after);
    expect(out.emphasisOn).toEqual(["1.12"]); // "Deus" -> "Deus," (mesma palavra)
    expect(out.corrections).toEqual({ "1.45": "Pode" });
    expect(out.emphasisOff).toEqual(["1.70"]); // "tudo" sumiu: vai para a palavra mais perto (até 0,3 s)
  });
});

describe("alinhamento com tempos medidos (DTW)", () => {
  it("splits at the pause by where the words START and keeps the measured positions inside the phrase", () => {
    // DTW do corte "não foram dois minutos": voz de 0,64 a 3,83 s, pausa até 4,56.
    const dtw = [["A", 0.72], ["gente", 0.86], ["olha", 1.16], ["para", 1.32], ["a", 1.44], ["crucificação", 1.54], ["ah,", 3.46], ["foi", 4.66], ["algo", 4.8]]
      .map(([word, start], i, all) => ({ word: word as string, start: start as number, end: (all[i + 1]?.[1] as number) ?? 5.2 }));
    const out = alignWordsToSpeech(dtw, [{ start: 0, end: 0.64 }, { start: 3.83, end: 4.56 }], { measuredStarts: true });
    const at = (w: string) => out.find((x) => x.word === w)!;
    expect(at("ah,").end).toBeCloseTo(3.83, 2); // a frase termina onde a voz parou
    expect(at("foi").start).toBeCloseTo(4.56, 2); // e a próxima começa onde a voz voltou
    expect(at("olha").start).toBeGreaterThan(at("gente").start);
    expect(at("crucificação").start).toBeLessThan(2); // posição medida mantida (não empurrada pela pausa)
  });
});
