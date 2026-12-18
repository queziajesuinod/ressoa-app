import { useCallback, useEffect, useState } from "react";
import type { TimelineLabel } from "../../core/types";

// RESSOA: fechar a aba de um corte na linha do tempo (sem apagar o corte). Ele continua na galeria de cortes;
// clicar 2 vezes lá abre a aba de novo. Fica guardado por projeto.

const KEY = (projectId: string) => `ressoa.closedTabs.${projectId}`;
const MAX_IDS = 500;

export function loadClosedTabs(projectId: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY(projectId)) || "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, MAX_IDS) : [];
  } catch {
    return [];
  }
}

function saveClosedTabs(projectId: string, ids: string[]): void {
  try {
    localStorage.setItem(KEY(projectId), JSON.stringify(ids.slice(0, MAX_IDS)));
  } catch {
    /* sem espaço: a aba só não fica fechada na próxima vez */
  }
}

/** Abas que aparecem: as não fechadas, e sempre a aberta (mesmo que tenha sido fechada antes). */
export function visibleTabs<T extends Pick<TimelineLabel, "id">>(labels: T[], closed: string[], activeId: string): T[] {
  const hidden = new Set(closed);
  return labels.filter((l) => l.id === activeId || !hidden.has(l.id));
}

/**
 * Fecha a aba `id`. Se era a aberta, devolve a vizinha para abrir (a da direita; senão a da esquerda).
 * A última aba que sobra não fecha (nada muda).
 */
export function closeTab(labels: Pick<TimelineLabel, "id">[], closed: string[], id: string, activeId: string): { closed: string[]; open: string | null } {
  const shown = visibleTabs(labels, closed, activeId);
  const at = shown.findIndex((l) => l.id === id);
  if (at < 0 || shown.length <= 1) return { closed, open: null };
  const next = closed.includes(id) ? closed : [...closed, id];
  if (id !== activeId) return { closed: next, open: null };
  const neighbor = shown[at + 1] ?? shown[at - 1];
  return { closed: next, open: neighbor.id };
}

/** Abre a aba de novo (tira da lista de fechadas). */
export const reopenTab = (closed: string[], id: string): string[] => closed.filter((x) => x !== id);

/** As abas fechadas do projeto aberto (guardadas) e as ações. `open` abre um timeline (o da loja do editor). */
export function useClosedTabs(projectId: string, labels: Pick<TimelineLabel, "id">[], activeId: string, open: (id: string) => void) {
  const [closed, setClosed] = useState<string[]>(() => loadClosedTabs(projectId));
  useEffect(() => setClosed(loadClosedTabs(projectId)), [projectId]);

  const update = useCallback((next: string[]) => {
    setClosed(next);
    saveClosedTabs(projectId, next);
  }, [projectId]);

  const close = (id: string) => {
    const result = closeTab(labels, closed, id, activeId);
    if (result.closed === closed) return;
    update(result.closed);
    if (result.open) open(result.open);
  };
  const reopen = (id: string) => {
    if (closed.includes(id)) update(reopenTab(closed, id));
    open(id);
  };
  return { closed, close, reopen };
}
