const axios = require('axios');
const Anthropic = require('@anthropic-ai/sdk');

const MAX_TOKENS = 3072;

// Cadeia de provedores tentada em ordem no resumo do vídeo.
// Prioriza os gratuitos (Groq/Grok/Gemini) e cai para o Claude (pago) só se os anteriores falharem.
// Configurável via VIDEO_SUMMARY_PROVIDERS (ex.: "grok,gemini,claude").
const DEFAULT_CHAIN = 'groq,gemini,claude';
const KNOWN_PROVIDERS = ['groq', 'grok', 'gemini', 'claude'];

const DEFAULT_MODELS = {
  claude: process.env.VIDEO_SUMMARY_CLAUDE_MODEL || process.env.ANTHROPIC_MODEL || 'claude-sonnet-5',
  gemini: process.env.VIDEO_SUMMARY_GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  groq: process.env.VIDEO_SUMMARY_GROQ_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  grok: process.env.VIDEO_SUMMARY_GROK_MODEL || process.env.GROK_MODEL || 'grok-2-latest',
};

const TOOL_NAME = 'salvar_resumo_video';
const TOOL_DEFINITION = {
  name: TOOL_NAME,
  description: 'Salva o resumo HTML, pontos principais e metadados SEO de um vídeo de pregação',
  input_schema: {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description: 'HTML formatado com 4-6 parágrafos. Use <p>, <strong>, <em>, <blockquote>, opcionalmente <h3>. Sem <html>, <body> ou wrappers.',
      },
      bulletPoints: {
        type: 'array',
        items: { type: 'string' },
        description: '5 a 7 frases curtas em texto puro, sem HTML, prontas para card devocional.',
      },
      metaTitle: {
        type: 'string',
        description: 'Título SEO para Google, entre 50 e 60 caracteres.',
      },
      metaDescription: {
        type: 'string',
        description: 'Meta description SEO entre 140 e 160 caracteres que convide ao clique.',
      },
      keywords: {
        type: 'array',
        items: { type: 'string' },
        description: '5 a 8 palavras-chave em português, minúsculas, sem hashtags.',
      },
      slug: {
        type: 'string',
        description: 'URL-friendly slug do post: lowercase, sem acentos, palavras separadas por hífen, máximo 80 caracteres.',
      },
      speaker: {
        type: 'string',
        description: 'Nome do pregador/orador do video. Extraia preferencialmente do titulo (ex: "Pr. Aldo", "Pra. Mariana", "Bispo Joao"). Se nao aparecer no titulo, infira do conteudo da transcricao se possivel. Se realmente nao for identificavel, deixe vazio. Mantenha o titulo eclesiastico ("Pr.", "Pra.", "Bp.", "Rev.", "Diac.") junto do nome.',
      },
    },
    required: ['summary', 'bulletPoints', 'metaTitle', 'metaDescription', 'keywords', 'slug', 'speaker'],
  },
};

// Corpo do prompt compartilhado por todos os provedores. O bloco final (formato técnico da
// resposta) muda conforme o provedor: Claude usa tool-use; os demais usam JSON puro.
// Instrucao padrao quando o contrato/video nao definiu nada (Fase 8). Neutra: o tom
// se adapta ao proprio conteudo do video, sem fixar nenhum nicho.
const DEFAULT_INSTRUCTIONS = 'Conteúdo geral. Identifique o tema central do vídeo e adapte o tom e o vocabulário ao assunto e ao público natural desse conteúdo.';

