const { Router } = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const multer = require('multer');
const controller = require('../controllers/videoClipController');

// Upload de CAPA do recorte (imagem). Tmp genérico; o service re-encoda p/ JPG 9:16.
const coverTmpDir = path.join(os.tmpdir(), 'ressoa-covers-tmp');
fs.mkdirSync(coverTmpDir, { recursive: true });
const uploadCover = multer({
  dest: coverTmpDir,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /image\/(jpeg|jpg|png|webp|avif|gif)|application\/octet-stream/;
    if (allowed.test(file.mimetype)) return cb(null, true);
    return cb(new Error(`Tipo de imagem não suportado: ${file.mimetype}`));
  },
});

// Rotas AUTENTICADAS de RECORTES (Fase 9). Montado com autenticado + tenantContext
// (index.js), entao todo handler tem req.models + req.tenantSchema.
// Render/estilo/publicacao (Fases 10/11) entram depois nas rotas /clips/:clipId/...
const router = Router();

// --- Galeria de TODOS os recortes do contrato (filtra por ?status=) ---
router.get('/clips', controller.listarTodos);

// --- Acoes por VIDEO (videoId = PK uuid do YoutubeVideo) ---
router.get('/videos/:videoId/clips', controller.listar);
router.post('/videos/:videoId/clips', controller.criar);
router.post('/videos/:videoId/clips/suggest', controller.sugerir);
router.post('/videos/:videoId/clips/request', controller.solicitar);

// --- Produção em 1 clique (Fase 21): analisa + recorta + estiliza + aprova + (render) ---
router.post('/videos/:videoId/auto-produce', controller.autoProduzir);
router.get('/videos/:videoId/auto-produce', controller.autoProduzirStatus);

// --- Acoes por RECORTE (clipId = PK uuid do VideoClip) ---
router.get('/clips/:clipId', controller.buscar);
router.get('/clips/:clipId/transcript', controller.transcript);
router.put('/clips/:clipId/transcript/segment', controller.corrigirTranscricao);
router.get('/clips/:clipId/subtitles.srt', controller.exportarSrt);
router.put('/clips/:clipId', controller.atualizar);
router.post('/clips/:clipId/approve', controller.aprovar);
router.post('/clips/:clipId/discard', controller.descartar);
router.delete('/clips/:clipId', controller.remover);

// --- Estilo / Reels (Fase 10) ---
router.post('/clips/:clipId/style/suggest', controller.sugerirEstilo);
router.get('/clips/:clipId/highlight-suggestions', controller.sugerirDestaques);
router.put('/clips/:clipId/style', controller.definirEstilo);
router.post('/clips/:clipId/preview-frames', controller.previewFrames);
router.post('/clips/:clipId/preview-video', controller.previewVideo);
router.get('/clips/:clipId/preview-video/progress', controller.previewVideoProgress);
router.get('/clips/:clipId/preview-video/file', controller.previewVideoFile);
router.post('/clips/:clipId/source-frame', controller.sourceFrame);
router.post('/clips/:clipId/detect-speaker', controller.detectSpeaker);
router.get('/clips/:clipId/source-file', controller.sourceVideoFile);
router.post('/clips/:clipId/waveform', controller.waveform);
router.post('/clips/:clipId/duplicate', controller.duplicar);

// --- Edição dinâmica da legenda / timeline (Fase 19) ---
router.post('/clips/:clipId/caption-plan/suggest', controller.sugerirEdicao);
router.put('/clips/:clipId/caption-plan', controller.definirEdicao);

// --- Palavras de destaque (kinetic emphasis) — Fase 20 ---
router.post('/clips/:clipId/emphasis/suggest', controller.sugerirDestaquesPalavras);
router.post('/clips/:clipId/emphasis/voice', controller.sugerirEnfaseVoz);
router.put('/clips/:clipId/emphasis', controller.definirDestaquesPalavras);
router.post('/clips/:clipId/emphasis/anchor', controller.recalcularAncora);

// --- Motion graphics (Remotion) — Fase 22 ---
router.post('/clips/:clipId/motion/suggest', controller.sugerirMotion);
router.put('/clips/:clipId/motion', controller.definirMotion);
router.post('/clips/:clipId/verses/suggest', controller.sugerirVersiculos);

// --- Capa do Reels (Fase 17) ---
router.post('/clips/:clipId/cover/suggest', controller.sugerirCapas);
router.post('/clips/:clipId/cover/frame', controller.definirCapaFrame);
router.post('/clips/:clipId/cover/upload', uploadCover.single('cover'), controller.enviarCapa);
router.get('/clips/:clipId/cover', controller.capaArquivo);
router.delete('/clips/:clipId/cover', controller.removerCapa);

// --- Render / Download (Fase 11) ---
router.post('/clips/:clipId/render', controller.renderizar);
router.post('/clips/:clipId/render/cancel', controller.cancelarRender);
router.get('/clips/:clipId/file', controller.baixarArquivo);

module.exports = router;
