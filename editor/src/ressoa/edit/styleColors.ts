import type { EditModel } from "./editModels";

// RESSOA: no "Tudo de uma vez" (Estilos), a pessoa ainda troca as CORES antes de aplicar: a letra da
// legenda, o destaque, o fundo da legenda e o fundo do vídeo (quando o estilo põe o vídeo numa caixa).
// A edição do estilo (cor do vídeo, zoom, transições, sons e trilha) fica como o estilo manda.

export interface StyleColors {
  /** Cor da letra (palavras normais). */
  text?: string;
  /** Cor das palavras de destaque. */
  emphasis?: string;
  /** Fundo da legenda: cor, null = sem fundo, ausente = como o estilo. */
  captionBox?: string | null;
  /** Fundo do vídeo (atrás da caixa). Só vale para estilo com caixa. */
  background?: string;
}

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Fundo da legenda novo, quando o estilo não tinha: um pouco transparente, como os prontos. */
const NEW_BOX_ALPHA = "D9";

/** A cor no formato do seletor de cor ("#rrggbb"), sem a transparência. */
export function pickerColor(color: string | null | undefined, fallback = "#ffffff"): string {
  return color && HEX.test(color) ? color.slice(0, 7).toLowerCase() : fallback;
}

/** Troca a cor e mantém a transparência que a cor antiga tinha (ex.: caixa "#000000B3"). */
export function keepAlpha(color: string, previous: string | null | undefined, alphaIfNew = ""): string {
  if (!HEX6.test(color)) return previous ?? color;
  const alpha = previous && HEX.test(previous) && previous.length === 9 ? previous.slice(7) : alphaIfNew;
  return `${color}${alpha}`.toUpperCase();
}

export const hasColorChanges = (colors: StyleColors) => Object.values(colors).some((v) => v !== undefined);

/** O estilo com as cores escolhidas (um estilo novo; o original não muda). */
export function customizeStyle(style: EditModel, colors: StyleColors): EditModel {
  if (!hasColorChanges(colors)) return style;
  const legenda = style.legenda && {
    ...style.legenda,
    fonts: {
      base: colors.text && HEX6.test(colors.text) ? { ...style.legenda.fonts.base, color: colors.text.toUpperCase() } : style.legenda.fonts.base,
      emphasis: colors.emphasis && HEX6.test(colors.emphasis) ? { ...style.legenda.fonts.emphasis, color: colors.emphasis.toUpperCase() } : style.legenda.fonts.emphasis,
    },
    box: colors.captionBox === undefined ? style.legenda.box
      : colors.captionBox === null ? null
        : keepAlpha(colors.captionBox, style.legenda.box, NEW_BOX_ALPHA),
  };
  const recorte = style.recorte && colors.background && HEX6.test(colors.background)
    ? {
      ...style.recorte,
      background: style.recorte.background.kind === "imagem"
        ? style.recorte.background // fundo de imagem: a cor só aparece se a imagem faltar; fica como está
        : { kind: "cor" as const, color: colors.background.toUpperCase() },
    }
    : style.recorte;
  return { ...style, legenda, recorte };
}

// ---- Estilos prontos editáveis: criar um novo a partir deles ou atualizar ----
const MAX_NAME = 60;

/** Estilo pronto com a versão da pessoa por cima (`edited`: dá para voltar ao original). */
export type LibraryStyle = EditModel & { edited?: boolean };

/**
 * Junta os estilos prontos com os salvos: um salvo com o MESMO id de um pronto é a versão atualizada
 * dele (fica no lugar do pronto); os outros são "Meus estilos".
 */
export function styleLibrary(builtIns: readonly EditModel[], saved: EditModel[]): { ready: LibraryStyle[]; mine: EditModel[] } {
  const ids = new Set(builtIns.map((s) => s.id));
  const ready = builtIns.map((s) => {
    const own = saved.find((m) => m.id === s.id);
    return own ? { ...own, builtIn: true, edited: true } : s;
  });
  return { ready, mine: saved.filter((m) => !ids.has(m.id)) };
}

/** Cópia como estilo novo da pessoa (id novo; o original fica como está). */
export function copyStyle(style: EditModel, name: string, now = new Date()): EditModel {
  const { edited: _edited, ...rest } = style as LibraryStyle;
  void _edited;
  return {
    ...rest,
    id: `meu-${now.getTime().toString(36)}`,
    name: name.trim().slice(0, MAX_NAME) || `${style.name} (meu)`.slice(0, MAX_NAME),
    builtIn: false,
    createdAt: now.toISOString(),
  };
}

/** Atualiza o próprio estilo (mesmo id): num pronto, vira a versão da pessoa no lugar dele. */
export function updateStyle(style: EditModel, name: string): EditModel {
  const { edited: _edited, ...rest } = style as LibraryStyle;
  void _edited;
  return { ...rest, name: name.trim().slice(0, MAX_NAME) || style.name };
}