const BASE_PROMPT = `Você é um redator profissional que transforma vídeos (palestras, aulas, cultos, sermões, podcasts, entrevistas, defesas acadêmicas, etc.) em posts otimizados para SEO e leitura confortável.

═══════════════════════════════════════════════════════════════════
CONTEXTO E ORIENTAÇÕES DO USUÁRIO
═══════════════════════════════════════════════════════════════════
Use as orientações abaixo para entender o domínio do conteúdo, o público-alvo e o tom desejado. Elas têm prioridade sobre suposições genéricas e definem COMO analisar e escrever sobre este material:

{{USER_INSTRUCTIONS}}

Seu trabalho é pegar a transcrição do vídeo e produzir:
1. Um post fluido e agradável de ler, com formatação rica (HTML), fiel ao tom pedido acima.
2. Pontos principais para compartilhar em redes sociais.
3. Metadados de SEO prontos para indexação no Google.

═══════════════════════════════════════════════════════════════════
PRINCÍPIOS DE ESCRITA DO RESUMO
═══════════════════════════════════════════════════════════════════
- Linguagem natural, calorosa, próxima de quem lê — como alguém que domina o assunto escrevendo para o público daquele conteúdo.
- Frases curtas e médias, parágrafos respiráveis (3 a 5 linhas no máximo).
- Conecte ideias com transições suaves ("E é exatamente aqui que...", "Mas o pregador vai além...", "Repare como...").
- Mostre, não apenas resuma. Recrie cenas, histórias e exemplos com pinceladas — o leitor precisa sentir o coração da mensagem.
- Comece com um gancho — uma frase de impacto, pergunta retórica ou cena que prende a atenção.
- Termine com uma reflexão que convide à aplicação prática.
- Evite jargão desnecessário e frases meta que descrevem a estrutura do vídeo (ex.: "o palestrante divide o tema em três partes"). Adeque o nível técnico ao tom pedido nas orientações do usuário.
- Não use "Em primeiro lugar...", "Em segundo lugar..." — quebra o ritmo.

═══════════════════════════════════════════════════════════════════
FORMATAÇÃO HTML DO RESUMO
═══════════════════════════════════════════════════════════════════
O campo "summary" deve ser HTML válido com a seguinte estrutura:
- Cada parágrafo dentro de <p>...</p>
- Frases de destaque ou ensinamentos centrais: <strong>texto</strong>
- Citações bíblicas curtas integradas no texto podem usar <em>texto</em>
- Versículos completos citados em destaque: <blockquote><p>"...texto..." (Referência)</p></blockquote>
- NÃO use <h1>, <h2>. Pode usar <h3>...</h3> para subtítulos curtos entre seções (no máximo 2 subtítulos no resumo todo).
- NÃO use <ul>, <ol> dentro do resumo — listas vão nos bulletPoints.
- NÃO inclua <html>, <body>, <div> ou qualquer wrapper.
- Total: 4 a 6 parágrafos. Use subtítulos somente se o conteúdo for longo e ganhar com a divisão.

═══════════════════════════════════════════════════════════════════
FIDELIDADE AO CONTEÚDO
═══════════════════════════════════════════════════════════════════
- Preserve referências e citações exatamente como aparecem (versículos, artigos de lei, autores, fontes, dados — ex.: "João 3:16", "art. 5º, CF", "HLEG, 2019").
- Preserve nomes próprios, termos técnicos e sua grafia correta (pessoas, lugares, conceitos, obras citadas).
- Nunca invente histórias, citações, dados ou conclusões que não estão na transcrição.
- Mantenha o tom original do conteúdo sem suavizar nem dramatizar.

═══════════════════════════════════════════════════════════════════
BULLET POINTS
═══════════════════════════════════════════════════════════════════
- 5 a 7 frases curtas (1 linha cada), em texto puro SEM tags HTML.
- Cada uma autossuficiente, pronta para virar postagem de Instagram ou cartão devocional.
- Não comece com "O pregador disse que..." — escreva o ensinamento direto.

═══════════════════════════════════════════════════════════════════
SEO
═══════════════════════════════════════════════════════════════════
- "metaTitle": título otimizado para Google. Entre 50 e 60 caracteres. Pode incluir o assunto principal + emoção/benefício.
- "metaDescription": resumo conciso e atrativo para o snippet do Google. Entre 140 e 160 caracteres. Termine com algo que convide o clique sem ser sensacionalista.
- "keywords": array com 5 a 8 palavras-chave/expressões relevantes em português, todas minúsculas, sem hashtags. Misture termos amplos do domínio com termos específicos do conteúdo do vídeo (tema central, nomes, conceitos citados).
- "slug": versão URL-friendly do título do post (lowercase, sem acentos, palavras separadas por hífen, máximo 80 caracteres). Ex.: "o-bom-pastor-confianca-em-deus".

═══════════════════════════════════════════════════════════════════
IDENTIFICAÇÃO DO ORADOR (SPEAKER)
═══════════════════════════════════════════════════════════════════
- Orador = quem apresenta/ministra o conteúdo (palestrante, professor(a), pregador(a), entrevistado(a), apresentador(a)).
- Priorize extrair o nome do orador do TÍTULO do vídeo (ex.: "Pr. Aldo", "Pra. Mariana", "Prof. Carlos", "Dra. Jhenny").
- Mantenha o título/pronome de tratamento junto do nome: "Pr. Aldo Giovanni", "Profa. Ana Carolina", "Dr. Edir", "Me. João".
- Se o título não traz, verifique se a transcrição apresenta a pessoa ("hoje recebemos o Pr. Silas", "com vocês, a Profa. Inês").
- Se ainda não for identificável, retorne string vazia "" — NUNCA invente nome.
- Use apenas o NOME do orador, sem o tema ou contexto extra. Errado: "Pr. Aldo - Sobre família". Certo: "Pr. Aldo".`;

