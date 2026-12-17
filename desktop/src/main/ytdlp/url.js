// Normalização/validação do link colado pelo usuário. Mesmo contrato de
// server/services/ytDlpService.js — na Fase 1 os dois convergem em packages/core.

/**
 * Tira espaços/aspas/<> ao redor e adiciona "https://" quando falta o esquema.
 * @param {unknown} value
 * @returns {string} URL normalizada ou '' se não sobrar nada.
 */
function normalizeUrl(value) {
  const v = String(value || '').trim().replace(/^["'<]+|["'>]+$/g, '').trim();
  if (!v) return '';
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
}

/**
 * Aceita só http(s) para um host com ponto (rejeita caminhos locais e outros esquemas).
 * @param {unknown} value
 * @returns {boolean}
 */
function isHttpUrl(value) {
  const v = normalizeUrl(value);
  if (!v || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname);
  } catch (_) {
    return false;
  }
}

module.exports = { normalizeUrl, isHttpUrl };
