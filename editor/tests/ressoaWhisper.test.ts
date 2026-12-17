// RESSOA: transcrição local (whisper.cpp) — leitura do JSON, progresso, frases e argumentos.
import { describe, expect, it } from "vitest";
import {
  parseProgress,
  parseWhisperJson,
  whisperArgs,
  whisperBinary,
  whisperThreads,
  wordsToSegments,
  WHISPER_MODEL,
} from "../electron/ressoa/whisper/whisperParse";

const seg = (from: number, to: number, text: string) => ({
  timestamps: { from: "", to: "" },
  offsets: { from, to },
  text,
});

describe("parseWhisperJson", () => {
  it("turns one-word segments (in ms) into words in seconds", () => {
    const json = { result: { language: "pt" }, transcription: [seg(0, 400, " Deus"), seg(400, 700, " é"), seg(700, 1300, " fiel.")] };
    const { language, words } = parseWhisperJson(json);
    expect(language).toBe("pt");
    expect(words).toEqual([
      { word: "Deus", start: 0, end: 0.4 },
      { word: "é", start: 0.4, end: 0.7 },
      { word: "fiel.", start: 0.7, end: 1.3 },
    ]);
  });

  it("drops noise marks and empty or broken items", () => {
    const json = { transcription: [seg(0, 500, " [MÚSICA]"), seg(500, 900, " (risos)"), seg(900, 1000, "  "), { text: " oi" }, seg(1000, 1400, " amém")] };
    expect(parseWhisperJson(json).words.map((w) => w.word)).toEqual(["amém"]);
  });

  it("splits a segment that still has two words, sharing its time", () => {
    const { words } = parseWhisperJson({ transcription: [seg(1000, 2000, " graça divina")] });
    expect(words).toEqual([
      { word: "graça", start: 1, end: 1.5 },
      { word: "divina", start: 1.5, end: 2 },
    ]);
  });

  it("survives garbage input", () => {
    expect(parseWhisperJson(null)).toEqual({ language: null, words: [], measured: false });
    expect(parseWhisperJson({ transcription: "x" })).toEqual({ language: null, words: [], measured: false });
  });
});

describe("wordsToSegments", () => {
  const w = (word: string, start: number, end: number) => ({ word, start, end });

  it("breaks phrases at sentence ends and long pauses", () => {
    const segments = wordsToSegments([
      w("Deus", 0, 0.3), w("é", 0.35, 0.5), w("fiel.", 0.55, 1),
      w("Ele", 1.1, 1.3), w("cuida", 1.35, 1.8),
      w("Amém", 5, 5.4), // pausa longa antes
    ]);
    expect(segments.map((s) => s.text)).toEqual(["Deus é fiel.", "Ele cuida", "Amém"]);
    expect(segments[0]).toMatchObject({ start: 0, end: 1 });
  });

  it("never makes a phrase longer than 40 words", () => {
    const words = Array.from({ length: 100 }, (_, i) => w(`p${i}`, i * 0.3, i * 0.3 + 0.25));
    const segments = wordsToSegments(words);
    expect(segments.every((s) => s.text.split(" ").length <= 40)).toBe(true);
    expect(segments.map((s) => s.text).join(" ").split(" ")).toHaveLength(100);
  });
});

describe("whisper setup", () => {
  it("reads the progress percentage from whisper-cli output", () => {
    expect(parseProgress("whisper_print_progress_callback: progress =  45%\n")).toBe(45);
    expect(parseProgress("progress =  5%\nprogress =  10%\n")).toBe(10);
    expect(parseProgress("whisper_init_from_file: loading model")).toBeNull();
  });

  it("asks for portuguese, word timestamps and a JSON file", () => {
    const args = whisperArgs({ model: "m.bin", input: "a.wav", outBase: "out", threads: 8 });
    expect(args).toEqual(expect.arrayContaining(["-l", "pt", "-ml", "1", "-sow", "-oj", "-of", "out", "-pp"]));
    // Com DTW: tempo de cada palavra medido (precisa de -nfa e do JSON completo com os tokens).
    const dtw = whisperArgs({ model: "m.bin", input: "a.wav", outBase: "out", threads: 8, dtw: "large.v3.turbo" });
    expect(dtw).toEqual(expect.arrayContaining(["-dtw", "large.v3.turbo", "-nfa", "-ojf"]));
    expect(dtw).not.toContain("-oj");
    expect(args.slice(args.indexOf("-t"), args.indexOf("-t") + 2)).toEqual(["-t", "8"]);
  });

  it("has a pinned official build for Windows x64 and none yet for Mac", () => {
    const win = whisperBinary("win32", "x64")!;
    expect(win.url).toMatch(/^https:\/\/github\.com\/ggml-org\/whisper\.cpp\/releases\/download\//);
    expect(win.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(whisperBinary("darwin", "arm64")).toBeNull();
    expect(WHISPER_MODEL.url).toMatch(/^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\//);
    expect(WHISPER_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses about half the logical CPUs", () => {
    expect(whisperThreads(16)).toBe(8);
    expect(whisperThreads(2)).toBe(2);
    expect(whisperThreads(64)).toBe(12);
  });
});

describe("tempo medido (DTW)", () => {
  it("uses the measured start of each word and ends it where the next one starts", () => {
    const json = { transcription: [
      { text: "", offsets: { from: 0, to: 0 }, tokens: [{ text: "[_BEG_]", t_dtw: -1 }] },
      { text: " A", offsets: { from: 0, to: 90 }, tokens: [{ text: " A", t_dtw: 72 }] },
      { text: " gente", offsets: { from: 90, to: 640 }, tokens: [{ text: " gente", t_dtw: 86 }] },
      { text: " olha", offsets: { from: 640, to: 960 }, tokens: [{ text: " olha", t_dtw: 116 }] },
    ] };
    const r = parseWhisperJson(json);
    expect(r.measured).toBe(true);
    expect(r.words.map((w) => [w.word, w.start, w.end])).toEqual([["A", 0.72, 0.86], ["gente", 0.86, 1.16], ["olha", 1.16, 1.46]]);
  });
});
