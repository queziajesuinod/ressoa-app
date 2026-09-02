const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');
const crypto = require('crypto');

// Baixa um video a partir de uma URL (YouTube e outros) usando o yt-dlp instalado no
// sistema. Reaproveita o mesmo pipeline do upload manual (extrai audio -> transcreve
// -> recorta). O caminho do binario e configuravel via YTDLP_PATH.
//
// Requer ffmpeg no PATH (ou FFMPEG_PATH) para muxar video+audio em mp4.

function getYtDlpBin() {
  return process.env.YTDLP_PATH || 'yt-dlp';
}

// Formato: MELHOR qualidade possivel. Pega o melhor video (qualquer codec: h264/vp9/av1,
// ate 4K+) + melhor audio m4a (aac, muxa limpo em mp4); cai p/ o melhor disponivel.
// Configuravel via YTDLP_FORMAT (ex.: 'bv*[height<=1080]+ba/b' p/ limitar a 1080p).
function getFormat() {
  return process.env.YTDLP_FORMAT || 'bv*+ba[ext=m4a]/bv*+ba/b';
}

// Cookies (opcional): destravam alta resolucao no YouTube (que hoje bloqueia formatos
// grandes com HTTP 403 sem sessao). Use YTDLP_COOKIES_FROM_BROWSER=chrome|edge|firefox
// (le os cookies do navegador logado) ou YTDLP_COOKIES_FILE=/caminho/cookies.txt.
function cookieArgs() {
  if (process.env.YTDLP_COOKIES_FROM_BROWSER) return ['--cookies-from-browser', process.env.YTDLP_COOKIES_FROM_BROWSER];
  if (process.env.YTDLP_COOKIES_FILE) return ['--cookies', process.env.YTDLP_COOKIES_FILE];
  return [];
}

// Estrategias de download, da MELHOR qualidade para a mais garantida. Com cookies, o
// cliente "default" (web) entrega ate 4K sem 403. Sem cookies, diferentes clientes
// expoem formatos diferentes — tentamos varios e FICAMOS COM O DE MAIOR RESOLUCAO
// (ver downloadToTemp), pois o YouTube limita HD sem login (as vezes so 360p).
function downloadStrategies() {
  const cookies = cookieArgs();
  if (process.env.YTDLP_PLAYER_CLIENT) {
    return [{ clients: process.env.YTDLP_PLAYER_CLIENT, cookies }];
  }
  const list = [{ clients: 'default', cookies }];
  // Clientes que costumam liberar formatos mais altos sem login (ordem importa pouco:
  // pegamos a melhor resolucao entre todas as tentativas).
  list.push({ clients: 'tv,web_safari,ios', cookies: [] });
  list.push({ clients: 'android', cookies: [] });
  return list;
}

// Normaliza o que o usuario colou: tira espacos/aspas/<> ao redor e adiciona
// "https://" quando o link vem sem esquema (ex.: "youtu.be/x", "www.youtube.com/...").
// Retorna string vazia se nao sobrar nada aproveitavel.
function normalizeUrl(value) {
  let v = String(value || '').trim().replace(/^["'<]+|["'>]+$/g, '').trim();
  if (!v) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  return v;
}

// Aceita apenas http(s) apontando para um host com ponto (evita caminho local/arquivo).
function isHttpUrl(value) {
  const v = normalizeUrl(value);
  return /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(v);
}

// Roda o yt-dlp coletando stdout/stderr. Rejeita com mensagem clara se o binario
// nao existir ou a URL for invalida/privada.
function runYtDlp(args, { timeoutMs = 20 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const bin = getYtDlpBin();
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('O download demorou demais e foi cancelado (limite de 20 min).'));
    }, timeoutMs);
    proc.stdout.on('data', (c) => { stdout += c.toString(); });
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(new Error('yt-dlp nao encontrado no servidor. Instale o yt-dlp ou ajuste YTDLP_PATH.'));
      } else {
        reject(err);
      }
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`Falha ao baixar o video (yt-dlp exit ${code}): ${stderr.slice(-400)}`));
    });
  });
}

