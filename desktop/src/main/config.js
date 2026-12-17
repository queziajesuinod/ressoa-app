const { app } = require('electron');
const pkg = require('../../package.json');

// Configuracao do app que vem do build (package.json -> "ressoa").
// Em desenvolvimento (app nao empacotado) as variaveis de ambiente podem sobrescrever;
// no instalador NUNCA — senao bastaria apontar para outro servidor/chave para burlar a licenca.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const buildConfig = pkg.ressoa || {};

function devOverride(name) {
  return !app.isPackaged ? process.env[name] : undefined;
}

/** @returns {string|null} URL base do servidor do Ressoa, ou null se invalida para este build */
function apiBaseUrl() {
  const raw = devOverride('RESSOA_API_URL') || buildConfig.apiUrl || '';
  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    return null;
  }
  const secure = url.protocol === 'https:';
  const localDev = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname) && !app.isPackaged;
  return secure || localDev ? url.origin : null;
}

/** @returns {string} chave publica Ed25519 (PEM ou base64 do PEM) */
function licensePublicKeyRaw() {
  return devOverride('RESSOA_LICENSE_PUBLIC_KEY') || buildConfig.licensePublicKey || '';
}

module.exports = { apiBaseUrl, licensePublicKeyRaw };
