import { useEffect, useMemo, useRef } from "react";
import { evaluateKeyframes } from "../../core/model";
import type { TextStyle } from "../../core/types";
import { canvasMeasure } from "./applyStyle";
import { styledCaptionClips, type CaptionWord } from "./engine";
import { applyTextFont, applyTextShadow, drawUnderline, fillTextBackground, shadowPadding } from "./textFont";
import type { CaptionTemplate } from "./templates";

// RESSOA (Fase 5b): prévia animada de um modelo de legenda — o MESMO motor que gera os cortes,
// desenhado num canvas pequeno em repetição, sobre um fundo que imita um palco.

const FRAME = { width: 1080, height: 1920, fps: 30 };
const SAMPLE = "nós estamos em um tempo de milagres. quando pregamos o evangelho vidas são transformadas";
const EMPHASIS = new Set(["tempo", "evangelho"]);
const LOOP_PAUSE = 0.8;

function sampleWords(): { words: CaptionWord[]; emphasis: Set<string>; duration: number } {
  let t = 0.3;
  const words: CaptionWord[] = [];
  const emphasis = new Set<string>();
  for (const raw of SAMPLE.split(" ")) {
    const len = 0.18 + raw.length * 0.035;
    const key = t.toFixed(2);
    words.push({ word: raw, start: t, end: t + len, key });
    if (EMPHASIS.has(raw.replace(/[^\p{L}]/gu, ""))) emphasis.add(key);
    t += len + (/[.!?]$/.test(raw) ? 0.6 : 0.06);
  }
  return { words, emphasis, duration: t + LOOP_PAUSE };
}

type Props = { template: CaptionTemplate; width?: number; label?: string };

export function CaptionPreview({ template, width = 180, label }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const height = Math.round((width * FRAME.height) / FRAME.width);
  const scene = useMemo(() => {
    const { words, emphasis, duration } = sampleWords();
    const clips = styledCaptionClips("preview", words, template, emphasis, canvasMeasure, FRAME);
    return { clips, duration };
  }, [template]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const k = (width / FRAME.width) * dpr;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const started = performance.now();

    const paint = (now: number) => {
      // Sem animação (acessibilidade): mostra um instante fixo do meio da frase.
      const t = reduced ? 2.2 : ((now - started) / 1000) % scene.duration;
      const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      g.addColorStop(0, "#2a1c22");
      g.addColorStop(1, "#0d0b10");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // Silhueta de quem fala (só para dar noção de posição e zona segura).
      ctx.fillStyle = "#3a2a30";
      ctx.beginPath();
      ctx.ellipse(canvas.width / 2, canvas.height * 0.36, canvas.width * 0.12, canvas.width * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(canvas.width * 0.3, canvas.height * 0.46, canvas.width * 0.4, canvas.height * 0.6);

      for (const clip of scene.clips) {
        if (t < clip.start || t >= clip.start + clip.duration || !clip.text) continue;
        const ev = evaluateKeyframes(clip, t - clip.start).transform;
        const style = clip.text as TextStyle;
        ctx.save();
        ctx.translate(canvas.width / 2 + ev.x * k, canvas.height / 2 + ev.y * k);
        ctx.rotate(((ev.rotation ?? 0) * Math.PI) / 180);
        ctx.scale(ev.scale * k, ev.scale * k);
        ctx.globalAlpha = Math.max(0, Math.min(1, ev.opacity));
        applyTextFont(ctx, style);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (style.background && style.background !== "transparent") {
          // Mesma caixa do editor: margem da fonte + contorno + sombra, cantos opcionais.
          const pad = Math.ceil(style.fontSize * 0.25 + style.strokeWidth) + shadowPadding(style);
          const w = ctx.measureText(style.text).width + pad * 2;
          const h = style.fontSize * 1.3 + pad * 2;
          ctx.save();
          ctx.translate(-w / 2, -h / 2);
          fillTextBackground(ctx, style, w, h);
          ctx.restore();
        }
        // Sombra em pixels do canvas: escala junto com o desenho.
        const scaledShadow = style.shadow
          ? { ...style, shadow: { ...style.shadow, blur: style.shadow.blur * k, offsetY: style.shadow.offsetY * k, offsetX: (style.shadow.offsetX ?? 0) * k } }
          : style;
        applyTextShadow(ctx, scaledShadow);
        if (style.strokeWidth > 0) {
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = style.strokeWidth * 2;
          ctx.lineJoin = "round";
          ctx.strokeText(style.text, 0, 0);
          applyTextShadow(ctx, { ...style, shadow: undefined });
        }
        ctx.fillStyle = style.color;
        ctx.fillText(style.text, 0, 0);
        drawUnderline(ctx, style, style.text, 0, 0);
        ctx.restore();
      }
      if (!reduced) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [scene, width, height]);

  return (
    <canvas
      ref={ref}
      className="ressoa-cap__preview"
      style={{ width, height }}
      role="img"
      aria-label={label ?? `Prévia da legenda ${template.name}`}
    />
  );
}
