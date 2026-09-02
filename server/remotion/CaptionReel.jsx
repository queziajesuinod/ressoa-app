import React, { useMemo } from 'react';
import {
  AbsoluteFill, useCurrentFrame, useVideoConfig, spring, interpolate,
} from 'remotion';

// Camada de LEGENDA do Reels renderizada pelo Remotion (fundo transparente) — depois é
// composta por cima do vídeo 9:16 pelo ffmpeg. Consome o MESMO timeline (captionPlan) do
// libass, mas com animações ricas (springs, cor por trecho, palavra gigante, karaokê).

const norm = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Agrupa palavras em FRASES por pausa (respiração) e por tamanho.
function groupPhrases(words, gap = 0.35, maxChars = 42) {
  const phrases = [];
  let cur = [];
  for (let i = 0; i < words.length; i += 1) {
    cur.push(words[i]);
    const next = words[i + 1];
    const chars = cur.reduce((a, w) => a + w.text.length, 0) + cur.length - 1;
    const g = next ? next.start - words[i].end : Infinity;
    if (!next || g >= gap || chars >= maxChars) { phrases.push(cur); cur = []; }
  }
  return phrases.map((ws) => ({ words: ws, start: ws[0].start, end: ws[ws.length - 1].end }));
}

function trackAt(tracks, t) {
  if (!tracks || !tracks.length) return null;
  for (const tr of tracks) if (t >= tr.start && t < tr.end) return tr;
  return tracks[tracks.length - 1];
}

// Uma palavra animada. `mode` = animação do trecho; `enterAt` = quando ela entra (s).
function Word({
  text, enterAt, active, mode, wordScale, color, baseColor, hlColor, isHl, karaokeFill, fontFamily, fontSize, weight, bg,
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rel = frame - enterAt * fps;
  const s = spring({
    frame: rel, fps, config: { damping: 12, mass: 0.6, stiffness: 140 }, durationInFrames: Math.round(fps * 0.5),
  });
  const appeared = rel >= -2;

  // Escala de entrada por modo.
  let scale = 1;
  let translateY = 0;
  const peak = Math.max(1, wordScale || 1.15);
  if (mode === 'bounce') scale = interpolate(s, [0, 1], [0.2, 1]) * (active ? peak : 1);
  else if (mode === 'pop') scale = interpolate(s, [0, 1], [0.4, 1]) * (active ? peak : 1);
  else if (mode === 'slide') { scale = active ? peak : 1; translateY = interpolate(s, [0, 1], [26, 0]); }
  else scale = interpolate(s, [0, 1], [0.7, 1]) * (active ? peak : 1); // palavra/nenhuma/fade

  const opacity = mode === 'karaoke'
    ? (karaokeFill ? interpolate(karaokeFill, [0, 1], [0.4, 1]) : 0.4)
    : (appeared ? interpolate(s, [0, 1], [0, 1]) : 0);

  const fill = isHl ? hlColor : (active && color ? color : baseColor);
  const size = Math.round(fontSize * (isHl ? 1.06 : 1));

  return (
    <span
      style={{
        display: 'inline-block',
        transform: `translateY(${translateY}px) scale(${scale})`,
        color: fill,
        opacity,
        fontFamily,
        fontSize: size,
        fontWeight: weight === 'bold' || isHl ? 800 : 500,
        lineHeight: 1.1,
        margin: '0 0.22em',
        padding: bg && bg.enabled ? '0.04em 0.18em' : 0,
        borderRadius: 8,
        background: bg && bg.enabled ? bg.rgba : 'transparent',
        textShadow: bg && bg.enabled ? 'none' : '0 3px 10px rgba(0,0,0,0.85)',
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </span>
  );
}

function hexToRgba(hex, opacity) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return `rgba(0,0,0,${opacity})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${opacity})`;
}

export const CaptionReel = ({ words = [], tracks = [], style = {} }) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const t = frame / fps;

  const st = {
    fontFamily: 'Montserrat, Arial, sans-serif',
    fontSize: 64,
    color: '#FFFFFF',
    weight: 'bold',
    uppercase: false,
    position: 'inferior',
    ...style,
  };
  const bgConf = { enabled: true, color: '#000000', opacity: 0.5, ...(style.background || {}) };
  const bg = { enabled: bgConf.enabled, rgba: hexToRgba(bgConf.color, bgConf.opacity) };
  const hl = { enabled: false, color: '#FFE14D', words: [], ...(style.highlight || {}) };
  const hlSet = new Set((hl.enabled && Array.isArray(hl.words) ? hl.words : []).map(norm).filter(Boolean));

  const cast = (w) => (st.uppercase ? String(w).toUpperCase() : String(w));
  const phrases = useMemo(() => groupPhrases(words), [words]);

  // Frase ATIVA: última que começou (fica até a próxima; some após o fim + folga se houver gap).
  let idx = -1;
  for (let i = 0; i < phrases.length; i += 1) if (phrases[i].start - 0.15 <= t) idx = i;
  if (idx < 0) return <AbsoluteFill />;
  const p = phrases[idx];
  const nextStart = idx + 1 < phrases.length ? phrases[idx + 1].start : Infinity;
  if (t > p.end + 0.5 && t < nextStart - 0.15) return <AbsoluteFill />;

  const track = trackAt(tracks, (p.start + p.end) / 2) || {};
  const mode = track.animation || 'palavra';
  const wordScale = Number(track.wordScale) || 1.15;
  const trackColor = track.color || null;

  const justify = st.position === 'superior' ? 'flex-start' : st.position === 'centro' ? 'center' : 'flex-end';
  const padY = Math.round(height * 0.06);

  // impacto: uma palavra GIGANTE por vez (a que está sendo dita), caindo do alto.
  if (mode === 'impacto') {
    let cw = p.words.find((w) => t >= w.start && t < w.end) || p.words[0];
    for (const w of p.words) if (t >= w.start) cw = w;
    const rel = frame - cw.start * fps;
    const drop = spring({ frame: rel, fps, config: { damping: 13, mass: 0.7, stiffness: 130 } });
    const y = interpolate(drop, [0, 1], [-160, 0]);
    const sc = interpolate(drop, [0, 1], [0.4, 1]) * Math.max(1, wordScale);
    const isHl = hlSet.has(norm(cw.text));
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <span style={{
          transform: `translateY(${y}px) scale(${sc})`,
          color: isHl ? hl.color : (trackColor || st.color),
          fontFamily: st.fontFamily,
          fontSize: Math.round(st.fontSize * 2.6),
          fontWeight: 800,
          textShadow: '0 6px 22px rgba(0,0,0,0.75)',
          textTransform: st.uppercase ? 'uppercase' : 'none',
        }}
        >
          {cast(cw.text)}
        </span>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{
      justifyContent: justify, alignItems: 'center', padding: `${padY}px 6%`,
    }}
    >
      <div style={{
        display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', maxWidth: '100%',
      }}
      >
        {p.words.map((w, i) => {
          const active = t >= w.start && t < w.end;
          const karaokeFill = mode === 'karaoke' ? interpolate(t, [w.start, w.end], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
          return (
            <Word
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              text={cast(w.text)}
              enterAt={w.start}
              active={active}
              mode={mode}
              wordScale={wordScale}
              color={trackColor}
              baseColor={st.color}
              hlColor={hl.color}
              isHl={hlSet.has(norm(w.text))}
              karaokeFill={karaokeFill}
              fontFamily={st.fontFamily}
              fontSize={st.fontSize}
              weight={st.weight}
              bg={bg}
            />
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export default CaptionReel;
