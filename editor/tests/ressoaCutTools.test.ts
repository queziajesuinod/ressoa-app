import { beforeEach, describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset, Project } from "../src/core/types";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";
import { MUSIC_TRACK_NAME } from "../src/ressoa/edit/music";
import { SOUND_TRACK_NAME } from "../src/ressoa/edit/sounds";
import { cutRange, placeMusicInCut, placeSoundAt } from "../src/ressoa/tools/cutAudio";
import {
  addSermonText, EMPTY_SERMON_INFO, hookFromTimeline, loadSermonInfo, normalizeSermonInfo, saveSermonInfo,
  SERMON_TEXTS, TEXT_TRACK_NAME, wrapLines, type SermonInfo, type SermonTextContext,
} from "../src/ressoa/tools/sermonText";

// RESSOA: Ferramentas › Texto (modelos de corte de pregação) e Áudio (trilha e sons direto no corte).

const video: MediaAsset = {
  id: "v1", name: "culto.mp4", path: "C:\\v\\culto.mp4", url: "reacut-media://v1",
  kind: "video", duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const music: MediaAsset = { id: "m1", name: "walking-away.m4a", path: "C:\\m\\walking-away.m4a", url: "reacut-media://m1", kind: "audio", duration: 156, width: 0, height: 0, fps: 30, hasAudio: true };
const whoosh: MediaAsset = { id: "s1", name: "sound-whoosh.wav", path: "C:\\s\\sound-whoosh.wav", url: "reacut-media://s1", kind: "audio", duration: 0.8, width: 0, height: 0, fps: 30, hasAudio: true };
const words = Array.from({ length: 40 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));

const project = (): Project => buildSingleCutProject({ asset: video, words, projectName: "teste" });
const fonts = { base: { family: "Inter", weight: 800, italic: false, color: "#fff" }, emphasis: { family: "Fraunces", weight: 600, italic: true, color: "#fff" } };
const info: SermonInfo = { ...EMPTY_SERMON_INFO, speaker: "Pr. João", church: "Igreja Ressoa", series: "Série Milagres", handle: "ressoa", verse: "Encham de água essas talhas. E encheram-nas até em cima.", reference: "João 2:7" };
const ctx = (p: Project, patch: Partial<SermonTextContext> = {}): SermonTextContext => {
  const range = cutRange(p, video.id);
  return { width: p.width, height: p.height, fps: p.fps, playhead: 5, end: range.end, hook: "Quem enche as talhas do milagre?", fonts, ...patch };
};

describe("textos prontos para corte", () => {
  it("cada modelo vira um texto válido na faixa Textos, acima da legenda", () => {
    let p = project();
    for (const t of SERMON_TEXTS) p = addSermonText(p, t.id, info, ctx(p)).project;
    expect(() => validateProject(p)).not.toThrow();
    expect(p.tracks[0].name).toBe(TEXT_TRACK_NAME);
    expect(p.tracks.filter((t) => t.name === TEXT_TRACK_NAME)).toHaveLength(1);
    const texts = p.clips.filter((c) => c.trackId === p.tracks[0].id);
    expect(texts).toHaveLength(SERMON_TEXTS.length);
    for (const c of texts) {
      expect(c.start).toBeGreaterThanOrEqual(0);
      expect(c.start + c.duration).toBeLessThanOrEqual(cutRange(p, video.id).end + 1e-6);
      expect(c.transform.y).toBeLessThan(0); // tudo na metade de cima: a legenda fica embaixo
    }
  });

  it("gancho e série entram no início; chamadas nos 3 últimos segundos; o resto no ponto atual", () => {
    const p = project();
    const end = cutRange(p, video.id).end;
    const at = (kind: Parameters<typeof addSermonText>[1]) => addSermonText(p, kind, info, ctx(p)).clip;
    expect(at("gancho").start).toBe(0);
    expect(at("gancho").text?.text).toBe("QUEM ENCHE AS\nTALHAS DO MILAGRE?");
    expect(at("serie").start).toBe(0);
    expect(at("nome").start).toBe(5);
    expect(at("nome").text?.text).toBe("PR. JOÃO\nIgreja Ressoa");
    expect(at("versiculo").text?.text).toContain("— João 2:7");
    expect(at("siga").text?.text).toBe("SIGA @ressoa\nPARA MAIS");
    for (const k of ["siga", "amem", "envie"] as const) {
      const c = at(k);
      expect(c.start).toBeCloseTo(end - 3, 1);
      expect(c.start + c.duration).toBeCloseTo(end, 1);
    }
  });

  it("usa as fontes da legenda e escala para o tamanho do projeto", () => {
    const p = project();
    const c = addSermonText(p, "gancho", info, ctx(p)).clip;
    expect(c.text?.fontFamily).toBe("Inter");
    expect(c.text?.fontSize).toBe(Math.round(78 * Math.min(p.width / 1080, p.height / 1920)));
    expect(addSermonText(p, "versiculo", info, ctx(p)).clip.text?.fontFamily).toBe("Fraunces");
    expect(c.keyframes.some((k) => k.property === "scale")).toBe(true);
  });

  it("avisa com clareza quando falta um dado", () => {
    const p = project();
    expect(() => addSermonText(p, "nome", EMPTY_SERMON_INFO, ctx(p))).toThrow(/quem fala/);
    expect(() => addSermonText(p, "versiculo", EMPTY_SERMON_INFO, ctx(p))).toThrow(/versículo/);
    expect(() => addSermonText(p, "serie", EMPTY_SERMON_INFO, ctx(p))).toThrow(/série/);
    expect(() => addSermonText(p, "gancho", info, ctx(p, { hook: " " }))).toThrow(/título/);
    expect(addSermonText(p, "siga", EMPTY_SERMON_INFO, ctx(p)).clip.text?.text).toBe("SIGA PARA MAIS");
  });

  it("título do corte, quebra de linha e dados guardados", () => {
    expect(hookFromTimeline("3 — Jesus não disse: quem merece")).toBe("Jesus não disse: quem merece");
    expect(hookFromTimeline("Corte 3 — Mil recusas antes do primeiro contrato")).toBe("Mil recusas antes do primeiro contrato");
    expect(hookFromTimeline(undefined)).toBe("");
    expect(wrapLines("um dois três quatro cinco", 9)).toBe("um dois\ntrês\nquatro\ncinco");
    expect(normalizeSermonInfo({ speaker: 42, church: "x".repeat(200) })).toEqual({ ...EMPTY_SERMON_INFO, church: "x".repeat(80) });
  });
});

describe("dados do corte por projeto", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: () => null, length: 0 } as Storage;
  });
  it("guarda e lê de volta; lixo vira vazio", () => {
    saveSermonInfo("p1", info);
    expect(loadSermonInfo("p1")).toEqual(info);
    expect(loadSermonInfo("p2")).toEqual(EMPTY_SERMON_INFO);
    localStorage.setItem("ressoa.textInfo.p3", "{quebrado");
    expect(loadSermonInfo("p3")).toEqual(EMPTY_SERMON_INFO);
  });
});

