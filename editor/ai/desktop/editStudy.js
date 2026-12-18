// Ressoa Desktop: a IA ESTUDA vídeos de referência de EDIÇÃO (quadros) e devolve um MODELO DE EDIÇÃO pronto:
// o recorte (vídeo em tela cheia ou numa caixa sobre um fundo, onde fica a caixa, cor do fundo, pessoa saindo da
// caixa, preto e branco, faixa com texto antigo) + o estilo da legenda — só com o que o editor sabe desenhar.
// Mesmo método do estudo de legenda: primeiro a LEITURA do que se vê (medindo), depois os campos do modelo.

const { buildTool: buildCaptionTool, StudyInputError, DEFAULT_FONTS } = require('./captionStudy');

const MAX_TOKENS = 8192;
const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_VIDEOS = 2;
const MAX_VIDEO_BYTES = 9 * 1024 * 1024;
const MAX_VIDEOS_TOTAL = 12 * 1024 * 1024;
const MAX_NOTES = 4000;
const MAX_CUTS = 200;
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const BASE64 = /^[A-Za-z0-9+/=]+$/;
const REF_W = 1080;
const REF_H = 1920;

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const isHex = (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);

const bytesOf = (b64) => (b64.length * 3) / 4;

/** Valida o pedido: quadros do vídeo inteiro, vídeos reduzidos (para quem assiste vídeo), cortes de câmera. */
function sanitizeEditStudy({ images, videos, notes, fonts, timeline }) {
  if (!Array.isArray(images) || !images.length) throw new StudyInputError('Envie ao menos um vídeo de referência.');
  if (images.length > MAX_IMAGES) throw new StudyInputError(`No máximo ${MAX_IMAGES} imagens por estudo.`);
  const cleanImages = images.map((img, i) => {
    const mime = String(img && img.mime);
    const data = typeof (img && img.data) === 'string' ? img.data : '';
    if (!IMAGE_MIME.has(mime) || !data || !BASE64.test(data)) throw new StudyInputError(`Imagem ${i + 1} inválida.`);
    if (bytesOf(data) > MAX_IMAGE_BYTES) throw new StudyInputError(`Imagem ${i + 1} grande demais.`);
    return { mime, data, label: typeof img.label === 'string' ? img.label.slice(0, 200) : `imagem ${i + 1}` };
  });
  const list = Array.isArray(videos) ? videos : [];
  if (list.length > MAX_VIDEOS) throw new StudyInputError(`No máximo ${MAX_VIDEOS} vídeos inteiros por estudo.`);
  let total = 0;
  const cleanVideos = list.map((v, i) => {
    const data = typeof (v && v.data) === 'string' ? v.data : '';
    if ((v && v.mime) !== 'video/mp4' || !data || !BASE64.test(data)) throw new StudyInputError(`Vídeo ${i + 1} inválido.`);
    if (bytesOf(data) > MAX_VIDEO_BYTES) throw new StudyInputError(`Vídeo ${i + 1} grande demais.`);
    total += bytesOf(data);
    return { mime: 'video/mp4', data, label: typeof v.label === 'string' ? v.label.slice(0, 200) : `vídeo ${i + 1}` };
  });
  if (total > MAX_VIDEOS_TOTAL) throw new StudyInputError('Vídeos grandes demais para um estudo.');
  const cleanTimeline = (Array.isArray(timeline) ? timeline : []).slice(0, 6).map((t) => ({
    label: typeof (t && t.label) === 'string' ? t.label.slice(0, 120) : 'vídeo',
    duration: clamp(t && t.duration, 0, 3600, 0),
    cuts: (Array.isArray(t && t.cuts) ? t.cuts : []).map(Number).filter((n) => Number.isFinite(n) && n >= 0).slice(0, MAX_CUTS),
  }));
  const cleanFonts = Array.isArray(fonts) ? fonts.filter((f) => typeof f === 'string' && /^[\p{L}\p{N} .-]{2,60}$/u.test(f)).slice(0, 20) : [];
  return {
    images: cleanImages, videos: cleanVideos, timeline: cleanTimeline,
    notes: typeof notes === 'string' ? notes.slice(0, MAX_NOTES) : '', fonts: cleanFonts.length ? cleanFonts : DEFAULT_FONTS,
  };
}

function recorteSchema() {
  return {
    type: 'object',
    properties: {
      usar: { type: 'boolean', description: 'true = o vídeo aparece dentro de uma caixa/cartão sobre um fundo; false = vídeo em tela cheia o tempo todo' },
      caixa: {
        type: 'object',
        description: `retângulo do vídeo num quadro ${REF_W}x${REF_H} (pixels), medido nos quadros grandes`,
        properties: { x: { type: 'number' }, y: { type: 'number' }, largura: { type: 'number' }, altura: { type: 'number' } },
        required: ['x', 'y', 'largura', 'altura'],
      },
      automatica: { type: 'boolean', description: 'a caixa muda de formato quando a câmera abre (plano aberto = caixa larga)' },
      cantos: { type: 'number', description: `raio dos cantos em pixels num quadro de ${REF_W} de largura (0 a 160)` },
      sombra: { type: 'boolean', description: 'sombra suave embaixo da caixa' },
      fundo: { type: 'string', description: 'cor principal do fundo atrás da caixa, #RRGGBB' },
      pessoaSaindo: { type: 'boolean', description: 'cabeça/mãos de quem fala passam por cima da borda de cima da caixa' },
      trecho: {
        type: ['object', 'null'],
        description: 'se a caixa só aparece numa parte do vídeo: onde, em FRAÇÃO da duração (0 a 1); null = o vídeo todo',
        properties: { inicio: { type: 'number' }, fim: { type: 'number' } },
      },
      pbAbertura: { type: 'boolean', description: 'o vídeo fica em preto e branco no começo' },
      pbFechamento: { type: 'boolean', description: 'o vídeo fica em preto e branco no fim' },
      cortarEmCima: { type: 'number', description: 'fração (0 a 0.4) do alto do vídeo original escondida (letreiro/texto antigo)' },
      cortarEmbaixo: { type: 'number', description: 'fração (0 a 0.4) de baixo do vídeo original escondida (legenda antiga, nome)' },
    },
    required: ['usar', 'caixa', 'automatica', 'cantos', 'sombra', 'fundo', 'pessoaSaindo', 'pbAbertura', 'pbFechamento', 'cortarEmCima', 'cortarEmbaixo'],
  };
}

