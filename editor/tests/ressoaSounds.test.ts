// RESSOA (Fase 6c): sons de efeito colocados sozinhos nos cortes.
import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";
import { applyEditToProject, BUILT_IN_EDITS, normalizeEdit } from "../src/ressoa/edit/applyEdit";
import { synthesizeWav, SYNTH_DURATIONS, type SynthSoundId } from "../src/ressoa/edit/soundSynth";
import {
  applySoundsToContent, findSound, MAX_CINEMA, NO_SOUNDS, planSoundCues, SOUND_BANK, SOUND_TRACK_NAME, soundCalibrationDb,
  soundClip, soundsInUse, type SoundId, type SoundOptions,
} from "../src/ressoa/edit/sounds";

const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 600, width: 1920, height: 1080, fps: 30, hasAudio: true };
const solid: MediaAsset = { id: "s1", name: "solid.png", path: "C:\\solid.png", url: "y", kind: "image", duration: 5, width: 1080, height: 1920, fps: 30, hasAudio: false };
const soundAsset = (id: SoundId, n = 1): MediaAsset => {
  const def = findSound(id)!;
  return { id: `snd-${id}-${n}`, name: def.name, path: `C:\\sons\\${id}.wav`, url: "z", kind: "audio", duration: def.duration, width: 0, height: 0, fps: 0, hasAudio: true };
};
const allSounds = (n = 1) => Object.fromEntries(SOUND_BANK.map((d) => [d.id, soundAsset(d.id, n)])) as Record<SoundId, MediaAsset>;
const transcript = Array.from({ length: 1200 }, (_, i) => {
  const end = i % 6 === 5;
  const question = end && Math.floor(i / 6) % 8 === 3;
  return { word: `palavra${i}${end ? (question ? "?" : ".") : ""}`, start: i * 0.4 + Math.floor(i / 6) * 0.5, end: i * 0.4 + Math.floor(i / 6) * 0.5 + 0.32 };
});
const on = (patch: Partial<SoundOptions> = {}): SoundOptions => ({
  enabled: true, transition: "sound-whoosh", emphasis: "sound-pop", pb: "ressoa-boom", volume: 0.8, maxEmphasis: 6, ...patch,
});

describe("sons sintetizados pelo Ressoa", () => {
  it("geram um WAV válido, sempre igual, sem estourar", () => {
    for (const id of Object.keys(SYNTH_DURATIONS) as SynthSoundId[]) {
      const wav = synthesizeWav(id);
      const view = new DataView(wav.buffer);
      expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
      expect(view.getUint32(24, true)).toBe(48_000);
      expect(view.getUint32(40, true)).toBe(Math.round(SYNTH_DURATIONS[id] * 48_000) * 2);
      let peak = 0;
      for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
      expect(peak).toBeGreaterThan(3000); // tem som
      expect(peak).toBeLessThanOrEqual(Math.round(0.92 * 32767)); // sem clipar
      expect(synthesizeWav(id)).toEqual(wav); // determinístico
    }
  });
});

describe("onde tocar os sons", () => {
  it("P&B primeiro, transições depois, destaques espaçados e sem encavalar", () => {
    const cues = planSoundCues({
      options: on(), start: 0, end: 40, accentTimes: [8, 22], beatTimes: [], pbStart: 15,
      emphasisTimes: [0.1, 3, 4, 8.2, 12, 15.3, 30, 31, 39.9],
    });
    expect(cues.find((c) => c.kind === "pb")?.at).toBe(15);
    expect(cues.filter((c) => c.kind === "transicao").map((c) => c.at)).toEqual([8, 22]);
    const marks = cues.filter((c) => c.kind === "destaque").map((c) => c.at);
    expect(marks).toEqual([3, 12, 30]); // 0.1 e 39.9 colados nas bordas; 4 perto de 3; 8.2 e 15.3 em cima de outros
    for (let i = 1; i < cues.length; i++) expect(cues[i].at - cues[i - 1].at).toBeGreaterThanOrEqual(0.6);
  });

  it(`no máximo ${MAX_CINEMA} sons de cinema por corte`, () => {
    const cues = planSoundCues({
      options: on({ emphasis: "ressoa-boom" }), start: 0, end: 60, accentTimes: [10, 20, 30, 40], beatTimes: [], pbStart: 5,
      emphasisTimes: [15, 25, 35, 45],
    });
    expect(cues.filter((c) => findSound(c.sound)!.cinema)).toHaveLength(MAX_CINEMA);
  });

  it("sem transição colocada, usa as 2 trocas de enquadramento mais espaçadas", () => {
    const cues = planSoundCues({
      options: on({ emphasis: "nenhum", pb: "nenhum" }), start: 0, end: 40, accentTimes: [], beatTimes: [0.5, 3, 5, 9, 12, 20], pbStart: null, emphasisTimes: [],
    });
    expect(cues.map((c) => c.at)).toEqual([3, 9]);
  });

  it("desligado ou com tudo em Nenhum, não põe nada", () => {
    const base = { start: 0, end: 40, accentTimes: [10], beatTimes: [], pbStart: 20, emphasisTimes: [5, 15] };
    expect(planSoundCues({ ...base, options: NO_SOUNDS })).toEqual([]);
    expect(planSoundCues({ ...base, options: on({ transition: "nenhum", emphasis: "nenhum", pb: "nenhum" }) })).toEqual([]);
    expect(soundsInUse(on({ transition: "nenhum", pb: "nenhum", emphasis: "sound-pop", maxEmphasis: 0 }))).toEqual([]);
    expect(soundsInUse(on({ pb: "sound-whoosh" }))).toEqual(["sound-whoosh", "sound-pop"]);
  });
});

