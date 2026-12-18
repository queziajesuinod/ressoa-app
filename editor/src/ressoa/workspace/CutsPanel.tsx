import { Check, Plus, Sparkles, X } from "lucide-react";
import type { CutCard, CutStatus } from "./cuts";

// RESSOA: galeria dos cortes do projeto. Clicar abre o corte no player; clicar 2 vezes abre também a aba dele
// na linha do tempo (se tinha sido fechada); aprovar/descartar decide o que vai para "Publicar".

type Props = {
  cards: CutCard[];
  onOpen: (id: string) => void;
  /** Clique duplo: abre e põe a aba de volta na linha do tempo. */
  onReopen?: (id: string) => void;
  onStatus: (id: string, status: CutStatus) => void;
  onMoreCuts: () => void;
  onNewVideo: () => void;
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const LABEL: Record<CutStatus, string> = { revisar: "revisar", aprovado: "aprovado", descartado: "descartado" };

export function CutsPanel({ cards, onOpen, onReopen, onStatus, onMoreCuts, onNewVideo }: Props) {
  const cuts = cards.filter((c) => !c.isFull);
  const full = cards.find((c) => c.isFull);
  const approved = cuts.filter((c) => c.status === "aprovado").length;
  return (
    <section className="ressoa-panel ressoa-cuts" aria-label="Cortes">
      <header>
        <h2>Cortes</h2>
        <button type="button" onClick={onMoreCuts} title="Outros trechos do vídeo, sem repetir os já sugeridos"><Sparkles size={14} /> Mais cortes</button>
      </header>
      {!cuts.length ? (
        <div className="ressoa-cuts__empty">
          <p>Este projeto ainda não tem cortes.</p>
          <button type="button" className="primary" onClick={onNewVideo}><Plus size={14} /> Gerar cortes de um vídeo</button>
        </div>
      ) : (
        <>
          <p className="ressoa-yt__hint">{approved} de {cuts.length} aprovado(s). Clique num corte para abrir (2 cliques trazem a aba dele de volta para a linha do tempo); aprove os que vão para publicação.</p>
          <ul className="ressoa-cuts__grid">
            {cuts.map((c) => (
              <li key={c.id} className={`ressoa-cut is-${c.status}${c.active ? " is-active" : ""}`}>
                <button type="button" className="ressoa-cut__open" onClick={() => onOpen(c.id)} onDoubleClick={() => onReopen?.(c.id)} aria-current={c.active ? "true" : undefined}>
                  <span className="ressoa-cut__frame" aria-hidden="true"><span>{c.preview || "…"}</span></span>
                  <strong>{c.title}</strong>
                  <small>{mmss(c.duration)} · {LABEL[c.status]}</small>
                </button>
                <div className="ressoa-cut__actions">
                  <button type="button" aria-pressed={c.status === "aprovado"} title="Aprovar para publicação"
                    onClick={() => onStatus(c.id, c.status === "aprovado" ? "revisar" : "aprovado")}><Check size={14} /> Aprovar</button>
                  <button type="button" aria-pressed={c.status === "descartado"} title="Descartar (não publicar)"
                    onClick={() => onStatus(c.id, c.status === "descartado" ? "revisar" : "descartado")}><X size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {full && (
        <button type="button" className={`ressoa-cuts__full${full.active ? " is-active" : ""}`} onClick={() => onOpen(full.id)} onDoubleClick={() => onReopen?.(full.id)}>
          Vídeo completo — corte manual <small>{mmss(full.duration)}</small>
        </button>
      )}
    </section>
  );
}