const LOOKS = ['neutro', 'cinema-quente', 'contraste', 'frio', 'pb'];
const DENSITIES = ['calma', 'media', 'intensa'];
const STRENGTHS = ['suave', 'media', 'forte'];
const ACCENTS = ['alternar', 'painel', 'flash', 'overlay', 'misto'];
const MOODS = ['inspirador', 'reflexivo', 'tenso', 'epico', 'energetico', 'leve'];
const SOUND_TRANSITION = ['whoosh', 'impacto', 'subida', 'nenhum'];
const SOUND_EMPHASIS = ['pop', 'toque', 'nenhum'];
const SOUND_PB = ['grave', 'impacto', 'nenhum'];
const MUSIC_LEVELS = ['baixa', 'media'];
/** Papéis das legendas que aparecem além da principal. */
const CAPTION_ROLES = ['trechos', 'destaque', 'pb', 'abertura', 'fechamento', 'outro'];
const MAX_EXTRA_CAPTIONS = 4;
/** Tipos de legenda no inventário: a principal, cada papel extra ou nenhuma. */
const INVENTORY_CAPTIONS = ['principal', ...CAPTION_ROLES, 'nenhuma'];
const MAX_INVENTORY = 80;
const ARRANGEMENTS = ['linha', 'empilhada', 'espalhada', 'cascata', 'palavra-grande', 'comparacao', 'sem-legenda'];
const POSITIONS = ['alto', 'meio', 'baixo', 'bordas'];
const SIZES = ['pequena', 'media', 'grande', 'enorme'];
const STUDY_TEMPERATURE = 0.15;
/** Tokens de raciocínio do Gemini no estudo: olhar a legenda trecho a trecho exige pensar. */
const STUDY_THINKING = 4096;
/** Modelo do Gemini para o estudo (o Flash erra a arrumação da legenda); troque com STUDY_GEMINI_MODEL. */
const STUDY_GEMINI_MODEL = process.env.STUDY_GEMINI_MODEL || 'gemini-3.8-flash';
/** Tempo do Gemini olhando o vídeo no estudo; passou, o próximo provedor (imagens) assume. */
const STUDY_VIDEO_TIMEOUT_MS = 150000;

function edicaoSchema() {
  return {
    type: 'object',
    description: 'o resto da edição que se vê/ouve no vídeo: cor, zoom, transições, sons e trilha',
    properties: {
      visual: { type: 'string', enum: LOOKS, description: 'tratamento de cor' },
      zoom: {
        type: 'object',
        properties: {
          ativo: { type: 'boolean', description: 'há aproximações/trocas de enquadramento no mesmo plano' },
          ritmo: { type: 'string', enum: DENSITIES }, forca: { type: 'string', enum: STRENGTHS },
          batidaNosDestaques: { type: 'boolean', description: 'zoom rápido nas palavras fortes' },
        },
        required: ['ativo', 'ritmo', 'forca', 'batidaNosDestaques'],
      },
      momentoPB: { type: 'boolean', description: 'um momento em preto e branco no meio (pergunta forte)' },
      transicoes: {
        type: 'object',
        properties: {
          ativo: { type: 'boolean' }, tipo: { type: 'string', enum: ACCENTS }, cor: { type: 'string', description: '#RRGGBB' },
          quantidade: { type: 'integer', description: 'quantos acentos de cor/textura num vídeo de ~40 s (1 a 6)' },
          nasEmendas: { type: 'boolean', description: 'os acentos caem junto das trocas de enquadramento/emendas' },
          silhueta: { type: 'boolean', description: 'numa troca, a pessoa vira uma SILHUETA BRANCA recortada por um instante' },
        },
        required: ['ativo', 'tipo', 'cor', 'quantidade', 'nasEmendas', 'silhueta'],
      },
      sons: { type: 'boolean', description: 'efeitos sonoros (whoosh, impacto) nas trocas' },
      somDetalhe: {
        type: 'object',
        description: 'qual som em cada momento (o que você OUVE)',
        properties: { transicao: { type: 'string', enum: SOUND_TRANSITION }, destaque: { type: 'string', enum: SOUND_EMPHASIS }, pb: { type: 'string', enum: SOUND_PB } },
        required: ['transicao', 'destaque', 'pb'],
      },
      trilha: {
        type: 'object',
        properties: { ativo: { type: 'boolean' }, clima: { type: 'string', enum: MOODS }, volume: { type: 'string', enum: MUSIC_LEVELS } },
        required: ['ativo', 'clima', 'volume'],
      },
    },
    required: ['visual', 'zoom', 'momentoPB', 'transicoes', 'sons', 'somDetalhe', 'trilha'],
  };
}

function sanitizeEdicao(e) {
  if (!e || typeof e !== 'object') return null;
  const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);
  const zoom = e.zoom && typeof e.zoom === 'object' ? e.zoom : {};
  const tr = e.transicoes && typeof e.transicoes === 'object' ? e.transicoes : {};
  const tl = e.trilha && typeof e.trilha === 'object' ? e.trilha : {};
  const sd = e.somDetalhe && typeof e.somDetalhe === 'object' ? e.somDetalhe : {};
  const qty = Math.round(Number(tr.quantidade));
  return {
    visual: pick(e.visual, LOOKS, 'neutro'),
    zoom: { ativo: zoom.ativo === true, ritmo: pick(zoom.ritmo, DENSITIES, 'media'), forca: pick(zoom.forca, STRENGTHS, 'suave'), batidaNosDestaques: zoom.batidaNosDestaques === true },
    momentoPB: e.momentoPB === true,
    transicoes: {
      ativo: tr.ativo === true, tipo: pick(tr.tipo, ACCENTS, 'alternar'), cor: isHex(tr.cor) ? tr.cor.toUpperCase() : '#F26B21',
      quantidade: Number.isFinite(qty) ? Math.min(6, Math.max(1, qty)) : 2, nasEmendas: tr.nasEmendas === true,
      silhueta: tr.silhueta === true,
    },
    sons: e.sons === true,
    somDetalhe: {
      transicao: pick(sd.transicao, SOUND_TRANSITION, 'whoosh'), destaque: pick(sd.destaque, SOUND_EMPHASIS, 'nenhum'), pb: pick(sd.pb, SOUND_PB, 'grave'),
    },
    trilha: { ativo: tl.ativo === true, clima: pick(tl.clima, MOODS, 'reflexivo'), volume: pick(tl.volume, MUSIC_LEVELS, 'media') },
  };
}

