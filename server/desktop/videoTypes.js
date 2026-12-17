// Ressoa Desktop (Fase 2b): regras de SELEÇÃO de cortes por tipo de vídeo.
// O estilo visual (legenda, enquadramento) de cada tipo fica no editor; aqui só o que a IA
// precisa para escolher os trechos: duração e o que procurar.

// Ferramenta de Reels/Shorts: todo corte tem de 35 s a no máximo 1 minuto, em qualquer tipo.
const CUT_MIN_SECONDS = 35;
const CUT_MAX_SECONDS = 60;

// Regras de todos os tipos.
const COMMON_RULES = [
  'NUNCA escolha trechos de música: louvor cantado, cantoria, canções, vinhetas, instrumental ou trechos marcados como [MÚSICA]. Só fala.',
  'Cada corte precisa fazer sentido sozinho para quem não viu o vídeo inteiro.',
].join('\n');

const VIDEO_TYPES = Object.freeze({
  podcast: Object.freeze({
    label: 'Podcast',
    minSeconds: CUT_MIN_SECONDS,
    maxSeconds: CUT_MAX_SECONDS,
    instructions: [
      'Vídeo do tipo PODCAST / entrevista / conversa.',
      'Procure opiniões fortes, histórias pessoais, discordâncias, revelações e frases de efeito.',
      'O corte deve começar no gancho (a frase mais forte ou a pergunta), sem introdução nem "bom, então...".',
    ].join('\n'),
  }),
  palestra: Object.freeze({
    label: 'Palestra',
    minSeconds: CUT_MIN_SECONDS,
    maxSeconds: CUT_MAX_SECONDS,
    instructions: [
      'Vídeo do tipo PALESTRA / talk / apresentação.',
      'Procure ideias centrais completas: uma tese e o argumento que a sustenta, um dado surpreendente, um exemplo marcante, uma conclusão aplicável.',
      'Comece no momento em que a ideia é anunciada e termine quando ela se fecha (sem cortar a conclusão).',
    ].join('\n'),
  }),
  culto: Object.freeze({
    label: 'Culto',
    minSeconds: CUT_MIN_SECONDS,
    maxSeconds: CUT_MAX_SECONDS,
    instructions: [
      'Vídeo do tipo CULTO / pregação / sermão / mensagem cristã.',
      'Procure momentos de impacto espiritual: aplicação prática da mensagem, ilustrações e histórias, chamadas à fé, frases marcantes e trechos em que um versículo bíblico é lido e explicado.',
      'Evite avisos, ofertas, oração inicial/final genérica e trechos de louvor cantado.',
      'Respeite o contexto bíblico: não corte no meio de um versículo nem tire uma frase do sentido original.',
    ].join('\n'),
  }),
  aula: Object.freeze({
    label: 'Aula',
    minSeconds: CUT_MIN_SECONDS,
    maxSeconds: CUT_MAX_SECONDS,
    instructions: [
      'Vídeo do tipo AULA / curso / tutorial.',
      'Procure explicações completas de UM conceito, passo a passo de um procedimento, dicas práticas e erros comuns.',
      'O corte deve ensinar algo do começo ao fim: comece na pergunta ou no conceito e termine na explicação concluída.',
    ].join('\n'),
  }),
});

const MIN_COUNT = 1;
const MAX_COUNT = 20;

/** @returns {boolean} */
function isVideoType(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(VIDEO_TYPES, value);
}

/**
 * Opções para videoClipSuggestionService.suggestClips a partir do tipo e da quantidade pedida.
 * @param {string} videoType podcast | palestra | culto | aula
 * @param {number} count quantidade de cortes (1-20)
 * @returns {{ instructions: string, count: number, minSeconds: number, maxSeconds: number }}
 */
function suggestionOptions(videoType, count) {
  if (!isVideoType(videoType)) throw new Error('Tipo de vídeo inválido.');
  const n = Number(count);
  if (!Number.isInteger(n) || n < MIN_COUNT || n > MAX_COUNT) {
    throw new Error(`A quantidade de cortes precisa ser um número inteiro entre ${MIN_COUNT} e ${MAX_COUNT}.`);
  }
  const type = VIDEO_TYPES[videoType];
  return {
    instructions: [
      type.instructions,
      COMMON_RULES,
      `Quero até ${n} corte(s): os melhores do vídeo, sem sobreposição. É teto, não meta — nunca force um corte fraco para completar.`,
      `Cada trecho deve ter entre ${type.minSeconds} e ${type.maxSeconds} segundos.`,
    ].join('\n'),
    count: n,
    minSeconds: type.minSeconds,
    maxSeconds: type.maxSeconds,
  };
}

module.exports = {
  VIDEO_TYPES, isVideoType, suggestionOptions, MIN_COUNT, MAX_COUNT, CUT_MIN_SECONDS, CUT_MAX_SECONDS,
};
