import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// RESSOA (modo local): a IA roda dentro do app com as chaves da pessoa. Sem rede: só o caminho até os módulos.

const userData = mkdtempSync(path.join(os.tmpdir(), "ressoa-keys-"));
vi.mock("electron", () => ({
  app: { getAppPath: () => process.cwd(), getPath: () => userData },
  // "Cofre" de mentira: embaralha só para provar que o arquivo não fica em texto puro.
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s, "utf8").reverse(),
    decryptString: (b: Buffer) => Buffer.from(b).reverse().toString("utf8"),
  },
}));
vi.mock("../electron/mediaTools", () => ({ findMediaTool: async (name: string) => name }));

const GEMINI = "AIzaSy-teste-000000000000000000000";

describe("chaves de IA (modo local)", () => {
  it("guarda criptografado, devolve só o fim e apaga com vazio", async () => {
    const { saveAiKeys, loadAiKeys, maskedKeys, parseKeysPatch } = await import("../electron/ressoa/ai/keys");
    await saveAiKeys(parseKeysPatch({ GEMINI_API_KEY: ` ${GEMINI} `, OUTRA: "x" }));
    const raw = (await import("node:fs")).readFileSync(path.join(userData, "ai-keys.dat"));
    expect(raw.toString("utf8")).not.toContain(GEMINI);
    expect(await loadAiKeys()).toEqual({ GEMINI_API_KEY: GEMINI });
    expect(maskedKeys(await loadAiKeys())).toEqual({ GEMINI_API_KEY: "••••0000", ANTHROPIC_API_KEY: "", GROQ_API_KEY: "" });
    expect(() => parseKeysPatch({ GROQ_API_KEY: "chave com espaço" })).toThrow(/não parece válida/);
    await saveAiKeys({ GEMINI_API_KEY: "" });
    expect(await loadAiKeys()).toEqual({});
  });
});

describe("IA dentro do app", () => {
  it("sem chave, avisa onde colocar", async () => {
    const { localPost, localTranscribe } = await import("../electron/ressoa/ai/local");
    await expect(localPost("/api/desktop/ai/suggest-clips", "{}", 1000)).rejects.toThrow(/Chaves de IA/);
    await expect(localTranscribe("a.mp3", "pt", 1000)).rejects.toThrow(/chave do Groq/);
  });

  it("com chave, o pedido chega aos módulos de IA (entrada inválida volta com a mensagem deles)", async () => {
    const { saveAiKeys } = await import("../electron/ressoa/ai/keys");
    const { localPost } = await import("../electron/ressoa/ai/local");
    await saveAiKeys({ GEMINI_API_KEY: GEMINI });
    await expect(localPost("/api/desktop/ai/suggest-clips", JSON.stringify({ segments: [], videoType: "culto", count: 3, durationSeconds: 60 }), 5000))
      .rejects.toThrow(/Transcrição vazia/);
    await expect(localPost("/api/desktop/ai/caption-moments", { words: [{ w: "oi", s: 0, e: 0.3 }] }, 5000)).rejects.toThrow(/curta demais/);
    await expect(localPost("/api/desktop/ai/nada", "{}", 5000)).rejects.toThrow(/desconhecida/);
    expect(process.env.GEMINI_API_KEY).toBe(GEMINI);
  });

  it("cancelar interrompe na hora", async () => {
    const { localPost } = await import("../electron/ressoa/ai/local");
    const controller = new AbortController();
    controller.abort();
    await expect(localPost("/api/desktop/ai/suggest-clips", "{}", 5000, controller.signal)).rejects.toThrow("Cancelado.");
  });
});