describe("áudio direto no corte", () => {
  it("a trilha cobre o corte inteiro na faixa Trilha e abaixa na fala", () => {
    const p = project();
    const range = cutRange(p, video.id);
    const tl = words.map((w) => ({ start: w.start, end: w.end }));
    const out = placeMusicInCut(p, music, { videoAssetId: video.id, words: tl, pauses: [], mood: "inspirador", gain: 1 });
    expect(out.placed).toBe(true);
    expect(() => validateProject(out.project)).not.toThrow();
    expect(out.project.assets.filter((a) => a.id === music.id)).toHaveLength(1);
    const track = out.project.tracks.find((t) => t.name === MUSIC_TRACK_NAME)!;
    const clips = out.project.clips.filter((c) => c.trackId === track.id);
    expect(clips.length).toBeGreaterThan(0);
    expect(Math.min(...clips.map((c) => c.start))).toBeCloseTo(range.start, 1);
    expect(Math.max(...clips.map((c) => c.start + c.duration))).toBeCloseTo(range.end, 1);
    // De novo: troca a trilha, não empilha.
    const again = placeMusicInCut(out.project, music, { videoAssetId: video.id, words: tl, pauses: [], mood: "inspirador", gain: 1 });
    expect(again.project.tracks.filter((t) => t.name === MUSIC_TRACK_NAME)).toHaveLength(1);
    expect(again.project.assets.filter((a) => a.id === music.id)).toHaveLength(1);
  });

  it("sem vídeo no corte, não põe trilha", () => {
    const p = { ...project(), clips: [] };
    expect(() => placeMusicInCut(p, music, { videoAssetId: video.id, words: [], pauses: [], mood: "leve", gain: 1 })).toThrow(/Abra um corte/);
  });

  it("o som entra com o ponto forte no ponto atual, calibrado, na faixa Efeitos sonoros", () => {
    const p = project();
    const first = placeSoundAt(p, whoosh, "sound-whoosh", 6);
    expect(() => validateProject(first.project)).not.toThrow();
    expect(first.clip.start).toBeCloseTo(6 - 0.4, 2); // o whoosh tem o pico em 0,4 s
    expect(first.clip.audioGainDb).toBeDefined();
    const second = placeSoundAt(first.project, whoosh, "sound-whoosh", 10);
    expect(second.project.tracks.filter((t) => t.name === SOUND_TRACK_NAME)).toHaveLength(1);
    expect(second.project.assets.filter((a) => a.id === whoosh.id)).toHaveLength(1);
    expect(second.project.clips.filter((c) => c.assetId === whoosh.id)).toHaveLength(2);
  });
});
