// Ressoa Desktop: TRECHOS PARA A LEGENDA ESPECIAL. A pessoa escolhe um estilo de legenda (ex.: o
// Espalhado) para usar só em alguns momentos do corte; a IA lê a fala e escolhe as frases em que ele
// vale a pena. Fora desses trechos fica a legenda de sempre do projeto.

const MAX_WORDS = 1500;
const MAX_STYLE = 300;
const MIN_SECONDS = 1.2;
const MAX_SECONDS = 8;
const GAP_BETWEEN = 4;

class MomentInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MomentInputError';
    this.status = 400;
    this.code = 'bad_request';
  }
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

function sanitizeRequest(input) {
  const b = input && typeof input === 'object' ? input : {};
  const words = (Array.isArray(b.words) ? b.words : []).slice(0, MAX_WORDS)
    .filter((w) => w && typeof w.w === 'string' && Number.isFinite(Number(w.s)) && Number.isFinite(Number(w.e)))
    .map((w) => ({ w: str(w.w, 40), s: Number(w.s), e: Math.max(Number(w.s), Number(w.e)) }))
    .filter((w) => w.w)
    .sort((a, b2) => a.s - b2.s);
  if (words.length < 5) throw new MomentInputError('Fala curta demais para escolher trechos.');
  const max = Math.min(4, Math.max(1, Math.round(Number(b.max) || 2)));
  return { words, max, style: str(b.style, MAX_STYLE) };
}

/** Fala em frases com os índices das palavras: "(4.1–7.3 s) 12:palavra 13:outra". */
function speechLines(words) {
  const lines = [];
  let from = 0;
  for (let i = 0; i < words.length; i += 1) {
    const last = i === words.length - 1;
    const breaks = last || words[i + 1].s - words[i].e > 0.6 || /[.!?…]$/.test(words[i].w) || i - from >= 18;
    if (!breaks) continue;
    lines.push(`(${words[from].s.toFixed(1)}–${words[i].e.toFixed(1)} s) ${words.slice(from, i + 1).map((w, k) => `${from + k}:${w.w}`).join(' ')}`);
    from = i + 1;
  }
  return lines.join('\n');
}

function buildSystem(max) {
  return `Você edita a legenda de um vídeo vertical (Reels/Shorts) de fala: pregação, reflexão ou aula.
A legenda normal vai no vídeo todo. Em POUCOS momentos entra uma legenda ESPECIAL, que chama mais atenção.
Escolha esses momentos.

REGRAS
1. No máximo ${max} trechos. Só os mais fortes: a frase-chave, a declaração de fé, a virada, a pergunta que
   pega, uma lista curta. Nada de conectivo solto, saudação ou enrolação.
2. Cada trecho é uma frase inteira ou a parte forte dela: começa no começo de uma ideia e termina no fim dela
   (nunca corta uma palavra que completa o sentido). Entre ${MIN_SECONDS} e ${MAX_SECONDS} segundos.
3. Trechos espaçados (pelo menos ~${GAP_BETWEEN} s entre um e outro), em ordem de tempo, sem encavalar.
4. "inicio" e "fim" são os ÍNDICES da primeira e da última palavra do trecho.

Responda só pela ferramenta.`;
}

function buildTool() {
  return {
    name: 'escolher_trechos',
    description: 'Registra os trechos da fala que recebem a legenda especial.',
    input_schema: {
      type: 'object',
      properties: {
        trechos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              inicio: { type: 'integer', description: 'índice da primeira palavra' },
              fim: { type: 'integer', description: 'índice da última palavra' },
              motivo: { type: 'string', description: 'por que este trecho (curto)' },
            },
            required: ['inicio', 'fim', 'motivo'],
          },
        },
      },
      required: ['trechos'],
    },
  };
}

/** Resposta da IA → trechos válidos (em segundos), em ordem, sem encavalar e no máximo `max`. */
function sanitizeMoments(raw, { words, max }) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.trechos) ? raw.trechos : [];
  const items = [];
  for (const x of list) {
    const t = x && typeof x === 'object' ? x : {};
    let a = Number(t.inicio);
    let b = Number(t.fim);
    if (!Number.isInteger(a) || !Number.isInteger(b)) continue;
    if (a > b) [a, b] = [b, a];
    if (a < 0 || b >= words.length) continue;
    // Longo demais: encurta pelo fim, palavra por palavra.
    while (b > a && words[b].e - words[a].s > MAX_SECONDS) b -= 1;
    const start = words[a].s;
    const end = words[b].e;
    if (end - start < MIN_SECONDS) continue;
    items.push({ start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, why: str(t.motivo, 200) });
  }
  items.sort((p, q) => p.start - q.start);
  const out = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (prev && item.start < prev.end + 0.5) continue;
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * @param {{ generateJson: Function }} llm
 * @returns {(input: object) => Promise<{ segments: object[], provider: string }>}
 */
function createCaptionMoments(llm) {
  return async function captionMoments(input) {
    const req = sanitizeRequest(input);
    const user = [
      req.style ? `LEGENDA ESPECIAL: ${req.style}` : '',
      `FALA (índice:palavra; tempos em segundos do corte):\n${speechLines(req.words)}`,
    ].filter(Boolean).join('\n\n');
    const { parsed, provider } = await llm.generateJson({
      system: buildSystem(req.max),
      user,
      tool: buildTool(),
      maxTokens: 1024,
    });
    return { segments: sanitizeMoments(parsed, req), provider };
  };
}

module.exports = { createCaptionMoments, sanitizeRequest, sanitizeMoments, MomentInputError };
