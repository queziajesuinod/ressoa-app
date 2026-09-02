const { spawn } = require('child_process');
const path = require('path');

// Matting do SUJEITO (pessoa) para o efeito "texto atrás do sujeito". Dispara o script
// Python (RobustVideoMatting/torch) que recebe o vídeo 9:16 SEM legenda e devolve um
// vídeo com ALFA (só a pessoa recortada). Config: MATTE_PYTHON_PATH (cai em FACE_PYTHON_PATH).

const SCRIPT = path.join(__dirname, '..', 'scripts', 'matte_subject.py');

function getPythonBin() {
  return process.env.MATTE_PYTHON_PATH
    || process.env.FACE_PYTHON_PATH
    || process.env.WHISPER_PYTHON_PATH
    || (process.platform === 'win32' ? 'python' : 'python3');
}

// Gera a camada da pessoa (ProRes 4444 com alfa) a partir do baseVideo (layout 9:16).
function matteSubject(baseVideoPath, outMovPath, { procHeight } = {}) {
  return new Promise((resolve, reject) => {
    const bin = getPythonBin();
    const args = [SCRIPT, baseVideoPath, outMovPath];
    const ph = Number(procHeight) || Number(process.env.MATTE_PROC_HEIGHT) || 960;
    args.push('--proc-height', String(ph));
    // Limita as threads do torch/ffmpeg do matting p/ não saturar a CPU (o player-fonte no
    // editor travava). Ajuste com MATTE_THREADS (padrão 2).
    const mt = String(Math.max(1, Number(process.env.MATTE_THREADS) || 2));
    const env = {
      ...process.env, OMP_NUM_THREADS: mt, MKL_NUM_THREADS: mt, OPENBLAS_NUM_THREADS: mt,
    };
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    let out = '';
    let err = '';
    proc.stdout.on('data', (c) => { out += c.toString(); });
    proc.stderr.on('data', (c) => { err += c.toString(); });
    proc.on('error', (e) => reject(e.code === 'ENOENT'
      ? new Error(`Python não encontrado (${bin}). Ajuste MATTE_PYTHON_PATH/FACE_PYTHON_PATH e instale torch.`)
      : e));
    proc.on('close', () => {
      const line = out.trim().split('\n').filter(Boolean).pop();
      let res = null;
      try { res = JSON.parse(line); } catch (_) { res = null; }
      if (res && res.ok) return resolve(res);
      const msg = (res && res.error) || (err || '').slice(-300) || 'sem saída';
      return reject(new Error(`Matting do sujeito falhou: ${msg}`));
    });
  });
}

module.exports = { matteSubject, getPythonBin };
