// RESSOA (Fase 6d): trilha de fundo com ducking pelas falas, escolha da música e volume das redes.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { duckingEnvelope, duckingGain, MAX_DUCK_REGIONS } from "../src/core/audioMix";
import { validateProject } from "../src/core/model";
import type { ExportOptions, ExportProgress, MediaAsset, Project } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";
import { applyEditToProject, BUILT_IN_EDITS, normalizeEdit } from "../src/ressoa/edit/applyEdit";
import { applyMusicToContent, MOODS, MUSIC_TRACK_NAME, musicClips, NO_MUSIC, speechRegions, type MusicOptions } from "../src/ressoa/edit/music";
import { BUNDLED_TRACKS, bundledSourceId, bundledTrackFor, findBundledTrack } from "../src/ressoa/edit/bundledMusic";
import { effectiveMusicPick, musicPickCredit, musicPickGain, musicPickName, normalizeMusicPick, resolveMusicPick } from "../src/ressoa/edit/musicPick";
import { cutCards } from "../src/ressoa/workspace/cuts";
import { publishCuts, SOCIAL_LUFS } from "../src/ressoa/workspace/publish";

const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
const song = (duration: number, n = 1): MediaAsset => ({ id: `m${n}`, name: "Faixa", path: "C:\\musicas\\faixa.mp3", url: "m", kind: "audio", duration, width: 0, height: 0, fps: 0, hasAudio: true });
const transcript = Array.from({ length: 1200 }, (_, i) => {
  const end = i % 6 === 5;
  const question = end && Math.floor(i / 6) % 8 === 3;
  return { word: `palavra${i}${end ? (question ? "?" : ".") : ""}`, start: i * 0.4 + Math.floor(i / 6) * 0.5, end: i * 0.4 + Math.floor(i / 6) * 0.5 + 0.32 };
});
const on: MusicOptions = { enabled: true, mood: "reflexivo", volume: 0.5, duckDb: 13, fadeIn: 0.6, fadeOut: 1.5 };
const contentOf = (p: Project) => ({ width: p.width, height: p.height, fps: p.fps, background: p.background, tracks: p.tracks, clips: p.clips });

describe("ducking pelas falas", () => {
  it("junta pausas curtas, respeita o corte e o limite de trechos", () => {
    const words = [{ start: 1, end: 1.3 }, { start: 1.5, end: 2 }, { start: 3, end: 3.4 }, { start: -1, end: 0.2 }, { start: 9.8, end: 11 }];
    expect(speechRegions(words, 0, 10)).toEqual([{ start: 0, end: 0.2 }, { start: 1, end: 2 }, { start: 3, end: 3.4 }, { start: 9.8, end: 10 }]);
    const many = Array.from({ length: 2000 }, (_, i) => ({ start: i * 2, end: i * 2 + 0.5 }));
    expect(speechRegions(many, 0, 4000).length).toBeLessThanOrEqual(MAX_DUCK_REGIONS);
  });

  it("a música fica abaixada durante a fala e volta na pausa", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const { content } = applyMusicToContent(contentOf(project), song(300), on, { start: 0, end: 45 }, [{ start: 2, end: 6 }, { start: 10, end: 12 }]);
    const track = content.tracks.find((t) => t.name === MUSIC_TRACK_NAME)!;
    const env = duckingEnvelope(track.audioDucking!);
    expect(duckingGain(env, 4)).toBeCloseTo(10 ** (-13 / 20), 3);
    expect(duckingGain(env, 8)).toBe(1);
  });
});

describe("música no corte", () => {
  it("música longa: um pedaço com entrada e saída suaves", () => {
    const clips = musicClips(song(300), "t", on, { start: 0, end: 45 }, 30);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ start: 0, duration: 45, sourceIn: 0, volume: 0.5, audioFadeIn: 0.6, audioFadeOut: 1.5 });
  });

  it("música curta repete até o fim do corte, com emendas suaves", () => {
    const clips = musicClips(song(20), "t", on, { start: 0, end: 45 }, 30);
    expect(clips.map((c) => c.duration)).toEqual([20, 20, 5]);
    expect(clips[1].start).toBe(20);
    expect(clips[1].audioFadeIn).toBeCloseTo(0.4);
    expect(clips[2].audioFadeOut).toBeLessThanOrEqual(2.5);
    expect(musicClips(song(1), "t", on, { start: 0, end: 45 }, 30)).toEqual([]); // curta demais para repetir
  });

  it("faixa Trilha: troca sem acumular; ligada sem música não mexe; desligada limpa", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const range = { start: 0, end: 45 };
    const once = applyMusicToContent(contentOf(project), song(300), on, range, []).content;
    const twice = applyMusicToContent(once, song(300), on, range, []).content;
    const tracks = twice.tracks.filter((t) => t.name === MUSIC_TRACK_NAME);
    expect(tracks).toHaveLength(1);
    expect(twice.clips.filter((c) => c.trackId === tracks[0].id)).toHaveLength(1);
    expect(applyMusicToContent(twice, null, on, range, []).content).toBe(twice);
    const off = applyMusicToContent(twice, null, NO_MUSIC, range, []).content;
    expect(off.clips.filter((c) => c.trackId === tracks[0].id)).toHaveLength(0);
  });
});

