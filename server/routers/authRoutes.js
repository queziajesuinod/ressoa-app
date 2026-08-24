const express = require('express');
const authController = require('../controllers/authController');
const autenticado = require('../middlewares/autenticado');
const tenantContext = require('../middlewares/tenantContext');

const router = express.Router();

// Publicas
router.post('/auth/signup', authController.signup);
router.post('/auth/login', authController.login);

// Protegidas (autenticado -> resolve contrato -> handler)
router.get('/me', autenticado, tenantContext, authController.me);

module.exports = router;
