// Ressoa Desktop (Fase 8): DIREÇÃO DE ANIMAÇÕES. A partir da fala de um corte (palavras com tempo),
// do ROTEIRO que a pessoa escreveu e das peças da biblioteca dela, a IA escolhe os momentos, a peça
// de cada um e os textos (tirados da fala). Regras de direção estudadas (só as ideias): poucas
// peças fortes, uma ideia por peça, gancho só no começo, chamada só no fim, ritmo pela densidade,
// nada encavalado.

const MAX_WORDS = 1500;
const MAX_PIECES = 160;
const MAX_BRIEF = 4000;
const MAX_TEXT = 300;
const DENSITY_GAP = { calma: 12, media: 8, intensa: 5 };
const MIN_SECONDS = 1.5;
const MAX_SECONDS = 8;
const FULLSCREEN_MAX_SECONDS = 4;
const GAP_BETWEEN = 0.5;

class PieceInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PieceInputError';
    this.status = 400;
    this.code = 'bad_request';
  }
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

function sanitizeRequest(input) {
  const b = input && typeof input === 'object' ? input : {};
  const words = (Array.isArray(b.words) ? b.words : []).slice(0, MAX_WORDS)
    .filter((w) => w && typeof w.w === 'string' && Number.isFinite(Number(w.s)) && Number.isFinite(Number(w.e)))
    .map((w) => ({ w: str(w.w, 40), s: Number(w.s), e: Number(w.e) }))
    .filter((w) => w.w);
  if (words.length < 5) throw new PieceInputError('Fala curta demais para escolher animações.');
  const pieces = (Array.isArray(b.pieces) ? b.pieces : []).slice(0, MAX_PIECES)
    .filter((p) => p && /^[a-z][a-z0-9_]{1,40}$/.test(String(p.id)))
    .map((p) => ({
      id: String(p.id),
      nome: str(p.nome, 80),
      tipo: str(p.tipo, 60),
      linha: str(p.linha, 200),
      alfa: p.alfa === true,
      params: Object.fromEntries(Object.entries(p.params && typeof p.params === 'object' ? p.params : {})
        .filter(([k]) => /^[a-z][a-z0-9_]{0,20}$/i.test(k)).slice(0, 16).map(([k, v]) => [k, str(String(v), 160)])),
    }));
  if (!pieces.length) throw new PieceInputError('Nenhuma animação para escolher.');
  const density = Object.prototype.hasOwnProperty.call(DENSITY_GAP, b.density) ? b.density : 'media';
  const max = Math.min(8, Math.max(1, Math.round(Number(b.max) || 3)));
  return { words, pieces, density, max, brief: str(b.brief, MAX_BRIEF) };
}

/** Fala em frases com os índices das palavras: "(4.1–7.3 s) 12:palavra 13:outra". */
function speechLines(words) {
  const lines = [];
  let from = 0;
  for (let i = 0; i < words.length; i += 1) {
    const last = i === words.length - 1;
    const breaks = last || words[i + 1].s - words[i].e > 0.6 || /[.!?…]$/.test(words[i].w) || i - from >= 18;
    if (!breaks) continue;
    const text = words.slice(from, i + 1).map((w, k) => `${from + k}:${w.w}`).join(' ');
    lines.push(`(${words[from].s.toFixed(1)}–${words[i].e.toFixed(1)} s) ${text}`);
    from = i + 1;
  }
  return lines.join('\n');
}

function pieceLines(pieces) {
  return pieces.map((p) => {
    const params = Object.entries(p.params).filter(([k]) => k !== 'dur').map(([k, v]) => `${k}=${v || '…'}`).join('; ');
    return `- ${p.id} [${p.tipo}${p.alfa ? ', por cima do vídeo' : ', TELA CHEIA (cobre o vídeo)'}] ${p.nome}: ${p.linha} | textos: ${params || '(nenhum)'}`;
  }).join('\n');
}

