const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');

// Motor CLOUD: envia o audio para uma API compativel com o endpoint de
// transcricao da OpenAI (Groq e OpenAI usam o mesmo formato). SEM python/GPU.
// verbose_json devolve os segmentos com start/end (base para recortes).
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
  const segments = Array.isArray(data.segments)
    ? data.segments.map((s) => ({
      start: Math.round(Number(s.start) * 1000) / 1000,
      end: Math.round(Number(s.end) * 1000) / 1000,
      text: String(s.text || '').trim(),
    }))
    : [];
  return {
    text: String(data.text || '').trim(),
    language: data.language || null,
    duration: data.duration || null,
    segments,
  };
}

async function transcribeAudioFile(audioPath, { languageHint = 'pt' } = {}) {
  const cfg = getProviderConfig();
  const apiKey = process.env[cfg.keyEnv];
  if (!apiKey) throw new Error(`${cfg.keyEnv} nao configurada no .env (motor whisper API "${cfg.name}")`);

  const model = process.env.WHISPER_API_MODEL || cfg.defaultModel;
  const baseURL = process.env.WHISPER_API_BASE_URL || cfg.baseURL;

  const form = new FormData();
  form.append('file', fs.createReadStream(audioPath));
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  if (languageHint) form.append('language', languageHint);

  const { data } = await axios.post(`${baseURL}/audio/transcriptions`, form, {
    headers: { ...form.getHeaders(), Authorization: `Bearer ${apiKey}` },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    timeout: Number(process.env.WHISPER_API_TIMEOUT_MS) || 600000,
  });

  return normalize(data);
}

// A API e stateless (request unico); nao ha processo local para matar.
function killActiveTranscription() {
  return false;
}

module.exports = { transcribeAudioFile, killActiveTranscription };