function buildTool(fonts) {
  const caption = buildCaptionTool(fonts).input_schema.properties;
  return {
    name: 'criar_modelo_edicao',
    description: 'Registra a leitura dos vídeos de referência e o modelo de edição resultante (recorte + legenda).',
    input_schema: {
      type: 'object',
      properties: {
        leitura: {
          type: 'object',
          description: 'O que você VÊ, medido nos quadros, antes de decidir o modelo.',
          properties: {
            linha_do_tempo: { type: 'string', description: 'o vídeo inteiro em trechos, em ordem, com os tempos: o que muda em cada um (enquadramento, fundo, cor, efeitos, legenda, transições)' },
            enquadramento: { type: 'string', description: 'tela cheia ou caixa; tamanho e posição da caixa; muda ao longo do vídeo?' },
            fundo: { type: 'string', description: 'cor/textura atrás da caixa' },
            pessoa: { type: 'string', description: 'quem fala passa por cima da caixa? como é o recorte' },
            cor: { type: 'string', description: 'preto e branco, escurecido, onde' },
            texto_antigo: { type: 'string', description: 'faixas do vídeo original escondidas (cortadas ou borradas)' },
            legenda: { type: 'string', description: 'onde fica a legenda em relação à caixa; letra; ritmo' },
            legendas: { type: 'string', description: 'TODOS os tipos de legenda do vídeo, um por um: como é cada um e quando aparece' },
            transicoes: { type: 'string', description: 'acentos/transições: tempos, cores, texturas, duração' },
            som: { type: 'string', description: 'efeitos sonoros (onde), trilha de fundo, volume da voz' },
            inventario: {
              type: 'array',
              description: 'o vídeo INTEIRO, do 0 ao fim, sem buracos: um item a cada mudança e NO MÁXIMO 3 s por item',
              items: {
                type: 'object',
                properties: {
                  inicio: { type: 'number', description: 'segundos' },
                  fim: { type: 'number', description: 'segundos' },
                  legenda: { type: 'string', enum: INVENTORY_CAPTIONS, description: 'qual tipo de legenda aparece neste trecho' },
                  palavras: {
                    type: 'array',
                    description: 'as palavras da legenda no momento em que ela está COMPLETA na tela (todas visíveis), na ordem em que são ditas, com o CENTRO de cada uma (x e y de 0 a 1 na tela) e a altura da letra (fração da altura da tela). Vazio se não há legenda.',
                    items: {
                      type: 'object',
                      properties: { texto: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, altura: { type: 'number' } },
                      required: ['texto', 'x', 'y', 'altura'],
                    },
                  },
                  arrumacao: { type: 'string', enum: ARRANGEMENTS, description: 'como as palavras estão arrumadas: linha; empilhada (uma por linha no centro); espalhada (uma de cada lado por linha); cascata (grupos empilhados que trocam de lado e descem em zigue-zague); palavra-grande (uma enorme com as pequenas em volta); comparacao (dois rótulos com uma linha entre eles)' },
                  posicao: { type: 'string', enum: POSITIONS, description: 'onde a legenda fica na tela' },
                  cor: { type: 'string', description: 'cor da letra (#RRGGBB)' },
                  tamanho: { type: 'string', enum: SIZES, description: 'tamanho da letra' },
                  enquadramento: { type: 'string', description: 'tela cheia, caixa, perto/longe' },
                  efeitos: { type: 'string', description: 'cor, P&B, acentos/transições, sons — ou "nenhum"' },
                },
                required: ['inicio', 'fim', 'legenda', 'palavras', 'arrumacao', 'posicao', 'cor', 'tamanho', 'enquadramento', 'efeitos'],
              },
            },
          },
          required: ['linha_do_tempo', 'enquadramento', 'fundo', 'pessoa', 'cor', 'texto_antigo', 'legenda', 'legendas', 'transicoes', 'som', 'inventario'],
        },
        modelo: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'nome curto do modelo de edição' },
            description: { type: 'string', description: 'uma frase sobre o estilo' },
            recorte: recorteSchema(),
            edicao: edicaoSchema(),
            legenda: caption.modelo,
            legendas_extras: {
              type: 'array',
              description: 'cada OUTRO tipo de legenda que aparece no vídeo além da principal (trecho espalhado, palavra grande, legenda colorida no P&B, abertura). Vazio se só há um tipo.',
              items: {
                type: 'object',
                properties: {
                  papel: { type: 'string', enum: CAPTION_ROLES, description: 'trechos = só em frases fortes; destaque = palavra grande; pb = no momento preto e branco; abertura/fechamento = só no começo/fim' },
                  quando: { type: 'string', description: 'quando aparece (tempos e o que é dito)' },
                  porCorte: { type: 'integer', description: 'quantas vezes num corte de ~40 s (1 a 4)' },
                  legenda: caption.modelo,
                },
                required: ['papel', 'quando', 'porCorte', 'legenda'],
              },
            },
          },
          required: ['name', 'description', 'recorte', 'edicao', 'legenda', 'legendas_extras'],
        },
      },
      required: ['leitura', 'modelo'],
    },
  };
}

