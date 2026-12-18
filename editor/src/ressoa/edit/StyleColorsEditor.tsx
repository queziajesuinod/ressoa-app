import type { EditModel } from "./editModels";
import { pickerColor, type StyleColors } from "./styleColors";

// RESSOA: o "Personalizar" de um estilo do Tudo de uma vez — só cores (letra, destaque, fundo da legenda,
// fundo do vídeo) e o nome. A edição do estilo (zoom, cor do vídeo, transições, sons, trilha) não muda aqui.

export interface StyleDraft {
  colors: StyleColors;
  name: string;
}

type Props = {
  /** O estilo como está agora (já com as cores escolhidas). */
  shown: EditModel;
  draft: StyleDraft;
  busy: boolean;
  onChange: (draft: StyleDraft) => void;
  onSaveNew: () => void;
  onUpdate: () => void;
  /** Texto do botão de atualizar (pronto ou meu). */
  updateLabel: string;
};

export function StyleColorsEditor({ shown, draft, busy, onChange, onSaveNew, onUpdate, updateLabel }: Props) {
  const set = (colors: Partial<StyleColors>) => onChange({ ...draft, colors: { ...draft.colors, ...colors } });
  const cap = shown.legenda;
  const bg = shown.recorte?.background;
  return (
    <div className="ressoa-styles__custom" role="group" aria-label={`Personalizar ${shown.name}`}>
      {cap && <>
        <label>Letra
          <input type="color" value={pickerColor(cap.fonts.base.color)} disabled={busy} onChange={(e) => set({ text: e.target.value })} />
        </label>
        <label>Destaque
          <input type="color" value={pickerColor(cap.fonts.emphasis.color)} disabled={busy} onChange={(e) => set({ emphasis: e.target.value })} />
        </label>
        <label>Fundo da legenda
          <input type="checkbox" checked={!!cap.box} disabled={busy} aria-label="Legenda com fundo"
            onChange={(e) => set({ captionBox: e.target.checked ? pickerColor(cap.box, "#000000") : null })} />
          <input type="color" value={pickerColor(cap.box, "#000000")} disabled={busy || !cap.box} aria-label="Cor do fundo da legenda"
            onChange={(e) => set({ captionBox: e.target.value })} />
        </label>
      </>}
      {bg && bg.kind === "cor" && (
        <label>Fundo do vídeo
          <input type="color" value={pickerColor(bg.color)} disabled={busy} onChange={(e) => set({ background: e.target.value })} />
        </label>
      )}
      <p className="ressoa-yt__hint">A edição do estilo (zoom, cor do vídeo, transições, sons e trilha) fica como está.</p>
      <div className="ressoa-styles__custom-save">
        <input value={draft.name} maxLength={60} placeholder="Nome do estilo" disabled={busy} aria-label="Nome do estilo personalizado"
          onChange={(e) => onChange({ ...draft, name: e.target.value })} />
        <button type="button" disabled={busy} onClick={onSaveNew}>Salvar como novo estilo</button>
        <button type="button" disabled={busy} onClick={onUpdate}>{updateLabel}</button>
      </div>
    </div>
  );
}
