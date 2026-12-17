import { createPublicKey, verify, type KeyObject } from "node:crypto";

// RESSOA: verificação OFFLINE da licença assinada pelo servidor (Ed25519).
// Mesmo formato de server/licensing/license.js — mudar um exige mudar o outro.

const LICENSE_VERSION = 1;
const MAX_LICENSE_LENGTH = 4096;

export interface LicensePayload {
  v: number;
  lid: string;
  tid: string;
  mid: string;
  plan: string;
  planName?: string;
  lim?: { devices: number; publishAccounts: number };
  paidUntil?: string;
  iat: number;
  exp: number;
}

export type VerifyResult =
  | { ok: true; payload: LicensePayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "version" | "expired" };

/** Aceita PEM puro, PEM com "\n" escapados (variável de ambiente) ou o PEM em base64. */
export function parsePublicKey(raw: unknown): KeyObject | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const text = raw.includes("-----BEGIN")
    ? raw.replace(/\\n/g, "\n")
    : Buffer.from(raw.trim(), "base64").toString("utf8");
  try {
    const key = createPublicKey(text);
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

export function verifyLicense(
  license: unknown,
  publicKey: KeyObject,
  { now = Date.now(), allowExpired = false }: { now?: number; allowExpired?: boolean } = {},
): VerifyResult {
  if (typeof license !== "string" || license.length > MAX_LICENSE_LENGTH) return { ok: false, reason: "malformed" };
  const parts = license.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };

  const body = Buffer.from(parts[0], "base64url");
  let valid = false;
  try {
    valid = verify(null, body, publicKey, Buffer.from(parts[1], "base64url"));
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
  if (!valid) return { ok: false, reason: "bad_signature" };

  let payload: unknown;
  try {
    payload = JSON.parse(body.toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!payload || typeof payload !== "object") return { ok: false, reason: "malformed" };
  const p = payload as Partial<LicensePayload>;
  if (p.v !== LICENSE_VERSION) return { ok: false, reason: "version" };
  if (typeof p.exp !== "number" || typeof p.iat !== "number" || typeof p.mid !== "string") {
    return { ok: false, reason: "malformed" };
  }
  if (!allowExpired && p.exp * 1000 <= now) return { ok: false, reason: "expired" };
  return { ok: true, payload: p as LicensePayload };
}
