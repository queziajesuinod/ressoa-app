const fs = require('fs/promises');
const path = require('path');

// Armazena os RECORTES renderizados (MP4 9:16) em disco, NAMESPACED por schema do
// contrato: <root>/<schema>/<clipId>.mp4. Espelha o audio/videoStorageService.

function getClipRoot() {
  return process.env.CLIP_STORAGE_PATH || path.join(process.cwd(), 'uploads', 'clips');
}

function getTenantDir(schema) {
  if (!schema) throw new Error('clipStorage: schema do contrato obrigatorio');
  return path.join(getClipRoot(), schema);
}

async function ensureTenantDir(schema) {
  const dir = getTenantDir(schema);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function clipFilePath(schema, clipId) {
  const dir = await ensureTenantDir(schema);
  return path.join(dir, `${clipId}.mp4`);
}

// Prévia em vídeo (baixa resolução, sem legenda queimada) — arquivo separado do render final.
async function previewFilePath(schema, clipId) {
  const dir = await ensureTenantDir(schema);
  return path.join(dir, `${clipId}-preview.mp4`);
}

// Capa 9:16 do Reels (Fase 17): frame do corte ou imagem enviada, sempre JPG.
async function coverFilePath(schema, clipId) {
  const dir = await ensureTenantDir(schema);
  return path.join(dir, `${clipId}-cover.jpg`);
}

async function removeClipFile(filePath) {
  if (!filePath) return;
  await fs.unlink(filePath).catch(() => {});
}

// Remove render final + prévia + capa de um clip (usado ao excluir o recorte).
async function removeAllForClip(schema, clipId) {
  await Promise.all([
    removeClipFile(await clipFilePath(schema, clipId)).catch(() => {}),
    removeClipFile(await previewFilePath(schema, clipId)).catch(() => {}),
    removeClipFile(await coverFilePath(schema, clipId)).catch(() => {}),
  ]);
}

module.exports = {
  getClipRoot,
  getTenantDir,
  ensureTenantDir,
  clipFilePath,
  previewFilePath,
  coverFilePath,
  removeClipFile,
  removeAllForClip,
};
