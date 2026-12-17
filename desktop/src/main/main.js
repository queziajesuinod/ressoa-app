const path = require('path');
const {
  app, BrowserWindow, Menu, shell, dialog, session,
} = require('electron');
const {
  registerIpc, startBackgroundUpdate, cancelActive, initLicense, stopLicense,
} = require('./ipc');

// Ressoa Desktop. Janela principal = tela local (ativação por token + download).
// Menu "Abrir Ressoa Web" carrega a UI web atual (RESSOA_WEB_URL) numa janela SEM
// acesso às APIs locais — a integração das duas fica para a Fase 1.

const WEB_URL = process.env.RESSOA_WEB_URL || 'http://localhost:3010';
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const RENDERER = path.join(__dirname, '..', 'renderer', 'index.html');

const isHttps = (url) => {
  try {
    return new URL(url).protocol === 'https:';
  } catch (_) {
    return false;
  }
};

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch (_) {
    return null;
  }
};

// Bloqueia popups/navegação inesperada; links https externos abrem no navegador padrão.
function harden(contents, allowedOrigin) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const guard = (event, url) => {
    if (!allowedOrigin || originOf(url) !== allowedOrigin) event.preventDefault();
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-frame-navigate', (event) => guard(event, event.url));
}

const secureWebPreferences = (extra = {}) => ({
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  ...extra,
});

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 780,
    minWidth: 720,
    minHeight: 560,
    title: 'Ressoa',
    backgroundColor: '#0f1115',
    webPreferences: secureWebPreferences({ preload: PRELOAD }),
  });
  harden(win.webContents, null);
  win.loadFile(RENDERER);
  return win;
}

const ERR_ABORTED = -3; // navegação cancelada (ex.: redirect bloqueado) — não é falha de carga

function openWebWindow() {
  if (!/^https?:\/\//i.test(WEB_URL) || !originOf(WEB_URL)) {
    dialog.showErrorBox('Ressoa Web', `RESSOA_WEB_URL precisa ser http(s): ${WEB_URL}`);
    return;
  }
  const win = new BrowserWindow({
    width: 1280, height: 860, title: 'Ressoa Web', webPreferences: secureWebPreferences(),
  });
  harden(win.webContents, originOf(WEB_URL));
  win.webContents.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === ERR_ABORTED) return;
    dialog.showErrorBox('Ressoa Web', `Não consegui abrir ${WEB_URL} (${description}).\nO servidor web está rodando? Ajuste RESSOA_WEB_URL se necessário.`);
  });
  win.loadURL(WEB_URL);
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Ressoa',
      submenu: [
        { label: 'Abrir Ressoa Web', accelerator: 'CmdOrCtrl+Shift+W', click: openWebWindow },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
  ]);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    // Nenhuma página do app precisa de câmera, microfone, notificações etc.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    Menu.setApplicationMenu(buildMenu());
    registerIpc();
    initLicense();
    createMainWindow();
    startBackgroundUpdate();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  // O yt-dlp roda em grupo de processos próprio (mac/Linux): não deixa download órfão.
  app.on('before-quit', () => {
    cancelActive();
    stopLicense();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
