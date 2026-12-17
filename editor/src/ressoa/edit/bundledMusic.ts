import type { MusicCredit } from "../../core/onlineMusic";
import type { MoodId } from "./music";

// RESSOA (Fase 6d): faixas que vêm DENTRO do app, para a trilha funcionar sem internet.
// As três são do HoliznaCC0, instrumentais, em CC0 1.0 (domínio público), baixadas das páginas
// originais do Free Music Archive em 17/12/2026. Prova e detalhes em public/ressoa-music/LICENCA.md.

export interface BundledTrack extends MusicCredit {
  id: string;
  fileName: string;
  duration: number;
  /** Climas em que esta faixa é a escolhida quando o projeto ainda não tem música. */
  moods: readonly MoodId[];
  /** Ganho para igualar as faixas (-13 LUFS aprox.); a Make Funk vem bem mais alta. */
  gain: number;
}

const CC0 = { creator: "HoliznaCC0", license: "CC0" as const, licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/" };

export const BUNDLED_TRACKS: readonly BundledTrack[] = [
  {
    id: "walking-away", fileName: "walking-away.m4a", duration: 156, moods: ["inspirador", "reflexivo"], gain: 1,
    title: "Walking Away (Lofi, Peaceful, Motivating)", ...CC0,
    sourceUrl: "https://freemusicarchive.org/music/holiznacc0/public-domain-lofi/walking-away-lofi-peaceful-motivating/",
  },
  {
    id: "make-funk", fileName: "make-funk.m4a", duration: 163, moods: ["energetico"], gain: 0.6,
    title: "Make Funk", ...CC0,
    sourceUrl: "https://freemusicarchive.org/music/holiznacc0/bassic/make-funk/",
  },
  {
    id: "happy-dance", fileName: "happy-dance.m4a", duration: 156, moods: ["leve"], gain: 1,
    title: "Happy Dance", ...CC0,
    sourceUrl: "https://freemusicarchive.org/music/holiznacc0/power-pop/happy-dance-2/",
  },
];

export const findBundledTrack = (id: unknown): BundledTrack | undefined =>
  typeof id === "string" ? BUNDLED_TRACKS.find((t) => t.id === id) : undefined;

/** A faixa incluída para o clima, ou nenhuma (Tenso e Épico não têm uma que combine). */
export const bundledTrackFor = (mood: MoodId): BundledTrack | undefined => BUNDLED_TRACKS.find((t) => t.moods.includes(mood));

/** Identificador gravado no musicCredit da mídia, para reaproveitar a faixa já importada. */
export const bundledSourceId = (track: BundledTrack) => `ressoa:${track.id}`;
