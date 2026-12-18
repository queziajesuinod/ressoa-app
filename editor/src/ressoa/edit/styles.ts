// RESSOA: ESTILOS prontos — um pacote só com legenda + recorte (ou tela cheia) + edição (cor, zoom, transições,
// sons e trilha), aplicado com um clique em todos os cortes. Monta com os modelos que o app já tem.
import { BUILT_IN_TEMPLATES, type CaptionTemplate } from "../captions/templates";
import { BUILT_IN_EDITS, type EditTemplate } from "./applyEdit";
import type { EditModel } from "./editModels";
import { RECORTE_PRESETS, type RecorteSettings } from "./recorte";

const caption = (id: string, patch: Partial<CaptionTemplate> = {}): CaptionTemplate => {
  const t = BUILT_IN_TEMPLATES.find((x) => x.id === id) ?? BUILT_IN_TEMPLATES[0];
  return { ...t, ...patch };
};
const edit = (id: string): EditTemplate => BUILT_IN_EDITS.find((x) => x.id === id) ?? BUILT_IN_EDITS[0];
const recorte = (id: string): RecorteSettings => {
  const p = RECORTE_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Recorte ${id} não existe.`);
  return p.settings;
};
const CREATED = "2026-12-17T00:00:00.000Z";

/**
 * Com caixa, a legenda vai para fora dela (abaixo); a altura sai da caixa de cada modelo de recorte:
 * Cartão termina em 1190/1920 (0,62); caixa alta em 1510/1920 (0,79).
 */
export const BUILT_IN_STYLES: readonly EditModel[] = [
  {
    id: "estilo-palco-vibrante", name: "Palco vibrante", builtIn: true, createdAt: CREATED,
    description: "Da referência de culto (destrinchada): tela cheia, legenda pequena no peito, a frase mais forte Espalhada em volta da pessoa, acentos de cor com whoosh nas trocas e um P&B com legenda neon.",
    recorte: null, legenda: caption("no-peito"), edit: edit("palco-vibrante"),
    especial: { templateId: "espalhado", perCut: 1 },
  },
  {
    id: "estilo-pregacao", name: "Pregação", builtIn: true, createdAt: CREATED,
    description: "Tela cheia, legenda empilhada com destaque em serifa, cor quente, zoom nas frases e trilha inspiradora.",
    recorte: null, legenda: caption("pregacao"), edit: edit("pregacao"),
  },
  {
    id: "estilo-cartao-azul", name: "Cartão azul", builtIn: true, createdAt: CREATED,
    description: "Vídeo num cartão sobre fundo azul com a pessoa saindo por cima; legenda limpa logo abaixo do cartão.",
    recorte: recorte("cartao-azul"), legenda: caption("simples", { positionY: 0.68 }), edit: edit("documentario"),
  },
  {
    id: "estilo-primavera", name: "Primavera", builtIn: true, createdAt: CREATED,
    description: "Caixa automática sobre rosa claro, P&B na abertura e no fechamento, legenda editorial e edição calma.",
    recorte: recorte("primavera"), legenda: caption("editorial", { positionY: 0.84 }), edit: edit("calmo"),
  },
  {
    id: "estilo-noite", name: "Noite intensa", builtIn: true, createdAt: CREATED,
    description: "Caixa alta sobre fundo escuro, legenda gigante, contraste forte e trocas rápidas.",
    recorte: recorte("noite"), legenda: caption("gigante", { positionY: 0.84 }), edit: edit("intenso"),
  },
  {
    id: "estilo-documentario", name: "Documentário", builtIn: true, createdAt: CREATED,
    description: "Tela cheia, legenda sóbria embaixo, cor natural e quase sem efeitos: o conteúdo fala.",
    recorte: null, legenda: caption("documentario"), edit: edit("documentario"),
  },
  {
    id: "estilo-trailer", name: "Trailer", builtIn: true, createdAt: CREATED,
    description: "Tela cheia de cinema: letras espaçadas, aproximações fortes, painéis escuros e trilha épica.",
    recorte: null, legenda: caption("trailer"), edit: edit("trailer"),
  },
];
