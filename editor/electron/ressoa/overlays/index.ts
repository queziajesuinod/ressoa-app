import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { dialog, type BrowserWindow } from "electron";
import type { MediaAsset } from "../../../src/core/types";
import type { OverlayItem } from "../../../src/ressoa/types";
import { probeFile, runMediaTool } from "../../media";
import {
  classifyBackground, coverageSummary, hasAlpha, isOverlayCandidate, MAX_OVERLAY_SECONDS, overlayKind, overlayName,
  parseFrameLevels, parseFrameMetadata, prepArgs, type OverlayBlend,
} from "./overlayPrep";

// RESSOA (Fase 7): BIBLIOTECA DE OVERLAYS (vídeos de transição que a pessoa já tem: pacotes com alfa
// ou em fundo preto/branco). Cada um é convertido UMA vez para WebM com alfa em 9:16, medido (onde
// mais cobre a tela) e guardado na pasta do app. Nada sai do computador; o app não traz overlays de
// terceiros — a pessoa usa os dela, com a licença dela.

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

const INDEX_VERSION = 1;
const MAX_FILES_PER_ADD = 60;
const MAX_SOURCE_BYTES = 2 * 1024 ** 3;
const CONVERT_TIMEOUT = 15 * 60_000;
const ID = /^[a-f0-9]{16}$/;

interface StoredItem extends OverlayItem {
  /** Nome do arquivo convertido dentro da pasta da biblioteca (nunca um caminho). */
  file: string;
  addedAt: string;
}

