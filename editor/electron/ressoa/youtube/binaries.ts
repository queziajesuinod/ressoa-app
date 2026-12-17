import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, net } from "electron";
import { parseSha256Sums, ytDlpAssetName } from "./ytdlp";
import { runProcess } from "./process";

// RESSOA: binários do download.
//  - Deno (runtime JS que o yt-dlp exige desde 2025.11) vem EMBARCADO pelo pacote npm oficial.
//  - yt-dlp é baixado da release oficial no 1º uso (SHA-256 conferido) e se atualiza (`-U`) toda
//    semana — o YouTube muda com frequência e versão velha = bloqueio.
//  - ffmpeg é o mesmo que o editor (ReaCut) já usa (findMediaTool).

const RELEASE_BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const UPDATE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5 * 60 * 1000; // conexão travada não pode prender a instalação
const EXE = process.platform === "win32" ? ".exe" : "";

const binDir = () => path.join(app.getPath("userData"), "bin");
const statePath = () => path.join(binDir(), "state.json");

export function ytDlpPath(): string {
  return path.join(binDir(), `yt-dlp${EXE}`);
}

/** Deno do pacote npm `@deno/<plataforma>-<arch>` (no instalador, fora do .asar). */
export function denoPath(): string {
  const appPath = app.getAppPath().replace(/\.asar$/, ".asar.unpacked");
  const candidate = path.join(appPath, "node_modules", "@deno", `${process.platform}-${process.arch}`, `deno${EXE}`);
  if (existsSync(candidate)) return candidate;
  throw new Error("Deno embarcado não encontrado. Rode `npm install` em editor/.");
}

async function fetchOk(url: string): Promise<Response> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Falha ao baixar ${url} (HTTP ${res.status})`);
  return res;
}

async function readState(): Promise<{ lastUpdateCheck?: string }> {
  try {
    return JSON.parse(await readFile(statePath(), "utf8"));
  } catch {
    return {};
  }
}

async function writeState(state: { lastUpdateCheck: string }) {
  await mkdir(binDir(), { recursive: true });
  await writeFile(statePath(), JSON.stringify(state, null, 2), "utf8");
}

/** Baixa o yt-dlp oficial, confere o SHA-256 e só então o coloca no lugar. */
async function installYtDlp() {
  const asset = ytDlpAssetName(process.platform, process.arch);
  const sums = parseSha256Sums(await (await fetchOk(`${RELEASE_BASE}/SHA2-256SUMS`)).text());
  const expected = sums.get(asset);
  if (!expected) throw new Error(`Checksum de ${asset} não encontrado na release do yt-dlp.`);

  const bytes = Buffer.from(await (await fetchOk(`${RELEASE_BASE}/${asset}`)).arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) throw new Error("O yt-dlp baixado não confere com o checksum oficial. Download descartado.");

  await mkdir(binDir(), { recursive: true });
  const tmp = `${ytDlpPath()}.download`;
  await writeFile(tmp, bytes, { mode: 0o755 });
  await chmod(tmp, 0o755); // `mode` é ignorado se sobrou um .download antigo
  await rename(tmp, ytDlpPath());
  await writeState({ lastUpdateCheck: new Date().toISOString() });
}

// Uma instalação/atualização por vez: tela e checagem em segundo plano podem pedir juntas.
let pendingInstall: Promise<void> | null = null;
let pendingUpdate: Promise<void> | null = null;

/** Caminho do yt-dlp pronto para uso (instala no 1º uso). */
export async function ensureYtDlp(): Promise<string> {
  if (pendingUpdate) await pendingUpdate.catch(() => {});
  if (existsSync(ytDlpPath())) return ytDlpPath();
  if (!pendingInstall) pendingInstall = installYtDlp().finally(() => { pendingInstall = null; });
  await pendingInstall;
  return ytDlpPath();
}

/** Atualiza pelo próprio updater do yt-dlp. Devolve a versão. */
export async function updateYtDlp(): Promise<string> {
  const bin = await ensureYtDlp();
  if (!pendingUpdate) {
    pendingUpdate = runProcess(bin, ["-U"], { timeoutMs: 5 * 60 * 1000 })
      .then(() => writeState({ lastUpdateCheck: new Date().toISOString() }))
      .finally(() => { pendingUpdate = null; });
  }
  await pendingUpdate;
  return (await runProcess(bin, ["--version"])).stdout.trim();
}

/** Em segundo plano: instala se faltar; atualiza se a última checagem tem mais de 7 dias. */
export async function maybeAutoUpdate({ isBusy }: { isBusy: () => boolean }): Promise<void> {
  if (!existsSync(ytDlpPath())) {
    await ensureYtDlp();
    return;
  }
  const last = Date.parse((await readState()).lastUpdateCheck || "");
  if (Number.isFinite(last) && Date.now() - last < UPDATE_INTERVAL_MS) return;
  if (isBusy()) return; // tenta de novo na próxima abertura
  await updateYtDlp();
}
