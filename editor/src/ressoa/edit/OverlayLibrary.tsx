import { FolderPlus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { OverlayItem } from "../types";

// RESSOA (Fase 7): a biblioteca de overlays de transição da pessoa, na aba Transições. Ela escolhe
// vídeos ou uma pasta de pacote (com alfa, ou luz em fundo preto, ou sujeira em fundo branco); o app
// converte uma vez, mede onde cada um mais cobre a tela e mostra a miniatura nesse instante.

const BLEND_LABEL: Record<OverlayItem["blend"], string> = {
  alfa: "com transparência",
  tela: "luz (o escuro some)",
  multiplicar: "fundo branco (o claro some)",
};

type Props = {
  /** Ids escolhidos (vazio = todos os de transição). */
  selected: string[];
  disabled?: boolean;
  onSelected: (ids: string[]) => void;
};

export function OverlayLibrary({ selected, disabled, onSelected }: Props) {
  const api = window.ressoaAPI;
  const [items, setItems] = useState<OverlayItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null);
  const [message, setMessage] = useState("");
  const running = useRef(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.listOverlays().then((list) => { if (alive) setItems(list); }, () => { if (alive) setItems([]); });
    const off = api.onOverlaysProgress(setProgress);
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  if (!api) return <p className="ressoa-yt__hint">A biblioteca de overlays precisa do app instalado.</p>;

  async function add(from: "arquivos" | "pasta") {
    if (!api || running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setProgress(null);
    try {
      const result = await api.addOverlays(from);
      setItems(result.items);
      const failed = result.failed.length
        ? ` Não entraram: ${result.failed.slice(0, 4).map((f) => `${f.name} (${f.reason})`).join("; ")}${result.failed.length > 4 ? "…" : ""}.`
        : "";
      setMessage(result.added || result.failed.length ? `${result.added} overlay(s) prontos.${failed}` : "");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
      setProgress(null);
    }
  }

  async function remove(item: OverlayItem) {
    if (!api || busy) return;
    setItems(await api.removeOverlay(item.id));
    onSelected(selected.filter((id) => id !== item.id));
  }

  const all = items ?? [];
  const automatic = selected.length === 0;
  const isOn = (item: OverlayItem) => (automatic ? item.kind === "transicao" : selected.includes(item.id));
  const toggle = (item: OverlayItem) => {
    const current = automatic ? all.filter((i) => i.kind === "transicao").map((i) => i.id) : selected;
    onSelected(current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]);
  };

  return (
    <div className="ressoa-ov">
      <div className="ressoa-ov__actions">
        <button type="button" disabled={busy || disabled} onClick={() => void add("arquivos")}><Plus size={14} /> Adicionar vídeos</button>
        <button type="button" disabled={busy || disabled} onClick={() => void add("pasta")}><FolderPlus size={14} /> Adicionar pasta</button>
        {busy && <button type="button" onClick={() => void api.cancelOverlays()}>Cancelar</button>}
      </div>
      {busy && (
        <p className="ressoa-yt__hint" role="status">
          {progress ? `Preparando ${progress.done + 1} de ${progress.total}: ${progress.name}…` : "Escolha os arquivos…"}
        </p>
      )}
      {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
      {items === null && <p className="ressoa-yt__hint">Carregando a biblioteca…</p>}
      {items !== null && !all.length && !busy && (
        <p className="ressoa-yt__hint">
          Nenhum overlay ainda. Adicione os vídeos de transição que você tem (pacotes .mov com transparência, luz em fundo
          preto, poeira/filme em fundo branco). Eles são convertidos uma vez e ficam só no seu computador.
        </p>
      )}
      {all.length > 0 && (
        <ul className="ressoa-ov__list">
          {all.map((item) => (
            <li key={item.id} className={isOn(item) ? "is-on" : ""}>
              <label title={`Cobre ${Math.round(item.coverage * 100)}% da tela em ${item.peak.toFixed(2)} s`}>
                <input type="checkbox" checked={isOn(item)} disabled={disabled} onChange={() => toggle(item)} />
                {item.thumbnail
                  ? <img src={item.thumbnail} alt="" width={45} height={80} />
                  : <span className="ressoa-ov__nothumb" aria-hidden="true" />}
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.kind === "transicao" ? "transição" : "textura"} · {BLEND_LABEL[item.blend]} · {item.duration.toFixed(1)} s</small>
                </span>
              </label>
              <button type="button" className="ressoa-ov__remove" aria-label={`Tirar ${item.name} da biblioteca`} disabled={busy} onClick={() => void remove(item)}><X size={13} /></button>
            </li>
          ))}
        </ul>
      )}
      {all.length > 0 && (
        <p className="ressoa-yt__hint">
          {automatic ? "Usando todos os de transição (marque para escolher). " : `${selected.length} escolhido(s). `}
          O ponto em que cada overlay mais cobre a tela cai exatamente na troca, e eles se revezam entre os cortes.
        </p>
      )}
    </div>
  );
}
