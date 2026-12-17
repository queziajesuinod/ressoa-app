import { useRef, useState } from "react";
import { X } from "lucide-react";

// RESSOA: "Mais cortes" — pede à IA outros trechos do mesmo vídeo, sem repetir os já sugeridos.

const MIN_CUTS = 1;
const MAX_CUTS = 20;
const clamp = (n: number) => Math.min(MAX_CUTS, Math.max(MIN_CUTS, Math.round(n) || MIN_CUTS));

type Props = {
  videoName: string;
  defaultCount: number;
  onClose: () => void;
  onCancel: () => void;
  onRun: (count: number) => Promise<void>;
};

export function MoreCutsDialog({ videoName, defaultCount, onClose, onCancel, onRun }: Props) {
  const [count, setCount] = useState(() => clamp(defaultCount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);

  async function run() {
    if (running.current) return; // clique duplo não pede duas vezes
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await onRun(count);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const close = () => {
    if (busy) onCancel();
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <section role="dialog" aria-modal="true" aria-label="Mais cortes" className="modal ressoa-yt">
        <header>
          <h2>Mais cortes</h2>
          <button aria-label="Fechar" onClick={close}><X size={18} /></button>
        </header>
        <form className="modal-body ressoa-yt__body" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <p className="ressoa-yt__hint">
            Pede à IA <strong>outros</strong> trechos de “{videoName}”, sem repetir nenhum que ela já sugeriu
            (nem os que você apagou). Usa a transcrição guardada: não transcreve de novo.
          </p>
          <label className="ressoa-yt__field ressoa-yt__count">
            <span>Quantos cortes novos</span>
            <input
              type="number"
              min={MIN_CUTS}
              max={MAX_CUTS}
              value={count}
              disabled={busy}
              onChange={(e) => setCount(clamp(Number(e.target.value)))}
            />
          </label>
          <p className="ressoa-yt__hint">Os novos entram como abas “Corte N” antes do vídeo completo. É um teto: se o vídeo não tiver mais trechos bons, vêm menos.</p>
          {busy && (
            <div className="ressoa-yt__progress" aria-live="polite">
              <div className="ressoa-yt__bar"><div className="ressoa-yt__fill ressoa-yt__fill--indeterminate" /></div>
              <p>Procurando outros trechos (sem repetir os já sugeridos)…</p>
            </div>
          )}
          {error && <p className="ressoa-yt__error" role="alert">{error}</p>}
          <footer className="ressoa-yt__footer">
            <button type="button" onClick={close}>{busy ? "Cancelar" : "Fechar"}</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? "Trabalhando…" : "Gerar mais cortes"}</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
