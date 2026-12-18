import { Palette, RotateCcw, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CaptionPreview } from "../captions/CaptionPreview";
import { deleteEditModel, loadEditModels, saveEditModel, type EditModel } from "./editModels";
import { BOX_PRESETS } from "./recorte";
import { drawRecortePreview } from "./recortePreview";
import { BUILT_IN_STYLES } from "./styles";
import { BUILT_IN_TEMPLATES } from "../captions/templates";
import { copyStyle, customizeStyle, styleLibrary, updateStyle, type LibraryStyle } from "./styleColors";
import { StyleColorsEditor, type StyleDraft } from "./StyleColorsEditor";

// RESSOA: aba "Estilos" da Edição — ESTILO EM UM CLIQUE. Um estilo junta legenda + recorte (ou tela cheia) +
// edição (cor, zoom, transições, sons e trilha). Escolher e aplicar faz tudo, na ordem certa, em todos os cortes.

export type StyleScope = "atual" | "cortes";

type Props = {
  onApply: (style: EditModel, scope: StyleScope, onProgress: (text: string) => void) => Promise<string>;
  /** O visual que está no projeto agora (recorte + legenda + edição), para salvar como estilo. */
  snapshot: (name: string) => EditModel;
  /** Um quadro do corte aberto (prévia do recorte). */
  sampleFrame: () => Promise<string | null>;
  /** Abre o Estudar edição (criar estilo de um vídeo). */
  onStudy: () => void;
  /** Estilo que acabou de chegar do Estudar edição (destacado). */
  focus?: { id: string; nonce: number } | null;
};

const THUMB_W = 96;
const clean = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function recorteLabel(style: EditModel): string {
  const r = style.recorte;
  if (!r) return "Tela cheia";
  if (r.shape === "auto") return "Caixa automática";
  if (r.shape === "personalizada") return "Caixa do modelo";
  return `Caixa ${BOX_PRESETS[r.shape].label.toLowerCase()}`;
}

function StyleThumb({ style, frame }: { style: EditModel; frame: HTMLImageElement | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    if (style.recorte) {
      drawRecortePreview(ctx, style.recorte, frame, null, THUMB_W);
      return;
    }
    // Tela cheia: o quadro cobrindo o 9:16.
    const k = THUMB_W / 1080;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = "#1c1d22";
    ctx.fillRect(0, 0, 1080, 1920);
    if (frame) {
      const s = Math.max(1080 / frame.naturalWidth, 1920 / frame.naturalHeight);
      const w = frame.naturalWidth * s, h = frame.naturalHeight * s;
      ctx.drawImage(frame, (1080 - w) / 2, (1920 - h) / 2, w, h);
    }
  }, [style, frame]);
  return <canvas ref={canvas} width={THUMB_W} height={Math.round(THUMB_W * 16 / 9)} className="ressoa-styles__thumb" aria-hidden="true" />;
}

