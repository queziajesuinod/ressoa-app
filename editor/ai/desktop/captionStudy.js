// Ressoa Desktop (Fase 5c): a IA ESTUDA referências de legenda (quadros de vídeos/imagens + ideias
// escritas) e devolve um MODELO DE LEGENDA dentro do que o editor sabe desenhar. Método vindo da
// fabrica/motion-vox: primeiro uma "leitura" do que se vê (fonte, tamanho, posição, cor, como as
// palavras entram, quantas por vez), depois o mapeamento para os campos do modelo.

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_NOTES = 4000;
const MAX_FONTS = 20;
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_TOKENS = 4096;

// Fontes embutidas no app (editor/src/ressoa/captions/textFont.ts). O app manda a lista que tem.
const DEFAULT_FONTS = ['Archivo Black', 'Inter', 'Archivo Narrow', 'Playfair Display Italic', 'Fraunces', 'Fraunces Italic', 'Permanent Marker'];
// "mola": passa do ponto e assenta (escala, altura e opacidade juntas).
const ENTRANCES = ['corte', 'fade', 'desfoque', 'pop', 'sobe', 'mola'];
const LAYOUTS = ['linha', 'empilhado', 'espalhado', 'cascata', 'comparacao'];
const CASES = ['original', 'minusculas', 'maiusculas'];

class StudyInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StudyInputError';
    this.status = 400;
    this.code = 'invalid_input';
  }
}

