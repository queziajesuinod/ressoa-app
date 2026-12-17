import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { dialog, type BrowserWindow } from "electron";
import type { MediaAsset } from "../../../src/core/types";
import { CAPTION_FONTS } from "../../../src/ressoa/captions/textFont";
import { parseCatalog, pieceKeys, pieceQuery, PIECE_SECONDS, withKeys, type PieceInfo } from "./catalog";
import { renderPiece } from "./render";
import { isThemed, safeEstilo, themeCss, type PieceTheme } from "./theme";

// RESSOA (Fase 8): a BIBLIOTECA DE ANIMAÇÕES da pessoa ligada à Edição. Ela aponta a pasta da
// fabrica dela; o app lê o catálogo, pede à IA o plano (qual peça, em que palavra, com que texto —
// seguindo o roteiro que ela escreveu) e renderiza cada peça no tema dela. A pasta não é alterada
// nem copiada para o app (licença de uso pessoal da biblioteca).

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;
type PostJson = (pathname: string, body: unknown, timeoutMs: number, signal: AbortSignal) => Promise<unknown>;

const CONFIG = "ressoa-biblioteca.json";
const PLAN_TIMEOUT = 120_000;
const MAX_WORDS = 1500;
const MAX_BRIEF = 4000;

export interface PiecesStatus {
  root: string | null;
  pieces: Pick<PieceInfo, "id" | "nome" | "tipo" | "linha" | "alfa">[];
  estilos: string[];
  error?: string;
}

export interface ThemeChoice {
  estilo: string | null;
  colors: PieceTheme["colors"];
  textura: boolean;
  fonts: { titulo?: string | null; texto?: string | null };
}

