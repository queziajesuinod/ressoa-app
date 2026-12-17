import { useEffect, useState } from "react";
import type { FontsList } from "../types";
import { CAPTION_FONTS } from "./textFont";

// RESSOA: fontes do computador na legenda e nas animações. As instaladas a prévia (Chromium) e a
// exportação já enxergam pelo nome; as que a pessoa adiciona são registradas aqui com FontFace (a
// partir dos bytes — a página não abre caminho de arquivo).

const EMPTY: FontsList = { system: [], added: [] };
let current: FontsList | null = null;
let pending: Promise<FontsList> | null = null;
const registered = new Set<string>();
const listeners = new Set<(list: FontsList) => void>();

async function register(list: FontsList): Promise<void> {
  const api = window.ressoaAPI;
  if (!api || typeof FontFace === "undefined") return;
  for (const font of list.added) {
    if (registered.has(font.file)) continue;
    try {
      const data = await api.fontData(font.file);
      const face = new FontFace(font.family, new Uint8Array(data));
      await face.load();
      document.fonts.add(face);
      registered.add(font.file);
    } catch (err) {
      console.warn("[ressoa] fonte adicionada não carregou:", font.file, err);
    }
  }
}

function publish(list: FontsList): FontsList {
  current = list;
  listeners.forEach((l) => l(list));
  return list;
}

/** Lista as fontes do computador e registra as adicionadas (uma vez; `force` recarrega). */
export function loadComputerFonts(force = false): Promise<FontsList> {
  const api = window.ressoaAPI;
  if (!api) return Promise.resolve(EMPTY);
  if (!force && current) return Promise.resolve(current);
  if (!force && pending) return pending;
  pending = api.listFonts()
    .then(async (list) => { await register(list); return publish(list); })
    .catch((err) => { console.warn("[ressoa] fontes do computador:", err); return EMPTY; })
    .finally(() => { pending = null; });
  return pending;
}

/** Abre a escolha de arquivos/pasta de fontes; devolve quantas entraram. */
export async function addComputerFonts(from: "arquivos" | "pasta"): Promise<number> {
  const api = window.ressoaAPI;
  if (!api) return 0;
  const result = await api.addFonts(from);
  await register(result);
  publish({ system: result.system, added: result.added });
  return result.count;
}

/** Fontes do computador (instaladas + adicionadas), atualizadas quando a pessoa adiciona mais. */
export function useComputerFonts(): FontsList {
  const [list, setList] = useState<FontsList>(current ?? EMPTY);
  useEffect(() => {
    listeners.add(setList);
    void loadComputerFonts().then(setList);
    return () => { listeners.delete(setList); };
  }, []);
  return list;
}

/** Grupos para os seletores de fonte: as do Ressoa, as adicionadas e as instaladas. */
export function fontGroups(list: FontsList): { label: string; families: string[] }[] {
  const ressoa = [...CAPTION_FONTS.map((f) => f.family), "Noto Sans SC"];
  const added = list.added.map((f) => f.family).filter((f) => !ressoa.includes(f));
  const system = list.system.filter((f) => !ressoa.includes(f) && !added.includes(f));
  return [
    { label: "Fontes do Ressoa", families: ressoa },
    ...(added.length ? [{ label: "Suas fontes", families: added }] : []),
    ...(system.length ? [{ label: "Fontes do computador", families: system }] : []),
  ];
}
