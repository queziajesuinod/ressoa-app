// RESSOA (Fase 7): overlays de transição da biblioteca — classificar o fundo, medir o pico, posicionar
// na troca e aplicar com a Edição.
import { describe, expect, it, vi } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset } from "../src/core/types";
import {
  classifyBackground, coverageSummary, hasAlpha, isOverlayCandidate, overlayKind, overlayName, parseFrameLevels,
  parseFrameMetadata, prepArgs, prepFilter,
} from "../electron/ressoa/overlays/overlayPrep";
import {
  accentKinds, applyTransitionsToContent, chooseAccentTimes, joinTimes, overlayClip, TRANSITION_TRACK_NAME,
  type OverlayAccent, type TransitionOptions,
} from "../src/ressoa/edit/transitions";
import { prepareOverlays } from "../src/ressoa/edit/overlayAssets";
import { applyEditToProject, BUILT_IN_EDITS, normalizeEdit } from "../src/ressoa/edit/applyEdit";
import { buildCutsProject } from "../src/ressoa/cuts/buildCutsProject";
import { BUILT_IN_TEMPLATES } from "../src/ressoa/captions/templates";
import type { OverlayItem } from "../src/ressoa/types";

const overlayAsset = (id: string, duration = 2): MediaAsset => ({
  id, name: `ov-${id}`, path: `C:\\lib\\${id}.alpha.webm`, url: "x", kind: "video", duration, width: 720, height: 1280, fps: 30, hasAudio: false,
});
const accent = (id: string, peak = 0.8, duration = 2): OverlayAccent => ({ id, asset: overlayAsset(id, duration), peak });

describe("preparar o overlay", () => {
  it("reconhece transparência pelo formato de pixel ou pela marca do WebM", () => {
    expect(hasAlpha({ pix_fmt: "yuva444p12le" })).toBe(true);
    expect(hasAlpha({ pix_fmt: "rgba" })).toBe(true);
    expect(hasAlpha({ pix_fmt: "yuv420p", tags: { alpha_mode: "1" } })).toBe(true);
    expect(hasAlpha({ pix_fmt: "yuv420p", tags: { ALPHA_MODE: "1" } })).toBe(true);
    expect(hasAlpha({ pix_fmt: "yuv420p" })).toBe(false);
  });

  it("sem transparência vira 'tela' (inclusive film burn que enche o quadro); 'multiplicar' só com fundo branco do começo ao fim", () => {
    const dark = Array.from({ length: 10 }, () => ({ low: 16, avg: 40, high: 200 }));
    const white = Array.from({ length: 10 }, () => ({ low: 120, avg: 230, high: 250 }));
    // Film burn real (5.mov do pacote): começa escuro, estoura em luz quase branca, termina escuro.
    const burn = [{ low: 36, avg: 79, high: 129 }, { low: 88, avg: 211, high: 255 }, { low: 81, avg: 204, high: 253 }, { low: 36, avg: 152, high: 250 }, { low: 254, avg: 255, high: 255 }, { low: 186, avg: 226, high: 255 }, { low: 27, avg: 47, high: 74 }];
    expect(classifyBackground(dark)).toBe("tela");
    expect(classifyBackground(burn)).toBe("tela");
    expect(classifyBackground(white)).toBe("multiplicar");
    expect(classifyBackground([...white.slice(0, 9), { low: 10, avg: 60, high: 200 }])).toBe("tela"); // termina escuro: não é fundo branco
    expect(classifyBackground([])).toBeNull();
  });

  it("filtro: enche o 9:16 e, sem alfa, tira a transparência do brilho (ou do escuro)", () => {
    expect(prepFilter("alfa")).toMatch(/scale=720:1280:force_original_aspect_ratio=increase.*crop=720:1280.*format=yuva420p$/);
    expect(prepFilter("tela")).toContain("a='max(max(r(X,Y),g(X,Y)),b(X,Y))'");
    expect(prepFilter("multiplicar")).toContain("a='255-min(min(r(X,Y),g(X,Y)),b(X,Y))'");
    const args = prepArgs("in.mov", "out.alpha.webm", "alfa");
    expect(args).toEqual(expect.arrayContaining(["-an", "libvpx-vp9", "yuva420p", "-auto-alt-ref", "0"]));
    expect(args[args.length - 1]).toBe("out.alpha.webm");
  });

  it("lê os níveis e a curva de cobertura da saída do ffmpeg", () => {
    const text = [
      "frame:0    pts:0       pts_time:0", "lavfi.signalstats.YLOW=16", "lavfi.signalstats.YAVG=20", "lavfi.signalstats.YHIGH=90",
      "frame:1    pts:33      pts_time:0.033", "lavfi.signalstats.YLOW=17", "lavfi.signalstats.YAVG=25", "lavfi.signalstats.YHIGH=120",
    ].join("\n");
    expect(parseFrameLevels(text)).toEqual([{ low: 16, avg: 20, high: 90 }, { low: 17, avg: 25, high: 120 }]);
    expect(parseFrameMetadata(text, "lavfi.signalstats.YAVG").map((p) => p.t)).toEqual([0, 0.033]);
  });

  it("pico = meio do platô de cobertura; textura quando quase não cobre", () => {
    const curve = [0, 20, 120, 250, 255, 255, 250, 100, 0].map((value, i) => ({ t: i * 0.1, value }));
    const s = coverageSummary(curve);
    expect(s.peak).toBeCloseTo(0.5, 1);
    expect(s.coverage).toBeGreaterThan(0.9);
    expect(overlayKind(2, s.coverage)).toBe("transicao");
    expect(overlayKind(2, 0.2)).toBe("textura");
    expect(overlayKind(15, 1)).toBe("textura");
  });

  it("nomes e extensões", () => {
    expect(overlayName("C:\\packs\\film-clutter-transitions-pack-4k-2023-11-27-05-30-45-utc.mov")).toBe("film-clutter-transitions-pack-4k");
    expect(overlayName("FC TR1.mov")).toBe("FC TR1");
    expect(isOverlayCandidate("x.MOV")).toBe(true);
    expect(isOverlayCandidate("x.png")).toBe(false);
  });
});

