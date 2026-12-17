import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { RessoaLicenseState } from "./types";
import "./ressoa.css";
import { preloadCaptionFonts } from "./captions/textFont";
import { loadComputerFonts } from "./captions/userFonts";

void preloadCaptionFonts(); // RESSOA (Fase 5): fontes da legenda prontas para o preview
void loadComputerFonts(); // RESSOA: fontes adicionadas pela pessoa registradas para o preview

// RESSOA: o editor só monta depois da 1ª ativação. Se a licença cair com o app aberto
// (token bloqueado, vencida sem internet), a tela de ativação cobre o editor sem desmontá-lo:
// nada do que está aberto se perde, e o processo principal já recusa os canais do editor.

const DEFAULT_MESSAGE = "Ative o Ressoa com o token de acesso recebido por e-mail.";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ActivationScreen({ state, overlay }: { state: RessoaLicenseState; overlay: boolean }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const checking = state.status === "checking";
  const misconfigured = state.status === "misconfigured";
  const message = state.status === "inactive" || state.status === "misconfigured" ? state.message : DEFAULT_MESSAGE;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const value = token.trim();
    if (!value || !window.ressoaAPI) return;
    setBusy(true);
    setError("");
    try {
      await window.ressoaAPI.activateLicense(value);
      setToken("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`ressoa-gate${overlay ? " ressoa-gate--overlay" : ""}`} role="dialog" aria-modal="true" aria-labelledby="ressoa-gate-title">
      <div className="ressoa-gate__card">
        <h1 id="ressoa-gate-title">{checking ? "Ressoa" : "Ativar Ressoa"}</h1>
        {checking ? (
          <p className="ressoa-gate__message">Verificando a licença…</p>
        ) : (
          <>
            <p className="ressoa-gate__message">{message}</p>
            <form className="ressoa-gate__form" onSubmit={handleSubmit}>
              <label htmlFor="ressoa-token" className="ressoa-sr-only">Token de acesso</label>
              <input
                id="ressoa-token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="RSSA-XXXX-XXXX-XXXX-XXXX"
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
                disabled={busy || misconfigured}
                autoFocus
              />
              <button type="submit" className="primary" disabled={busy || misconfigured || !token.trim()}>
                {busy ? "Ativando…" : "Ativar"}
              </button>
            </form>
            {error && <p className="ressoa-gate__error" role="alert">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}

export default function RessoaGate({ children }: { children: ReactNode }) {
  const api = window.ressoaAPI;
  const [state, setState] = useState<RessoaLicenseState>({ status: "checking" });
  const [unlocked, setUnlocked] = useState(!api); // sem ponte (navegador/dev) o editor abre direto

  useEffect(() => {
    if (!api) return undefined;
    const unsubscribe = api.onLicenseChange(setState);
    api.licenseStatus().then(setState).catch((err) => setState({ status: "inactive", message: errorText(err) }));
    return unsubscribe;
  }, [api]);

  useEffect(() => {
    if (state.status === "active") setUnlocked(true);
  }, [state.status]);

  const showActivation = !!api && state.status !== "active";
  return (
    <>
      {unlocked && children}
      {showActivation && <ActivationScreen state={state} overlay={unlocked} />}
    </>
  );
}
