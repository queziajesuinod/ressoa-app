import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BrowserWindow } from "electron";
import { findMediaTool } from "../../mediaTools";
import { localMode } from "../config";
import { localPost, localTranscribe } from "../ai/local";
import { runProcess } from "../youtube/process";
import { installWhisper, transcribeLocal, whisperStatus } from "../whisper";
import { wordsToSegments } from "../whisper/whisperParse";
import { grabFrames, parseCrop, parseFrameTimes } from "./faceFrames";
import { phrasesForAi } from "./phrases";
import { addSuggested, carryEdits, parseEdits, parsePieces, parseSaved, remapEditKeys, withoutSuggested, type SavedVideo, type SuggestedCut } from "./videoStore";
import { alignWordsToSpeech, markWordPauses, PAUSE_HOP_SECONDS, silencesFromLevels, wordEnergy } from "../../../src/ressoa/cuts/pauses";
import { aggregateLevels, classifySeconds, createTimeMap, FRAME_SECONDS, readFrameLevels, speechRegions, speechSelectFilter, subtractRanges, type TimeRange } from "./speechDetect";

/** RESSOA: trabalho em andamento (transcrição, cortes ou "mais cortes"), para a tela mostrar ao reabrir. */
type CutsJobStatus = {
  kind: "transcricao" | "cortes" | "mais";
  startedAt: number;
  stage: "setup" | "audio" | "speech" | "transcribe" | "suggest" | null;
  percent: number | null;
};

// RESSOA (Fase 2b): gera os cortes de um vídeo baixado.
//   1. extrai o áudio (mp3 mono 32 kbps — ~14 MB por hora) com o ffmpeg do editor;
//   2. transcreve (tempo por palavra): NO COMPUTADOR com whisper.cpp (grátis) ou no servidor (nuvem);
//   3. o servidor escolhe EXATAMENTE N trechos conforme o tipo do vídeo.
// A montagem do projeto (1 timeline por corte) é feita na página, com buildCutsProject.
// Chamadas autenticadas pela licença do computador; a IA registra o uso no servidor.

type Handle = (name: string, callback: (...args: any[]) => unknown) => void;

const VIDEO_TYPES = new Set(["podcast", "palestra", "culto", "aula"]);
const AUDIO_TIMEOUT_MS = 20 * 60 * 1000;
const TRANSCRIBE_TIMEOUT_MS = 20 * 60 * 1000;
// 3 passadas de IA (mapa, caça, ajuste de cada corte): num vídeo de 2 h leva por volta de 1–2 min.
const SUGGEST_TIMEOUT_MS = 6 * 60 * 1000;
const MAX_TITLE = 300;

export interface CutsRequest {
  filepath: string;
  title: string;
  duration: number;
  videoType: string;
  count: number;
  /** "local" = whisper.cpp neste computador; "cloud" = servidor do Ressoa. */
  transcription: "local" | "cloud";
}

export interface CutsResult {
  language: string | null;
  words: { word: string; start: number; end: number }[];
  /** `segments`: corte montado (trechos na ordem em que tocam). */
  cuts: { start: number; end: number; title: string; segments?: TimeRange[] }[];
  /** Momentos de fala (sem louvor cantado nem vídeos informativos), em segundos do vídeo original. */
  speech: TimeRange[];
  /** Pausas reais da fala (áudio): as bordas dos cortes encostam nelas, sem decepar palavra. */
  silences: TimeRange[];
}

/** "Já tenho o corte": só transcreve (sem pedir cortes à IA), para legendar e editar. */
export interface TranscribeRequest {
  filepath: string;
  title: string;
  duration: number;
  videoType: string;
  transcription: "local" | "cloud";
}

export interface TranscribeResult {
  language: string | null;
  words: { word: string; start: number; end: number }[];
  speech: TimeRange[];
  silences: TimeRange[];
  /** Edições da legenda (levadas da transcrição anterior, se havia). */
  edits: ReturnType<typeof parseEdits>;
}

/** Vídeo longo (culto inteiro): separa fala de canto antes de transcrever, como em "Gerar cortes". */
const SEPARATE_SPEECH_ABOVE_SECONDS = 10 * 60;

type Credentials = { license: string; machineId: string };

