import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BrowserWindow, net, session, type Session } from "electron";
import { findMediaTool } from "../../mediaTools";

// RESSOA (Fase 8): RENDERIZA uma peça da biblioteca da pessoa para vídeo com transparência.
// A peça (HTML + GSAP) monta uma linha do tempo PAUSADA e avisa quando está pronta (__ready); o app
// avança quadro a quadro (__tl.time) numa janela invisível e grava cada quadro no ffmpeg (VP9 com
// alfa). A janela é isolada: sem Node, sem pop-up, sem navegação; só lê a pasta da biblioteca e as
// fontes do Ressoa; da internet só baixa a biblioteca de animação (GSAP) e as fontes do Google que
// as peças pedem — e guarda as duas no computador (da segunda vez em diante, nada sai).

export const PIECE_FPS = 30;
const SIZE = { width: 1080, height: 1920 };
const READY_TIMEOUT = 25_000;
const MAX_SECONDS = 12;
const ALLOWED_NET = [
  /^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/gsap\/[\d.]+\/[a-zA-Z0-9.]+\.js$/,
  /^https:\/\/fonts\.googleapis\.com\/css2\?/,
  /^https:\/\/fonts\.gstatic\.com\/s\//,
];

export interface RenderSetup {
  /** Pasta da biblioteca (a raiz da fabrica). */
  root: string;
  /** Pastas de onde as peças podem ler fontes além da biblioteca (as fontes do Ressoa). */
  fontDirs: string[];
  /** Onde guardar o que veio da internet e os vídeos renderizados. */
  cacheDir: string;
}

export interface RenderedPiece {
  file: string;
  duration: number;
  /** Sons que a peça pede (instante e nome), para quem quiser pôr os efeitos. */
  cues: { t: number; tipo: string }[];
}

let themeCss = "";
let current: { key: string; ses: Session } | null = null;

const inside = (file: string, dir: string) => {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** Sessão isolada do renderizador (uma por biblioteca), com os endereços controlados. */
function renderSession(setup: RenderSetup): Session {
  const key = JSON.stringify([setup.root, setup.fontDirs, setup.cacheDir]);
  if (current?.key === key) return current.ses;
  const ses = session.fromPartition(`ressoa-pecas-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`);
  const themeFile = path.join(setup.root, "marca", "tema.css");
  ses.setPermissionRequestHandler((_wc, _perm, done) => done(false));
  ses.protocol.handle("file", async (request) => {
    let file: string;
    try {
      file = fileURLToPath(request.url);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (path.resolve(file) === path.resolve(themeFile)) {
      return new Response(themeCss, { headers: { "content-type": "text/css; charset=utf-8" } });
    }
    if (!inside(file, setup.root) && !setup.fontDirs.some((d) => inside(file, d))) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).href, { bypassCustomProtocolHandlers: true });
  });
  ses.protocol.handle("https", async (request) => {
    if (request.method !== "GET" || !ALLOWED_NET.some((r) => r.test(request.url))) return new Response(null, { status: 403 });
    const name = createHash("sha256").update(request.url).digest("hex");
    const body = path.join(setup.cacheDir, "net", name);
    try {
      const [data, meta] = await Promise.all([readFile(body), readFile(`${body}.type`, "utf8")]);
      return new Response(data, { headers: { "content-type": meta } });
    } catch { /* ainda não guardado */ }
    const response = await net.fetch(request.url, { bypassCustomProtocolHandlers: true, headers: { "user-agent": request.headers.get("user-agent") ?? "" } });
    if (!response.ok) return new Response(null, { status: response.status });
    const data = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "application/octet-stream";
    await mkdir(path.dirname(body), { recursive: true });
    await Promise.all([writeFile(body, data), writeFile(`${body}.type`, type)]);
    return new Response(data, { headers: { "content-type": type } });
  });
  ses.protocol.handle("http", () => new Response(null, { status: 403 }));
  current = { key, ses };
  return ses;
}

/**
 * Renderiza `pieceFile` (relativo a tools/v2) com o endereço `query` e o tema `css` para um WebM
 * com alfa em `cacheDir/pecas`. Mesmo pedido = mesmo arquivo (fica guardado).
 */