/** Valida o pedido vindo do app. */
function sanitizeStudy({
  images, notes, fonts, base,
}) {
  if (!Array.isArray(images) || !images.length) throw new StudyInputError('Envie ao menos uma referência (quadros de vídeo ou imagem).');
  if (images.length > MAX_IMAGES) throw new StudyInputError(`No máximo ${MAX_IMAGES} imagens por estudo.`);
  const cleanImages = images.map((img, i) => {
    const mime = String(img && img.mime);
    const data = typeof (img && img.data) === 'string' ? img.data : '';
    if (!IMAGE_MIME.has(mime) || !data || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new StudyInputError(`Imagem ${i + 1} inválida.`);
    if ((data.length * 3) / 4 > MAX_IMAGE_BYTES) throw new StudyInputError(`Imagem ${i + 1} grande demais.`);
    const label = typeof img.label === 'string' ? img.label.slice(0, 120) : `referência ${i + 1}`;
    return { mime, data, label };
  });
  const cleanNotes = typeof notes === 'string' ? notes.slice(0, MAX_NOTES) : '';
  const cleanFonts = Array.isArray(fonts)
    ? fonts.filter((f) => typeof f === 'string' && /^[\p{L}\p{N} .-]{2,60}$/u.test(f)).slice(0, MAX_FONTS)
    : [];
  let cleanBase = null;
  if (base && typeof base === 'object') {
    const json = JSON.stringify(base);
    if (json.length > 20000) throw new StudyInputError('Modelo base grande demais.');
    cleanBase = JSON.parse(json);
  }
  return {
    images: cleanImages, notes: cleanNotes, fonts: cleanFonts.length ? cleanFonts : DEFAULT_FONTS, base: cleanBase,
  };
}

function fontSchema(fonts) {
  return {
    type: 'object',
    properties: {
      family: { type: 'string', enum: fonts },
      weight: { type: 'number', description: '100 a 900' },
      italic: { type: 'boolean' },
      color: { type: 'string', description: 'Hex #RRGGBB' },
    },
    required: ['family', 'weight', 'italic', 'color'],
  };
}

function buildTool(fonts) {
  return {
    name: 'criar_modelo_legenda',
    description: 'Registra a leitura das referências e o modelo de legenda resultante.',
    input_schema: {
      type: 'object',
      properties: {
        leitura: {
          type: 'object',
          description: 'O que você VÊ nas referências, antes de decidir o modelo.',
          properties: {
            letra: { type: 'string', description: 'estilo da letra (peso, serifa, caixa, espaçamento)' },
            destaque: { type: 'string', description: 'como as palavras importantes se diferenciam' },
            tamanho_posicao: { type: 'string', description: 'tamanho relativo e onde fica na tela' },
            cor: { type: 'string', description: 'cores e contraste (sombra, contorno, caixa)' },
            ritmo: { type: 'string', description: 'quantas palavras por vez e quanto tempo ficam' },
            entrada: { type: 'string', description: 'como as palavras entram e saem (veja as tiras quadro a quadro)' },
          },
          required: ['letra', 'destaque', 'tamanho_posicao', 'cor', 'ritmo', 'entrada'],
        },
        modelo: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'nome curto do modelo' },
            description: { type: 'string', description: 'uma frase sobre o estilo' },
            fonts: { type: 'object', properties: { base: fontSchema(fonts), emphasis: fontSchema(fonts) }, required: ['base', 'emphasis'] },
            sizes: {
              type: 'object',
              properties: {
                body: { type: 'number', description: 'px da palavra normal num quadro 1080x1920 (40 a 160)' },
                emphasisScale: { type: 'number', description: 'destaque = corpo x isto (1 a 2.5)' },
                connectorScale: { type: 'number', description: 'palavras de ligação = corpo x isto (0.4 a 1)' },
              },
              required: ['body', 'emphasisScale', 'connectorScale'],
            },
            textCase: { type: 'string', enum: CASES },
            letterSpacing: { type: 'number', description: 'em fração do tamanho (-0.06 a 0.1)' },
            stroke: { type: 'object', properties: { color: { type: 'string' }, width: { type: 'number' } }, required: ['color', 'width'] },
            shadow: {
              type: ['object', 'null'],
              properties: { color: { type: 'string', description: '#RRGGBBAA' }, blur: { type: 'number' }, offsetY: { type: 'number' } },
            },
            box: { type: ['string', 'null'], description: 'cor #RRGGBB(AA) da caixa atrás da palavra, ou null' },
            layout: { type: 'string', enum: LAYOUTS },
            positionY: { type: 'number', description: 'centro do bloco em fração da altura (0.3 a 0.8)' },
            maxLineWidth: { type: 'number', description: 'largura máxima da linha em fração (0.4 a 0.9)' },
            grouping: {
              type: 'object',
              properties: {
                maxWords: { type: 'number' }, pauseSeconds: { type: 'number' }, maxSeconds: { type: 'number' }, emphasisAlone: { type: 'boolean' },
              },
              required: ['maxWords', 'pauseSeconds', 'maxSeconds', 'emphasisAlone'],
            },
            animation: {
              type: 'object',
              properties: {
                entrance: { type: 'string', enum: ENTRANCES },
                duration: { type: 'number', description: 'segundos (0 a 0.4)' },
                reveal: { type: 'string', enum: ['palavra', 'bloco'] },
                exit: { type: 'string', enum: ['corte', 'fade', 'rapida'], description: 'rapida = some em metade do tempo da entrada, só com respiro' },
                karaoke: { type: 'boolean' },
                dimOpacity: { type: 'number' },
                stagger: { type: 'number', description: 'segundos entre as palavras do mesmo bloco (0 a 0.2; 0 = juntas)' },
                followVolume: { type: 'boolean', description: 'palavra dita mais alto entra com mais força' },
              },
              required: ['entrance', 'duration', 'reveal', 'exit', 'karaoke', 'dimOpacity'],
            },
            emphasisPerCut: { type: 'number', description: 'destaques por corte de ~45 s (0 a 8)' },
          },
          required: ['name', 'description', 'fonts', 'sizes', 'textCase', 'letterSpacing', 'stroke', 'shadow', 'box',
            'layout', 'positionY', 'maxLineWidth', 'grouping', 'animation', 'emphasisPerCut'],
        },
      },
      required: ['leitura', 'modelo'],
    },
  };
}

