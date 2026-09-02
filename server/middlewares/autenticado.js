const jwt = require('jsonwebtoken');

// Valida o JWT e popula req.user. O token carrega { userId, tenantId, tenantSchema, role }.
// Aceita o token no header Authorization OU em ?token=... (necessário para <video>/<img>
// streamarem mídia protegida com range, já que a tag não envia headers).
module.exports = function autenticado(req, res, next) {
  const header = req.headers.authorization;
  const raw = header ? header.replace('Bearer ', '') : (req.query && req.query.token);
  if (!raw) {
    return res.status(401).json({ error: 'Token nao fornecido.' });
  }
  try {
    const decoded = jwt.verify(raw, process.env.JWT_SECRET);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(403).json({ error: 'Token invalido ou expirado.' });
  }
};
