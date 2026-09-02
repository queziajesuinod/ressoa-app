#!/usr/bin/env python
"""
Matting do SUJEITO (pessoa) com RobustVideoMatting (RVM) para o efeito "texto atrás do
sujeito". Lê um vídeo (o layout 9:16 SEM legenda), estima a pessoa quadro a quadro e
escreve um MATTE EM TONS DE CINZA (branco = pessoa, preto = fundo). O ffmpeg depois usa
esse matte como alfa (alphamerge, no próprio grafo) para sobrepor a pessoa POR CIMA do
texto — deixando o texto atrás dela. (Alfa gravado em ProRes não é lido de forma confiável
por alguns builds do ffmpeg no overlay; um matte de luminância é robusto.)

Uso: python matte_subject.py <input.mp4> <output.mp4> [--proc-height 720] [--downsample 0.25]
Requer: torch (RVM via torch.hub), cv2, numpy e ffmpeg (FFMPEG_PATH ou no PATH).
Saída JSON numa linha no stdout: {"ok":true,"frames":N,"width":W,"height":H} ou {"ok":false,"error":...}
"""
import sys
import os
import json
import argparse
import subprocess


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--proc-height", type=int, default=int(os.environ.get("MATTE_PROC_HEIGHT", "720")))
    ap.add_argument("--downsample", type=float, default=float(os.environ.get("MATTE_DOWNSAMPLE", "0.25")))
    args = ap.parse_args()

    import cv2
    import numpy as np
    import torch

    # Limita as threads do torch (CPU) p/ não saturar a máquina e travar o player do editor.
    try:
        _n = int(os.environ.get("OMP_NUM_THREADS", "0"))
        if _n > 0:
            torch.set_num_threads(_n)
    except Exception:
        pass

    cap = cv2.VideoCapture(args.input)
    if not cap.isOpened():
        print(json.dumps({"ok": False, "error": "nao abriu o video de entrada"}))
        return 1
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    in_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    in_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    # Reduz para acelerar o matting; a máscara é reescalada no overlay (bordas suaves ok).
    ph = min(args.proc_height, in_h) if in_h else args.proc_height
    scale = ph / in_h if in_h else 1.0
    w = max(2, (int(round(in_w * scale)) // 2) * 2)
    h = max(2, (ph // 2) * 2)

    log(f"[matte] entrada {in_w}x{in_h}@{fps:.1f} -> proc {w}x{h}, downsample={args.downsample}")

    model = torch.hub.load("PeterL1n/RobustVideoMatting", "mobilenetv3", trust_repo=True)
    model.eval()

    ffmpeg = os.environ.get("FFMPEG_PATH", "ffmpeg")
    ff = subprocess.Popen(
        [
            ffmpeg, "-y", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", f"{fps}",
            "-i", "-",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p",
            args.output,
        ],
        stdin=subprocess.PIPE,
    )

    rec = [None] * 4
    n = 0
    try:
        with torch.no_grad():
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                if (frame.shape[1], frame.shape[0]) != (w, h):
                    frame = cv2.resize(frame, (w, h), interpolation=cv2.INTER_AREA)
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                src = torch.from_numpy(rgb).float().div(255.0).permute(2, 0, 1).unsqueeze(0)
                _fgr, pha, *rec = model(src, *rec, downsample_ratio=args.downsample)
                # Só o alfa (pessoa) como MATTE de luminância: branco=pessoa, preto=fundo.
                pha_np = (pha[0, 0].clamp(0, 1).numpy() * 255).astype(np.uint8)
                ff.stdin.write(pha_np.tobytes())
                n += 1
    finally:
        cap.release()
        try:
            ff.stdin.close()
        except Exception:
            pass
        ff.wait()

    if ff.returncode != 0 or not os.path.exists(args.output):
        print(json.dumps({"ok": False, "error": f"ffmpeg falhou (code {ff.returncode})"}))
        return 1
    print(json.dumps({"ok": True, "frames": n, "width": w, "height": h}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # noqa
        print(json.dumps({"ok": False, "error": str(e)[:300]}))
        sys.exit(1)
