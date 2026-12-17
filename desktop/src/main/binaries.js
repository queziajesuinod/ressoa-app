const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { app, net } = require('electron');
const { ytDlpAssetName, parseSha256Sums } = require('./ytdlp/assets');
const { runProcess } = require('./proc');

// Binários do app:
//  - ffmpeg e Deno vêm EMBARCADOS via npm (ffmpeg-static / deno).
//  - yt-dlp é baixado da release oficial no 1º uso (com verificação SHA-256) e se
//    auto-atualiza (`-U`) — o YouTube muda com frequência e versão velha = bloqueio.

const RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const UPDATE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const EXE = process.platform === 'win32' ? '.exe' : '';

const binDir = () => path.join(app.getPath('userData'), 'bin');
const statePath = () => path.join(binDir(), 'state.json');

// Dentro do pacote final o binário fica fora do .asar (ver Fase 6: asarUnpack).
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

/** @returns {string} */
function ffmpegPath() {
  return unpacked(require('ffmpeg-static'));
}

/** @returns {string} */
function denoPath() {
  const packages = ['deno', `@deno/${process.platform}-${process.arch}`];
  for (const pkg of packages) {
    try {
      const candidate = unpacked(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), `deno${EXE}`));
      if (fs.existsSync(candidate)) return candidate;
    } catch (_) {
      // pacote ausente nesta plataforma: tenta o próximo
    }
  }
  throw new Error('Deno embarcado não encontrado. Rode `npm install` em desktop/.');
}

/** @returns {string} */
function ytDlpPath() {
  return path.join(binDir(), `yt-dlp${EXE}`);
}

const FETCH_TIMEOUT_MS = 5 * 60 * 1000; // conexão travada não pode prender a instalação

async function fetchOk(url) {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Falha ao baixar ${url} (HTTP ${res.status})`);
  return res;
}

/** Baixa o yt-dlp oficial, confere o SHA-256 e só então o coloca no lugar. */
async function installYtDlp() {
  const asset = ytDlpAssetName(process.platform, process.arch);
  const sums = parseSha256Sums(await (await fetchOk(`${RELEASE_BASE}/SHA2-256SUMS`)).text());
  const expected = sums.get(asset);
  if (!expected) throw new Error(`Checksum de ${asset} não encontrado na release do yt-dlp.`);

  const bytes = Buffer.from(await (await fetchOk(`${RELEASE_BASE}/${asset}`)).arrayBuffer());
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) throw new Error('O yt-dlp baixado não confere com o checksum oficial. Download descartado.');

  await fsp.mkdir(binDir(), { recursive: true });
  const tmp = `${ytDlpPath()}.download`;
  await fsp.writeFile(tmp, bytes, { mode: 0o755 });
  await fsp.chmod(tmp, 0o755); // `mode` é ignorado se sobrou um .download antigo
  await fsp.rename(tmp, ytDlpPath());
  await writeState({ lastUpdateCheck: new Date().toISOString() });
}

// Instalação/atualização em andamento (single-flight): a tela e a checagem em segundo
// plano podem pedir ao mesmo tempo e não podem gravar o mesmo binário em paralelo.
let pendingInstall = null;
let pendingUpdate = null;

/** @returns {Promise<string>} caminho do yt-dlp pronto para uso */
async function ensureYtDlp() {
  if (pendingUpdate) await pendingUpdate.catch(() => {});
  if (fs.existsSync(ytDlpPath())) return ytDlpPath();
  if (!pendingInstall) {
    pendingInstall = installYtDlp().finally(() => { pendingInstall = null; });
  }
  await pendingInstall;
  return ytDlpPath();
}

async function readState() {
  try {
    return JSON.parse(await fsp.readFile(statePath(), 'utf8'));
  } catch (_) {
    return {};
  }
}

async function writeState(state) {
  await fsp.mkdir(binDir(), { recursive: true });
  await fsp.writeFile(statePath(), JSON.stringify(state, null, 2), 'utf8');
}

/**
 * Atualiza o yt-dlp pelo próprio updater (confere o SHA-256 publicado na release — protege
 * contra arquivo corrompido, não contra uma release comprometida; ver Fase 6: versão fixada).
 * @returns {Promise<string>} versão após a atualização
 */
async function updateYtDlp() {
  const bin = await ensureYtDlp();
  if (!pendingUpdate) {
    pendingUpdate = runProcess(bin, ['-U'], { timeoutMs: 5 * 60 * 1000 })
      .then(() => writeState({ lastUpdateCheck: new Date().toISOString() }))
      .finally(() => { pendingUpdate = null; });
  }
  await pendingUpdate;
  return (await runProcess(bin, ['--version'])).stdout.trim();
}

/**
 * Atualiza em segundo plano se a última checagem tem mais de 7 dias.
 * @param {{ isBusy: () => boolean }} opts isBusy = há download usando o binário agora
 */
async function maybeAutoUpdate({ isBusy }) {
  // Sem binário: a instalação já baixa a versão mais recente — não há o que atualizar.
  if (!fs.existsSync(ytDlpPath())) {
    await ensureYtDlp();
    return null;
  }
  const { lastUpdateCheck } = await readState();
  const last = Date.parse(lastUpdateCheck || '');
  if (Number.isFinite(last) && Date.now() - last < UPDATE_INTERVAL_MS) return null;
  if (isBusy()) return null; // tenta de novo na próxima abertura do app
  return updateYtDlp();
}

const firstLine = (s) => String(s || '').trim().split('\n')[0];

/** @returns {Promise<{ ytDlp: string, ffmpeg: string, deno: string }>} */
async function toolVersions() {
  const safe = (p) => p.catch((err) => `indisponível (${err.message})`);
  const [ytDlp, ffmpeg, deno] = await Promise.all([
    safe(ensureYtDlp().then((b) => runProcess(b, ['--version'])).then((r) => r.stdout.trim())),
    safe(runProcess(ffmpegPath(), ['-version']).then((r) => firstLine(r.stdout))),
    safe(Promise.resolve().then(() => runProcess(denoPath(), ['--version'])).then((r) => firstLine(r.stdout))),
  ]);
  return { ytDlp, ffmpeg, deno };
}

module.exports = {
  ffmpegPath, denoPath, ensureYtDlp, updateYtDlp, maybeAutoUpdate, toolVersions,
};