describe("som no timeline", () => {
  it("o ponto forte cai no instante marcado; nas bordas o som é cortado", () => {
    const whoosh = soundAsset("sound-whoosh");
    const clip = soundClip({ sound: "sound-whoosh", at: 10, kind: "transicao" }, whoosh, "t", on(), { start: 0, end: 40 }, 30)!;
    expect(clip.start + findSound("sound-whoosh")!.peak).toBeCloseTo(10, 1);
    expect(clip.volume).toBeCloseTo(0.8, 3); // o volume da aba Sons
    expect(clip.audioGainDb).toBe(soundCalibrationDb(findSound("sound-whoosh")!)); // calibração medida: whoosh −14 → alvo −21 = −7 dB
    expect(clip.audioGainDb).toBe(-7);
    const early = soundClip({ sound: "sound-whoosh", at: 0.3, kind: "transicao" }, whoosh, "t", on(), { start: 0, end: 40 }, 30)!;
    expect(early.start).toBe(0);
    expect(early.sourceIn).toBeCloseTo(0.1, 5);
    const late = soundClip({ sound: "sound-chime", at: 39.5, kind: "destaque" }, soundAsset("sound-chime"), "t", on(), { start: 0, end: 40 }, 30)!;
    expect(late.start + late.duration).toBeLessThanOrEqual(40 + 1e-6);
  });

  it("a faixa Efeitos sonoros é trocada (não acumula) e some quando desliga", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }] });
    const content = { width: project.width, height: project.height, fps: project.fps, background: project.background, tracks: project.tracks, clips: project.clips };
    const cues = [{ sound: "sound-pop" as const, at: 5, kind: "destaque" as const }];
    const once = applySoundsToContent(content, cues, allSounds(), on(), { start: 0, end: 45 });
    const twice = applySoundsToContent(once.content, cues, allSounds(), on(), { start: 0, end: 45 });
    const track = twice.content.tracks.filter((t) => t.name === SOUND_TRACK_NAME);
    expect(track).toHaveLength(1);
    expect(track[0].kind).toBe("audio");
    expect(twice.content.clips.filter((c) => c.trackId === track[0].id)).toHaveLength(1);
    const off = applySoundsToContent(twice.content, cues, allSounds(), NO_SOUNDS, { start: 0, end: 45 });
    expect(off.content.clips.filter((c) => c.trackId === track[0].id)).toHaveLength(0);
  });
});

describe("modelo de edição com sons", () => {
  const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 145, title: "A" }, { start: 200, end: 250, title: "B" }] });
  const intenso = BUILT_IN_EDITS.find((e) => e.id === "intenso")!;
  const run = (p: typeof project, n = 1) => applyEditToProject(p, {
    asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: intenso, scope: "cortes", solidAsset: solid, soundAssets: allSounds(n),
  });

  it("Intenso: põe sons em todos os cortes, projeto válido, reaplicar não duplica faixa nem som", () => {
    const once = run(project);
    expect(once.sounds).toBeGreaterThan(0);
    expect(() => validateProject(once.project)).not.toThrow();
    // Na segunda vez o mesmo arquivo de som chega com outro id: o do projeto é reaproveitado.
    const twice = run(once.project, 2);
    expect(twice.sounds).toBe(once.sounds);
    expect(twice.project.assets.filter((a) => a.kind === "audio")).toHaveLength(once.project.assets.filter((a) => a.kind === "audio").length);
    for (const t of twice.project.otherTimelines ?? []) {
      expect(t.tracks.filter((tr) => tr.name === SOUND_TRACK_NAME).length).toBeLessThanOrEqual(1);
    }
    const ids = new Set(twice.project.assets.map((a) => a.id));
    const used = [...twice.project.clips, ...(twice.project.otherTimelines ?? []).flatMap((t) => t.clips)].map((c) => c.assetId).filter(Boolean);
    for (const id of used) expect(ids.has(id!)).toBe(true);
  });

  it("Sem efeitos tira os sons aplicados antes", () => {
    const once = run(project);
    const none = applyEditToProject(once.project, {
      asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit: BUILT_IN_EDITS.find((e) => e.id === "sem-efeitos")!, scope: "cortes", soundAssets: {},
    });
    expect(none.sounds).toBe(0);
    const clips = [...none.project.clips, ...(none.project.otherTimelines ?? []).flatMap((t) => t.clips)];
    const soundTracks = new Set([none.project, ...(none.project.otherTimelines ?? [])].flatMap((t) => t.tracks).filter((t) => t.name === SOUND_TRACK_NAME).map((t) => t.id));
    expect(clips.filter((c) => soundTracks.has(c.trackId))).toHaveLength(0);
  });

  it("modelos salvos antes da 6c: o pronto volta com os sons dele; o próprio fica sem som; lixo é corrigido", () => {
    const { sounds: _a, ...oldPregacao } = BUILT_IN_EDITS[0];
    expect(normalizeEdit(oldPregacao).sounds).toEqual(BUILT_IN_EDITS[0].sounds);
    const { sounds: _b, ...oldCustom } = { ...BUILT_IN_EDITS[0], id: "meu" };
    expect(normalizeEdit(oldCustom).sounds.enabled).toBe(false);
    const bad = normalizeEdit({ ...BUILT_IN_EDITS[0], sounds: { enabled: true, transition: "../../x.wav", emphasis: "nenhum", pb: 5, volume: 9, maxEmphasis: -3 } });
    expect(bad.sounds).toMatchObject({ transition: BUILT_IN_EDITS[0].sounds.transition, emphasis: "nenhum", volume: 1, maxEmphasis: 0 });
  });

  it("todo som dos modelos prontos existe no banco", () => {
    for (const e of BUILT_IN_EDITS) for (const id of soundsInUse(e.sounds)) expect(findSound(id)).toBeDefined();
  });
});
