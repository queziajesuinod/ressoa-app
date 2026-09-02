import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import Box from '@mui/material/Box';

// Retângulo arrastável/redimensionável sobre a imagem-fonte. Coordenadas em frações
// 0..1 (relativas ao container = imagem). Funciona com mouse E toque (Pointer Events).
// Deve ficar dentro de um container position:relative que contém a imagem.

const HANDLES = ['nw', 'ne', 'sw', 'se'];
const MIN = 0.05;
const round = (n) => Math.round(n * 1000) / 1000;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function CropOverlay({ crop, onChange, color }) {
  const layerRef = useRef(null);
  const drag = useRef(null);
  const c = crop || {
    x: 0.66, y: 0.62, w: 0.34, h: 0.38,
  };

  const begin = (mode) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    const layer = layerRef.current;
    if (layer && layer.setPointerCapture) {
      try { layer.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
    }
    drag.current = {
      mode, startX: e.clientX, startY: e.clientY, orig: { ...c },
    };
  };

  const move = (e) => {
    if (!drag.current || !layerRef.current) return;
    const r = layerRef.current.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dx = (e.clientX - drag.current.startX) / r.width;
    const dy = (e.clientY - drag.current.startY) / r.height;
    const o = drag.current.orig;
    let {
      x, y, w, h,
    } = o;
    if (drag.current.mode === 'move') {
      x = Math.min(clamp01(o.x + dx), 1 - o.w);
      y = Math.min(clamp01(o.y + dy), 1 - o.h);
    } else {
      const m = drag.current.mode;
      if (m.includes('e')) w = o.w + dx;
      if (m.includes('s')) h = o.h + dy;
      if (m.includes('w')) { x = o.x + dx; w = o.w - dx; }
      if (m.includes('n')) { y = o.y + dy; h = o.h - dy; }
      x = clamp01(x);
      y = clamp01(y);
      w = Math.max(MIN, Math.min(w, 1 - x));
      h = Math.max(MIN, Math.min(h, 1 - y));
    }
    onChange({
      x: round(x), y: round(y), w: round(w), h: round(h),
    });
  };

  const end = () => { drag.current = null; };
  const pct = (v) => `${v * 100}%`;

  return (
    <Box
      ref={layerRef}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      sx={{ position: 'absolute', inset: 0, touchAction: 'none' }}
    >
      <Box
        onPointerDown={begin('move')}
        sx={{
          position: 'absolute',
          left: pct(c.x),
          top: pct(c.y),
          width: pct(c.w),
          height: pct(c.h),
          border: `2px solid ${color}`,
          boxShadow: '0 0 0 9999px rgba(0,0,0,0.4)',
          cursor: 'move',
          boxSizing: 'border-box',
          touchAction: 'none',
        }}
      >
        {HANDLES.map((hd) => (
          <Box
            key={hd}
            onPointerDown={begin(hd)}
            sx={{
              position: 'absolute',
              width: 18,
              height: 18,
              bgcolor: color,
              border: '2px solid #fff',
              borderRadius: '50%',
              ...(hd.includes('n') ? { top: -9 } : { bottom: -9 }),
              ...(hd.includes('w') ? { left: -9 } : { right: -9 }),
              cursor: `${hd}-resize`,
              touchAction: 'none',
            }}
          />
        ))}
      </Box>
    </Box>
  );
}

CropOverlay.propTypes = {
  crop: PropTypes.object,
  onChange: PropTypes.func.isRequired,
  color: PropTypes.string,
};

CropOverlay.defaultProps = {
  crop: null,
  color: '#00e5ff',
};

export default CropOverlay;
