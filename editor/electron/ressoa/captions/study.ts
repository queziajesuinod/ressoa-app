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
const MOMENT_MAX_WORDS = 1500;
const MOMENT_TIMEOUT_MS = 60_000;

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
const STUDY_TIMEOUT_MS = 9 * 60_000;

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

/** Quadro grande (540 de largura) num instante: para a IA medir a caixa, o fundo e onde fica a legenda. */
export function bigFrameArgs(input: string, output: string, at: number): string[] {
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-ss", Math.max(0, at).toFixed(2), "-i", input,
    "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", output,
  ];
}


// ---------- Estudar edição: o vídeo inteiro ----------

/** Teto de tempo estudado por vídeo (reels e cortes; um vídeo longo é estudado só no começo). */
export const STUDY_MAX_SECONDS = 180;
/** Quadros por folha (5 colunas x 4 linhas) e folhas por vídeo. */
const SHEET_COLS = 5;
const SHEET_ROWS = 4;
const MAX_SHEETS = 3;
/** Até 12 imagens por estudo (o servidor recusa mais). */
export const MAX_STUDY_IMAGES = 12;
/** Vídeo reduzido para a IA que assiste vídeo: no máximo ~8 MB. */
export const MAX_STUDY_VIDEO_BYTES = 8 * 1024 * 1024;

export interface WholeStudyPlan { step: number; sheets: number; strips: number[]; bigs: number[] }

/** Quanto mandar de cada vídeo: folhas cobrindo o vídeo todo, tiras nas trocas de cena e quadros grandes. */
export function planWholeStudy(duration: number, cuts: number[], refs: number): WholeStudyPlan {
  const d = Math.max(0.5, Math.min(STUDY_MAX_SECONDS, duration));
  const budget = Math.max(3, Math.floor(MAX_STUDY_IMAGES / Math.max(1, refs)));
  const perSheet = SHEET_COLS * SHEET_ROWS;
  const sheets = Math.min(MAX_SHEETS, Math.max(1, budget - 2), Math.ceil(d / 0.5 / perSheet));
  const step = Math.max(0.5, d / (sheets * perSheet));
  const stripSlots = Math.max(0, Math.min(3, budget - sheets - 1));
  const inside = cuts.filter((c) => c > 0.3 && c < d - 0.3);
  const n = Math.min(stripSlots, inside.length);
  const strips = n ? Array.from({ length: n }, (_, i) => inside[Math.floor(((i + 0.5) * inside.length) / n)]) : [];
  const bigCount = Math.max(1, Math.min(2, budget - sheets - strips.length));
  const bigs = Array.from({ length: bigCount }, (_, i) => (d * (i + 1)) / (bigCount + 1));
  return { step, sheets, strips, bigs };
}

/** Folhas (5x4) com um quadro a cada `step` s do começo ao fim — o ffmpeg grava uma imagem por folha. */
export function wholeSheetArgs(input: string, outPattern: string, step: number, sheets: number, maxSeconds = STUDY_MAX_SECONDS): string[] {
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-t", String(maxSeconds), "-i", input,
    "-vf", `fps=1/${step.toFixed(3)},scale=216:-2,tile=${SHEET_COLS}x${SHEET_ROWS}`,
    "-frames:v", String(sheets), "-q:v", "5", outPattern,
  ];
}

/** Trocas de cena (corte de câmera, transição): o ffmpeg marca onde a imagem muda muito. */
export function sceneArgs(input: string, maxSeconds = STUDY_MAX_SECONDS): string[] {
  return ["-nostdin", "-hide_banner", "-t", String(maxSeconds), "-i", input, "-an", "-vf", "scale=320:-2,select='gt(scene,0.3)',showinfo", "-f", "null", "-"];
}

export function parseSceneCuts(stderr: string): number[] {
  const out: number[] = [];
  for (const m of stderr.matchAll(/pts_time:([\d.]+)/g)) {
    const t = Number(m[1]);
    if (Number.isFinite(t) && (!out.length || t - out[out.length - 1] > 0.25)) out.push(Math.round(t * 100) / 100);
  }
  return out.slice(0, 200);
}