export function registerPiecesIPC({ handle, getWindow, postJson, userFile, fontDirs, importAsset, fontFileOf }: {
  /** Arquivo de uma fonte adicionada pela pessoa (null = não é dela). */
  fontFileOf?: (family: string) => Promise<string | null>;
  handle: Handle;
  getWindow: () => BrowserWindow | null;
  postJson: PostJson;
  userFile: (name: string) => string;
  /** Pastas com as fontes do Ressoa (dev e instalado). */
  fontDirs: string[];
  importAsset: (file: string) => Promise<MediaAsset>;
}) {
  let catalog: { root: string; pieces: PieceInfo[] } | null = null;
  let active: AbortController | null = null;

  async function savedRoot(): Promise<string | null> {
    try {
      const raw = JSON.parse(await readFile(userFile(CONFIG), "utf8")) as { root?: unknown };
      return typeof raw.root === "string" && path.isAbsolute(raw.root) ? raw.root : null;
    } catch {
      return null;
    }
  }

  async function load(root: string): Promise<PieceInfo[]> {
    if (catalog?.root === root) return catalog.pieces;
    const raw = JSON.parse(await readFile(path.join(root, "tools", "v2", "catalogo.json"), "utf8"));
    // As chaves de cada peça vêm do HTML dela (o exemplo do catálogo nem sempre mostra todas).
    const pieces = await Promise.all(parseCatalog(raw).map(async (p) => {
      const html = await readFile(path.join(root, "tools", "v2", p.file), "utf8").catch(() => "");
      return withKeys(p, pieceKeys(html));
    }));
    if (!pieces.length) throw new Error("O catálogo da biblioteca não tem peças verticais que o Ressoa use.");
    catalog = { root, pieces };
    return pieces;
  }

  async function status(): Promise<PiecesStatus> {
    const root = await savedRoot();
    if (!root) return { root: null, pieces: [], estilos: [] };
    try {
      const pieces = await load(root);
      const estilos = (await readdir(path.join(root, "docs", "guia-de-estilos")).catch(() => [] as string[]))
        .filter((f) => f.endsWith(".css")).map((f) => f.replace(/\.css$/, "")).filter((n) => safeEstilo(n)).sort();
      return { root, pieces: pieces.map(({ id, nome, tipo, linha, alfa }) => ({ id, nome, tipo, linha, alfa })), estilos };
    } catch (err) {
      return { root, pieces: [], estilos: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  handle("ressoa:pieces-status", () => status());

  handle("ressoa:pieces-connect", async () => {
    const win = getWindow();
    const options = { title: "Pasta da biblioteca de animações (a pasta da fabrica)", properties: ["openDirectory"] as "openDirectory"[] };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return status();
    // Aceita a raiz ou uma pasta de dentro (tools, tools/v2).
    let root = path.resolve(picked.filePaths[0]);
    for (let i = 0; i < 3 && !existsSync(path.join(root, "tools", "v2", "catalogo.json")); i += 1) root = path.dirname(root);
    if (!existsSync(path.join(root, "tools", "v2", "catalogo.json"))) {
      throw new Error("Essa pasta não tem a biblioteca (procurei tools/v2/catalogo.json). Escolha a pasta da fabrica.");
    }
    catalog = null;
    await load(root);
    await mkdir(path.dirname(userFile(CONFIG)), { recursive: true });
    await writeFile(userFile(CONFIG), JSON.stringify({ root }, null, 2));
    return status();
  });

  handle("ressoa:pieces-cancel", () => {
    active?.abort();
    return true;
  });

  /** A IA escolhe os momentos e escreve os textos das peças a partir da fala e do roteiro. */
  handle("ressoa:pieces-plan", async (input: unknown) => {
    const root = await savedRoot();
    if (!root) throw new Error("Ligue a biblioteca de animações primeiro.");
    const pieces = await load(root);
    const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const allowed = new Set(Array.isArray(r.ids) ? r.ids.filter((x): x is string => typeof x === "string") : pieces.map((p) => p.id));
    const offer = pieces.filter((p) => allowed.has(p.id));
    if (!offer.length) throw new Error("Nenhum tipo de animação escolhido.");
    const words = (Array.isArray(r.words) ? r.words : []).slice(0, MAX_WORDS)
      .map((w) => w as { w?: unknown; s?: unknown; e?: unknown })
      .filter((w) => typeof w.w === "string" && Number.isFinite(w.s) && Number.isFinite(w.e))
      .map((w) => ({ w: String(w.w).slice(0, 40), s: Math.round(Number(w.s) * 100) / 100, e: Math.round(Number(w.e) * 100) / 100 }));
    if (words.length < 5) throw new Error("Este corte tem pouca fala para escolher animações.");
    const controller = new AbortController();
    active = controller;
    try {
      const result = await postJson("/api/desktop/ai/direct-pieces", {
        words,
        brief: typeof r.brief === "string" ? r.brief.slice(0, MAX_BRIEF) : "",
        density: ["calma", "media", "intensa"].includes(r.density as string) ? r.density : "media",
        max: Math.min(8, Math.max(1, Math.round(Number(r.max) || 3))),
        pieces: offer.map((p) => ({ id: p.id, nome: p.nome, tipo: p.tipo, linha: p.linha, params: p.params, alfa: p.alfa })),
      }, PLAN_TIMEOUT, controller.signal) as { plan?: unknown };
      const plan = Array.isArray(result?.plan) ? result.plan : [];
      return plan
        .map((x) => x as { id?: unknown; at?: unknown; dur?: unknown; values?: unknown; why?: unknown })
        .filter((x) => typeof x.id === "string" && offer.some((p) => p.id === x.id) && Number.isFinite(x.at))
        .map((x) => ({
          id: String(x.id),
          at: Number(x.at),
          dur: Math.min(PIECE_SECONDS.max, Math.max(PIECE_SECONDS.min, Number(x.dur) || 3)),
          values: x.values && typeof x.values === "object" ? x.values as Record<string, unknown> : {},
          why: typeof x.why === "string" ? x.why.slice(0, 200) : "",
        }));
    } finally {
      if (active === controller) active = null;
    }
  });

  /** Renderiza uma peça (do plano) no tema escolhido e importa como mídia do projeto. */
  handle("ressoa:pieces-render", async (input: unknown) => {
    const root = await savedRoot();
    if (!root) throw new Error("Ligue a biblioteca de animações primeiro.");
    const pieces = await load(root);
    const r = (input && typeof input === "object" ? input : {}) as { id?: unknown; values?: unknown; dur?: unknown; theme?: unknown };
    const piece = pieces.find((p) => p.id === r.id);
    if (!piece) throw new Error("Essa animação não está na biblioteca.");
    const theme = await resolveTheme(root, r.theme);
    const query = pieceQuery(piece, r.values && typeof r.values === "object" ? r.values as Record<string, unknown> : {}, {
      dur: Number(r.dur) || 3, themed: isThemed(theme.theme),
    });
    const controller = active ?? new AbortController();
    const owned = !active;
    if (owned) active = controller;
    try {
      const win = getWindow();
      const rendered = await renderPiece(
        { root, fontDirs, cacheDir: userFile("ressoa-pecas") }, piece.file, query, theme.css, controller.signal,
        (done, total) => win?.webContents.send("ressoa:pieces-progress", { id: piece.id, name: piece.nome, done, total }),
      );
      const asset = await importAsset(rendered.file);
      return { asset: { ...asset, name: piece.nome }, duration: rendered.duration, cues: rendered.cues, alfa: piece.alfa };
    } finally {
      if (owned && active === controller) active = null;
    }
  });

  /** Tema escolhido na tela → CSS (estilo da biblioteca + fontes do Ressoa + cores). */
  async function resolveTheme(root: string, input: unknown): Promise<{ theme: PieceTheme; css: string }> {
    const t = (input && typeof input === "object" ? input : {}) as Partial<ThemeChoice>;
    const estilo = safeEstilo(t.estilo);
    // Fonte do Ressoa → arquivo dele; adicionada pela pessoa → arquivo guardado; do computador → local().
    const fontFile = async (family: unknown) => {
      if (typeof family !== "string" || !family.trim()) return null;
      const font = CAPTION_FONTS.find((f) => f.family === family);
      const dir = font && fontDirs.find((d) => existsSync(path.join(d, font.file)));
      if (font && dir) return { family: font.family, url: pathToFileURL(path.join(dir, font.file)).href };
      const added = await fontFileOf?.(family);
      if (added) return { family, url: pathToFileURL(added).href };
      return { family: family.slice(0, 80), url: null };
    };
    const colors = (t.colors && typeof t.colors === "object" ? t.colors : {}) as PieceTheme["colors"];
    const theme: PieceTheme = {
      estilo,
      colors: { fundo: colors.fundo, texto: colors.texto, bloco: colors.bloco, marcador: colors.marcador },
      textura: t.textura !== false,
      fonts: { titulo: await fontFile(t.fonts?.titulo), texto: await fontFile(t.fonts?.texto) },
    };
    const estiloCss = estilo ? await readFile(path.join(root, "docs", "guia-de-estilos", `${estilo}.css`), "utf8").catch(() => null) : null;
    const fontDirsOfLibrary = [path.join(root, "tools", "video-use", "assets", "fontes"), path.join(root, "tools", "v2", "nucleo", "fontes")];
    const css = themeCss(theme, estiloCss, (file) => {
      if (!/^[\w\-[\]. ]+\.(ttf|otf|woff2?)$/i.test(file)) return null;
      const dir = fontDirsOfLibrary.find((d) => existsSync(path.join(d, file)));
      return dir ? pathToFileURL(path.join(dir, file)).href : null;
    });
    return { theme, css };
  }
}
