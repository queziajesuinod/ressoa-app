const { Router } = require('express');
const express = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const multer = require('multer');
const controller = require('../controllers/youtubeHelperController');
const helperAuth = require('../middlewares/helperAuth');

// Rotas do HELPER: auth propria (token->contrato via helperAuth), sem JWT.
const router = Router();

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

router.use(helperAuth);

router.get('/channels', express.json(), controller.listarChannelsComPendencias);
router.get('/pending-audios', express.json(), controller.listarVideosPendentes);
router.post('/videos/:videoId/audio', upload.single('audio'), controller.uploadAudioHelper);

module.exports = router;
