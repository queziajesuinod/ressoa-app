const crypto = require('crypto');

// Verificacao OFFLINE da licenca assinada pelo servidor (Ed25519).
// Copia do formato de server/licensing/license.js — mudar um exige mudar o outro.

const LICENSE_VERSION = 1;
const MAX_LICENSE_LENGTH = 4096;

/**
 * Aceita o PEM puro, o PEM com "\n" escapados (vindo de variavel de ambiente) ou o PEM em base64.
 * @param {string} raw
 * @returns {crypto.KeyObject|null}
 */
function parsePublicKey(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const text = raw.includes('-----BEGIN')
    ? raw.replace(/\\n/g, '\n')
    : Buffer.from(raw.trim(), 'base64').toString('utf8');
  try {
    const key = crypto.createPublicKey(text);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch (_) {
    return null;
  }
}

/**
 * @param {unknown} license
 * @param {crypto.KeyObject} publicKey
 * @param {{ now?: number, allowExpired?: boolean }} [opts]
 * @returns {{ ok: true, payload: object } | { ok: false, reason: string }}
 */
function verifyLicense(license, publicKey, { now = Date.now(), allowExpired = false } = {}) {
  if (typeof license !== 'string' || license.length > MAX_LICENSE_LENGTH) return { ok: false, reason: 'malformed' };
  const parts = license.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };

  const body = Buffer.from(parts[0], 'base64url');
  let valid = false;
  try {
    valid = crypto.verify(null, body, publicKey, Buffer.from(parts[1], 'base64url'));
  } catch (_) {
    return { ok: false, reason: 'bad_signature' };
  }
  if (!valid) return { ok: false, reason: 'bad_signature' };

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch (_) {
    return { ok: false, reason: 'malformed' };
  }
  if (!payload || typeof payload !== 'object' || payload.v !== LICENSE_VERSION) return { ok: false, reason: 'version' };
  if (typeof payload.exp !== 'number' || typeof payload.mid !== 'string') return { ok: false, reason: 'malformed' };
  if (!allowExpired && payload.exp * 1000 <= now) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

module.exports = { parsePublicKey, verifyLicense };
