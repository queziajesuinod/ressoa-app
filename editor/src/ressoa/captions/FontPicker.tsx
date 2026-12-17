import { FolderPlus, Plus } from "lucide-react";
import { useState } from "react";
import { addComputerFonts, fontGroups, useComputerFonts } from "./userFonts";

// RESSOA: opções de fonte agrupadas (do Ressoa, suas, do computador) e os botões de adicionar fontes.

/** <option>s agrupados; `current` entra mesmo se não estiver na lista (modelo salvo com outra fonte). */
export function FontOptions({ current, emptyLabel }: { current?: string | null; emptyLabel?: string }) {
  const groups = fontGroups(useComputerFonts());
  const known = groups.some((g) => g.families.includes(current ?? ""));
  return (
    <>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {current && !known && <option value={current}>{current}</option>}
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.families.map((f) => <option key={f} value={f}>{f}</option>)}
        </optgroup>
      ))}
    </>
  );
}

/** "Adicionar fontes": arquivos .ttf/.otf ou uma pasta (ex.: as fontes da fabrica, Google Fonts baixadas). */
export function AddFonts({ disabled }: { disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const list = useComputerFonts();
  async function add(from: "arquivos" | "pasta") {
    setBusy(true);
    setMessage("");
    try {
      const n = await addComputerFonts(from);
      setMessage(n ? `${n} fonte(s) adicionada(s).` : "Nenhuma fonte nova.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ressoa-fonts">
      <span className="ressoa-yt__hint">
        {list.system.length} fontes do computador{list.added.length ? ` + ${list.added.length} suas` : ""} na lista. Mais fontes:
      </span>
      <div className="ressoa-ov__actions">
        <button type="button" disabled={disabled || busy} onClick={() => void add("arquivos")}><Plus size={13} /> Arquivos</button>
        <button type="button" disabled={disabled || busy} onClick={() => void add("pasta")}><FolderPlus size={13} /> Pasta</button>
      </div>
      {message && <span className="ressoa-yt__hint" role="status">{message}</span>}
    </div>
  );
}