function parseRequest(input: unknown, isAllowedFile: (f: unknown) => f is string): CutsRequest {
  const r = (input && typeof input === "object" ? input : {}) as Partial<CutsRequest>;
  if (!isAllowedFile(r.filepath)) throw new Error("Escolha o vídeo pelo Ressoa (baixado, importado no projeto ou aberto pelo diálogo).");
  if (!VIDEO_TYPES.has(String(r.videoType))) throw new Error("Escolha o tipo do vídeo.");
  const count = Number(r.count);
  if (!Number.isInteger(count) || count < 1 || count > 20) throw new Error("A quantidade de cortes precisa ser de 1 a 20.");
  const duration = Number(r.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Duração do vídeo desconhecida.");
  return {
    filepath: r.filepath,
    title: typeof r.title === "string" ? r.title.slice(0, MAX_TITLE) : "",
    duration,
    videoType: String(r.videoType),
    count,
    transcription: r.transcription === "local" ? "local" : "cloud",
  };
}

function parseTranscribeRequest(input: unknown, isAllowedFile: (f: unknown) => f is string): TranscribeRequest {
  const r = (input && typeof input === "object" ? input : {}) as Partial<TranscribeRequest>;
  if (!isAllowedFile(r.filepath)) throw new Error("Escolha o vídeo pelo Ressoa (importado no projeto ou aberto pelo diálogo).");
  const duration = Number(r.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Duração do vídeo desconhecida.");
  return {
    filepath: r.filepath,
    title: typeof r.title === "string" ? r.title.slice(0, MAX_TITLE) : "",
    duration,
    // O tipo só guia a IA em "Mais cortes" depois; para só legendar, qualquer um serve.
    videoType: VIDEO_TYPES.has(String(r.videoType)) ? String(r.videoType) : "podcast",
    transcription: r.transcription === "local" ? "local" : "cloud",
  };
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data.error === "string") return data.error;
  } catch { /* corpo não é JSON */ }
  return `O servidor do Ressoa respondeu com erro (${res.status}).`;
}

// Transcrição guardada por vídeo (para refazer a legenda depois de um ajuste manual, sem IA).
const transcriptFile = (dir: string, videoPath: string) =>
  path.join(dir, `${createHash("sha256").update(path.resolve(videoPath).toLowerCase()).digest("hex")}.json`);

