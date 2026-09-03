import React, {
  useState, useEffect, useCallback, useRef,
} from 'react';
import PropTypes from 'prop-types';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import CropFreeIcon from '@mui/icons-material/CropFree';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import {
  previewClipFrames, previewClipVideo, fetchClipPreviewBlobUrl, fetchClipPreviewProgress,
} from '../../../utils/youtubeClient';

function hexToRgba(hex, opacity) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return `rgba(0,0,0,${opacity})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${opacity})`;
}

const DISPLAY_W = 288; // largura do "monitor" 9:16 (canvas real 1080)
const SCALE = DISPLAY_W / 1080;

// Monitor de prévia 9:16 (o "programa"): frame estático (rápido) ou vídeo do trecho
// (com legenda queimada). Reflete o plano + a janela [start,end] atuais do editor.
function ClipPreview({
  clip, plan, windowStart, windowEnd, refreshKey,
}) {
  const [previewImg, setPreviewImg] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [videoUrl, setVideoUrl] = useState(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoInfo, setVideoInfo] = useState(null);
  const [prog, setProg] = useState(null); // { pct, phase } durante a geração da prévia

  const clipId = clip && clip.id;
  const win = { start: windowStart, end: windowEnd };

  useEffect(() => {
    setPreviewImg(null);
    setPreviewError(null);
    setVideoInfo(null);
    setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return null; });
  }, [clipId]);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  // Enquanto a prévia é gerada (pode demorar no recorte inteiro), consulta o progresso.
  useEffect(() => {
    if (!videoLoading) { setProg(null); return undefined; }
    let alive = true;
    const poll = () => {
      fetchClipPreviewProgress(clipId).then((p) => {
        if (alive && p && !p.idle) setProg({ pct: p.pct, phase: p.phase });
      }).catch(() => {});
    };
    poll();
    const t = setInterval(poll, 700);
    return () => { alive = false; clearInterval(t); };
  }, [videoLoading, clipId]);

  const doFrame = useCallback(async () => {
    if (!clipId) return;
    setPreviewing(true); setPreviewError(null);
    try {
      const data = await previewClipFrames(clipId, plan, win);
      setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return null; });
      setPreviewImg(data.image);
    } catch (err) { setPreviewImg(null); setPreviewError(err.message); } finally { setPreviewing(false); }
  }, [clipId, plan, windowStart, windowEnd]);

  // "Reproduzir": prévia RÁPIDA, sempre libass (aproxima as animações), RECORTE INTEIRO.
  const doVideo = useCallback(async () => {
    if (!clipId) return;
    const fullSecs = Math.max(1, Math.ceil(Number(windowEnd) - Number(windowStart)));
    setVideoLoading(true); setPreviewError(null);
    try {
      const info = await previewClipVideo(clipId, plan, win, { engine: 'libass', maxSeconds: fullSecs });
      setVideoInfo(info);
      const url = await fetchClipPreviewBlobUrl(clipId);
      setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
    } catch (err) { setPreviewError(err.message); } finally { setVideoLoading(false); }
  }, [clipId, plan, windowStart, windowEnd]);

  // "Prévia real (recorte inteiro)": usa o MOTOR do recorte (pode ser Remotion) no RECORTE
  // TODO — mostra exatamente como o render final vai ficar. Mais lenta (renderiza tudo).
  const doRealVideo = useCallback(async () => {
    if (!clipId) return;
    const fullSecs = Math.max(1, Math.ceil(Number(windowEnd) - Number(windowStart)));
    setVideoLoading(true); setPreviewError(null);
    try {
      const info = await previewClipVideo(clipId, plan, win, { maxSeconds: fullSecs, real: true });
      setVideoInfo(info);
      const url = await fetchClipPreviewBlobUrl(clipId);
      setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
    } catch (err) { setPreviewError(err.message); } finally { setVideoLoading(false); }
  }, [clipId, plan, windowStart, windowEnd]);

  // Regenera a prévia em vídeo quando algo externo muda (ex.: edição dinâmica salva) —
  // só se já havia uma prévia em vídeo aberta, para não renderizar sem o usuário pedir.
  const showingVideoRef = useRef(false);
  useEffect(() => { showingVideoRef.current = !!videoUrl; }, [videoUrl]);
  const lastRefreshRef = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshKey;
    if (showingVideoRef.current) doVideo();
  }, [refreshKey, doVideo]);

  const cap = plan.caption;
  const captionText = clip ? (clip.caption || clip.title || 'Sua legenda aqui') : '';
  const hl = cap.highlight || {};
  const normTok = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // Palavras E frases: cada entrada vira uma sequência de tokens (mais longa 1º).
  const hlEntries = (hl.enabled && Array.isArray(hl.words) && hl.words.length)
    ? hl.words.map((w) => String(w).split(/\s+/).map(normTok).filter(Boolean)).filter((a) => a.length).sort((a, b) => b.length - a.length)
    : [];
  const hasHl = hlEntries.length > 0;
  const baseFont = Math.max(9, Math.round(cap.fontSize * SCALE));
  const hlFont = Math.max(9, Math.round(cap.fontSize * SCALE * (Number(hl.fontScale) || 1)));
  const breakMode = hasHl && !!hl.breakLine;
  const hlSx = {
    color: hl.color,
    fontFamily: hl.fontFamily ? `${hl.fontFamily}, sans-serif` : 'inherit',
    fontWeight: 800,
    fontSize: hlFont,
  };

  const markHot = (tokens) => {
    const nw = tokens.map(normTok);
    const hot = new Array(tokens.length).fill(false);
    let i = 0;
    while (i < tokens.length) {
      let m = 0;
      for (const seq of hlEntries) {
        if (i + seq.length > tokens.length) continue;
        let ok = true;
        for (let k = 0; k < seq.length; k += 1) { if (nw[i + k] !== seq[k]) { ok = false; break; } }
        if (ok) { m = seq.length; break; }
      }
      if (m) { for (let k = 0; k < m; k += 1) hot[i + k] = true; i += m; } else { i += 1; }
    }
    return hot;
  };

  const renderCaption = () => {
    if (!hasHl) return captionText;
    const tokens = captionText.split(/\s+/).filter(Boolean);
    const hot = markHot(tokens);
    const parts = [];
    let i = 0;
    while (i < tokens.length) {
      if (hot[i]) {
        let j = i;
        while (j < tokens.length && hot[j]) j += 1;
        parts.push(
          <Box component="span" key={`h-${i}`} sx={{ ...hlSx, ...(breakMode ? { display: 'block', width: '100%' } : {}) }}>
            {tokens.slice(i, j).join(' ')}
          </Box>
        );
        i = j;
      } else {
        parts.push(<React.Fragment key={`t-${i}`}>{tokens[i]}</React.Fragment>);
        i += 1;
      }
    }
    return parts.reduce((acc, el, idx) => (idx === 0 ? [el] : [...acc, ' ', el]), []);
  };
  const overlayPos = cap.position === 'superior' ? { top: '4%' }
    : cap.position === 'centro' ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: '6%' };

  return (
    <Stack spacing={1.5} alignItems="center">
      <Box sx={{
        position: 'relative', width: DISPLAY_W, height: DISPLAY_W * (16 / 9), bgcolor: '#0a0a0a', borderRadius: 2, overflow: 'hidden', boxShadow: 4,
      }}
      >
        {videoUrl ? (
          <video src={videoUrl} autoPlay loop controls playsInline style={{
            width: '100%', height: '100%', objectFit: 'cover', background: '#000'
          }} />
        ) : previewImg ? (
          <img src={previewImg} alt="Prévia 9:16" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : (
          <Box sx={{
            width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#777', p: 3, textAlign: 'center'
          }}>
            <Typography variant="caption">
              {videoLoading ? 'Renderizando prévia…' : previewing ? 'Gerando frame…' : 'Clique em “Ver frame” ou “Reproduzir” para ver como fica o Reels.'}
            </Typography>
          </Box>
        )}
        {!videoUrl ? (
          <Box sx={{
            position: 'absolute', left: 0, right: 0, display: 'flex', justifyContent: 'center', px: '6%', ...overlayPos
          }}>
            <Box
              component="span"
              sx={{
                fontFamily: `${cap.fontFamily}, sans-serif`,
                fontSize: baseFont,
                fontWeight: cap.weight === 'bold' ? 800 : 400,
                color: cap.color,
                textAlign: 'center',
                lineHeight: 1.15,
                textTransform: cap.uppercase ? 'uppercase' : 'none',
                px: cap.background.enabled ? 0.8 : 0,
                py: cap.background.enabled ? 0.4 : 0,
                borderRadius: 1,
                background: cap.background.enabled ? hexToRgba(cap.background.color, cap.background.opacity) : 'transparent',
                textShadow: cap.background.enabled ? 'none' : '0 2px 6px rgba(0,0,0,0.85)',
                ...(breakMode ? { display: 'block' } : {
                  display: '-webkit-box',
                  WebkitLineClamp: cap.maxLines,
                  WebkitBoxOrient: 'vertical',
                }),
                overflow: 'hidden',
                maxWidth: '100%',
              }}
            >
              {renderCaption()}
            </Box>
          </Box>
        ) : null}
      </Box>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'center' }}>
        <Button size="small" variant="outlined" startIcon={previewing ? <CircularProgress size={14} /> : <CropFreeIcon />} onClick={doFrame} disabled={previewing || videoLoading}>Ver frame</Button>
        <Button size="small" variant="contained" startIcon={videoLoading ? <CircularProgress size={14} color="inherit" /> : <PlayCircleOutlineIcon />} onClick={doVideo} disabled={videoLoading || previewing}>Reproduzir</Button>
        <Button size="small" variant="outlined" color="secondary" startIcon={videoLoading ? <CircularProgress size={14} /> : <AutoFixHighIcon />} onClick={doRealVideo} disabled={videoLoading || previewing}>Prévia real (recorte inteiro)</Button>
      </Stack>
      {videoLoading ? (
        <Box sx={{ px: 0.5 }}>
          <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
            <Typography variant="caption" color="textSecondary">{(prog && prog.phase) || 'Gerando prévia…'}</Typography>
            <Typography variant="caption" color="textSecondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{prog ? `${prog.pct}%` : ''}</Typography>
          </Stack>
          <LinearProgress variant={prog ? 'determinate' : 'indeterminate'} value={prog ? prog.pct : undefined} sx={{ height: 6, borderRadius: 1 }} />
        </Box>
      ) : null}
      <Typography variant="caption" color="textSecondary" sx={{ textAlign: 'center' }}>
        {`Motor deste recorte: ${plan.captionEngine === 'remotion' ? 'Remotion (motion pro)' : plan.captionEngine === 'libass' ? 'libass' : 'padrão do servidor'}. `}
        {plan.textBehindSubject
          ? '“Reproduzir” é rápido (sem o efeito). Use “Prévia real” para ver o texto ATRÁS da pessoa (recorta o sujeito — mais lento).'
          : (plan.captionEngine === 'remotion' ? '“Prévia real” mostra o Remotion (mais lento).' : '“Reproduzir” já reflete o render.')}
      </Typography>
      {clip && clip.captionPlan && clip.captionPlan.tracks && clip.captionPlan.tracks.length ? (
        <Typography variant="caption" color="primary" sx={{ textAlign: 'center', fontWeight: 600 }}>
          Edição dinâmica ativa — clique em “Reproduzir” para ver as animações (o frame é estático).
        </Typography>
      ) : null}
      {videoInfo && videoInfo.capped ? (
        <Typography variant="caption" color="textSecondary" sx={{ textAlign: 'center' }}>
          {`Prévia limitada aos primeiros ${videoInfo.durationSeconds}s (o render usa o trecho inteiro).`}
        </Typography>
      ) : null}
      {previewError ? <Typography variant="caption" color="error" sx={{ textAlign: 'center' }}>{previewError}</Typography> : null}
    </Stack>
  );
}

ClipPreview.propTypes = {
  clip: PropTypes.object,
  plan: PropTypes.object.isRequired,
  windowStart: PropTypes.number,
  windowEnd: PropTypes.number,
  refreshKey: PropTypes.number,
};

ClipPreview.defaultProps = {
  clip: null, windowStart: undefined, windowEnd: undefined, refreshKey: 0,
};

export default ClipPreview;
