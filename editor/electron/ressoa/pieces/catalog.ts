// RESSOA (Fase 8): BIBLIOTECA DE ANIMAÇÕES da pessoa (a pasta da fabrica dela, no computador dela).
// Funções puras: ler o catálogo, escolher as peças que servem num corte vertical por cima da fala e
// montar o endereço de cada peça com o texto. Nada da biblioteca vem junto com o app.

export interface PieceInfo {
  id: string;
  /** Caminho relativo a tools/v2 (ex.: "pecas/t_frase.html"). */
  file: string;
  nome: string;
  tipo: string;
  linha: string;
  descricao: string;
  /** Parâmetros do exemplo (o que a peça recebe), na ordem. */
  params: Record<string, string>;
  /** Por cima do vídeo (transparente) ou tela cheia. */
  alfa: boolean;
}

/** Parâmetros que o app controla (não vêm da IA). */
const RESERVED = new Set(["alfa", "tema", "ar", "vivo", "repete", "sai", "i3d"]);
const ID = /^[a-z][a-z0-9_]{1,40}$/;
const FILE = /^pecas\/[a-z0-9_]+\.html$/;
/** Famílias de peça tela-cheia que são só texto (servem sem recortar a pessoa). */
const FULLSCREEN_TEXT = new Set(["t", "k", "p", "o", "g", "x"]);
const MAX_PIECES = 160;

/** "?a=1&b=dois" → {a: "1", b: "dois"} (sem os parâmetros reservados). */
export function parseQuery(query: string): Record<string, string> {
  const out: Record<string, string> = {};
  const q = query.trim().replace(/^\?/, "");
  if (!q) return out;
  for (const [k, v] of new URLSearchParams(q)) {
    if (!RESERVED.has(k) && /^[a-z][a-z0-9_]{0,20}$/i.test(k)) out[k] = v;
  }
  return out;
}

/**
 * Peças da biblioteca que servem num corte vertical: as que estão na biblioteca (têm tipo), em pé
 * (1080×1920), sem camadas (precisariam recortar a pessoa) e — se forem tela cheia — só de texto.
 */
export function parseCatalog(raw: unknown): PieceInfo[] {
  const pecas = raw && typeof raw === "object" && Array.isArray((raw as { pecas?: unknown }).pecas) ? (raw as { pecas: unknown[] }).pecas : [];
  const out: PieceInfo[] = [];
  for (const p of pecas) {
    if (!p || typeof p !== "object") continue;
    const x = p as Record<string, unknown>;
    const id = String(x.id ?? "");
    const file = String(x.arquivo ?? "");
    if (!ID.test(id) || !FILE.test(file) || typeof x.tipo !== "string" || !x.tipo.trim()) continue;
    if (x.formato !== "1080x1920" || x.camadas === true) continue;
    const alfa = x.alfa === true;
    const familia = typeof x.familia === "string" ? x.familia : id.split("_")[0];
    if (!alfa && !FULLSCREEN_TEXT.has(familia)) continue;
    out.push({
      id,
      file,
      nome: String(x.nome ?? id).slice(0, 80),
      tipo: x.tipo.trim().slice(0, 60),
      linha: String(x.linha ?? "").slice(0, 200),
      descricao: String(x.descricao ?? "").slice(0, 240),
      params: parseQuery(typeof x.exemplo === "string" ? x.exemplo : ""),
      alfa,
    });
    if (out.length >= MAX_PIECES) break;
  }
  return out;
}

/**
 * Chaves que a peça lê de verdade (`D.q('l')`, `D.n('dur')`, `D.b('x')` no HTML dela) — o exemplo
 * do catálogo às vezes mostra só algumas. Sem as reservadas do app.
 */
export function pieceKeys(html: string): string[] {
  const keys = new Set<string>();
  for (const m of html.matchAll(/\bD\.(?:q|n|b)\(\s*['"]([a-z][a-z0-9_]{0,20})['"]/gi)) {
    if (!RESERVED.has(m[1])) keys.add(m[1]);
  }
  return [...keys];
}

/** Junta as chaves lidas no HTML às do exemplo (as novas sem valor: a peça usa o padrão dela). */
export function withKeys(piece: PieceInfo, keys: string[]): PieceInfo {
  const params = { ...piece.params };
  for (const k of keys) if (!(k in params)) params[k] = "";
  return { ...piece, params };
}

/** Segundos que uma peça pode ficar na tela. */
export const PIECE_SECONDS = { min: 1.5, max: 8 } as const;

/**
 * Endereço (só a parte "?…") de uma peça com os textos escolhidos: só as chaves que a peça conhece
 * (as do exemplo; o que faltar fica com o valor do exemplo), textos curtos, a duração presa na
 * faixa e os parâmetros do app por último.
 */
export function pieceQuery(piece: Pick<PieceInfo, "params" | "alfa">, values: Record<string, unknown>, opts: { dur: number; themed: boolean }): string {
  const q = new URLSearchParams();
  for (const key of Object.keys(piece.params)) {
    if (key === "dur") continue;
    const v = values[key];
    const text = typeof v === "string" || typeof v === "number" ? String(v) : piece.params[key];
    // Sem valor (nem da IA nem do exemplo): não manda — a peça usa o padrão dela.
    if (!text.trim()) continue;
    q.set(key, text.replace(/[\u0000-\u001f]/g, " ").slice(0, 300));
  }
  q.set("dur", String(Math.round(Math.min(PIECE_SECONDS.max, Math.max(PIECE_SECONDS.min, opts.dur)) * 100) / 100));
  if (piece.alfa) q.set("alfa", "1");
  if (opts.themed) q.set("tema", "marca");
  return `?${q.toString()}`;
}
