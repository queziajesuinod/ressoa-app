import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, safeStorage } from "electron";

// RESSOA (modo local): as chaves de IA da pessoa ficam SÓ neste computador, criptografadas pelo sistema
// (Windows: DPAPI; Mac: Keychain). A tela nunca recebe a chave de volta — só o fim dela ("••••1234").

export const AI_KEY_NAMES = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "GROQ_API_KEY"] as const;
export type AiKeyName = (typeof AI_KEY_NAMES)[number];
export type AiKeys = Partial<Record<AiKeyName, string>>;

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

const file = () => path.join(app.getPath("userData"), "ai-keys.dat");
/** Formato básico de uma chave de API (letras, números e - _ . ; sem espaços). */
const KEY_SHAPE = /^[A-Za-z0-9_\-.]{20,300}$/;

export function maskKey(key: string | undefined): string {
  return key ? `••••${key.slice(-4)}` : "";
}

export function label(name: AiKeyName): string {
  return name === "GEMINI_API_KEY" ? "do Gemini" : name === "ANTHROPIC_API_KEY" ? "do Claude" : "do Groq";
}

/** Limpa o pedido da tela: só os nomes conhecidos; vazio = apagar; formato inválido = erro claro. */
export function parseKeysPatch(input: unknown): AiKeys {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: AiKeys = {};
  for (const name of AI_KEY_NAMES) {
    if (!(name in r)) continue;
    const value = typeof r[name] === "string" ? (r[name] as string).trim() : "";
    if (value && !KEY_SHAPE.test(value)) throw new Error(`A chave ${label(name)} não parece válida. Copie de novo, sem espaços.`);
    out[name] = value;
  }
  return out;
}

export async function loadAiKeys(): Promise<AiKeys> {
  let raw: Buffer;
  try {
    raw = await readFile(file());
  } catch {
    return {};
  }
  try {
    const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : "";
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const out: AiKeys = {};
    for (const name of AI_KEY_NAMES) if (typeof parsed[name] === "string" && parsed[name]) out[name] = parsed[name] as string;
    return out;
  } catch {
    return {};
  }
}

export async function saveAiKeys(patch: AiKeys): Promise<AiKeys> {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Este computador não oferece cofre seguro para guardar as chaves.");
  const next: AiKeys = { ...(await loadAiKeys()) };
  for (const name of AI_KEY_NAMES) {
    if (!(name in patch)) continue;
    if (patch[name]) next[name] = patch[name];
    else delete next[name];
  }
  await mkdir(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  await writeFile(tmp, safeStorage.encryptString(JSON.stringify(next)));
  await rename(tmp, file());
  return next;
}

/** O que a tela pode ver: quais chaves existem e o fim de cada uma. */
export function maskedKeys(keys: AiKeys): Record<AiKeyName, string> {
  return Object.fromEntries(AI_KEY_NAMES.map((name) => [name, maskKey(keys[name])])) as Record<AiKeyName, string>;
}

export function registerAiKeysIPC(handle: Handle): void {
  handle("ressoa:ai-keys-get", async () => maskedKeys(await loadAiKeys()));
  handle("ressoa:ai-keys-set", async (input: unknown) => maskedKeys(await saveAiKeys(parseKeysPatch(input))));
}
