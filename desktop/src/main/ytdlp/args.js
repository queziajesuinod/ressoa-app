const { normalizeUrl, isHttpUrl } = require('./url');

// Marcadores das linhas que o app lê do stdout do yt-dlp (o resto é ignorado).
const PROGRESS_PREFIX = 'RESSOA_PROGRESS';
const DONE_PREFIX = 'RESSOA_DONE';

// Melhor vídeo (qualquer codec) + melhor áudio m4a (muxa limpo em mp4); cai p/ o melhor disponível.
const FORMAT = 'bv*+ba[ext=m4a]/bv*+ba/b';
const OUTPUT_TEMPLATE = '%(title).150B [%(id)s].%(ext)s';
const PROGRESS_TEMPLATE = `download:${PROGRESS_PREFIX}|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.format_id)s`;
const DONE_TEMPLATE = `after_move:${DONE_PREFIX} %(.{id,title,duration,width,height,filepath,ext})j`;

/**
 * @typedef {{ mode: 'none' } | { mode: 'browser', browser: string } | { mode: 'file', file: string }} CookiesOption
 * @typedef {{
 *   url: string, outputDir: string, ffmpegPath: string, denoPath: string,
 *   maxHeight: number, cookies: CookiesOption
 * }} DownloadOptions
 */

/** @param {CookiesOption} cookies @returns {string[]} */
function cookieArgs(cookies) {
  if (cookies && cookies.mode === 'browser' && cookies.browser) return ['--cookies-from-browser', cookies.browser];
  if (cookies && cookies.mode === 'file' && cookies.file) return ['--cookies', cookies.file];
  return [];
}

/**
 * Monta os argumentos do yt-dlp. A URL vai depois de "--" para nunca ser lida como opção.
 * @param {DownloadOptions} opts
 * @returns {string[]}
 */
function buildDownloadArgs(opts) {
  if (!isHttpUrl(opts.url)) {
    throw new Error('Informe um link válido do vídeo (ex.: https://youtube.com/watch?v=...).');
  }
  const sort = opts.maxHeight > 0 ? `res:${opts.maxHeight},fps,br` : 'res,fps,br';
  return [
    '--ignore-config',
    '--no-plugin-dirs', // não carrega código de plugin de pastas do usuário
    '--encoding', 'utf-8', // títulos acentuados intactos no stdout (Windows)
    '--no-playlist',
    '--playlist-items', '1', // link de playlist pura: só o 1º vídeo
    '--newline',
    '--progress',
    '--progress-template', PROGRESS_TEMPLATE,
    '--print', DONE_TEMPLATE,
    '--no-simulate',
    '--windows-filenames',
    '--retries', '5',
    '--fragment-retries', '10',
    '--ffmpeg-location', opts.ffmpegPath,
    '--js-runtimes', `deno:${opts.denoPath}`,
    ...cookieArgs(opts.cookies),
    '-S', sort,
    '-f', FORMAT,
    '--merge-output-format', 'mp4',
    '-P', opts.outputDir,
    '-o', OUTPUT_TEMPLATE,
    '--',
    normalizeUrl(opts.url),
  ];
}

module.exports = { buildDownloadArgs, PROGRESS_PREFIX, DONE_PREFIX };
