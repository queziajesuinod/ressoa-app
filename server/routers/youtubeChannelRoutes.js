const { Router } = require('express');
const controller = require('../controllers/youtubeChannelController');

// Rotas AUTENTICADAS de canais. Montado com autenticado + tenantContext (index.js),
// entao todo handler tem req.models ligado ao schema do contrato.
const router = Router();

router.get('/', controller.listar);
router.get('/:id', controller.buscarPorId);
router.put('/:id', controller.atualizar);
router.delete('/:id', controller.remover);
router.post('/oauth/start', controller.iniciarOAuth);
router.post('/:id/sync', controller.sincronizar);

module.exports = router;
