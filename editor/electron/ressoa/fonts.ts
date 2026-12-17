import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { GlobalFonts } from "@napi-rs/canvas";
import { dialog, type BrowserWindow } from "electron";

// RESSOA: FONTES DO COMPUTADOR na legenda e nas animações. Duas origens:
// - as instaladas no Windows/macOS (a exportação já as enxerga pelo @napi-rs/canvas);
// - as que a pessoa adiciona (.ttf/.otf — ex.: a pasta de fontes da fabrica, Google Fonts baixadas):
//   o app guarda uma cópia na pasta dele e registra para a prévia, a exportação e as animações.

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

const EXT = /\.(ttf|otf)$/i;
const MAX_FONT_BYTES = 30 * 1024 * 1024;
const MAX_FONTS = 300;
const SAFE_FILE = /^[\w\-. ()[\]+]{1,120}\.(ttf|otf)$/i;
/** Fontes de símbolos/sistema que não servem para legenda. */
const HIDDEN = /^(marlett|webdings|wingdings.*|symbol|segoe (mdl2|fluent) assets|holomdl2 assets|bookshelf symbol 7|ms outlook|ms reference specialty|segoe ui (emoji|symbol|historic))$/i;

export interface AddedFont {
  family: string;
  file: string;
}

export interface FontsList {
  /** Instaladas no computador (sem as de símbolos). */
  system: string[];
  /** Adicionadas pela pessoa (guardadas no app). */
  added: AddedFont[];
}

const families = () => [...new Set(GlobalFonts.families.map((f) => f.family))];

export function registerFontsIPC({ handle, getWindow, dir }: { handle: Handle; getWindow: () => BrowserWindow | null; dir: () => string }) {
  const indexFile = () => path.join(dir(), "fontes.json");
  let added: AddedFont[] | null = null;
  /** Famílias que vêm com o Ressoa (não aparecem como "do computador"). */
  let builtIn = new Set<string>();

  async function load(): Promise<AddedFont[]> {
    if (added) return added;
    try {
      const raw = JSON.parse(await readFile(indexFile(), "utf8")) as unknown;
      added = (Array.isArray(raw) ? raw : []).filter((x): x is AddedFont =>
        !!x && typeof x === "object" && typeof (x as AddedFont).family === "string" && SAFE_FILE.test((x as AddedFont).file));
    } catch {
      added = [];
    }
    for (const f of added) GlobalFonts.registerFromPath(path.join(dir(), f.file), f.family);
    return added;
  }

  async function list(): Promise<FontsList> {
    const mine = await load();
    const own = new Set([...builtIn, ...mine.map((f) => f.family)]);
    const system = families().filter((f) => !own.has(f) && !HIDDEN.test(f)).sort((a, b) => a.localeCompare(b, "pt-BR"));
    return { system, added: [...mine].sort((a, b) => a.family.localeCompare(b.family, "pt-BR")) };
  }

  /** Copia e registra um arquivo; devolve a família (ou null se não for fonte válida). */
  async function addFile(source: string, mine: AddedFont[]): Promise<AddedFont | null> {
    const info = await stat(source);
    if (!info.isFile() || info.size > MAX_FONT_BYTES || !EXT.test(source)) return null;
    const base = path.basename(source).replace(/[^\w\-. ()[\]+]/g, "_").slice(-120);
    if (!SAFE_FILE.test(base) || mine.some((f) => f.file === base)) return null;
    const target = path.join(dir(), base);
    const before = new Set(families());
    await copyFile(source, target);
    if (!GlobalFonts.registerFromPath(target)) return null;
    // Família = a que apareceu ao registrar (se a família já existia, com outro peso, o nome do arquivo).
    const fresh = families().filter((f) => !before.has(f));
    const family = fresh[0] ?? familyFromFile(base);
    return family ? { family, file: base } : null;
  }

  handle("ressoa:fonts-list", () => list());

  handle("ressoa:fonts-add", async (from: unknown) => {
    const win = getWindow();
    const folder = from === "pasta";
    const options = {
      title: folder ? "Pasta com fontes (.ttf/.otf)" : "Fontes (.ttf/.otf)",
      properties: (folder ? ["openDirectory"] : ["openFile", "multiSelections"]) as ("openDirectory" | "openFile" | "multiSelections")[],
      filters: folder ? undefined : [{ name: "Fontes", extensions: ["ttf", "otf"] }],
    };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths.length) return { ...(await list()), count: 0 };
    const files = folder
      ? (await readdir(picked.filePaths[0])).filter((f) => EXT.test(f)).map((f) => path.join(picked.filePaths[0], f))
      : picked.filePaths;
    await mkdir(dir(), { recursive: true });
    const mine = [...(await load())];
    let count = 0;
    for (const file of files) {
      if (mine.length >= MAX_FONTS) break;
      const font = await addFile(file, mine).catch(() => null);
      if (font) {
        mine.push(font);
        count += 1;
      }
    }
    added = mine;
    await writeFile(indexFile(), JSON.stringify(mine, null, 2));
    return { ...(await list()), count };
  });

  /** Bytes de uma fonte adicionada (a prévia registra com FontFace — sem abrir caminho de arquivo na página). */
  handle("ressoa:font-data", async (file: unknown) => {
    const font = (await load()).find((f) => f.file === file);
    if (!font) throw new Error("Fonte desconhecida.");
    return readFile(path.join(dir(), font.file));
  });

  return {
    /** Registra as fontes adicionadas antes da primeira exportação. */
    init: (ressoaFamilies: string[]) => {
      builtIn = new Set(ressoaFamilies);
      return load();
    },
    /** Caminho de uma fonte adicionada (para as animações). */
    fileOf: async (family: string): Promise<string | null> => {
      const font = (await load()).find((f) => f.family === family);
      return font ? path.join(dir(), font.file) : null;
    },
  };
}

/** Nome legível a partir do arquivo ("BebasNeue-Regular.ttf" → "Bebas Neue"). */
export function familyFromFile(file: string): string | null {
  const name = file.replace(EXT, "").replace(/\[[^\]]*\]/g, "").replace(/[-_](regular|bold|italic|medium|light|black|semibold|variable).*$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  return name || null;
}
