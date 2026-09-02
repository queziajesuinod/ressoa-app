const fs = require('fs/promises');
const path = require('path');

// Armazena o VIDEO completo dos uploads em disco, NAMESPACED por schema do contrato:
// <root>/<schema>/<key>.<ext>. Espelha o audioStorageService, mas para o arquivo de
// video (retido para gerar recortes/Shorts nas fases seguintes). `key` = id do
// YoutubeVideo (uuid) para evitar caracteres invalidos em nome de arquivo.

function getVideoRoot() {
  return process.env.VIDEO_STORAGE_PATH || path.join(process.cwd(), 'uploads', 'videos');
}

function getTenantDir(schema) {
  if (!schema) throw new Error('videoStorage: schema do contrato obrigatorio');
  return path.join(getVideoRoot(), schema);
}

async function ensureTenantDir(schema) {
  const dir = getTenantDir(schema);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function getExtensionFromName(name) {
  const ext = path.extname(name || '').toLowerCase().replace('.', '');
  const allowed = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'mpeg', 'mpg']);
  if (ext && allowed.has(ext)) return ext;
  return 'mp4';
}

async function saveVideo(schema, key, srcPath, originalName) {
  const dir = await ensureTenantDir(schema);
  const ext = getExtensionFromName(originalName);
  const finalPath = path.join(dir, `${key}.${ext}`);

  // rename() e instantaneo no mesmo filesystem; cai para copy+unlink entre filesystems.
  await fs.rename(srcPath, finalPath).catch(async (err) => {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(srcPath, finalPath);
    await fs.unlink(srcPath).catch(() => {});
  });

  const stat = await fs.stat(finalPath);
  return { path: finalPath, size: stat.size, ext };
}

async function removeVideo(videoPath) {
  if (!videoPath) return;
  await fs.unlink(videoPath).catch(() => {});
}

module.exports = {
  getVideoRoot,
  getTenantDir,
  ensureTenantDir,
  saveVideo,
  removeVideo,
};
