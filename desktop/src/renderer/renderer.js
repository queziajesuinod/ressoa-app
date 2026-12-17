/* global ressoaDesktop */
// Tela local da Fase 0. Só usa window.ressoaDesktop (ponte do preload) e textContent
// (nunca innerHTML com dados vindos de fora).

const api = window.ressoaDesktop;
const $ = (id) => document.getElementById(id);
const show = (el, visible) => el.classList.toggle('hidden', !visible);

const BROWSERS_BY_PLATFORM = {
  win32: [['firefox', 'Firefox'], ['chrome', 'Chrome'], ['edge', 'Edge'], ['brave', 'Brave']],
  darwin: [['safari', 'Safari'], ['chrome', 'Chrome'], ['firefox', 'Firefox'], ['edge', 'Edge'], ['brave', 'Brave']],
  linux: [['firefox', 'Firefox'], ['chrome', 'Chrome'], ['chromium', 'Chromium'], ['brave', 'Brave']],
};

let platform = navigator.userAgent.includes('Windows') ? 'win32' : 'darwin';
let lastFile = null;

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?';
  return n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`;
}

function fmtClock(sec) {
  if (!Number.isFinite(sec)) return '--:--';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function showError(err) {
  $('error').textContent = err && err.message ? err.message : String(err);
  show($('error'), true);
}

function fillBrowsers(selected) {
  const select = $('browser');
  select.replaceChildren(...(BROWSERS_BY_PLATFORM[platform] || BROWSERS_BY_PLATFORM.linux).map(([value, label]) => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    return opt;
  }));
  select.value = selected;
}

function renderSettings(s) {
  document.querySelectorAll('input[name="cookiesMode"]').forEach((r) => { r.checked = r.value === s.cookiesMode; });
  fillBrowsers(s.browser);
  $('cookies-file').textContent = s.cookiesMode === 'file' ? (s.cookiesFile || 'Nenhum arquivo escolhido') : '';
  $('maxHeight').value = String(s.maxHeight);
  $('output-dir').textContent = s.outputDir;
  show($('win-hint'), platform === 'win32' && s.cookiesMode === 'browser' && ['chrome', 'edge', 'brave'].includes(s.browser));
}

async function saveAndRender(patch) {
  try {
    renderSettings(await api.setSettings(patch));
  } catch (err) {
    showError(err);
  }
}

function setBusy(busy) {
  $('btn-download').disabled = busy;
  $('url').disabled = busy;
  show($('btn-cancel'), busy);
}

function onDownloadEvent(ev) {
  if (ev.type === 'progress') {
    const pct = ev.percent ?? 0;
    $('bar-fill').style.transform = `scaleX(${pct / 100})`;
    $('bar-fill').classList.remove('indeterminate');
    const speed = Number.isFinite(ev.speed) ? `${fmtBytes(ev.speed)}/s` : '';
    $('progress-text').textContent = `Parte ${ev.part} · ${pct}% de ${fmtBytes(ev.total)} · ${speed} · faltam ${fmtClock(ev.eta)}`;
  } else if (ev.type === 'stage' && ev.stage === 'merging') {
    $('bar-fill').classList.add('indeterminate');
    $('progress-text').textContent = 'Juntando vídeo e áudio…';
  }
}

async function onSubmit(event) {
  event.preventDefault();
  const url = $('url').value.trim();
  if (!url) return;
  show($('error'), false);
  show($('result'), false);
  show($('progress'), true);
  $('bar-fill').style.transform = '';
  $('bar-fill').classList.add('indeterminate');
  $('progress-text').textContent = 'Preparando…';
  setBusy(true);
  try {
    const info = await api.startDownload(url);
    lastFile = info.filepath;
    $('r-title').textContent = info.title || '';
    $('r-res').textContent = info.width && info.height ? `${info.width}×${info.height}` : 'desconhecida';
    $('r-dur').textContent = fmtClock(Number(info.duration));
    $('r-path').textContent = info.filepath;
    show($('result'), true);
  } catch (err) {
    showError(err);
  } finally {
    show($('progress'), false);
    setBusy(false);
  }
}

async function loadEnv() {
  try {
    const info = await api.info();
    platform = info.platform;
    $('e-platform').textContent = `${info.platform} / ${info.arch}`;
    $('e-electron').textContent = info.electron;
    $('e-ytdlp').textContent = info.tools.ytDlp;
    $('e-ffmpeg').textContent = info.tools.ffmpeg;
    $('e-deno').textContent = info.tools.deno;
    renderSettings(await api.getSettings());
  } catch (err) {
    showError(err);
  }
}

async function onUpdate() {
  const btn = $('btn-update');
  btn.disabled = true;
  $('e-ytdlp').textContent = 'atualizando…';
  try {
    $('e-ytdlp').textContent = await api.updateYtDlp();
  } catch (err) {
    $('e-ytdlp').textContent = 'falhou';
    showError(err);
  } finally {
    btn.disabled = false;
  }
}

function bind() {
  $('download-form').addEventListener('submit', onSubmit);
  $('btn-cancel').addEventListener('click', () => api.cancelDownload().catch(showError));
  $('btn-show').addEventListener('click', () => lastFile && api.showItem(lastFile).catch(showError));
  $('btn-update').addEventListener('click', onUpdate);
  $('btn-cookies-file').addEventListener('click', () => api.pickCookiesFile().then(renderSettings).catch(showError));
  $('btn-output-dir').addEventListener('click', () => api.pickOutputDir().then(renderSettings).catch(showError));
  $('browser').addEventListener('change', (e) => saveAndRender({ browser: e.target.value, cookiesMode: 'browser' }));
  $('maxHeight').addEventListener('change', (e) => saveAndRender({ maxHeight: Number(e.target.value) }));
  document.querySelectorAll('input[name="cookiesMode"]').forEach((r) => {
    r.addEventListener('change', () => saveAndRender({ cookiesMode: r.value }));
  });
  api.onDownloadEvent(onDownloadEvent);
}

bind();
api.getSettings().then(renderSettings).catch(showError);
loadEnv();
