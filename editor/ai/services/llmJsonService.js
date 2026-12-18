const axios = require('axios');
const Anthropic = require('@anthropic-ai/sdk');

// Motor GENERICO "prompt -> JSON estruturado" com cadeia de provedores (Groq/Gemini/
// Grok gratuitos primeiro, Claude pago por ultimo). Reaproveitado por qualquer feature
// que precise de saida JSON de LLM (ex.: sugestao de recortes - Fase 9). O videoSummary
// mantem sua propria copia por ter tool-use especifico; aqui a saida e sempre JSON.
//
// Config: LLM_JSON_PROVIDERS (default cai em VIDEO_SUMMARY_PROVIDERS, depois "groq,gemini,claude").

const KNOWN_PROVIDERS = ['groq', 'grok', 'gemini', 'claude'];

const DEFAULT_MODELS = {
  claude: process.env.LLM_JSON_CLAUDE_MODEL || process.env.ANTHROPIC_MODEL || 'claude-sonnet-5',
  gemini: process.env.LLM_JSON_GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  groq: process.env.LLM_JSON_GROQ_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  grok: process.env.LLM_JSON_GROK_MODEL || process.env.GROK_MODEL || 'grok-2-latest',
};

const PROVIDER_KEY_ENV = {
  claude: () => process.env.ANTHROPIC_API_KEY,
  gemini: () => process.env.GEMINI_API_KEY,
  groq: () => process.env.GROQ_API_KEY,
  grok: () => process.env.GROK_API_KEY || process.env.XAI_API_KEY,
};

function getProviderChain() {
  const raw = process.env.LLM_JSON_PROVIDERS || process.env.VIDEO_SUMMARY_PROVIDERS || 'groq,gemini,claude';
  return raw.split(',').map((p) => p.trim().toLowerCase()).filter((p) => KNOWN_PROVIDERS.includes(p));
}

function hasConfiguredProvider() {
  return getProviderChain().some((p) => !!PROVIDER_KEY_ENV[p]());
}

function extractJson(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error(`Falha ao parsear JSON da resposta da LLM: ${err.message}`);
  }
}

// --- Provedores ---

// Provedores que enxergam imagens (opts.images). Os outros são pulados quando há imagem.
const VISION_PROVIDERS = new Set(['claude', 'gemini']);

/**
 * Com respostas grandes, o Claude às vezes manda um campo do tool-use como TEXTO com o JSON dentro
 * (ex.: moments: '{"moments":[...]}'). Campos que o schema diz serem lista/objeto são decodificados.
 */
function normalizeToolInput(input, schema) {
  const props = (schema && schema.properties) || {};
  const out = { ...input };
  for (const [key, def] of Object.entries(props)) {
    const value = out[key];
    if (typeof value !== 'string' || !['array', 'object'].includes(def && def.type)) continue;
    try {
      const parsed = extractJson(value);
      const unwrapped = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && key in parsed ? parsed[key] : parsed;
      if (def.type === 'array' ? Array.isArray(unwrapped) : unwrapped && typeof unwrapped === 'object') out[key] = unwrapped;
    } catch { /* fica como veio: quem chamou valida */ }
  }
  return out;
}

async function callClaude(system, user, { tool, maxTokens, images = [] }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY não configurada no .env');
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: DEFAULT_MODELS.claude,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
    messages: [{
      role: 'user',
      content: images.length
        ? [
          ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } })),
          { type: 'text', text: `${user}\n\nUse a ferramenta ${tool.name} para entregar o resultado.` },
        ]
        : `${user}\n\nUse a ferramenta ${tool.name} para entregar o resultado.`,
    }],
  });
  const block = response.content.find((b) => b.type === 'tool_use' && b.name === tool.name);
  if (block && block.input && typeof block.input === 'object') return normalizeToolInput(block.input, tool.input_schema);
  const raw = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!raw) throw new Error('Claude não retornou nem tool_use nem texto');
  return extractJson(raw);
}

// Gemini sobrecarregado (503) ou no limite por minuto (429): espera e tenta de novo antes de passar adiante.
const GEMINI_RETRY_STATUS = new Set([429, 500, 503]);
const GEMINI_RETRY_DELAYS_MS = [2000, 5000];
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function callGemini(system, user, opts) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await callGeminiOnce(system, user, opts);
    } catch (err) {
      const status = err?.response?.status;
      if (!GEMINI_RETRY_STATUS.has(status) || attempt >= GEMINI_RETRY_DELAYS_MS.length) throw err;
      console.warn(`[llmJson] gemini ${status}: tentando de novo em ${GEMINI_RETRY_DELAYS_MS[attempt] / 1000} s`);
      // eslint-disable-next-line no-await-in-loop
      await sleep(GEMINI_RETRY_DELAYS_MS[attempt]);
    }
  }
}

// Vídeo inteiro (só Gemini): olha 2 quadros por segundo + o som; precisa de mais tempo de resposta.
const VIDEO_FPS = 2;
const VIDEO_TIMEOUT_MS = 240000;

