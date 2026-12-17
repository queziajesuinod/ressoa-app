const { spawn } = require('child_process');

/**
 * Encerra o processo E os filhos (o yt-dlp dispara o ffmpeg para muxar). No Windows,
 * `kill()` não derruba os filhos, por isso usamos `taskkill /T`.
 * @param {import('child_process').ChildProcess} proc
 */
function killTree(proc) {
  if (!proc || proc.exitCode !== null || !proc.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      .on('error', () => proc.kill());
    return;
  }
  // mac/Linux: o processo foi criado com detached:true (grupo próprio) -> mata o grupo
  // inteiro (worker do PyInstaller + ffmpeg). Sem grupo, cai no kill simples.
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch (_) {
    proc.kill('SIGKILL');
  }
}

/** Opções de spawn que permitem matar a árvore inteira depois (ver killTree). */
const SPAWN_GROUP = { detached: process.platform !== 'win32', windowsHide: true };

// Saída sempre em UTF-8 (yt-dlp é Python; evita codepage legada no Windows).
const UTF8_ENV = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };

/**
 * Roda um binário e coleta a saída. Rejeita com mensagem clara se não existir ou falhar.
 * @param {string} bin
 * @param {string[]} args
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
function runProcess(bin, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: UTF8_ENV, ...SPAWN_GROUP });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      killTree(proc);
      reject(new Error(`${bin} demorou demais e foi encerrado.`));
    }, timeoutMs);
    proc.stdout.setEncoding('utf8'); // decodifica sem quebrar caracteres entre chunks
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (c) => { stdout += c; });
    proc.stderr.on('data', (c) => { stderr += c; });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err.code === 'ENOENT' ? new Error(`Binário não encontrado: ${bin}`) : err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${bin} saiu com código ${code}: ${(stderr || stdout).slice(-400)}`));
    });
  });
}

module.exports = {
  runProcess, killTree, SPAWN_GROUP, UTF8_ENV,
};
