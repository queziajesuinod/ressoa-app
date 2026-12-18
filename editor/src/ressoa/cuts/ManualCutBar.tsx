import { useCallback, useEffect, useRef, useState } from "react";
import { Scissors, X } from "lucide-react";
import { projectDuration } from "../../core/model";
import type { Project } from "../../core/types";
import { useEditorStore } from "../../editor/store";
import { applyTemplateToContent } from "../captions/engine";
import { canvasMeasure, hasProjectStyle, loadProjectStyle } from "../captions/applyStyle";
import { preloadCaptionFonts } from "../captions/textFont";
import type { RessoaVideo } from "../workspace/useRessoaVideo";
import { addManualCut, isFullVideoTimeline, markedRange, NO_MARKS, setMark, type InOutMarks } from "./manualCut";

// RESSOA: Entrada/Saída no "Vídeo completo" (como no Premiere) e o botão "Criar corte".
// I marca a Entrada na agulha, O marca a Saída, Alt+X limpa, Shift+C cria o corte.

const SHORTCUT_HINT = "I = Entrada · O = Saída · Alt+X = limpar · Shift+C = criar corte";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest("input,textarea,select,[contenteditable=true]");
const dialogOpen = () => !!document.querySelector('[aria-modal="true"]');

function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = (s % 60).toFixed(1).padStart(4, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${String(m).padStart(2, "0")}:${rest}`;
}

export interface ManualCut {
  /** Só no vídeo completo. */
  enabled: boolean;
  marks: InOutMarks;
  /** Marca/ajusta a Entrada ou a Saída num tempo do timeline (botões e arrasto na régua). */
  drag: (which: "in" | "out", time: number) => void;
  clear: () => void;
  create: () => Promise<void>;
  busy: boolean;
}

/**
 * Marcas do timeline aberto (cada timeline guarda as suas enquanto o app está aberto) e as teclas.
 * `notify` mostra o aviso do app (deu certo ou o porquê de não dar).
 */
export function useManualCut(project: Project, playhead: number, rv: RessoaVideo, notify: (message: string) => void): ManualCut {
  const enabled = isFullVideoTimeline(project);
  const timelineId = project.activeTimeline?.id ?? project.id;
  const [byTimeline, setByTimeline] = useState<Record<string, InOutMarks>>({});
  const [busy, setBusy] = useState(false);
  const marks = (enabled && byTimeline[timelineId]) || NO_MARKS;

  const update = useCallback((change: (m: InOutMarks) => InOutMarks) => {
    setByTimeline((all) => ({ ...all, [timelineId]: change(all[timelineId] ?? NO_MARKS) }));
  }, [timelineId]);

  const duration = projectDuration(project);
  const mark = useCallback((which: "in" | "out", time: number) => update((m) => setMark(m, which, time, duration)), [update, duration]);
  const clear = useCallback(() => update(() => NO_MARKS), [update]);

  const create = useCallback(async () => {
    const range = markedRange(marks);
    if (!range) { notify("Marque a Entrada (tecla I) e a Saída (tecla O) no vídeo completo para criar o corte."); return; }
    if (!rv.asset || !rv.transcript) { notify("A transcrição do vídeo completo ainda não carregou. Espere um instante e tente de novo."); return; }
    setBusy(true);
    try {
      const { asset, transcript, edits } = rv;
      const projectId = useEditorStore.getState().project.id;
      // Mesmo estilo dos outros cortes: o que a pessoa já aplicou no projeto; senão, a legenda simples deles.
      const styled = hasProjectStyle(projectId);
      if (styled) await preloadCaptionFonts();
      const template = loadProjectStyle(projectId);
      const result = addManualCut(useEditorStore.getState().project, {
        asset, words: transcript, range,
        style: styled ? (content) => applyTemplateToContent(content, asset, transcript, template, canvasMeasure, edits).content : undefined,
      });
      useEditorStore.getState().updateProject(result.project);
      clear();
      const long = result.duration > 60 ? " Passa de 1 minuto: encurte se for para Reels." : "";
      notify(`"${result.name}" criado (${Math.round(result.duration)} s), já legendado. Está na galeria de cortes.${long} Ctrl+Z desfaz.`);
    } catch (err) {
      notify(`Não deu para criar o corte: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [marks, rv, notify, clear]);

  // As teclas leem o estado mais novo sem trocar o listener a cada quadro da agulha.
  const live = useRef({ mark, clear, create, busy });
  live.current = { mark, clear, create, busy };

  useEffect(() => {
    if (!enabled) return undefined;
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || isTyping(e.target) || dialogOpen() || e.ctrlKey || e.metaKey) return;
      const key = e.key.toLowerCase();
      const now = live.current;
      if (!e.altKey && !e.shiftKey && (key === "i" || key === "o")) now.mark(key === "i" ? "in" : "out", useEditorStore.getState().playhead);
      else if (e.altKey && e.code === "KeyX") now.clear();
      else if (e.shiftKey && !e.altKey && e.code === "KeyC") { if (!now.busy) void now.create(); }
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabled]);

  return { enabled, marks, drag: mark, clear, create, busy };
}

/** Botões na barra do timeline (só aparecem no vídeo completo). */
export function ManualCutBar({ cut, playhead }: { cut: ManualCut; playhead: number }) {
  if (!cut.enabled) return null;
  const range = markedRange(cut.marks);
  const { in: inMark, out: outMark } = cut.marks;
  const label = range
    ? `${clock(range.start)} → ${clock(range.end)} (${Math.round(range.end - range.start)} s)`
    : inMark !== null ? `Entrada ${clock(inMark)} · falta a Saída (O)`
      : outMark !== null ? `Saída ${clock(outMark)} · falta a Entrada (I)`
        : "Corte manual: marque com I e O";
  return (
    <span className="ressoa-inout" role="group" aria-label="Corte manual" title={SHORTCUT_HINT}>
      <button type="button" onClick={() => cut.drag("in", playhead)} title="Marcar a Entrada na agulha (I)">I</button>
      <button type="button" onClick={() => cut.drag("out", playhead)} title="Marcar a Saída na agulha (O)">O</button>
      <span className="ressoa-inout__range" aria-live="polite">{label}</span>
      {(inMark !== null || outMark !== null) && (
        <button type="button" onClick={cut.clear} title="Limpar Entrada e Saída (Alt+X)" aria-label="Limpar Entrada e Saída"><X size={14} /></button>
      )}
      <button
        type="button"
        className="ressoa-inout__create"
        disabled={!range || cut.busy}
        onClick={() => void cut.create()}
        title="Cria um corte 9:16 novo com este trecho, já legendado (Shift+C)"
      >
        <Scissors size={14} /> {cut.busy ? "Criando…" : "Criar corte"}
      </button>
    </span>
  );
}
