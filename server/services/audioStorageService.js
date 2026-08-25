const fs = require('fs/promises');
const path = require('path');

// Armazena o audio dos videos em disco, NAMESPACED por schema do contrato:
// <root>/<schema>/<videoId>.<ext>. Assim videoIds iguais em contratos diferentes
// (o mesmo video sincronizado por dois contratos) nao colidem no volume.

function getAudioRoot() {
  return process.env.AUDIO_STORAGE_PATH || path.join(process.cwd(), 'uploads', 'audios');
}

// Diretorio do contrato. `schema` e o nome do schema Postgres (t_<slug>) — ja
// seguro para nome de pasta ([a-z0-9_], <=63 chars, ver db/tenancy.js).
function getTenantDir(schema) {
  if (!schema) throw new Error('audioStorage: schema do contrato obrigatorio');
  return path.join(getAudioRoot(), schema);
}

async function ensureTenantDir(schema) {
  const dir = getTenantDir(schema);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function getExtensionFromName(name) {
  const ext = path.extname(name || '').toLowerCase().replace('.', '');
  const allowed = new Set(['mp3', 'm4a', 'wav', 'ogg', 'opus', 'aac', 'flac', 'webm']);
  if (ext && allowed.has(ext)) return ext;
  return 'mp3';
}

async function saveAudio(schema, videoId, srcPath, originalName) {
  const dir = await ensureTenantDir(schema);
  const ext = getExtensionFromName(originalName);
  const finalPath = path.join(dir, `${videoId}.${ext}`);

  // rename() e instantaneo no mesmo filesystem; cai para copy+unlink entre filesystems.
  await fs.rename(srcPath, finalPath).catch(async (err) => {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(srcPath, finalPath);
    await fs.unlink(srcPath).catch(() => {});
  });

  const stat = await fs.stat(finalPath);
  return { path: finalPath, size: stat.size, ext };
}

async function removeAudio(audioPath) {
  if (!audioPath) return;
  await fs.unlink(audioPath).catch(() => {});
}

module.exports = {
  getAudioRoot,
  getTenantDir,
  ensureTenantDir,
  saveAudio,
  removeAudio,
};
