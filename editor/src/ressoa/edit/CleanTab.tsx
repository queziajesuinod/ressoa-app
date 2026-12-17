import { Scissors } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { DEFAULT_CLEAN, type CleanOptions, type CleanPace, type Removal, type RemovalKind } from "../cuts/cleanSpeech";

// RESSOA (Fase 8): aba "Limpeza" da Edição — para reflexão, aula, tutorial: tira os respiros, as
// muletas, as repetições e as frases refeitas. Mostra a lista do que vai sair (dá para desmarcar)
// antes de cortar; depois a legenda é refeita alinhada.

export interface CleanAnalysis {
  removals: Removal[];
  /** Segundos do corte aberto antes e depois da limpeza (com o que está marcado). */
  before: number;
  after: number;
}

type Props = {
  analyze: (options: CleanOptions, excluded: Set<string>) => CleanAnalysis | null;
  onClean: (options: CleanOptions, excluded: string[], scope: "atual" | "cortes") => Promise<string>;
};

const KIND_LABEL: Record<RemovalKind, string> = { muleta: "Muleta", repeticao: "Repetição", retomada: "Frase refeita" };
const PACE_CHOICES: [CleanPace, string, string][] = [
  ["natural", "Natural", "Respiro curto entre as frases (~0,5 s): reflexão, oração, ensino calmo."],
  ["dinamico", "Dinâmico", "Quase sem pausa (~0,2 s): tutorial, dica rápida, ritmo de Reels."],
];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function CleanTab({ analyze, onClean }: Props) {
  const [options, setOptions] = useState<CleanOptions>(DEFAULT_CLEAN);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<"atual" | "cortes">("atual");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);
  const running = useRef(false);
  // Recalcula com as opções e o que foi desmarcado (é rápido: só texto e tempos).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` força recalcular depois de limpar
  const analysis = useMemo(() => analyze(options, excluded), [analyze, options, excluded, version]);
  const set = (patch: Partial<CleanOptions>) => setOptions((o) => ({ ...o, ...patch }));

  async function clean() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      setMessage(await onClean(options, [...excluded], scope));
      setExcluded(new Set());
      setVersion((v) => v + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  if (!analysis) return <p className="ressoa-yt__hint">Abra um corte com o vídeo transcrito para limpar a fala.</p>;
  const toggle = (id: string) => setExcluded((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const saved = Math.max(0, analysis.before - analysis.after);
  const leaving = analysis.removals.filter((r) => !excluded.has(r.id)).length;

  return (
    <div className="ressoa-cap__grid ressoa-clean">
      <fieldset className="ressoa-cap__group">
        <legend>Limpar a fala</legend>
        <p className="ressoa-yt__hint">
          Para reflexão, aula e tutorial: tira os respiros e os erros de gravação e deixa a fala corrida. A legenda é
          refeita no fim, alinhada aos trechos que ficaram.
        </p>
        <span>Ritmo</span>
        <div className="ressoa-yt__types" role="radiogroup" aria-label="Ritmo da fala">
          {PACE_CHOICES.map(([v, label, hint]) => (
            <button key={v} type="button" role="radio" title={hint} aria-checked={options.pace === v}
              className={options.pace === v ? "active" : ""} disabled={busy} onClick={() => set({ pace: v })}>{label}</button>
          ))}
        </div>
        <p className="ressoa-yt__hint">{PACE_CHOICES.find(([v]) => v === options.pace)![2]}</p>
        <label><input type="checkbox" checked={options.fillers} disabled={busy} onChange={(e) => set({ fillers: e.target.checked })} /> Muletas: “ahn”, “hum”, o “é…” de quem está pensando, “né” solto</label>
        <label><input type="checkbox" checked={options.repeats} disabled={busy} onChange={(e) => set({ repeats: e.target.checked })} /> Repetições coladas (“eu fui, eu fui lá”): fica a última</label>
        <label><input type="checkbox" checked={options.retakes} disabled={busy} onChange={(e) => set({ retakes: e.target.checked })} /> Frases refeitas (errou, parou e disse de novo): fica a segunda</label>
        <div className="ressoa-clean__sum" role="status">
          <strong>{clock(analysis.before)} → {clock(analysis.after)}</strong>
          <span>{saved >= 0.5 ? `${saved.toFixed(1)} s a menos neste corte` : "quase nada a tirar neste corte"}</span>
        </div>
        <label className="ressoa-cap__scope">Limpar
          <select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as "atual" | "cortes")}>
            <option value="atual">Só este timeline</option>
            <option value="cortes">Todos os cortes</option>
          </select>
        </label>
        <button type="button" className="primary ressoa-clean__go" disabled={busy || saved < 0.05} onClick={() => void clean()}>
          <Scissors size={14} /> {busy ? "Limpando…" : "Limpar a fala"}
        </button>
        {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
        <p className="ressoa-yt__hint">Ctrl+Z desfaz. Depois, aplique a Edição de novo (zoom, transições e trilha seguem os trechos novos).</p>
      </fieldset>
      <fieldset className="ressoa-cap__group">
        <legend>O que sai ({leaving} de {analysis.removals.length})</legend>
        {!analysis.removals.length && <p className="ressoa-yt__hint">Nenhuma muleta, repetição ou frase refeita encontrada. Os respiros longos ainda saem.</p>}
        {analysis.removals.length > 0 && (
          <ul className="ressoa-clean__list">
            {analysis.removals.map((r) => (
              <li key={r.id} className={excluded.has(r.id) ? "is-kept" : ""}>
                <label title={excluded.has(r.id) ? "Fica no vídeo" : "Sai do vídeo"}>
                  <input type="checkbox" checked={!excluded.has(r.id)} disabled={busy} onChange={() => toggle(r.id)} />
                  <small>{clock(r.start)} · {KIND_LABEL[r.kind]}</small>
                  <span>{r.text}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="ressoa-yt__hint">Desmarque o que deve ficar. Vale para este corte; em “Todos os cortes” os outros usam a escolha automática.</p>
      </fieldset>
    </div>
  );
}
