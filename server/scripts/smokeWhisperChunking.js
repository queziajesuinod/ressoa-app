/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const axios = require('axios');

// Força o caminho de CHUNKING do motor API (sem rede: axios.post mockado).
process.env.WHISPER_ENGINE = 'api';
process.env.WHISPER_API_PROVIDER = 'groq';
process.env.GROQ_API_KEY = 'dummy-key';
process.env.WHISPER_API_MAX_DIRECT_BYTES = '1'; // qualquer audio cai no chunking
process.env.WHISPER_API_CHUNK_SECONDS = '2'; // blocos de 2s

const ffmpeg = require('../services/ffmpegService');
const apiProvider = require('../services/transcription/whisperApiProvider');

// Valida a divisao em blocos do audio grande (correcao do HTTP 413):
// audio de ~6s -> 3 blocos de 2s; timestamps deslocados por bloco; texto concatenado;
// progresso chega a 100. HTTP mockado (sem chamar a API real). Requer FFmpeg.
// Roda: npm run smoke:whisper-chunking

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

function makeTestAudio(outPath, seconds) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
      '-ac', '1', '-ar', '16000', '-b:a', '64k', outPath,
    ];
    const proc = spawn(ffmpeg.getFfmpegBin(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg falhou: ${stderr.slice(-200)}`))));
  });
}

async function main() {
  if (!(await ffmpeg.isAvailable())) throw new Error('FFmpeg indisponível — necessário para este smoke.');

  const audioPath = path.join(os.tmpdir(), `ressoa-chunk-${Date.now()}.mp3`);
  await makeTestAudio(audioPath, 6); // 6s -> 3 blocos de 2s

  // Mock do HTTP: cada bloco "transcreve" um segmento local [0,2].
  let calls = 0;
  const realPost = axios.post;
  axios.post = async () => {
    calls += 1;
    return {
      data: {
        text: `parte${calls}`,
        language: 'pt',
        duration: 2,
        segments: [{ start: 0, end: 2, text: `parte${calls}` }],
      },
    };
  };

  const progress = [];
  try {
    const result = await apiProvider.transcribeAudioFile(audioPath, {
      languageHint: 'pt',
      onProgress: (evt) => progress.push(evt.percent),
    });

    assert(calls === 3, `esperava 3 chamadas (3 blocos), veio ${calls}`);
    assert(result.segments.length === 3, `esperava 3 segmentos, veio ${result.segments.length}`);
    // Timestamps deslocados por bloco: 0, 2, 4.
    assert(result.segments[0].start === 0, `bloco 1 start deveria ser 0, veio ${result.segments[0].start}`);
    assert(result.segments[1].start === 2, `bloco 2 start deveria ser 2, veio ${result.segments[1].start}`);
    assert(result.segments[2].start === 4, `bloco 3 start deveria ser 4, veio ${result.segments[2].start}`);
    assert(result.segments[2].end === 6, `bloco 3 end deveria ser 6, veio ${result.segments[2].end}`);
    assert(result.text === 'parte1 parte2 parte3', `texto concatenado errado: "${result.text}"`);
    assert(result.language === 'pt', 'language deveria ser pt');
    assert(progress[progress.length - 1] === 100, `progresso final deveria ser 100, veio ${progress[progress.length - 1]}`);
    console.log('[smoke] chunking OK (3 blocos, timestamps deslocados 0/2/4, texto concatenado, progresso 100).');
  } finally {
    axios.post = realPost;
    fs.rmSync(audioPath, { force: true });
  }

  console.log('\n✅ HTTP 413 corrigido: audios grandes sao transcritos em blocos com timestamps remontados.');
}

main().catch((err) => {
  console.error('❌ smoke whisper-chunking falhou:', err.message);
  process.exit(1);
});
