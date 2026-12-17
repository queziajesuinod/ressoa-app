const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { fileURLToPath } = require('url');
const {
  ipcMain, dialog, shell, BrowserWindow,
} = require('electron');
const binaries = require('./binaries');
const { loadSettings, saveSettings } = require('./settings');
const { buildDownloadArgs } = require('./ytdlp/args');
const { startDownload } = require('./downloader');

// Canais IPC da tela local. Toda chamada:
//  - só é aceita vinda da página local do app (nunca de conteúdo remoto);
//  - devolve um envelope { ok, data } | { ok: false, error } (mensagem limpa p/ a UI).

const RENDERER_PATH = path.join(__dirname, '..', 'renderer', 'index.html');
const MAX_URL_LENGTH = 2048;
// Caminhos só mudam pelos diálogos nativos, nunca por patch vindo da página.
const DIALOG_ONLY_KEYS = ['outputDir', 'cookiesFile'];

let active = null; // download em andamento ou em preparação (um por vez)
const completedFiles = new Set(); // só estes caminhos podem ser abertos no Explorer/Finder

const samePath = (a, b) => (process.platform === 'win32'
  ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
  : path.resolve(a) === path.resolve(b));

// Compara CAMINHOS (não strings de URL): imune a diferenças de percent-encoding.
function isTrusted(event) {
  try {
    const url = new URL(event.senderFrame.url);
    return url.protocol === 'file:' && samePath(fileURLToPath(url), RENDERER_PATH);
  } catch (_) {
    return false;
  }
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) return { ok: false, error: 'Origem não autorizada.' };
    try {
      return { ok: true, data: await fn(event, ...args) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Erro inesperado.' };
    }
  });
}

function cookiesOption(settings) {
  if (settings.cookiesMode === 'browser') return { mode: 'browser', browser: settings.browser };
  if (settings.cookiesMode === 'file') {
    if (!settings.cookiesFile || !fs.existsSync(settings.cookiesFile)) {
      throw new Error('Escolha o arquivo cookies.txt (ou mude a opção de cookies).');
    }
    return { mode: 'file', file: settings.cookiesFile };
  }
  return { mode: 'none' };
}

async function onStartDownload(event, url) {
  if (active) throw new Error('Já existe um download em andamento.');
  if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) throw new Error('Link inválido.');

  // Reserva o slot ANTES do 1º await: a preparação (instalar yt-dlp etc.) pode demorar,
  // e Cancelar já precisa funcionar nessa fase.
  let cancelRequested = false;
  const job = { cancel: () => { cancelRequested = true; } };
  active = job;
  try {
    const settings = await loadSettings();
    const args = buildDownloadArgs({
      url,
      outputDir: settings.outputDir,
      ffmpegPath: binaries.ffmpegPath(),
      denoPath: binaries.denoPath(),
      maxHeight: settings.maxHeight,
      cookies: cookiesOption(settings),
    });
    await fsp.mkdir(settings.outputDir, { recursive: true });
    const ytDlpPath = await binaries.ensureYtDlp();
    if (cancelRequested) throw new Error('Download cancelado.');

    const send = (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('download:event', payload);
    };
    const run = startDownload({
      ytDlpPath, args, ctx: { cookiesMode: settings.cookiesMode, platform: process.platform }, onEvent: send,
    });
    job.cancel = run.cancel;
    const info = await run.promise;
    completedFiles.add(path.resolve(String(info.filepath)));
    return info;
  } finally {
    active = null;
  }
}

/** Cancela o download em andamento (usado também ao fechar o app). */
function cancelActive() {
  if (active) active.cancel();
}

async function pick(event, options) {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, options);
  return canceled || !filePaths.length ? null : filePaths[0];
}

function registerIpc() {
  handle('app:info', async () => ({
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    tools: await binaries.toolVersions(),
  }));
  handle('settings:get', () => loadSettings());
  handle('settings:set', (_e, patch) => {
    const safe = patch && typeof patch === 'object' ? { ...patch } : {};
    DIALOG_ONLY_KEYS.forEach((key) => { delete safe[key]; });
    return saveSettings(safe);
  });
  handle('dialog:pickCookiesFile', async (event) => {
    const file = await pick(event, {
      title: 'Arquivo cookies.txt (formato Netscape)',
      properties: ['openFile'],
      filters: [{ name: 'cookies.txt', extensions: ['txt'] }],
    });
    return file ? saveSettings({ cookiesMode: 'file', cookiesFile: file }) : loadSettings();
  });
  handle('dialog:pickOutputDir', async (event) => {
    const dir = await pick(event, { title: 'Pasta onde salvar os vídeos', properties: ['openDirectory', 'createDirectory'] });
    return dir ? saveSettings({ outputDir: dir }) : loadSettings();
  });
  handle('ytdlp:update', () => {
    // Trocar o executável com um download rodando quebra o download (e falha no Windows).
    if (active) throw new Error('Espere o download terminar para atualizar o yt-dlp.');
    return binaries.updateYtDlp();
  });
  handle('download:start', onStartDownload);
  handle('download:cancel', () => {
    cancelActive();
    return true;
  });
  handle('shell:showItem', (_e, filePath) => {
    const resolved = path.resolve(String(filePath || ''));
    if (!completedFiles.has(resolved)) throw new Error('Arquivo desconhecido.');
    shell.showItemInFolder(resolved);
    return true;
  });
}

/** Checagem semanal de atualização do yt-dlp, sem bloquear a abertura do app. */
function startBackgroundUpdate() {
  binaries.maybeAutoUpdate({ isBusy: () => Boolean(active) }).catch((err) => {
    console.error('[ressoa] auto-update do yt-dlp falhou:', err.message);
  });
}

module.exports = { registerIpc, startBackgroundUpdate, cancelActive };
