const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima e explícita entre a tela local e o processo principal.
// Nada de Node/ipcRenderer cru exposto à página.

async function call(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res || !res.ok) throw new Error((res && res.error) || 'Erro inesperado.');
  return res.data;
}

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('ressoaDesktop', {
  info: () => call('app:info'),
  licenseStatus: () => call('license:status'),
  activateLicense: (accessToken) => call('license:activate', accessToken),
  deactivateLicense: () => call('license:deactivate'),
  onLicenseChange: (callback) => subscribe('license:changed', callback),
  getSettings: () => call('settings:get'),
  setSettings: (patch) => call('settings:set', patch),
  pickCookiesFile: () => call('dialog:pickCookiesFile'),
  pickOutputDir: () => call('dialog:pickOutputDir'),
  updateYtDlp: () => call('ytdlp:update'),
  startDownload: (url) => call('download:start', url),
  cancelDownload: () => call('download:cancel'),
  showItem: (filePath) => call('shell:showItem', filePath),
  onDownloadEvent: (callback) => subscribe('download:event', callback),
});