/** Exemplo completo da resposta: provedores sem "ferramenta" (Gemini, Groq) recebem o formato pelo texto. */
function exampleReply(fonts) {
  const font = (family, weight, italic) => ({ family, weight, italic, color: '#FFFFFF' });
  return {
    leitura: {
      linha_do_tempo: '0–8 s: tela cheia, fundo de baixo borrado, legenda grande no meio; 8–16 s: cartão sobre fundo azul, pessoa saindo por cima, painel animado embaixo; 16–25 s: tela cheia de novo',
      enquadramento: 'cartão arredondado no meio da tela de 8 s a 16 s; antes e depois, tela cheia',
      fundo: 'azul escuro com textura', pessoa: 'cabeça e mão passam da borda de cima do cartão', cor: 'colorido o tempo todo',
      texto_antigo: 'faixa de baixo borrada (~25%)', legenda: 'branca, grossa, minúsculas, dentro do cartão embaixo do vídeo',
      legendas: '1) principal: branca, grossa, minúsculas, 1–3 palavras embaixo do vídeo; 2) em 3–7 s a frase forte espalhada em volta da pessoa, uma palavra por linha alternando esquerda/direita',
      transicoes: '3 flashes laranja de 3 quadros em 8 s, 16 s e 21 s, junto das trocas de enquadramento',
      som: 'whoosh em cada flash; trilha de piano baixa o tempo todo; voz bem comprimida',
      inventario: [
        { inicio: 0, fim: 3, legenda: 'principal', palavras: [{ texto: 'poder', x: 0.42, y: 0.5, altura: 0.03 }, { texto: 'de Deus', x: 0.58, y: 0.5, altura: 0.03 }], arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena', enquadramento: 'tela cheia, perto', efeitos: 'nenhum' },
        { inicio: 3, fim: 6, legenda: 'trechos', palavras: [{ texto: 'você', x: 0.22, y: 0.2, altura: 0.04 }, { texto: 'quer', x: 0.21, y: 0.24, altura: 0.04 }, { texto: 'ver', x: 0.2, y: 0.28, altura: 0.04 }, { texto: 'Deus', x: 0.8, y: 0.46, altura: 0.04 }, { texto: 'agindo', x: 0.76, y: 0.51, altura: 0.06 }, { texto: 'na', x: 0.2, y: 0.66, altura: 0.04 }, { texto: 'sua', x: 0.21, y: 0.7, altura: 0.04 }], arrumacao: 'cascata', posicao: 'bordas', cor: '#FFFFFF', tamanho: 'grande', enquadramento: 'tela cheia, perto', efeitos: 'nenhum' },
        { inicio: 6, fim: 7, legenda: 'nenhuma', palavras: [], arrumacao: 'sem-legenda', posicao: 'meio', cor: '#FFFFFF', tamanho: 'media', enquadramento: 'tela cheia, perto', efeitos: 'nenhum' },
        { inicio: 7, fim: 8, legenda: 'principal', palavras: [{ texto: 'vamos', x: 0.45, y: 0.5, altura: 0.03 }, { texto: 'orar', x: 0.56, y: 0.5, altura: 0.03 }], arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena', enquadramento: 'troca para longe', efeitos: 'flash laranja + whoosh' },
        { inicio: 8, fim: 11, legenda: 'principal', palavras: [{ texto: 'na', x: 0.44, y: 0.78, altura: 0.03 }, { texto: 'igreja', x: 0.55, y: 0.78, altura: 0.03 }], arrumacao: 'linha', posicao: 'baixo', cor: '#FFFFFF', tamanho: 'pequena', enquadramento: 'cartão sobre fundo azul, pessoa saindo por cima', efeitos: 'nenhum' },
      ],
    },
    modelo: {
      name: 'Cartão azul', description: 'Vídeo num cartão sobre fundo azul, pessoa saindo por cima.',
      recorte: {
        usar: true, caixa: { x: 120, y: 370, largura: 840, altura: 820 }, automatica: false, cantos: 48, sombra: true, fundo: '#0B2C8C',
        pessoaSaindo: true, trecho: { inicio: 0.32, fim: 0.66 }, pbAbertura: false, pbFechamento: false, cortarEmCima: 0, cortarEmbaixo: 0.2,
      },
      edicao: {
        visual: 'contraste', zoom: { ativo: true, ritmo: 'media', forca: 'suave', batidaNosDestaques: true }, momentoPB: false,
        transicoes: { ativo: true, tipo: 'flash', cor: '#F26B21', quantidade: 3, nasEmendas: true, silhueta: false }, sons: true,
        somDetalhe: { transicao: 'whoosh', destaque: 'nenhum', pb: 'nenhum' }, trilha: { ativo: true, clima: 'inspirador', volume: 'baixa' },
      },
      legenda: {
        name: 'Cartão azul', description: 'Grossa, minúsculas, embaixo do vídeo.',
        fonts: { base: font(fonts[1] || fonts[0], 800, false), emphasis: font(fonts[0], 900, false) },
        sizes: { body: 84, emphasisScale: 1.6, connectorScale: 0.7 }, textCase: 'minusculas', letterSpacing: -0.03,
        stroke: { color: '#000000', width: 0 }, shadow: { color: '#0000008C', blur: 16, offsetY: 4 }, box: null,
        layout: 'empilhado', positionY: 0.6, maxLineWidth: 0.8,
        grouping: { maxWords: 3, pauseSeconds: 0.45, maxSeconds: 2.5, emphasisAlone: true },
        animation: { entrance: 'pop', duration: 0.18, reveal: 'palavra', exit: 'corte', karaoke: false, dimOpacity: 0.4, stagger: 0.04, followVolume: false },
        emphasisPerCut: 3,
      },
      legendas_extras: [{
        papel: 'trechos', quando: '3–7 s: "o Reino de Deus chega através da pessoa de Jesus Cristo"', porCorte: 1,
        legenda: {
          name: 'Espalhada', description: 'Uma palavra por linha, alternando esquerda e direita.',
          fonts: { base: font(fonts[0], 800, false), emphasis: font(fonts[0], 800, false) },
          sizes: { body: 96, emphasisScale: 1, connectorScale: 1 }, textCase: 'original', letterSpacing: -0.04,
          stroke: { color: '#000000', width: 0 }, shadow: { color: '#00000080', blur: 12, offsetY: 3 }, box: null,
          layout: 'espalhado', positionY: 0.5, maxLineWidth: 0.42,
          grouping: { maxWords: 12, pauseSeconds: 0.7, maxSeconds: 6, emphasisAlone: false },
          animation: { entrance: 'desfoque', duration: 0.25, reveal: 'palavra', exit: 'corte', karaoke: false, dimOpacity: 0.45, followVolume: false },
          emphasisPerCut: 0,
        },
      }],
    },
  };
}

function buildSystem(fonts) {
  return `Você é editor de vídeo e diretor de arte de Reels/Shorts verticais (${REF_W}x${REF_H}).
Você recebe, de cada vídeo de referência: o VÍDEO INTEIRO (quando possível — assista do começo ao fim, com som), FOLHAS com quadros do vídeo todo em ordem (da esquerda para a direita, de cima para baixo), TIRAS quadro a quadro nas trocas de cena (para ver transições e animações), quadros grandes para medir, e a lista dos cortes de câmera. Também as ideias da pessoa.
Analise o VÍDEO INTEIRO, não um quadro só: a edição muda ao longo do tempo. Seu trabalho é descobrir COMO o vídeo foi editado e montar um MODELO DE EDIÇÃO que o editor consiga repetir em outros cortes.

MÉTODO (meça; não chute):
0. INVENTÁRIO — percorra o vídeo do 0 ao último segundo, de 3 em 3 segundos no máximo, e anote CADA trecho (leitura.inventario) olhando a legenda de verdade naquele momento (arrumação, posição, cor, tamanho): qual tipo de legenda aparece, o enquadramento e os efeitos (cor, P&B, acentos, sons). Sem buracos, até o fim. É dele que sai o modelo: todo tipo de legenda do inventário precisa ter um modelo (a principal em "legenda", os outros em "legendas_extras").
1. LEITURA — descreva o que vê:
   - Linha do tempo: o vídeo inteiro em trechos, em ordem, com os tempos (o que muda em cada trecho).
   - Enquadramento: o vídeo ocupa a tela toda ou fica dentro de uma caixa/cartão? Meça a caixa nos quadros grandes (x, y, largura, altura em pixels de ${REF_W}x${REF_H}; o quadro grande tem 540 de largura = metade). Muda ao longo do vídeo (tela cheia em uns trechos, caixa em outros; caixa alta no plano fechado e larga no aberto)?
   - Fundo atrás da caixa: cor principal (#RRGGBB).
   - Pessoa: a cabeça ou as mãos passam por cima da borda de cima da caixa (recorte da pessoa)?
   - Cor: há trechos em preto e branco (começo/fim)?
   - Texto antigo: o vídeo original tinha letreiro/legenda que foi cortado ou borrado (faixa de cima/de baixo)? Quanto da altura?
   - Legenda: onde fica em relação à caixa, letra, destaque, ritmo e entrada.
2. MODELO — traduza para os campos, usando SÓ o que o editor sabe fazer.

REGRAS
- recorte.usar = true se em algum trecho importante o vídeo aparece numa caixa sobre um fundo; senão false (os outros campos do recorte ficam com valores neutros).
- edicao: cor (visual), aproximações/zoom no mesmo plano e o ritmo delas, momento em preto e branco, painéis/flashes de cor nas trocas, efeitos sonoros e trilha de fundo (clima) — o que você VÊ e OUVE no vídeo inteiro.
- trecho: se a caixa aparece só numa parte do vídeo (ex.: do 1/3 aos 2/3), diga onde em fração da duração; null se é o vídeo todo.
- caixa: medida em pixels de ${REF_W}x${REF_H}; deixe a caixa dentro do quadro. automatica = true só se a caixa troca de formato com o plano.
- pessoaSaindo = true só se a cabeça/mãos passam visivelmente da borda de cima.
- cortarEmCima/cortarEmbaixo: fração da ALTURA do vídeo original que some (0 se nada foi escondido).
- LEGENDAS: o vídeo pode ter VÁRIOS tipos de legenda. "legenda" é a principal (a que aparece na maior parte do tempo). Cada OUTRO tipo diferente vai em "legendas_extras" com o papel: "trechos" (frase forte com um estilo especial, ex.: palavras espalhadas em volta da pessoa — layout "espalhado" — ou em CASCATA, grupos de 2–3 palavras empilhadas que trocam de lado e descem em zigue-zague — layout "cascata"), "destaque" (palavra enorme com as pequenas em volta), "pb" (cor própria no trecho preto e branco), "abertura"/"fechamento" (só no começo/fim), "outro". Não repita a principal; se só existe um tipo, deixe a lista vazia. Descreva todos em leitura.legendas.
  ESPALHADA x CASCATA (não confunda): espalhada = em cada LINHA há uma palavra à esquerda E outra à direita, na MESMA altura (colunas lado a lado). cascata = 2–3 palavras EMPILHADAS do MESMO lado, uma embaixo da outra; só depois a frase passa para o outro lado, mais embaixo (zigue-zague descendo) — nunca há palavra dos dois lados na mesma altura.
  Um item POR TIPO: se muda a COR, a ARRUMAÇÃO (linha, empilhada, espalhada) ou o TAMANHO, é outro tipo — nunca junte dois numa entrada. A legenda do trecho em preto e branco que tem cor própria (ex.: amarelo-limão) é SEMPRE um item separado com papel "pb", com a cor dela; os outros tipos ficam com a cor que têm fora do P&B.
- edicao.transicoes: conte os acentos (quantidade) e diga se caem junto das trocas de enquadramento (nasEmendas). edicao.somDetalhe: o som que você OUVE em cada momento. trilha.volume: baixa se mal se ouve sob a voz.
- legenda: mesmas regras de um modelo de legenda — duas fontes (só estas famílias: ${fonts.join(', ')}), zona segura (positionY 0.3 a 0.8), legibilidade com sombra/contorno. Se a legenda fica dentro/embaixo da caixa, ponha positionY nessa altura.
- As ideias escritas pela pessoa têm prioridade sobre o que você inferir das imagens.

Responda só com JSON, EXATAMENTE neste formato (troque os valores pelo que você mediu; mantenha todas as chaves):
${JSON.stringify(exampleReply(fonts))}`;
}

/** Trecho em fração da duração; pequeno demais ou o vídeo todo = null. */
function cleanSpan(t) {
  if (!t || typeof t !== 'object') return null;
  const inicio = clamp(t.inicio, 0, 1, NaN), fim = clamp(t.fim, 0, 1, NaN);
  if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim - inicio < 0.1) return null;
  if (inicio <= 0.02 && fim >= 0.98) return null;
  return { inicio: Math.round(inicio * 1000) / 1000, fim: Math.round(fim * 1000) / 1000 };
}

/** Limpa o recorte devolvido pela IA (o app ainda normaliza de novo). */
function sanitizeRecorte(r) {
  const x = r && typeof r === 'object' ? r : {};
  const box = x.caixa && typeof x.caixa === 'object' ? x.caixa : {};
  const bx = clamp(box.x, 0, REF_W - 100, 40);
  const by = clamp(box.y, 0, REF_H - 100, 410);
  const bw = clamp(box.largura, 100, REF_W - bx, 1000);
  const bh = clamp(box.altura, 100, REF_H - by, 1100);
  return {
    usar: x.usar === true,
    caixa: { x: Math.round(bx), y: Math.round(by), largura: Math.round(bw), altura: Math.round(bh) },
    automatica: x.automatica === true,
    cantos: Math.round(clamp(x.cantos, 0, 160, 60)),
    sombra: x.sombra !== false,
    fundo: isHex(x.fundo) ? x.fundo.toUpperCase() : '#141518',
    pessoaSaindo: x.pessoaSaindo === true,
    trecho: cleanSpan(x.trecho),
    pbAbertura: x.pbAbertura === true,
    pbFechamento: x.pbFechamento === true,
    cortarEmCima: clamp(x.cortarEmCima, 0, 0.4, 0),
    cortarEmbaixo: clamp(x.cortarEmbaixo, 0, 0.4, 0),
  };
}

/** Legendas além da principal: papel conhecido, quando (texto curto), quantas por corte e o modelo (o app valida). */
function sanitizeExtraCaptions(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object' && x.legenda && typeof x.legenda === 'object')
    .slice(0, MAX_EXTRA_CAPTIONS)
    .map((x) => {
      const n = Math.round(Number(x.porCorte));
      return {
        papel: CAPTION_ROLES.includes(x.papel) ? x.papel : 'outro',
        quando: typeof x.quando === 'string' ? x.quando.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) : '',
        porCorte: Number.isFinite(n) ? Math.min(4, Math.max(1, n)) : 1,
        legenda: x.legenda,
      };
    });
}

