import { describe, expect, it } from "vitest";
import { validateProject } from "../src/core/model";
import type { Clip, MediaAsset } from "../src/core/types";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";
import { followKeyframes, needsSideLook } from "../src/ressoa/edit/followSpeaker";
import { valueAt, type FaceSample } from "../src/ressoa/edit/recorte";
import { applyVideoEffectsToContent, zoomKeyframes } from "../src/ressoa/edit/videoEffects";

// RESSOA: sempre enquadrar quem fala — o vídeo deitado vira em pé e a pessoa principal nunca sai da tela,
// nem quando anda, nem quando o zoom da troca de enquadramento aproxima.

const video: MediaAsset = {
  id: "v1", name: "culto.mp4", path: "C:\\v\\culto.mp4", url: "reacut-media://v1",
  kind: "video", duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const words = Array.from({ length: 40 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));
const CANVAS = { width: 1080, height: 1920 };

function cut(): { clip: Clip; project: ReturnType<typeof buildSingleCutProject> } {
  const project = buildSingleCutProject({ asset: video, words, projectName: "t" });
  const clip = project.clips.find((c) => c.assetId === video.id)!;
  return { clip, project };
}
/** Rosto (largura 6% do quadro) com o centro em `cx` (fração da largura). */
const face = (t: number, cx: number): FaceSample => ({ t, face: { x: cx - 0.03, y: 0.2, width: 0.06, height: 0.12 } });
const contain = Math.min(CANVAS.width / video.width, CANVAS.height / video.height);

/** Onde o centro do rosto cai na tela (x em pixels da tela) no instante t do clipe. */
function onScreen(clip: Clip, t: number, cx: number): number {
  return CANVAS.width / 2 + valueAt(clip, "x", t) + (cx * video.width - video.width / 2) * contain * valueAt(clip, "scale", t);
}
/** O vídeo cobre a tela inteira na horizontal no instante t (sem borda preta). */
function covers(clip: Clip, t: number): boolean {
  const half = (video.width / 2) * contain * valueAt(clip, "scale", t);
  const center = CANVAS.width / 2 + valueAt(clip, "x", t);
  return center - half <= 0.5 && center + half >= CANVAS.width - 0.5;
}

describe("sempre enquadrar quem fala", () => {
  it("pessoa parada fora do centro + zoom da troca: ela continua na tela em todo zoom", () => {
    const { clip } = cut();
    const zoomed: Clip = { ...clip, keyframes: zoomKeyframes(clip, clip.transform.scale, [clip.start + 4, clip.start + 9, clip.start + 14], [], "forte", 30) };
    const cx = 0.78; // bem à direita do palco
    const faces = Array.from({ length: 40 }, (_, i) => face(clip.sourceIn + i * 0.5, cx));
    // Sem acompanhar: no zoom mais perto ela sai da tela.
    const lost = [0, 5, 10, 15].some((t) => { const x = onScreen(zoomed, t, cx); return x < 0 || x > CANVAS.width; });
    expect(lost).toBe(true);
    const keys = followKeyframes(zoomed, video, CANVAS, faces)!;
    expect(keys).not.toBeNull();
    const followed: Clip = { ...zoomed, keyframes: [...zoomed.keyframes.filter((k) => k.property !== "x"), ...keys] };
    for (let t = 0; t <= Math.min(19, clip.duration); t += 0.25) {
      const x = onScreen(followed, t, cx);
      expect(x).toBeGreaterThan(CANVAS.width * 0.1);
      expect(x).toBeLessThan(CANVAS.width * 0.9);
      expect(covers(followed, t)).toBe(true);
    }
  });

  it("pessoa andando de um lado ao outro: o quadro acompanha e nunca mostra fora do vídeo", () => {
    const { clip } = cut();
    const path = (t: number) => 0.25 + (0.55 * Math.min(t, 10)) / 10; // anda da esquerda (25%) para a direita (80%) em 10 s
    const faces = Array.from({ length: 40 }, (_, i) => face(clip.sourceIn + i * 0.5, path(i * 0.5)));
    const keys = followKeyframes(clip, video, CANVAS, faces)!;
    const followed: Clip = { ...clip, keyframes: [...clip.keyframes, ...keys] };
    for (let t = 0; t <= Math.min(19, clip.duration); t += 0.5) {
      const x = onScreen(followed, t, path(t));
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(CANVAS.width);
      expect(covers(followed, t)).toBe(true);
    }
  });

  it("pessoa no centro: nada muda; caixa do Recorte e sem rosto: não mexe", () => {
    const { clip } = cut();
    const centered = Array.from({ length: 20 }, (_, i) => face(clip.sourceIn + i * 0.5, 0.5));
    expect(followKeyframes(clip, video, CANVAS, centered)).toBeNull();
    const boxed: Clip = { ...clip, frame: { x: 0.1, y: 0.2, width: 0.8, height: 0.4, radius: 0.05, shadow: 0.5 } };
    expect(followKeyframes(boxed, video, CANVAS, [face(clip.sourceIn + 1, 0.9)])).toBeNull();
    expect(followKeyframes(clip, video, CANVAS, [{ t: clip.sourceIn + 1, face: null }])).toBeNull();
  });

  it("olha as laterais só quando o rosto sumiu ou está perto da borda do meio", () => {
    expect(needsSideLook({ t: 0, face: null })).toBe(true);
    expect(needsSideLook(face(0, 0.5))).toBe(false);
    expect(needsSideLook(face(0, 0.22))).toBe(true);
    expect(needsSideLook(face(0, 0.78))).toBe(true);
  });

  it("na Edição: ligado acompanha, desligado não; o projeto continua válido", () => {
    const { project } = cut();
    const v = project.clips.find((c) => c.assetId === video.id)!;
    const faces = Array.from({ length: 40 }, (_, i) => face(v.sourceIn + i * 0.5, 0.8));
    const base = { look: "neutro" as const, zoom: { enabled: true, density: "media" as const, strength: "forte" as const, punchOnEmphasis: false }, momentoPB: false };
    const on = applyVideoEffectsToContent(project, video, [], new Set(), { ...base, follow: true }, { asset: video, faces });
    const off = applyVideoEffectsToContent(project, video, [], new Set(), { ...base, follow: false }, { asset: video, faces });
    const xKeys = (c: typeof on.content) => c.clips.filter((x) => x.assetId === video.id).flatMap((x) => x.keyframes.filter((k) => k.property === "x"));
    expect(xKeys(on.content).length).toBeGreaterThan(0);
    expect(xKeys(off.content).length).toBe(0);
    expect(() => validateProject(JSON.parse(JSON.stringify({ ...project, ...on.content })))).not.toThrow();
  });
});
