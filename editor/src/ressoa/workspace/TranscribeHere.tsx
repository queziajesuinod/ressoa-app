import { Captions, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MediaAsset } from "../../core/types";
import type { CutsProgressEvent } from "../types";

// RESSOA: o vídeo do timeline aberto ainda não foi transcrito (ex.: importado pela Mídia, já cortado).
// Transcreve aqui mesmo — sem gerar cortes — para legendar e editar.

type Mode = "local" | "cloud";
type Transcribed = Awaited<ReturnType<NonNullable<typeof window.ressoaAPI>["transcribeVideo"]>>;

const PREFS_KEY = "ressoa.youtube";
const STAGES: Partial<Record<CutsProgressEvent["stage"], string>> = {
  setup: "Baixando o transcritor (só na primeira vez)…",
  audio: "Separando o áudio do vídeo…",
  speech: "Medindo as pausas e o volume da fala…",
  transcribe: "Transcrevendo o vídeo…",
};

function savedMode(): Mode {
  try {
    return (JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as { transcription?: string }).transcription === "cloud" ? "cloud" : "local";
  } catch {
    return "local";
  }
}

export function TranscribeHere({ asset, onTranscribed, onVideo, again }: {
  asset: MediaAsset;
  /** Já transcrito: transcreve DE NOVO (as palavras marcadas e corrigidas são levadas para a nova). */
  again?: boolean;
  /** Transcrição pronta: põe a legenda simples no timeline e recarrega a transcrição. */
  onTranscribed: (result: Transcribed) => Promise<void> | void;
  onVideo: () => void;
}) {
  const api = window.ressoaAPI;
  const [mode, setMode] = useState<Mode>(savedMode);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<CutsProgressEvent | null>(null);
  const [message, setMessage] = useState("");
  const running = useRef(false);

  useEffect(() => api?.onCutsProgress(setStage), [api]);

  async function run() {
    if (!api || running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setStage(null);
    try {
      const result = await api.transcribeVideo({
        filepath: asset.path, title: asset.name.replace(/\.[^.]+$/, ""), duration: asset.duration, transcription: mode,
      });
      await onTranscribed(result);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const progress = stage ? `${STAGES[stage.stage] ?? "Trabalhando…"}${typeof stage.percent === "number" && stage.percent > 0 ? ` ${stage.percent}%` : ""}` : "Preparando…";
  return (
    <section className={`ressoa-panel ressoa-empty${again ? " ressoa-card" : ""}`} aria-label={again ? "Retranscrever" : "Transcrever"}>
      {again ? (
        <p>
          Transcrever <strong>{asset.name}</strong> de novo e relegendar os cortes no estilo em uso. As palavras de
          destaque e as correções que você fez são levadas para a transcrição nova. Na nuvem costuma marcar melhor o
          tempo de cada palavra; vídeo longo leva alguns minutos.
        </p>
      ) : (
        <p>
          <strong>{asset.name}</strong> ainda não foi transcrito. Se ele já é um corte, transcreva aqui para fazer a
          legenda e a edição. Se é um vídeo longo e você quer cortes, use a etapa Vídeo.
        </p>
      )}
      <div className="ressoa-yt__types" role="radiogroup" aria-label="Onde transcrever">
        <button type="button" role="radio" aria-checked={mode === "local"} className={mode === "local" ? "active" : ""} disabled={busy} onClick={() => setMode("local")}>
          No computador (grátis)
        </button>
        <button type="button" role="radio" aria-checked={mode === "cloud"} className={mode === "cloud" ? "active" : ""} disabled={busy} onClick={() => setMode("cloud")}>
          Na nuvem (mais rápido)
        </button>
      </div>
      <div className="ressoa-left__tools">
        <button type="button" className="primary" disabled={busy} onClick={() => void run()}><Captions size={14} /> {busy ? "Transcrevendo…" : again ? "Retranscrever agora" : "Transcrever este vídeo"}</button>
        {busy
          ? <button type="button" onClick={() => void api?.cancelCuts()}>Cancelar</button>
          : again
            ? <button type="button" onClick={onVideo}>Fechar</button>
            : <button type="button" onClick={onVideo}><Video size={14} /> Ir para Vídeo</button>}
      </div>
      {busy && <p className="ressoa-yt__hint" role="status">{progress}</p>}
      {message && <p className="ressoa-yt__error" role="alert">{message}</p>}
    </section>
  );
}