function buildSystem(density, max) {
  return `Você dirige a edição de um vídeo vertical (Reels/Shorts) de fala: reflexão, pregação, aula ou tutorial.
Escolha momentos da fala para pôr ANIMAÇÕES da biblioteca da pessoa e escreva o texto de cada uma.

REGRAS
1. O ROTEIRO da pessoa manda: se ela disse onde, o quê ou como, obedeça antes de qualquer regra abaixo.
2. No máximo ${max} animações. Poucas e fortes: só onde a animação ajuda a entender ou a sentir (a dor, a virada,
   uma frase-chave, um número, uma lista de passos, uma chamada). Uma ideia por animação.
3. Ritmo "${density}": deixe pelo menos ~${DENSITY_GAP[density]} s entre o começo de uma e o da próxima. Nunca encavale.
4. Gancho/abertura só nos primeiros 2 s. Chamada para comentar/seguir só no final.
5. Peças de TELA CHEIA cobrem a pessoa: use só para frase de impacto curta, nunca por mais de ${FULLSCREEN_MAX_SECONDS} s.
6. Textos: tirados da fala (palavras dela, podendo encurtar), em português, curtos (até ~6 palavras por linha).
   Use EXATAMENTE as chaves da peça e respeite o formato do exemplo (separadores como | * _ , e números).
   Preencha sempre as chaves de TEXTO (como l, l1, l2, kick, hd, t, titulo); as outras (posição, cor, tempo)
   só se precisar — chave com "…" ou que você não mandar fica com o padrão da peça.
7. "palavra" = o índice da palavra em que a animação ENTRA (ela aparece junto com essa palavra).
8. "dur" = quantos segundos fica: o tempo da ideia na fala (normalmente 2,5 a 5 s; entre ${MIN_SECONDS} e ${MAX_SECONDS}).

Responda só pela ferramenta, com o plano em ordem de tempo.`;
}

function buildTool(ids) {
  return {
    name: 'planejar_animacoes',
    description: 'Registra as animações escolhidas para o corte.',
    input_schema: {
      type: 'object',
      properties: {
        plano: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              peca: { type: 'string', enum: ids },
              palavra: { type: 'integer', description: 'índice da palavra em que a animação entra' },
              dur: { type: 'number', description: 'segundos na tela' },
              textos: { type: 'object', description: 'valores dos textos da peça (as mesmas chaves do exemplo)', additionalProperties: { type: 'string' } },
              motivo: { type: 'string', description: 'por que aqui (curto)' },
            },
            required: ['peca', 'palavra', 'dur', 'textos', 'motivo'],
          },
        },
      },
      required: ['plano'],
    },
  };
}

/** Plano da IA → itens válidos, em ordem, sem encavalar e no máximo `max`. */
function sanitizePlan(raw, { words, pieces, max }) {
  // Com ferramenta vem {plano: [...]}; no modo JSON alguns provedores devolvem a lista solta.
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.plano) ? raw.plano : [];
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const items = list
    .map((x) => (x && typeof x === 'object' ? x : {}))
    .filter((x) => byId.has(x.peca) && Number.isInteger(Number(x.palavra)) && Number(x.palavra) >= 0 && Number(x.palavra) < words.length)
    .map((x) => {
      const piece = byId.get(x.peca);
      const textos = x.textos && typeof x.textos === 'object' ? x.textos : {};
      // Textos e números (posição, tamanho) das chaves que a peça conhece.
      const values = Object.fromEntries(Object.keys(piece.params)
        .filter((k) => k !== 'dur' && (typeof textos[k] === 'string' || Number.isFinite(textos[k])))
        .map((k) => [k, str(String(textos[k]), MAX_TEXT)]));
      const limit = piece.alfa ? MAX_SECONDS : FULLSCREEN_MAX_SECONDS;
      return {
        id: piece.id,
        at: Math.round(words[Number(x.palavra)].s * 100) / 100,
        dur: Math.min(limit, Math.max(MIN_SECONDS, Number(x.dur) || 3)),
        values,
        why: str(x.motivo, 200),
      };
    })
    .sort((a, b) => a.at - b.at);
  const out = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (prev && item.at < prev.at + prev.dur + GAP_BETWEEN) continue;
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * @param {{ generateJson: Function }} llm
 * @returns {(input: object) => Promise<{ plan: object[], provider: string }>}
 */
function createPieceDirector(llm) {
  return async function directPieces(input) {
    const req = sanitizeRequest(input);
    const user = [
      req.brief ? `ROTEIRO / CONTEXTO DA PESSOA (siga isto):\n${req.brief}` : 'A pessoa não escreveu roteiro: escolha pelos momentos mais fortes da fala.',
      `ANIMAÇÕES DISPONÍVEIS:\n${pieceLines(req.pieces)}`,
      `FALA (índice:palavra; tempos em segundos do corte):\n${speechLines(req.words)}`,
    ].join('\n\n');
    const { parsed, provider } = await llm.generateJson({
      system: buildSystem(req.density, req.max),
      user,
      tool: buildTool(req.pieces.map((p) => p.id)),
      maxTokens: 2048,
    });
    return { plan: sanitizePlan(parsed, req), provider };
  };
}

module.exports = {
  createPieceDirector, sanitizeRequest, sanitizePlan, speechLines, PieceInputError,
};
