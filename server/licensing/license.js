const crypto = require('crypto');

// Licenca do Ressoa Desktop: `<payload base64url>.<assinatura Ed25519 base64url>`.
// O servidor assina com a chave privada (LICENSE_SIGNING_KEY); o app confere offline com a
// chave publica embutida. O app tem uma copia desta verificacao em
// desktop/src/main/license/verify.js — mudar o formato exige mudar os dois.

const LICENSE_VERSION = 1;
const MAX_LICENSE_LENGTH = 4096;

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64url');
}

/**
 * @param {object} payload
 * @param {crypto.KeyObject} privateKey Ed25519
 * @returns {string}
 */
function signLicense(payload, privateKey) {
  const body = Buffer.from(JSON.stringify({ ...payload, v: LICENSE_VERSION }), 'utf8');
  const signature = crypto.sign(null, body, privateKey);
  return `${toBase64Url(body)}.${toBase64Url(signature)}`;
}

/**
 * @param {unknown} license
 * @param {crypto.KeyObject} publicKey Ed25519
 * @param {{ now?: number, allowExpired?: boolean }} [opts] now em ms
 * @returns {{ ok: true, payload: object } | { ok: false, reason: 'malformed'|'bad_signature'|'version'|'expired' }}
 */
function verifyLicense(license, publicKey, { now = Date.now(), allowExpired = false } = {}) {
  if (typeof license !== 'string' || license.length > MAX_LICENSE_LENGTH) return { ok: false, reason: 'malformed' };
  const parts = license.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };

  const body = Buffer.from(parts[0], 'base64url');
  const signature = Buffer.from(parts[1], 'base64url');
  let valid = false;
  try {
    valid = crypto.verify(null, body, publicKey, signature);
  } catch (err) {
    return { ok: false, reason: 'bad_signature' };
  }
  if (!valid) return { ok: false, reason: 'bad_signature' };

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch (err) {
    return { ok: false, reason: 'malformed' };
  }
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'malformed' };
  if (payload.v !== LICENSE_VERSION) return { ok: false, reason: 'version' };
  if (typeof payload.exp !== 'number' || typeof payload.iat !== 'number') return { ok: false, reason: 'malformed' };
  if (!allowExpired && payload.exp * 1000 <= now) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

/**
 * Chave privada a partir de LICENSE_SIGNING_KEY (PEM PKCS8 inteiro em base64, numa linha).
 * Gere com: node server/scripts/licenseAdmin.js keygen
 * @param {string|undefined} raw
 * @returns {{ privateKey: crypto.KeyObject, publicKey: crypto.KeyObject }}
 */
function loadSigningKeys(raw) {
  if (!raw) {
    throw new Error('LICENSE_SIGNING_KEY nao definida. Gere com: node server/scripts/licenseAdmin.js keygen');
  }
  const pem = Buffer.from(raw, 'base64').toString('utf8');
  const privateKey = crypto.createPrivateKey(pem);
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('LICENSE_SIGNING_KEY precisa ser uma chave Ed25519');
  }
  return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
}

/**
 * @returns {{ signingKeyEnv: string, publicKeyPem: string }}
 */
function generateSigningKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  return {
    signingKeyEnv: Buffer.from(privatePem, 'utf8').toString('base64'),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
  };
}

module.exports = { signLicense, verifyLicense, loadSigningKeys, generateSigningKeys, LICENSE_VERSION };
