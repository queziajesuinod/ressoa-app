import { useMemo, useRef, useState } from "react";
import { FolderOpen, Upload } from "lucide-react";
import { cutsToPublish, type CutCard } from "./cuts";

// RESSOA: "Publicar" — exporta de uma vez os cortes aprovados (9:16), um arquivo por corte, numa
// pasta escolhida. Publicação direta no YouTube/Instagram vem depois.

export type PublishQuality = "standard" | "high";
export interface PublishProgress { id: string; status: "esperando" | "exportando" | "pronto" | "erro"; progress: number; message?: string }

type Props = {
  cards: CutCard[];
  onPublish: (ids: string[], quality: PublishQuality, onProgress: (p: PublishProgress) => void, loudness: boolean) => Promise<{ folder: string } | null>;
  onCancel: () => void;
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function PublishPanel({ cards, onPublish, onCancel }: Props) {
  const initial = useMemo(() => new Set(cutsToPublish(cards).map((c) => c.id)), [cards]);
  const [picked, setPicked] = useState<Set<string>>(initial);
  const [quality, setQuality] = useState<PublishQuality>("high");
  const [loudness, setLoudness] = useState(true);
  const [progress, setProgress] = useState<Record<string, PublishProgress>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const cuts = cards.filter((c) => !c.isFull);

  async function publish() {
    if (running.current) return;
    const ids = cuts.filter((c) => picked.has(c.id)).map((c) => c.id);
    if (!ids.length) { setMessage("Escolha ao menos um corte."); return; }
    running.current = true;
    setBusy(true);
    setMessage("");
    setProgress(Object.fromEntries(ids.map((id) => [id, { id, status: "esperando", progress: 0 }])));
    try {
      const result = await onPublish(ids, quality, (p) => setProgress((all) => ({ ...all, [p.id]: p })), loudness);
      setMessage(result ? `Pronto: ${ids.length} vídeo(s) em ${result.folder}` : "Publicação cancelada.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="ressoa-panel ressoa-publish" aria-label="Publicar">
      <header><h2>Publicar</h2></header>
      <p className="ressoa-yt__hint">Exporta cada corte marcado como um vídeo 9:16 (1080×1920) numa pasta. Vão os aprovados; sem nenhum aprovado, vão todos que não foram descartados.</p>
      {!cuts.length && <p className="ressoa-yt__hint">Nenhum corte neste projeto.</p>}
      <ul className="ressoa-publish__list">
        {cuts.map((c) => {
          const p = progress[c.id];
          return (
            <li key={c.id} className={c.status === "descartado" ? "is-discarded" : ""}>
              <label>
                <input type="checkbox" checked={picked.has(c.id)} disabled={busy}
                  onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} />
                <span>{c.title}</span>
                <small>{mmss(c.duration)}{c.status === "aprovado" ? " · aprovado" : c.status === "descartado" ? " · descartado" : ""}</small>
              </label>
              {p && (
                <div className="ressoa-publish__state" role="status">
                  {p.status === "exportando" && <progress max={1} value={p.progress} aria-label={`Exportando ${c.title}`} />}
                  <span>{p.status === "esperando" ? "na fila" : p.status === "exportando" ? `${Math.round(p.progress * 100)}%` : p.status === "pronto" ? "pronto" : `erro: ${p.message ?? ""}`}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <label className="ressoa-yt__field">
        <span>Qualidade</span>
        <select value={quality} disabled={busy} onChange={(e) => setQuality(e.target.value as PublishQuality)}>
          <option value="high">Alta (recomendado para Reels)</option>
          <option value="standard">Padrão (arquivo menor)</option>
        </select>
      </label>
      <label className="ressoa-pub__loud">
        <input type="checkbox" checked={loudness} disabled={busy} onChange={(e) => setLoudness(e.target.checked)} />
        Volume padrão das redes (−14 LUFS): todos os cortes saem com o mesmo volume, sem estourar
      </label>
      {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
      <footer className="ressoa-yt__footer">
        {busy && <button type="button" onClick={onCancel}>Cancelar</button>}
        <button type="button" className="primary" disabled={busy || !cuts.length} onClick={() => void publish()}>
          {busy ? "Exportando…" : <><FolderOpen size={14} /> Escolher pasta e exportar</>}
        </button>
      </footer>
      <p className="ressoa-yt__hint"><Upload size={12} aria-hidden="true" /> Publicação direta no YouTube e Instagram: próxima etapa.</p>
    </section>
  );
}
