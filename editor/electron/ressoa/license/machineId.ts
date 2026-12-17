import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// RESSOA: ID deste computador para a licença = SHA-256 do ID do sistema (o bruto nunca sai daqui).
//   Windows: MachineGuid · macOS: IOPlatformUUID · Linux: /etc/machine-id
// Sem acesso a ele, usa um UUID aleatório salvo em <userData> (estável enquanto o app existir).

const SALT = "ressoa-desktop:";
const EXEC_TIMEOUT_MS = 5000;

export function hashMachineId(raw: string): string {
  return createHash("sha256").update(SALT + String(raw).trim().toLowerCase(), "utf8").digest("hex");
}

export function parseWindowsMachineGuid(stdout: string): string | null {
  const match = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/.exec(String(stdout));
  return match ? match[1] : null;
}

export function parseMacPlatformUuid(stdout: string): string | null {
  const match = /"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]{36})"/.exec(String(stdout));
  return match ? match[1] : null;
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: EXEC_TIMEOUT_MS, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout));
    });
  });
}

async function readSystemId(platform: string): Promise<string | null> {
  if (platform === "win32") {
    return parseWindowsMachineGuid(await run("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"]));
  }
  if (platform === "darwin") {
    return parseMacPlatformUuid(await run("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"]));
  }
  for (const file of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
    try {
      const id = (await readFile(file, "utf8")).trim();
      if (/^[0-9a-f]{32}$/i.test(id)) return id;
    } catch {
      // tenta o próximo
    }
  }
  return null;
}

async function readOrCreateFallback(fallbackFile: string): Promise<string> {
  try {
    const saved = (await readFile(fallbackFile, "utf8")).trim();
    if (saved) return saved;
  } catch {
    // 1º uso
  }
  const fresh = randomUUID();
  await mkdir(path.dirname(fallbackFile), { recursive: true });
  await writeFile(fallbackFile, fresh, "utf8");
  return fresh;
}

export async function getMachineId({ platform = process.platform, fallbackFile }: { platform?: string; fallbackFile: string }): Promise<string> {
  let raw: string | null = null;
  try {
    raw = await readSystemId(platform);
  } catch {
    raw = null;
  }
  return hashMachineId(raw || `fallback:${await readOrCreateFallback(fallbackFile)}`);
}
