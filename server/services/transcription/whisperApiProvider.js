const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const FormData = require('form-data');
const ffmpeg = require('../ffmpegService');

// Motor CLOUD: envia o audio para uma API compativel com o endpoint de
// transcricao da OpenAI (Groq e OpenAI usam o mesmo formato). SEM python/GPU.
// verbose_json devolve os segmentos com start/end (base para recortes).
//
// Audios grandes (> ~25MB) estouram o limite da API (HTTP 413). Por isso, acima de
// WHISPER_API_MAX_DIRECT_BYTES o audio e dividido em blocos de WHISPER_API_CHUNK_SECONDS
// e transcrito em partes, com os timestamps dos segmentos deslocados por bloco.
//
// Config:
//   WHISPER_API_PROVIDER   groq | openai            (default: groq)
//   WHISPER_API_MODEL      override do modelo        (default: whisper-large-v3)
//   GROQ_API_KEY / OPENAI_API_KEY  chave do provedor
//   WHISPER_API_BASE_URL   override do endpoint base (opcional)

const PROVIDERS = {
  groq: {
    baseURL: 'https://api.groq.com/openai/v1',
    defaultModel: 'whisper-large-v3',
    keyEnv: 'GROQ_API_KEY',
  },
  openai: {
    baseURL: 'https://api.openai.com/v1',
    defaultModel: 'whisper-1',
    keyEnv: 'OPENAI_API_KEY',
  },
};

function getProviderConfig() {
  const name = (process.env.WHISPER_API_PROVIDER || 'groq').toLowerCase();
  const cfg = PROVIDERS[name];
  if (!cfg) throw new Error(`WHISPER_API_PROVIDER invalido: "${name}". Use: groq | openai`);
  return { name, ...cfg };
}

// Normaliza a resposta verbose_json para o mesmo contrato do motor local:
// { text, language, duration, segments: [{ start, end, text }] }.
function normalize(data) {
  const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
  const segments = Array.isArray(data.segments)
    ? data.segments.map((s) => ({ start: r3(s.start), end: r3(s.end), text: String(s.text || '').trim() }))
    : [];
  const words = Array.isArray(data.words)
    ? data.words
      .map((w) => ({ word: String(w.word || '').trim(), start: r3(w.start), end: r3(w.end) }))
      .filter((w) => w.word && Number.isFinite(w.start) && Number.isFinite(w.end))
    : [];
  return {
    text: String(data.text || '').trim(),
    language: data.language || null,
    duration: data.duration || null,
    segments,
    words,
  };
}

// Uma unica chamada a API de transcricao (um arquivo de audio dentro do limite).
async function transcribeOne(audioPath, { languageHint = 'pt' } = {}) {
  const cfg = getProviderConfig();
  const apiKey = process.env[cfg.keyEnv];
  if (!apiKey) throw new Error(`${cfg.keyEnv} nao configurada no .env (motor whisper API "${cfg.name}")`);

  const model = process.env.WHISPER_API_MODEL || cfg.defaultModel;
  const baseURL = process.env.WHISPER_API_BASE_URL || cfg.baseURL;

  const form = new FormData();
  form.append('file', fs.createReadStream(audioPath));
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  // Pede timestamps por SEGMENTO e por PALAVRA (base p/ legenda sincronizada).
  form.append('timestamp_granularities[]', 'segment');
  form.append('timestamp_granularities[]', 'word');
  if (languageHint) form.append('language', languageHint);

  try {
    const { data } = await axios.post(`${baseURL}/audio/transcriptions`, form, {
      headers: { ...form.getHeaders(), Authorization: `Bearer ${apiKey}` },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      timeout: Number(process.env.WHISPER_API_TIMEOUT_MS) || 600000,
    });
    return normalize(data);
  } catch (err) {
    const status = err.response && err.response.status;
    if (status === 413) {
      throw new Error('Audio grande demais para a API de transcricao (HTTP 413). Reduza WHISPER_API_CHUNK_SECONDS.');
    }
    // Extrai a mensagem de erro da API (ex.: modelo inexistente) para o log ficar claro.
    const apiMsg = err.response && err.response.data
      && (err.response.data.error?.message || err.response.data.error || err.response.data.message);
    if (apiMsg) {
      throw new Error(`API de transcricao "${cfg.name}" (HTTP ${status}) modelo "${model}": ${apiMsg}`);
    }
    throw err;
  }
}

// Extrai um bloco [start, start+dur) do audio para um arquivo temporario (re-encode leve).
async function extractChunk(audioPath, start, dur) {
  const out = path.join(os.tmpdir(), `whisper-chunk-${crypto.randomBytes(4).toString('hex')}.mp3`);
  await ffmpeg.runFfmpeg([
    '-ss', String(start),
    '-i', audioPath,
    '-t', String(dur),
    '-ac', '1', '-ar', '16000', '-b:a', '64k',
    '-y', out,
  ]);
  return out;
}

// Transcreve audios grandes em blocos, deslocando os timestamps de cada bloco.
async function transcribeChunked(audioPath, opts) {
  const chunkSeconds = Number(process.env.WHISPER_API_CHUNK_SECONDS) || 480; // 8 min (~4MB @ 64kbps)
  const duration = await ffmpeg.probeDurationSeconds(audioPath);
  if (!duration) {
    // Sem duracao nao da para fatiar com seguranca; tenta direto (pode falhar com 413).
    return transcribeOne(audioPath, opts);
  }

  const nChunks = Math.ceil(duration / chunkSeconds);
  console.log(`[whisper:api] audio de ${Math.round(duration)}s -> ${nChunks} bloco(s) de ${chunkSeconds}s`);

  const allSegments = [];
  const allWords = [];
  const texts = [];
  let language = null;
  const r3 = (n) => Math.round(n * 1000) / 1000;

  for (let i = 0; i < nChunks; i += 1) {
    const start = i * chunkSeconds;
    const dur = Math.min(chunkSeconds, duration - start);
    // eslint-disable-next-line no-await-in-loop
    const chunkPath = await extractChunk(audioPath, start, dur);
    try {
      // eslint-disable-next-line no-await-in-loop
      const part = await transcribeOne(chunkPath, opts);
      if (part.text) texts.push(part.text.trim());
      if (!language && part.language) language = part.language;
      for (const s of part.segments || []) {
        allSegments.push({ start: r3(s.start + start), end: r3(s.end + start), text: s.text });
      }
      for (const w of part.words || []) {
        allWords.push({ word: w.word, start: r3(w.start + start), end: r3(w.end + start) });
      }
    } finally {
      // eslint-disable-next-line no-await-in-loop
      await fsp.unlink(chunkPath).catch(() => {});
    }
    if (opts && typeof opts.onProgress === 'function') {
      opts.onProgress({ event: 'progress', percent: Math.round(((i + 1) / nChunks) * 100) });
    }
  }

  return {
    text: texts.join(' ').trim(),
    language: language || (opts && opts.languageHint) || 'pt',
    duration,
    segments: allSegments,
    words: allWords,
  };
}

async function transcribeAudioFile(audioPath, opts = {}) {
  const maxDirect = Number(process.env.WHISPER_API_MAX_DIRECT_BYTES) || 24 * 1024 * 1024;
  let size = 0;
  try { size = fs.statSync(audioPath).size; } catch (_) { size = 0; }

  if (size > maxDirect) {
    return transcribeChunked(audioPath, opts);
  }
  return transcribeOne(audioPath, opts);
}

// A API e stateless (request unico); nao ha processo local para matar.
function killActiveTranscription() {
  return false;
}

module.exports = { transcribeAudioFile, killActiveTranscription };