// Roda o yt-dlp para uma estrategia e devolve o resultado (arquivo + metadados).
async function runDownload(url, outTpl, dir, strategy) {
  const { stdout } = await runYtDlp([
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--extractor-args', `youtube:player_client=${strategy.clients}`,
    ...strategy.cookies,
    '--retries', '5',
    '--fragment-retries', '10',
    // melhor qualidade: ordena por resolucao, depois fps, depois bitrate
    '-S', 'res,fps,br',
    '-f', getFormat(),
    '--merge-output-format', 'mp4',
    '-o', outTpl,
    '--print-json',
    url,
  ]);

  let meta = {};
  try { meta = JSON.parse(stdout.trim().split('\n').pop()); } catch (_) { meta = {}; }

  const entries = await fs.readdir(dir);
  const media = entries.find((f) => f.toLowerCase().endsWith('.mp4'))
    || entries.find((f) => /\.(mkv|webm|mov|m4v)$/i.test(f));
  if (!media) throw new Error('O download nao gerou arquivo de video.');
  const filePath = path.join(dir, media);
  const stat = await fs.stat(filePath);

  return {
    dir,
    path: filePath,
    originalname: media,
    size: stat.size,
    title: (meta.title ? String(meta.title).slice(0, 512) : null),
    durationSeconds: (Number.isFinite(meta.duration) && meta.duration > 0 ? Math.round(meta.duration) : null),
    heightPx: (Number.isFinite(meta.height) && meta.height > 0 ? meta.height : null),
  };
}

// Baixa a URL na MELHOR qualidade que conseguir. Como o YouTube limita HD sem login,
// tentamos as estrategias e FICAMOS COM A DE MAIOR RESOLUCAO (nao a primeira que baixa).
// Para cedo se ja atingiu a resolucao-alvo (YTDLP_TARGET_HEIGHT, default 1080).
async function downloadToTemp(rawUrl) {
  if (!isHttpUrl(rawUrl)) {
    throw new Error('Informe um link válido do vídeo (ex.: https://youtube.com/watch?v=...).');
  }
  const url = normalizeUrl(rawUrl);
  const baseDir = path.join(os.tmpdir(), `ressoa-ytdlp-${crypto.randomBytes(5).toString('hex')}`);
  await fs.mkdir(baseDir, { recursive: true });

  const targetHeight = Number(process.env.YTDLP_TARGET_HEIGHT) || 1080;
  const strategies = downloadStrategies();
  let best = null; // melhor tentativa (maior heightPx)
  let lastErr = null;

  for (let i = 0; i < strategies.length; i += 1) {
    const sub = path.join(baseDir, `try${i}`);
    // eslint-disable-next-line no-await-in-loop
    await fs.mkdir(sub, { recursive: true });
    const outTpl = path.join(sub, 'source.%(ext)s');
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await runDownload(url, outTpl, sub, strategies[i]);
      if (!best || (r.heightPx || 0) > (best.heightPx || 0)) {
        // eslint-disable-next-line no-await-in-loop
        if (best) await fs.rm(best.dir, { recursive: true, force: true }).catch(() => {});
        best = r;
      } else {
        // eslint-disable-next-line no-await-in-loop
        await fs.rm(sub, { recursive: true, force: true }).catch(() => {}); // nao melhorou; descarta
      }
      if (best && (best.heightPx || 0) >= targetHeight) break; // ja esta bom
    } catch (err) {
      lastErr = err;
      // eslint-disable-next-line no-await-in-loop
      await fs.rm(sub, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (!best) {
    await fs.rm(baseDir, { recursive: true, force: true }).catch(() => {});
    throw lastErr || new Error('Nao foi possivel baixar o video.');
  }
  // O chamador limpa `dir` (recursivo) -> devolvemos o baseDir e o path do melhor arquivo.
  return { ...best, dir: baseDir };
}

// Remove a pasta temporaria do download (sem lancar).
async function cleanupDir(dir) {
  if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

module.exports = {
  getYtDlpBin,
  isHttpUrl,
  normalizeUrl,
  downloadToTemp,
  cleanupDir,
};
