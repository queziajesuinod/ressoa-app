import { useEffect, useState } from "react";
import type { MediaAsset, Project } from "../../core/types";
import { timelineVideoPath } from "../cuts/recaption";
import type { CaptionEditsData } from "../types";

// RESSOA: o vídeo do corte aberto e a transcrição guardada dele — base dos painéis Legenda e Edição.

type Word = { word: string; start: number; end: number };
const NO_EDITS: CaptionEditsData = { emphasisOn: [], emphasisOff: [], corrections: {} };

export interface RessoaVideo {
  asset: MediaAsset | null;
  /** null = ainda não transcrito (ou carregando). */
  transcript: Word[] | null;
  edits: CaptionEditsData;
  /** Pausas reais da fala (segundos do vídeo original), medidas no áudio. */
  pauses: { start: number; end: number }[];
  loading: boolean;
  setEdits: (edits: CaptionEditsData) => void;
  reload: () => void;
}

export function useRessoaVideo(project: Project): RessoaVideo {
  const videoPath = timelineVideoPath(project);
  const asset = videoPath ? project.assets.find((a) => a.path === videoPath && a.kind === "video") ?? null : null;
  const [state, setState] = useState<{ path: string; transcript: Word[] | null; edits: CaptionEditsData; pauses: { start: number; end: number }[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const path = asset?.path ?? null;

  useEffect(() => {
    if (!path || !window.ressoaAPI) {
      setState(null);
      return;
    }
    let alive = true;
    setLoading(true);
    window.ressoaAPI.loadTranscript(path)
      .then((saved) => {
        if (alive) setState({ path, transcript: saved ? saved.words : null, edits: saved?.edits ?? NO_EDITS, pauses: saved?.pauses ?? [] });
      })
      .catch(() => {
        if (alive) setState({ path, transcript: null, edits: NO_EDITS, pauses: [] });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [path, version]);

  const current = state && state.path === path ? state : null;
  return {
    asset,
    transcript: current?.transcript ?? null,
    edits: current?.edits ?? NO_EDITS,
    pauses: current?.pauses ?? [],
    loading,
    setEdits: (edits) => setState((s) => (s ? { ...s, edits } : s)),
    reload: () => setVersion((v) => v + 1),
  };
}
