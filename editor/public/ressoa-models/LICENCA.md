# Modelos de imagem (no computador)

| Arquivo | Origem | Licença |
|---|---|---|
| `selfie_segmenter.tflite` (249.537 bytes, sha256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`) | MediaPipe Image Segmenter (selfie) — https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite (baixado em 17/12/2026) | Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0) |
| `blaze_face_short_range.tflite` (229.746 bytes, sha256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`) | MediaPipe Face Detector — https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite (baixado em 17/12/2026) | Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0) |

Roda no computador da pessoa, pela biblioteca `@mediapipe/tasks-vision` (Apache 2.0), sem enviar
imagem para nenhum servidor. Só serve para achar onde está o rosto em alguns quadros de cada corte e
posicionar a legenda fora dele.

O `selfie_segmenter.tflite` separa a pessoa do fundo, quadro a quadro, só para o efeito "pessoa saindo da
caixa" do Recorte: gera um vídeo com transparência guardado no computador. Nenhuma imagem sai dele.
