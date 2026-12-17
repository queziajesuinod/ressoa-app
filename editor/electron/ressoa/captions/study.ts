import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { dialog, type BrowserWindow } from "electron";
import { findMediaTool } from "../../mediaTools";
import { runProcess } from "../youtube/process";

// RESSOA (Fase 5c): referências de legenda. A pessoa escolhe vídeos/imagens; o app tira quadros
// LOCALMENTE (ffmpeg) — uma folha com vários momentos e uma tira quadro a quadro da entrada das
// palavras — e manda só esses quadros + as ideias escritas para a IA do servidor estudar.

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;
type PostJson = (pathname: string, body: unknown, timeoutMs: number, signal: AbortSignal) => Promise<unknown>;

export interface ReferenceFile {
  path: string;
  name: string;
  kind: "video" | "imagem";
}

const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"]);
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MAX_REFERENCES = 6;
const MAX_IMAGES = 8;
const MAX_NOTES = 4000;
const FRAME_TIMEOUT_MS = 60_000;
const STUDY_TIMEOUT_MS = 4 * 60_000;

export function referenceKind(file: string): ReferenceFile["kind"] | null {
  const ext = path.extname(file).toLowerCase();
  return VIDEO_EXT.has(ext) ? "video" : IMAGE_EXT.has(ext) ? "imagem" : null;
}

/** Folha: 8 momentos espalhados pelo vídeo (tamanho, posição, cor, ritmo). */
export function sheetArgs(input: string, output: string, duration: number): string[] {
  const every = Math.max(0.5, duration / 8);
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-i", input,
    "-vf", `fps=1/${every.toFixed(3)},scale=270:-2,tile=4x2`,
    "-frames:v", "1", "-q:v", "4", output,
  ];
}

/** Tira: 16 quadros seguidos (10 por segundo) — mostra COMO as palavras entram. */
export function stripArgs(input: string, output: string, duration: number): string[] {
  const start = Math.min(Math.max(0, duration * 0.15), Math.max(0, duration - 1.7));
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-ss", start.toFixed(2), "-t", "1.6",
    "-i", input,
    "-vf", "fps=10,scale=160:-2,tile=8x2",
    "-frames:v", "1", "-q:v", "4", output,
  ];
}

/** Imagem de referência reduzida (no máximo 1024 px de largura). */
export function imageArgs(input: string, output: string): string[] {
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-i", input, "-vf", "scale='min(1024,iw)':-2", "-frames:v", "1", "-q:v", "3", output,
  ];
}

async function videoDuration(file: string): Promise<number> {
  const { stdout } = await runProcess(await findMediaTool("ffprobe"), [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file,
  ], { timeoutMs: FRAME_TIMEOUT_MS });
  const d = Number(stdout.trim());
  return Number.isFinite(d) && d > 0 ? d : 10;
}

export function registerCaptionStudyIPC({ handle, getWindow, postJson }: {
  handle: Handle;
  getWindow: () => BrowserWindow | null;
  postJson: PostJson;
}) {
  // Só arquivos escolhidos pela pessoa no diálogo podem ser estudados.
  const chosen = new Set<string>();
  let active: AbortController | null = null;

  handle("ressoa:refs-choose", async (): Promise<ReferenceFile[]> => {
    const win = getWindow();
    const options = {
      title: "Referências de legenda",
      properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[],
      filters: [{ name: "Vídeos e imagens", extensions: ["mp4", "mov", "m4v", "webm", "mkv", "jpg", "jpeg", "png", "webp"] }],
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled) return [];
    return result.filePaths
      .map((p) => path.resolve(p))
      .filter((p) => referenceKind(p))
      .slice(0, MAX_REFERENCES)
      .map((p) => {
        chosen.add(p);
        return { path: p, name: path.basename(p), kind: referenceKind(p)! };
      });
  });

  handle("ressoa:captions-study", async (input: unknown) => {
    if (active) throw new Error("Já existe um estudo em andamento.");
    const r = (input && typeof input === "object" ? input : {}) as { references?: unknown; notes?: unknown; base?: unknown; fonts?: unknown };
    const refs = Array.isArray(r.references) ? r.references.filter((p): p is string => typeof p === "string") : [];
    if (!refs.length) throw new Error("Escolha ao menos uma referência.");
    if (refs.length > MAX_REFERENCES) throw new Error(`No máximo ${MAX_REFERENCES} referências por estudo.`);
    for (const p of refs) if (!chosen.has(path.resolve(p))) throw new Error("Escolha as referências pelo botão \"Adicionar referências\".");
    const notes = typeof r.notes === "string" ? r.notes.slice(0, MAX_NOTES) : "";

    const controller = new AbortController();
    active = controller;
    const work = await mkdtemp(path.join(os.tmpdir(), "ressoa-refs-"));
    try {
      const ffmpeg = await findMediaTool("ffmpeg");
      const images: { mime: string; data: string; label: string }[] = [];
      for (const [i, ref] of refs.entries()) {
        if (images.length >= MAX_IMAGES) break;
        const name = path.basename(ref);
        if (referenceKind(ref) === "video") {
          const duration = await videoDuration(ref);
          const sheet = path.join(work, `${i}-folha.jpg`);
          const strip = path.join(work, `${i}-tira.jpg`);
          await runProcess(ffmpeg, sheetArgs(ref, sheet, duration), { timeoutMs: FRAME_TIMEOUT_MS });
          await runProcess(ffmpeg, stripArgs(ref, strip, duration), { timeoutMs: FRAME_TIMEOUT_MS });
          images.push({ mime: "image/jpeg", data: (await readFile(sheet)).toString("base64"), label: `${name}: 8 momentos do vídeo` });
          if (images.length < MAX_IMAGES) {
            images.push({ mime: "image/jpeg", data: (await readFile(strip)).toString("base64"), label: `${name}: 16 quadros seguidos (entrada das palavras)` });
          }
        } else {
          const out = path.join(work, `${i}-imagem.jpg`);
          await runProcess(ffmpeg, imageArgs(ref, out), { timeoutMs: FRAME_TIMEOUT_MS });
          images.push({ mime: "image/jpeg", data: (await readFile(out)).toString("base64"), label: `${name}: imagem de referência` });
        }
        if (controller.signal.aborted) throw new Error("Estudo cancelado.");
      }
      const result = await postJson("/api/desktop/ai/study-captions", {
        images,
        notes,
        fonts: Array.isArray(r.fonts) ? r.fonts.filter((f) => typeof f === "string").slice(0, 20) : undefined,
        base: r.base && typeof r.base === "object" ? r.base : undefined,
      }, STUDY_TIMEOUT_MS, controller.signal) as { template?: unknown; reading?: unknown; provider?: string };
      if (!result || typeof result.template !== "object") throw new Error("A IA não devolveu um modelo.");
      return { template: result.template, reading: result.reading ?? {}, images: images.length };
    } finally {
      active = null;
      await rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });

  handle("ressoa:captions-study-cancel", () => {
    active?.abort();
    return true;
  });
}