export function registerOverlayIPC({ handle, getWindow, root, importAsset }: {
  handle: Handle;
  getWindow: () => BrowserWindow | null;
  /** Pasta da biblioteca (dentro dos dados do app). */
  root: () => string;
  /** Importa um arquivo como mídia autorizada do projeto. */
  importAsset: (file: string) => Promise<MediaAsset>;
}) {
  let active: AbortController | null = null;

  const indexFile = () => path.join(root(), "index.json");

  async function load(): Promise<StoredItem[]> {
    try {
      const raw = JSON.parse(await readFile(indexFile(), "utf8")) as { version?: number; items?: unknown[] };
      if (raw.version !== INDEX_VERSION || !Array.isArray(raw.items)) return [];
      return raw.items.filter(isStoredItem);
    } catch {
      return [];
    }
  }

  async function save(items: StoredItem[]): Promise<void> {
    await mkdir(root(), { recursive: true });
    const temporary = `${indexFile()}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify({ version: INDEX_VERSION, items }, null, 2));
    await rename(temporary, indexFile());
  }

  const visible = (items: StoredItem[]): OverlayItem[] =>
    items.map(({ file: _file, addedAt: _addedAt, ...item }) => item);

  /** Só itens cujo arquivo ainda existe. */
  async function present(items: StoredItem[]): Promise<StoredItem[]> {
    const checks = await Promise.all(items.map(async (i) => stat(path.join(root(), i.file)).then((s) => s.isFile(), () => false)));
    return items.filter((_, k) => checks[k]);
  }

  handle("ressoa:overlays-list", async () => visible(await present(await load())));

  handle("ressoa:overlays-add", async (from: unknown) => {
    if (active) throw new Error("Já há overlays sendo preparados.");
    const win = getWindow();
    const folder = from === "pasta";
    const options = {
      title: folder ? "Pasta com vídeos de overlay/transição" : "Vídeos de overlay/transição",
      properties: (folder ? ["openDirectory"] : ["openFile", "multiSelections"]) as ("openDirectory" | "openFile" | "multiSelections")[],
      filters: folder ? undefined : [{ name: "Vídeos", extensions: ["mov", "mp4", "m4v", "webm", "mkv", "avi", "gif"] }],
    };
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const before = await present(await load());
    if (picked.canceled || !picked.filePaths.length) return { items: visible(before), added: 0, failed: [] };
    const files = folder ? await videosIn(picked.filePaths[0]) : picked.filePaths.filter(isOverlayCandidate);
    const controller = new AbortController();
    active = controller;
    const failed: { name: string; reason: string }[] = [];
    let items = before;
    let added = 0;
    try {
      for (const [i, file] of files.slice(0, MAX_FILES_PER_ADD).entries()) {
        controller.signal.throwIfAborted();
        const name = path.basename(file);
        win?.webContents.send("ressoa:overlays-progress", { done: i, total: Math.min(files.length, MAX_FILES_PER_ADD), name });
        try {
          const item = await prepare(file, items, controller.signal);
          if (item) {
            items = [...items.filter((x) => x.id !== item.id), item];
            await save(items);
            added += 1;
          }
        } catch (err) {
          if (controller.signal.aborted) throw err;
          failed.push({ name, reason: err instanceof Error ? err.message : String(err) });
        }
      }
      if (files.length > MAX_FILES_PER_ADD) failed.push({ name: `${files.length - MAX_FILES_PER_ADD} arquivo(s)`, reason: `no máximo ${MAX_FILES_PER_ADD} por vez` });
    } catch (err) {
      if (!controller.signal.aborted) throw err;
    } finally {
      active = null;
    }
    return { items: visible(items), added, failed };
  });

  handle("ressoa:overlays-cancel", () => {
    active?.abort();
    return true;
  });

  handle("ressoa:overlays-remove", async (id: unknown) => {
    if (typeof id !== "string" || !ID.test(id)) throw new Error("Overlay inválido.");
    const items = await load();
    const item = items.find((i) => i.id === id);
    if (item) await rm(path.join(root(), item.file), { force: true });
    const next = items.filter((i) => i.id !== id);
    await save(next);
    return visible(await present(next));
  });

  handle("ressoa:overlay-asset", async (id: unknown) => {
    if (typeof id !== "string" || !ID.test(id)) throw new Error("Overlay inválido.");
    const item = (await load()).find((i) => i.id === id);
    if (!item) throw new Error("Esse overlay não está mais na biblioteca.");
    const asset = await importAsset(path.join(root(), item.file));
    return { ...asset, name: item.name };
  });

  /** Converte um arquivo (ou devolve null se ele já está na biblioteca). */
  async function prepare(file: string, items: StoredItem[], signal: AbortSignal): Promise<StoredItem | null> {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("não é um arquivo");
    if (info.size > MAX_SOURCE_BYTES) throw new Error("arquivo grande demais (mais de 2 GB)");
    const id = createHash("sha256").update(`${path.resolve(file)}:${info.size}:${info.mtimeMs}`).digest("hex").slice(0, 16);
    if (items.some((i) => i.id === id)) return null;
    const probe = await probeFile(file, signal);
    const video = probe.streams.find((s) => s.codec_type === "video");
    if (!video) throw new Error("não tem vídeo");
    const duration = Math.max(Number(probe.format.duration) || 0, Number(video.duration) || 0);
    if (duration > MAX_OVERLAY_SECONDS * 3) throw new Error(`longo demais para transição (${Math.round(duration)} s)`);
    const blend: OverlayBlend | null = hasAlpha(video as { pix_fmt?: string; tags?: Record<string, string> })
      ? "alfa"
      : classifyBackground(parseFrameLevels((await runMediaTool("ffmpeg", [
        "-v", "error", "-i", file, "-an", "-t", String(MAX_OVERLAY_SECONDS),
        "-vf", "fps=4,scale=160:-2,signalstats,metadata=print:file=-", "-f", "null", "-",
      ], 5 * 60_000, 16 * 1024 * 1024, { signal })).toString()));
    if (!blend) throw new Error("não deu para ler os quadros do vídeo");

    await mkdir(root(), { recursive: true });
    const output = `${id}.alpha.webm`;
    const target = path.join(root(), output);
    const temporary = path.join(root(), `${id}.tmp.webm`);
    try {
      await runMediaTool("ffmpeg", prepArgs(file, temporary, blend), CONVERT_TIMEOUT, 16 * 1024 * 1024, { signal });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
    // Cobertura por quadro: média do canal alfa (o decodificador libvpx é o que lê o alfa do VP9).
    const curve = parseFrameMetadata((await runMediaTool("ffmpeg", [
      "-v", "error", "-c:v", "libvpx-vp9", "-i", target,
      "-vf", "alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-",
    ], 5 * 60_000, 16 * 1024 * 1024, { signal })).toString(), "lavfi.signalstats.YAVG");
    const converted = curve.length ? curve[curve.length - 1].t + 1 / 30 : Math.min(duration, MAX_OVERLAY_SECONDS);
    const { peak, coverage } = coverageSummary(curve);
    if (coverage < 0.02) {
      await rm(target, { force: true });
      throw new Error("ficou praticamente invisível depois de converter");
    }
    return {
      id,
      name: overlayName(file),
      file: output,
      blend,
      kind: overlayKind(converted, coverage),
      duration: Math.round(converted * 1000) / 1000,
      peak,
      coverage,
      thumbnail: await thumbnail(target, peak, signal).catch(() => null),
      addedAt: new Date().toISOString(),
    };
  }
}

/** Miniatura no pico, sobre cinza escuro (a transparência aparece). */
async function thumbnail(file: string, at: number, signal: AbortSignal): Promise<string> {
  const jpeg = await runMediaTool("ffmpeg", [
    "-v", "error", "-ss", String(Math.max(0, at)), "-c:v", "libvpx-vp9", "-i", file,
    "-filter_complex", "color=c=0x2b2b2b:s=90x160:d=1[bg];[0:v]scale=90:160,format=rgba[ov];[bg][ov]overlay=format=auto:shortest=1,format=yuvj420p",
    "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "5", "-",
  ], 60_000, 2 * 1024 * 1024, { signal });
  if (!jpeg.length) throw new Error("sem miniatura");
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Vídeos de uma pasta (e das subpastas, dois níveis — pacotes costumam vir assim). */
async function videosIn(folder: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, depth: number) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth > 0 && !entry.name.startsWith(".")) await walk(full, depth - 1);
      else if (entry.isFile() && isOverlayCandidate(entry.name)) out.push(full);
    }
  };
  await walk(folder, 2);
  return out.sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
}

function isStoredItem(v: unknown): v is StoredItem {
  const i = v as Partial<StoredItem>;
  return !!i && typeof i === "object" && typeof i.id === "string" && ID.test(i.id)
    && typeof i.file === "string" && /^[a-f0-9]{16}\.alpha\.webm$/.test(i.file)
    && typeof i.name === "string" && ["alfa", "tela", "multiplicar"].includes(i.blend as string)
    && ["transicao", "textura"].includes(i.kind as string)
    && Number.isFinite(i.duration) && Number.isFinite(i.peak) && Number.isFinite(i.coverage)
    && (i.thumbnail === null || (typeof i.thumbnail === "string" && i.thumbnail.startsWith("data:image/jpeg;base64,")));
}
