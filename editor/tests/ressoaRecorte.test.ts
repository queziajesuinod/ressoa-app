import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { MediaAsset, Project, TimelineContent } from "../src/core/types";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";
import {
  applyRecorteToContent, BACKGROUND_TRACK, classifyShots, DEFAULT_RECORTE, frameFor, introOutro, MIN_SHOT_SECONDS,
  addPopOutClips, normalizeRecorte, PERSON_TRACK, placement, popOutRequests, popFit, popOutWindow, RECORTE_PRESETS, removeRecorteFromContent, type FaceSample, type RecorteSettings,
} from "../src/ressoa/edit/recorte";
import { applyVideoEffectsToContent } from "../src/ressoa/edit/videoEffects";
import { applyRecorteToProject, MAX_FACE_SAMPLES, recorteSampleTimes, removeRecorteFromProject, timelineWords } from "../src/ressoa/edit/recorteProject";
import { buildCutsProject, FULL_VIDEO_TIMELINE_NAME } from "../src/ressoa/cuts/buildCutsProject";

// RESSOA: Recorte — vídeo numa caixa arredondada sobre fundo de cor/imagem, caixa alta no plano fechado e
// larga no aberto, cortando a faixa do vídeo onde vinha o texto antigo.

const asset: MediaAsset = {
  id: "v1", name: "culto.mp4", path: "C:\\v\\culto.mp4", url: "reacut-media://v1",
  kind: "video", duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const image: MediaAsset = { id: "img", name: "fundo.jpg", path: "C:\\v\\fundo.jpg", url: "reacut-media://img", kind: "image", duration: 5, width: 1000, height: 1000, fps: 30, hasAudio: false };
const words = Array.from({ length: 40 }, (_, i) => ({ word: i === 4 ? "milagre." : i === 33 ? "fé." : `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));

function project(): Project {
  return buildSingleCutProject({ asset, words, projectName: "teste" });
}
const close = (t: number): FaceSample => ({ t, face: { x: 0.45, y: 0.15, width: 0.12, height: 0.2 } });
const wide = (t: number): FaceSample => ({ t, face: { x: 0.48, y: 0.3, width: 0.03, height: 0.05 } });
const settings = (patch: Partial<RecorteSettings> = {}): RecorteSettings => ({ ...DEFAULT_RECORTE, ...patch });
const videosOf = (c: TimelineContent) => c.clips.filter((x) => x.assetId === asset.id).sort((a, b) => a.start - b.start);

describe("planos (caixa automática)", () => {
  it("rosto grande = caixa alta; rosto pequeno = larga; troca no meio entre as amostras", () => {
    const samples = [...[0, 1, 2, 3, 4].map(close), ...[5, 6, 7, 8, 9].map(wide)];
    const shots = classifyShots(samples, { start: 0, end: 10 }, "auto");
    expect(shots.map((s) => s.shape)).toEqual(["alta", "larga"]);
    expect(shots[0].end).toBeCloseTo(4.5, 5);
    expect(shots[1]).toMatchObject({ start: 4.5, end: 10 });
  });

  it("um quadro solto (ou um plano mais curto que o mínimo) não troca a caixa", () => {
    const samples = [0, 1, 2, 3, 4, 5, 6].map((t) => (t === 3 ? wide(t) : close(t)));
    expect(classifyShots(samples, { start: 0, end: 7 }, "auto").map((s) => s.shape)).toEqual(["alta"]);
    const blip = [...[0, 1, 2, 3].map(close), wide(4), wide(4.5), ...[5, 6, 7, 8].map(close)];
    const shots = classifyShots(blip, { start: 0, end: 9 }, "auto");
    expect(shots.map((s) => s.shape)).toEqual(["alta"]);
    expect(MIN_SHOT_SECONDS).toBeGreaterThan(1);
  });

  it("caixa escolhida à mão vale para o trecho todo; sem análise, caixa alta", () => {
    expect(classifyShots([wide(1)], { start: 0, end: 5 }, "quadrada")).toEqual([{ start: 0, end: 5, shape: "quadrada" }]);
    expect(classifyShots([], { start: 0, end: 5 }, "auto")).toEqual([{ start: 0, end: 5, shape: "alta" }]);
  });
});

describe("posição do vídeo na caixa", () => {
  it("o vídeo sempre cobre a caixa, mesmo com o rosto no canto", () => {
    const frame = frameFor("alta", DEFAULT_RECORTE);
    const canvas = { width: 1080, height: 1920 };
    const box = { x: frame.x * 1080, y: frame.y * 1920, w: frame.width * 1080, h: frame.height * 1920 };
    const layer = { width: 1920, height: 1080 * 0.8 };
    for (const [u, v, zoom] of [[0, 0, 1], [1, 1, 1], [0.5, 0.5, 1.035], [0.9, 0.1, 1]]) {
      const p = placement({ canvas, layer, box }, u, v, zoom, 0.4);
      const contain = Math.min(1080 / layer.width, 1920 / layer.height);
      const dw = layer.width * contain * p.scale, dh = layer.height * contain * p.scale;
      const left = 540 + p.x - dw / 2, top = 960 + p.y - dh / 2;
      expect(left).toBeLessThanOrEqual(box.x + 1e-6);
      expect(left + dw).toBeGreaterThanOrEqual(box.x + box.w - 1e-6);
      expect(top).toBeLessThanOrEqual(box.y + 1e-6);
      expect(top + dh).toBeGreaterThanOrEqual(box.y + box.h - 1e-6);
    }
  });
});

describe("aplicar o recorte", () => {
  const samples = [...Array.from({ length: 20 }, (_, i) => close(i * 0.5)), ...Array.from({ length: 21 }, (_, i) => wide(10 + i * 0.5))];

  it("divide no plano, põe a caixa certa em cada pedaço e corta a faixa de baixo", () => {
    const p = project();
    const result = applyRecorteToContent({ content: p, asset, settings: settings({ cropBottom: 0.15 }), samples, words });
    const videos = videosOf(result.content);
    expect(videos).toHaveLength(2);
    expect(result.shots).toMatchObject({ alta: 1, larga: 1 });
    expect(videos[0].frame).toEqual(frameFor("alta", DEFAULT_RECORTE));
    expect(videos[1].frame).toEqual(frameFor("larga", DEFAULT_RECORTE));
    expect(videos.every((c) => c.crop && Math.abs(c.crop.height - 0.85) < 1e-9 && c.crop.y === 0)).toBe(true);
    // sem buraco: o segundo pedaço continua o vídeo de onde o primeiro parou
    expect(videos[1].start).toBeCloseTo(videos[0].start + videos[0].duration, 5);
    expect(videos[1].sourceIn).toBeCloseTo(videos[0].sourceIn + videos[0].duration, 5);
    expect(videos[0].keyframes.some((k) => k.property === "scale")).toBe(true); // zoom lento
    expect(result.content.background).toBe(DEFAULT_RECORTE.background.color);
    expect(() => validateProject(JSON.parse(JSON.stringify({ ...p, ...result.content })))).not.toThrow();
  });

  it("aplicar de novo refaz do zero (junta os pedaços antes)", () => {
    const p = project();
    const once = applyRecorteToContent({ content: p, asset, settings: settings(), samples, words }).content;
    const twice = applyRecorteToContent({ content: once, asset, settings: settings({ shape: "quadrada" }), samples, words });
    expect(videosOf(twice.content)).toHaveLength(1);
    expect(videosOf(twice.content)[0].frame).toEqual(frameFor("quadrada", DEFAULT_RECORTE));
  });

  it("preto e branco na primeira frase (até \"milagre.\") e a cor volta depois", () => {
    const result = applyRecorteToContent({ content: project(), asset, settings: settings({ shape: "alta", bwIntro: true }), samples: [], words });
    const videos = videosOf(result.content);
    expect(videos[0].adjustments.saturation).toBe(0);
    expect(videos[0].start + videos[0].duration).toBeCloseTo(2.4, 1);
    expect(videos[1].adjustments.saturation).toBe(1);
    const off = applyRecorteToContent({ content: result.content, asset, settings: settings({ shape: "alta" }), samples: [], words });
    expect(videosOf(off.content).every((c) => c.adjustments.saturation === 1)).toBe(true);
  });

  it("fundo de imagem numa faixa \"Fundo\" embaixo de tudo, cobrindo a tela; voltar para cor tira a faixa", () => {
    const p = { ...project(), assets: [asset, image] };
    const bg = { kind: "imagem" as const, path: image.path, name: image.name, color: "#000000" };
    const result = applyRecorteToContent({ content: p, asset, settings: settings({ background: bg }), samples: [], words, backgroundAsset: image });
    const last = result.content.tracks[result.content.tracks.length - 1];
    expect(last.name).toBe(BACKGROUND_TRACK);
    const img = result.content.clips.find((c) => c.trackId === last.id)!;
    expect(img.assetId).toBe("img");
    expect(img.transform.scale).toBeCloseTo(1920 / 1080, 5); // imagem quadrada cobre o 9:16 pela altura
    expect(() => validateProject(JSON.parse(JSON.stringify({ ...p, ...result.content })))).not.toThrow();
    const back = applyRecorteToContent({ content: result.content, asset, settings: settings(), samples: [], words });
    expect(back.content.tracks.some((t) => t.name === BACKGROUND_TRACK)).toBe(false);
    expect(back.content.clips.some((c) => c.assetId === "img")).toBe(false);
  });

  it("recusa timeline que não é 9:16", () => {
    const p = project();
    expect(() => applyRecorteToContent({ content: { ...p, width: 1920, height: 1080 }, asset, settings: settings(), samples: [], words })).toThrow(/9:16/);
  });

  it("a Edição depois do recorte não junta pedaços de caixas diferentes nem tira o preto e branco", () => {
    const result = applyRecorteToContent({ content: project(), asset, settings: settings({ bwIntro: true }), samples, words });
    const before = videosOf(result.content);
    const edited = applyVideoEffectsToContent(result.content, asset, [], new Set(), {
      zoom: { enabled: false, density: "media", strength: "suave", punchOnEmphasis: false }, look: "cinema-quente", momentoPB: false,
    } as never).content;
    const after = videosOf(edited);
    expect(after.map((c) => c.frame)).toEqual(before.map((c) => c.frame));
    expect(after[0].adjustments.saturation).toBe(0);
  });
});

describe("frases da abertura e do fechamento", () => {
  it("abertura termina na 1ª pontuação; fechamento começa depois da última", () => {
    const { introEnd, outroStart } = introOutro(words);
    expect(introEnd).toBeCloseTo(2.4, 5);
    expect(outroStart).toBeCloseTo(17, 5);
  });
});

describe("configurações guardadas", () => {
  it("valores fora do lugar voltam ao padrão", () => {
    const s = normalizeRecorte({ shape: "torta", cropTop: 3, cropBottom: -1, radius: "x", background: { kind: "imagem", path: "" } });
    expect(s).toMatchObject({ shape: "auto", cropTop: 0.4, cropBottom: 0, radius: DEFAULT_RECORTE.radius, background: { kind: "cor" } });
  });
});

describe("recorte só num trecho do corte", () => {
  it("fora do trecho o vídeo fica em tela cheia; dentro, na caixa; a imagem de fundo só no trecho", () => {
    const p = { ...project(), assets: [asset, image] };
    const bg = { kind: "imagem" as const, path: image.path, name: image.name, color: "#000000" };
    const result = applyRecorteToContent({ content: p, asset, settings: settings({ shape: "alta", background: bg }), samples: [], words, backgroundAsset: image, range: { start: 4, end: 9 } });
    const videos = videosOf(result.content);
    expect(videos).toHaveLength(3);
    expect(videos.map((c) => !!c.frame)).toEqual([false, true, false]);
    expect(videos[1].start).toBeCloseTo(4, 5);
    expect(videos[1].start + videos[1].duration).toBeCloseTo(9, 5);
    const img = result.content.clips.find((c) => c.assetId === "img")!;
    expect(img.start).toBeCloseTo(4, 5);
    expect(img.duration).toBeCloseTo(5, 5);
    // aplicar de novo no corte inteiro junta os pedaços e enquadra tudo
    const all = applyRecorteToContent({ content: result.content, asset, settings: settings({ shape: "alta" }), samples: [], words });
    expect(videosOf(all.content)).toHaveLength(1);
    expect(videosOf(all.content)[0].frame).toBeDefined();
  });

  it("tirar o recorte volta tudo para a tela cheia e tira a faixa Fundo", () => {
    const p = { ...project(), assets: [asset, image] };
    const bg = { kind: "imagem" as const, path: image.path, name: image.name, color: "#000000" };
    const framed = applyRecorteToContent({ content: p, asset, settings: settings({ background: bg, cropBottom: 0.1, bwIntro: true }), samples: [], words, backgroundAsset: image }).content;
    const plain = removeRecorteFromContent(framed, asset);
    const videos = videosOf(plain);
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ frame: undefined, crop: undefined });
    expect(videos[0].transform.scale).toBeCloseTo((1920 / 1080) ** 2, 5);
    expect(videos[0].adjustments.saturation).toBe(1);
    expect(plain.tracks.some((t) => t.name === BACKGROUND_TRACK)).toBe(false);
    expect(() => removeRecorteFromContent(plain, asset)).toThrow(/não tem recorte/);
  });
});

describe("recorte no projeto (este corte ou todos)", () => {
  const long: MediaAsset = { ...asset, duration: 600 };
  const allWords = Array.from({ length: 1100 }, (_, i) => ({ word: i % 10 === 9 ? "fim." : `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));
  const cuts = buildCutsProject({ asset: long, words: allWords, videoType: "culto", projectName: "Culto", cuts: [{ start: 100, end: 140, title: "A" }, { start: 300, end: 340, title: "B" }] });
  const s0 = { ...DEFAULT_RECORTE, shape: "alta" as const };

  it("todos os cortes recebem a caixa; o vídeo completo, nunca", () => {
    const r = applyRecorteToProject(cuts, { asset: long, transcript: allWords, settings: s0, scope: "cortes", samples: [] });
    expect(r.timelines).toBe(2);
    const full = r.project.otherTimelines!.find((t) => t.name === FULL_VIDEO_TIMELINE_NAME)!;
    expect(full.clips.some((c) => c.frame)).toBe(false);
    expect(r.project.clips.some((c) => c.frame)).toBe(true);
    expect(r.project.otherTimelines!.find((t) => t.name.startsWith("Corte 2"))!.clips.some((c) => c.frame)).toBe(true);
    expect(() => validateProject(JSON.parse(JSON.stringify(r.project)))).not.toThrow();
  });

  it("só este corte mexe só no timeline aberto; tirar volta à tela cheia", () => {
    const r = applyRecorteToProject(cuts, { asset: long, transcript: allWords, settings: s0, scope: "atual", samples: [] });
    expect(r.timelines).toBe(1);
    expect(r.project.otherTimelines!.some((t) => t.clips.some((c) => c.frame))).toBe(false);
    const back = removeRecorteFromProject(r.project, long, "cortes");
    expect(back.timelines).toBe(1);
    expect(back.project.clips.some((c) => c.frame)).toBe(false);
    expect(() => removeRecorteFromProject(back.project, long, "atual")).toThrow(/não tem recorte/);
  });

  it("instantes para olhar o rosto: dentro dos cortes, com teto por corte", () => {
    const times = recorteSampleTimes(cuts, long, "cortes");
    expect(times.length).toBeGreaterThan(100);
    expect(times.length).toBeLessThanOrEqual(2 * MAX_FACE_SAMPLES);
    expect(times.every((t) => (t >= 99 && t <= 141) || (t >= 299 && t <= 341))).toBe(true);
  });

  it("palavras vão para o tempo do corte montado", () => {
    const words = timelineWords(cuts, long, allWords);
    expect(words.length).toBeGreaterThan(50);
    expect(words[0].start).toBeLessThan(1);
  });
});