export function StylesTab({ onApply, snapshot, sampleFrame, onStudy, focus }: Props) {
  const [saved, setSaved] = useState<EditModel[]>(() => loadEditModels());
  // Personalizar: cores e nome de UM estilo por vez (a edição do estilo não muda).
  const [editing, setEditing] = useState<(StyleDraft & { id: string }) | null>(null);
  const { ready, mine } = styleLibrary(BUILT_IN_STYLES, saved);
  const [scope, setScope] = useState<StyleScope>("cortes");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  const running = useRef(false);
  const sample = useRef(sampleFrame);

  useEffect(() => {
    let alive = true;
    sample.current().then((jpeg) => {
      if (!alive || !jpeg) return;
      const img = new Image();
      img.onload = () => { if (alive) setFrame(img); };
      img.src = `data:image/jpeg;base64,${jpeg}`;
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!focus) return;
    const list = loadEditModels();
    setSaved(list);
    const m = list.find((x) => x.id === focus.id);
    if (m) setMessage(`"${m.name}" está em Meus estilos. Clique em Aplicar estilo para usar nos cortes.`);
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  async function apply(style: EditModel) {
    if (running.current) return;
    running.current = true;
    setBusy(style.id);
    setMessage("");
    setProgress("");
    try {
      setMessage(await onApply(style, scope, setProgress));
    } catch (err) {
      setMessage(clean(err));
    } finally {
      running.current = false;
      setBusy(null);
      setProgress("");
    }
  }

  function saveCurrent() {
    const label = name.trim() || "Meu estilo";
    try {
      const style = snapshot(label);
      setSaved(saveEditModel(style));
      setName("");
      setMessage(`"${label}" salvo em Meus estilos: o recorte, a legenda e a edição que estão neste projeto agora.`);
    } catch (err) {
      setMessage(clean(err));
    }
  }

  /** O estilo como vai ser aplicado: com as cores escolhidas, se a pessoa está personalizando ele. */
  const shownOf = (style: EditModel) => (editing?.id === style.id ? customizeStyle(style, editing.colors) : style);

  function saveNew(style: EditModel) {
    if (!editing) return;
    const copy = copyStyle(shownOf(style), editing.name);
    setSaved(saveEditModel(copy));
    setEditing(null);
    setMessage(`"${copy.name}" salvo em Meus estilos. O estilo original ficou como estava.`);
  }

  function update(style: LibraryStyle) {
    if (!editing) return;
    const next = updateStyle(shownOf(style), editing.name);
    setSaved(saveEditModel(next));
    setEditing(null);
    setMessage(style.builtIn ? `Estilo pronto "${next.name}" atualizado. "Voltar ao original" desfaz.` : `"${next.name}" atualizado.`);
  }

  function restore(style: LibraryStyle) {
    setSaved(deleteEditModel(style.id));
    if (editing?.id === style.id) setEditing(null);
    setMessage(`"${BUILT_IN_STYLES.find((s) => s.id === style.id)?.name ?? style.name}" voltou ao original.`);
  }

  const card = (original: LibraryStyle, own: boolean) => {
    const style = shownOf(original);
    const open = editing?.id === original.id;
    return (
    <li key={original.id} className={`ressoa-styles__card${focus?.id === original.id ? " ressoa-styles__card--new" : ""}${open ? " ressoa-styles__card--open" : ""}`}>
      <div className="ressoa-styles__thumbs">
        <StyleThumb style={style} frame={frame} />
        {style.legenda && <CaptionPreview template={style.legenda} width={THUMB_W} label={`Legenda de ${style.name}`} />}
      </div>
      <div className="ressoa-styles__info">
        <strong>{style.name}{original.edited && <span className="ressoa-styles__edited"> · editado</span>}</strong>
        {style.description && <p className="ressoa-yt__hint">{style.description}</p>}
        <ul className="ressoa-styles__chips" aria-label="O que o estilo muda">
          <li>{recorteLabel(style)}</li>
          {style.legenda && <li>Legenda: {style.legenda.name}</li>}
          {style.edit && <li>Edição: {style.edit.name}</li>}
          {style.especial && <li>{BUILT_IN_TEMPLATES.find((t) => t.id === style.especial!.templateId)?.name ?? "Legenda especial"} em {style.especial.perCut} trecho(s) por corte (IA)</li>}
        </ul>
        <div className="ressoa-ov__actions">
          <button type="button" className="primary" disabled={!!busy} onClick={() => void apply(style)}>
            {busy === style.id ? "Aplicando…" : "Aplicar estilo"}
          </button>
          <button type="button" aria-pressed={open} disabled={!!busy} title="Trocar as cores da letra e dos fundos; salvar como novo ou atualizar"
            onClick={() => setEditing(open ? null : { id: original.id, colors: {}, name: original.name })}>
            <SlidersHorizontal size={14} /> {open ? "Fechar" : "Personalizar"}
          </button>
          {original.edited && <button type="button" disabled={!!busy} title="Desfaz as mudanças salvas neste estilo pronto" onClick={() => restore(original)}><RotateCcw size={14} /> Voltar ao original</button>}
          {own && <button type="button" aria-label={`Apagar ${style.name}`} disabled={!!busy} onClick={() => { setSaved(deleteEditModel(original.id)); if (open) setEditing(null); }}><Trash2 size={14} /></button>}
        </div>
        {open && editing && (
          <StyleColorsEditor
            shown={style}
            draft={editing}
            busy={!!busy}
            onChange={(draft) => setEditing({ ...draft, id: original.id })}
            onSaveNew={() => saveNew(original)}
            onUpdate={() => update(original)}
            updateLabel={original.builtIn ? "Atualizar o estilo pronto" : "Atualizar este estilo"}
          />
        )}
      </div>
    </li>
    );
  };

  return (
    <div className="ressoa-styles">
      <div className="ressoa-styles__top">
        <p className="ressoa-yt__hint"><Palette size={14} aria-hidden="true" /> Opção para fazer <strong>tudo de uma vez</strong>: cada estilo junta a legenda, o recorte (vídeo numa caixa ou tela cheia) e a edição (cor, zoom, transições, sons e trilha). Clique em <strong>Aplicar estilo</strong> e o app aplica as três partes na ordem certa. As abas de cada parte continuam para ajustar separado.</p>
        <label className="ressoa-cap__scope">Aplicar em
          <select value={scope} disabled={!!busy} onChange={(e) => setScope(e.target.value as StyleScope)}>
            <option value="cortes">Todos os cortes</option>
            <option value="atual">Só este corte</option>
          </select>
        </label>
      </div>
      {busy && progress && <p className="ressoa-yt__hint" role="status">{progress}</p>}
      {message && <p className="ressoa-yt__hint ressoa-styles__message" role="status">{message}</p>}

      <h3 className="ressoa-styles__title">Estilos prontos</h3>
      <ul className="ressoa-styles__grid">{ready.map((s) => card(s, false))}</ul>

      <h3 className="ressoa-styles__title">Meus estilos</h3>
      {mine.length ? <ul className="ressoa-styles__grid">{mine.map((s) => card(s, true))}</ul>
        : <p className="ressoa-yt__hint">Ainda não há estilos seus. Crie um de um vídeo que você gosta ou salve o visual deste projeto.</p>}

      <div className="ressoa-styles__make">
        <button type="button" className="primary" disabled={!!busy} onClick={onStudy}><Sparkles size={14} /> Criar estilo de um vídeo que eu gosto</button>
        <div className="ressoa-styles__save">
          <input value={name} maxLength={60} placeholder="Nome do estilo" disabled={!!busy} onChange={(e) => setName(e.target.value)} aria-label="Nome do estilo" />
          <button type="button" disabled={!!busy} onClick={saveCurrent}>Salvar o visual deste projeto como estilo</button>
        </div>
      </div>
    </div>
  );
}
