/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MEDIA_ROOT = path.join(os.tmpdir(), `ressoa-smoke-render-${Date.now()}`);
process.env.VIDEO_STORAGE_PATH = path.join(MEDIA_ROOT, 'videos');
process.env.CLIP_STORAGE_PATH = path.join(MEDIA_ROOT, 'clips');

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const ffmpeg = require('../services/ffmpegService');
const ass = require('../services/videoAssService');
const renderService = require('../services/videoClipRenderService');
const videoClipService = require('../services/videoClipService');

// Valida a Fase 11 (render do Reels): (1) buildAss gera eventos a partir dos segments;
// (2) renderClip corta+compoe 9:16+queima legenda -> MP4 1080x1920, status 'rendered',
// filePath/fileSizeBytes/progress 100; (3) guards; (4) removeClip apaga o MP4.
// Requer FFmpeg (libx264). Roda: npm run smoke:clip-render

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

function makeTestVideo(outPath, seconds) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=640x360:rate=15`,
      '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
      '-shortest', '-pix_fmt', 'yuv420p', outPath,
    ];
    const proc = spawn(ffmpeg.getFfmpegBin(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg falhou: ${stderr.slice(-300)}`))));
  });
}

function probeDims(file) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file];
    const proc = spawn(ffmpeg.getFfprobeBin(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    proc.stdout.on('data', (c) => { out += c.toString(); });
    proc.on('error', reject);
    proc.on('close', () => resolve(out.trim()));
  });
}

