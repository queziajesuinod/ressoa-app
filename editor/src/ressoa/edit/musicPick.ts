import { musicCreditLine, type MusicCredit } from "../../core/onlineMusic";
import type { EditorAPI, MediaAsset } from "../../core/types";
import { bundledSourceId, bundledTrackFor, findBundledTrack } from "./bundledMusic";
import type { MoodId } from "./music";

// RESSOA (Fase 6d): a MÚSICA ESCOLHIDA para a trilha, por projeto. O modelo de edição guarda só o
// clima e a mixagem; a faixa em si (incluída no app, da busca livre ou do computador) fica aqui.

export type MusicPick =
  | { kind: "bundled"; id: string }
  | ({ kind: "online"; id: string } & MusicCredit)
  | { kind: "file"; path: string; name: string };

const KEY = (projectId: string) => `ressoa.musicPick.${projectId}`;
const text = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Valida uma escolha vinda do armazenamento (nada de caminho relativo ou licença desconhecida). */
export function normalizeMusicPick(input: unknown): MusicPick | null {
  const p = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (p.kind === "bundled") {
    const track = findBundledTrack(p.id);
    return track ? { kind: "bundled", id: track.id } : null;
  }
  if (p.kind === "file") {
    const path = text(p.path, 1000);
    const name = text(p.name, 200);
    const absolute = !!path && (/^[a-z]:[\\/]/i.test(path) || path.startsWith("/") || path.startsWith("\\\\"));
    return absolute && name ? { kind: "file", path: path!, name } : null;
  }
  if (p.kind === "online") {
    const id = text(p.id, 200);
    const title = text(p.title, 200);
    const creator = text(p.creator, 200) ?? "";
    const license = p.license === "CC0" || p.license === "CC BY" ? p.license : null;
    const sourceUrl = text(p.sourceUrl, 500);
    const licenseUrl = text(p.licenseUrl, 500);
    const https = (u: string | null) => !!u && /^https:\/\//i.test(u);
    if (!id || !title || !license || !https(sourceUrl) || !https(licenseUrl)) return null;
    return { kind: "online", id, title, creator, license, sourceUrl: sourceUrl!, licenseUrl: licenseUrl! };
  }
  return null;
}

export function loadMusicPick(projectId: string): MusicPick | null {
  try {
    const raw = localStorage.getItem(KEY(projectId));
    return raw ? normalizeMusicPick(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveMusicPick(projectId: string, pick: MusicPick | null): void {
  if (pick) localStorage.setItem(KEY(projectId), JSON.stringify(pick));
  else localStorage.removeItem(KEY(projectId));
}

/** A música que vale na hora de aplicar: a escolhida, senão a faixa incluída do clima. */
export function effectiveMusicPick(pick: MusicPick | null, mood: MoodId): MusicPick | null {
  if (pick) return pick;
  const track = bundledTrackFor(mood);
  return track ? { kind: "bundled", id: track.id } : null;
}

export function musicPickName(pick: MusicPick): string {
  if (pick.kind === "bundled") return findBundledTrack(pick.id)?.title ?? pick.id;
  return pick.kind === "online" ? pick.title : pick.name;
}

/** Crédito da faixa (obrigatório em CC BY; em CC0 é cortesia). */
export function musicPickCredit(pick: MusicPick): string | null {
  if (pick.kind === "bundled") {
    const track = findBundledTrack(pick.id);
    return track ? musicCreditLine(track) : null;
  }
  return pick.kind === "online" ? musicCreditLine(pick) : null;
}

/** Ganho extra da faixa, para as incluídas soarem no mesmo volume. */
export const musicPickGain = (pick: MusicPick | null): number =>
  pick?.kind === "bundled" ? findBundledTrack(pick.id)?.gain ?? 1 : 1;

type ResolveAPI = Pick<EditorAPI, "downloadOnlineMusic" | "importMedia"> & {
  bundledMusic?: (id: string) => Promise<MediaAsset>;
};

/** A música escolhida como mídia do projeto: reaproveita a que já está nele, senão importa/baixa. */
export async function resolveMusicPick(pick: MusicPick, assets: readonly MediaAsset[], api: ResolveAPI): Promise<MediaAsset> {
  if (pick.kind === "bundled") {
    const track = findBundledTrack(pick.id);
    if (!track || !api.bundledMusic) throw new Error("Essa faixa incluída não está disponível. Escolha outra na aba Trilha.");
    const sourceId = bundledSourceId(track);
    return assets.find((a) => a.musicCredit?.sourceId === sourceId && !a.missing) ?? api.bundledMusic(track.id);
  }
  if (pick.kind === "online") {
    return assets.find((a) => a.musicCredit?.sourceId === pick.id && !a.missing) ?? api.downloadOnlineMusic(pick.id);
  }
  const existing = assets.find((a) => a.path === pick.path && !a.missing);
  if (existing) return existing;
  const [asset] = await api.importMedia([pick.path]);
  if (!asset || asset.kind !== "audio") throw new Error("Não achei a música escolhida no computador. Escolha de novo na aba Trilha.");
  return asset;
}
