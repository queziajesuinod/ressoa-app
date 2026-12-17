import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { app, net } from "electron";
import { killTree } from "../youtube/process";
import {
  cliName,
  parseProgress,
  parseWhisperJson,
  WHISPER_MODEL,
  WHISPER_RELEASE,
  whisperArgs,
  whisperBinary,
  whisperThreads,
  type WhisperAsset,
  type Word,
} from "./whisperParse";

// RESSOA: transcrição LOCAL com whisper.cpp — grátis e sem enviar o áudio para fora do computador.
//  - Executável oficial (release do ggml-org) e modelo (Hugging Face) baixados no 1º uso, com
//    SHA-256 fixo conferido ANTES de usar; ficam em userData/whisper.
//  - Sem versão local para a plataforma (ex.: Mac, por enquanto) -> a tela oferece só a nuvem.

const DOWNLOAD_TIMEOUT_MS = 60 * 60 * 1000;
const TRANSCRIBE_TIMEOUT_MS = 4 * 60 * 60 * 1000;
const MAX_STDERR = 20000;

const rootDir = () => path.join(app.getPath("userData"), "whisper");
const binDir = () => path.join(rootDir(), `bin-${WHISPER_RELEASE}`);
const modelPath = () => path.join(rootDir(), "models", WHISPER_MODEL.file);

export interface WhisperStatus {
  /** Existe versão local para este computador. */
  supported: boolean;
  /** Já baixado e pronto. */
  installed: boolean;
  /** Quanto falta baixar (MB), se não instalado. */
  downloadMB: number;
}