async function callGeminiOnce(system, user, { maxTokens, images = [], videos = [], temperature = 0.4, thinking = 0, model: chosen, videoTimeoutMs }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada no .env');
  const model = chosen || DEFAULT_MODELS.gemini;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const { data } = await axios.post(
    url,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{
        role: 'user',
        parts: [
          ...videos.map((v) => ({ inline_data: { mime_type: v.mime, data: v.data }, video_metadata: { fps: VIDEO_FPS } })),
          ...images.map((img) => ({ inline_data: { mime_type: img.mime, data: img.data } })),
          { text: user },
        ],
      }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
        // Raciocínio: desligado por padrão (rápido); o estudo de vídeo liga para olhar com cuidado.
        maxOutputTokens: maxTokens + thinking,
        thinkingConfig: { thinkingBudget: thinking },
      },
    },
    { timeout: videos.length ? (videoTimeoutMs || VIDEO_TIMEOUT_MS) : 60000, headers: { 'Content-Type': 'application/json' } }
  );
  const candidate = data?.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text).join('') || '';
  if (!text) throw new Error(`Gemini retornou resposta vazia (finishReason: ${candidate?.finishReason || 'desconhecido'})`);
  return extractJson(text);
}

async function callOpenAICompatible(baseURL, apiKey, model, system, user) {
  const { data } = await axios.post(
    `${baseURL}/chat/completions`,
    {
      model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    },
    { timeout: 60000, headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' } }
  );
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('Resposta vazia do provedor');
  return extractJson(text);
}

async function callGroq(system, user) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY não configurada no .env');
  return callOpenAICompatible('https://api.groq.com/openai/v1', apiKey, DEFAULT_MODELS.groq, system, user);
}

async function callGrok(system, user) {
  const apiKey = process.env.GROK_API_KEY || process.env.XAI_API_KEY;
  if (!apiKey) throw new Error('GROK_API_KEY (xAI) não configurada no .env');
  return callOpenAICompatible('https://api.x.ai/v1', apiKey, DEFAULT_MODELS.grok, system, user);
}

/**
 * Chama a cadeia de provedores e devolve o objeto JSON parseado.
 * @param {object} opts
 * @param {string} opts.system  system prompt (deve descrever o formato JSON esperado p/ os provedores nao-Claude).
 * @param {string} opts.user    mensagem do usuario.
 * @param {object} opts.tool    definicao de tool ({ name, description, input_schema }) usada no tool-use do Claude.
 * @param {number} [opts.maxTokens=3072]
 * @param {{ mime: string, data: string }[]} [opts.images] imagens em base64 (só provedores com visão).
 * @param {{ mime: string, data: string }[]} [opts.videos] vídeos curtos em base64 — só o Gemini assiste; os outros usam as imagens.
 * @param {string[]} [opts.providers] ordem própria desta chamada (senão, LLM_JSON_PROVIDERS).
 */
async function generateJson({
  system, user, tool, maxTokens = 3072, images = [], videos = [], providers, temperature, thinking, geminiModel, videoTimeoutMs,
}) {
  const chain = Array.isArray(providers) && providers.length
    ? providers.map((p) => String(p).trim().toLowerCase()).filter((p) => KNOWN_PROVIDERS.includes(p))
    : getProviderChain();
  if (!chain.length) throw new Error(`Nenhum provedor válido. Use: ${KNOWN_PROVIDERS.join(', ')}`);

  const errors = [];
  for (const provider of chain) {
    if (images.length && !VISION_PROVIDERS.has(provider)) continue; // sem visão
    if (!PROVIDER_KEY_ENV[provider]()) {
      console.warn(`[llmJson] provedor "${provider}" sem chave configurada, pulando`);
      continue;
    }
    try {
      let parsed;
      if (provider === 'claude') parsed = await callClaude(system, user, { tool, maxTokens, images });
      else if (provider === 'gemini') parsed = await callGemini(system, user, { maxTokens, images, videos, ...(Number.isFinite(temperature) ? { temperature } : {}), ...(Number.isFinite(thinking) && thinking > 0 ? { thinking: Math.min(8192, Math.round(thinking)) } : {}), ...(typeof geminiModel === 'string' && /^gemini-[a-z0-9.-]+$/.test(geminiModel) ? { model: geminiModel } : {}), ...(Number.isFinite(videoTimeoutMs) && videoTimeoutMs > 0 ? { videoTimeoutMs } : {}) });
      else if (provider === 'groq') parsed = await callGroq(system, user);
      else parsed = await callGrok(system, user);

      if (!parsed || typeof parsed !== 'object') throw new Error('resposta nao e um objeto JSON');
      if (errors.length) {
        console.log(`[llmJson] gerado via "${provider}" após falha de: ${errors.map((e) => e.provider).join(', ')}`);
      }
      return { parsed, provider, model: DEFAULT_MODELS[provider] };
    } catch (err) {
      console.warn(`[llmJson] provedor "${provider}" falhou: ${err.message}`);
      errors.push({ provider, message: err.message });
    }
  }
  const detail = errors.map((e) => `${e.provider}: ${e.message}`).join(' | ');
  throw new Error(`Falha ao gerar JSON em todos os provedores (${detail || 'nenhum provedor tentado'})`);
}

module.exports = {
  generateJson,
  normalizeToolInput,
  getProviderChain,
  hasConfiguredProvider,
};
