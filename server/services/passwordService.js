const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;

// Senha temporaria legivel (sem caracteres ambiguos) para o fluxo "esqueci a senha".
function generateTemporaryPassword(length = 10) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

async function hashPassword(plain) {
  if (!plain || plain.length < 8) {
    throw Object.assign(new Error('Senha deve ter ao menos 8 caracteres.'), { status: 400 });
  }
  return bcrypt.hash(plain, ROUNDS);
}

async function verifyPassword(plain, hash) {
  if (!plain || !hash) return false;
  return bcrypt.compare(plain, hash);
}

module.exports = { hashPassword, verifyPassword, generateTemporaryPassword };
