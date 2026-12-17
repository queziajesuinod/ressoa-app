import { timelineContent } from "../core/projectTimelines";
import type { Project, ProjectTimeline } from "../core/types";

// RESSOA: excluir o timeline aberto (o ReaCut só cria, duplica, renomeia e alterna).
// Abre o vizinho (o seguinte; se for o último, o anterior) e renumera os que sobram.
// O projeto precisa de pelo menos um timeline: com um só, nada muda.
// A biblioteca de mídia é compartilhada e continua igual.

export function canDeleteTimeline(project: Project): boolean {
  return !!project.activeTimeline && (project.otherTimelines?.length ?? 0) > 0;
}

export function deleteActiveTimeline(project: Project): Project {
  if (!canDeleteTimeline(project)) return project;
  const active = project.activeTimeline!;
  const others = [...project.otherTimelines!].sort((a, b) => a.index - b.index);
  const next = others.find((t) => t.index > active.index) ?? others[others.length - 1];
  const order = others.map((t) => t.id); // ordem final, já sem o excluído
  const reindex = (t: ProjectTimeline): ProjectTimeline => ({ ...t, index: order.indexOf(t.id) });
  return {
    ...project,
    ...timelineContent(next),
    activeTimeline: { id: next.id, name: next.name, index: order.indexOf(next.id) },
    otherTimelines: others.filter((t) => t.id !== next.id).map(reindex),
  };
}
