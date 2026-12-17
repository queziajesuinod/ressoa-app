const fsp = require('fs/promises');
const path = require('path');

// Guarda a licenca (e o maior horario ja visto) em <userData>/license.dat, cifrada com o cofre do sistema (safeStorage:
// Keychain no Mac, DPAPI no Windows). Sem cofre disponivel (alguns Linux), grava em claro —
// a licenca e assinada e presa a este computador, entao copiar o arquivo nao libera outro PC.

const ENCRYPTED = 'enc1:';
const PLAIN = 'txt1:';

/**
 * @param {{ file: string, safeStorage: { isEncryptionAvailable(): boolean, encryptString(s: string): Buffer, decryptString(b: Buffer): string } }} deps
 */
function createLicenseStore({ file, safeStorage }) {
  async function load() {
    let raw;
    try {
      raw = await fsp.readFile(file, 'utf8');
    } catch (_) {
      return null;
    }
    try {
      const json = raw.startsWith(ENCRYPTED)
        ? safeStorage.decryptString(Buffer.from(raw.slice(ENCRYPTED.length), 'base64'))
        : raw.startsWith(PLAIN) ? raw.slice(PLAIN.length) : null;
      const data = json ? JSON.parse(json) : null;
      if (!data || typeof data.license !== 'string') return null;
      return { license: data.license, seenAt: Number.isFinite(data.seenAt) ? data.seenAt : 0 };
    } catch (_) {
      return null; // arquivo corrompido ou de outro usuario do sistema: pede ativacao de novo
    }
  }

  /**
   * @param {{ license: string, seenAt: number }} record seenAt = maior horario ja visto (ms),
   *   usado para perceber relogio atrasado de proposito.
   */
  async function save({ license, seenAt }) {
    const json = JSON.stringify({ license, seenAt });
    const content = safeStorage.isEncryptionAvailable()
      ? ENCRYPTED + safeStorage.encryptString(json).toString('base64')
      : PLAIN + json;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await fsp.writeFile(tmp, content, 'utf8');
    await fsp.rename(tmp, file);
  }

  async function clear() {
    await fsp.rm(file, { force: true });
  }

  return Object.freeze({ load, save, clear });
}

module.exports = { createLicenseStore };
