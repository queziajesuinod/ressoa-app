import { mkdir } from "node:fs/promises";
import path from "node:path";
import { app, type BrowserWindow } from "electron";
import { findMediaTool } from "../../mediaTools";
import { BROWSERS, MAX_HEIGHTS, buildDownloadArgs, type Browser, type CookiesOption } from "./ytdlp";
import { denoPath, ensureYtDlp, maybeAutoUpdate, updateYtDlp } from "./binaries";
import { startDownload } from "./process";

// RESSOA: canais do download do YouTube. Registrados pelo `handle` do editor (ReaCut), que já
// confere a origem da chamada E a licença. A pasta de destino é decidida AQUI, nunca pela página.

const MAX_URL_LENGTH = 2048;

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

export interface YoutubeDownloadRequest {
  url: string;
  maxHeight: number;
  cookiesMode: "none" | "browser";
  browser?: string;
}

export interface YoutubeDownloadResult {
  filepath: string;
  title: string;
  width: number | null;
  height: number | null;
  duration: number | null;
}

function parseRequest(input: unknown): { url: string; maxHeight: number; cookies: CookiesOption } {
  const req = (input && typeof input === "object" ? input : {}) as Partial<YoutubeDownloadRequest>;
  if (typeof req.url !== "string" || !req.url.trim() || req.url.length > MAX_URL_LENGTH) throw new Error("Cole o link do vídeo.");
  const maxHeight = Number(req.maxHeight);
  if (!(MAX_HEIGHTS as readonly number[]).includes(maxHeight)) throw new Error("Qualidade inválida.");
  if (req.cookiesMode === "browser") {
    if (!(BROWSERS as readonly string[]).includes(String(req.browser))) throw new Error("Navegador inválido.");
    return { url: req.url, maxHeight, cookies: { mode: "browser", browser: req.browser as Browser } };
  }
  return { url: req.url, maxHeight, cookies: { mode: "none" } };
}

const finiteOrNull = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : null);

const samePath = (a: string, b: string) => (process.platform === "win32"
  ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
  : path.resolve(a) === path.resolve(b));

export function registerYoutubeIPC({ handle, getWindow }: { handle: Handle; getWindow: () => BrowserWindow | null }) {
  let active: { cancel: () => void } | null = null;
  const downloaded: string[] = []; // arquivos baixados nesta sessão (os únicos aceitos para gerar cortes)

  handle("ressoa:youtube-download", async (input: unknown): Promise<YoutubeDownloadResult> => {
    if (active) throw new Error("Já existe um download em andamento.");
    const request = parseRequest(input);
    // Reserva o slot antes do 1º await: Cancelar precisa funcionar já na preparação.
    let cancelRequested = false;
    const job = { cancel: () => { cancelRequested = true; } };
    active = job;
    try {
      const outputDir = path.join(app.getPath("videos"), "Ressoa");
      const args = buildDownloadArgs({
        url: request.url,
        outputDir,
        ffmpegPath: await findMediaTool("ffmpeg"),
        denoPath: denoPath(),
        maxHeight: request.maxHeight,
        cookies: request.cookies,
      });
      await mkdir(outputDir, { recursive: true });
      const ytDlp = await ensureYtDlp();
      if (cancelRequested) throw new Error("Download cancelado.");

      const send = (event: unknown) => {
        const win = getWindow();
        if (win && !win.webContents.isDestroyed()) win.webContents.send("ressoa:youtube-progress", event);
      };
      const run = startDownload({
        ytDlpPath: ytDlp,
        args,
        ctx: { cookiesMode: request.cookies.mode, platform: process.platform },
        onEvent: send,
      });
      job.cancel = run.cancel;
      const info = await run.promise;
      const filepath = path.resolve(String(info.filepath));
      downloaded.push(filepath);
      return {
        filepath,
        title: String(info.title ?? ""),
        width: finiteOrNull(info.width),
        height: finiteOrNull(info.height),
        duration: finiteOrNull(info.duration),
      };
    } finally {
      active = null;
    }
  });

  handle("ressoa:youtube-cancel", () => {
    active?.cancel();
    return true;
  });

  handle("ressoa:youtube-update", () => {
    // Trocar o executável com um download rodando quebra o download (e falha no Windows).
    if (active) throw new Error("Espere o download terminar para atualizar o yt-dlp.");
    return updateYtDlp();
  });

  return {
    /** Instala/atualiza o yt-dlp em segundo plano, sem bloquear a abertura do app. */
    startBackgroundUpdate() {
      maybeAutoUpdate({ isBusy: () => Boolean(active) }).catch((err) => {
        console.error("[ressoa] atualização do yt-dlp falhou:", err instanceof Error ? err.message : err);
      });
    },
    cancelActive() {
      active?.cancel();
    },
    /** O arquivo foi baixado por este app nesta sessão? */
    isDownloadedFile(file: unknown): file is string {
      return typeof file === "string" && path.isAbsolute(file) && downloaded.some((d) => samePath(d, file));
    },
  };
}
