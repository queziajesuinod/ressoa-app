import React from 'react';
import {
  AbsoluteFill, useCurrentFrame, useVideoConfig, spring, interpolate,
} from 'remotion';

// Camada de MOTION GRAPHICS do Reels (Fase 22) — fundo transparente, composta por cima do
// vídeo 9:16 pelo ffmpeg (overlay ProRes 4444 com alfa). Cada elemento é configurável:
// animação de entrada (deslizar/pop/fade/typewriter/cair), tamanho, cor, fonte, caixa alta,
// estilo de fundo (sólido/vidro/gradiente + cantos/sombra/opacidade) e persistência (loop).

function hexToRgba(hex, opacity) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return `rgba(0,0,0,${opacity})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${opacity})`;
}

// Estado de animação do elemento no seu intervalo [start,end]. `persistent` = fica o vídeo todo.
function useAnim(el) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const start = Number(el.start) || 0;
  const end = Number(el.end) || 99999;
  const enter = spring({
    frame: frame - start * fps, fps, config: { damping: 14, mass: 0.7, stiffness: 130 }, durationInFrames: Math.round(fps * 0.45),
  });
  const exit = el.persistent ? 1 : interpolate(frame, [(end - 0.35) * fps, end * fps], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const t = frame / fps;
  const visible = el.persistent ? true : (t >= start - 0.05 && t <= end + 0.05);
  return {
    frame, fps, enter, exit, visible, start,
  };
}

// Transform de ENTRADA por animação (combina com a escala do elemento).
function animTransform(anim, enter, scale) {
  const s = scale || 1;
  switch (anim) {
    case 'fade': return `scale(${s})`;
    case 'cair': return `translateY(${interpolate(enter, [0, 1], [-46, 0])}px) scale(${s})`;
    case 'pop': return `scale(${interpolate(enter, [0, 1], [0.5, 1]) * s})`;
    case 'typewriter': return `scale(${s})`;
    case 'deslizar':
    default: return `translateX(${interpolate(enter, [0, 1], [-46, 0])}px) scale(${s})`;
  }
}