/** Tira quadro a quadro em volta de uma troca de cena (0,6 s antes e depois, 10 por segundo). */
export function cutStripArgs(input: string, output: string, at: number): string[] {
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-ss", Math.max(0, at - 0.6).toFixed(2), "-t", "1.2", "-i", input,
    "-vf", "fps=10,scale=160:-2,tile=6x2", "-frames:v", "1", "-q:v", "4", output,
  ];
}

/** O vídeo inteiro, pequeno (lado maior 640, 15 quadros/s, som mono) para a IA assistir. */
export function compactVideoArgs(input: string, output: string, crf = 30, maxSeconds = STUDY_MAX_SECONDS): string[] {
  return [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
    "-t", String(maxSeconds), "-i", input,
    "-vf", "scale='if(gt(iw,ih),640,-2)':'if(gt(iw,ih),-2,640)',fps=15",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-movflags", "+faststart", output,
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
      title: "Vídeos de referência",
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

  // Estudar edição: o VÍDEO INTEIRO de cada referência — vídeo reduzido (até 2, para a IA que assiste vídeo),
  // folhas do começo ao fim, tiras nas trocas de cena, quadros grandes para medir e a lista de cortes de câmera.
  handle("ressoa:edit-study", async (input: unknown) => {
    if (active) throw new Error("Já existe um estudo em andamento.");
    const r = (input && typeof input === "object" ? input : {}) as { references?: unknown; notes?: unknown; fonts?: unknown };
    const refs = Array.isArray(r.references) ? r.references.filter((p): p is string => typeof p === "string") : [];
    if (!refs.length) throw new Error("Escolha ao menos um vídeo de referência.");
    if (refs.length > MAX_REFERENCES) throw new Error(`No máximo ${MAX_REFERENCES} referências por estudo.`);
    for (const p of refs) if (!chosen.has(path.resolve(p))) throw new Error("Escolha os vídeos pelo botão \"Adicionar vídeos\".");
    const notes = typeof r.notes === "string" ? r.notes.slice(0, MAX_NOTES) : "";
    const controller = new AbortController();
    active = controller;
    const work = await mkdtemp(path.join(os.tmpdir(), "ressoa-edit-refs-"));
    try {
      const ffmpeg = await findMediaTool("ffmpeg");
      const images: { mime: string; data: string; label: string }[] = [];
      const videos: { mime: string; data: string; label: string }[] = [];
      const timeline: { label: string; duration: number; cuts: number[] }[] = [];
      const push = async (file: string, label: string) => {
        if (images.length < MAX_STUDY_IMAGES) images.push({ mime: "image/jpeg", data: (await readFile(file)).toString("base64"), label });
      };
      const check = () => { if (controller.signal.aborted) throw new Error("Estudo cancelado."); };
      for (const [i, ref] of refs.entries()) {
        const name = path.basename(ref);
        if (referenceKind(ref) !== "video") {
          const out = path.join(work, `${i}-imagem.jpg`);
          await runProcess(ffmpeg, imageArgs(ref, out), { timeoutMs: FRAME_TIMEOUT_MS });
          await push(out, `${name}: imagem de referência`);
          continue;
        }
        const duration = Math.min(STUDY_MAX_SECONDS, await videoDuration(ref));
        const { stderr } = await runProcess(ffmpeg, sceneArgs(ref), { timeoutMs: 5 * FRAME_TIMEOUT_MS });
        const cuts = parseSceneCuts(stderr);
        timeline.push({ label: name, duration, cuts });
        check();
        // O vídeo inteiro, pequeno: a IA que assiste vídeo vê movimento, transições e o ritmo da legenda.
        if (videos.length < 2) {
          for (const crf of [30, 36]) {
            const small = path.join(work, `${i}-video-${crf}.mp4`);
            await runProcess(ffmpeg, compactVideoArgs(ref, small, crf), { timeoutMs: 5 * FRAME_TIMEOUT_MS });
            const bytes = await readFile(small);
            if (bytes.length <= MAX_STUDY_VIDEO_BYTES) {
              videos.push({ mime: "video/mp4", data: bytes.toString("base64"), label: `${name} (vídeo inteiro reduzido, ${duration.toFixed(1)} s)` });
              break;
            }
          }
          check();
        }
        const plan = planWholeStudy(duration, cuts, refs.length);
        const pattern = path.join(work, `${i}-folha-%02d.jpg`);
        await runProcess(ffmpeg, wholeSheetArgs(ref, pattern, plan.step, plan.sheets), { timeoutMs: 5 * FRAME_TIMEOUT_MS });
        const perSheet = 20 * plan.step;
        for (let k = 1; k <= plan.sheets; k += 1) {
          const from = (k - 1) * perSheet;
          if (from >= duration) break;
          const sheet = path.join(work, `${i}-folha-${String(k).padStart(2, "0")}.jpg`);
          await push(sheet, `${name}: quadros de ${from.toFixed(1)} s a ${Math.min(duration, k * perSheet).toFixed(1)} s, um a cada ${plan.step.toFixed(2)} s (esquerda→direita, cima→baixo)`).catch(() => {});
        }
        for (const [k, at] of plan.strips.entries()) {
          const strip = path.join(work, `${i}-tira-${k}.jpg`);
          await runProcess(ffmpeg, cutStripArgs(ref, strip, at), { timeoutMs: FRAME_TIMEOUT_MS });
          await push(strip, `${name}: troca de cena em ${at.toFixed(1)} s, quadro a quadro (10 por segundo, de ${Math.max(0, at - 0.6).toFixed(1)} s)`);
        }
        for (const [k, at] of plan.bigs.entries()) {
          const big = path.join(work, `${i}-grande-${k}.jpg`);
          await runProcess(ffmpeg, bigFrameArgs(ref, big, at), { timeoutMs: FRAME_TIMEOUT_MS });
          await push(big, `${name}: quadro grande (540 de largura) em ${at.toFixed(1)} s`);
        }
        check();
      }
      const result = await postJson("/api/desktop/ai/study-edit", {
        images, videos, timeline, notes, fonts: Array.isArray(r.fonts) ? r.fonts.filter((f) => typeof f === "string").slice(0, 20) : undefined,
      }, STUDY_TIMEOUT_MS, controller.signal) as { template?: unknown; reading?: unknown };
      if (!result || typeof result.template !== "object") throw new Error("A IA não devolveu um modelo de edição.");
      return { template: result.template, reading: result.reading ?? {}, images: images.length, videos: videos.length };
    } finally {
      active = null;
      await rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });

  /** A IA escolhe os trechos do corte que recebem a legenda especial (palavras no tempo do corte). */
  handle("ressoa:caption-moments", async (input: unknown) => {
    const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const words = (Array.isArray(r.words) ? r.words : []).slice(0, MOMENT_MAX_WORDS)
      .map((w) => w as { w?: unknown; s?: unknown; e?: unknown })
      .filter((w) => typeof w.w === "string" && Number.isFinite(w.s) && Number.isFinite(w.e))
      .map((w) => ({ w: String(w.w).slice(0, 40), s: Math.round(Number(w.s) * 100) / 100, e: Math.round(Number(w.e) * 100) / 100 }));
    if (words.length < 5) return [];
    const controller = new AbortController();
    const result = await postJson("/api/desktop/ai/caption-moments", {
      words,
      max: Math.min(4, Math.max(1, Math.round(Number(r.max) || 2))),
      style: typeof r.style === "string" ? r.style.slice(0, 300) : "",
    }, MOMENT_TIMEOUT_MS, controller.signal) as { segments?: unknown };
    return (Array.isArray(result?.segments) ? result.segments : [])
      .map((x) => x as { start?: unknown; end?: unknown; why?: unknown })
      .filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && Number(x.end) > Number(x.start))
      .map((x) => ({ start: Number(x.start), end: Number(x.end), why: typeof x.why === "string" ? x.why.slice(0, 200) : "" }));
  });

  handle("ressoa:captions-study-cancel", () => {
    active?.abort();
    return true;
  });
}
