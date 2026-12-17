import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

// RESSOA: guarda a licença e o maior horário já visto em <userData>/license.dat, cifrados com o
// cofre do sistema (safeStorage: Keychain no Mac, DPAPI no Windows). Sem cofre (alguns Linux),
// grava em claro — a licença é assinada e presa a este computador.

const ENCRYPTED = "enc1:";
const PLAIN = "txt1:";

export interface LicenseRecord {
  license: string;
  /** Maior horário já visto (ms) — para perceber relógio atrasado de propósito. */
  seenAt: number;
}

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export interface LicenseStore {
  load(): Promise<LicenseRecord | null>;
  save(record: LicenseRecord): Promise<void>;
  clear(): Promise<void>;
}

export function createLicenseStore({ file, safeStorage }: { file: string; safeStorage: SafeStorageLike }): LicenseStore {
  async function load(): Promise<LicenseRecord | null> {
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch {
      return null;
    }
    try {
      const json = raw.startsWith(ENCRYPTED)
        ? safeStorage.decryptString(Buffer.from(raw.slice(ENCRYPTED.length), "base64"))
        : raw.startsWith(PLAIN) ? raw.slice(PLAIN.length) : null;
      const data = json ? JSON.parse(json) : null;
      if (!data || typeof data.license !== "string") return null;
      return { license: data.license, seenAt: Number.isFinite(data.seenAt) ? data.seenAt : 0 };
    } catch {
      return null; // corrompido ou de outro usuário do sistema: pede ativação de novo
    }
  }

  async function save({ license, seenAt }: LicenseRecord): Promise<void> {
    const json = JSON.stringify({ license, seenAt });
    const content = safeStorage.isEncryptionAvailable()
      ? ENCRYPTED + safeStorage.encryptString(json).toString("base64")
      : PLAIN + json;
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, content, "utf8");
    await rename(tmp, file);
  }

  async function clear(): Promise<void> {
    await rm(file, { force: true });
  }

  return Object.freeze({ load, save, clear });
}
