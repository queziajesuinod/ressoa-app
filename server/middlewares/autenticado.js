const jwt = require('jsonwebtoken');

// Valida o JWT e popula req.user. O token carrega { userId, tenantId, tenantSchema, role }.
module.exports = function autenticado(req, res, next) {
  const header = req.headers.authorization;
  if (!header) {
    return res.status(401).json({ error: 'Token nao fornecido.' });
  }
  try {
    const decoded = jwt.verify(header.replace('Bearer ', ''), process.env.JWT_SECRET);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(403).json({ error: 'Token invalido ou expirado.' });
  }
};
