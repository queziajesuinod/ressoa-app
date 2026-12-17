const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

// ID deste computador para a licenca: SHA-256 do ID do sistema (o ID bruto nunca sai daqui).
//   Windows: MachineGuid do registro · macOS: IOPlatformUUID · Linux: /etc/machine-id
// Se nao der para ler, usa um UUID aleatorio salvo em <userData> (estavel enquanto o app existir).

const SALT = 'ressoa-desktop:';
const EXEC_TIMEOUT_MS = 5000;

function hashMachineId(raw) {
  return crypto.createHash('sha256').update(SALT + String(raw).trim().toLowerCase(), 'utf8').digest('hex');
}

function parseWindowsMachineGuid(stdout) {
  const match = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/.exec(String(stdout));
  return match ? match[1] : null;
}

function parseMacPlatformUuid(stdout) {
  const match = /"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]{36})"/.exec(String(stdout));
  return match ? match[1] : null;
}

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: EXEC_TIMEOUT_MS, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

async function readSystemId(platform) {
  if (platform === 'win32') {
    return parseWindowsMachineGuid(await run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']));
  }
  if (platform === 'darwin') {
    return parseMacPlatformUuid(await run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']));
  }
  for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      const id = (await fsp.readFile(file, 'utf8')).trim();
      if (/^[0-9a-f]{32}$/i.test(id)) return id;
    } catch (_) {
      // tenta o proximo
    }
  }
  return null;
}

async function readOrCreateFallback(fallbackFile) {
  try {
    const saved = (await fsp.readFile(fallbackFile, 'utf8')).trim();
    if (saved) return saved;
  } catch (_) {
    // 1o uso
  }
  const fresh = crypto.randomUUID();
  await fsp.mkdir(path.dirname(fallbackFile), { recursive: true });
  await fsp.writeFile(fallbackFile, fresh, 'utf8');
  return fresh;
}

/**
 * @param {{ platform?: string, fallbackFile: string }} opts
 * @returns {Promise<string>} sha256 hex
 */
async function getMachineId({ platform = process.platform, fallbackFile }) {
  let raw = null;
  try {
    raw = await readSystemId(platform);
  } catch (_) {
    raw = null;
  }
  return hashMachineId(raw || `fallback:${await readOrCreateFallback(fallbackFile)}`);
}

module.exports = { getMachineId, hashMachineId, parseWindowsMachineGuid, parseMacPlatformUuid };
