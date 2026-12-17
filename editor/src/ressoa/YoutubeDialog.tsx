import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { YoutubeBrowser, YoutubeDownloadRequest, YoutubeDownloadResult, YoutubeProgressEvent } from "./types";

// RESSOA: baixar vídeo do YouTube no computador (IP de casa) e colocar na biblioteca do projeto.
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

type Prefs = Pick<YoutubeDownloadRequest, "maxHeight" | "cookiesMode"> & { browser: YoutubeBrowser };
const DEFAULT_PREFS: Prefs = { maxHeight: 1080, cookiesMode: "none", browser: "firefox" };

const platform = /Windows/i.test(navigator.userAgent) ? "win" : /Mac/i.test(navigator.userAgent) ? "mac" : "linux";

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      maxHeight: QUALITIES.some((q) => q.value === saved.maxHeight) ? saved.maxHeight! : DEFAULT_PREFS.maxHeight,
      cookiesMode: saved.cookiesMode === "browser" ? "browser" : "none",
      browser: BROWSERS.some((b) => b.value === saved.browser) ? saved.browser! : DEFAULT_PREFS.browser,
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

function progressText(ev: YoutubeProgressEvent | null): string {
  if (!ev) return "Preparando…";
  if (ev.type === "stage") return "Juntando vídeo e áudio…";
  const speed = ev.speed !== null ? ` · ${fmtBytes(ev.speed)}/s` : "";
  return `Parte ${ev.part} · ${ev.percent ?? 0}% de ${fmtBytes(ev.total)}${speed} · faltam ${fmtClock(ev.eta)}`;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default function YoutubeDialog({ onClose, onDownloaded }: {
  onClose: () => void;
  /** Recebe o arquivo baixado para importar no projeto. */
  onDownloaded: (result: YoutubeDownloadResult) => Promise<void>;
}) {
  const api = window.ressoaAPI;
  const [url, setUrl] = useState("");
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<YoutubeProgressEvent | null>(null);
  const [error, setError] = useState("");

  useEffect(() => api?.onYoutubeProgress(setProgress), [api]);

  function updatePrefs(patch: Partial<Prefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!api || !url.trim() || busy) return;
    setBusy(true);
    setError("");
    setProgress(null);
    try {
      const result = await api.downloadYoutube({
        url: url.trim(),
        maxHeight: prefs.maxHeight,
        cookiesMode: prefs.cookiesMode,
        browser: prefs.cookiesMode === "browser" ? prefs.browser : undefined,
      });
      await onDownloaded(result);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const close = () => {
    if (busy) void api?.cancelYoutube();
    onClose();
  };

  const percent = progress?.type === "progress" ? progress.percent ?? 0 : null;
  const merging = progress?.type === "stage";
  const browserOptions = BROWSERS.filter((b) => b.platforms.includes(platform));
  const blockedCookies = platform === "win" && prefs.cookiesMode === "browser" && ["chrome", "edge", "brave"].includes(prefs.browser);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <section role="dialog" aria-modal="true" aria-label="Baixar do YouTube" className="modal ressoa-yt">
        <header>
          <h2>Baixar do YouTube</h2>
          <button aria-label="Fechar" onClick={close}><X size={18} /></button>
        </header>
        <form className="modal-body ressoa-yt__body" onSubmit={handleSubmit}>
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
          <div className="ressoa-yt__row">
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
          </div>
          <p className="ressoa-yt__hint">
            {blockedCookies
              ? "No Windows, o Chrome, o Edge e o Brave não deixam outros programas lerem os cookies. Use o Firefox logado no YouTube."
              : "Sem cookies funciona para a maioria dos vídeos. Se o YouTube pedir confirmação de que você não é um robô, use os cookies do navegador onde está logado."}
          </p>

          {busy && (
            <div className="ressoa-yt__progress" aria-live="polite">
              <div className="ressoa-yt__bar">
                <div
                  className={`ressoa-yt__fill${percent === null || merging ? " ressoa-yt__fill--indeterminate" : ""}`}
                  style={percent !== null && !merging ? { transform: `scaleX(${percent / 100})` } : undefined}
                />
              </div>
              <p>{progressText(progress)}</p>
            </div>
          )}
          {error && <p className="ressoa-yt__error" role="alert">{error}</p>}

          <footer className="ressoa-yt__footer">
            <button type="button" onClick={close}>{busy ? "Cancelar download" : "Fechar"}</button>
            <button type="submit" className="primary" disabled={busy || !url.trim()}>{busy ? "Baixando…" : "Baixar e importar"}</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
