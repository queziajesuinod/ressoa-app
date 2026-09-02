const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const ffmpeg = require('./ffmpegService');
const videoLayout = require('./videoLayoutService');
const style = require('./videoClipStyleService');
const clipStorage = require('./clipStorageService');

// Capa do Reels (Fase 17): sugere frames do próprio corte já compostos no 9:16 (mesmo
// enquadramento do render) OU aceita upload de imagem. A capa fica em disco como JPG
// 1080x1920 (clipStorage.coverFilePath) e o caminho vai em VideoClip.coverPath.

async function loadClipWithVideo(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  return { clip, video };
}

function requireSource(video) {
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Capas automáticas indisponíveis: este vídeo não tem o arquivo no servidor. Envie o vídeo ou faça upload da capa.');
  }
}

// Extrai UM frame no tempo `at` e compõe no 9:16 conforme o plano; devolve o buffer JPG.
async function renderComposedFrame(videoPath, at, plan) {
  const { filter } = videoLayout.buildLayoutFilter(plan);
  const outJpg = path.join(os.tmpdir(), `ressoa-cover-${crypto.randomBytes(4).toString('hex')}.jpg`);
  try {
    await ffmpeg.runFfmpeg([
      '-ss', String(Math.max(0, at)),
      '-i', videoPath,
      '-frames:v', '1',
      '-filter_complex', filter,
      '-map', '[v]',
      '-q:v', '3',
      '-y', outJpg,
    ]);
    return await fsp.readFile(outJpg);
  } finally {
    await fsp.unlink(outJpg).catch(() => {});
  }
}

// Sugere `count` capas candidatas (frames distribuídos pelo trecho), como data URLs.
// Não persiste — o usuário escolhe uma (setCoverFromFrame) depois.
async function suggestCovers(models, clipId, { count = 4, plan: rawPlan } = {}) {
  const { clip, video } = await loadClipWithVideo(models, clipId);
  requireSource(video);
  const plan = rawPlan ? style.normalizeStyle(rawPlan) : style.getEffectiveStyle(clip);

  const start = Math.max(0, Number(clip.startSeconds) || 0);
  const end = Number(clip.endSeconds) || (start + 1);
  const span = Math.max(0.1, end - start);
  const n = Math.min(Math.max(Number(count) || 4, 1), 8);
  // Amostra em posições internas (evita o primeiro/último frame): 1/(n+1) .. n/(n+1).
  const times = Array.from({ length: n }, (_, i) => start + (span * (i + 1)) / (n + 1));

  const covers = [];
  for (const at of times) {
    // eslint-disable-next-line no-await-in-loop
    const buf = await renderComposedFrame(video.videoPath, at, plan);
    covers.push({ atSeconds: Math.round(at * 100) / 100, image: `data:image/jpeg;base64,${buf.toString('base64')}` });
  }
  return { covers, width: videoLayout.OUT_W, height: videoLayout.OUT_H };
}

// Define a capa a partir de um frame do corte no tempo `atSeconds` (compõe e salva).
async function setCoverFromFrame(models, schema, clipId, atSeconds, rawPlan) {
  const { clip, video } = await loadClipWithVideo(models, clipId);
  requireSource(video);
  const plan = rawPlan ? style.normalizeStyle(rawPlan) : style.getEffectiveStyle(clip);

  const start = Math.max(0, Number(clip.startSeconds) || 0);
  const end = Number(clip.endSeconds) || (start + 1);
  const at = Math.min(Math.max(Number(atSeconds), start), end);
  if (!Number.isFinite(at)) throw new Error('Tempo da capa inválido');

  const buf = await renderComposedFrame(video.videoPath, at, plan);
  const dest = await clipStorage.coverFilePath(schema, clip.id);
  await fsp.writeFile(dest, buf);
  await clip.update({ coverPath: dest, coverUpdatedAt: new Date() });
  return clip;
}

// Define a capa a partir de um upload: re-encoda para JPG 1080x1920 (preenche cortando).
async function setCoverFromUpload(models, schema, clipId, uploadPath) {
  const { clip } = await loadClipWithVideo(models, clipId);
  if (!uploadPath || !fs.existsSync(uploadPath)) throw new Error('Arquivo da capa não recebido');
  const dest = await clipStorage.coverFilePath(schema, clip.id);
  try {
    await ffmpeg.runFfmpeg([
      '-i', uploadPath,
      '-vf', `scale=${videoLayout.OUT_W}:${videoLayout.OUT_H}:force_original_aspect_ratio=increase,crop=${videoLayout.OUT_W}:${videoLayout.OUT_H}`,
      '-frames:v', '1',
      '-q:v', '3',
      '-y', dest,
    ]);
  } finally {
    await fsp.unlink(uploadPath).catch(() => {});
  }
  await clip.update({ coverPath: dest, coverUpdatedAt: new Date() });
  return clip;
}

async function removeCover(models, schema, clipId) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  const dest = await clipStorage.coverFilePath(schema, clip.id);
  await clipStorage.removeClipFile(dest).catch(() => {});
  await clip.update({ coverPath: null, coverUpdatedAt: null });
  return clip;
}

module.exports = {
  suggestCovers,
  setCoverFromFrame,
  setCoverFromUpload,
  removeCover,
};
