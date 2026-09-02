import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import Box from '@mui/material/Box';

// Timeline do editor: mostra a JANELA visível [viewStart, viewEnd] (zoom) com waveform,
// a janela do corte (handles arrastáveis) e o playhead. Abaixo, uma faixa "overview" do
// vídeo inteiro para navegar (pan) quando há zoom. Tudo com mouse + toque.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function ClipTimeline({
  durationSeconds, start, end, current, waveform, onTrim, onSeek, viewStart, viewEnd, onViewChange,
}) {
  const ref = useRef(null);
  const ovRef = useRef(null);
  const drag = useRef(null);
  const ovDrag = useRef(false);

  const dur = durationSeconds > 0 ? durationSeconds : 1;
  const vs = clamp(viewStart != null ? viewStart : 0, 0, dur);
  const ve = clamp(viewEnd != null ? viewEnd : dur, vs + 0.5, dur);
  const span = ve - vs;
  const zoomed = span < dur - 0.01;

  // Mapeia tempo -> % dentro da janela visível (pode passar de 0..100 se estiver fora da view).
  const pct = (t) => `${((t - vs) / span) * 100}%`;
  const inView = (t) => t >= vs - 1e-6 && t <= ve + 1e-6;

  const timeAt = (clientX) => {
    const r = ref.current.getBoundingClientRect();
    if (!r.width) return vs;
    return clamp(vs + ((clientX - r.left) / r.width) * span, 0, dur);
  };

  const begin = (mode) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (ref.current && ref.current.setPointerCapture) {
      try { ref.current.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
    }
    drag.current = mode;
    if (mode === 'seek') onSeek(timeAt(e.clientX));
  };

  const move = (e) => {
    if (!drag.current) return;
    const t = timeAt(e.clientX);
    if (drag.current === 'in') onTrim({ start: clamp(t, 0, end - 0.5), end });
    else if (drag.current === 'out') onTrim({ start, end: clamp(t, start + 0.5, dur) });
    else onSeek(t);
  };

  const stop = () => { drag.current = null; };

  // ── Overview (vídeo inteiro): arraste para deslocar a janela visível ──
  const ovPct = (t) => `${(t / dur) * 100}%`;
  const panToCenter = (center) => {
    if (!onViewChange) return;
    let s = center - span / 2;
    let en = center + span / 2;
    if (s < 0) { s = 0; en = span; }
    if (en > dur) { en = dur; s = dur - span; }
    onViewChange({ start: s, end: en });
  };
  const ovTimeAt = (clientX) => {
    const r = ovRef.current.getBoundingClientRect();
    if (!r.width) return 0;
    return clamp(((clientX - r.left) / r.width) * dur, 0, dur);
  };
  const ovBegin = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (ovRef.current && ovRef.current.setPointerCapture) {
      try { ovRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
    }
    ovDrag.current = true;
    panToCenter(ovTimeAt(e.clientX));
  };
  const ovMove = (e) => { if (ovDrag.current) panToCenter(ovTimeAt(e.clientX)); };
  const ovStop = () => { ovDrag.current = false; };

  return (
    <Box>
      <Box
        ref={ref}
        onPointerDown={begin('seek')}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
        sx={{
          position: 'relative',
          height: 96,
          bgcolor: '#161616',
          borderRadius: 1,
          overflow: 'hidden',
          touchAction: 'none',
          userSelect: 'none',
          cursor: 'pointer',
        }}
      >
        {waveform ? (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              // Estica a imagem do waveform (feita p/ o vídeo inteiro) para a janela visível.
              left: `${-(vs / span) * 100}%`,
              width: `${(dur / span) * 100}%`,
              opacity: 0.55,
              pointerEvents: 'none',
              backgroundImage: `url(${waveform})`,
              backgroundSize: '100% 100%',
              backgroundRepeat: 'no-repeat',
            }}
          />
        ) : null}

        {/* Fora do corte, escurecido (dentro da view) */}
        <Box sx={{
          position: 'absolute', top: 0, bottom: 0, left: 0, width: pct(clamp(start, vs, ve)), bgcolor: 'rgba(0,0,0,0.6)', pointerEvents: 'none',
        }}
        />
        <Box sx={{
          position: 'absolute', top: 0, bottom: 0, right: 0, left: pct(clamp(end, vs, ve)), bgcolor: 'rgba(0,0,0,0.6)', pointerEvents: 'none',
        }}
        />

        {/* Janela do corte */}
        <Box sx={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: pct(clamp(start, vs, ve)),
          width: `calc(${pct(clamp(end, vs, ve))} - ${pct(clamp(start, vs, ve))})`,
          border: '2px solid #4fc3f7',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
        />

        {/* Handle de início (só se visível na view) */}
        {inView(start) ? (
          <Box
            onPointerDown={begin('in')}
            sx={{
              position: 'absolute', top: 0, bottom: 0, left: pct(start), width: 16, marginLeft: '-8px', bgcolor: '#4fc3f7', cursor: 'ew-resize', borderRadius: 1, boxShadow: '0 0 6px rgba(79,195,247,.8)',
            }}
          />
        ) : null}
        {/* Handle de fim (só se visível na view) */}
        {inView(end) ? (
          <Box
            onPointerDown={begin('out')}
            sx={{
              position: 'absolute', top: 0, bottom: 0, left: pct(end), width: 16, marginLeft: '-8px', bgcolor: '#4fc3f7', cursor: 'ew-resize', borderRadius: 1, boxShadow: '0 0 6px rgba(79,195,247,.8)',
            }}
          />
        ) : null}

        {/* Playhead */}
        {inView(current) ? (
          <Box sx={{
            position: 'absolute', top: 0, bottom: 0, left: pct(current), width: 2, bgcolor: '#fff', pointerEvents: 'none', boxShadow: '0 0 4px #000',
          }}
          />
        ) : null}
      </Box>

      {/* Overview (vídeo inteiro) para navegar quando há zoom */}
      {zoomed ? (
        <Box
          ref={ovRef}
          onPointerDown={ovBegin}
          onPointerMove={ovMove}
          onPointerUp={ovStop}
          onPointerCancel={ovStop}
          sx={{
            position: 'relative',
            height: 22,
            mt: 0.5,
            bgcolor: '#0e0e0e',
            borderRadius: 1,
            overflow: 'hidden',
            touchAction: 'none',
            userSelect: 'none',
            cursor: 'grab',
          }}
        >
          {/* corte (referência) */}
          <Box sx={{
            position: 'absolute', top: 0, bottom: 0, left: ovPct(start), width: `calc(${ovPct(end)} - ${ovPct(start)})`, bgcolor: 'rgba(79,195,247,.5)', pointerEvents: 'none',
          }}
          />
          {/* janela visível */}
          <Box sx={{
            position: 'absolute', top: 0, bottom: 0, left: ovPct(vs), width: `calc(${ovPct(ve)} - ${ovPct(vs)})`, border: '2px solid #fff', boxSizing: 'border-box', bgcolor: 'rgba(255,255,255,.12)', pointerEvents: 'none',
          }}
          />
          {/* playhead */}
          <Box sx={{
            position: 'absolute', top: 0, bottom: 0, left: ovPct(current), width: 2, bgcolor: '#ffb300', pointerEvents: 'none',
          }}
          />
        </Box>
      ) : null}
    </Box>
  );
}

ClipTimeline.propTypes = {
  durationSeconds: PropTypes.number,
  start: PropTypes.number.isRequired,
  end: PropTypes.number.isRequired,
  current: PropTypes.number,
  waveform: PropTypes.string,
  onTrim: PropTypes.func.isRequired,
  onSeek: PropTypes.func.isRequired,
  viewStart: PropTypes.number,
  viewEnd: PropTypes.number,
  onViewChange: PropTypes.func,
};

ClipTimeline.defaultProps = {
  durationSeconds: 0,
  current: 0,
  waveform: null,
  viewStart: null,
  viewEnd: null,
  onViewChange: null,
};

export default ClipTimeline;
