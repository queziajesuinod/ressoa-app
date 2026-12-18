const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');
const crypto = require('crypto');

// Wrapper minimalista sobre ffmpeg/ffprobe (binarios do sistema). Usado no upload de
// video (Fase 7) para extrair audio compacto para a transcricao e medir a duracao.
// Os caminhos dos binarios sao configuraveis via FFMPEG_PATH / FFPROBE_PATH.

function getFfmpegBin() {
  return process.env.FFMPEG_PATH || 'ffmpeg';
}

function getFfprobeBin() {
  return process.env.FFPROBE_PATH || 'ffprobe';
}

// Roda um binario e resolve com o stdout; rejeita com stderr em erro. `bin` ENOENT
// vira uma mensagem clara (binario ausente no servidor).
function run(bin, args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], cwd });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c) => { stdout += c.toString(); });
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(new Error(`"${bin}" nao encontrado no servidor. Instale o FFmpeg ou ajuste FFMPEG_PATH/FFPROBE_PATH.`));
      } else {
        reject(err);
      }
    });
    proc.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${path.basename(bin)} falhou (exit ${code}): ${stderr.slice(-500)}`));
    });
  });
}

// Extrai a trilha de audio de um video para MP3 mono 16kHz (leve, ideal para Whisper).
// Escreve em `outPath` (sobrescreve). Retorna outPath.
async function extractAudio(videoPath, outPath) {
  await run(getFfmpegBin(), [
    '-y',
    '-i', videoPath,
    '-vn', // descarta o video
    '-ac', '1', // mono
    '-ar', '16000', // 16kHz
    '-b:a', '64k',
    outPath,
  ]);
  return outPath;
}

// Extrai o audio para um arquivo temporario e devolve o caminho (o chamador move/limpa).
async function extractAudioToTemp(videoPath) {
  const outPath = path.join(os.tmpdir(), `ressoa-extract-${crypto.randomBytes(4).toString('hex')}.mp3`);
  await extractAudio(videoPath, outPath);
  return outPath;
}

// Duracao em segundos (inteiro) via ffprobe. Retorna null se nao conseguir medir.
async function probeDurationSeconds(mediaPath) {
  try {
    const out = await run(getFfprobeBin(), [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      mediaPath,
    ]);
    const seconds = Number(String(out).trim());
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null;
  } catch (_) {
    return null;
  }
}

// Executa o ffmpeg com args arbitrarios (usado por preview/render). Resolve com stdout.
// `cwd` permite referir arquivos de filtro (.ass) por nome relativo (escape no Windows).
async function runFfmpeg(args, { cwd } = {}) {
  return run(getFfmpegBin(), args, { cwd });
}

// Executa o ffmpeg reportando progresso (parseia "time=" do stderr contra a duracao).
// `cwd` permite passar arquivos de filtro (ex.: .ass) por nome relativo, evitando o
// inferno de escapar caminhos com ":" no Windows dentro do filtergraph.
function runFfmpegWithProgress(args, {
  cwd, durationSeconds, onProgress, onSpawn,
} = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegBin(), args, { stdio: ['ignore', 'ignore', 'pipe'], cwd });
    if (onSpawn) onSpawn(proc); // expõe o processo p/ cancelamento (kill)
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      if (onProgress && durationSeconds > 0) {
        const re = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/g;
        let m;
        let last = null;
        // eslint-disable-next-line no-cond-assign
        while ((m = re.exec(text)) !== null) last = m;
        if (last) {
          const sec = (Number(last[1]) * 3600) + (Number(last[2]) * 60) + parseFloat(last[3]);
          onProgress(Math.min(99, Math.max(0, Math.round((sec / durationSeconds) * 100))));
        }
      }
    });
    proc.on('error', (err) => {
      reject(err.code === 'ENOENT'
        ? new Error(`"${getFfmpegBin()}" nao encontrado. Instale o FFmpeg ou ajuste FFMPEG_PATH.`)
        : err);
    });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg falhou (exit ${code}): ${stderr.slice(-800)}`));
    });
  });
}

// Verifica se o ffmpeg esta disponivel (usado para degradar com aviso claro).
async function isAvailable() {
  try {
    await run(getFfmpegBin(), ['-version']);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  extractAudio,
  extractAudioToTemp,
  probeDurationSeconds,
  runFfmpeg,
  runFfmpegWithProgress,
  isAvailable,
  getFfmpegBin,
  getFfprobeBin,
};

// Limpa um arquivo temporario sem lancar (conveniencia para o chamador).
module.exports.cleanupTemp = async (p) => { if (p) await fs.unlink(p).catch(() => {}); };
