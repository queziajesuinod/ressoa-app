const crypto = require('crypto');

// Token de acesso vendido com o plano: RSSA-XXXX-XXXX-XXXX-XXXX.
// 16 caracteres Crockford base32 = 80 bits de entropia (impossivel de adivinhar com rate limit).
// O banco guarda so o SHA-256 da forma normalizada; o token em claro aparece uma unica vez
// (no e-mail da compra ou na saida do CLI admin).

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford: sem I, L, O, U
const PREFIX = 'RSSA';
const BODY_LENGTH = 16;
const GROUP_LENGTH = 4;

function formatBody(body) {
  return `${PREFIX}-${body.match(new RegExp(`.{${GROUP_LENGTH}}`, 'g')).join('-')}`;
}

/**
 * Gera um token novo. 256 % 32 === 0, entao `byte & 31` e uniforme.
 * @param {(size: number) => Buffer} [randomBytes]
 * @returns {string}
 */
function generateAccessToken(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(BODY_LENGTH);
  let body = '';
  for (let i = 0; i < BODY_LENGTH; i += 1) body += ALPHABET[bytes[i] & 31];
  return formatBody(body);
}

/**
 * Aceita o token como o usuario colar (minusculas, espacos, sem hifens, O no lugar de 0...).
 * @param {unknown} input
 * @returns {string|null} forma canonica RSSA-XXXX-XXXX-XXXX-XXXX, ou null se invalido
 */
function normalizeAccessToken(input) {
  if (typeof input !== 'string' || input.length > 64) return null;
  let compact = input.toUpperCase().replace(/[\s-]/g, '');
  if (compact.length === PREFIX.length + BODY_LENGTH && compact.startsWith(PREFIX)) {
    compact = compact.slice(PREFIX.length);
  }
  if (compact.length !== BODY_LENGTH) return null;
  const body = compact.replace(/O/g, '0').replace(/[IL]/g, '1');
  for (const ch of body) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return formatBody(body);
}

/**
 * @param {string} normalizedToken saida de normalizeAccessToken
 * @returns {string} sha256 hex
 */
function hashAccessToken(normalizedToken) {
  return crypto.createHash('sha256').update(normalizedToken, 'utf8').digest('hex');
}

module.exports = { generateAccessToken, normalizeAccessToken, hashAccessToken, PREFIX };