describe("modelo de edição com trilha", () => {
  const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }, { start: 200, end: 250, title: "B" }] });
  const calmo = BUILT_IN_EDITS.find((e) => e.id === "calmo")!;
  const run = (p: Project, music: MediaAsset | null) => applyEditToProject(p, {
    asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: calmo, scope: "cortes", musicAsset: music,
  });

  it("põe a trilha em todos os cortes com ducking válido; reaplicar não duplica a música", () => {
    const once = run(project, song(300, 1));
    expect(once.music).toBe(2);
    expect(() => validateProject(once.project)).not.toThrow();
    const twice = run(once.project, song(300, 2)); // mesmo arquivo, outro id: reaproveita o do projeto
    expect(twice.project.assets.filter((a) => a.kind === "audio")).toHaveLength(1);
    for (const t of [twice.project, ...(twice.project.otherTimelines ?? [])]) {
      const track = t.tracks.find((x) => x.name === MUSIC_TRACK_NAME);
      if (!track) continue;
      expect(track.audioDucking?.regions.length).toBeGreaterThan(0);
      expect(t.clips.filter((c) => c.trackId === track.id).every((c) => c.assetId === "m1")).toBe(true);
    }
  });

  it("todo modelo pronto tem um clima válido; os salvos antes da 6d ganham a trilha do pronto", () => {
    for (const e of BUILT_IN_EDITS) expect(MOODS.some((m) => m.id === e.music.mood)).toBe(true);
    const { music: _m, ...old } = BUILT_IN_EDITS[0];
    expect(normalizeEdit(old).music).toEqual(BUILT_IN_EDITS[0].music);
    const bad = normalizeEdit({ ...BUILT_IN_EDITS[0], music: { enabled: true, mood: "rock", volume: 5, duckDb: 99, fadeIn: -1, fadeOut: "x" } });
    expect(bad.music).toMatchObject({ mood: BUILT_IN_EDITS[0].music.mood, volume: 1, duckDb: 24, fadeIn: 0, fadeOut: BUILT_IN_EDITS[0].music.fadeOut });
  });
});

describe("música escolhida", () => {
  it("só aceita caminho absoluto e licença conhecida com links https", () => {
    expect(normalizeMusicPick({ kind: "file", path: "C:\\m\\a.mp3", name: "a.mp3" })).toEqual({ kind: "file", path: "C:\\m\\a.mp3", name: "a.mp3" });
    expect(normalizeMusicPick({ kind: "file", path: "..\\a.mp3", name: "a" })).toBeNull();
    const online = { kind: "online", id: "i:1", title: "T", creator: "C", license: "CC BY", sourceUrl: "https://x", licenseUrl: "https://y" };
    expect(normalizeMusicPick(online)).toEqual(online);
    expect(normalizeMusicPick({ ...online, license: "MIT" })).toBeNull();
    expect(normalizeMusicPick({ ...online, sourceUrl: "javascript:alert(1)" })).toBeNull();
  });

  it("reaproveita a música já no projeto; senão baixa ou importa", async () => {
    const calls: string[] = [];
    const api = {
      downloadOnlineMusic: async (id: string) => { calls.push(`baixar ${id}`); return { ...song(100), id: "novo" }; },
      importMedia: async (paths?: string[]) => { calls.push(`importar ${paths?.[0]}`); return [{ ...song(100), id: "arq" }]; },
    };
    const inProject = { ...song(100), id: "ja", musicCredit: { sourceId: "i:1", title: "T", creator: "C", sourceUrl: "https://x", license: "CC0" as const, licenseUrl: "https://y" } };
    expect((await resolveMusicPick({ kind: "online", id: "i:1", title: "T", creator: "C", license: "CC0", sourceUrl: "https://x", licenseUrl: "https://y" }, [inProject], api)).id).toBe("ja");
    expect((await resolveMusicPick({ kind: "online", id: "i:2", title: "T", creator: "C", license: "CC0", sourceUrl: "https://x", licenseUrl: "https://y" }, [inProject], api)).id).toBe("novo");
    expect((await resolveMusicPick({ kind: "file", path: "D:\\b.mp3", name: "b" }, [], api)).id).toBe("arq");
    expect(calls).toEqual(["baixar i:2", "importar D:\\b.mp3"]);
    await expect(resolveMusicPick({ kind: "file", path: "D:\\v.mp4", name: "v" }, [], { ...api, importMedia: async () => [asset] })).rejects.toThrow(/Escolha de novo/);
  });
});

