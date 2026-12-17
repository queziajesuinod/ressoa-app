const { loadSigningKeys } = require('./license');
const { readPolicyConfig } = require('./policy');
const { createLicenseService, LicenseError } = require('./licenseService');
const { createSequelizeRepository } = require('./sequelizeRepository');

// Servico de licenca montado com o banco real. Criado no primeiro uso: sem LICENSE_SIGNING_KEY
// o resto do servidor continua subindo e so a ativacao responde "indisponivel".
let service = null;

function getLicenseService() {
  if (service) return service;
  let keys;
  try {
    keys = loadSigningKeys(process.env.LICENSE_SIGNING_KEY);
  } catch (err) {
    console.error('[licensing]', err.message);
    throw new LicenseError(503, 'not_configured', 'A ativação está indisponível no momento. Tente novamente mais tarde.');
  }
  const db = require('../db'); // eslint-disable-line global-require
  service = createLicenseService({
    repo: createSequelizeRepository(db),
    keys,
    config: readPolicyConfig(process.env),
  });
  return service;
}

module.exports = { getLicenseService, LicenseError };
