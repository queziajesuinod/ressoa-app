import { useEffect, useState, type FormEvent } from "react";
import { RessoaSurface } from "./workspace/RessoaSurface";
import { X } from "lucide-react";
import { VIDEO_TYPES, VIDEO_TYPE_LABELS, type VideoType } from "./cuts/cutStyles";
import type { MediaAsset } from "../core/types";
import type { CutsJobStatus, CutsProgressEvent, CutsResult, YoutubeBrowser, YoutubeDownloadRequest, YoutubeDownloadResult, YoutubeProgressEvent, CutsTranscription, WhisperStatus } from "./types";
import { cutsJob, jobFinished, jobPercent, jobPhase, jobStarted, useCutsJob } from "./cutsJob";

// RESSOA: baixar vídeo do YouTube no computador (IP de casa) e, se pedido, gerar os cortes
// automáticos (Fase 2b): tipo do vídeo + quantidade -> 1 timeline por corte.
// Usa as classes de modal do ReaCut para ficar com a mesma cara do editor.

const PREFS_KEY = "ressoa.youtube";
const QUALITIES: { value: YoutubeDownloadRequest["maxHeight"]; label: string }[] = [
  { value: 720, label: "720p" },
  { value: 1080, label: "1080p (recomendado)" },
  { value: 1440, label: "1440p" },
  { value: 2160, label: "4K" },
  { value: 0, label: "Melhor disponível" },
];
const BROWSERS: { value: YoutubeBrowser; label: string; platforms: string[] }[] = [
  { value: "firefox", label: "Firefox", platforms: ["win", "mac", "linux"] },
  { value: "safari", label: "Safari", platforms: ["mac"] },
  { value: "chrome", label: "Chrome", platforms: ["win", "mac", "linux"] },
  { value: "edge", label: "Edge", platforms: ["win", "mac"] },
  { value: "brave", label: "Brave", platforms: ["win", "mac", "linux"] },
];
const CUT_STAGES: Record<CutsProgressEvent["stage"], string> = {
  setup: "Baixando o transcritor (só na primeira vez)…",
  audio: "Separando o áudio do vídeo…",
  speech: "Separando a fala do louvor cantado…",
  transcribe: "Transcrevendo só os momentos de fala (pode levar alguns minutos)…",
  suggest: "Escolhendo os melhores trechos…",
};
/** "Já é um corte": as etapas dizem o que acontece de verdade (não separa canto, não escolhe trechos). */
const TRANSCRIBE_STAGES: Partial<Record<CutsProgressEvent["stage"], string>> = {
  speech: "Medindo as pausas e o volume da fala…",
  transcribe: "Transcrevendo o vídeo (pode levar alguns minutos)…",
};

function cutStageText(ev: CutsProgressEvent | null, goal: Goal = "cortes"): string {
  if (!ev) return goal === "legendar" ? "Preparando a transcrição…" : "Preparando os cortes…";
  const base = (goal === "legendar" ? TRANSCRIBE_STAGES[ev.stage] : undefined) ?? CUT_STAGES[ev.stage];
  return typeof ev.percent === "number" && ev.percent > 0 ? `${base} ${ev.percent}%` : base;
}

function transcriptionHint(mode: CutsTranscription, status: WhisperStatus | null): string {
  if (status && !status.supported) return "A transcrição no computador ainda não está disponível neste sistema: será feita na nuvem.";
  if (mode === "cloud") return "O áudio da fala vai para o Groq com a sua chave (Configurações › Chaves de IA) — rápido, usa a cota da sua conta.";
  if (status && !status.installed) return `Na primeira vez o Ressoa baixa o transcritor (cerca de ${status.downloadMB} MB). Depois funciona sem enviar o áudio e sem gastar cota de IA — pode levar mais tempo que a nuvem.`;
  return "Transcreve no seu computador, sem enviar o áudio e sem gastar cota de IA — pode levar mais tempo que a nuvem.";
}

const MIN_CUTS = 1;
const MAX_CUTS = 20;

/** "cortes" = a IA escolhe os trechos; "legendar" = o vídeo já é um corte: só transcreve para legenda e edição. */
type Goal = "cortes" | "legendar";

