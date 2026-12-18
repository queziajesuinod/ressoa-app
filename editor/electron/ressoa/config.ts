import { app } from "electron";
import pkg from "../../package.json";

// RESSOA: configuração que vem do build (package.json -> "ressoa").
// Em desenvolvimento (app não empacotado) variáveis de ambiente podem sobrescrever; no instalador
// NUNCA — senão bastaria apontar para outro servidor/chave para burlar a licença.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const buildConfig: { apiUrl?: string; licensePublicKey?: string; mode?: string } =
  (pkg as { ressoa?: { apiUrl?: string; licensePublicKey?: string; mode?: string } }).ressoa ?? {};

function devOverride(name: string): string | undefined {
  return !app.isPackaged ? process.env[name] : undefined;
}

/** URL base do servidor do Ressoa, ou null se inválida para este build. */
export function apiBaseUrl(): string | null {
  const raw = devOverride("RESSOA_API_URL") || buildConfig.apiUrl || "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const secure = url.protocol === "https:";
  const localDev = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname) && !app.isPackaged;
  return secure || localDev ? url.origin : null;
}

/** Chave pública Ed25519 (PEM ou base64 do PEM). */
export function licensePublicKeyRaw(): string {
  return devOverride("RESSOA_LICENSE_PUBLIC_KEY") || buildConfig.licensePublicKey || "";
}

/**
 * Modo local: o app chama a IA direto com as chaves da pessoa (guardadas neste computador) e não pede
 * ativação. Vem do build (package.json -> "ressoa".mode = "local"); em desenvolvimento, RESSOA_MODE=local.
 * O modo com servidor (licença por token, assinatura) continua no código para o futuro.
 */
export function localMode(): boolean {
  const dev = devOverride("RESSOA_MODE");
  return (dev ?? buildConfig.mode) === "local";
}

/** Endereço do servidor que o resto do app usa: no modo local, um marcador (nada sai para a rede por ele). */
export const LOCAL_API_BASE = "local://ressoa";