/** Família da cor (branca, preta, cinza ou o matiz): tons parecidos contam como a mesma cor. */
function colorFamily(hex) {
  const n = parseInt(hex.slice(1, 7), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 0.12) return max > 0.8 ? 'branca' : max < 0.2 ? 'preta' : 'cinza';
  let h;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  const deg = (h * 60 + 360) % 360;
  const names = [[20, 'vermelha'], [45, 'laranja'], [75, 'amarela'], [160, 'verde'], [200, 'ciano'], [260, 'azul'], [320, 'roxa'], [360, 'vermelha']];
  return names.find(([limit]) => deg < limit)[1];
}

/** Palavras com posição (centro, de 0 a 1) e altura da letra; o que não for número vira fora. */
function cleanWords(list) {
  return (Array.isArray(list) ? list : [])
    .filter((w) => w && typeof w === 'object' && typeof w.texto === 'string' && Number.isFinite(Number(w.x)) && Number.isFinite(Number(w.y)))
    .slice(0, 20)
    .map((w) => ({
      texto: w.texto.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40),
      x: Math.min(1, Math.max(0, Number(w.x))),
      y: Math.min(1, Math.max(0, Number(w.y))),
      altura: Math.min(0.5, Math.max(0, Number(w.altura) || 0)),
    }));
}

