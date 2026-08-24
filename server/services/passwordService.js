const bcrypt = require('bcryptjs');

const ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;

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

module.exports = { hashPassword, verifyPassword };