describe("pessoa saindo da caixa", () => {
  const samples = Array.from({ length: 30 }, (_, i) => ({ t: i * 0.5, face: { x: 0.55, y: 0.1, width: 0.12, height: 0.2 } }));
  const matte: MediaAsset = { id: "m1", name: "pessoa.alpha.webm", path: "C:\\r\\p.alpha.webm", url: "reacut-media://m1", kind: "video", duration: 30, width: 720, height: 720, fps: 30, hasAudio: false };

  // Ponto (px, py) do vídeo original -> posição na tela, pelo clipe de vídeo e pelo clipe da pessoa.
  function onCanvasVideo(c: import("../src/core/types").Clip, t: number, px: number, py: number) {
    const keep = c.crop?.height ?? 1, top = (c.crop?.y ?? 0) * asset.height;
    const contain = Math.min(1080 / asset.width, 1920 / (asset.height * keep));
    const v = (p: "x" | "y" | "scale") => value(c, p, t);
    return [540 + v("x") + (px - asset.width / 2) * contain * v("scale"), 960 + v("y") + (py - top - asset.height * keep / 2) * contain * v("scale")];
  }
  function onCanvasMatte(c: import("../src/core/types").Clip, t: number, px: number, py: number, req: { x: number; side: number }) {
    const keep = c.crop?.height ?? 1, top = (c.crop?.y ?? 0) * 720;
    const mx = ((px - req.x) / req.side) * 720, my = (py / req.side) * 720;
    const contain = Math.min(1080 / 720, 1920 / (720 * keep));
    const v = (p: "x" | "y" | "scale") => value(c, p, t);
    return [540 + v("x") + (mx - 360) * contain * v("scale"), 960 + v("y") + (my - top - 720 * keep / 2) * contain * v("scale")];
  }
  function value(c: import("../src/core/types").Clip, p: "x" | "y" | "scale", t: number) {
    const ks = c.keyframes.filter((k) => k.property === p).sort((a, b) => a.time - b.time);
    if (!ks.length) return c.transform[p];
    if (t <= ks[0].time) return ks[0].value;
    if (t >= ks[ks.length - 1].time) return ks[ks.length - 1].value;
    const i = ks.findIndex((k) => k.time >= t), a = ks[i - 1], b = ks[i];
    return a.value + (b.value - a.value) * ((t - a.time) / (b.time - a.time));
  }

  it("o vídeo da pessoa cai exatamente sobre o vídeo da caixa (com zoom lento, acompanhando e faixa cortada)", () => {
    const settings0 = settings({ shape: "cartao", popOut: true, cropBottom: 0.12 });
    const framed = applyRecorteToContent({ content: project(), asset, settings: settings0, samples, words }).content;
    const requests = popOutRequests(framed, asset, samples);
    expect(requests).toHaveLength(1);
    expect(requests[0].side).toBe(1080);
    expect(requests[0].x).toBe(Math.round(0.61 * 1920 - 540));
    const withPop = addPopOutClips(framed, asset, new Map([[requests[0].clipId, { asset: matte, request: requests[0] }]]));
    expect(withPop.clips).toBe(1);
    const person = withPop.content.tracks.find((t) => t.name === PERSON_TRACK)!;
    const video = withPop.content.clips.find((c) => c.assetId === asset.id)!;
    expect(withPop.content.tracks.indexOf(person)).toBe(withPop.content.tracks.findIndex((t) => t.id === video.trackId) - 1);
    const pop = withPop.content.clips.find((c) => c.trackId === person.id)!;
    for (const t of [0, 3, 7.5, 12])
      for (const [px, py] of [[1000, 200], [1300, 500], [800, 900]]) {
        const a = onCanvasVideo(video, t, px, py), b = onCanvasMatte(pop, t, px, py, requests[0]);
        expect(Math.abs(a[0] - b[0])).toBeLessThan(0.01);
        expect(Math.abs(a[1] - b[1])).toBeLessThan(0.01);
      }
    // aparece EM VOLTA da caixa (cabeça por cima, braços pelos lados), nunca abaixo dela
    expect(pop.frame).toMatchObject({ x: 0, y: 0, width: 1, radius: 0, shadow: 0 });
    expect(pop.frame!.height).toBeCloseTo(video.frame!.y + video.frame!.height, 6);
    expect(() => validateProject(JSON.parse(JSON.stringify({ ...project(), ...withPop.content, assets: [asset, matte] })))).not.toThrow();
    // aplicar de novo (ou tirar) leva a faixa Pessoa junto
    const again = applyRecorteToContent({ content: withPop.content, asset, settings: settings0, samples, words }).content;
    expect(again.tracks.some((t) => t.name === PERSON_TRACK)).toBe(false);
    expect(removeRecorteFromContent(withPop.content, asset).tracks.some((t) => t.name === PERSON_TRACK)).toBe(false);
  });

  it("a borda de cima da caixa passa na metade da cabeça, no plano fechado e no médio", () => {
    for (const height of [0.2, 0.12]) {
      const faces = Array.from({ length: 30 }, (_, i) => ({ t: i * 0.5, face: { x: 0.45, y: 0.25, width: height * 0.6, height } }));
      const s0 = settings({ shape: "cartao", popOut: true, breathe: false, follow: true });
      const video = videosOf(applyRecorteToContent({ content: project(), asset, settings: s0, samples: faces, words }).content)[0];
      const box = { top: video.frame!.y * 1920 };
      const contain = 1080 / asset.width;
      const faceTop = (0.25 + height * (0.5 - 0.12)) * asset.height; // metade da cabeça: 12% do rosto acima do centro
      const y = 960 + video.transform.y + (faceTop - asset.height / 2) * contain * video.transform.scale;
      expect(Math.abs(y - box.top)).toBeLessThan(4);
    }
  });

  it("sem rosto, a pessoa fica no ponto padrão (perto do topo)", () => {
    const g = { canvas: { width: 1080, height: 1920 }, layer: { width: 1920, height: 1080 }, box: { x: 120, y: 370, w: 840, h: 820 } };
    expect(popFit(g, [])).toEqual({ zoom: 1.3, targetV: 0.16 });
    // rosto enorme não empurra a pessoa para o meio da caixa; o zoom tem teto
    const big = popFit(g, [{ height: 0.9, center: 0.5 }]);
    expect(big.targetV).toBeLessThanOrEqual(0.22);
    expect(big.zoom).toBeLessThanOrEqual(2.2);
  });

  it("a janela da pessoa vai do topo da tela até a borda de baixo da caixa", () => {
    expect(popOutWindow(frameFor("cartao", DEFAULT_RECORTE))).toEqual({ x: 0, y: 0, width: 1, height: (370 + 820) / 1920, radius: 0, shadow: 0 });
  });

  it("no plano aberto (caixa larga) a pessoa não sai da caixa", () => {
    const framed = applyRecorteToContent({ content: project(), asset, settings: settings({ shape: "larga", popOut: true }), samples, words }).content;
    expect(popOutRequests(framed, asset, samples)).toEqual([]);
  });

  it("modelos prontos: Cartão azul liga a pessoa saindo da caixa", () => {
    const azul = RECORTE_PRESETS.find((p) => p.id === "cartao-azul")!;
    expect(azul.settings).toMatchObject({ shape: "cartao", popOut: true });
    expect(normalizeRecorte(azul.settings)).toEqual(azul.settings);
  });
});