const SAME_ROW = 0.025;
const MIN_SIDE_GAP = 0.3;

/**
 * Arrumação da legenda pelas POSIÇÕES das palavras (não pelo nome que a IA deu):
 * dos dois lados na mesma altura = espalhada; empilhadas de um lado e depois do outro, descendo = cascata;
 * tudo numa altura = linha; uma letra bem maior = palavra-grande; empilhadas no meio = empilhada.
 */
function classifyArrangement(words) {
  if (!words.length) return null;
  const side = (w) => (w.x < 0.4 ? 'L' : w.x > 0.6 ? 'R' : 'C');
  // Um lado e o outro só contam com vão de verdade entre eles e nada no meio (senão é uma linha larga no centro).
  const splitRow = (r) => {
    const ls = r.words.filter((w) => side(w) === 'L');
    const rs = r.words.filter((w) => side(w) === 'R');
    return ls.length > 0 && rs.length > 0 && !r.words.some((w) => side(w) === 'C')
      && Math.min(...rs.map((w) => w.x)) - Math.max(...ls.map((w) => w.x)) >= MIN_SIDE_GAP;
  };
  const sides = words.map(side);
  const both = sides.includes('L') && sides.includes('R');
  const rows = [];
  for (const w of [...words].sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(r.y - w.y) <= SAME_ROW);
    if (row) row.words.push(w); else rows.push({ y: w.y, words: [w] });
  }
  const sized = words.filter((w) => w.altura > 0).map((w) => w.altura);
  const big = sized.length >= 2 && Math.max(...sized) / Math.min(...sized) >= 1.8;
  const pairRows = rows.filter(splitRow).length;
  if (both && rows.length === 1 && pairRows === 0) return big ? 'palavra-grande' : 'linha';
  if (both) {
    if (rows.length === 1) return 'comparacao';
    if (pairRows >= 2 || pairRows / rows.length >= 0.5) return 'espalhada';
    // Lados em sequência (na ordem dita): trocas de lado poucas, com palavras empilhadas em cada lado.
    const runs = [];
    for (const sd of sides) if (sd !== 'C' && sd !== runs[runs.length - 1]) runs.push(sd);
    const firstY = (sd) => Math.min(...words.filter((w) => side(w) === sd).map((w) => w.y));
    if (runs.length >= 2 && runs.length <= Math.ceil(words.length / 2) && firstY(runs[1]) > firstY(runs[0])) return 'cascata';
    return 'espalhada';
  }
  if (rows.length === 1) return big ? 'palavra-grande' : 'linha';
  if (big) return 'palavra-grande';
  return rows.length >= 3 && rows.every((r) => r.words.length <= 2) ? 'empilhada' : 'linha';
}

