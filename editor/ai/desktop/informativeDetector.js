// Ressoa Desktop (Fase 2b): marca, na transcrição do culto/evento, os VÍDEOS INFORMATIVOS e
// momentos que não são o conteúdo principal (avisos, anúncios de eventos, vinhetas, propaganda,
// pedidos de oferta). Esses trechos saem do "momento de fala" e não viram corte.

const MAX_TOKENS = 2048;
const MAX_RANGES = 60;

const TOOL = {
  name: 'marcar_informativos',
  description: 'Marca os trechos que são vídeos informativos, avisos ou anúncios (não são a mensagem principal).',
  input_schema: {
    type: 'object',
    properties: {
      ranges: {
        type: 'array',
        description: 'Trechos informativos/avisos. Lista vazia se não houver.',
        items: {
          type: 'object',
          properties: {
            start: { type: 'number', description: 'Início em segundos (do jeito que aparece na transcrição).' },
            end: { type: 'number', description: 'Fim em segundos.' },
            kind: { type: 'string', enum: ['aviso', 'video_informativo', 'anuncio', 'oferta', 'vinheta'] },
          },
          required: ['start', 'end', 'kind'],
        },
      },
    },
    required: ['ranges'],
  },
};

const SYSTEM = [
  'Você analisa a transcrição (com tempos em segundos) de um vídeo bruto: culto, palestra, aula ou podcast.',
  'Marque SOMENTE os trechos que NÃO são o conteúdo principal falado ao vivo:',
  '- vídeos informativos exibidos no telão (narração de agenda, campanhas, projetos da igreja/empresa);',
  '- avisos e anúncios (eventos, inscrições, datas, horários, cantina, estacionamento);',
  '- pedidos e momentos de oferta/dízimo; vinhetas e propagandas.',
  'NÃO marque a pregação/palestra/aula/conversa principal, testemunhos, orações ou leitura bíblica.',
  'Use os tempos exatos da transcrição. Na dúvida, NÃO marque. Se não houver nada, devolva lista vazia.',
  // Provedores sem tool-use (Groq/Gemini) só sabem o formato por aqui (o Groq exige a palavra "json").
  'RESPOSTA: só um objeto json válido, sem markdown: {"ranges":[{"start":number,"end":number,"kind":"aviso"|"video_informativo"|"anuncio"|"oferta"|"vinheta"}]}',
].join('\n');

function fmt(sec) {
  return Number(sec).toFixed(1);
}

/**
 * @param {Array<{start:number,end:number,text:string}>} segments
 * @param {{ generateJson: Function }} llm llmJsonService
 * @returns {Promise<Array<{start:number,end:number,kind:string}>>}
 */
async function detectInformative(segments, llm) {
  const user = segments.map((s) => `[${fmt(s.start)}-${fmt(s.end)}] ${s.text}`).join('\n');
  const { parsed } = await llm.generateJson({ system: SYSTEM, user, tool: TOOL, maxTokens: MAX_TOKENS });
  const last = segments.length ? segments[segments.length - 1].end : 0;
  return (Array.isArray(parsed && parsed.ranges) ? parsed.ranges : [])
    .map((r) => ({ start: Number(r.start), end: Number(r.end), kind: String(r.kind || 'aviso') }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start && r.start >= 0 && r.start <= last)
    .slice(0, MAX_RANGES);
}

module.exports = { detectInformative };
