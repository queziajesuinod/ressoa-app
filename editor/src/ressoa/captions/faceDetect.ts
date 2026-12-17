import { FaceDetector } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import type { FaceBox } from "./faceZone";

// RESSOA: acha o rosto em quadros do vídeo com o MediaPipe Face Detector (Apache 2.0), no próprio
// computador: o WebAssembly vem no pacote e o modelo em public/ressoa-models (ver LICENCA.md).
// Nenhuma imagem sai do computador. Falhou? A legenda só não desvia do rosto.

const MODEL_PATH = `${import.meta.env.BASE_URL}ressoa-models/blaze_face_short_range.tflite`;
const MIN_CONFIDENCE = 0.5;

let detector: Promise<FaceDetector> | null = null;

function getDetector(): Promise<FaceDetector> {
  if (!detector) {
    detector = FaceDetector.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" }, runningMode: "IMAGE", minDetectionConfidence: MIN_CONFIDENCE },
    );
    detector.catch(() => { detector = null; }); // tenta de novo na próxima vez
  }
  return detector;
}

async function decode(jpegBase64: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${jpegBase64}`;
  await img.decode();
  return img;
}

/**
 * Caixa do rosto principal (o maior: quem fala) em cada quadro, em fração do quadro.
 * null onde não há rosto ou o quadro não veio.
 */
export async function detectFaceBoxes(jpegs: (string | null)[]): Promise<(FaceBox | null)[]> {
  const d = await getDetector();
  const out: (FaceBox | null)[] = [];
  for (const jpeg of jpegs) {
    if (!jpeg) {
      out.push(null);
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const img = await decode(jpeg);
    const boxes = d.detect(img).detections
      .map((det) => det.boundingBox)
      .filter((b): b is NonNullable<typeof b> => !!b && b.width > 0 && b.height > 0)
      .sort((a, b) => b.width * b.height - a.width * a.height);
    const best = boxes[0];
    out.push(best ? {
      x: best.originX / img.naturalWidth,
      y: best.originY / img.naturalHeight,
      width: best.width / img.naturalWidth,
      height: best.height / img.naturalHeight,
    } : null);
  }
  return out;
}
