// Validação pura das preferências do app (sem Electron, testável com node --test).

const COOKIES_MODES = ['none', 'browser', 'file'];
const BROWSERS = ['firefox', 'chrome', 'edge', 'brave', 'safari', 'chromium', 'opera', 'vivaldi'];
const MAX_HEIGHTS = [0, 720, 1080, 1440, 2160]; // 0 = melhor disponível

/**
 * @typedef {{
 *   cookiesMode: 'none'|'browser'|'file', browser: string, cookiesFile: string,
 *   outputDir: string, maxHeight: number
 * }} Settings
 */

/** @type {Settings} */
const DEFAULTS = Object.freeze({
  cookiesMode: 'none',
  browser: 'firefox',
  cookiesFile: '',
  outputDir: '',
  maxHeight: 1080,
});

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const str = (value, fallback) => (typeof value === 'string' ? value : fallback);

/**
 * Devolve um NOVO objeto só com chaves conhecidas e valores válidos.
 * @param {unknown} raw
 * @param {Settings} defaults
 * @returns {Settings}
 */
function sanitizeSettings(raw, defaults) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    cookiesMode: pick(src.cookiesMode, COOKIES_MODES, defaults.cookiesMode),
    browser: pick(src.browser, BROWSERS, defaults.browser),
    cookiesFile: str(src.cookiesFile, defaults.cookiesFile),
    outputDir: str(src.outputDir, defaults.outputDir),
    maxHeight: pick(Number(src.maxHeight), MAX_HEIGHTS, defaults.maxHeight),
  };
}

module.exports = {
  sanitizeSettings, DEFAULTS, BROWSERS, MAX_HEIGHTS,
};