// Texto revelado letra a letra (typewriter).
function typewrite(text, frame, fps, start, end) {
  const dur = Math.max(0.3, (end - start));
  const reveal = Math.min(1.2, Math.max(0.4, dur * 0.5));
  const p = interpolate(frame, [start * fps, (start + reveal) * fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return String(text || '').slice(0, Math.ceil(p * String(text || '').length));
}

// CSS do FUNDO (card/pílula/tarja) conforme o estilo escolhido.
function cardBg(el, color) {
  const style = el.bgStyle || 'solid';
  const op = el.opacity != null ? el.opacity : 0.92;
  const radius = el.radius != null ? el.radius : 16;
  const shadow = el.shadow !== false ? '0 12px 34px rgba(0,0,0,0.42)' : 'none';
  const out = { borderRadius: radius, boxShadow: shadow };
  if (style === 'glass') {
    out.background = hexToRgba('#0d0d14', Math.min(0.85, op));
    out.backdropFilter = 'blur(10px)';
    out.borderLeft = `6px solid ${color}`;
  } else if (style === 'gradient') {
    out.background = `linear-gradient(120deg, ${color} 0%, ${hexToRgba(color, 0.55)} 100%)`;
  } else if (style === 'none') {
    out.background = 'transparent';
    out.boxShadow = 'none';
  } else {
    out.background = hexToRgba(color, op);
  }
  return out;
}

function textColorFor(el) {
  // Em fundo colorido (solid/gradient) o texto é branco; em vidro/none usa a própria cor p/ título.
  return '#fff';
}

function LowerThird({ el, accent, fontFamily }) {
  const {
    frame, fps, enter, exit, visible, start,
  } = useAnim(el);
  const { height } = useVideoConfig();
  if (!visible) return null;
  const color = el.color || accent;
  const ff = el.fontFamily ? `${el.fontFamily}, ${fontFamily}` : fontFamily;
  const top = el.position === 'superior';
  const title = el.anim === 'typewriter' ? typewrite(el.title, frame, fps, start, Number(el.end)) : (el.title || '');
  const up = el.uppercase !== false;
  return (
    <div style={{
      position: 'absolute', left: '6%', [top ? 'top' : 'bottom']: height * 0.09, maxWidth: '88%', opacity: (el.anim === 'typewriter' ? 1 : enter) * exit, transform: animTransform(el.anim || 'deslizar', enter, el.scale), transformOrigin: 'left center',
    }}
    >
      <div style={{
        display: 'inline-flex', flexDirection: 'column', gap: 4, padding: '14px 22px', ...cardBg(el, color),
      }}
      >
        <span style={{
          color: textColorFor(el), fontFamily: ff, fontWeight: 800, fontSize: 46, lineHeight: 1.1, letterSpacing: -0.5, whiteSpace: 'nowrap', textTransform: up ? 'uppercase' : 'none',
        }}
        >
          {title}
        </span>
        {el.subtitle ? (
          <span style={{
            color: 'rgba(255,255,255,0.9)', fontFamily: ff, fontWeight: 600, fontSize: 30, lineHeight: 1.15, whiteSpace: 'nowrap',
          }}
          >
            {el.subtitle}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function KeywordChip({ el, accent, fontFamily }) {
  const {
    frame, fps, enter, exit, visible, start,
  } = useAnim(el);
  const { width, height } = useVideoConfig();
  if (!visible) return null;
  const color = el.color || accent;
  const ff = el.fontFamily ? `${el.fontFamily}, ${fontFamily}` : fontFamily;
  const x = (typeof el.x === 'number' ? el.x : 0.5) * width;
  const y = (typeof el.y === 'number' ? el.y : 0.2) * height;
  const up = el.uppercase !== false;
  const text = el.anim === 'typewriter' ? typewrite(el.text, frame, fps, start, Number(el.end)) : (el.text || '');
  return (
    <div style={{
      position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) ${animTransform(el.anim || 'pop', enter, el.scale)}`, opacity: (el.anim === 'typewriter' ? 1 : enter) * exit,
    }}
    >
      <span style={{
        display: 'inline-block', padding: '10px 22px', ...cardBg(el, color), color: '#fff', fontFamily: ff, fontWeight: 800, fontSize: 40, letterSpacing: 0.3, whiteSpace: 'nowrap', textTransform: up ? 'uppercase' : 'none', borderRadius: el.radius != null ? el.radius : 999,
      }}
      >
        {text}
      </span>
    </div>
  );
}

function QuoteCard({ el, accent, fontFamily }) {
  const {
    frame, fps, enter, exit, visible, start,
  } = useAnim(el);
  const { width } = useVideoConfig();
  if (!visible) return null;
  const color = el.color || accent;
  const ff = el.fontFamily ? `${el.fontFamily}, ${fontFamily}` : fontFamily;
  const quote = el.anim === 'typewriter' ? typewrite(el.text, frame, fps, start, Number(el.end)) : (el.text || '');
  const bg = cardBg({ ...el, bgStyle: el.bgStyle || 'glass', radius: el.radius != null ? el.radius : 26 }, color);
  return (
    <AbsoluteFill style={{
      justifyContent: 'center', alignItems: 'center', padding: '0 8%', opacity: (el.anim === 'typewriter' ? 1 : enter) * exit, transform: animTransform(el.anim || 'fade', enter, el.scale),
    }}
    >
      <div style={{ maxWidth: width * 0.84, padding: '34px 38px', ...bg }}>
        {el.title ? (
          <div style={{
            color, fontFamily: ff, fontWeight: 800, fontSize: 30, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 12,
          }}
          >
            {el.title}
          </div>
        ) : null}
        <div style={{
          color: '#fff', fontFamily: ff, fontWeight: 700, fontSize: 54, lineHeight: 1.25,
        }}
        >
          {`“${quote}”`}
        </div>
      </div>
    </AbsoluteFill>
  );
}

function VerseCard({ el, accent, fontFamily }) {
  const {
    frame, fps, enter, exit, visible, start,
  } = useAnim(el);
  const { width } = useVideoConfig();
  if (!visible) return null;
  const color = el.color || accent;
  const ff = el.fontFamily ? `${el.fontFamily}, ${fontFamily}` : fontFamily;
  const verse = el.anim === 'typewriter' ? typewrite(el.text, frame, fps, start, Number(el.end)) : (el.text || '');
  const bg = cardBg({ ...el, bgStyle: el.bgStyle || 'glass', radius: el.radius != null ? el.radius : 26 }, color);
  return (
    <AbsoluteFill style={{
      justifyContent: 'center', alignItems: 'center', padding: '0 7%', opacity: (el.anim === 'typewriter' ? 1 : enter) * exit, transform: animTransform(el.anim || 'fade', enter, el.scale),
    }}
    >
      <div style={{ maxWidth: width * 0.86, padding: '36px 40px', ...bg }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, color, fontFamily: ff, fontWeight: 800, fontSize: 34, letterSpacing: 0.5, marginBottom: 14,
        }}
        >
          <span style={{ fontSize: 34 }}>📖</span>
          {el.reference || ''}
        </div>
        <div style={{
          color: '#fff', fontFamily: ff, fontWeight: 600, fontStyle: 'italic', fontSize: 48, lineHeight: 1.3,
        }}
        >
          {`“${verse}”`}
        </div>
      </div>
    </AbsoluteFill>
  );
}

function ProgressBar({ el, accent }) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const color = el.color || accent;
  const total = (el.end != null && el.start != null) ? (el.end - el.start) : (durationInFrames / fps);
  const startF = (el.start || 0) * fps;
  const p = interpolate(frame, [startF, startF + total * fps], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const top = el.position === 'superior';
  const h = Math.round(10 * (el.scale || 1));
  return (
    <div style={{
      position: 'absolute', left: 0, right: 0, top: top ? 0 : undefined, bottom: top ? undefined : 0, height: h, background: 'rgba(255,255,255,0.18)',
    }}
    >
      <div style={{
        height: '100%', width: `${Math.round(p * 100)}%`, background: color, boxShadow: `0 0 16px ${hexToRgba(color, 0.8)}`,
      }}
      />
    </div>
  );
}

export const MotionReel = ({ elements = [], style = {} }) => {
  const accent = style.accent || '#FFE14D';
  const fontFamily = style.fontFamily || 'Montserrat, Arial, sans-serif';
  return (
    <AbsoluteFill>
      {elements.map((el, i) => {
        if (el.type === 'lowerThird') return <LowerThird key={i} el={el} accent={accent} fontFamily={fontFamily} />; // eslint-disable-line react/no-array-index-key
        if (el.type === 'keywordChip') return <KeywordChip key={i} el={el} accent={accent} fontFamily={fontFamily} />; // eslint-disable-line react/no-array-index-key
        if (el.type === 'quoteCard') return <QuoteCard key={i} el={el} accent={accent} fontFamily={fontFamily} />; // eslint-disable-line react/no-array-index-key
        if (el.type === 'verseCard') return <VerseCard key={i} el={el} accent={accent} fontFamily={fontFamily} />; // eslint-disable-line react/no-array-index-key
        if (el.type === 'progressBar') return <ProgressBar key={i} el={el} accent={accent} />; // eslint-disable-line react/no-array-index-key
        return null;
      })}
    </AbsoluteFill>
  );
};

export default MotionReel;
