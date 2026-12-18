import { createRequire } from "node:module";
import path from "node:path";
import { app } from "electron";
import { findMediaTool } from "../../mediaTools";
import { AI_KEY_NAMES, loadAiKeys } from "./keys";

// RESSOA (modo local): a IA roda DENTRO do app — os mesmos módulos que o servidor usava (pasta ai/, CommonJS),
// chamando Gemini / Claude / Groq direto com as chaves da pessoa. Nada passa pelo servidor do Ressoa.

type Json = Record<string, unknown>;
interface AiService {
  transcribeAudio(input: Json): Promise<unknown>;
  suggest(input: Json): Promise<unknown>;
  study(input: Json): Promise<unknown>;
  studyEdit(input: Json): Promise<unknown>;
  direct(input: Json): Promise<unknown>;
  moments(input: Json): Promise<unknown>;
}

/** Sem conta nem token no modo local: o uso não é registrado em lugar nenhum. */
const AUTH = { tokenId: null, activationId: null };
/** Modelo do Claude quando não há outro configurado (o do servidor não vale fora dele). */
const CLAUDE_MODEL = "claude-sonnet-5-5";

let service: AiService | null = null;

function aiRequire() {
  return createRequire(path.join(app.getAppPath(), "package.json"));
}

/** Chaves e ferramentas no ambiente do processo (os módulos leem de process.env em cada chamada). */
async function prepare(): Promise<void> {
  const keys = await loadAiKeys();
  for (const name of AI_KEY_NAMES) {
    if (keys[name]) process.env[name] = keys[name];
    else delete process.env[name];
  }
  process.env.LLM_JSON_CLAUDE_MODEL ||= CLAUDE_MODEL;
  process.env.FFMPEG_PATH = await findMediaTool("ffmpeg");
  process.env.FFPROBE_PATH = await findMediaTool("ffprobe").catch(() => process.env.FFPROBE_PATH || "ffprobe");
}

function getService(): AiService {
  if (service) return service;
  const r = aiRequire();
  const llm = r("./ai/services/llmJsonService");
  const transcription = r("./ai/services/transcription");
  const { createDesktopAiService } = r("./ai/desktop/aiService");
  const { createViralSelector } = r("./ai/desktop/viralSelector");
  const { detectInformative } = r("./ai/desktop/informativeDetector");
  const { createCaptionStudy } = r("./ai/desktop/captionStudy");
  const { createPieceDirector } = r("./ai/desktop/pieceDirector");
  const { createEditStudy } = r("./ai/desktop/editStudy");
  const { createCaptionMoments } = r("./ai/desktop/captionMoments");
  service = createDesktopAiService({
    transcribe: (audioPath: string, opts: Json) => transcription.transcribeAudioFile(audioPath, opts),
    suggestClips: createViralSelector(llm),
    recordUsage: async () => {},
    transcriptionProvider: "api:groq",
    detectInformative: (segments: unknown[]) => detectInformative(segments, llm),
    studyCaptions: createCaptionStudy(llm),
    directPieces: createPieceDirector(llm),
    studyEdit: createEditStudy(llm),
    captionMoments: createCaptionMoments(llm),
  }) as AiService;
  return service;
}

/** Rejeita na hora em que a pessoa cancela (a chamada à IA em si termina sozinha e é descartada). */
function abortable<T>(work: Promise<T>, signal: AbortSignal | undefined, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = (message: string) => () => reject(new Error(message));
    const onAbort = stop("Cancelado.");
    const timer = setTimeout(stop("A IA demorou demais para responder. Tente de novo em instantes."), timeoutMs);
    // Escuta o trabalho SEMPRE (mesmo já cancelado): a falha dele não pode ficar solta.
    work.then(resolve, (err: unknown) => reject(new Error(err instanceof Error ? err.message : String(err))))
      .finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      });
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const NO_KEYS = "Coloque uma chave de IA em Configurações › Chaves de IA (Gemini, Claude ou Groq) para usar esta função.";

/** O mesmo que POST /api/desktop/ai/<rota> no servidor, aqui dentro do app. */
export async function localPost(pathname: string, body: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  await prepare();
  if (!AI_KEY_NAMES.some((name) => process.env[name])) throw new Error(NO_KEYS);
  const b = (typeof body === "string" ? JSON.parse(body) : body ?? {}) as Json;
  const s = getService();
  const route = pathname.replace(/^\/api\/desktop\/ai\//, "");
  const work = route === "suggest-clips" ? s.suggest({ auth: AUTH, ...b })
    : route === "study-captions" ? s.study({ auth: AUTH, ...b })
      : route === "study-edit" ? s.studyEdit({ auth: AUTH, ...b })
        : route === "direct-pieces" ? s.direct({ auth: AUTH, ...b })
          : route === "caption-moments" ? s.moments({ auth: AUTH, ...b })
            : Promise.reject(new Error(`Função de IA desconhecida: ${route}`));
  return abortable(work, signal, timeoutMs);
}

/** Transcrição "na nuvem" no modo local: o áudio vai direto do computador para o Groq, com a chave da pessoa. */
export async function localTranscribe(audioPath: string, languageHint: string, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  await prepare();
  if (!process.env.GROQ_API_KEY) throw new Error("A transcrição na nuvem usa a chave do Groq: coloque em Configurações › Chaves de IA, ou escolha \"No computador\".");
  return abortable(getService().transcribeAudio({ auth: AUTH, audioPath, languageHint }), signal, timeoutMs);
}