describe("overlay na troca", () => {
  it("o pico do overlay cai exatamente na troca", () => {
    const clip = overlayClip(accent("a", 0.8, 2), 10, "t", { fps: 30 }, { start: 0, end: 60 })!;
    expect(clip.start + 0.8).toBeCloseTo(10, 2);
    expect(clip.duration).toBeCloseTo(2, 2);
    expect(clip.muted).toBe(true);
    expect(clip.sourceIn).toBe(0);
  });

  it("perto do começo apara a entrada; perto do limite apara o fim e some suave", () => {
    const early = overlayClip(accent("a", 0.8, 2), 0.3, "t", { fps: 30 }, { start: 0, end: 60 })!;
    expect(early.start).toBe(0);
    expect(early.sourceIn).toBeCloseTo(0.5, 1); // o pico continua em 0,3 s
    const late = overlayClip(accent("a", 0.8, 2), 10, "t", { fps: 30 }, { start: 0, end: 10.5 })!;
    expect(late.start + late.duration).toBeCloseTo(10.5, 2);
    expect(late.fadeOut).toBeGreaterThan(0);
  });

  it("emendas do corte montado entram primeiro nos acentos", () => {
    const videos = [
      { start: 0, duration: 8, sourceIn: 100, speed: 1, assetId: "v" },
      { start: 8, duration: 6, sourceIn: 300, speed: 1, assetId: "v" }, // emenda
      { start: 14, duration: 6, sourceIn: 306, speed: 1, assetId: "v" }, // continua (não é emenda)
    ];
    expect(joinTimes(videos, 30)).toEqual([8]);
    // A emenda (8 s) entra primeiro; 3 e 12 ficam perto demais dela; 18 entra.
    expect(chooseAccentTimes([3, 12, 18], null, 0, 20, 2, [8])).toEqual([8, 18]);
  });

  it("tipos: overlay sem biblioteca cai para painel/flash; misto alterna", () => {
    expect(accentKinds("overlay", 3, true)).toEqual(["overlay", "overlay", "overlay"]);
    expect(accentKinds("overlay", 2, false)).toEqual(["painel", "flash"]);
    expect(accentKinds("misto", 4, true)).toEqual(["overlay", "painel", "overlay", "flash"]);
  });

  it("aplica na faixa Transições, revezando os overlays e sem precisar da cor sólida", () => {
    const content = { width: 1080, height: 1920, fps: 30, background: "#000000", tracks: [{ id: "v1", name: "Vídeo", kind: "video" as const, muted: false, hidden: false, locked: false }], clips: [
      { id: "c1", trackId: "v1", assetId: "src", name: "s", start: 0, duration: 40, sourceIn: 0, speed: 1, volume: 1, muted: false,
        transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipX: false, flipY: false },
        adjustments: { brightness: 0, contrast: 1, saturation: 1, temperature: 0, blur: 0 }, fadeIn: 0, fadeOut: 0, audioFadeIn: 0, audioFadeOut: 0, keyframes: [] },
    ] };
    const options: TransitionOptions = { enabled: true, style: "overlay", color: "#F26B21", maxPerCut: 3 };
    const { content: next, accents, overlaysUsed } = applyTransitionsToContent(content, [8, 20, 32], options, null, "v1", [accent("a"), accent("b")], 1);
    expect(accents).toBe(3);
    expect(overlaysUsed).toEqual(["b", "a", "b"]); // começa pelo "seed"
    const track = next.tracks.find((t) => t.name === TRANSITION_TRACK_NAME)!;
    expect(next.clips.filter((c) => c.trackId === track.id).map((c) => c.assetId)).toEqual(["b", "a", "b"]);
  });
});

