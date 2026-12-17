# Modelo de detecção de rosto (legenda longe do rosto)

| Arquivo | Origem | Licença |
|---|---|---|
| `blaze_face_short_range.tflite` (229.746 bytes, sha256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`) | MediaPipe Face Detector — https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite (baixado em 17/12/2026) | Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0) |

Roda no computador da pessoa, pela biblioteca `@mediapipe/tasks-vision` (Apache 2.0), sem enviar
imagem para nenhum servidor. Só serve para achar onde está o rosto em alguns quadros de cada corte e
posicionar a legenda fora dele.