export function registerCutsIPC({ handle, getWindow, credentials, apiBaseUrl, isAllowedFile, transcriptsDir, warmPreview, fetchImpl = fetch }: {
  handle: Handle;
  getWindow: () => BrowserWindow | null;
  credentials: () => Credentials | null;
  apiBaseUrl: () => string | null;
  isAllowedFile: (file: unknown) => file is string;
  /** Pasta (em userData) onde ficam as transcrições guardadas. */
  transcriptsDir: () => string;
  /** Começa a gerar a versão leve do vídeo para o preview (em paralelo com os cortes). */
  warmPreview?: (file: string) => void;
  /** fetch global (Node): envia multipart (FormData) sem depender do suporte do net.fetch. */
  fetchImpl?: typeof fetch;
}) {
  let active: AbortController | null = null;
  // RESSOA: o que está rodando agora — a tela "Vídeo" mostra isso ao ser reaberta (antes só dizia "já existe").
  let job: CutsJobStatus | null = null;
  const begin = (kind: CutsJobStatus["kind"], controller: AbortController) => {
    active = controller;
    job = { kind, startedAt: Date.now(), stage: null, percent: null };
  };
  const end = () => {
    active = null;
    job = null;
  };

  const progress = (stage: "setup" | "audio" | "speech" | "transcribe" | "suggest", percent?: number) => {
    if (job) job = { ...job, stage, percent: typeof percent === "number" ? percent : null };
    const win = getWindow();
    if (win && !win.webContents.isDestroyed()) win.webContents.send("ressoa:cuts-progress", { stage, percent });
  };

  async function call(creds: Credentials, base: string, pathname: string, init: RequestInit, timeoutMs: number, signal: AbortSignal) {
    // Modo local: a IA roda aqui dentro, com as chaves da pessoa (nada vai para o servidor do Ressoa).
    if (localMode()) return localPost(pathname, init.body, timeoutMs, signal);
    let res: Response;
    try {
      res = await fetchImpl(new URL(pathname, base).toString(), {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Ressoa ${creds.license}`, "X-Ressoa-Machine": creds.machineId },
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
    } catch (err) {
      if (signal.aborted) throw new Error("Cancelado.");
      if (err instanceof Error && err.name === "TimeoutError") throw new Error("O servidor do Ressoa demorou demais para responder. Tente de novo em instantes.");
      throw new Error("Sem conexão com o servidor do Ressoa. Verifique a internet e tente de novo.");
    }
    if (!res.ok) throw new Error(await readError(res));
    return res.json();
  }

  /** Pede trechos ao servidor (método corte-viral), excluindo os já sugeridos. */
  async function requestCuts(creds: Credentials, base: string, body: {
    segments: { start: number; end: number; text: string }[];
    /** Palavras com tempo: o servidor acerta entrada e saída de cada corte palavra a palavra. */
    words: { word: string; start: number; end: number }[];
    title: string; durationSeconds: number; videoType: string; count: number; existing: SuggestedCut[];
  }, signal: AbortSignal): Promise<{ cuts: SuggestedCut[]; excluded: TimeRange[] }> {
    progress("suggest");
    const suggestion = await call(creds, base, "/api/desktop/ai/suggest-clips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, SUGGEST_TIMEOUT_MS, signal) as {
      clips?: { startSeconds: number; endSeconds: number; title?: string; caption?: string; segments?: { startSeconds: number; endSeconds: number }[] }[];
      excluded?: { start: number; end: number }[];
    };
    const cuts = (Array.isArray(suggestion.clips) ? suggestion.clips : [])
      .map((c) => {
        const segments = parsePieces((Array.isArray(c.segments) ? c.segments : []).map((p) => ({ start: p?.startSeconds, end: p?.endSeconds })));
        return {
          start: Number(c.startSeconds),
          end: Number(c.endSeconds),
          title: typeof c.title === "string" ? c.title.slice(0, 100) : "",
          hook: typeof c.caption === "string" ? c.caption.slice(0, 300) : "",
          // Um trecho só = corte contínuo: guarda sem `segments`.
          ...(segments.length > 1 ? { segments } : {}),
        };
      })
      .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
      .sort((a, b) => a.start - b.start);
    const excluded = (Array.isArray(suggestion.excluded) ? suggestion.excluded : [])
      .map((e) => ({ start: Number(e.start), end: Number(e.end) }))
      .filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start);
    return { cuts, excluded };
  }

  async function loadVideo(videoPath: string): Promise<SavedVideo | null> {
    try {
      return parseSaved(JSON.parse(await readFile(transcriptFile(transcriptsDir(), videoPath), "utf8")), videoPath);
    } catch {
      return null; // ainda não transcrito
    }
  }

  /** Guarda (troca atômica) a transcrição e o histórico de sugestões deste vídeo. */
  async function saveVideo(saved: SavedVideo) {
    try {
      const dir = transcriptsDir();
      await mkdir(dir, { recursive: true });
      const file = transcriptFile(dir, saved.assetPath);
      await writeFile(`${file}.tmp`, JSON.stringify(saved), "utf8");
      await rename(`${file}.tmp`, file);
    } catch (err) {
      console.error("[ressoa] não deu para guardar a transcrição:", err instanceof Error ? err.message : err);
    }
  }

  const publicCuts = (cuts: SuggestedCut[]) => cuts.map(({ start, end, title, segments }) => ({ start, end, title, ...(segments ? { segments } : {}) }));

  /** `measured`: tempos das palavras medidos (DTW do whisper local), não estimados. */
  type Transcript = { language?: string | null; segments?: { start: number; end: number; text: string }[]; words?: { word: string; start: number; end: number }[]; measured?: boolean };

  async function transcribeInCloud(creds: Credentials, base: string, speechPath: string, signal: AbortSignal): Promise<Transcript> {
    progress("transcribe");
    if (localMode()) {
      const local = await localTranscribe(speechPath, "pt", TRANSCRIBE_TIMEOUT_MS, signal) as Transcript;
      return { ...local, segments: Array.isArray(local.segments) ? local.segments : [] };
    }
    const form = new FormData();
    form.append("languageHint", "pt");
    form.append("audio", new Blob([await readFile(speechPath)], { type: "audio/mpeg" }), "audio.mp3");
    const result = await call(creds, base, "/api/desktop/ai/transcribe", { method: "POST", body: form }, TRANSCRIBE_TIMEOUT_MS, signal) as Transcript;
    return { ...result, segments: Array.isArray(result.segments) ? result.segments : [] };
  }

  /** Whisper neste computador: instala no 1º uso (com progresso) e transcreve um WAV 16 kHz. */
  async function transcribeHere(speechPath: string, workDir: string, signal: AbortSignal): Promise<Transcript> {
    const status = await whisperStatus();
    if (!status.supported) throw new Error("A transcrição no computador ainda não está disponível neste sistema. Escolha \"Na nuvem\".");
    if (!status.installed) {
      progress("setup", 0);
      await installWhisper(signal, (percent) => progress("setup", percent));
    }
    const wavPath = path.join(workDir, "speech.wav");
    await runProcess(await findMediaTool("ffmpeg"), [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
      "-i", speechPath, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavPath,
    ], { timeoutMs: AUDIO_TIMEOUT_MS });
    if (signal.aborted) throw new Error("Geração de cortes cancelada.");
    progress("transcribe", 0);
    const { language, words, measured } = await transcribeLocal(wavPath, signal, (percent) => progress("transcribe", percent));
    return { language, words, measured };
  }

  handle("ressoa:whisper-status", () => whisperStatus());

  /**
   * Vídeo transcrito antes destas medidas: lê o áudio (10 ms), acha as pausas, alinha os tempos das
   * palavras à fala, marca as pausas e o volume — e leva as edições da legenda para os tempos novos.
   */
  async function refreshAudioMeasures(saved: SavedVideo, file: string, signal?: AbortSignal): Promise<SavedVideo> {
    const levels = await readFrameLevels(await findMediaTool("ffmpeg"), file, signal, PAUSE_HOP_SECONDS);
    const pauses = saved.pauses.length ? saved.pauses : silencesFromLevels(levels, PAUSE_HOP_SECONDS);
    const before = [...saved.words].sort((a, b) => a.start - b.start);
    const aligned = saved.aligned ? before : alignWordsToSpeech(before, pauses);
    const words = wordEnergy(markWordPauses(aligned, pauses), levels, PAUSE_HOP_SECONDS);
    return { ...saved, pauses, words, aligned: true, edits: saved.aligned ? saved.edits : remapEditKeys(saved.edits, before, aligned) };
  }

  /** Áudio do vídeo (mp3 mono 16 kHz) e a leitura de 10 ms: pausas reais e volume por palavra. */
  async function measureAudio(file: string, workDir: string, signal: AbortSignal, cancelled: string) {
    progress("audio");
    const ffmpeg = await findMediaTool("ffmpeg");
    const audioPath = path.join(workDir, "audio.mp3");
    await runProcess(ffmpeg, [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
      "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "32k", audioPath,
    ], { timeoutMs: AUDIO_TIMEOUT_MS });
    if (signal.aborted) throw new Error(cancelled);
    progress("speech");
    const fineLevels = await readFrameLevels(ffmpeg, audioPath, signal, PAUSE_HOP_SECONDS);
    return { ffmpeg, audioPath, fineLevels, silences: silencesFromLevels(fineLevels, PAUSE_HOP_SECONDS) };
  }

  // "Já tenho o corte": transcreve o vídeo inteiro (sem separar canto nem pedir cortes à IA) e guarda,
  // para a Legenda e a Edição funcionarem nele como num corte gerado aqui.
  handle("ressoa:transcribe", async (input: unknown): Promise<TranscribeResult> => {
    if (active) throw new Error("Já existe uma transcrição ou geração de cortes em andamento.");
    const request = parseTranscribeRequest(input, isAllowedFile);
    const cancelled = "Transcrição cancelada.";
    const creds = credentials();
    if (!creds) throw new Error("Ative o Ressoa com o seu token de acesso para usar esta função.");
    const base = apiBaseUrl();
    if (request.transcription === "cloud" && !base) throw new Error("Esta versão do Ressoa está sem a configuração do servidor.");
    warmPreview?.(request.filepath);
    const controller = new AbortController();
    begin("transcricao", controller);
    const workDir = await mkdtemp(path.join(os.tmpdir(), "ressoa-transcribe-"));
    try {
      const { ffmpeg, audioPath, fineLevels, silences } = await measureAudio(request.filepath, workDir, controller.signal, cancelled);
      // Vídeo longo: só a fala vai para o transcritor (canto/louvor não vira texto) e volta ao tempo original.
      const regions = request.duration > SEPARATE_SPEECH_ABOVE_SECONDS
        ? speechRegions(classifySeconds(aggregateLevels(fineLevels, Math.round(FRAME_SECONDS / PAUSE_HOP_SECONDS))))
        : [];
      let source = audioPath;
      if (regions.length) {
        source = path.join(workDir, "speech.mp3");
        await runProcess(ffmpeg, [
          "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
          "-i", audioPath, "-af", speechSelectFilter(regions), "-c:a", "libmp3lame", "-b:a", "32k", source,
        ], { timeoutMs: AUDIO_TIMEOUT_MS });
      }
      const transcript = request.transcription === "local"
        ? await transcribeHere(source, workDir, controller.signal)
        : await transcribeInCloud(creds, base!, source, controller.signal);
      if (controller.signal.aborted) throw new Error(cancelled);
      const toOriginal = regions.length ? createTimeMap(regions) : (t: number) => t;
      const remap = <T extends { start: number; end: number }>(item: T): T => {
        const start = toOriginal(item.start);
        return { ...item, start, end: Math.max(start, toOriginal(Math.max(item.start, item.end - 0.001))) };
      };
      const words = wordEnergy(markWordPauses(alignWordsToSpeech((Array.isArray(transcript.words) ? transcript.words : []).map(remap), silences, { measuredStarts: transcript.measured }), silences), fineLevels, PAUSE_HOP_SECONDS);
      if (!words.length) throw new Error("A transcrição voltou vazia: o vídeo tem fala?");
      const segments = transcript.segments?.length ? transcript.segments.map(remap) : wordsToSegments(words);
      const previous = await loadVideo(request.filepath);
      // Retranscrever: guarda o que já se sabia (momentos de fala, cortes sugeridos) e leva as edições.
      const speech = previous?.speech.length ? previous.speech : regions.length ? regions : [{ start: 0, end: request.duration }];
      const edits = previous ? carryEdits(previous.edits, previous.words, words) : parseEdits(null);
      await saveVideo({
        version: 2, assetPath: request.filepath, videoType: previous?.videoType ?? request.videoType, title: request.title, duration: request.duration,
        language: transcript.language ?? null, words, segments, speech, pauses: silences, aligned: true,
        suggested: previous?.suggested ?? [], edits,
      });
      return { language: transcript.language ?? null, words, speech, silences, edits };
    } finally {
      end();
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  handle("ressoa:cuts-generate", async (input: unknown): Promise<CutsResult> => {
    if (active) throw new Error("Já existe uma geração de cortes em andamento.");
    const request = parseRequest(input, isAllowedFile);
    const creds = credentials();
    if (!creds) throw new Error("Ative o Ressoa com o seu token de acesso para usar esta função.");
    const base = apiBaseUrl();
    if (!base) throw new Error("Esta versão do Ressoa está sem a configuração do servidor.");

    // Vídeo 4K/1440p de 2 h: o proxy do preview leva minutos — já começa enquanto transcreve.
    warmPreview?.(request.filepath);
    const controller = new AbortController();
    begin("cortes", controller);
    const workDir = await mkdtemp(path.join(os.tmpdir(), "ressoa-cuts-"));
    try {
      // Uma leitura de 10 ms: pausas reais (bordas dos cortes) e, agrupada em 50 ms, fala × canto.
      const { ffmpeg, audioPath, fineLevels, silences } = await measureAudio(request.filepath, workDir, controller.signal, "Geração de cortes cancelada.");
      // Separa fala de canto (louvor) ANTES de transcrever: só a fala vai para a IA.
      const regions = speechRegions(classifySeconds(aggregateLevels(fineLevels, Math.round(FRAME_SECONDS / PAUSE_HOP_SECONDS))));
      if (!regions.length) throw new Error("Não encontrei trechos de fala neste vídeo (só música ou silêncio).");
      const speechPath = path.join(workDir, "speech.mp3");
      await runProcess(ffmpeg, [
        "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-i", audioPath, "-af", speechSelectFilter(regions), "-c:a", "libmp3lame", "-b:a", "32k", speechPath,
      ], { timeoutMs: AUDIO_TIMEOUT_MS });
      if (controller.signal.aborted) throw new Error("Geração de cortes cancelada.");

      const transcript = request.transcription === "local"
        ? await transcribeHere(speechPath, workDir, controller.signal)
        : await transcribeInCloud(creds, base, speechPath, controller.signal);
      // Tempos do áudio "só fala" (emendado) -> tempos do vídeo original.
      const toOriginal = createTimeMap(regions);
      const remap = <T extends { start: number; end: number }>(item: T): T => {
        const start = toOriginal(item.start);
        return { ...item, start, end: Math.max(start, toOriginal(Math.max(item.start, item.end - 0.001))) };
      };
      // Cada palavra leva a pausa que vem depois dela (emendas) e o volume da voz (força da legenda).
      // Tempos alinhados ao áudio (o whisper põe palavras dentro das pausas), a pausa depois de cada
      // palavra (emendas) e o volume da voz (força da legenda).
      const words = wordEnergy(markWordPauses(alignWordsToSpeech((Array.isArray(transcript.words) ? transcript.words : []).map(remap), silences, { measuredStarts: transcript.measured }), silences), fineLevels, PAUSE_HOP_SECONDS);
      // Local: as frases saem das palavras (já nos tempos do vídeo, então pausas entre trechos separam frases).
      const segments = transcript.segments ? transcript.segments.map(remap) : wordsToSegments(words);
      if (!segments.length) throw new Error("A transcrição voltou vazia: o vídeo tem fala?");

      const { cuts, excluded } = await requestCuts(creds, base, {
        segments: phrasesForAi(segments, words), words, title: request.title, durationSeconds: request.duration, videoType: request.videoType, count: request.count, existing: [],
      }, controller.signal);
      if (!cuts.length) throw new Error("A IA não encontrou trechos bons neste vídeo.");
      // Momento de fala = fala detectada menos vídeos informativos/avisos marcados pela IA.
      const speech = subtractRanges(regions, excluded);
      // Guarda transcrição + o que já foi sugerido: "Legendar" e "Mais cortes" (sem transcrever de novo).
      await saveVideo({
        version: 2, assetPath: request.filepath, videoType: request.videoType, title: request.title, duration: request.duration,
        language: transcript.language ?? null, words, segments, speech, pauses: silences, aligned: true, suggested: cuts,
        edits: (await loadVideo(request.filepath))?.edits ?? parseEdits(null), // mantém as edições da legenda
      });
      return { language: transcript.language ?? null, words, cuts: publicCuts(cuts), speech, silences };
    } finally {
      end();
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  handle("ressoa:transcript-load", async (videoPath: unknown) => {
    if (!isAllowedFile(videoPath)) throw new Error("Vídeo não autorizado.");
    let saved = await loadVideo(videoPath);
    // Transcrito antes: mede o áudio uma vez (pausas, tempos alinhados à fala, volume por palavra) e guarda.
    if (saved && saved.words.length && (!saved.aligned || !saved.words.some((w) => Number.isFinite(w.energy)))) {
      try {
        saved = await refreshAudioMeasures(saved, videoPath);
        await saveVideo(saved);
      } catch (err) {
        console.error("[ressoa] não deu para medir o áudio das palavras:", err instanceof Error ? err.message : err);
      }
    }
    return saved ? { assetPath: videoPath, videoType: saved.videoType, words: saved.words, edits: saved.edits, pauses: saved.pauses } : null;
  });

  // Fase 5: destaques ligados/desligados e correções de palavras (valem em todos os cortes do vídeo).
  handle("ressoa:transcript-edits", async (input: unknown) => {
    const r = (input && typeof input === "object" ? input : {}) as { filepath?: unknown; edits?: unknown };
    if (!isAllowedFile(r.filepath)) throw new Error("Vídeo não autorizado.");
    const saved = await loadVideo(r.filepath);
    if (!saved) throw new Error("Este vídeo ainda não foi transcrito.");
    const edits = parseEdits(r.edits);
    await saveVideo({ ...saved, edits });
    return edits;
  });

  // "Mais cortes": novos trechos do MESMO vídeo, sem repetir nenhum já sugerido (nem apagado).
  // Usa a transcrição guardada — não transcreve de novo.
  handle("ressoa:cuts-more", async (input: unknown): Promise<CutsResult> => {
    if (active) throw new Error("Já existe uma geração de cortes em andamento.");
    const r = (input && typeof input === "object" ? input : {}) as { filepath?: unknown; count?: unknown };
    if (!isAllowedFile(r.filepath)) throw new Error("Vídeo não autorizado.");
    const count = Number(r.count);
    if (!Number.isInteger(count) || count < 1 || count > 20) throw new Error("A quantidade de cortes precisa ser de 1 a 20.");
    const loaded = await loadVideo(r.filepath);
    if (!loaded || !loaded.segments.length || !VIDEO_TYPES.has(loaded.videoType)) {
      throw new Error("Gere os cortes deste vídeo pelo botão \"Cortes\" primeiro (a transcrição dele ainda não está guardada).");
    }
    const creds = credentials();
    if (!creds) throw new Error("Ative o Ressoa com o seu token de acesso para usar esta função.");
    const base = apiBaseUrl();
    if (!base) throw new Error("Esta versão do Ressoa está sem a configuração do servidor.");
    const controller = new AbortController();
    begin("mais", controller);
    try {
      // Vídeo transcrito antes das pausas existirem: mede agora (uma vez) e guarda.
      let saved = loaded;
      if (!saved.pauses.length || !saved.aligned || !saved.words.some((w) => Number.isFinite(w.energy))) {
        progress("audio");
        saved = await refreshAudioMeasures(saved, r.filepath, controller.signal);
        await saveVideo(saved);
      }
      const { cuts: proposed } = await requestCuts(creds, base, {
        segments: phrasesForAi(saved.segments, saved.words), words: saved.words, title: saved.title, durationSeconds: saved.duration || Math.max(...saved.segments.map((s) => s.end)),
        videoType: saved.videoType, count, existing: saved.suggested,
      }, controller.signal);
      const cuts = withoutSuggested(saved, proposed).slice(0, count);
      if (!cuts.length) throw new Error("A IA não encontrou outros trechos bons neste vídeo além dos que já sugeriu.");
      await saveVideo(addSuggested(saved, cuts));
      return { language: saved.language, words: saved.words, cuts: publicCuts(cuts), speech: saved.speech, silences: saved.pauses };
    } finally {
      end();
    }
  });

  // Legenda longe do rosto: quadros pequenos do vídeo (a tela acha o rosto com o MediaPipe, local).
  handle("ressoa:face-frames", async (input: unknown) => {
    const r = (input && typeof input === "object" ? input : {}) as { filepath?: unknown; times?: unknown; crop?: unknown };
    if (!isAllowedFile(r.filepath)) throw new Error("Vídeo não autorizado.");
    return grabFrames(await findMediaTool("ffmpeg"), r.filepath, parseFrameTimes(r.times), parseCrop(r.crop));
  });

  handle("ressoa:cuts-status", (): CutsJobStatus | null => (active && job ? { ...job } : null));

  handle("ressoa:cuts-cancel", () => {
    active?.abort();
    return true;
  });

  return {
    cancelActive() {
      active?.abort();
    },
    /** Chamada autenticada ao servidor do Ressoa (licença deste computador) — usada por outros módulos. */
    async postJson(pathname: string, body: unknown, timeoutMs: number, signal: AbortSignal): Promise<unknown> {
      const creds = credentials();
      if (!creds) throw new Error("Ative o Ressoa com o seu token de acesso para usar esta função.");
      const base = apiBaseUrl();
      if (!base) throw new Error("Esta versão do Ressoa está sem a configuração do servidor.");
      return call(creds, base, pathname, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }, timeoutMs, signal);
    },
  };
}