export async function renderPiece(
  setup: RenderSetup,
  pieceFile: string,
  query: string,
  css: string,
  signal: AbortSignal,
  onFrame?: (done: number, total: number) => void,
): Promise<RenderedPiece> {
  const id = createHash("sha256").update(JSON.stringify([pieceFile, query, css])).digest("hex").slice(0, 24);
  const dir = path.join(setup.cacheDir, "pecas");
  const out = path.join(dir, `${id}.alpha.webm`);
  const sidecar = path.join(dir, `${id}.json`);
  try {
    if ((await stat(out)).size > 0) return { file: out, ...(JSON.parse(await readFile(sidecar, "utf8")) as Omit<RenderedPiece, "file">) };
  } catch { /* renderiza */ }
  await mkdir(dir, { recursive: true });
  const source = path.join(setup.root, "tools", "v2", pieceFile);
  if (!inside(source, path.join(setup.root, "tools", "v2", "pecas"))) throw new Error("Peça fora da biblioteca.");
  themeCss = css;
  const win = new BrowserWindow({
    show: false, width: SIZE.width, height: SIZE.height, useContentSize: true, enableLargerThanScreen: true,
    transparent: true, frame: false, backgroundColor: "#00000000",
    webPreferences: {
      offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, session: renderSession(setup),
      backgroundThrottling: false, spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  const temporary = path.join(dir, `${id}.tmp.webm`);
  let ffmpeg: ReturnType<typeof spawn> | null = null;
  const abort = () => { ffmpeg?.kill("SIGKILL"); if (!win.isDestroyed()) win.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    win.setContentSize(SIZE.width, SIZE.height);
    await win.loadURL(pathToFileURL(source).href + query);
    const js = <T>(code: string) => win.webContents.executeJavaScript(code, true) as Promise<T>;
    const started = Date.now();
    while (!(await js<boolean>("window.__ready === true"))) {
      signal.throwIfAborted();
      if (Date.now() - started > READY_TIMEOUT) throw new Error("A peça não ficou pronta (fonte ou biblioteca de animação não carregou).");
      await new Promise((r) => setTimeout(r, 60));
    }
    const duration = Math.min(MAX_SECONDS, Math.max(0.2, Number(await js<number>("Number(window.__duration) || 0")) || 0));
    const frames = Math.ceil(duration * PIECE_FPS);
    ffmpeg = spawn(await findMediaTool("ffmpeg"), [
      "-v", "error", "-y", "-f", "image2pipe", "-framerate", String(PIECE_FPS), "-c:v", "png", "-i", "-",
      "-vf", "format=yuva420p", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
      "-crf", "30", "-b:v", "0", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1", temporary,
    ], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true, shell: false });
    let diagnostic = "";
    ffmpeg.stderr?.on("data", (d) => { diagnostic = (diagnostic + String(d)).slice(-4000); });
    const finished = new Promise<void>((resolve, reject) => {
      ffmpeg!.on("error", reject);
      ffmpeg!.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg: ${diagnostic.trim() || code}`))));
    });
    for (let i = 0; i < frames; i += 1) {
      signal.throwIfAborted();
      await js(`window.__tl.time(${(i / PIECE_FPS).toFixed(4)}, false); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const png = (await win.webContents.capturePage()).toPNG();
      if (!ffmpeg.stdin!.write(png)) await new Promise((r) => ffmpeg!.stdin!.once("drain", r));
      onFrame?.(i + 1, frames);
    }
    const cues = await js<unknown>("Array.isArray(window.__cues) ? window.__cues : []");
    ffmpeg.stdin!.end();
    await finished;
    await rename(temporary, out);
    const meta = {
      duration: frames / PIECE_FPS,
      cues: (Array.isArray(cues) ? cues : [])
        .map((c) => ({ t: Number((c as { t?: unknown }).t), tipo: String((c as { tipo?: unknown }).tipo ?? "") }))
        .filter((c) => Number.isFinite(c.t) && c.t >= 0 && /^[a-z-]{2,20}$/.test(c.tipo))
        .slice(0, 20),
    };
    await writeFile(sidecar, JSON.stringify(meta));
    return { file: out, ...meta };
  } finally {
    signal.removeEventListener("abort", abort);
    ffmpeg?.kill("SIGKILL");
    if (!win.isDestroyed()) win.destroy();
    await rm(temporary, { force: true }).catch(() => {});
  }
}
