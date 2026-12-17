import { spawn, type ChildProcess } from "node:child_process";
import { friendlyError, parseLine, type DownloadInfo, type YtDlpEvent } from "./ytdlp";

// RESSOA: roda o yt-dlp (e o ffmpeg que ele dispara) e consegue matar a árvore inteira.

/** Encerra o processo E os filhos. No Windows `kill()` não derruba os filhos: usa `taskkill /T`. */
export function killTree(proc: ChildProcess) {
  if (!proc || proc.exitCode !== null || !proc.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
      .on("error", () => proc.kill());
    return;
  }
  // mac/Linux: o processo nasce com detached:true (grupo próprio) -> mata o grupo inteiro.
  try {
    process.kill(-proc.pid, "SIGKILL");
  } catch {
    proc.kill("SIGKILL");
  }
}

const SPAWN_GROUP = { detached: process.platform !== "win32", windowsHide: true };
// Saída sempre em UTF-8 (yt-dlp é Python; evita codepage legada no Windows).
const utf8Env = () => ({ ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" });

/** Roda um binário e coleta a saída, com tempo máximo. */
export function runProcess(bin: string, args: string[], { timeoutMs = 120000 } = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], env: utf8Env(), ...SPAWN_GROUP });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      killTree(proc);
      reject(new Error(`${bin} demorou demais e foi encerrado.`));
    }, timeoutMs);
    proc.stdout!.setEncoding("utf8");
    proc.stderr!.setEncoding("utf8");
    proc.stdout!.on("data", (c: string) => { stdout += c; });
    proc.stderr!.on("data", (c: string) => { stderr += c; });
    proc.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(err.code === "ENOENT" ? new Error(`Binário não encontrado: ${bin}`) : err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${bin} saiu com código ${code}: ${(stderr || stdout).slice(-400)}`));
    });
  });
}

const MAX_STDERR = 20000;
const MAX_PENDING_LINE = 64 * 1024; // linha sem "\n" maior que isso é descartada

export type DownloadEvent =
  | (Extract<YtDlpEvent, { type: "progress" }> & { part: number })
  | Extract<YtDlpEvent, { type: "stage" }>;

/**
 * Executa UM download. O yt-dlp baixa vídeo e áudio separados ("partes") e junta com o ffmpeg.
 */
export function startDownload({ ytDlpPath, args, ctx, onEvent }: {
  ytDlpPath: string;
  args: string[];
  ctx: { cookiesMode: string; platform: string };
  onEvent: (event: DownloadEvent) => void;
}): { promise: Promise<DownloadInfo>; cancel: () => void } {
  const proc = spawn(ytDlpPath, args, { stdio: ["ignore", "pipe", "pipe"], env: utf8Env(), ...SPAWN_GROUP });
  proc.stdout!.setEncoding("utf8"); // não quebra acentos entre pedaços
  proc.stderr!.setEncoding("utf8");
  let cancelled = false;
  let stderr = "";
  let pending = "";
  let info: DownloadInfo | null = null;
  let lastFormat: string | null = null;
  let part = 0;

  const handleLine = (line: string) => {
    const ev = parseLine(line);
    if (!ev) return;
    if (ev.type === "done") {
      info = ev.info;
      return;
    }
    if (ev.type === "progress") {
      if (ev.formatId !== lastFormat) {
        lastFormat = ev.formatId;
        part += 1;
      }
      onEvent({ ...ev, part });
      return;
    }
    onEvent(ev);
  };

  proc.stdout!.on("data", (chunk: string) => {
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop() ?? "";
    if (pending.length > MAX_PENDING_LINE) pending = "";
    lines.forEach(handleLine);
  });
  proc.stderr!.on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-MAX_STDERR);
  });

  const promise = new Promise<DownloadInfo>((resolve, reject) => {
    proc.on("error", (err: NodeJS.ErrnoException) => reject(err.code === "ENOENT"
      ? new Error("yt-dlp não encontrado. Use \"Atualizar yt-dlp\" para reinstalar.")
      : err));
    proc.on("close", (code) => {
      if (pending) handleLine(pending);
      if (cancelled) return reject(new Error("Download cancelado."));
      if (code !== 0) return reject(new Error(friendlyError(stderr, ctx)));
      const done = info as DownloadInfo | null;
      if (!done || !done.filepath) return reject(new Error("O download terminou sem gerar arquivo de vídeo."));
      return resolve(done);
    });
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      killTree(proc);
    },
  };
}
