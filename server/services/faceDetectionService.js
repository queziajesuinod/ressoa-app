const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// Detecção do rosto do orador via OpenCV (script python detect_faces.py). Usado pelo
// "Centralizar orador" do editor. Requer Python 3.11/3.12 + `pip install opencv-python`.
// Config: FACE_PYTHON_PATH (cai em WHISPER_PYTHON_PATH, depois python/python3).

const SCRIPT = path.join(__dirname, '..', 'scripts', 'detect_faces.py');

function getPythonBin() {
  return process.env.FACE_PYTHON_PATH
    || process.env.WHISPER_PYTHON_PATH
    || (process.platform === 'win32' ? 'python' : 'python3');
}

// Roda o script e devolve o objeto JSON parseado (a última linha do stdout).
function runDetect(videoPath, start, end, samples) {
  return new Promise((resolve, reject) => {
    const bin = getPythonBin();
    const proc = spawn(bin, [SCRIPT, videoPath, String(start), String(end), String(samples)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    proc.stdout.on('data', (c) => { out += c.toString(); });
    proc.stderr.on('data', (c) => { err += c.toString(); });
    proc.on('error', (e) => {
      reject(e.code === 'ENOENT'
        ? new Error(`Python não encontrado (${bin}). Ajuste FACE_PYTHON_PATH.`)
        : e);
    });
    proc.on('close', () => {
      const line = out.trim().split('\n').filter(Boolean).pop();
      try {
        resolve(JSON.parse(line));
      } catch (_) {
        reject(new Error(`Detecção de rosto falhou: ${(err || out).slice(-300) || 'sem saída'}`));
      }
    });
  });
}

// Converte o box do rosto (frações 0..1) num recorte que ENQUADRA a pessoa (cabeça +
// ombros), centralizado no rosto. Clampa para não estourar a borda.
function faceBoxToSpeakerCrop(box) {
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const cx = box.x + box.w / 2;
  const w = clamp01(box.w * 2.4);
  const h = clamp01(box.h * 3.0);
  let x = clamp01(cx - w / 2);
  let y = clamp01(box.y - box.h * 0.6); // um pouco acima da testa
  const fw = Math.min(w, 1 - x);
  const fh = Math.min(h, 1 - y);
  x = Math.min(x, 1 - fw);
  y = Math.min(y, 1 - fh);
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    x: round(x), y: round(y), w: round(fw), h: round(fh),
  };
}

// Detecta o rosto no trecho e devolve { found, speakerCrop, faceBox }. Lança erro
// amigável quando o ambiente não está pronto (sem opencv/python) ou não há rosto.
async function detectSpeakerCrop(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Detecção indisponível: envie o vídeo completo para o servidor.');
  }

  const start = Math.max(0, Number(clip.startSeconds) || 0);
  const end = Number(clip.endSeconds) || (start + 1);
  const result = await runDetect(video.videoPath, start, end, 12);

  if (!result || !result.found) {
    const code = result && result.error;
    if (code === 'cv2_missing') {
      throw new Error('OpenCV não está instalado no servidor. Instale com "pip install opencv-python" (Python 3.11/3.12) e ajuste FACE_PYTHON_PATH.');
    }
    if (code === 'no_face') {
      throw new Error('Não detectei um rosto neste trecho. Posicione o orador manualmente arrastando o retângulo.');
    }
    if (code === 'open_failed') {
      throw new Error('Não consegui abrir o vídeo para detecção.');
    }
    throw new Error(`Falha na detecção de rosto${result && result.detail ? `: ${result.detail}` : ''}.`);
  }

  return {
    found: true,
    faceBox: result.box,
    speakerCrop: faceBoxToSpeakerCrop(result.box),
    detections: result.detections,
  };
}

module.exports = {
  detectSpeakerCrop,
  faceBoxToSpeakerCrop,
  getPythonBin,
  runDetect,
};
