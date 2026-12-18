import { KeyRound } from "lucide-react";
import { useEffect, useState } from "react";

// RESSOA (modo local): as chaves de IA da pessoa. Ficam só neste computador, criptografadas; a tela só vê o fim
// de cada uma. Com elas o app escolhe os cortes, estuda edições e transcreve na nuvem sem servidor do Ressoa.

type KeyName = "GEMINI_API_KEY" | "ANTHROPIC_API_KEY" | "GROQ_API_KEY";

const KEYS: { name: KeyName; label: string; use: string; where: string; url: string }[] = [
  {
    name: "GEMINI_API_KEY", label: "Gemini (Google)",
    use: "Assiste os vídeos no Estudar edição e escolhe cortes. A mais importante.",
    where: "Google AI Studio → Get API key → Create API key.", url: "aistudio.google.com/apikey",
  },
  {
    name: "ANTHROPIC_API_KEY", label: "Claude (Anthropic)",
    use: "Reserva: entra quando o Gemini cai ou demora.",
    where: "Console da Anthropic → API Keys → Create Key.", url: "console.anthropic.com/settings/keys",
  },
  {
    name: "GROQ_API_KEY", label: "Groq",
    use: "Transcrição \"na nuvem\" (rápida) e a primeira tentativa na escolha de cortes.",
    where: "Console do Groq → API Keys → Create API Key.", url: "console.groq.com/keys",
  },
];

const clean = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

export function AiKeysPanel() {
  const api = window.ressoaAPI;
  const [saved, setSaved] = useState<Record<KeyName, string> | null>(null);
  const [draft, setDraft] = useState<Partial<Record<KeyName, string>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api?.aiKeysGet().then(setSaved).catch((err) => setMessage(clean(err)));
  }, [api]);

  if (!api) return null;

  async function save(patch: Partial<Record<KeyName, string>>, done: string) {
    setBusy(true);
    setMessage("");
    try {
      setSaved(await api!.aiKeysSet(patch));
      setDraft({});
      setMessage(done);
    } catch (err) {
      setMessage(clean(err));
    } finally {
      setBusy(false);
    }
  }

  const typed = Object.fromEntries(Object.entries(draft).filter(([, v]) => v && v.trim())) as Partial<Record<KeyName, string>>;

  return (
    <section className="ressoa-ai-keys" aria-label="Chaves de IA">
      <h3><KeyRound size={15} aria-hidden="true" /> Chaves de IA</h3>
      <p className="muted small">
        O Ressoa usa a IA com as <strong>suas</strong> chaves. Elas ficam só neste computador, guardadas de forma
        criptografada, e vão direto para cada serviço (Google, Anthropic, Groq). Basta uma; com as três o app tem reserva.
      </p>
      {KEYS.map((k) => (
        <label key={k.name} className="ressoa-ai-keys__row">
          <span className="ressoa-ai-keys__name">
            <strong>{k.label}</strong>
            {saved?.[k.name] ? <em className="ressoa-ai-keys__ok">guardada {saved[k.name]}</em> : <em className="ressoa-ai-keys__missing">não colocada</em>}
          </span>
          <small className="muted">{k.use} Onde pegar: {k.where} ({k.url})</small>
          <span className="ressoa-ai-keys__input">
            <input
              type="password" autoComplete="off" spellCheck={false} disabled={busy}
              placeholder={saved?.[k.name] ? "Colar uma chave nova para trocar" : "Colar a chave aqui"}
              value={draft[k.name] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [k.name]: e.target.value }))}
              aria-label={`Chave ${k.label}`}
            />
            {saved?.[k.name] && (
              <button type="button" disabled={busy} onClick={() => void save({ [k.name]: "" }, `Chave ${k.label} apagada deste computador.`)}>Apagar</button>
            )}
          </span>
        </label>
      ))}
      <div className="ressoa-ai-keys__actions">
        <button type="button" className="primary" disabled={busy || !Object.keys(typed).length} onClick={() => void save(typed, "Chaves guardadas neste computador.")}>
          {busy ? "Guardando…" : "Guardar chaves"}
        </button>
        {message && <span className="muted small" role="status">{message}</span>}
      </div>
    </section>
  );
}
