// RESSOA (Fase 8): TEMA das peças da biblioteca — cores, fontes e plano de fundo escolhidos pela
// pessoa. As peças da fabrica leem um tema em "marca/tema.css" (?tema=marca); o app NÃO escreve na
// pasta dela: o renderizador responde esse endereço com o CSS gerado aqui.

export interface PieceTheme {
  /** Um dos estilos da biblioteca (docs/guia-de-estilos/<nome>.css) ou null = o padrão claro. */
  estilo: string | null;
  /** Cores (#RRGGBB) — vazias ficam as do estilo. */
  colors: { fundo?: string; texto?: string; bloco?: string; marcador?: string };
  /** Textura do fundo (pontilhado/papel do estilo). false = fundo liso. */
  textura: boolean;
  /** Fontes do Ressoa para títulos e para o texto de apoio (null = as do estilo). */
  /** url null = fonte instalada no computador (src: local()). */
  fonts: { titulo?: { family: string; url: string | null } | null; texto?: { family: string; url: string | null } | null };
}

export const DEFAULT_THEME: PieceTheme = { estilo: null, colors: {}, textura: true, fonts: {} };

const HEX = /^#[0-9a-f]{6}$/i;
const ESTILO = /^[a-z0-9-]{2,30}$/;

/** O tema muda alguma coisa? (sem mudança, a peça usa o próprio tema e não pede marca/tema.css). */
export function isThemed(t: PieceTheme): boolean {
  return !!t.estilo || Object.values(t.colors).some((c) => c && HEX.test(c)) || !t.textura || !!t.fonts.titulo || !!t.fonts.texto;
}

/** Nome de estilo seguro (vira nome de arquivo). */
export function safeEstilo(name: unknown): string | null {
  return typeof name === "string" && ESTILO.test(name) ? name : null;
}

const cssString = (s: string) => s.replace(/["\\\n\r]/g, "");
/** Arquivo (url) ou fonte instalada no computador (local). */
const fontSrc = (f: { family: string; url: string | null }) => (f.url ? `url("${cssString(f.url)}")` : `local("${cssString(f.family)}")`);

/**
 * CSS do tema: o estilo escolhido (com as fontes dele apontando para onde estão no computador),
 * as fontes do Ressoa e as cores por cima. `fontUrl(arquivo)` resolve "fontes/X.ttf" do estilo.
 */
export function themeCss(theme: PieceTheme, estiloCss: string | null, fontUrl: (file: string) => string | null): string {
  const parts: string[] = ["/* tema gerado pelo Ressoa */"];
  if (estiloCss) {
    parts.push(estiloCss.replace(/url\((['"]?)fontes\/([^'")]+)\1\)/g, (all, _q, file: string) => {
      const url = fontUrl(file);
      return url ? `url("${cssString(url)}")` : all;
    }));
  }
  const faces: string[] = [];
  const vars: string[] = [];
  const { titulo, texto } = theme.fonts;
  if (titulo) {
    faces.push(`@font-face{font-family:'RessoaTitulo';font-weight:100 900;src:${fontSrc(titulo)}}`);
    vars.push(`--fd:'RessoaTitulo','${cssString(titulo.family)}',system-ui,sans-serif`);
  }
  if (texto) {
    faces.push(`@font-face{font-family:'RessoaTexto';font-weight:100 900;src:${fontSrc(texto)}}`);
    vars.push(`--fm:'RessoaTexto','${cssString(texto.family)}',system-ui,sans-serif`);
  }
  const c = theme.colors;
  const color = (name: string, value: string | undefined) => { if (value && HEX.test(value)) vars.push(`${name}:${value}`); };
  color("--pp", c.fundo);
  color("--ink", c.texto);
  color("--ac", c.bloco);
  color("--mk", c.marcador);
  if (c.fundo || c.texto) {
    // Tons derivados seguem as cores novas (senão ficam os do tema original).
    vars.push("--ink9:var(--ink)", "--ink6:color-mix(in srgb,var(--ink) 68%,var(--pp))", "--ink4:color-mix(in srgb,var(--ink) 45%,var(--pp))",
      "--ink2:color-mix(in srgb,var(--ink) 16%,var(--pp))", "--sur:color-mix(in srgb,var(--pp) 55%,white)",
      "--dot:color-mix(in srgb,var(--ink) 10%,transparent)", "--pp2:color-mix(in srgb,var(--pp) 88%,var(--ink))");
  }
  if (!theme.textura) vars.push("--tex:none");
  parts.push(...faces);
  if (vars.length) parts.push(`html.marca{${vars.join(";")}}`);
  return parts.join("\n");
}
