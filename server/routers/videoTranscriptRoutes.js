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

// --- Worker de transcricao (antes de /:id para nao cair no param) ---
router.get('/transcripts/worker/status', controller.statusWorker);
router.post('/transcripts/worker/run', controller.rodarWorkerAgora);

// --- Transcricoes (rotas mais especificas antes de /:id) ---
router.get('/transcripts', controller.listar);
router.get('/transcripts/speakers', controller.listarSpeakers);
router.get('/transcripts/progress', controller.buscarProgressoBatch);
router.get('/transcripts/:id', controller.buscarPorId);
router.get('/transcripts/:id/progress', controller.buscarProgresso);
router.put('/transcripts/:id', controller.atualizar);
router.delete('/transcripts/:id', controller.remover);
router.post('/transcripts/:id/cancel', controller.cancelar);
router.post('/transcripts/:id/regenerate-summary', controller.regerarResumo);

// --- Acoes por VIDEO (videoId = PK uuid do YoutubeVideo) ---
router.post('/videos/:videoId/audio', upload.single('audio'), controller.uploadAudio);
router.get('/videos/:videoId/audio', controller.baixarAudio);
router.post('/videos/:videoId/transcribe', controller.transcribeUploadedAudio);
router.post('/videos/:videoId/transcript/enqueue', controller.enfileirar);
router.post('/videos/:videoId/transcript/reactivate', controller.reativarTranscricao);

module.exports = router;