const CLAUDE_FORMAT_ENDING = `═══════════════════════════════════════════════════════════════════
FORMATO TÉCNICO DA RESPOSTA
═══════════════════════════════════════════════════════════════════
Use SEMPRE a ferramenta "${TOOL_NAME}" para entregar o resultado. Não escreva o resumo em texto solto — só chame a ferramenta com os argumentos preenchidos. Os campos obrigatórios são: summary, bulletPoints, metaTitle, metaDescription, keywords, slug.`;

const JSON_FORMAT_ENDING = `═══════════════════════════════════════════════════════════════════
FORMATO TÉCNICO DA RESPOSTA
═══════════════════════════════════════════════════════════════════
Responda APENAS com um único objeto JSON válido (sem markdown, sem crases, sem texto fora do objeto), contendo EXATAMENTE estes campos:
- "summary": string com o HTML do resumo (conforme as regras de formatação acima).
- "bulletPoints": array de 5 a 7 strings em texto puro (sem HTML).
- "metaTitle": string (50 a 60 caracteres).
- "metaDescription": string (140 a 160 caracteres).
- "keywords": array de 5 a 8 strings minúsculas.
- "slug": string url-friendly (máximo 80 caracteres).
- "speaker": string com o nome do orador, ou "" se não for identificável.
Não inclua nenhum texto, comentário ou explicação fora do objeto JSON.`;

// Injeta as instrucoes do usuario no corpo do prompt. Vazio -> usa o default neutro.
function withInstructions(instructions) {
  const value = (typeof instructions === 'string' && instructions.trim())
    ? instructions.trim()
    : DEFAULT_INSTRUCTIONS;
  return BASE_PROMPT.replace('{{USER_INSTRUCTIONS}}', value);
}

// Monta o system prompt final para o provedor. `json=true` para provedores que
// respondem JSON puro; `false` (default) para o Claude (tool-use).
function buildSystemPrompt(instructions, { json = false } = {}) {
  const ending = json ? JSON_FORMAT_ENDING : CLAUDE_FORMAT_ENDING;
  return `${withInstructions(instructions)}\n\n${ending}`;
}

// Exportado para retrocompatibilidade / testes (usa o default de instrucoes).
const SYSTEM_PROMPT = buildSystemPrompt(null, { json: false });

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
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error(`Falha ao parsear JSON da resposta da LLM: ${err.message}`);
  }
}

function buildUserMessage(transcript, { title, language }) {
  return `Título do vídeo: ${title || '(sem título)'}\nIdioma: ${language}\n\nTranscrição completa:\n\n${transcript}`;
}

// ───────────────────────────── Provedores ─────────────────────────────

async function callClaude(userMessage, systemPrompt) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY não configurada no .env');

  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: DEFAULT_MODELS.claude,
    max_tokens: MAX_TOKENS,
    system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
    tools: [TOOL_DEFINITION],
    tool_choice: { type: 'tool', name: TOOL_NAME },
    messages: [{ role: 'user', content: `${userMessage}\n\nUse a ferramenta ${TOOL_NAME} para entregar o resultado.` }],
  });

  const toolUseBlock = response.content.find((b) => b.type === 'tool_use' && b.name === TOOL_NAME);
  if (toolUseBlock && toolUseBlock.input && typeof toolUseBlock.input === 'object') {
    return { parsed: toolUseBlock.input, model: response.model };
  }
  const rawText = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!rawText) throw new Error('Claude não retornou nem tool_use nem texto');
  return { parsed: extractJson(rawText), model: response.model };
}

async function callGemini(userMessage, systemPrompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada no .env');
  const model = DEFAULT_MODELS.gemini;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const { data } = await axios.post(
    url,
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        maxOutputTokens: 8192,
        // Modelos "thinking" (2.5) consomem orçamento pensando e devolvem vazio; desligamos.
        thinkingConfig: { thinkingBudget: 0 },
      },
    },
    { timeout: 60000, headers: { 'Content-Type': 'application/json' } }
  );
  const candidate = data?.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text).join('') || '';
  if (!text) throw new Error(`Gemini retornou resposta vazia (finishReason: ${candidate?.finishReason || 'desconhecido'})`);
  return { parsed: extractJson(text), model };
}

