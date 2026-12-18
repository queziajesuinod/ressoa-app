import type { CaptionTemplate } from "../captions/templates";
import type { EditTemplate } from "./applyEdit";

// RESSOA: o Estudar edição separa o vídeo em PEÇAS (cada tipo de legenda, o módulo de edição) e sugere gravar só o
// que é novo. "Parecido" = o que a pessoa veria como o mesmo modelo: mesma arrumação, letra, altura e tamanho.

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const ratio = (a: number, b: number) => (a > 0 && b > 0 ? Math.max(a, b) / Math.min(a, b) : Infinity);

export function captionsLookAlike(a: CaptionTemplate, b: CaptionTemplate): boolean {
  return a.layout === b.layout
    && a.fonts.base.family === b.fonts.base.family
    && a.fonts.emphasis.family === b.fonts.emphasis.family
    && near(a.positionY, b.positionY, 0.1)
    && ratio(a.sizes.body, b.sizes.body) <= 1.25
    && !!a.box === !!b.box
    && a.animation.reveal === b.animation.reveal
    && a.fonts.base.color.toUpperCase() === b.fonts.base.color.toUpperCase();
}

/** Primeiro modelo de legenda da lista que é parecido (ou null = é um tipo novo). */
export function similarCaption(t: CaptionTemplate, list: readonly CaptionTemplate[]): CaptionTemplate | null {
  return list.find((x) => x.id !== t.id && captionsLookAlike(t, x)) ?? null;
}

export function editsLookAlike(a: EditTemplate, b: EditTemplate): boolean {
  return a.video.look === b.video.look
    && a.video.momentoPB === b.video.momentoPB
    && a.video.zoom.enabled === b.video.zoom.enabled
    && (!a.video.zoom.enabled || (a.video.zoom.density === b.video.zoom.density && a.video.zoom.strength === b.video.zoom.strength))
    && a.transitions.enabled === b.transitions.enabled
    && (!a.transitions.enabled || a.transitions.style === b.transitions.style)
    && a.sounds.enabled === b.sounds.enabled
    && a.music.enabled === b.music.enabled;
}

/** Primeiro módulo de edição da lista que é parecido (ou null = é novo). */
export function similarEdit(e: EditTemplate, list: readonly EditTemplate[]): EditTemplate | null {
  return list.find((x) => x.id !== e.id && editsLookAlike(e, x)) ?? null;
}