/** Arrumação → layout do modelo de legenda (quando o editor sabe fazer). */
const LAYOUT_OF = { linha: 'linha', empilhada: 'empilhado', espalhada: 'espalhado', cascata: 'cascata', 'palavra-grande': 'empilhado', comparacao: 'comparacao' };

/** Inventário trecho a trecho, limpo e em ordem. */
function sanitizeInventory(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object' && Number.isFinite(Number(x.inicio)) && Number.isFinite(Number(x.fim)))
    .slice(0, MAX_INVENTORY)
    .map((x) => {
      const a = Math.max(0, Number(x.inicio));
      const b = Math.max(a, Number(x.fim));
      const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160) : '');
      return {
        inicio: Math.round(a * 10) / 10, fim: Math.round(b * 10) / 10,
        legenda: INVENTORY_CAPTIONS.includes(x.legenda) ? x.legenda : 'outro',
        palavras: cleanWords(x.palavras),
        // As posições das palavras decidem a arrumação; sem elas, vale o que a IA disse.
        arrumacao: classifyArrangement(cleanWords(x.palavras)) || (ARRANGEMENTS.includes(x.arrumacao) ? x.arrumacao : 'linha'),
        posicao: POSITIONS.includes(x.posicao) ? x.posicao : 'meio',
        cor: isHex(x.cor) ? colorFamily(x.cor) : text(x.cor).toLowerCase().split(/\s+/)[0] || 'branca',
        tamanho: SIZES.includes(x.tamanho) ? x.tamanho : 'media',
        enquadramento: text(x.enquadramento), efeitos: text(x.efeitos),
      };
    })
    .sort((p, q) => p.inicio - q.inicio);
}

/** Aparência da legenda num trecho (o que a pessoa vê), sem depender do nome que a IA deu. */
function captionLook(x) {
  return `${x.arrumacao}|${x.posicao}|${x.cor}|${x.tamanho}`;
}

/**
 * Grupos de trechos com a MESMA aparência de legenda. O grupo com mais tempo é a principal; cada outro grupo
 * precisa de um modelo (se a IA o chamou de "principal", ele também falta).
 */
function lookGroups(inventory) {
  const groups = new Map();
  for (const x of inventory) {
    if (x.legenda === 'nenhuma' || x.arrumacao === 'sem-legenda') continue;
    const key = captionLook(x);
    const g = groups.get(key) || { key, seconds: 0, items: [] };
    g.seconds += x.fim - x.inicio;
    g.items.push(x);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.seconds - a.seconds);
}

/** Grupos de aparência diferente da principal que não têm modelo ainda (papéis já modelados contam). */
function uncoveredLooks(inventory, extras) {
  const [main, ...others] = lookGroups(inventory);
  if (!main) return [];
  const have = new Set(extras.map((x) => x.papel));
  return others.filter((g) => {
    const roles = new Set(g.items.map((x) => x.legenda));
    return [...roles].every((r) => r === 'principal' || r === 'outro' || !have.has(r));
  });
}

/** Tipos de legenda que aparecem no inventário mas ficaram sem modelo. */
function missingCaptionRoles(inventory, extras) {
  const have = new Set(extras.map((x) => x.papel));
  return [...new Set(inventory.map((x) => x.legenda))].filter((r) => r !== 'principal' && r !== 'nenhuma' && !have.has(r));
}

/** O inventário em texto (uma linha por trecho) para a tela. */
function inventoryText(inventory) {
  const fmt = (n) => String(n).replace('.', ',');
  return inventory.map((x) => `${fmt(x.inicio)}–${fmt(x.fim)} s: legenda ${x.legenda} (${x.arrumacao}, ${x.posicao}, ${x.cor}, ${x.tamanho})${x.palavras && x.palavras.length ? ` "${x.palavras.map((w) => w.texto).join(' ')}"` : ''} · ${x.enquadramento || '—'} · ${x.efeitos || 'nenhum'}`).join('\n');
}

function buildCompletionTool(fonts) {
  const caption = buildCaptionTool(fonts).input_schema.properties;
  return {
    name: 'completar_legendas',
    description: 'Registra os modelos dos tipos de legenda que faltaram.',
    input_schema: {
      type: 'object',
      properties: {
        legendas_extras: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              papel: { type: 'string', enum: CAPTION_ROLES }, quando: { type: 'string' }, porCorte: { type: 'integer' }, legenda: caption.modelo,
            },
            required: ['papel', 'quando', 'porCorte', 'legenda'],
          },
        },
      },
      required: ['legendas_extras'],
    },
  };
}

/**
 * @param {{ generateJson: Function }} llm
 * @returns {(input: object) => Promise<{ template: object, reading: object, provider: string }>}
 */
