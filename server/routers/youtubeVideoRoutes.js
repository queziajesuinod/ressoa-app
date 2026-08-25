const { Router } = require('express');
const controller = require('../controllers/youtubeVideoController');

// Rotas AUTENTICADAS de videos. Montado com autenticado + tenantContext (index.js),
// entao todo handler tem req.models ligado ao schema do contrato.
// Obs.: a sincronizacao de videos vive nas rotas de canal (POST /channels/:id/sync).
const router = Router();

router.get('/channels/:channelId/videos', controller.listarPorCanal);
router.patch('/videos/:id/ignored', controller.alternarIgnorado);
router.delete('/videos/:id', controller.removerVideo);

module.exports = router;
