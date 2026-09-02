/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MEDIA_ROOT = path.join(os.tmpdir(), `ressoa-smoke-style-${Date.now()}`);
process.env.VIDEO_STORAGE_PATH = path.join(MEDIA_ROOT, 'videos');

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const ffmpeg = require('../services/ffmpegService');
const style = require('../services/videoClipStyleService');
const layout = require('../services/videoLayoutService');
const preview = require('../services/videoClipPreviewService');
const faceService = require('../services/faceDetectionService');
const llmJson = require('../services/llmJsonService');
const clipController = require('../controllers/videoClipController');

// Valida a Fase 10 (estilo/Reels): (1) normalizeStyle sanitiza plano cru; (2) buildLayoutFilter
// gera filtergraph por layout; (3) setStyle persiste no stylePlan; (4) suggestStyle (IA mock);
// (5) preview compoe um frame real 9:16 (FFmpeg) e retorna PNG base64; (6) endpoints.
// Requer FFmpeg. Roda: npm run smoke:clip-style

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

function makeTestVideo(outPath, seconds = 2) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=640x360:rate=10`,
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

// --- Mock IA para suggestStyle ---
llmJson.hasConfiguredProvider = () => true;
llmJson.generateJson = async () => ({
  parsed: {
    layout: 'empilhado',
    fontFamily: 'Anton',
    fontSize: 88,
    color: '#FFEE00',
    weight: 'bold',
    position: 'inferior',
    uppercase: true,
    animation: 'palavra',
    backgroundEnabled: true,
    backgroundColor: '#101010',
    backgroundOpacity: 0.7,
  },
  provider: 'stub',
  model: 'stub',
});

async function main() {
  if (!(await ffmpeg.isAvailable())) throw new Error('FFmpeg indisponível — necessário para este smoke.');
  await sequelize.authenticate();
  const schema = schemaForTenant(`sty_${Date.now()}`);
  await provisionTenantSchema(schema);
  const M = tenantModels(schema);
  fs.mkdirSync(MEDIA_ROOT, { recursive: true });

  // --- 1) normalizeStyle: sanitiza plano cru ---
  const norm = style.normalizeStyle({
    layout: 'inexistente',
    caption: {
      fontFamily: '  Bebas  ', fontSize: 999, color: 'nao-hex', position: 'meio', animation: 'flip', background: { enabled: 'sim', color: '#ABCDEF', opacity: 5 },
    },
    speakerCrop: {
      x: 0.9, y: 0.9, w: 0.5, h: 0.5
    },
  });
  assert(norm.layout === 'cheio', 'layout inválido deveria cair no default');
  assert(norm.caption.fontSize === 160, `fontSize deveria clampar em 160, veio ${norm.caption.fontSize}`);
  assert(norm.caption.color === '#FFFFFF', 'cor inválida deveria virar default');
  assert(norm.caption.position === 'inferior', 'posição inválida deveria virar default');
  assert(norm.caption.background.opacity === 1, 'opacidade deveria clampar em 1');
  assert(norm.caption.background.color === '#ABCDEF', 'cor de fundo válida deveria ser mantida');
  assert(norm.speakerCrop && norm.speakerCrop.w <= 1 - norm.speakerCrop.x + 1e-9, 'crop deveria ser ajustado p/ não estourar a borda');
  assert(norm.caption.maxLines === 2, `maxLines default deveria ser 2, veio ${norm.caption.maxLines}`);
  const normLines = style.normalizeStyle({ caption: { maxLines: 9, maxCharsPerLine: 25 } });
  assert(normLines.caption.maxLines === 4 && normLines.caption.maxCharsPerLine === 25, 'maxLines deveria clampar em 4 e manter maxCharsPerLine');
  console.log('[smoke] normalizeStyle OK (inclui linhas da legenda).');

  // --- 2) buildLayoutFilter por layout ---
  const fCheio = layout.buildLayoutFilter({ layout: 'cheio' });
  assert(fCheio.filter.includes('[v]') && fCheio.width === 1080 && fCheio.height === 1920, 'filtro cheio inválido');
  const fEmp = layout.buildLayoutFilter({ layout: 'empilhado' });
  assert(fEmp.filter.includes('vstack') && fEmp.filter.includes('crop='), 'filtro empilhado deveria empilhar+cropar');
  const fFoco = layout.buildLayoutFilter({
    layout: 'foco-orador',
    speakerCrop: {
      x: 0.6, y: 0.6, w: 0.4, h: 0.4
    }
  });
  assert(fFoco.filter.includes('crop=iw*0.4'), 'filtro foco-orador deveria usar o crop do orador');
  const fSlide = layout.buildLayoutFilter({ layout: 'slide' });
  assert(fSlide.filter.includes('pad=') && fSlide.filter.includes('[v]'), 'filtro slide deveria encaixar com tarja (pad)');
  console.log('[smoke] buildLayoutFilter OK (cheio/slide/empilhado/foco-orador).');

  // seed canal + video (com arquivo real) + clip
  const channel = M.YoutubeChannel.build({
    ownerName: 'D', channelId: 'UC_S', channelName: 'C', uploadsPlaylistId: 'UU_S'
  });
  channel.setRefreshToken('fake');
  await channel.save();
  const vidFile = path.join(process.env.VIDEO_STORAGE_PATH, 'clip-src.mp4');
  fs.mkdirSync(path.dirname(vidFile), { recursive: true });
  await makeTestVideo(vidFile, 2);
  const video = await M.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_sty', title: 'Aula X', durationSeconds: 2, videoPath: vidFile,
  });
  const clip = await M.VideoClip.create({
    youtubeVideoId: video.id, position: 0, startSeconds: 0, endSeconds: 2, title: 'Recorte 1', caption: 'frase de destaque', status: 'suggested',
  });

  // --- 3) setStyle persiste plano normalizado ---
  await style.setStyle(M, clip.id, { layout: 'empilhado', caption: { fontSize: 70, color: '#FF0000' } });
  const clipReload = await M.VideoClip.findByPk(clip.id);
  assert(clipReload.stylePlan && clipReload.stylePlan.layout === 'empilhado', 'stylePlan não persistiu layout');
  assert(clipReload.stylePlan.caption.fontSize === 70 && clipReload.stylePlan.caption.color === '#FF0000', 'stylePlan não persistiu caption');
  console.log('[smoke] setStyle OK (persist stylePlan normalizado).');

  // --- 4) suggestStyle via IA (mock) ---
  const suggested = await style.suggestStyle(M, clip.id);
  assert(suggested.layout === 'empilhado' && suggested.caption.uppercase === true && suggested.caption.color === '#FFEE00', 'suggestStyle não mapeou a resposta da IA');
  console.log('[smoke] suggestStyle OK (IA -> plano normalizado).');

  // --- 5) preview compoe frame 9:16 real ---
  const prev = await preview.generatePreview(M, clip.id, { layout: 'empilhado' });
  assert(typeof prev.image === 'string' && prev.image.startsWith('data:image/png;base64,'), 'preview deveria retornar PNG base64');
  assert(prev.image.length > 2000, 'imagem da prévia parece vazia');
  assert(prev.width === 1080 && prev.height === 1920, 'dimensões da prévia erradas');
  console.log(`[smoke] preview OK (PNG 9:16 @ ${prev.atSeconds}s, ${Math.round(prev.image.length / 1024)}KB base64).`);

  // --- 5b) prévia EM VÍDEO (baixa resolução) ---
  const prevVid = await preview.generatePreviewClip(M, schema, clip.id, { layout: 'empilhado' });
  assert(prevVid.path && fs.existsSync(prevVid.path), 'prévia em vídeo não gerou arquivo');
  assert(Number(prevVid.durationSeconds) >= 1, 'duração da prévia em vídeo inválida');
  console.log(`[smoke] preview em vídeo OK (${Math.round(fs.statSync(prevVid.path).size / 1024)}KB, ${prevVid.durationSeconds}s).`);

  // --- 5c) frame cru do vídeo-fonte (editor de arrastar) ---
  const src = await preview.generateSourceFrame(M, clip.id);
  assert(typeof src.image === 'string' && src.image.startsWith('data:image/jpeg;base64,'), 'source-frame deveria retornar JPEG base64');
  assert(src.image.length > 1000, 'frame-fonte parece vazio');
  console.log('[smoke] source-frame OK (JPEG base64 do vídeo-fonte).');

  // --- 5d) waveform + filtro de áudio (editor) ---
  const wave = await preview.generateWaveform(M, clip.id);
  assert(typeof wave.image === 'string' && wave.image.startsWith('data:image/png;base64,') && wave.image.length > 1000, 'waveform deveria retornar PNG base64');
  assert(style.audioFilter({ audio: { enhance: true } }), 'audioFilter deveria retornar filtro quando enhance=true');
  assert(style.audioFilter({ audio: { enhance: false } }) === null, 'audioFilter deveria ser null quando enhance=false');
  console.log('[smoke] waveform + audioFilter OK.');

  // --- 5e) detecção de rosto: math do crop (pura) + degradação sem opencv ---
  const spk = faceService.faceBoxToSpeakerCrop({
    x: 0.7, y: 0.3, w: 0.1, h: 0.15
  });
  assert(spk.w > 0.1 && spk.h > 0.15, 'crop do orador deveria enquadrar mais que só o rosto');
  assert(spk.x >= 0 && spk.y >= 0 && spk.x + spk.w <= 1.0001 && spk.y + spk.h <= 1.0001, 'crop não deve estourar a borda');
  let faceErr = '';
  try { await faceService.detectSpeakerCrop(M, clip.id); } catch (e) { faceErr = e.message; }
  // Sem opencv/python compatível a detecção falha com mensagem clara (não quebra).
  assert(!faceErr || /opencv|python|rosto|detec/i.test(faceErr), `erro de detecção deveria ser claro, veio: ${faceErr}`);
  console.log(`[smoke] face: crop math OK; detecção degrada com clareza (${faceErr ? faceErr.slice(0, 40) : 'ok/instalado'}).`);

  // preview sem arquivo de vídeo -> erro claro
  const video2 = await M.YoutubeVideo.create({ youtubeChannelId: channel.id, videoId: 'vid_novid', title: 'Sem arquivo' });
  const clip2 = await M.VideoClip.create({
    youtubeVideoId: video2.id, position: 0, startSeconds: 0, endSeconds: 5, status: 'suggested'
  });
  let threw = false;
  try { await preview.generatePreview(M, clip2.id, null); } catch (_) { threw = true; }
  assert(threw, 'preview deveria falhar sem arquivo de vídeo');
  console.log('[smoke] preview sem vídeo -> erro claro OK.');

  // --- 6) endpoints ---
  const styleRes = mockRes();
  await clipController.definirEstilo({ models: M, params: { clipId: clip.id }, body: { plan: { layout: 'cheio' } } }, styleRes);
  assert(styleRes.statusCode === 200 && styleRes.body.stylePlan.layout === 'cheio', 'PUT style falhou');

  const sugRes = mockRes();
  await clipController.sugerirEstilo({ models: M, params: { clipId: clip.id } }, sugRes);
  assert(sugRes.statusCode === 200 && sugRes.body.plan && sugRes.body.plan.layout === 'empilhado', 'POST style/suggest falhou');

  const prevRes = mockRes();
  await clipController.previewFrames({ models: M, params: { clipId: clip.id }, body: { plan: { layout: 'foco-orador' } } }, prevRes);
  assert(prevRes.statusCode === 200 && prevRes.body.image.startsWith('data:image/png'), 'POST preview-frames falhou');
  console.log('[smoke] endpoints (style/suggest/preview) OK.');

  await dropTenantSchema(schema);
  fs.rmSync(MEDIA_ROOT, { recursive: true, force: true });
  console.log('[smoke] schema e temporarios removidos.');
  console.log('\n✅ Fase 10 OK: estilo/Reels (normalize, layout filter, persist stylePlan, suggest IA, preview 9:16, endpoints).');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke clip-style falhou:', err.message);
  process.exit(1);
});