function createEditStudy(llm) {
  return async function studyEdit(input) {
    const { images, videos, timeline, notes, fonts } = sanitizeEditStudy(input);
    const user = [
      videos.length ? `Vídeos inteiros (${videos.length}): ${videos.map((v, i) => `${i + 1}. ${v.label}`).join('; ')}.` : 'Sem o vídeo inteiro: use as folhas, que cobrem o vídeo todo.',
      timeline.length ? `Duração e cortes de câmera:\n${timeline.map((t) => `- ${t.label}: ${t.duration.toFixed(1)} s; cortes em ${t.cuts.length ? t.cuts.map((c) => c.toFixed(1)).join(', ') : 'nenhum'} s`).join('\n')}` : '',
      `Imagens (${images.length}): ${images.map((img, i) => `${i + 1}. ${img.label}`).join('; ')}.`,
      notes ? `IDEIAS DA PESSOA:\n${notes}` : 'A pessoa não escreveu ideias: baseie-se só nos quadros.',
    ].join('\n\n');
    const { parsed, provider } = await llm.generateJson({
      system: buildSystem(fonts),
      user,
      tool: buildTool(fonts),
      maxTokens: MAX_TOKENS,
      images: images.map(({ mime, data }) => ({ mime, data })),
      videos: videos.map(({ mime, data }) => ({ mime, data })),
      temperature: STUDY_TEMPERATURE,
      thinking: STUDY_THINKING,
      geminiModel: STUDY_GEMINI_MODEL,
      videoTimeoutMs: STUDY_VIDEO_TIMEOUT_MS,
    });
    const modelo = parsed && typeof parsed.modelo === 'object' ? parsed.modelo : null;
    if (!modelo || !modelo.legenda || typeof modelo.legenda !== 'object') throw new Error('A IA não devolveu um modelo de edição.');
    const reading = parsed.leitura && typeof parsed.leitura === 'object' ? { ...parsed.leitura } : {};
    // Alguns provedores devolvem listas: viram linhas de texto (a tela mostra texto).
    for (const [k, v] of Object.entries(reading)) if (k !== 'inventario' && Array.isArray(v)) reading[k] = v.filter((x) => typeof x === 'string').join('\n');
    const inventory = sanitizeInventory(reading.inventario);
    let extras = sanitizeExtraCaptions(modelo.legendas_extras);
    // Conferência: todo tipo de legenda do inventário precisa de um modelo. Faltou? Pede só os que faltaram.
    // Mesma aparência da principal é a principal, seja qual for o nome que a IA deu (não vira tipo novo).
    const mainLook = lookGroups(inventory)[0];
    const relabeled = new Set();
    if (mainLook) {
      for (const x of mainLook.items) {
        if (x.legenda !== 'principal') { relabeled.add(x.legenda); x.legenda = 'principal'; }
      }
    }
    extras = extras.filter((x) => !relabeled.has(x.papel) || inventory.some((i) => i.legenda === x.papel));
    // Aparência diferente da principal sem modelo (ex.: a IA chamou de "principal"): ganha um papel livre.
    const FREE_ROLES = ['trechos', 'destaque', 'abertura', 'fechamento', 'outro'];
    for (const g of uncoveredLooks(inventory, extras)) {
      // Papel específico que a IA já deu (ex.: "pb") fica; só "principal"/"outro" ganham papel novo.
      const named = [...new Set(g.items.map((x) => x.legenda))].filter((r) => r !== 'principal' && r !== 'outro');
      if (named.length === 1) { for (const x of g.items) x.legenda = named[0]; continue; }
      const used = new Set([...extras.map((x) => x.papel), ...inventory.map((x) => x.legenda)]);
      const role = FREE_ROLES.find((r) => !used.has(r) || g.items.every((x) => x.legenda === r)) || 'outro';
      for (const x of g.items) x.legenda = role;
    }
    const missing = missingCaptionRoles(inventory, extras);
    const looks = uncoveredLooks(inventory, extras);
    if (missing.length || looks.length) {
      const where = [
        ...missing.map((r) => `- papel ${r}: ${inventory.filter((x) => x.legenda === r).map((x) => `${x.inicio}–${x.fim} s`).join(', ')}`),
        ...looks.map((g) => `- legenda ${g.key.replace(/\|/g, ', ')} (diferente da principal): ${g.items.map((x) => `${x.inicio}–${x.fim} s`).join(', ')}`),
      ].join('\n');
      try {
        const more = await llm.generateJson({
          system: buildSystem(fonts),
          user: `${user}\n\nVOCÊ JÁ FEZ O ESTUDO. No seu inventário aparecem estes tipos de legenda que ficaram SEM modelo:\n${where}\nOlhe esses trechos e devolva só "legendas_extras" com um item para cada um (um papel diferente para cada; use o papel indicado quando houver).`,
          tool: buildCompletionTool(fonts),
          maxTokens: MAX_TOKENS,
          // Só as imagens e no provedor que já respondeu: o complemento é pequeno e não pode estourar o tempo.
          images: images.map(({ mime, data }) => ({ mime, data })),
          ...(provider ? { providers: [provider] } : {}),
          temperature: STUDY_TEMPERATURE,
          thinking: STUDY_THINKING,
          geminiModel: STUDY_GEMINI_MODEL,
        });
        // Só entra o que foi pedido: os papéis que faltaram e os dos grupos de aparência sem modelo.
        const wanted = new Set([...missing, ...looks.flatMap((g) => g.items.map((x) => x.legenda))]);
        const have = new Set(extras.map((x) => x.papel));
        const added = sanitizeExtraCaptions(more.parsed && more.parsed.legendas_extras).filter((x) => wanted.has(x.papel) && !have.has(x.papel));
        extras = [...extras, ...added].slice(0, MAX_EXTRA_CAPTIONS);
      } catch (err) {
        console.warn('[edit-study] completar legendas:', err.message);
      }
    }
    // O layout de cada modelo segue a arrumação medida pelas posições (a IA às vezes troca cascata por espalhada).
    const layoutFor = (role) => {
      const counts = {};
      for (const x of inventory) if (x.legenda === role && x.palavras.length) counts[x.arrumacao] = (counts[x.arrumacao] || 0) + (x.fim - x.inicio || 0.1);
      const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      return best ? LAYOUT_OF[best[0]] : null;
    };
    extras = extras.map((x) => {
      const layout = layoutFor(x.papel);
      return layout && x.legenda.layout !== layout ? { ...x, legenda: { ...x.legenda, layout } } : x;
    });
    const mainLayout = layoutFor('principal');
    if (mainLayout && modelo.legenda.layout !== mainLayout) modelo.legenda = { ...modelo.legenda, layout: mainLayout };
    delete reading.inventario;
    if (inventory.length) reading.inventario = inventoryText(inventory);
    return {
      template: {
        name: typeof modelo.name === 'string' && modelo.name.trim() ? modelo.name.trim().slice(0, 60) : 'Modelo estudado',
        description: typeof modelo.description === 'string' ? modelo.description.slice(0, 240) : '',
        recorte: sanitizeRecorte(modelo.recorte),
        edicao: sanitizeEdicao(modelo.edicao),
        legenda: modelo.legenda,
        legendasExtras: extras,
      },
      reading,
      provider,
    };
  };
}

module.exports = {
  createEditStudy, buildTool, sanitizeRecorte, sanitizeEditStudy, sanitizeEdicao, sanitizeExtraCaptions, sanitizeInventory, missingCaptionRoles,
  lookGroups, uncoveredLooks, colorFamily, classifyArrangement,
};
