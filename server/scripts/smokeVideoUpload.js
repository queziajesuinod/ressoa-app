/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// Isola os storages deste smoke em tmp dedicados (antes de qualquer require que leia a env).
const MEDIA_ROOT = path.join(os.tmpdir(), `ressoa-smoke-upload-${Date.now()}`);
process.env.AUDIO_STORAGE_PATH = path.join(MEDIA_ROOT, 'audios');
process.env.VIDEO_STORAGE_PATH = path.join(MEDIA_ROOT, 'videos');

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const ffmpeg = require('../services/ffmpegService');
const videoUploadService = require('../services/videoUploadService');
const youtubeVideoController = require('../controllers/youtubeVideoController');

// Valida a Fase 7 (upload de video avulso):
// (1) canal virtual "Uploads manuais" get-or-create, (2) upload salva video + extrai
// audio + mede duracao + cria transcript pending, (3) arquivos em disco namespaced por
// schema, (4) 2o upload reusa o mesmo canal, (5) removerVideo limpa a midia.
// Requer FFmpeg instalado. Roda: npm run smoke:video-upload

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

function mockRes() {
  const r = { statusCode: null, body: undefined };
  r.status = (code) => { r.statusCode = code; return r; };
  r.json = (body) => { r.body = body; return r; };
  r.send = () => { r.body = null; return r; };
  return r;
}

// Gera um mp4 minusculo COM trilha de audio (testsrc + sine) via ffmpeg.
function makeTestVideo(outPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
      '-shortest',
      '-pix_fmt', 'yuv420p',
      outPath,
    ];
    const proc = spawn(ffmpeg.getFfmpegBin(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg gerou video falhou: ${stderr.slice(-300)}`))));
  });
}

async function main() {
  if (!(await ffmpeg.isAvailable())) {
    throw new Error('FFmpeg nao disponivel — instale ou ajuste FFMPEG_PATH para rodar este smoke.');
  }
  await sequelize.authenticate();

  const schema = schemaForTenant(`upl_${Date.now()}`);
  await provisionTenantSchema(schema);
  const M = tenantModels(schema);

  fs.mkdirSync(MEDIA_ROOT, { recursive: true });

  // --- 1) upload: gera o video de teste e processa ---
  const srcPath = path.join(MEDIA_ROOT, 'origem.mp4');
  await makeTestVideo(srcPath);
  const fileObj = { path: srcPath, originalname: 'minha-defesa.mp4', size: fs.statSync(srcPath).size };

  const result = await videoUploadService.processVideoUpload(M, schema, fileObj, { title: 'Defesa de teste' });

  assert(result.channel && result.channel.channelId === videoUploadService.UPLOADS_CHANNEL_ID, 'canal virtual nao criado');
  assert(result.channel.channelName === 'Uploads manuais', 'nome do canal virtual errado');
  assert(result.video.videoId.startsWith('upload:'), `videoId sintetico errado: ${result.video.videoId}`);
  assert(result.video.title === 'Defesa de teste', 'titulo nao aplicado');
  assert(result.transcript && result.transcript.status === 'pending', 'transcript deveria ser pending');
  assert(!result.warning, `nao esperava warning: ${result.warning}`);
  console.log('[smoke] upload processado OK (canal virtual, videoId sintetico, transcript pending).');

  // --- 2) video em disco: videoPath + audioPath existem e namespaced por schema ---
  const vReload = await M.YoutubeVideo.findByPk(result.video.id);
  assert(vReload.videoPath && fs.existsSync(vReload.videoPath), 'videoPath nao gravou em disco');
  assert(vReload.audioPath && fs.existsSync(vReload.audioPath), 'audioPath (audio extraido) nao gravou em disco');
  assert(vReload.videoPath.includes(schema), 'video deveria estar namespaced pelo schema');
  assert(vReload.audioPath.includes(schema), 'audio deveria estar namespaced pelo schema');
  assert(!vReload.videoPath.includes(':') || /^[a-zA-Z]:\\/.test(vReload.videoPath), 'nome de arquivo nao deveria conter ":" (exceto drive do Windows)');
  assert(Number(vReload.durationSeconds) >= 1, `duracao deveria ser >= 1s, veio: ${vReload.durationSeconds}`);
  console.log(`[smoke] midia em disco OK (video + audio namespaced, duracao=${vReload.durationSeconds}s).`);

  // A origem foi movida (rename) para o storage — nao deve existir mais.
  assert(!fs.existsSync(srcPath), 'arquivo de origem deveria ter sido movido, nao copiado');

  // --- 3) 2o upload reusa o mesmo canal virtual ---
  const srcPath2 = path.join(MEDIA_ROOT, 'origem2.mp4');
  await makeTestVideo(srcPath2);
  const result2 = await videoUploadService.processVideoUpload(
    M, schema, { path: srcPath2, originalname: 'outro.mp4', size: fs.statSync(srcPath2).size }, {}
  );
  assert(result2.channel.id === result.channel.id, '2o upload deveria reusar o mesmo canal virtual');
  const channelCount = await M.YoutubeChannel.count({ where: { channelId: videoUploadService.UPLOADS_CHANNEL_ID } });
  assert(channelCount === 1, `deveria haver 1 canal de uploads, ha ${channelCount}`);
  assert(result2.video.title === 'outro.mp4', 'titulo default deveria vir do nome do arquivo');
  console.log('[smoke] get-or-create do canal virtual OK (2 uploads, 1 canal).');

  // --- 4) removerVideo limpa a midia em disco ---
  const videoPath1 = vReload.videoPath;
  const audioPath1 = vReload.audioPath;
  const delRes = mockRes();
  await youtubeVideoController.removerVideo({ models: M, params: { id: result.video.id } }, delRes);
  assert(delRes.statusCode === 204, `remover deveria retornar 204, veio ${delRes.statusCode}`);
  assert(!fs.existsSync(videoPath1), 'video em disco deveria ter sido removido');
  assert(!fs.existsSync(audioPath1), 'audio em disco deveria ter sido removido');
  const stillThere = await M.YoutubeVideo.findByPk(result.video.id);
  assert(!stillThere, 'row do video deveria ter sido removido');
  console.log('[smoke] removerVideo limpa midia em disco OK.');

  // Limpeza
  await dropTenantSchema(schema);
  fs.rmSync(MEDIA_ROOT, { recursive: true, force: true });
  console.log('[smoke] schema e arquivos temporarios removidos.');

  console.log('\n✅ Fase 7 OK: upload de video avulso (canal virtual + extracao de audio via FFmpeg + transcript pending).');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke video-upload falhou:', err.message);
  process.exit(1);
});