type Prefs = Pick<YoutubeDownloadRequest, "maxHeight" | "cookiesMode"> & {
  browser: YoutubeBrowser;
  cutsEnabled: boolean;
  goal: Goal;
  videoType: VideoType;
  count: number;
  transcription: CutsTranscription;
};
const DEFAULT_PREFS: Prefs = { maxHeight: 1080, cookiesMode: "none", browser: "firefox", cutsEnabled: true, goal: "cortes", videoType: "culto", count: 5, transcription: "local" };

const platform = /Windows/i.test(navigator.userAgent) ? "win" : /Mac/i.test(navigator.userAgent) ? "mac" : "linux";

const clampCount = (n: number) => Math.min(MAX_CUTS, Math.max(MIN_CUTS, Math.round(n)));

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      maxHeight: QUALITIES.some((q) => q.value === saved.maxHeight) ? saved.maxHeight! : DEFAULT_PREFS.maxHeight,
      cookiesMode: saved.cookiesMode === "browser" ? "browser" : "none",
      browser: BROWSERS.some((b) => b.value === saved.browser) ? saved.browser! : DEFAULT_PREFS.browser,
      cutsEnabled: typeof saved.cutsEnabled === "boolean" ? saved.cutsEnabled : DEFAULT_PREFS.cutsEnabled,
      goal: saved.goal === "legendar" ? "legendar" : "cortes",
      videoType: (VIDEO_TYPES as readonly string[]).includes(saved.videoType as string) ? saved.videoType! : DEFAULT_PREFS.videoType,
      count: Number.isFinite(saved.count) ? clampCount(saved.count!) : DEFAULT_PREFS.count,
      transcription: saved.transcription === "cloud" ? "cloud" : "local",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function fmtBytes(n: number | null) {
  if (n === null || !Number.isFinite(n)) return "?";
  return n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`;
}

function fmtClock(sec: number | null) {
  if (sec === null || !Number.isFinite(sec)) return "--:--";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function downloadText(ev: YoutubeProgressEvent | null): string {
  if (!ev) return "Preparando o download…";
  if (ev.type === "stage") return "Juntando vídeo e áudio…";
  const speed = ev.speed !== null ? ` · ${fmtBytes(ev.speed)}/s` : "";
  return `Baixando · parte ${ev.part} · ${ev.percent ?? 0}% de ${fmtBytes(ev.total)}${speed} · faltam ${fmtClock(ev.eta)}`;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Sem nenhum sinal de vida por mais que isto, a tela avisa (e lembra que dá para cancelar). */
const QUIET_MS = 45_000;
/** Trabalho que começou antes (outra tela ou antes de recarregar) e ainda roda no processo principal. */
const ORPHAN_KIND: Record<CutsJobStatus["kind"], string> = {
  cortes: "Uma geração de cortes começou antes e ainda está rodando",
  transcricao: "Uma transcrição começou antes e ainda está rodando",
  mais: "Uma busca por mais cortes começou antes e ainda está rodando",
};

function fmtElapsed(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type VideoSource = "youtube" | "file" | "project";

/** Vídeo pronto para cortar: arquivo autorizado pelo editor + metadados. */
export interface CutsSource {
  filepath: string;
  title: string;
  duration: number;
  /** Já importado (vídeo do computador/projeto); se ausente, a tela importa o arquivo baixado. */
  asset?: MediaAsset;
}

/** Transcrição pronta de um vídeo que já é um corte. */
export interface TranscribedVideo {
  language: string | null;
  words: { word: string; start: number; end: number }[];
  speech: { start: number; end: number }[];
  silences: { start: number; end: number }[];
}

export default function YoutubeDialog({ onClose, onDownloaded, onCutsReady, onTranscribed, confirmNewProject, projectVideos, importVideo, embedded }: {
  onClose: () => void;
  /** Desenha como painel fixo (etapa do trilho) em vez de janela. */
  embedded?: boolean;
  /** Só baixar: recebe o arquivo para importar no projeto atual. */
  onDownloaded: (result: YoutubeDownloadResult) => Promise<void>;
  /** Cortes prontos: monta e abre o projeto novo (1 timeline por corte). */
  onCutsReady: (input: { source: CutsSource; cuts: CutsResult; videoType: VideoType; requested: number }) => Promise<void>;
  /** "Já é um corte": transcrição pronta — monta o projeto 9:16 com o vídeo inteiro e vai para a Legenda. */
  onTranscribed: (input: { source: CutsSource; transcript: TranscribedVideo }) => Promise<void>;
  /** Pergunta se pode trocar o projeto aberto (alterações não salvas). */
  confirmNewProject: () => boolean;
  /** Vídeos já na biblioteca do projeto aberto (ex.: baixados em outro momento). */
  projectVideos: MediaAsset[];
  /** Abre o diálogo de arquivos do editor e devolve o vídeo escolhido (já autorizado). */
  importVideo: () => Promise<MediaAsset | null>;
}) {
  const api = window.ressoaAPI;
  const [url, setUrl] = useState("");
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [source, setSource] = useState<VideoSource>("youtube");
  const [projectAssetId, setProjectAssetId] = useState(projectVideos[0]?.id ?? "");
  // O trabalho vive fora da tela: fechar ou trocar de etapa não some com ele (ao voltar, mostra onde está).
  const job = useCutsJob();
  const busy = job.phase !== "idle";
  const [orphan, setOrphan] = useState<CutsJobStatus | null>(null);
  const [orphanCancelling, setOrphanCancelling] = useState(false);
  const [whisper, setWhisper] = useState<WhisperStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!busy && !orphan) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy, orphan]);

  // Nada rodando por esta tela: confere se o processo principal ainda trabalha em algo (ex.: Retranscrever).
  useEffect(() => {
    if (busy || !api) { setOrphan(null); return undefined; }
    let alive = true;
    const check = () => api.cutsStatus().then((status) => {
      if (!alive) return;
      setOrphan(status);
      if (!status) setOrphanCancelling(false);
    }).catch(() => {});
    check();
    const timer = setInterval(check, 2000);
    return () => { alive = false; clearInterval(timer); };
  }, [api, busy]);

  useEffect(() => {
    let alive = true;
    api?.whisperStatus().then((s) => { if (alive) setWhisper(s); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  // Sem versão local neste sistema: usa a nuvem.
  const transcription: CutsTranscription = whisper && !whisper.supported ? "cloud" : prefs.transcription;

  function updatePrefs(patch: Partial<Prefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  }

  // Algo além de só baixar: gerar cortes ou (já é um corte) transcrever para legendar.
  const wantsWork = source !== "youtube" || prefs.cutsEnabled;
  const goal: Goal = prefs.goal;
  const wantsCuts = wantsWork && goal === "cortes";
  const canSubmit = source === "youtube" ? !!url.trim() : source === "project" ? !!projectAssetId : true;

  /** Resolve o vídeo de origem (baixa, escolhe no computador ou pega do projeto). */
  async function resolveSource(): Promise<CutsSource | null> {
    if (source === "project") {
      const asset = projectVideos.find((a) => a.id === projectAssetId);
      if (!asset) throw new Error("Escolha um vídeo da biblioteca do projeto.");
      return { filepath: asset.path, title: asset.name, duration: asset.duration, asset };
    }
    if (source === "file") {
      // Etapa "opening": vídeos longos — o editor lê o arquivo e gera miniatura/forma de onda (pode levar minutos).
      const asset = await importVideo();
      if (!asset) return null; // diálogo cancelado
      return { filepath: asset.path, title: asset.name.replace(/\.[^.]+$/, ""), duration: asset.duration, asset };
    }
    cutsJob.update((j) => jobPhase(j, "download", Date.now()));
    const result = await api!.downloadYoutube({
      url: url.trim(),
      maxHeight: prefs.maxHeight,
      cookiesMode: prefs.cookiesMode,
      browser: prefs.cookiesMode === "browser" ? prefs.browser : undefined,
    });
    if (!prefs.cutsEnabled) {
      await onDownloaded(result);
      return null;
    }
    return { filepath: result.filepath, title: result.title, duration: result.duration ?? 0 };
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // O estado do trabalho é síncrono: um 2º clique antes da tela atualizar não começa outro (evita cortes duplicados).
    if (!api || !canSubmit || cutsJob.get().phase !== "idle" || orphan) return;
    if (wantsWork && !confirmNewProject()) return;
    cutsJob.update(() => jobStarted(goal, Date.now()));
    setNow(Date.now());
    let failure = "";
    try {
      const picked = await resolveSource();
      if (!picked) {
        if (source === "youtube") onClose(); // só baixar: já importou
        return;
      }
      // Cancelou enquanto o vídeo abria: não começa a transcrever nem a gerar.
      if (cutsJob.get().cancelRequested) throw new Error(goal === "legendar" ? "Transcrição cancelada." : "Geração de cortes cancelada.");
      cutsJob.update((j) => jobPhase(j, "cuts", Date.now()));
      if (goal === "legendar") {
        const transcript = await api.transcribeVideo({
          filepath: picked.filepath, title: picked.title, duration: picked.duration, videoType: prefs.videoType, transcription,
        });
        await onTranscribed({ source: picked, transcript }); // ele mesmo leva para a Legenda (não fecha para "Cortes")
        return;
      }
      const count = clampCount(prefs.count);
      const cuts = await api.generateCuts({
        filepath: picked.filepath,
        title: picked.title,
        duration: picked.duration,
        videoType: prefs.videoType,
        count,
        transcription,
      });
      await onCutsReady({ source: picked, cuts, videoType: prefs.videoType, requested: count });
      onClose();
    } catch (err) {
      failure = errorText(err);
    } finally {
      cutsJob.update(() => jobFinished(failure));
    }
  }

  /** Para a etapa atual (o trabalho só termina quando ela de fato parar). Fechar a tela NÃO cancela. */
  const cancel = () => {
    if (orphan && !busy) {
      setOrphanCancelling(true);
      void api?.cancelCuts();
      return;
    }
    const { phase } = cutsJob.get();
    cutsJob.update((j) => (j.phase === "idle" ? j : { ...j, cancelRequested: true }));
    if (phase === "download") void api?.cancelYoutube();
    if (phase === "cuts") void api?.cancelCuts();
  };

  const percent = busy ? jobPercent(job) : orphan?.percent ?? null;
  const indeterminate = percent === null || (job.phase === "download" && job.download?.type === "stage");
  const stageText = job.cancelRequested || orphanCancelling
    ? "Cancelando… (termina o passo atual e para)"
    : !busy && orphan
      ? `${ORPHAN_KIND[orphan.kind]} · ${orphan.stage ? cutStageText({ stage: orphan.stage, percent: orphan.percent ?? undefined }) : "preparando…"}`
      : job.phase === "opening"
        ? "Abrindo o vídeo… (vídeos longos levam alguns minutos para preparar)"
        : job.phase === "cuts" ? cutStageText(job.cutStage, job.goal) : downloadText(job.download);
  const startedAt = busy ? job.startedAt : orphan?.startedAt ?? 0;
  const statusText = startedAt ? `${stageText} · ${fmtElapsed(Math.max(0, now - startedAt))} no total` : stageText;
  const quietFor = busy ? now - job.lastEventAt : 0;
  const quietText = quietFor > QUIET_MS && !job.cancelRequested
    ? `Sem novidade há ${fmtElapsed(quietFor)}. Ler um vídeo longo e a IA escolher os trechos não mostram porcentagem e podem levar alguns minutos; se passar muito disso, cancele e tente de novo.`
    : "";
  const browserOptions = BROWSERS.filter((b) => b.platforms.includes(platform));
  const blockedCookies = platform === "win" && prefs.cookiesMode === "browser" && ["chrome", "edge", "brave"].includes(prefs.browser);

  return (
    <RessoaSurface embedded={embedded} label="Vídeo e cortes" className="ressoa-yt" busy={busy} onClose={onClose}>
        <header>
          <h2>Vídeo: cortes automáticos ou só legenda</h2>
          <button aria-label="Fechar (o trabalho continua)" onClick={onClose}><X size={18} /></button>
        </header>
        <form className="modal-body ressoa-yt__body" onSubmit={handleSubmit}>
          <div className="ressoa-yt__types ressoa-yt__sources" role="radiogroup" aria-label="Origem do vídeo">
            {([["youtube", "Link do YouTube"], ["file", "Vídeo do computador"], ["project", "Vídeo do projeto"]] as const).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={source === value} className={source === value ? "active" : ""} disabled={busy} onClick={() => setSource(value)}>
                {label}
              </button>
            ))}
          </div>

          {source === "youtube" && (
            <label className="ressoa-yt__field">
              <span>Link do vídeo</span>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                autoFocus
              />
            </label>
          )}
          {source === "file" && (
            <p className="ressoa-yt__hint">Ao continuar, escolha o vídeo no seu computador (pode ser um baixado antes, gravado ou exportado de outro programa).</p>
          )}
          {source === "project" && (projectVideos.length ? (
            <label className="ressoa-yt__field">
              <span>Vídeo da biblioteca do projeto</span>
              <select value={projectAssetId} disabled={busy} onChange={(e) => setProjectAssetId(e.target.value)}>
                {projectVideos.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          ) : (
            <p className="ressoa-yt__hint">O projeto aberto ainda não tem vídeos. Importe um vídeo ou use "Vídeo do computador".</p>
          ))}

          <fieldset className="ressoa-yt__cuts" disabled={busy}>
            {source === "youtube" && (
              <label className="ressoa-yt__toggle">
                <input type="checkbox" checked={prefs.cutsEnabled} onChange={(e) => updatePrefs({ cutsEnabled: e.target.checked })} />
                <span>Depois de baixar: cortes ou legenda (sem isso, só baixa e importa)</span>
              </label>
            )}
            {wantsWork && (
              <div className="ressoa-yt__types" role="radiogroup" aria-label="O que fazer com o vídeo">
                <button type="button" role="radio" aria-checked={goal === "cortes"} className={goal === "cortes" ? "active" : ""} onClick={() => updatePrefs({ goal: "cortes" })}>
                  Gerar cortes
                </button>
                <button type="button" role="radio" aria-checked={goal === "legendar"} className={goal === "legendar" ? "active" : ""} onClick={() => updatePrefs({ goal: "legendar" })}>
                  Já é um corte: só legenda e edição
                </button>
              </div>
            )}
            {wantsCuts && (
              <>
                <div className="ressoa-yt__types" role="radiogroup" aria-label="Tipo do vídeo">
                  {VIDEO_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={prefs.videoType === type}
                      className={prefs.videoType === type ? "active" : ""}
                      onClick={() => updatePrefs({ videoType: type })}
                    >
                      {VIDEO_TYPE_LABELS[type]}
                    </button>
                  ))}
                </div>
                <label className="ressoa-yt__field ressoa-yt__count">
                  <span>Quantidade de cortes</span>
                  <input
                    type="number"
                    min={MIN_CUTS}
                    max={MAX_CUTS}
                    value={prefs.count}
                    onChange={(e) => updatePrefs({ count: clampCount(Number(e.target.value) || MIN_CUTS) })}
                  />
                </label>
                <div className="ressoa-yt__field">
                  <span>Transcrição</span>
                  <div className="ressoa-yt__types" role="radiogroup" aria-label="Onde transcrever">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={transcription === "local"}
                      className={transcription === "local" ? "active" : ""}
                      disabled={busy || (whisper !== null && !whisper.supported)}
                      onClick={() => updatePrefs({ transcription: "local" })}
                    >
                      No computador (grátis)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={transcription === "cloud"}
                      className={transcription === "cloud" ? "active" : ""}
                      disabled={busy}
                      onClick={() => updatePrefs({ transcription: "cloud" })}
                    >
                      Na nuvem (mais rápido)
                    </button>
                  </div>
                </div>
                <p className="ressoa-yt__hint">{transcriptionHint(transcription, whisper)}</p>
                <p className="ressoa-yt__hint">Cria um projeto novo com um timeline por corte (35 s a 1 min, sem trechos de música) e mais um timeline com o vídeo completo já legendado, para cortes manuais. A escolha dos trechos usa a IA com as suas chaves (precisa de internet).</p>
              </>
            )}
            {wantsWork && goal === "legendar" && (
              <>
                <div className="ressoa-yt__field">
                  <span>Transcrição</span>
                  <div className="ressoa-yt__types" role="radiogroup" aria-label="Onde transcrever">
                    <button type="button" role="radio" aria-checked={transcription === "local"} className={transcription === "local" ? "active" : ""}
                      disabled={busy || (whisper !== null && !whisper.supported)} onClick={() => updatePrefs({ transcription: "local" })}>
                      No computador (grátis)
                    </button>
                    <button type="button" role="radio" aria-checked={transcription === "cloud"} className={transcription === "cloud" ? "active" : ""}
                      disabled={busy} onClick={() => updatePrefs({ transcription: "cloud" })}>
                      Na nuvem (mais rápido)
                    </button>
                  </div>
                </div>
                <p className="ressoa-yt__hint">{transcriptionHint(transcription, whisper)}</p>
                <p className="ressoa-yt__hint">Para um vídeo que já está cortado: transcreve o vídeo inteiro (sem escolher trechos) e cria um projeto 9:16 com ele e a legenda simples. Depois é só escolher o estilo na Legenda e os efeitos na Edição.</p>
              </>
            )}
          </fieldset>

          {source === "youtube" && <div className="ressoa-yt__row">
            <label className="ressoa-yt__field">
              <span>Qualidade máxima</span>
              <select value={prefs.maxHeight} disabled={busy} onChange={(e) => updatePrefs({ maxHeight: Number(e.target.value) as Prefs["maxHeight"] })}>
                {QUALITIES.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
              </select>
            </label>
            <label className="ressoa-yt__field">
              <span>Sessão do YouTube</span>
              <select
                value={prefs.cookiesMode === "browser" ? prefs.browser : "none"}
                disabled={busy}
                onChange={(e) => (e.target.value === "none"
                  ? updatePrefs({ cookiesMode: "none" })
                  : updatePrefs({ cookiesMode: "browser", browser: e.target.value as YoutubeBrowser }))}
              >
                <option value="none">Sem cookies</option>
                {browserOptions.map((b) => <option key={b.value} value={b.value}>Cookies do {b.label}</option>)}
              </select>
            </label>
          </div>}
          {source === "youtube" && blockedCookies && (
            <p className="ressoa-yt__hint">No Windows, o Chrome, o Edge e o Brave não deixam outros programas lerem os cookies. Use o Firefox logado no YouTube.</p>
          )}

          {(busy || orphan) && (
            <div className="ressoa-yt__progress" aria-live="polite">
              <div className="ressoa-yt__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : percent ?? undefined}>
                <div
                  className={`ressoa-yt__fill${indeterminate ? " ressoa-yt__fill--indeterminate" : ""}`}
                  style={!indeterminate && percent !== null ? { transform: `scaleX(${percent / 100})` } : undefined}
                />
              </div>
              <p>{statusText}</p>
              {quietText && <p className="ressoa-yt__quiet">{quietText}</p>}
              {busy && !job.cancelRequested && <p className="ressoa-yt__hint">Pode fechar esta tela ou ir para outra etapa: o trabalho continua e aparece aqui quando você voltar.</p>}
            </div>
          )}
          {!busy && !orphan && job.error && <p className="ressoa-yt__error" role="alert">{job.error}</p>}

          <footer className="ressoa-yt__footer">
            {busy || orphan ? (
              <>
                <button type="button" onClick={cancel} disabled={job.cancelRequested || orphanCancelling}>Cancelar</button>
                <button type="button" className="primary" onClick={onClose}>Continuar em segundo plano</button>
              </>
            ) : (
              <>
                <button type="button" onClick={onClose}>Fechar</button>
                <button type="submit" className="primary" disabled={!canSubmit}>
                  {goal === "legendar" && wantsWork
                    ? source === "file" ? "Escolher vídeo e transcrever" : source === "project" ? "Transcrever" : "Baixar e transcrever"
                    : source === "file" ? "Escolher vídeo e gerar cortes"
                      : source === "project" ? "Gerar cortes"
                        : prefs.cutsEnabled ? "Baixar e gerar cortes" : "Baixar e importar"}
                </button>
              </>
            )}
          </footer>
        </form>
    </RessoaSurface>
  );
}
