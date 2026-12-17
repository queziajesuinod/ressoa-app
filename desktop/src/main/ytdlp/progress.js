const { PROGRESS_PREFIX, DONE_PREFIX } = require('./args');

/** @param {string} v @returns {number|null} "NA"/vazio -> null */
function num(v) {
  const n = Number(v);
  return v !== '' && v !== 'NA' && Number.isFinite(n) ? n : null;
}

/**
 * Converte uma linha do stdout do yt-dlp em evento para a UI.
 * @param {string} line
 * @returns {null
 *   | { type: 'progress', downloaded: number|null, total: number|null, percent: number|null,
 *       speed: number|null, eta: number|null, formatId: string }
 *   | { type: 'stage', stage: 'merging' }
 *   | { type: 'done', info: Record<string, unknown> }}
 */
function parseLine(line) {
  const text = String(line || '').trim();

  if (text.startsWith(`${PROGRESS_PREFIX}|`)) {
    const [, downloaded, total, estimate, speed, eta, formatId] = text.split('|');
    const d = num(downloaded);
    const t = num(total) ?? num(estimate);
    return {
      type: 'progress',
      downloaded: d,
      total: t,
      percent: d !== null && t ? Math.min(100, Math.round((d / t) * 1000) / 10) : null,
      speed: num(speed),
      eta: num(eta),
      formatId: formatId || '',
    };
  }

  if (text.startsWith(`${DONE_PREFIX} `)) {
    try {
      return { type: 'done', info: JSON.parse(text.slice(DONE_PREFIX.length + 1)) };
    } catch (_) {
      return null;
    }
  }

  if (text.startsWith('[Merger]')) return { type: 'stage', stage: 'merging' };
  return null;
}

module.exports = { parseLine };
