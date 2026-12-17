// Ressoa Desktop: 1ª passada do método corte-viral (context-mapper).
// Antes de caçar cortes, a IA lê o vídeo INTEIRO e escreve um mapa: as partes (onde cada história,
// ensino, leitura ou testemunho começa e termina), o assunto, e os setups/payoffs de cada parte.
// Sem procurar corte e sem ranking. O caçador (2ª passada) usa o mapa para não cortar uma história
// pela metade nem perder o payoff que vem minutos depois do setup.

const MAX_TOKENS = 8192;
const MAX_UNITS = 80;
const MAX_MARKS = 6;
const MAX_TEXT = 300;

const KINDS = Object.freeze({
  historia: 'história/testemunho com começo, virada e desfecho',
  ensino: 'ensino/explicação de uma ideia',
  leitura: 'leitura bíblica ou citação',
  exortacao: 'exortação/chamada à ação',
  oracao: 'oração ou ministração',
  louvor: 'louvor/música',
  aviso: 'aviso, anúncio, oferta ou vídeo informativo',
  abertura: 'saudação, abertura ou transição',
  outro: 'outro',
});

const markSchema = {
  type: 'array',
  items: {
    type: 'object',
    properties: { at: { type: 'number', description: 'Segundos (início da frase).' }, quote: { type: 'string', description: 'Frase LITERAL.' } },
    required: ['at', 'quote'],
  },
};

const TOOL = {
  name: 'mapear_video',
  description: 'Registra o mapa de contexto do vídeo inteiro (sem escolher cortes).',
  input_schema: {
    type: 'object',
    properties: {
      premise: { type: 'string', description: 'Do que o vídeo trata, em uma ou duas frases.' },
      units: {
        type: 'array',
        description: 'Partes do vídeo em ordem cronológica, cobrindo a fala principal.',
        items: {
          type: 'object',
          properties: {
            start: { type: 'number' },
            end: { type: 'number' },
            kind: { type: 'string', enum: Object.keys(KINDS) },
            topic: { type: 'string', description: 'Assunto em poucas palavras.' },
            summary: { type: 'string', description: 'O que acontece nesta parte (observado, não inventado).' },
            setups: { ...markSchema, description: 'Frases que abrem uma promessa, pergunta, tensão ou história.' },
            payoffs: { ...markSchema, description: 'Frases que fecham/pagam um setup (podem estar em outra parte).' },
          },
          required: ['start', 'end', 'kind', 'topic', 'summary', 'setups', 'payoffs'],
        },
      },
    },
    required: ['premise', 'units'],
  },
};

function buildSystem(instructions) {
  const kinds = Object.entries(KINDS).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  return `Você é o Context Mapper do método corte-viral. Objetivo: entender o vídeo INTEIRO e escrever um mapa verificável.
NÃO procure cortes, NÃO faça ranking, NÃO use linguagem promocional.

SOBRE O VÍDEO
${instructions}

Divida a fala em partes contínuas (units), em ordem, cada uma com um assunto só. Uma história contada
do começo ao fim é UMA parte, mesmo que seja longa. Mudou de assunto, abriu nova parte.
Para cada parte: tipo (kind), assunto (topic), resumo do que é DITO (summary), e as frases LITERAIS
com o tempo de início de:
- setups: o que abre promessa, pergunta, tensão, história ou contraste;
- payoffs: o que paga um setup (resposta, desfecho, virada, conclusão, aplicação).
Diferencie o que foi dito do que você supõe. Não invente nomes nem fatos. Use os tempos da transcrição.

TIPOS (kind)
${kinds}

RESPOSTA: só um objeto json válido (sem markdown):
{"premise":string,"units":[{"start":number,"end":number,"kind":string,"topic":string,"summary":string,"setups":[{"at":number,"quote":string}],"payoffs":[{"at":number,"quote":string}]}]}`;
}

const text = (v, max = MAX_TEXT) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanMarks(input, unit) {
  return (Array.isArray(input) ? input : [])
    .map((m) => ({ at: Number(m && m.at), quote: text(m && m.quote, 200) }))
    .filter((m) => Number.isFinite(m.at) && m.quote && m.at >= unit.start - 1 && m.at <= unit.end + 1)
    .slice(0, MAX_MARKS);
}

/** Mapa limpo: partes válidas, em ordem, dentro do vídeo. null se não sobrar nada. */
function sanitizeMap(parsed, durationSeconds) {
  const limit = durationSeconds > 0 ? durationSeconds : Infinity;
  const units = (Array.isArray(parsed && parsed.units) ? parsed.units : [])
    .map((u) => {
      const start = Number(u && u.start);
      const end = Math.min(Number(u && u.end), limit);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < 0) return null;
      const unit = { start, end, kind: KINDS[u.kind] ? u.kind : 'outro', topic: text(u.topic, 120), summary: text(u.summary) };
      // payoffs podem pagar setups de outra parte, mas ficam registrados na parte onde são ditos.
      return { ...unit, setups: cleanMarks(u.setups, unit), payoffs: cleanMarks(u.payoffs, unit) };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start)
    .slice(0, MAX_UNITS);
  if (!units.length) return null;
  return { premise: text(parsed.premise, 400), units };
}

const fmt = (n) => Number(n).toFixed(1);

/** O mapa como texto para o caçador (2ª passada). */
function mapBlock(map) {
  if (!map) return '';
  const lines = map.units.map((u) => {
    const marks = [
      ...u.setups.map((m) => `setup [${fmt(m.at)}] "${m.quote}"`),
      ...u.payoffs.map((m) => `payoff [${fmt(m.at)}] "${m.quote}"`),
    ];
    return `- [${fmt(u.start)}–${fmt(u.end)}] (${u.kind}) ${u.topic}: ${u.summary}${marks.length ? `\n    ${marks.join('\n    ')}` : ''}`;
  });
  return `\n\nMAPA DO VÍDEO (1ª passada — use para saber onde cada história começa e termina e onde está o payoff de cada setup):\nPremissa: ${map.premise || '(sem premissa)'}\n${lines.join('\n')}`;
}

/**
 * 1ª passada. Falha da IA não derruba a seleção: devolve null e o caçador segue sem mapa.
 * @param {{ generateJson: Function }} llm
 */
async function mapContext(llm, { digest, instructions, title, durationSeconds, providers }) {
  try {
    const { parsed } = await llm.generateJson({
      system: buildSystem(instructions || 'Conteúdo geral.'),
      user: `Título do vídeo: ${title || '(sem título)'}\nDuração: ${Math.round(Number(durationSeconds) || 0)} s\n\nTranscrição ([início em segundos] texto):\n${digest}`,
      tool: TOOL,
      maxTokens: MAX_TOKENS,
      providers,
    });
    return sanitizeMap(parsed, Number(durationSeconds) || 0);
  } catch (err) {
    console.warn('[corte-viral] mapa do vídeo falhou, seguindo sem mapa:', err.message);
    return null;
  }
}

module.exports = { mapContext, sanitizeMap, mapBlock, KINDS, TOOL };
