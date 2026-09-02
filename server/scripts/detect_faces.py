#!/usr/bin/env python3
"""Detecta o rosto do orador num trecho do video (OpenCV Haar) e imprime JSON.

Uso: python detect_faces.py <video> [start] [end] [samples]
Saida (stdout, uma linha JSON):
  {"found": true, "box": {"x":..,"y":..,"w":..,"h":..}, "detections": n, "samples": m}
  {"found": false, "error": "cv2_missing|open_failed|no_face|exception", "detail": "..."}

box em fracoes 0..1 da imagem-fonte. Nao baixa modelo: usa o Haar cascade que ja vem
no pacote opencv-python (cv2.data.haarcascades).
"""
import sys
import json


def out(obj):
    sys.stdout.write(json.dumps(obj))
    sys.stdout.flush()


def median(vals):
    s = sorted(vals)
    n = len(s)
    if n == 0:
        return 0.0
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2.0


def main():
    if len(sys.argv) < 2:
        out({"found": False, "error": "usage"})
        return
    video = sys.argv[1]
    start = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
    end = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
    samples = int(sys.argv[4]) if len(sys.argv) > 4 else 12

    try:
        import cv2  # noqa
    except Exception as e:  # opencv nao instalado
        out({"found": False, "error": "cv2_missing", "detail": str(e)})
        return

    try:
        cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        )
        cap = cv2.VideoCapture(video)
        if not cap.isOpened():
            out({"found": False, "error": "open_failed"})
            return

        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        total = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
        width = cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1.0
        height = cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1.0
        if end <= start:
            end = (total / fps) if fps else (start + 1.0)

        samples = max(1, min(samples, 40))
        boxes = []
        for i in range(samples):
            frac = i / max(1, samples - 1)
            t = start + (end - start) * frac
            cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
            ok, frame = cap.read()
            if not ok:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            faces = cascade.detectMultiScale(gray, 1.1, 5, minSize=(40, 40))
            if len(faces):
                fx, fy, fw, fh = max(faces, key=lambda b: b[2] * b[3])
                boxes.append((fx / width, fy / height, fw / width, fh / height))
        cap.release()

        if not boxes:
            out({"found": False, "error": "no_face", "samples": samples})
            return

        out({
            "found": True,
            "box": {
                "x": median([b[0] for b in boxes]),
                "y": median([b[1] for b in boxes]),
                "w": median([b[2] for b in boxes]),
                "h": median([b[3] for b in boxes]),
            },
            "detections": len(boxes),
            "samples": samples,
        })
    except Exception as e:
        out({"found": False, "error": "exception", "detail": str(e)})


main()
