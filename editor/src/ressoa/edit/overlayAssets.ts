import type { RessoaAPI } from "../types";
import type { OverlayAccent, TransitionOptions } from "./transitions";

// RESSOA (Fase 7): na hora de aplicar a Edição, traz os overlays da biblioteca que serão usados —
// os marcados pela pessoa, ou (nada marcado) todos os de transição — já importados no projeto.

/** No máximo isto de overlays diferentes por aplicação (cada um vira uma mídia do projeto). */
const MAX_OVERLAYS = 24;

export async function prepareOverlays(
  t: TransitionOptions,
  api: Pick<RessoaAPI, "listOverlays" | "overlayAsset"> | undefined = window.ressoaAPI,
): Promise<OverlayAccent[]> {
  if (!api || !t.enabled || (t.style !== "overlay" && t.style !== "misto")) return [];
  const items = await api.listOverlays();
  const picked = t.overlays?.length ? items.filter((i) => t.overlays!.includes(i.id)) : items.filter((i) => i.kind === "transicao");
  // Nada marcado e nenhum "de transição": usa o que houver (texturas também passam pela troca).
  const pool = picked.length || t.overlays?.length ? picked : items;
  const out: OverlayAccent[] = [];
  for (const item of pool.slice(0, MAX_OVERLAYS)) {
    out.push({ id: item.id, asset: await api.overlayAsset(item.id), peak: item.peak });
  }
  return out;
}
