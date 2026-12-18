import { describe, expect, it } from "vitest";
import { encodeArgs, matteKey, parseMatteRequest } from "../electron/ressoa/matte";
import { createClip, createTrack, validateProject } from "../src/core/model";
import type { MediaAsset, Project, TimelineContent } from "../src/core/types";
import { buildSingleCutProject } from "../src/ressoa/cuts/buildCutsProject";
import { matteAligner } from "../src/ressoa/edit/recorte";
import { addSilhouetteClips, applySilhouettesToProject, SILHOUETTE, SILHOUETTE_TRACK, silhouetteRequests, silhouetteTimes } from "../src/ressoa/edit/silhouette";
import { TRANSITION_TRACK_NAME } from "../src/ressoa/edit/transitions";

// RESSOA: transição em silhueta branca — a pessoa vira branca por um instante na primeira troca do corte.

const video: MediaAsset = {
  id: "v1", name: "culto.mp4", path: "C:\\v\\culto.mp4", url: "reacut-media://v1",
  kind: "video", duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true,
};
const matte: MediaAsset = { id: "m1", name: "silhueta.webm", path: "C:\\m\\s.webm", url: "reacut-media://m1", kind: "video", duration: 0.42, width: 720, height: 720, fps: 30, hasAudio: false };
const solid: MediaAsset = { id: "s1", name: "laranja.png", path: "C:\\s\\l.png", url: "reacut-media://s1", kind: "image", duration: 5, width: 1080, height: 1920, fps: 30, hasAudio: false };
const words = Array.from({ length: 40 }, (_, i) => ({ word: `p${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }));

/** Corte com um acento de cor (faixa Transições) em 6 s e zoom no vídeo. */
function withAccent(): Project {
  const p = buildSingleCutProject({ asset: video, words, projectName: "teste" });
  const v = p.clips.find((c) => c.assetId === video.id)!;
  const zoomed = { ...v, keyframes: [{ id: "k1", time: 0, property: "scale" as const, value: v.transform.scale, easing: "linear" as const }, { id: "k2", time: 10, property: "scale" as const, value: v.transform.scale * 1.2, easing: "linear" as const }] };
  const track = createTrack("video", TRANSITION_TRACK_NAME);
  const accent = { ...createClip(solid, track.id, 5.9, 30), duration: 0.2 };
  return { ...p, assets: [...p.assets, solid], tracks: [track, ...p.tracks], clips: [...p.clips.map((c) => (c.id === v.id ? zoomed : c)), accent] };
}

describe("silhueta branca", () => {
  it("o instante é o meio do primeiro acento de cor; sem acento, nenhum", () => {
    expect(silhouetteTimes(withAccent())).toEqual([6]);
    expect(silhouetteTimes(buildSingleCutProject({ asset: video, words, projectName: "x" }))).toEqual([]);
    // Overlay claro antes e painel de cor depois: a silhueta vai no painel.
    const p = withAccent();
    const track = p.tracks.find((t) => t.name === TRANSITION_TRACK_NAME)!;
    const overlay = { ...p.clips.find((c) => c.trackId === track.id)!, id: "ov", name: "Film transition", start: 2, duration: 0.6 };
    const painel = { ...p.clips.find((c) => c.trackId === track.id)!, name: "Painel de cor" };
    const mixed = { ...p, clips: [...p.clips.filter((c) => c.trackId !== track.id), overlay, painel] };
    expect(silhouetteTimes(mixed)).toEqual([6]);
  });

  it("pede um trecho curto do vídeo em volta da troca, no quadrado de quem fala", () => {
    const p = withAccent();
    const [r] = silhouetteRequests(p, video, [6], [{ t: 6, face: { x: 0.7, y: 0.2, width: 0.1, height: 0.2 } }]);
    const v = p.clips.find((c) => c.assetId === video.id)!;
    expect(r.timelineStart).toBeCloseTo(6 - SILHOUETTE.before, 5);
    expect(r.duration).toBeCloseTo(SILHOUETTE.before + SILHOUETTE.after, 5);
    expect(r.start).toBeCloseTo(v.sourceIn + (r.timelineStart - v.start), 3);
    expect(r.side).toBe(1080);
    expect(r.x).toBe(1920 - 1080); // rosto à direita: o quadrado encosta na borda direita
    expect(silhouetteRequests(p, video, [999])).toEqual([]); // fora do vídeo
  });

  it("a silhueta fica por cima da cor da transição e do vídeo, alinhada com ele (seguindo o zoom), e aparece e some", () => {
    const p = withAccent();
    const content: TimelineContent = p;
    const [r] = silhouetteRequests(content, video, [6]);
    const out = addSilhouetteClips(content, video, [{ asset: matte, request: r }]);
    expect(out.clips).toBe(1);
    const idx = (name: string) => out.content.tracks.findIndex((t) => t.name === name);
    const videoTrack = out.content.tracks.findIndex((t) => out.content.clips.some((c) => c.trackId === t.id && c.assetId === video.id));
    expect(idx(SILHOUETTE_TRACK)).toBe(idx(TRANSITION_TRACK_NAME) - 1); // por cima da cor da transição
    expect(idx(SILHOUETTE_TRACK)).toBeLessThan(videoTrack);
    const s = out.content.clips.find((c) => c.assetId === matte.id)!;
    const v = out.content.clips.find((c) => c.assetId === video.id)!;
    const align = matteAligner(v, video, matte, r, content);
    const scaleAt = (t: number) => s.keyframes.filter((k) => k.property === "scale").find((k) => Math.abs(k.time - t) < 1e-6)!.value;
    expect(scaleAt(0)).toBeCloseTo(align(s.start - v.start).scale, 6);
    expect(scaleAt(s.duration)).toBeCloseTo(align(s.start - v.start + s.duration).scale, 6);
    const opacity = s.keyframes.filter((k) => k.property === "opacity").sort((a, b) => a.time - b.time).map((k) => k.value);
    expect(opacity[0]).toBe(0);
    expect(Math.max(...opacity)).toBe(1);
    expect(opacity[opacity.length - 1]).toBe(0);
    // De novo: troca, não empilha.
    const again = addSilhouetteClips(out.content, video, [{ asset: matte, request: r }]);
    expect(again.content.tracks.filter((t) => t.name === SILHOUETTE_TRACK)).toHaveLength(1);
    expect(again.content.clips.filter((c) => c.assetId === matte.id)).toHaveLength(1);
  });

  it("vale no projeto (timeline aberto) e o projeto continua válido", () => {
    const p = withAccent();
    const [r] = silhouetteRequests(p, video, [6]);
    const res = applySilhouettesToProject({ ...p, assets: [...p.assets, matte] }, video, new Map([[p.activeTimeline!.id, [{ asset: matte, request: r }]]]));
    expect(res.clips).toBe(1);
    expect(() => validateProject(JSON.parse(JSON.stringify(res.project)))).not.toThrow();
  });
});

describe("vídeo da silhueta (branco com o contorno da pessoa)", () => {
  const allowed = (file: unknown): file is string => file === "C:\\v\\culto.mp4";
  const req = { filepath: "C:\\v\\culto.mp4", start: 5.88, duration: 0.42, x: 840, y: 0, side: 1080 };

  it("o pedido aceita fill branca e ignora outros valores", () => {
    expect(parseMatteRequest({ ...req, fill: "branca" }, allowed)).toEqual({ ...req, fill: "branca" });
    expect(parseMatteRequest({ ...req, fill: "rosa" }, allowed)).toEqual(req);
  });

  it("o ffmpeg usa a cor branca no lugar do vídeo e a mesma máscara; o arquivo guardado é outro", () => {
    const enc = encodeArgs({ ...req, fill: "branca" }, "C:\\out.webm").join(" ");
    expect(enc).toContain("color=c=white:s=720x720:r=30:d=0.420");
    expect(enc).toContain("alphamerge");
    expect(enc).not.toContain("crop=");
    expect(matteKey({ ...req, fill: "branca" }, 1, 2)).not.toBe(matteKey(req, 1, 2));
  });
});
