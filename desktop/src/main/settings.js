const fsp = require('fs/promises');
const path = require('path');
const { app } = require('electron');
const { sanitizeSettings, DEFAULTS } = require('./settingsSchema');

// Preferências persistidas em <userData>/settings.json (validadas na leitura e na escrita).

const file = () => path.join(app.getPath('userData'), 'settings.json');

function defaults() {
  return { ...DEFAULTS, outputDir: path.join(app.getPath('videos'), 'Ressoa') };
}

/** @returns {Promise<import('./settingsSchema').Settings>} */
async function loadSettings() {
  const base = defaults();
  try {
    const saved = sanitizeSettings(JSON.parse(await fsp.readFile(file(), 'utf8')), base);
    return { ...saved, outputDir: saved.outputDir || base.outputDir };
  } catch (_) {
    return base; // 1º uso ou arquivo corrompido
  }
}

/**
 * Mescla o patch sobre o atual, valida e grava. Devolve o resultado salvo.
 * @param {unknown} patch
 */
async function saveSettings(patch) {
  const current = await loadSettings();
  const next = sanitizeSettings({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) }, current);
  await fsp.mkdir(path.dirname(file()), { recursive: true });
  await fsp.writeFile(file(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

module.exports = { loadSettings, saveSettings };
