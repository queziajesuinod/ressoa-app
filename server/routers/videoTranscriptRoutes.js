const { Router } = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const multer = require('multer');
const controller = require('../controllers/videoTranscriptController');

// Rotas AUTENTICADAS de transcricao. Montado com autenticado + tenantContext
// (index.js), entao todo handler tem req.models + req.tenantSchema.
const router = Router();

// Tmp de upload no mesmo volume do destino final -> saveAudio usa rename() (move
// instantaneo) em vez de copiar entre filesystems.
const audioRoot = process.env.AUDIO_STORAGE_PATH || path.join(os.tmpdir(), 'ressoa-audios');
const audioTmpDir = path.join(audioRoot, '.uploads-tmp');
fs.mkdirSync(audioTmpDir, { recursive: true });

const upload = multer({
  dest: audioTmpDir,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /audio\/(mpeg|mp3|mp4|m4a|wav|ogg|opus|aac|flac|webm)|application\/octet-stream/;
    if (allowed.test(file.mimetype)) return cb(null, true);
    return cb(new Error(`Tipo de arquivo nao suportado: ${file.mimetype}`));
  },
});

// Upload de VIDEO avulso (Fase 7). Tmp no mesmo volume do storage de video -> o
// videoStorageService usa rename() (move instantaneo) em vez de copiar entre filesystems.
const videoRoot = process.env.VIDEO_STORAGE_PATH || path.join(os.tmpdir(), 'ressoa-videos');
const videoTmpDir = path.join(videoRoot, '.uploads-tmp');
fs.mkdirSync(videoTmpDir, { recursive: true });

const uploadVideoMulter = multer({
  dest: videoTmpDir,
  limits: { fileSize: Number(process.env.VIDEO_UPLOAD_MAX_BYTES) || 4 * 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /video\/(mp4|quicktime|webm|x-matroska|x-msvideo|mpeg|x-m4v)|application\/octet-stream/;
    if (allowed.test(file.mimetype)) return cb(null, true);
    return cb(new Error(`Tipo de arquivo nao suportado: ${file.mimetype}`));
  },
});

// --- Configuracoes de analise do contrato (Fase 8) ---
router.get('/video-settings', controller.buscarVideoSettings);
router.put('/video-settings', controller.atualizarVideoSettings);

// --- Worker de transcricao (antes de /:id para nao cair no param) ---
router.get('/transcripts/worker/status', controller.statusWorker);
router.post('/transcripts/worker/run', controller.rodarWorkerAgora);

// --- Transcricoes (rotas mais especificas antes de /:id) ---
router.get('/transcripts', controller.listar);
router.get('/transcripts/speakers', controller.listarSpeakers);
router.get('/transcripts/progress', controller.buscarProgressoBatch);
router.get('/transcripts/:id', controller.buscarPorId);
router.get('/transcripts/:id/export', controller.exportarTranscricao);
router.get('/transcripts/:id/progress', controller.buscarProgresso);
router.put('/transcripts/:id', controller.atualizar);
router.delete('/transcripts/:id', controller.remover);
router.post('/transcripts/:id/cancel', controller.cancelar);
router.post('/transcripts/:id/regenerate-summary', controller.regerarResumo);

// --- Upload de video avulso (antes de /videos/:videoId para nao cair no param) ---
router.post('/videos/upload', uploadVideoMulter.single('video'), controller.uploadVideo);
// --- Importar video por URL (YouTube etc.): o yt-dlp baixa no servidor ---
router.post('/videos/from-url', controller.importVideoFromUrl);

// --- Acoes por VIDEO (videoId = PK uuid do YoutubeVideo) ---
router.post('/videos/:videoId/audio', upload.single('audio'), controller.uploadAudio);
router.get('/videos/:videoId/audio', controller.baixarAudio);
router.post('/videos/:videoId/transcribe', controller.transcribeUploadedAudio);
router.post('/videos/:videoId/transcript/enqueue', controller.enfileirar);
router.post('/videos/:videoId/transcript/reactivate', controller.reativarTranscricao);
router.put('/videos/:videoId/analysis-instructions', controller.atualizarInstrucoesVideo);

module.exports = router;
