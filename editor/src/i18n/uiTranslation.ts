import { useLanguageStore, type Language } from "./languageStore";
import { PT_BR_UI, PT_BR_UI_TEMPLATES } from "./locales/ptBR-ui";

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Modelos com {0}, {1}… viram expressões: a parte fixa tem que bater; a parte variável é encaixada. */
const TEMPLATES = Object.entries(PT_BR_UI_TEMPLATES)
  // Modelo quase sem texto fixo ("{0} {1}") casaria com qualquer frase: fica de fora.
  .filter(([english]) => (english.replace(/\{\d+\}/g, "").match(/\p{L}/gu)?.length ?? 0) >= 3)
  .map(([english, portuguese]) => {
  const order: number[] = [];
  const source = english.split(/(\{\d+\})/).map((part) => {
    const slot = /^\{(\d+)\}$/.exec(part);
    if (!slot) return escapeRegExp(part);
    order.push(Number(slot[1]));
    return "([\\s\\S]*?)";
  }).join("");
  return { pattern: new RegExp(`^${source}$`), order, portuguese };
});

/** RESSOA: a frase em português de uma frase em inglês do editor (a própria inglesa se não houver). */
export function toPortuguese(english: string): string {
  const exact = PT_BR_UI[english];
  if (exact !== undefined) return exact;
  for (const t of TEMPLATES) {
    const m = t.pattern.exec(english);
    if (!m) continue;
    const values = new Map(t.order.map((slot, i) => [slot, m[i + 1]]));
    return t.portuguese.replace(/\{(\d+)\}/g, (all, n: string) => values.get(Number(n)) ?? all);
  }
  return english;
}

/** Co-located UI copy. Turkish retains its existing dictionary translations and
 * uses English, rather than Chinese, for the newly translated editor panels.
 * RESSOA: português sai do dicionário pt-BR (pela frase inglesa).
 * Never apply this to user-authored project, media or subtitle content. */
export function translateUI(chinese: string, english: string, language: Language = useLanguageStore.getState().language): string {
  if (language === "zh-CN") return chinese;
  return language === "pt-BR" ? toPortuguese(english) : english;
}

export function useUITranslation() {
  useLanguageStore((state) => state.language);
  // Stable identity also keeps long-lived event callbacks on the latest locale.
  return translateUI;
}