function buildSystem(fonts, hasBase) {
  return `Você é diretor de arte de legendas animadas para Reels/Shorts verticais (1080x1920).
Você recebe QUADROS de vídeos de referência (folhas com vários momentos e tiras quadro a quadro da entrada das palavras) e/ou imagens, além das ideias escritas pela pessoa.

MÉTODO (não imite no olho; meça):
1. LEITURA — descreva o que vê: estilo da letra, como o destaque se diferencia, tamanho e posição, cores/contraste, quantas palavras aparecem por vez e por quanto tempo, como entram e saem (compare quadros seguidos da tira: aparece de uma vez = corte; cresce/encolhe = pop/desfoque; sobe; acende palavra por palavra = karaokê).
2. MODELO — traduza a leitura para os campos do modelo, usando SÓ o que o editor sabe desenhar.

REGRAS DO MODELO
- Sempre defina DUAS fontes: a padrão (texto corrido) e a de destaque (palavras fortes). Use apenas estas famílias: ${fonts.join(', ')}.
  Letra grossa sem serifa → Archivo Black ou Inter 800–900. Serifa itálica elegante → Playfair Display Italic ou Fraunces Italic. Manuscrita → Permanent Marker. Condensada → Archivo Narrow.
- Palavras pequenas de ligação ("o", "de", "em um") menores que as outras → connectorScale < 1.
- Palavras empilhadas uma por linha no centro → layout "empilhado"; em duas colunas (uma palavra de cada lado por linha) → "espalhado"; frase em GRUPOS de 2–3 palavras empilhadas que trocam de lado e descem em zigue-zague (esquerda no alto, direita no meio, esquerda embaixo) → "cascata"; dois rótulos pequenos, um em cada borda, com uma linha entre eles ("1% de oração ——— 1% de sucesso") → "comparacao"; frase numa linha → "linha".
- ESPALHADA x CASCATA (não confunda): espalhada = em cada LINHA há uma palavra à esquerda E outra à direita, na MESMA altura (colunas lado a lado). cascata = 2–3 palavras EMPILHADAS do MESMO lado, uma embaixo da outra; só depois a frase passa para o outro lado, mais embaixo (zigue-zague descendo) — nunca há palavra dos dois lados na mesma altura.
- Zona segura do Reels: nada nos 260 px de baixo; positionY entre 0.3 e 0.8.
- Legibilidade: texto claro sobre vídeo precisa de sombra ou contorno.
- As ideias escritas pela pessoa têm prioridade sobre o que você inferir das imagens.${hasBase ? '\n- Há um MODELO BASE: ajuste-o (refine) com o que as novas referências mostram, em vez de começar do zero.' : ''}

Responda só com JSON: {"leitura":{...},"modelo":{...}} conforme a ferramenta.`;
}

/**
 * @param {{ generateJson: Function }} llm
 * @returns {(input: object) => Promise<{ template: object, reading: object, provider: string }>}
 */
function createCaptionStudy(llm) {
  return async function studyCaptions(input) {
    const {
      images, notes, fonts, base,
    } = sanitizeStudy(input);
    const user = [
      `Referências (${images.length} imagem(ns)): ${images.map((img, i) => `${i + 1}. ${img.label}`).join('; ')}.`,
      notes ? `IDEIAS DA PESSOA:\n${notes}` : 'A pessoa não escreveu ideias: baseie-se só nas imagens.',
      base ? `MODELO BASE (refinar):\n${JSON.stringify(base)}` : '',
    ].filter(Boolean).join('\n\n');
    const { parsed, provider } = await llm.generateJson({
      system: buildSystem(fonts, !!base),
      user,
      tool: buildTool(fonts),
      maxTokens: MAX_TOKENS,
      images: images.map(({ mime, data }) => ({ mime, data })),
    });
    const modelo = parsed && typeof parsed.modelo === 'object' ? parsed.modelo : null;
    if (!modelo) throw new Error('A IA não devolveu um modelo de legenda.');
    return { template: modelo, reading: parsed.leitura && typeof parsed.leitura === 'object' ? parsed.leitura : {}, provider };
  };
}

module.exports = {
  createCaptionStudy, sanitizeStudy, buildTool, StudyInputError, DEFAULT_FONTS, MAX_IMAGES,
};