async function findCli(): Promise<string | null> {
  const name = cliName(process.platform);
  for (const candidate of [path.join(binDir(), name), path.join(binDir(), "Release", name)]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export async function whisperStatus(): Promise<WhisperStatus> {
  const binary = whisperBinary(process.platform, process.arch);
  if (!binary) return { supported: false, installed: false, downloadMB: 0 };
  const hasCli = !!(await findCli());
  const hasModel = existsSync(modelPath());
  const missing = (hasCli ? 0 : binary.approxBytes) + (hasModel ? 0 : WHISPER_MODEL.approxBytes);
  return { supported: true, installed: hasCli && hasModel, downloadMB: Math.round(missing / (1024 * 1024)) };
}

/** Baixa em arquivo, conferindo o SHA-256 enquanto baixa; só coloca no lugar se conferir. */
async function download(asset: WhisperAsset, dest: string, signal: AbortSignal, onBytes: (bytes: number) => void) {
  const res = await net.fetch(asset.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]) });
  if (!res.ok || !res.body) throw new Error(`Não deu para baixar o transcritor (HTTP ${res.status}).`);
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.download`;
  const hash = createHash("sha256");
  const out = createWriteStream(tmp);
  const finished = new Promise<void>((resolve, reject) => {
    out.on("finish", () => resolve());
    out.on("error", reject);
  });
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
      onBytes(value.byteLength);
    }
    out.end();
    await finished;
  } catch (err) {
    out.destroy();
    await rm(tmp, { force: true }).catch(() => {});
    if (signal.aborted) throw new Error("Download do transcritor cancelado.");
    throw err;
  }
  if (hash.digest("hex") !== asset.sha256) {
    await rm(tmp, { force: true }).catch(() => {});
    throw new Error("O arquivo do transcritor não confere com o checksum oficial. Download descartado.");
  }
  await rename(tmp, dest);
}

/** Extrai o .zip com o `tar` do sistema (Windows 10+ e macOS já trazem). */
function extractZip(zip: string, dir: string, signal: AbortSignal): Promise<void> {
  const tar = process.platform === "win32"
    ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
    : "/usr/bin/tar";
  return new Promise((resolve, reject) => {
    const proc = spawn(tar, ["-xf", zip, "-C", dir], { stdio: "ignore", windowsHide: true });
    const onAbort = () => killTree(proc);
    signal.addEventListener("abort", onAbort, { once: true });
    proc.on("error", reject);
    proc.on("close", (code) => {
      signal.removeEventListener("abort", onAbort);
      if (code === 0) resolve();
      else reject(new Error(`Não deu para extrair o transcritor (código ${code}).`));
    });
  });
}

let installing: Promise<void> | null = null;

/** Instala o executável e o modelo (o que faltar). `onProgress` recebe 0–100. */
export function installWhisper(signal: AbortSignal, onProgress: (percent: number) => void): Promise<void> {
  if (installing) return installing;
  installing = (async () => {
    const binary = whisperBinary(process.platform, process.arch);
    if (!binary) throw new Error("A transcrição no computador ainda não está disponível neste sistema. Use a transcrição na nuvem.");
    const needCli = !(await findCli());
    const needModel = !existsSync(modelPath());
    const total = (needCli ? binary.approxBytes : 0) + (needModel ? WHISPER_MODEL.approxBytes : 0);
    let got = 0;
    let last = -1;
    const onBytes = (bytes: number) => {
      got += bytes;
      const percent = Math.min(99, Math.floor((got / Math.max(1, total)) * 100));
      if (percent !== last) onProgress((last = percent));
    };

    if (needCli) {
      const work = await mkdtemp(path.join(os.tmpdir(), "ressoa-whisper-"));
      try {
        const zip = path.join(work, "whisper.zip");
        await download(binary, zip, signal, onBytes);
        const staging = path.join(work, "bin");
        await mkdir(staging, { recursive: true });
        await extractZip(zip, staging, signal);
        const files = await readdir(staging, { recursive: true });
        if (!files.some((f) => path.basename(String(f)) === cliName(process.platform))) {
          throw new Error("O pacote do transcritor veio sem o whisper-cli.");
        }
        await rm(binDir(), { recursive: true, force: true });
        await mkdir(rootDir(), { recursive: true });
        // A pasta temporária pode estar em outro disco: aí copia em vez de mover.
        await rename(staging, binDir()).catch(async (err: NodeJS.ErrnoException) => {
          if (err.code !== "EXDEV") throw err;
          await cp(staging, binDir(), { recursive: true });
        });
      } finally {
        await rm(work, { recursive: true, force: true }).catch(() => {});
      }
    }
    if (needModel) await download(WHISPER_MODEL, modelPath(), signal, onBytes);
    onProgress(100);
  })().finally(() => {
    installing = null;
  });
  return installing;
}

/**
 * Transcreve um WAV 16 kHz mono. Devolve palavras com tempo (segundos do próprio arquivo).
 * `onProgress` recebe 0–100.
 */
export async function transcribeLocal(
  wavPath: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<{ language: string | null; words: Word[]; measured: boolean }> {
  const cli = await findCli();
  if (!cli || !existsSync(modelPath())) throw new Error("O transcritor local ainda não foi baixado.");
  const outBase = path.join(path.dirname(wavPath), "whisper-out");
  const args = whisperArgs({ model: modelPath(), input: wavPath, outBase, threads: whisperThreads(os.availableParallelism()), dtw: WHISPER_MODEL.dtw });

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(cli, args, {
      cwd: path.dirname(cli),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let stderr = "";
    const onAbort = () => killTree(proc);
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      killTree(proc);
      reject(new Error("A transcrição local demorou demais e foi encerrada."));
    }, TRANSCRIBE_TIMEOUT_MS);
    proc.stdout!.resume(); // o texto também sai no stdout: descarta (usamos o JSON)
    proc.stderr!.setEncoding("utf8");
    proc.stderr!.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-MAX_STDERR);
      const percent = parseProgress(chunk);
      if (percent !== null) onProgress(percent);
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) return reject(new Error("Geração de cortes cancelada."));
      if (code === 0) return resolve();
      const tail = stderr.trim().split("\n").slice(-2).join(" ");
      reject(new Error(`A transcrição local falhou (código ${code}). ${tail}`.trim()));
    });
  });

  const jsonPath = `${outBase}.json`;
  if (!existsSync(jsonPath) || (await stat(jsonPath)).size === 0) throw new Error("A transcrição local não gerou resultado.");
  // O whisper-cli só escapa aspas e barras: troca caracteres de controle por espaço antes de ler.
  const raw = (await readFile(jsonPath, "utf8")).replace(/[\u0000-\u001f]/g, " ");
  return parseWhisperJson(JSON.parse(raw));
}