async function main() {
  if (!(await ffmpeg.isAvailable())) throw new Error('FFmpeg indisponível — necessário para este smoke.');
  await sequelize.authenticate();
  const schema = schemaForTenant(`rnd_${Date.now()}`);
  await provisionTenantSchema(schema);
  const M = tenantModels(schema);
  fs.mkdirSync(MEDIA_ROOT, { recursive: true });

  // --- 1) buildAss ---
  const segs = [
    { start: 0, end: 1.5, text: 'ola mundo' },
    { start: 1.5, end: 3, text: 'segunda linha' },
  ];
  const built = ass.buildAss(segs, { layout: 'empilhado', caption: { animation: 'fade' } }, 0, 3, 'fallback');
  assert(built.hasEvents, 'buildAss deveria ter eventos');
  assert(built.content.includes('PlayResX: 1080') && built.content.includes('PlayResY: 1920'), 'ass sem resolução do canvas');
  assert((built.content.match(/^Dialogue:/gm) || []).length >= 1, 'ass deveria ter diálogos');

  // maxLines respeitado por bloco (segmento longo -> vários blocos curtos).
  const longSeg = [{ start: 0, end: 6, text: 'uma legenda bem longa que precisa aparecer em blocos curtos sincronizados no tempo' }];
  const w2 = ass.buildAss(longSeg, { caption: { maxLines: 2 } }, 0, 6, '');
  const dlgs2 = w2.content.match(/^Dialogue:.*$/gm) || [];
  assert(dlgs2.length >= 1, 'deveria haver blocos');
  assert(dlgs2.every((d) => (d.match(/\\N/g) || []).length <= 1), 'maxLines=2: nenhum bloco pode ter mais de 1 quebra');
  const w1 = ass.buildAss(longSeg, { caption: { maxLines: 1 } }, 0, 6, '');
  const dlgs1 = w1.content.match(/^Dialogue:.*$/gm) || [];
  assert(dlgs1.every((d) => !d.includes('\\N')), 'maxLines=1: nenhum bloco pode quebrar linha');

  // SINCRONISMO REAL: com words (timestamps absolutos), o tempo do evento segue a fala.
  const wordsArr = [{ word: 'ola', start: 10, end: 10.5 }, { word: 'mundo', start: 11.2, end: 11.9 }];
  const wass = ass.buildAss([], { caption: { animation: 'nenhuma' } }, 10, 13, '', wordsArr);
  const wdlg = (wass.content.match(/^Dialogue:.*$/m) || [''])[0];
  assert(/^Dialogue: 0,0:00:00\.0/.test(wdlg), `evento deveria começar em ~0 (palavra em t=10, janela 10), veio: ${wdlg}`);
  assert(/ola/.test(wass.content) && /mundo/.test(wass.content), 'legenda deveria conter as palavras');
  console.log('[smoke] buildAss OK (blocos curtos, maxLines por bloco, sync REAL por palavra).');

  // seed video real + transcript + clip approved
  const channel = M.YoutubeChannel.build({
    ownerName: 'D', channelId: 'UC_R', channelName: 'C', uploadsPlaylistId: 'UU_R'
  });
  channel.setRefreshToken('fake');
  await channel.save();
  const vidFile = path.join(process.env.VIDEO_STORAGE_PATH, 'src.mp4');
  fs.mkdirSync(path.dirname(vidFile), { recursive: true });
  await makeTestVideo(vidFile, 4);
  const video = await M.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_rnd', title: 'Aula de teste', durationSeconds: 4, videoPath: vidFile,
  });
  await M.VideoTranscript.create({
    youtubeVideoId: video.id,
    status: 'done',
    language: 'pt',
    transcript: 't',
    segments: [{ start: 0, end: 1.5, text: 'primeira' }, { start: 1.5, end: 3, text: 'segunda' }],
  });
  const clip = await M.VideoClip.create({
    youtubeVideoId: video.id,
    position: 0,
    startSeconds: 0,
    endSeconds: 3,
    title: 'Reel 1',
    caption: 'frase',
    status: 'approved',
    stylePlan: { layout: 'empilhado', caption: { fontSize: 72, color: '#FFFFFF', animation: 'fade' } },
  });

  // --- 2) renderClip -> MP4 9:16 ---
  const progresses = [];
  const rendered = await renderService.renderClip(M, schema, clip.id, { onProgress: (p) => progresses.push(p) });
  assert(rendered.status === 'rendered', `status deveria ser rendered, veio ${rendered.status}`);
  assert(rendered.filePath && fs.existsSync(rendered.filePath), 'MP4 renderizado não existe em disco');
  assert(Number(rendered.fileSizeBytes) > 0, 'fileSizeBytes deveria ser > 0');
  assert(Number(rendered.renderProgress) === 100, 'renderProgress deveria ser 100');
  assert(rendered.filePath.includes(schema), 'arquivo deveria estar namespaced pelo schema');
  const dims = await probeDims(rendered.filePath);
  assert(dims === '1080,1920', `dimensões deveriam ser 1080x1920, veio "${dims}"`);
  console.log(`[smoke] renderClip OK (MP4 ${dims}, ${Math.round(rendered.fileSizeBytes / 1024)}KB, progresso ${progresses.length} update(s)).`);

  // --- 3) guards ---
  const clipSug = await M.VideoClip.create({
    youtubeVideoId: video.id, position: 1, startSeconds: 0, endSeconds: 2, status: 'suggested'
  });
  let threw = false;
  try { await renderService.renderClip(M, schema, clipSug.id, {}); } catch (_) { threw = true; }
  assert(threw, 'render deveria falhar em clip não aprovado');

  const video2 = await M.YoutubeVideo.create({ youtubeChannelId: channel.id, videoId: 'vid_novid2', title: 'sem arquivo' });
  const clip2 = await M.VideoClip.create({
    youtubeVideoId: video2.id, position: 0, startSeconds: 0, endSeconds: 2, status: 'approved'
  });
  let threw2 = false;
  try { await renderService.renderClip(M, schema, clip2.id, {}); } catch (_) { threw2 = true; }
  assert(threw2, 'render deveria falhar sem arquivo de vídeo-fonte');
  const clip2Reload = await M.VideoClip.findByPk(clip2.id);
  assert(clip2Reload.status === 'failed', 'render sem fonte deveria marcar failed');
  console.log('[smoke] guards OK (não aprovado / sem vídeo-fonte).');

  // --- 4) removeClip apaga o MP4 ---
  const renderedPath = rendered.filePath;
  await videoClipService.removeClip(M, schema, clip.id);
  assert(!fs.existsSync(renderedPath), 'removeClip deveria apagar o MP4 renderizado');
  console.log('[smoke] removeClip limpa o MP4 do disco OK.');

  await dropTenantSchema(schema);
  fs.rmSync(MEDIA_ROOT, { recursive: true, force: true });
  console.log('[smoke] schema e temporarios removidos.');
  console.log('\n✅ Fase 11 OK: render do Reels (legenda .ass + layout 9:16 -> MP4 1080x1920), guards e limpeza.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke clip-render falhou:', err.message);
  process.exit(1);
});
