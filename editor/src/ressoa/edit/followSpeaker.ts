import { id } from "../../core/model";
import type { Clip, Keyframe, MediaAsset } from "../../core/types";
import { valueAt, type FaceSample } from "./recorte";

// RESSOA: SEMPRE ENQUADRAR QUEM FALA. O vídeo deitado (16:9) vira em pé (9:16) mostrando só uma faixa do meio;
// quando a pessoa anda até a borda, ela some. Aqui o enquadramento acompanha o rosto como uma câmera: fica parado
// enquanto a pessoa está no centro, desliza suave quando ela se afasta e nunca mostra fora do vídeo.
// Funciona junto com o zoom da Edição: o que se guarda é QUAL PONTO do vídeo fica no centro.

/** De quanto em quanto tempo olhar onde está a pessoa (a câmera desliza suave entre as olhadas). */
export const FOLLOW_SAMPLE_SECONDS = 1;

export const FOLLOW = {
  /** Fração da janela visível em volta do centro em que a câmera não se mexe. */
  deadZone: 0.12,
  /** Quanto a câmera anda em direção ao rosto a cada amostra (0–1): suaviza o movimento. */
  smoothing: 0.45,
  /** Movimento menor que isto (fração da janela) não vale quadros-chave. */
  minMove: 0.02,
  /** Até quantos segundos do começo do corte o primeiro rosto define o enquadramento inicial. */
  startWindow: 1.5,
};

/** O rosto está perto da borda do meio do quadro (ou sumiu): vale olhar também as laterais. */
export function needsSideLook(sample: FaceSample): boolean {
  if (!sample.face) return true;
  const cx = sample.face.x + sample.face.width / 2;
  return cx < 0.27 || cx > 0.73;
}

/**
 * Quadros-chave de posição ("x") para a pessoa principal ficar sempre na tela. `faces` em segundos do vídeo
 * original (do maior rosto em cada instante). null = não precisa mexer (ou não dá: caixa do Recorte, vídeo em pé,
 * velocidade variável, recorte lateral).
 */
export function followKeyframes(
  clip: Clip,
  asset: Pick<MediaAsset, "width" | "height">,
  canvas: { width: number; height: number },
  faces: FaceSample[],
): Keyframe[] | null {
  if (clip.frame || clip.speedCurve || !asset.width || !asset.height) return null;
  if (clip.crop && (clip.crop.x > 1e-6 || clip.crop.width < 1 - 1e-6)) return null;
  const W = canvas.width, H = canvas.height, aw = asset.width;
  const keep = clip.crop?.height ?? 1;
  const contain = Math.min(W / aw, H / (asset.height * keep));
  const speed = clip.speed > 0 ? clip.speed : 1;
  const scaleKeys = clip.keyframes.filter((k) => k.property === "scale");
  const minScale = Math.min(clip.transform.scale, ...scaleKeys.map((k) => k.value));
  // Metade da janela visível no menor zoom (em pixels do vídeo): o centro nunca chega mais perto da borda que isso.
  const half = W / (contain * minScale) / 2;
  if (half * 2 >= aw - 1) return null; // o vídeo inteiro já cabe: nada a acompanhar
  const clampU = (u: number) => Math.min(aw - half, Math.max(half, u));
  const scaleAt = (t: number) => valueAt(clip, "scale", t);
  const xAt = (t: number) => valueAt(clip, "x", t);

  const samples = faces
    .map((s) => ({ t: (s.t - clip.sourceIn) / speed, face: s.face }))
    .filter((s) => s.t >= -1e-6 && s.t <= clip.duration + 1e-6)
    .sort((a, b) => a.t - b.t);
  if (!samples.some((s) => s.face)) return null;

  // Ponto do vídeo no centro da tela hoje (pela posição atual do clipe).
  const current = aw / 2 - xAt(0) / (contain * scaleAt(0));
  // O corte já começa enquadrado no primeiro rosto (a câmera não "chega atrasada").
  const first = samples.find((s) => s.face && s.t <= FOLLOW.startWindow);
  let u = clampU(first?.face ? (first.face.x + first.face.width / 2) * aw : current);
  const points: { t: number; u: number }[] = [{ t: 0, u }];
  for (const s of samples) {
    if (s.face) {
      const fx = (s.face.x + s.face.width / 2) * aw;
      const window = W / (contain * scaleAt(s.t));
      if (Math.abs(fx - u) > FOLLOW.deadZone * window) u = clampU(u + FOLLOW.smoothing * (fx - u));
    }
    points.push({ t: Math.max(0, Math.min(clip.duration, s.t)), u });
  }
  points.push({ t: clip.duration, u });
  const moved = Math.max(...points.map((p) => Math.abs(p.u - current)));
  if (moved < FOLLOW.minMove * half * 2) return null;

  const uAt = (t: number) => {
    const i = points.findIndex((p) => p.t >= t);
    if (i <= 0) return points[0].u;
    const a = points[i - 1], b = points[i];
    return b.t - a.t < 1e-9 ? b.u : a.u + (b.u - a.u) * ((t - a.t) / (b.t - a.t));
  };
  // Nos instantes das amostras e onde o zoom muda: o ponto escolhido continua no centro mesmo com o zoom.
  const times = [...new Set([...points.map((p) => p.t), ...scaleKeys.map((k) => k.time)].map((t) => Math.round(t * 1000) / 1000))]
    .filter((t) => t >= 0 && t <= clip.duration)
    .sort((a, b) => a - b);
  return times.map((t): Keyframe => ({
    id: id(), time: t, property: "x", value: Math.round(-(uAt(t) - aw / 2) * contain * scaleAt(t) * 100) / 100, easing: "linear",
  }));
}
