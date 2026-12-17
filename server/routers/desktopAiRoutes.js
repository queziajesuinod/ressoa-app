const fs = require('fs/promises');
const os = require('os');
const express = require('express');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { getLicenseService, getLicenseRepository, LicenseError } = require('../licensing');
const { createDesktopAiService, AiInputError } = require('../desktop/aiService');
const { StudyInputError } = require('../desktop/captionStudy');
const { PieceInputError } = require('../desktop/pieceDirector');

// Ressoa Desktop (Fase 2b): IA para o app — transcrição e sugestão de cortes.
// Autenticação = licença assinada do computador (Authorization: Ressoa <licença>) +
// X-Ressoa-Machine. A licença é conferida A CADA pedido (bloqueio vale na hora).
// Montar ANTES de /api/desktop (o router de licença tem parser de 16 KB).

const router = express.Router();
const HOUR = 60 * 60 * 1000;
const MAX_AUDIO_BYTES = 200 * 1024 * 1024; // ~3 h de áudio mono comprimido

let aiService = null;
function getAiService() {
  if (aiService) return aiService;
  /* eslint-disable global-require */
  const transcription = require('../services/transcription');
  const llmJson = require('../services/llmJsonService');
  const { createViralSelector } = require('../desktop/viralSelector');
  const { createCaptionStudy } = require('../desktop/captionStudy');
  const { detectInformative } = require('../desktop/informativeDetector');
  const { createPieceDirector } = require('../desktop/pieceDirector');
  /* eslint-enable global-require */
  const repo = getLicenseRepository();
  aiService = createDesktopAiService({
    transcribe: (audioPath, opts) => transcription.transcribeAudioFile(audioPath, opts),
    // Método corte-viral: gancho → desenvolvimento → fechamento, reprovações e ranking.
    suggestClips: createViralSelector(llmJson),
    recordUsage: (row) => repo.recordUsage(row),
    transcriptionProvider: `${transcription.getEngine()}:${process.env.WHISPER_API_PROVIDER || 'groq'}`,
    detectInformative: (segments) => detectInformative(segments, llmJson),
    studyCaptions: createCaptionStudy(llmJson),
    directPieces: createPieceDirector(llmJson),
  });
  return aiService;
}

const limiter = (limit) => rateLimit({
  windowMs: HOUR,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Muitos pedidos de IA em pouco tempo. Aguarde um pouco e tente de novo.', code: 'rate_limited' },
});

async function requireLicense(req, res, next) {
  try {
    const header = String(req.headers.authorization || '');
    const license = header.startsWith('Ressoa ') ? header.slice('Ressoa '.length).trim() : '';
    req.ressoaAuth = await getLicenseService().authorize({ license, machineId: String(req.headers['x-ressoa-machine'] || '') });
    next();
  } catch (err) {
    next(err);
  }
}

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 4 },
  fileFilter: (req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || file.mimetype === 'application/octet-stream'),
});

router.post('/transcribe', limiter(30), requireLicense, upload.single('audio'), async (req, res, next) => {
  const audioPath = req.file && req.file.path;
  try {
    if (!audioPath) throw new AiInputError('Envie o áudio do vídeo no campo "audio".');
    const result = await getAiService().transcribeAudio({
      auth: req.ressoaAuth,
      audioPath,
      languageHint: String((req.body && req.body.languageHint) || 'pt'),
    });
    res.json(result);
  } catch (err) {
    next(err);
  } finally {
    if (audioPath) fs.rm(audioPath, { force: true }).catch(() => {});
  }
});

router.post('/suggest-clips', limiter(60), express.json({ limit: '8mb' }), requireLicense, async (req, res, next) => {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await getAiService().suggest({
      auth: req.ressoaAuth,
      segments: b.segments,
      title: b.title,
      durationSeconds: b.durationSeconds,
      videoType: b.videoType,
      count: b.count,
      existing: b.existing,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Fase 5c: estudo de referências de legenda (quadros em base64 — até 8 imagens de 1,5 MB).
router.post('/study-captions', limiter(20), express.json({ limit: '14mb' }), requireLicense, async (req, res, next) => {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await getAiService().study({
      auth: req.ressoaAuth, images: b.images, notes: b.notes, fonts: b.fonts, base: b.base,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Fase 8: direção de animações (fala do corte + roteiro + peças da biblioteca da pessoa).
router.post('/direct-pieces', limiter(60), express.json({ limit: '2mb' }), requireLicense, async (req, res, next) => {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(await getAiService().direct({
      auth: req.ressoaAuth, words: b.words, brief: b.brief, density: b.density, max: b.max, pieces: b.pieces,
    }));
  } catch (err) {
    next(err);
  }
});

// Erros: os conhecidos com a mensagem para a pessoa; os internos só no log.
router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof LicenseError || err instanceof AiInputError || err instanceof StudyInputError || err instanceof PieceInputError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'Áudio grande demais.' : 'Envio inválido.', code: 'bad_request' });
    return;
  }
  if (err && (err.type === 'entity.too.large' || err.type === 'entity.parse.failed')) {
    res.status(err.status || 400).json({ error: 'Requisição inválida.', code: 'bad_request' });
    return;
  }
  console.error('[desktop-ai]', err);
  res.status(502).json({ error: 'A IA não respondeu agora. Tente de novo em instantes.', code: 'ai_error' });
});

module.exports = router;