describe("volume padrão das redes", () => {
  it(`Publicar pede ${SOCIAL_LUFS} LUFS só quando marcado`, async () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const seen: ExportOptions[] = [];
    const listeners = new Set<(e: ExportProgress) => void>();
    const api = {
      publishFolder: async (names: string[]) => ({ folder: "D:\\C", paths: names.map((x) => `D:\\C\\${x}.mp4`) }),
      onExportProgress: (cb: (e: ExportProgress) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
      exportProject: async (_p: Project, options: ExportOptions) => {
        seen.push(options);
        setTimeout(() => listeners.forEach((l) => l({ jobId: "j", progress: 1, status: "complete" })), 0);
        return { jobId: "j" };
      },
    };
    const ids = [cutCards(project, {})[0].id];
    await publishCuts({ api: api as never, project, statuses: {}, ids, quality: "high", onProgress: () => {}, isCancelled: () => false, loudness: true });
    await publishCuts({ api: api as never, project, statuses: {}, ids, quality: "high", onProgress: () => {}, isCancelled: () => false });
    expect(seen.map((o) => o.loudnessLufs)).toEqual([SOCIAL_LUFS, undefined]);
  });
});

describe("faixas incluídas no app", () => {
  it("cada faixa existe em public/ressoa-music, é CC0 com links https e tem clima válido", () => {
    for (const t of BUNDLED_TRACKS) {
      expect(existsSync(join(__dirname, "../public/ressoa-music", t.fileName))).toBe(true);
      expect(t.license).toBe("CC0");
      expect(t.sourceUrl).toMatch(/^https:\/\/freemusicarchive\.org\//);
      expect(t.moods.every((m) => MOODS.some((x) => x.id === m))).toBe(true);
    }
    expect(existsSync(join(__dirname, "../public/ressoa-music/LICENCA.md"))).toBe(true);
  });

  it("sem escolha, vale a faixa do clima; Tenso e Épico ficam sem; a escolha manda", () => {
    expect(effectiveMusicPick(null, "reflexivo")).toEqual({ kind: "bundled", id: "walking-away" });
    expect(effectiveMusicPick(null, "energetico")).toEqual({ kind: "bundled", id: "make-funk" });
    expect(effectiveMusicPick(null, "tenso")).toBeNull();
    expect(bundledTrackFor("epico")).toBeUndefined();
    const file = { kind: "file" as const, path: "D:\\a.mp3", name: "a" };
    expect(effectiveMusicPick(file, "leve")).toBe(file);
    expect(musicPickGain({ kind: "bundled", id: "make-funk" })).toBe(0.6);
    expect(musicPickGain(file)).toBe(1);
  });

  it("valida o id, dá nome e crédito, e reaproveita a faixa já importada", async () => {
    expect(normalizeMusicPick({ kind: "bundled", id: "happy-dance" })).toEqual({ kind: "bundled", id: "happy-dance" });
    expect(normalizeMusicPick({ kind: "bundled", id: "../x" })).toBeNull();
    const pick = { kind: "bundled" as const, id: "happy-dance" };
    expect(musicPickName(pick)).toBe("Happy Dance");
    expect(musicPickCredit(pick)).toContain("HoliznaCC0");
    const fresh = { ...song(156, 7), id: "novo" };
    const api = { downloadOnlineMusic: async () => fresh, importMedia: async () => [fresh], bundledMusic: async () => fresh };
    const track = findBundledTrack("happy-dance")!;
    const inProject = { ...song(156, 8), id: "ja", musicCredit: { sourceId: bundledSourceId(track), title: track.title, creator: track.creator, license: track.license, sourceUrl: track.sourceUrl, licenseUrl: track.licenseUrl } };
    expect((await resolveMusicPick(pick, [inProject], api)).id).toBe("ja");
    expect((await resolveMusicPick(pick, [], api)).id).toBe("novo");
    await expect(resolveMusicPick(pick, [], { ...api, bundledMusic: undefined })).rejects.toThrow(/não está disponível/);
    const base = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const project = validateProject({ ...base, assets: [...base.assets, inProject] });
    expect(project.assets.find((a) => a.id === "ja")?.musicCredit?.sourceId).toBe("ressoa:happy-dance");
  });
});
