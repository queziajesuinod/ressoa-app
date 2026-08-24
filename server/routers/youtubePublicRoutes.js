const { Router } = require('express');
const controller = require('../controllers/youtubeChannelController');

// Rota PUBLICA: callback do Google OAuth (o browser volta sem nosso JWT).
// O contrato e resolvido pelo tenantId assinado no `state`.
const router = Router();

router.get('/oauth/callback', controller.oauthCallback);

module.exports = router;
