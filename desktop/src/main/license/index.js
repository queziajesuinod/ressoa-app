const os = require('os');
const path = require('path');
const { app, net, safeStorage } = require('electron');
const { apiBaseUrl, licensePublicKeyRaw } = require('../config');
const { parsePublicKey } = require('./verify');
const { getMachineId } = require('./machineId');
const { createLicenseStore } = require('./store');
const { createLicenseClient } = require('./client');
const { createLicenseManager } = require('./manager');

// Monta o gerenciador de licenca com as pecas reais do Electron.
// net.fetch usa a pilha de rede do Chromium (respeita proxy do sistema).

/**
 * @param {(state: object) => void} onChange
 */
function createAppLicense(onChange) {
  const userData = app.getPath('userData');
  const baseUrl = apiBaseUrl();
  // Sem URL valida para este build, a licenca fica "misconfigured" (publicKey null).
  const publicKey = baseUrl ? parsePublicKey(licensePublicKeyRaw()) : null;

  return createLicenseManager({
    store: createLicenseStore({ file: path.join(userData, 'license.dat'), safeStorage }),
    client: createLicenseClient({ baseUrl: baseUrl || 'https://invalid.local', fetchImpl: (url, init) => net.fetch(url, init) }),
    publicKey,
    getMachineId: () => getMachineId({ fallbackFile: path.join(userData, 'machine-id') }),
    device: {
      platform: process.platform,
      machineName: os.hostname(),
      appVersion: app.getVersion(),
    },
    onChange,
  });
}

module.exports = { createAppLicense };