describe("aplicar com a Edição", () => {
  const asset: MediaAsset = { id: "a1", name: "c.mp4", path: "C:\\c.mp4", url: "x", kind: "video", duration: 900, width: 1920, height: 1080, fps: 30, hasAudio: true };
  const transcript = Array.from({ length: 1800 }, (_, i) => ({ word: `palavra${i}.`, start: i * 0.45, end: i * 0.45 + 0.35 }));

  it("overlays entram no projeto (uma vez cada) e o projeto continua válido", () => {
    const project = buildCutsProject({ asset, words: transcript, videoType: "culto", projectName: "x", cuts: [{ start: 100, end: 160, title: "A" }, { start: 300, end: 360, title: "B" }] });
    const base = BUILT_IN_EDITS.find((e) => e.id === "pregacao")!;
    const edit = normalizeEdit({ ...base, transitions: { ...base.transitions, style: "overlay", maxPerCut: 3, onJoins: true } }, base);
    const result = applyEditToProject(project, {
      asset, transcript, captionTemplate: BUILT_IN_TEMPLATES[0], edit, scope: "cortes", solidAsset: null,
      overlays: [accent("a"), accent("b")],
    });
    expect(result.accents).toBeGreaterThan(0);
    expect(result.overlays).toBeGreaterThan(0);
    const ids = result.project.assets.map((a) => a.id);
    expect(ids.filter((id) => id === "a" || id === "b").length).toBe(result.overlays);
    expect(() => validateProject(JSON.parse(JSON.stringify(result.project)))).not.toThrow();
  });

  it("normalizeEdit guarda os campos novos e ignora ids estranhos", () => {
    const e = normalizeEdit({ transitions: { enabled: true, style: "misto", color: "#123456", maxPerCut: 2, onJoins: true, overlays: ["0123456789abcdef", "../x"] } });
    expect(e.transitions.style).toBe("misto");
    expect(e.transitions.onJoins).toBe(true);
    expect(e.transitions.overlays).toEqual(["0123456789abcdef"]);
    const old = normalizeEdit(BUILT_IN_EDITS[0]);
    expect("onJoins" in old.transitions).toBe(false);
    expect("overlays" in old.transitions).toBe(false);
  });
});

describe("trazer os overlays da biblioteca", () => {
  const item = (id: string, kind: OverlayItem["kind"], peak = 0.5): OverlayItem => ({ id, name: id, blend: "alfa", kind, duration: 2, peak, coverage: 1, thumbnail: null });
  const api = (items: OverlayItem[]) => ({
    listOverlays: vi.fn(async () => items),
    overlayAsset: vi.fn(async (id: string) => overlayAsset(id)),
  });
  const t = (patch: Partial<TransitionOptions>): TransitionOptions => ({ enabled: true, style: "overlay", color: "#F26B21", maxPerCut: 2, ...patch });

  it("nada marcado: todos os de transição", async () => {
    const out = await prepareOverlays(t({}), api([item("a", "transicao", 0.7), item("b", "textura"), item("c", "transicao")]));
    expect(out.map((o) => o.id)).toEqual(["a", "c"]);
    expect(out[0].peak).toBe(0.7);
  });

  it("marcados: só eles; estilo sem overlay: nenhum", async () => {
    const lib = api([item("a", "transicao"), item("b", "textura")]);
    expect((await prepareOverlays(t({ overlays: ["b"] }), lib)).map((o) => o.id)).toEqual(["b"]);
    expect(await prepareOverlays(t({ style: "painel" }), lib)).toEqual([]);
    expect(await prepareOverlays(t({ enabled: false }), lib)).toEqual([]);
  });

  it("sem nenhum de transição, usa as texturas que houver", async () => {
    expect((await prepareOverlays(t({}), api([item("b", "textura")]))).map((o) => o.id)).toEqual(["b"]);
  });
});
