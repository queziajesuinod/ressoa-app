const { spawn } = require('child_process');
const { parseLine } = require('./ytdlp/progress');
const { friendlyError } = require('./ytdlp/errors');
const { killTree, SPAWN_GROUP, UTF8_ENV } = require('./proc');

// Executa UM download do yt-dlp e emite eventos de progresso para a UI.
// O yt-dlp baixa vídeo e áudio separados (2 "partes") e depois junta com o ffmpeg.

const MAX_STDERR = 20000;
const MAX_PENDING_LINE = 64 * 1024; // linha sem "\n" maior que isso é descartada

/**
 * @param {{
 *   ytDlpPath: string, args: string[],
 *   ctx: { cookiesMode: string, platform: string },
 *   onEvent: (ev: object) => void,
 * }} opts
 * @returns {{ promise: Promise<Record<string, unknown>>, cancel: () => void }}
 */
function startDownload({
  ytDlpPath, args, ctx, onEvent,
}) {
  const proc = spawn(ytDlpPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: UTF8_ENV, ...SPAWN_GROUP });
  proc.stdout.setEncoding('utf8'); // não quebra caracteres acentuados entre chunks
  proc.stderr.setEncoding('utf8');
  let cancelled = false;
  let stderr = '';
  let pending = '';
  let info = null;
  let lastFormat = null;
  let part = 0;

  const handleLine = (line) => {
    const ev = parseLine(line);
    if (!ev) return;
    if (ev.type === 'done') {
      info = ev.info;
      return;
    }
    if (ev.type === 'progress' && ev.formatId !== lastFormat) {
      lastFormat = ev.formatId;
      part += 1;
    }
    onEvent(ev.type === 'progress' ? { ...ev, part } : ev);
  };

  proc.stdout.on('data', (chunk) => {
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop();
    if (pending.length > MAX_PENDING_LINE) pending = '';
    lines.forEach(handleLine);
  });
  proc.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-MAX_STDERR);
  });

  const promise = new Promise((resolve, reject) => {
    proc.on('error', (err) => reject(err.code === 'ENOENT'
      ? new Error('yt-dlp não encontrado. Use "Atualizar yt-dlp" para reinstalar.')
      : err));
    proc.on('close', (code) => {
      if (pending) handleLine(pending);
      if (cancelled) return reject(new Error('Download cancelado.'));
      if (code !== 0) return reject(new Error(friendlyError(stderr, ctx)));
      if (!info || !info.filepath) return reject(new Error('O download terminou sem gerar arquivo de vídeo.'));
      return resolve(info);
    });
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      killTree(proc);
    },
  };
}

module.exports = { startDownload };
