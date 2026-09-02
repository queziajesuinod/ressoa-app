import React, {
  useState, useEffect, useRef, useCallback,
} from 'react';
import PropTypes from 'prop-types';
import { alpha } from '@mui/material/styles';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import Menu from '@mui/material/Menu';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import { mergeStyle } from './ClipStylePanel';
import {
  previewClipFrames, clipSourceVideoUrl, saveEmphasisWords, saveMotion, saveCaptionPlan, setClipStyle,
  suggestEmphasisWords, suggestMotion, suggestCaptionPlan,
} from '../../../utils/youtubeClient';

const LANE = { legenda: '#4C86FF', destaque: '#B57BFF', motion: '#28D0D0' };
const EMPH_ANIMS = ['cair', 'subir', 'zoom', 'pop', 'elastico', 'girar', 'deslizar', 'tremor', 'nenhuma'];
const MOTION_ANIMS = ['deslizar', 'pop', 'fade', 'typewriter', 'cair'];
const BG_STYLES = ['solid', 'glass', 'gradient', 'none'];
const FONTS = ['', 'Anton', 'Bebas Neue', 'Oswald', 'Montserrat', 'Poppins', 'Archivo Black'];
const MOTION_LABEL = {
  lowerThird: 'Tarja', keywordChip: 'Chip', quoteCard: 'Citação', verseCard: 'Versículo', progressBar: 'Barra',
};
const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Editor UNIFICADO (Fase 25): legenda (estilo + trechos), destaques e motion num só lugar —
// palco 9:16 com tudo junto (arrastável) + timeline com 3 pistas + propriedades contextuais.
function ClipStudio({
  clip, plan, setPlan, notify, onSaved, windowStart, windowEnd,
}) {
  const clipId = clip && clip.id;
  const hasSource = !!(clip && clip.video && clip.video.hasSource);
  const start = Number(windowStart) || 0;
  const end = Number(windowEnd) || (start + 1);
  const dur = Math.max(0.1, end - start);

  const [tracks, setTracks] = useState([]);
  const [emphasis, setEmphasis] = useState([]);
  const [motion, setMotion] = useState([]);
  const [emphColor, setEmphColor] = useState('#FFE14D');
  const [motionColor, setMotionColor] = useState('#7635DE');
  const [sel, setSel] = useState(null); // { kind:'track'|'emph'|'motion', i }
  const [frame, setFrame] = useState(null);
  const [head, setHead] = useState(start + dur / 2); // playhead (seg absolutos)
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [addAnchor, setAddAnchor] = useState(null);
  const [dirty, setDirty] = useState({});
  const [busy, setBusy] = useState(false);

  const stageRef = useRef(null);
  const videoRef = useRef(null); // player-fonte do palco (fundo real p/ dar play)
  const rafRef = useRef(null);
  const drag = useRef(null); // { kind, i }

  useEffect(() => {
    const cp = (clip && clip.captionPlan) || {};
    setTracks(Array.isArray(cp.tracks) ? cp.tracks.map((x) => ({ ...x })) : []);
    setEmphasis(Array.isArray(cp.emphasis) ? cp.emphasis.map((x) => ({ ...x })) : []);
    setMotion(Array.isArray(cp.motion) ? cp.motion.map((x) => ({ ...x })) : []);
    setEmphColor(cp.emphasisColor || '#FFE14D');
    setMotionColor(cp.motionColor || '#7635DE');
    setDirty({});
    setSel(null);
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    setPlaying(false);
  }, [clipId, clip && clip.captionPlan]);

  // Frame do palco no tempo `t` — usado só quando NÃO há vídeo-fonte (fallback estático).
  const fetchFrameAt = useCallback((t) => {
    if (!clipId || hasSource) return;
    previewClipFrames(clipId, null, { start: t, end: t }).then((d) => setFrame(d && d.image)).catch(() => {});
  }, [clipId, hasSource]);
  useEffect(() => {
    const mid = start + dur / 2;
    setHead(mid);
    if (!hasSource) fetchFrameAt(mid);
  }, [clipId, fetchFrameAt]);

  // ---- playback real na timeline (o <video> do palco é o motor; o playhead segue ele) ----
  const stopRaf = () => { if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; } };
  const tick = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    if (t >= end - 0.02) { v.pause(); setPlaying(false); setHead(end); stopRaf(); return; }
    // só re-renderiza se o playhead andou o suficiente (evita 60 renders/s à toa)
    setHead((h) => (Math.abs(t - h) >= 0.04 ? t : h));
    rafRef.current = requestAnimationFrame(tick);
  }, [end]);
  const pause = useCallback(() => {
    const v = videoRef.current; if (v) v.pause();
    setPlaying(false); stopRaf();
  }, []);
  const play = useCallback(() => {
    const v = videoRef.current;
    if (!v || !hasSource) return;
    const from = (head < start || head >= end - 0.05) ? start : head;
    try { v.currentTime = from; } catch (e) { /* seeking antes do metadata */ }
    setHead(from);
    v.play().then(() => { setPlaying(true); stopRaf(); rafRef.current = requestAnimationFrame(tick); }).catch(() => {});
  }, [hasSource, head, start, end, tick]);
  const togglePlay = () => (playing ? pause() : play());
  // Mover o cursor (scrub/arraste): pausa e busca o frame direto no vídeo-fonte.
  const seekTo = useCallback((t) => {
    setHead(t);
    const v = videoRef.current;
    if (v && hasSource) { try { v.currentTime = t; } catch (e) { /* noop */ } }
  }, [hasSource]);
  useEffect(() => () => stopRaf(), []);

  const markDirty = (k) => setDirty((d) => ({ ...d, [k]: true }));
  const pct = (t) => Math.max(0, Math.min(100, ((Number(t) - start) / dur) * 100));

  // ---- edição dos itens ----
  const patchEmph = (i, p) => { setEmphasis((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...p } : it))); markDirty('emph'); };
  const patchMotion = (i, p) => { setMotion((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...p } : it))); markDirty('motion'); };
  const patchTrack = (i, p) => { setTracks((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...p } : it))); markDirty('tracks'); };
  const removeSel = () => {
    if (!sel) return;
    if (sel.kind === 'emph') { setEmphasis((p) => p.filter((_, i) => i !== sel.i)); markDirty('emph'); }
    if (sel.kind === 'motion') { setMotion((p) => p.filter((_, i) => i !== sel.i)); markDirty('motion'); }
    if (sel.kind === 'track') { setTracks((p) => p.filter((_, i) => i !== sel.i)); markDirty('tracks'); }
    setSel(null);
  };
  const splitAt = (i, at) => {
    setTracks((prev) => {
      const t = prev[i]; const s = Number(t.start); const e = Number(t.end);
      const m = Math.round(at * 10) / 10;
      if (!(m > s && m < e)) return prev;
      const next = [...prev]; next.splice(i, 1, { ...t, end: m }, { ...t, start: m, label: null });
      return next;
    });
    markDirty('tracks');
  };
  const splitTrack = (i) => { const t = tracks[i]; if (t) splitAt(i, (Number(t.start) + Number(t.end)) / 2); };

  // Retiming: arrastar bloco/nó na timeline muda o INÍCIO (preserva a duração).
  const onRetime = (kind, i, newStart) => {
    if (kind === 'emph') {
      setEmphasis((prev) => prev.map((it, idx) => {
        if (idx !== i) return it;
        const d = Math.max(0.3, (Number(it.end) - Number(it.start)) || 1.4);
        const s = Math.min(end - 0.2, Math.max(start, newStart));
        return { ...it, start: Math.round(s * 100) / 100, end: Math.min(end, s + d) };
      }));
      markDirty('emph');
    } else if (kind === 'motion') {
      setMotion((prev) => prev.map((it, idx) => {
        if (idx !== i || it.type === 'progressBar') return it;
        const d = Math.max(0.5, (Number(it.end) - Number(it.start)) || 3);
        const s = Math.min(end - 0.3, Math.max(start, newStart));
        return { ...it, start: Math.round(s * 100) / 100, end: Math.min(end, s + d) };
      }));
      markDirty('motion');
    }
  };

  // Adicionar um elemento no ponto do playhead.
  const addAt = (kind) => {
    setAddAnchor(null);
    const at = head;
    if (kind === 'emph') {
      const a = (clip.captionPlan && clip.captionPlan.subjectAnchor) || { cx: 0.5, headTopY: 0.18 };
      setEmphasis((p) => [...p, {
        text: 'PALAVRA', start: at, end: Math.min(end, at + 1.4), zone: 'acima', x: clamp01(a.cx || 0.5), y: clamp01((a.headTopY || 0.18) - 0.05), scale: 1.8, animation: 'pop', behind: false,
      }]);
      setSel({ kind: 'emph', i: emphasis.length });
      markDirty('emph');
    } else if (kind === 'track') {
      const idx = tracks.findIndex((t) => at > Number(t.start) && at < Number(t.end));
      if (idx >= 0) splitAt(idx, at); else notify('Ponha o cursor dentro de um trecho de legenda para dividir aqui.', 'info');
    } else {
      const base = { type: kind, start: kind === 'progressBar' ? start : at, end: kind === 'progressBar' ? end : Math.min(end, at + 3) };
      if (kind === 'lowerThird') {
        Object.assign(base, {
          title: 'Título', subtitle: '', position: 'inferior', bgStyle: 'solid', anim: 'deslizar'
        });
      }
      if (kind === 'keywordChip') {
        Object.assign(base, {
          text: 'PALAVRA', x: 0.5, y: 0.2, bgStyle: 'solid', anim: 'pop'
        });
      }
      if (kind === 'quoteCard') Object.assign(base, { text: 'A melhor frase.', bgStyle: 'glass', anim: 'fade' });
      if (kind === 'verseCard') {
        Object.assign(base, {
          reference: 'João 3:16', text: 'Porque Deus amou o mundo…', bgStyle: 'glass', anim: 'fade'
        });
      }
      if (kind === 'progressBar') Object.assign(base, { position: 'inferior' });
      setMotion((p) => [...p, base]);
      setSel({ kind: 'motion', i: motion.length });
      markDirty('motion');
    }
  };

  // ---- arraste no palco (destaques + chips de motion) ----
  const onMove = useCallback((e) => {
    if (!drag.current || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const x = clamp01((e.clientX - r.left) / r.width);
    const y = clamp01((e.clientY - r.top) / r.height);
    const { kind, i } = drag.current;
    if (kind === 'emph') patchEmph(i, { x, y, zone: 'livre' });
    else patchMotion(i, { x, y });
  }, []);
  const onUp = useCallback(() => { drag.current = null; }, []);
  useEffect(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [onMove, onUp]);

  // ---- salvar (só as fatias mexidas) ----
  const save = async () => {
    setBusy(true);
    try {
      if (dirty.tracks) await saveCaptionPlan(clipId, tracks.length ? { tracks } : null);
      if (dirty.emph) await saveEmphasisWords(clipId, emphasis, emphColor);
      if (dirty.motion) await saveMotion(clipId, motion, motionColor);
      if (dirty.style) await setClipStyle(clipId, plan);
      notify('Studio salvo. Gere a “Prévia real” para ver.', 'success');
      setDirty({});
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  const suggestAll = async () => {
    setBusy(true);
    try {
      await suggestCaptionPlan(clipId).catch(() => {});
      await suggestEmphasisWords(clipId).catch(() => {});
      await suggestMotion(clipId).catch(() => {});
      notify('Legenda, destaques e motion sugeridos pela IA.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  const cap = plan.caption || {};
  const isDirty = Object.values(dirty).some(Boolean);

  // ---- barra de estilo base ----
  const setPos = (position) => { setPlan(mergeStyle({ ...plan, caption: { ...cap, position } })); markDirty('style'); };
  const setEngine = (captionEngine) => { setPlan(mergeStyle({ ...plan, captionEngine })); markDirty('style'); };
  const toggleBehind = () => { setPlan(mergeStyle({ ...plan, textBehindSubject: !plan.textBehindSubject })); markDirty('style'); };

  const StyleBar = (
    <Paper elevation={0} sx={{
      p: 1, borderRadius: 2, border: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap',
    }}
    >
      <Typography variant="caption" sx={{
        fontWeight: 800, letterSpacing: '.08em', color: 'text.disabled', ml: 0.5
      }}>ESTILO BASE</Typography>
      <TextField select size="small" label="Fonte" value={cap.fontFamily || 'Montserrat'} onChange={(e) => { setPlan(mergeStyle({ ...plan, caption: { ...cap, fontFamily: e.target.value } })); markDirty('style'); }} sx={{ minWidth: 130 }}>
        {['Montserrat', 'Anton', 'Bebas Neue', 'Oswald', 'Poppins'].map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
      </TextField>
      <TextField type="color" size="small" label="Cor" value={cap.color || '#FFFFFF'} onChange={(e) => { setPlan(mergeStyle({ ...plan, caption: { ...cap, color: e.target.value.toUpperCase() } })); markDirty('style'); }} sx={{ width: 64 }} />
      <TextField select size="small" label="Posição" value={cap.position || 'inferior'} onChange={(e) => setPos(e.target.value)} sx={{ minWidth: 110 }}>
        {[['superior', 'Topo'], ['centro', 'Centro'], ['inferior', 'Rodapé']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="Motor" value={plan.captionEngine || ''} onChange={(e) => setEngine(e.target.value || null)} sx={{ minWidth: 120 }}>
        <MenuItem value="">Padrão</MenuItem>
        <MenuItem value="libass">libass</MenuItem>
        <MenuItem value="remotion">Remotion</MenuItem>
      </TextField>
      <FormControlLabel control={<Switch size="small" checked={!!plan.textBehindSubject} onChange={toggleBehind} />} label="Texto atrás" />
    </Paper>
  );

  // ---- palco 9:16 ----
  const capText = clip ? (clip.caption || clip.title || 'Sua legenda') : '';
  // Durante o play mostra só o que está ativo naquele instante; parado mostra tudo (p/ editar).
  const liveEmph = (w) => !playing || (head >= Number(w.start) && head <= Number(w.end));
  const liveMotion = (m) => !playing || m.type === 'progressBar' || (head >= Number(m.start) && head <= Number(m.end));
  const progress = clamp01((head - start) / dur);
  const Stage = (
    <Box
      ref={stageRef}
      sx={{
        position: 'relative', width: '100%', maxWidth: 300, aspectRatio: '9 / 16', mx: 'auto', borderRadius: 3, overflow: 'hidden', bgcolor: '#0d1018', border: '1px solid', borderColor: 'divider', touchAction: 'none', userSelect: 'none', boxShadow: 4,
      }}
    >
      {hasSource ? (
        <Box
          component="video"
          ref={videoRef}
          src={clipSourceVideoUrl(clipId)}
          muted={muted}
          playsInline
          preload="auto"
          onLoadedMetadata={() => { const v = videoRef.current; if (v) { try { v.currentTime = head; } catch (e) { /* noop */ } } }}
          onClick={togglePlay}
          sx={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', bgcolor: '#000', cursor: 'pointer',
          }}
        />
      ) : frame ? (
        <Box component="img" src={frame} alt="" sx={{
          position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover'
        }} />
      ) : null}

      {/* motion: barra + tarja + citação/versículo */}
      {motion.map((m, i) => {
        if (!liveMotion(m)) return null;
        const on = sel && sel.kind === 'motion' && sel.i === i;
        const c = m.color || motionColor;
        if (m.type === 'progressBar') {
          return <Box key={`m${i}`} onClick={() => setSel({ kind: 'motion', i })} sx={{
            position: 'absolute', left: 0, right: 0, [m.position === 'superior' ? 'top' : 'bottom']: 0, height: 6, bgcolor: 'rgba(255,255,255,.2)', cursor: 'pointer'
          }}><Box sx={{ width: `${progress * 100}%`, height: '100%', bgcolor: c }} /></Box>; // eslint-disable-line react/no-array-index-key
        }
        if (m.type === 'lowerThird') {
          return (
            <Box key={`m${i}`} onClick={() => setSel({ kind: 'motion', i })} sx={{
              position: 'absolute', left: '6%', [m.position === 'superior' ? 'top' : 'bottom']: '9%', maxWidth: '84%', px: 1, py: 0.5, borderRadius: 1.5, bgcolor: c, cursor: 'pointer', outline: on ? '2px solid #fff' : 'none'
            }}> {/* eslint-disable-line react/no-array-index-key */}
              <Typography sx={{
                color: '#fff', fontWeight: 800, fontSize: 12, lineHeight: 1.1, whiteSpace: 'nowrap'
              }}>{(m.title || 'Título').toUpperCase()}</Typography>
              {m.subtitle ? <Typography sx={{ color: 'rgba(255,255,255,.9)', fontSize: 9 }}>{m.subtitle}</Typography> : null}
            </Box>
          );
        }
        if (m.type === 'quoteCard' || m.type === 'verseCard') {
          return (
            <Box key={`m${i}`} onClick={() => setSel({ kind: 'motion', i })} sx={{
              position: 'absolute', left: '9%', right: '9%', top: '50%', transform: 'translateY(-50%)', p: 1, borderRadius: 1.5, bgcolor: 'rgba(13,13,20,.8)', borderLeft: `4px solid ${c}`, cursor: 'pointer', outline: on ? '2px solid #fff' : 'none'
            }}> {/* eslint-disable-line react/no-array-index-key */}
              {m.type === 'verseCard' ? <Typography sx={{ color: c, fontWeight: 800, fontSize: 10 }}>{`📖 ${m.reference || ''}`}</Typography> : null}
              <Typography sx={{
                color: '#fff', fontWeight: 600, fontStyle: m.type === 'verseCard' ? 'italic' : 'normal', fontSize: 12, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden'
              }}>{`“${m.text || ''}”`}</Typography>
            </Box>
          );
        }
        // keywordChip (arrastável)
        return (
          <Box key={`m${i}`} onPointerDown={(e) => { drag.current = { kind: 'motion', i }; setSel({ kind: 'motion', i }); e.preventDefault(); }} sx={{
            position: 'absolute', left: `${clamp01(m.x != null ? m.x : 0.5) * 100}%`, top: `${clamp01(m.y != null ? m.y : 0.2) * 100}%`, transform: 'translate(-50%,-50%)', px: 1, py: 0.35, borderRadius: 5, bgcolor: c, color: '#fff', fontWeight: 800, fontSize: 12, whiteSpace: 'nowrap', cursor: 'grab', textTransform: 'uppercase', outline: on ? '2px solid #fff' : 'none'
          }}>{m.text || 'chip'}</Box> // eslint-disable-line react/no-array-index-key
        );
      })}

      {/* destaques (arrastáveis) */}
      {emphasis.map((w, i) => {
        if (!liveEmph(w)) return null;
        const on = sel && sel.kind === 'emph' && sel.i === i;
        return (
          <Box key={`e${i}`} onPointerDown={(e) => { drag.current = { kind: 'emph', i }; setSel({ kind: 'emph', i }); e.preventDefault(); }} sx={{
            position: 'absolute', left: `${clamp01(w.x) * 100}%`, top: `${clamp01(w.y) * 100}%`, transform: 'translate(-50%,-50%)', fontWeight: 900, fontSize: `${Math.max(11, Math.min(40, 12 * (Number(w.scale) || 1.8)))}px`, color: emphColor, textShadow: '0 1px 2px #000,0 0 3px #000', whiteSpace: 'nowrap', cursor: 'grab', opacity: w.behind ? 0.75 : 1, outline: on ? '2px solid #fff' : 'none', borderRadius: 1
          }}>{String(w.text || '').toUpperCase()}</Box> // eslint-disable-line react/no-array-index-key
        );
      })}

      {/* legenda base (prévia) */}
      <Box sx={{
        position: 'absolute', left: 0, right: 0, [cap.position === 'superior' ? 'top' : cap.position === 'centro' ? 'top' : 'bottom']: cap.position === 'centro' ? '50%' : '6%', transform: cap.position === 'centro' ? 'translateY(-50%)' : 'none', textAlign: 'center', px: '6%'
      }}>
        <Box component="span" sx={{
          display: 'inline-block', bgcolor: cap.background && cap.background.enabled ? alpha(cap.background.color || '#000', cap.background.opacity != null ? cap.background.opacity : 0.55) : 'transparent', color: cap.color || '#fff', fontWeight: 800, fontSize: 15, px: 0.8, py: 0.3, borderRadius: 1, textShadow: cap.background && cap.background.enabled ? 'none' : '0 2px 6px rgba(0,0,0,.85)'
        }}>{capText}</Box>
      </Box>
    </Box>
  );

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />} onClick={suggestAll} disabled={busy}>Sugerir tudo (IA)</Button>
        <Tooltip title={hasSource ? 'Reproduzir do cursor até o fim do recorte' : 'Sem vídeo-fonte para reproduzir'}>
          <span>
            <Button variant={playing ? 'contained' : 'outlined'} color={playing ? 'secondary' : 'primary'} startIcon={playing ? <PauseIcon /> : <PlayArrowIcon />} onClick={togglePlay} disabled={busy || !hasSource}>{playing ? 'Pausar' : 'Reproduzir'}</Button>
          </span>
        </Tooltip>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={(e) => setAddAnchor(e.currentTarget)} disabled={busy}>{`Adicionar em ${fmt(head - start)}`}</Button>
        <Menu anchorEl={addAnchor} open={!!addAnchor} onClose={() => setAddAnchor(null)}>
          <MenuItem onClick={() => addAt('emph')}>✨ Palavra de destaque</MenuItem>
          <MenuItem onClick={() => addAt('lowerThird')}>▭ Tarja</MenuItem>
          <MenuItem onClick={() => addAt('keywordChip')}>◗ Chip</MenuItem>
          <MenuItem onClick={() => addAt('quoteCard')}>❝ Citação</MenuItem>
          <MenuItem onClick={() => addAt('verseCard')}>📖 Versículo</MenuItem>
          <MenuItem onClick={() => addAt('progressBar')}>▬ Barra de progresso</MenuItem>
          <MenuItem onClick={() => addAt('track')}>🅰 Dividir legenda aqui</MenuItem>
        </Menu>
        <Button variant="outlined" startIcon={<SaveIcon />} onClick={save} disabled={busy || !isDirty}>Salvar</Button>
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" color="textSecondary" sx={{ alignSelf: 'center' }}>Arraste no palco e na timeline • “Prévia real” mostra animado.</Typography>
      </Stack>

      {StyleBar}

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
        <Box sx={{ width: { xs: '100%', md: 320 }, flexShrink: 0 }}>{Stage}</Box>
        <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
          <PropertyPanel
            sel={sel}
            emphasis={emphasis}
            motion={motion}
            tracks={tracks}
            emphColor={emphColor}
            motionColor={motionColor}
            onEmphColor={(c) => { setEmphColor(c); markDirty('emph'); }}
            onMotionColor={(c) => { setMotionColor(c); markDirty('motion'); }}
            patchEmph={patchEmph}
            patchMotion={patchMotion}
            patchTrack={patchTrack}
            onSplit={splitTrack}
            onRemove={removeSel}
            clipStart={start}
          />
        </Box>
      </Stack>

      {/* TIMELINE */}
      <Paper elevation={0} sx={{
        p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider'
      }}>
        <Timeline
          tracks={tracks}
          emphasis={emphasis}
          motion={motion}
          sel={sel}
          onSel={setSel}
          pct={pct}
          clipStart={start}
          dur={dur}
          head={head}
          onScrub={seekTo}
          onScrubCommit={hasSource ? null : fetchFrameAt}
          onRetime={onRetime}
          playing={playing}
          canPlay={hasSource}
          onPlayToggle={togglePlay}
          onInteract={pause}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
        />
      </Paper>
    </Stack>
  );
}

// ───────── Propriedades do item selecionado ─────────
function PropertyPanel({
  sel, emphasis, motion, tracks, emphColor, motionColor, onEmphColor, onMotionColor, patchEmph, patchMotion, patchTrack, onSplit, onRemove, clipStart,
}) {
  if (!sel) {
    return (
      <Paper elevation={0} sx={{
        p: 3, borderRadius: 3, border: '1px dashed', borderColor: 'divider', textAlign: 'center', minHeight: 140, display: 'flex', flexDirection: 'column', justifyContent: 'center',
      }}
      >
        <Typography color="textSecondary">Selecione um item no palco ou na linha do tempo para editar aqui.</Typography>
      </Paper>
    );
  }
  const box = (children) => (
    <Paper elevation={0} sx={{
      p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider'
    }}>
      <Stack spacing={1.5}>{children}</Stack>
    </Paper>
  );

  if (sel.kind === 'emph') {
    const w = emphasis[sel.i]; if (!w) return null;
    return box([
      <Stack key="h" direction="row" alignItems="center" spacing={1}>
        <Chip size="small" label="Destaque" sx={{ bgcolor: LANE.destaque, color: '#fff', fontWeight: 700 }} />
        <Chip size="small" variant="outlined" label={fmt(Number(w.start) - clipStart)} />
        <Box sx={{ flex: 1 }} />
        <Tooltip title="Excluir"><IconButton size="small" color="error" onClick={onRemove}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
      </Stack>,
      <TextField key="t" size="small" label="Palavra" value={w.text || ''} onChange={(e) => patchEmph(sel.i, { text: e.target.value })} />,
      <Stack key="r1" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField select size="small" label="Animação" value={w.animation || 'pop'} onChange={(e) => patchEmph(sel.i, { animation: e.target.value })} sx={{ minWidth: 130 }}>
          {EMPH_ANIMS.map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Fonte" value={w.fontFamily || ''} onChange={(e) => patchEmph(sel.i, { fontFamily: e.target.value })} sx={{ minWidth: 130 }}>
          {FONTS.map((f) => <MenuItem key={f || 'd'} value={f}>{f || 'Padrão'}</MenuItem>)}
        </TextField>
        <FormControlLabel control={<Switch size="small" checked={!!w.behind} onChange={(e) => patchEmph(sel.i, { behind: e.target.checked })} />} label="Atrás" />
      </Stack>,
      <Stack key="r2" direction="row" spacing={2} alignItems="center">
        <Box sx={{ flex: 1 }}>
          <Typography variant="caption" color="textSecondary">{`Tamanho · ${Math.round(110 * (Number(w.scale) || 1.8))}px`}</Typography>
          <Slider size="small" min={1.2} max={5} step={0.1} value={Number(w.scale) || 1.8} onChange={(_, v) => patchEmph(sel.i, { scale: v })} />
        </Box>
        <Tooltip title="Cor única dos destaques"><TextField type="color" size="small" label="Cor" value={emphColor} onChange={(e) => onEmphColor(e.target.value.toUpperCase())} sx={{ width: 64 }} /></Tooltip>
      </Stack>,
      <Typography key="hint" variant="caption" color="textSecondary">Arraste a palavra no palco para posicionar.</Typography>,
    ]);
  }

  if (sel.kind === 'motion') {
    const m = motion[sel.i]; if (!m) return null;
    const hasBg = ['lowerThird', 'keywordChip', 'quoteCard', 'verseCard'].includes(m.type);
    return box([
      <Stack key="h" direction="row" alignItems="center" spacing={1}>
        <Chip size="small" label={MOTION_LABEL[m.type] || m.type} sx={{ bgcolor: LANE.motion, color: '#fff', fontWeight: 700 }} />
        {m.type !== 'progressBar' ? <Chip size="small" variant="outlined" label={fmt(Number(m.start) - clipStart)} /> : <Chip size="small" variant="outlined" label="recorte todo" />}
        <Box sx={{ flex: 1 }} />
        <Tooltip title="Excluir"><IconButton size="small" color="error" onClick={onRemove}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
      </Stack>,
      m.type === 'lowerThird' ? (
        <Stack key="lt" direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField size="small" label="Título" value={m.title || ''} onChange={(e) => patchMotion(sel.i, { title: e.target.value })} sx={{ flex: 1 }} />
          <TextField size="small" label="Subtítulo" value={m.subtitle || ''} onChange={(e) => patchMotion(sel.i, { subtitle: e.target.value })} sx={{ flex: 1 }} />
        </Stack>
      ) : null,
      m.type === 'keywordChip' ? <TextField key="kc" size="small" label="Palavra" value={m.text || ''} onChange={(e) => patchMotion(sel.i, { text: e.target.value })} /> : null,
      m.type === 'quoteCard' ? <TextField key="qc" size="small" label="Citação" value={m.text || ''} onChange={(e) => patchMotion(sel.i, { text: e.target.value })} multiline maxRows={3} /> : null,
      m.type === 'verseCard' ? (
        <Stack key="vc" direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField size="small" label="Referência" value={m.reference || ''} onChange={(e) => patchMotion(sel.i, { reference: e.target.value })} sx={{ width: { xs: '100%', sm: 150 } }} />
          <TextField size="small" label="Versículo" value={m.text || ''} onChange={(e) => patchMotion(sel.i, { text: e.target.value })} multiline maxRows={3} sx={{ flex: 1 }} />
        </Stack>
      ) : null,
      <Stack key="r1" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        {m.type !== 'progressBar' ? (
          <TextField select size="small" label="Animação" value={m.anim || 'fade'} onChange={(e) => patchMotion(sel.i, { anim: e.target.value })} sx={{ minWidth: 130 }}>
            {MOTION_ANIMS.map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
          </TextField>
        ) : null}
        {hasBg ? (
          <TextField select size="small" label="Fundo" value={m.bgStyle || 'solid'} onChange={(e) => patchMotion(sel.i, { bgStyle: e.target.value })} sx={{ minWidth: 120 }}>
            {BG_STYLES.map((b) => <MenuItem key={b} value={b}>{b}</MenuItem>)}
          </TextField>
        ) : null}
        <Tooltip title="Cor dos elementos de motion"><TextField type="color" size="small" label="Cor" value={motionColor} onChange={(e) => onMotionColor(e.target.value.toUpperCase())} sx={{ width: 64 }} /></Tooltip>
      </Stack>,
      <Box key="sz">
        <Typography variant="caption" color="textSecondary">Tamanho</Typography>
        <Slider size="small" min={0.6} max={2.2} step={0.1} value={Number(m.scale) || 1} onChange={(_, v) => patchMotion(sel.i, { scale: v })} />
      </Box>,
      m.type === 'keywordChip' ? <Typography key="hint" variant="caption" color="textSecondary">Arraste o chip no palco para posicionar.</Typography> : null,
    ]);
  }

  // track
  const t = tracks[sel.i]; if (!t) return null;
  return box([
    <Stack key="h" direction="row" alignItems="center" spacing={1}>
      <Chip size="small" label="Legenda · trecho" sx={{ bgcolor: LANE.legenda, color: '#fff', fontWeight: 700 }} />
      <Chip size="small" variant="outlined" label={`${fmt(Number(t.start) - clipStart)}–${fmt(Number(t.end) - clipStart)}`} />
      <Box sx={{ flex: 1 }} />
      <Tooltip title="Dividir ao meio"><span><IconButton size="small" onClick={() => onSplit(sel.i)} disabled={(Number(t.end) - Number(t.start)) < 1.5}><CallSplitIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Excluir trecho"><IconButton size="small" color="error" onClick={onRemove}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
    </Stack>,
    <Stack key="r1" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
      <TextField select size="small" label="Animação" value={t.animation || 'palavra'} onChange={(e) => patchTrack(sel.i, { animation: e.target.value })} sx={{ minWidth: 150 }}>
        {['nenhuma', 'fade', 'palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'].map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
      </TextField>
      <TextField type="number" size="small" label="Tamanho" inputProps={{ step: 0.05, min: 1, max: 1.8 }} value={Number(t.wordScale) || 1.15} onChange={(e) => patchTrack(sel.i, { wordScale: Math.min(1.8, Math.max(1, Number(e.target.value))) })} sx={{ width: 100 }} />
      <TextField type="color" size="small" label="Cor" value={t.color || '#FFFFFF'} onChange={(e) => patchTrack(sel.i, { color: e.target.value.toUpperCase() })} sx={{ width: 64 }} />
    </Stack>,
  ]);
}
PropertyPanel.propTypes = {
  sel: PropTypes.object,
  emphasis: PropTypes.arrayOf(PropTypes.object).isRequired,
  motion: PropTypes.arrayOf(PropTypes.object).isRequired,
  tracks: PropTypes.arrayOf(PropTypes.object).isRequired,
  emphColor: PropTypes.string.isRequired,
  motionColor: PropTypes.string.isRequired,
  onEmphColor: PropTypes.func.isRequired,
  onMotionColor: PropTypes.func.isRequired,
  patchEmph: PropTypes.func.isRequired,
  patchMotion: PropTypes.func.isRequired,
  patchTrack: PropTypes.func.isRequired,
  onSplit: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  clipStart: PropTypes.number.isRequired,
};
PropertyPanel.defaultProps = { sel: null };

// ───────── Timeline (3 pistas) ─────────
function Timeline({
  tracks, emphasis, motion, sel, onSel, pct, clipStart, dur, head, onScrub, onScrubCommit, onRetime,
  playing, canPlay, onPlayToggle, onInteract, muted, onToggleMute,
}) {
  const isSel = (kind, i) => sel && sel.kind === kind && sel.i === i;
  const scrubRef = useRef(null);
  const act = useRef(null);
  const headRef = useRef(head); headRef.current = head;
  const timeAt = (clientX, el) => {
    if (!el) return clipStart;
    const r = el.getBoundingClientRect();
    return clipStart + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur;
  };
  const onMove = useCallback((e) => {
    const a = act.current; if (!a) return;
    if (a.mode === 'scrub') { onScrub(timeAt(e.clientX, scrubRef.current)); return; }
    onRetime(a.kind, a.i, timeAt(e.clientX, a.trackEl) - a.grab);
  }, [onScrub, onRetime, dur, clipStart]);
  const onUp = useCallback(() => {
    const a = act.current; act.current = null;
    if (a && a.mode === 'scrub' && onScrubCommit) onScrubCommit(headRef.current);
  }, [onScrubCommit]);
  useEffect(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [onMove, onUp]);
  const startScrub = (e) => { if (playing && onInteract) onInteract(); act.current = { mode: 'scrub' }; onScrub(timeAt(e.clientX, scrubRef.current)); };
  const startBlock = (kind, i, itemStart, e) => {
    if (playing && onInteract) onInteract();
    const trackEl = e.currentTarget.closest('[data-track]');
    act.current = {
      mode: 'block', kind, i, trackEl, grab: timeAt(e.clientX, trackEl) - Number(itemStart),
    };
    onSel({ kind, i }); e.stopPropagation(); e.preventDefault();
  };
  const playline = <Box sx={{
    position: 'absolute', top: 0, bottom: 0, left: `${pct(head)}%`, width: '2px', bgcolor: 'primary.main', zIndex: 4, pointerEvents: 'none'
  }} />;
  const laneBox = {
    position: 'relative', flex: 1, height: 30, bgcolor: 'action.hover', borderRadius: 1, overflow: 'hidden'
  };
  const lbl = {
    width: 82, flexShrink: 0, fontSize: 12, fontWeight: 700, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.75
  };
  return (
    <Stack spacing={0.75}>
      <Stack direction="row" alignItems="baseline" spacing={1}>
        <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>Linha do tempo</Typography>
        <Typography variant="caption" color="textSecondary">arraste os blocos p/ mudar o tempo • arraste a régua p/ mover o cursor</Typography>
      </Stack>
      {/* Régua / scrub */}
      <Stack direction="row" spacing={1} alignItems="center">
        <Tooltip title={canPlay ? (playing ? 'Pausar' : 'Reproduzir') : 'Sem vídeo-fonte'}>
          <span>
            <IconButton size="small" color="primary" onClick={onPlayToggle} disabled={!canPlay} sx={{ bgcolor: 'action.hover' }}>
              {playing ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={muted ? 'Ativar som' : 'Silenciar'}>
          <span>
            <IconButton size="small" onClick={onToggleMute} disabled={!canPlay}>
              {muted ? <VolumeOffIcon fontSize="small" /> : <VolumeUpIcon fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
        <Box sx={{
          minWidth: 74, textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'text.secondary', fontVariantNumeric: 'tabular-nums'
        }}>{`${fmt(head - clipStart)} / ${fmt(dur)}`}</Box>
        <Box ref={scrubRef} onPointerDown={startScrub} sx={{
          position: 'relative', flex: 1, height: 16, borderRadius: 1, bgcolor: 'action.hover', cursor: 'pointer', border: '1px solid', borderColor: 'divider'
        }}>
          <Box sx={{
            position: 'absolute', top: -3, height: 22, width: '2px', bgcolor: 'primary.main', left: `${pct(head)}%`
          }} />
          <Box sx={{
            position: 'absolute', top: -6, left: `${pct(head)}%`, transform: 'translateX(-50%)', width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '6px solid', borderTopColor: 'primary.main'
          }} />
        </Box>
      </Stack>
      {/* Legenda */}
      <Stack direction="row" spacing={1} alignItems="center">
        <Box sx={lbl}><Box sx={{
          width: 9, height: 9, borderRadius: 0.5, bgcolor: LANE.legenda
        }} />Legenda</Box>
        <Box data-track sx={laneBox}>
          {playline}
          {tracks.map((t, i) => (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              onClick={() => onSel({ kind: 'track', i })}
              sx={{
                position: 'absolute', top: 2, bottom: 2, left: `${pct(t.start)}%`, width: `${Math.max(2, pct(t.end) - pct(t.start))}%`, bgcolor: t.color || LANE.legenda, borderRadius: 0.75, cursor: 'pointer', border: isSel('track', i) ? '2px solid #fff' : '1.5px solid transparent', display: 'flex', alignItems: 'center', px: 0.5, overflow: 'hidden'
              }}
            >
              <Typography noWrap sx={{ color: '#fff', fontSize: 9.5, fontWeight: 700 }}>{t.animation || ''}</Typography>
            </Box>
          ))}
          {!tracks.length ? <Typography variant="caption" sx={{
            position: 'absolute', left: 8, top: 6, color: 'text.disabled'
          }}>sem edição dinâmica</Typography> : null}
        </Box>
      </Stack>
      {/* Destaques */}
      <Stack direction="row" spacing={1} alignItems="center">
        <Box sx={lbl}><Box sx={{
          width: 9, height: 9, borderRadius: 0.5, bgcolor: LANE.destaque
        }} />Destaques</Box>
        <Box data-track sx={laneBox}>
          {playline}
          {emphasis.map((w, i) => (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              onPointerDown={(e) => startBlock('emph', i, w.start, e)}
              title={w.text}
              sx={{
                position: 'absolute', top: '50%', left: `${pct(w.start)}%`, transform: 'translate(-50%,-50%)', bgcolor: LANE.destaque, color: '#fff', fontSize: 9.5, fontWeight: 800, px: 0.75, py: 0.2, borderRadius: 5, cursor: 'pointer', whiteSpace: 'nowrap', border: isSel('emph', i) ? '2px solid #fff' : '1.5px solid transparent', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis'
              }}
            >
              {String(w.text || '').toUpperCase()}
            </Box>
          ))}
          {!emphasis.length ? <Typography variant="caption" sx={{
            position: 'absolute', left: 8, top: 6, color: 'text.disabled'
          }}>sem destaques</Typography> : null}
        </Box>
      </Stack>
      {/* Motion */}
      <Stack direction="row" spacing={1} alignItems="center">
        <Box sx={lbl}><Box sx={{
          width: 9, height: 9, borderRadius: 0.5, bgcolor: LANE.motion
        }} />Motion</Box>
        <Box data-track sx={laneBox}>
          {playline}
          {motion.map((m, i) => {
            const whole = m.type === 'progressBar';
            const left = whole ? 0 : pct(m.start);
            const width = whole ? 100 : Math.max(3, pct(m.end) - pct(m.start));
            return (
              <Box
                // eslint-disable-next-line react/no-array-index-key
                key={i}
                onPointerDown={(e) => { if (!whole) startBlock('motion', i, m.start, e); }}
                onClick={() => onSel({ kind: 'motion', i })}
                sx={{
                  position: 'absolute', top: whole ? 'auto' : 2, bottom: whole ? 2 : 2, height: whole ? 5 : undefined, left: `${left}%`, width: `${width}%`, bgcolor: m.color || LANE.motion, borderRadius: 0.75, cursor: 'pointer', border: isSel('motion', i) ? '2px solid #fff' : '1.5px solid transparent', display: 'flex', alignItems: 'center', px: 0.5, overflow: 'hidden', opacity: whole ? 0.9 : 1
                }}
              >
                {!whole ? <Typography noWrap sx={{ color: '#fff', fontSize: 9.5, fontWeight: 700 }}>{MOTION_LABEL[m.type] || m.type}</Typography> : null}
              </Box>
            );
          })}
          {!motion.length ? <Typography variant="caption" sx={{
            position: 'absolute', left: 8, top: 6, color: 'text.disabled'
          }}>sem motion</Typography> : null}
        </Box>
      </Stack>
      <Typography variant="caption" color="textSecondary" sx={{ mt: 0.5 }}>{`Recorte 0:00–${fmt((tracks[0] ? Number(tracks[tracks.length - 1].end) - clipStart : 0) || 0)} · clique num item para editar acima`}</Typography>
    </Stack>
  );
}
Timeline.propTypes = {
  tracks: PropTypes.arrayOf(PropTypes.object).isRequired,
  emphasis: PropTypes.arrayOf(PropTypes.object).isRequired,
  motion: PropTypes.arrayOf(PropTypes.object).isRequired,
  sel: PropTypes.object,
  onSel: PropTypes.func.isRequired,
  pct: PropTypes.func.isRequired,
  clipStart: PropTypes.number.isRequired,
  dur: PropTypes.number.isRequired,
  head: PropTypes.number.isRequired,
  onScrub: PropTypes.func.isRequired,
  onScrubCommit: PropTypes.func,
  onRetime: PropTypes.func.isRequired,
  playing: PropTypes.bool.isRequired,
  canPlay: PropTypes.bool.isRequired,
  onPlayToggle: PropTypes.func.isRequired,
  onInteract: PropTypes.func.isRequired,
  muted: PropTypes.bool.isRequired,
  onToggleMute: PropTypes.func.isRequired,
};
Timeline.defaultProps = { sel: null, onScrubCommit: null };

ClipStudio.propTypes = {
  clip: PropTypes.object.isRequired,
  plan: PropTypes.object.isRequired,
  setPlan: PropTypes.func.isRequired,
  notify: PropTypes.func.isRequired,
  onSaved: PropTypes.func,
  windowStart: PropTypes.number,
  windowEnd: PropTypes.number,
};
ClipStudio.defaultProps = { onSaved: null, windowStart: 0, windowEnd: 1 };

export default ClipStudio;