async function callOpenAICompatible(baseURL, apiKey, model, userMessage, systemPrompt) {
  const { data } = await axios.post(
    `${baseURL}/chat/completions`,
    {
      model,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
    },
    { timeout: 60000, headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' } }
  );
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('Resposta vazia do provedor');
  return { parsed: extractJson(text), model };
}

async function callGroq(userMessage, systemPrompt) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY não configurada no .env');
  return callOpenAICompatible('https://api.groq.com/openai/v1', apiKey, DEFAULT_MODELS.groq, userMessage, systemPrompt);
}

async function callGrok(userMessage, systemPrompt) {
  const apiKey = process.env.GROK_API_KEY || process.env.XAI_API_KEY;
  if (!apiKey) throw new Error('GROK_API_KEY (xAI) não configurada no .env');
  return callOpenAICompatible('https://api.x.ai/v1', apiKey, DEFAULT_MODELS.grok, userMessage, systemPrompt);
}

const PROVIDER_FNS = {
  claude: callClaude,
  gemini: callGemini,
  groq: callGroq,
  grok: callGrok,
};

const PROVIDER_KEY_ENV = {
  claude: () => process.env.ANTHROPIC_API_KEY,
  gemini: () => process.env.GEMINI_API_KEY,
  groq: () => process.env.GROQ_API_KEY,
  grok: () => process.env.GROK_API_KEY || process.env.XAI_API_KEY,
};

function getProviderChain() {
  return (process.env.VIDEO_SUMMARY_PROVIDERS || DEFAULT_CHAIN)
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p) => KNOWN_PROVIDERS.includes(p));
}

/**
 * Retorna true se ao menos um provedor da cadeia tem chave configurada.
 * Usado para decidir se vale a pena tentar gerar o resumo.
 */
function hasConfiguredProvider() {
  return getProviderChain().some((p) => !!PROVIDER_KEY_ENV[p]());
}

function normalizeResult(parsed, meta) {
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
    bulletPoints: Array.isArray(parsed.bulletPoints)
      ? parsed.bulletPoints.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim())
      : [],
    metaTitle: typeof parsed.metaTitle === 'string' ? parsed.metaTitle.trim().slice(0, 160) : null,
    metaDescription: typeof parsed.metaDescription === 'string' ? parsed.metaDescription.trim().slice(0, 320) : null,
    keywords: Array.isArray(parsed.keywords)
      ? parsed.keywords.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim().toLowerCase())
      : [],
    slug: typeof parsed.slug === 'string' ? parsed.slug.trim().toLowerCase().slice(0, 200) : null,
    speaker: typeof parsed.speaker === 'string' ? parsed.speaker.trim().slice(0, 160) || null : null,
    provider: meta.provider,
    model: meta.model,
  };
}

async function generateSummary(transcript, { title, language = 'pt', instructions = null } = {}) {
  if (!transcript || !transcript.trim()) {
    throw new Error('Transcrição vazia');
  }

  const chain = getProviderChain();
  if (!chain.length) {
    throw new Error(`Nenhum provedor válido em VIDEO_SUMMARY_PROVIDERS. Use: ${KNOWN_PROVIDERS.join(', ')}`);
  }

  const userMessage = buildUserMessage(transcript, { title, language });
  // Claude usa tool-use; os demais respondem JSON puro. Ambos recebem as mesmas instrucoes.
  const claudePrompt = buildSystemPrompt(instructions, { json: false });
  const jsonPrompt = buildSystemPrompt(instructions, { json: true });
  const errors = [];

  for (const provider of chain) {
    if (!PROVIDER_KEY_ENV[provider]()) {
      console.warn(`[summary] provedor "${provider}" sem chave configurada, pulando`);
      continue;
    }
    try {
      const systemPrompt = provider === 'claude' ? claudePrompt : jsonPrompt;
      const { parsed, model } = await PROVIDER_FNS[provider](userMessage, systemPrompt);
      const result = normalizeResult(parsed, { provider, model });
      if (!result.summary) throw new Error('resumo vazio na resposta');
      if (errors.length) {
        console.log(`[summary] gerado via "${provider}" após falha de: ${errors.map((e) => e.provider).join(', ')}`);
      }
      return result;
    } catch (err) {
      console.warn(`[summary] provedor "${provider}" falhou: ${err.message}`);
      errors.push({ provider, message: err.message });
    }
  }

  const detail = errors.map((e) => `${e.provider}: ${e.message}`).join(' | ');
  throw new Error(`Falha ao gerar resumo em todos os provedores (${detail || 'nenhum provedor tentado'})`);
}

module.exports = {
  generateSummary,
  getProviderChain,
  hasConfiguredProvider,
  buildSystemPrompt,
  DEFAULT_INSTRUCTIONS,
  SYSTEM_PROMPT,
};
