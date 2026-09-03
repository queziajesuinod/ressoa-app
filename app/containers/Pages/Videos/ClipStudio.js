import React, {
  useState, useEffect, useRef, useCallback,
} from 'react';
import PropTypes from 'prop-types';
import { alpha, useTheme } from '@mui/material/styles';
import { keyframes } from '@mui/system';
import useMediaQuery from '@mui/material/useMediaQuery';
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
import LinearProgress from '@mui/material/LinearProgress';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import Menu from '@mui/material/Menu';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import FitScreenIcon from '@mui/icons-material/FitScreen';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import TuneIcon from '@mui/icons-material/Tune';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import BrushIcon from '@mui/icons-material/Brush';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import ImageIcon from '@mui/icons-material/Image';
import SmartDisplayIcon from '@mui/icons-material/SmartDisplay';
import LoginIcon from '@mui/icons-material/Login';
import LogoutIcon from '@mui/icons-material/Logout';
import ClipStylePanel, { mergeStyle } from './ClipStylePanel';
import ClipTranscriptPanel from './ClipTranscriptPanel';
import ClipCoverPanel from './ClipCoverPanel';
import {
  previewClipFrames, clipSourceVideoUrl, saveEmphasisWords, saveMotion, saveCaptionPlan, setClipStyle,
  suggestEmphasisWords, suggestMotion, suggestCaptionPlan, updateClip, fetchClipTranscript, updateClipTranscriptSegment,
  suggestEmphasisFromVoice, suggestVerseCards,
  previewClipVideo, fetchClipPreviewBlobUrl, fetchClipPreviewProgress,
} from '../../../utils/youtubeClient';

// animação de entrada dos elementos quando surgem durante o play (WYSIWYG)
const kFade = keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
// keyframes por animação de destaque (mantêm o translate(-50%,-50%) da posição)
const EMPH_KF = {
  cair: keyframes({ '0%': { transform: 'translate(-50%,-160%)', opacity: 0 }, '100%': { transform: 'translate(-50%,-50%)', opacity: 1 } }),
  subir: keyframes({ '0%': { transform: 'translate(-50%,60%)', opacity: 0 }, '100%': { transform: 'translate(-50%,-50%)', opacity: 1 } }),
  zoom: keyframes({ '0%': { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 }, '100%': { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 } }),
  pop: keyframes({ '0%': { transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 }, '60%': { transform: 'translate(-50%,-50%) scale(1.18)', opacity: 1 }, '100%': { transform: 'translate(-50%,-50%) scale(1)' } }),
  elastico: keyframes({
    '0%': { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, '55%': { transform: 'translate(-50%,-50%) scale(1.25)', opacity: 1 }, '75%': { transform: 'translate(-50%,-50%) scale(.9)' }, '100%': { transform: 'translate(-50%,-50%) scale(1)' },
  }),
  girar: keyframes({ '0%': { transform: 'translate(-50%,-50%) rotate(-200deg) scale(.4)', opacity: 0 }, '100%': { transform: 'translate(-50%,-50%) rotate(0) scale(1)', opacity: 1 } }),
  deslizar: keyframes({ '0%': { transform: 'translate(-160%,-50%)', opacity: 0 }, '100%': { transform: 'translate(-50%,-50%)', opacity: 1 } }),
  tremor: keyframes({
    '0%,100%': { transform: 'translate(-50%,-50%)' }, '20%': { transform: 'translate(-54%,-50%)' }, '40%': { transform: 'translate(-46%,-50%)' }, '60%': { transform: 'translate(-53%,-50%)' }, '80%': { transform: 'translate(-47%,-50%)' },
  }),
};
const emphAnimCss = (name, playing) => {
  if (!playing) return 'none';
  if (name === 'tremor') return `${EMPH_KF.tremor} .5s ease-in-out infinite`;
  const kf = EMPH_KF[name];
  return kf ? `${kf} .45s cubic-bezier(.2,.8,.2,1) both` : 'none';
};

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
  clip, plan, setPlan, notify, onSaved, windowStart, windowEnd, onTrim, caption, onCaption,
}) {
  const clipId = clip && clip.id;
  const hasSource = !!(clip && clip.video && clip.video.hasSource);
  const start = Number(windowStart) || 0;
  const end = Number(windowEnd) || (start + 1);
  const dur = Math.max(0.1, end - start);
  const theme = useTheme();
  const isMd = useMediaQuery(theme.breakpoints.up('md'));
  const [tool, setTool] = useState('estilo'); // painel lateral ativo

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
  const [addAnchor, setAddAnchor] = useState(null); // menu "+ Motion"
  const [aiAnchor, setAiAnchor] = useState(null); // menu "IA"
  const [dirty, setDirty] = useState({});
  const [busy, setBusy] = useState(false);
  const [segments, setSegments] = useState([]); // transcrição p/ legenda WYSIWYG
  const [words, setWords] = useState([]);
  const [previewUrl, setPreviewUrl] = useState(null); // prévia queimada tocando NO palco
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewProg, setPreviewProg] = useState(null);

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

  // Transcrição (segmentos + palavras) → legenda real sincronizada no palco.
  useEffect(() => {
    let alive = true;
    fetchClipTranscript(clipId).then((d) => {
      if (!alive) return;
      setSegments(Array.isArray(d.segments) ? d.segments : []);
      setWords(Array.isArray(d.words) ? d.words : []);
    }).catch(() => {});
    return () => { alive = false; };
  }, [clipId]);

  // Corrigir o texto de uma fala (vale p/ a legenda de verdade — re-sincroniza words).
  const editSegment = async (index, text) => {
    try {
      const r = await updateClipTranscriptSegment(clipId, index, text);
      if (Array.isArray(r.segments)) setSegments(r.segments);
      if (Array.isArray(r.words)) setWords(r.words);
      notify('Fala corrigida na transcrição.');
    } catch (err) { notify(err.message, 'error'); }
  };

  // ---- PRÉVIA REAL (queimada) tocando NO PALCO — uma prévia só, sem segundo box ----
  const closePreview = useCallback(() => {
    setPreviewUrl((old) => { if (old) URL.revokeObjectURL(old); return null; });
  }, []);
  const genPreview = useCallback(async (real) => {
    if (!clipId || !hasSource) { notify('Sem vídeo-fonte para gerar a prévia.', 'info'); return; }
    const fullSecs = Math.max(1, Math.ceil(end - start));
    const v = videoRef.current; if (v) v.pause();
    setPreviewBusy(true); setPreviewProg(null);
    try {
      await previewClipVideo(clipId, plan, { start, end }, real ? { real: true, maxSeconds: fullSecs } : { engine: 'libass', maxSeconds: fullSecs });
      const url = await fetchClipPreviewBlobUrl(clipId);
      setPreviewUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
    } catch (err) { notify(err.message, 'error'); } finally { setPreviewBusy(false); }
  }, [clipId, hasSource, plan, start, end]);
  useEffect(() => {
    if (!previewBusy) { setPreviewProg(null); return undefined; }
    let alive = true;
    const poll = () => { fetchClipPreviewProgress(clipId).then((p) => { if (alive && p && !p.idle) setPreviewProg({ pct: p.pct, phase: p.phase }); }).catch(() => {}); };
    poll();
    const t = setInterval(poll, 700);
    return () => { alive = false; clearInterval(t); };
  }, [previewBusy, clipId]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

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
  // Selecionar um item (palco/timeline) abre o painel de Propriedades automaticamente.
  const pickSel = useCallback((s) => { setSel(s); if (s) setTool('props'); }, []);

  // ---- corte (trim) — controlado pelo pai; usa o playhead p/ marcar início/fim ----
  const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
  const doTrim = (s, e) => { onTrim(s, e); markDirty('core'); };
  const markStart = () => doTrim(clampN(head, 0, end - 0.5), end);
  const markEnd = () => doTrim(start, Math.max(start + 0.5, Number(head) || end));
  const setCaptionLocal = (v) => { if (onCaption) onCaption(v); markDirty('core'); };
  const enhanceAudio = !!(plan.audio && plan.audio.enhance);
  const toggleAudio = () => { setPlan(mergeStyle({ ...plan, audio: { ...plan.audio, enhance: !enhanceAudio } })); markDirty('style'); };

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

  // ✂️ CORTAR A LEGENDA NO CURSOR (Ctrl+K) — divide o trecho de legenda no playhead.
  // Se ainda não houver trechos, cria dois cobrindo o recorte, cortados no cursor.
  // Assim cada lado vira um trecho independente (estilo próprio, só o texto dele).
  const cutCaptionAtHead = useCallback(() => {
    const at = Math.round(head * 10) / 10;
    if (at <= start + 0.15 || at >= end - 0.15) {
      notify('Posicione o cursor dentro do recorte e corte a legenda ali (Ctrl+K).', 'info');
      return;
    }
    const arr = tracks.map((x) => ({ ...x })).sort((a, b) => Number(a.start) - Number(b.start));
    let idx = arr.findIndex((t) => at > Number(t.start) + 0.05 && at < Number(t.end) - 0.05);
    if (idx < 0) {
      // cursor num vão (ou sem trechos) → cria um cobrindo do limite anterior ao próximo
      const before = arr.filter((t) => Number(t.end) <= at).pop();
      const after = arr.find((t) => Number(t.start) >= at);
      const s = before ? Number(before.end) : start;
      const e = after ? Number(after.start) : end;
      if (at <= s + 0.15 || at >= e - 0.15) { notify('Não deu para cortar exatamente aqui — mova um pouco o cursor.', 'info'); return; }
      const nt = { start: s, end: e, animation: (arr[0] && arr[0].animation) || 'palavra' };
      arr.push(nt);
      arr.sort((a, b) => Number(a.start) - Number(b.start));
      idx = arr.findIndex((t) => t === nt);
    }
    const t = arr[idx];
    arr.splice(idx, 1, { ...t, end: at }, { ...t, start: at, label: null });
    setTracks(arr);
    markDirty('tracks');
    notify('Legenda cortada no cursor — clique no trecho e estilize (fonte/cor) no painel Camadas.');
  }, [head, start, end, tracks]);
  const cutRef = useRef(cutCaptionAtHead); cutRef.current = cutCaptionAtHead;
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || (e.key !== 'k' && e.key !== 'K')) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      e.preventDefault();
      cutRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
    } else if (kind === 'track') {
      setTracks((prev) => prev.map((it, idx) => {
        if (idx !== i) return it;
        const d = Math.max(0.3, (Number(it.end) - Number(it.start)) || 1);
        const s = Math.min(end - 0.3, Math.max(start, newStart));
        return { ...it, start: Math.round(s * 100) / 100, end: Math.min(end, s + d) };
      }));
      markDirty('tracks');
    }
  };

  // Redimensionar borda de um bloco (arrastar as pontas): patch {start} ou {end}.
  const onEdge = (kind, i, patch) => {
    if (kind === 'track') patchTrack(i, patch);
    else if (kind === 'motion') patchMotion(i, patch);
    else if (kind === 'emph') patchEmph(i, patch);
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
      pickSel({ kind: 'emph', i: emphasis.length });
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
      pickSel({ kind: 'motion', i: motion.length });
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

  // ---- salvar TUDO (corte + legenda + estilo + fatias mexidas do plano) ----
  const save = async () => {
    setBusy(true);
    try {
      if (dirty.core) await updateClip(clipId, { startSeconds: Number(start), endSeconds: Number(end), caption: caption || '' });
      if (dirty.tracks) await saveCaptionPlan(clipId, tracks.length ? { tracks } : null);
      if (dirty.emph) await saveEmphasisWords(clipId, emphasis, emphColor);
      if (dirty.motion) await saveMotion(clipId, motion, motionColor);
      if (dirty.style) await setClipStyle(clipId, plan);
      notify('Recorte salvo (corte + legenda + estilo + camadas).', 'success');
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
  // IA por tipo (a partir do menu "IA"). Salve suas edições antes — a IA recarrega o recorte.
  const suggestOne = async (which) => {
    setAiAnchor(null);
    setBusy(true);
    try {
      if (which === 'caption') await suggestCaptionPlan(clipId);
      else if (which === 'emph') await suggestEmphasisWords(clipId);
      else if (which === 'voice') await suggestEmphasisFromVoice(clipId);
      else if (which === 'motion') await suggestMotion(clipId);
      else if (which === 'verses') await suggestVerseCards(clipId);
      notify('IA aplicada — recarregando o recorte.', 'success');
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
      <TextField select size="small" label="Linhas" value={Number(cap.maxLines) || 2} onChange={(e) => { setPlan(mergeStyle({ ...plan, caption: { ...cap, maxLines: Number(e.target.value) } })); markDirty('style'); }} sx={{ minWidth: 100 }}>
        <MenuItem value={1}>1 linha</MenuItem>
        <MenuItem value={2}>2 linhas</MenuItem>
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

  // ---- legenda WYSIWYG por TRECHO: mostra só o texto que referencia a região do playhead ----
  const wordText = (w) => String(w.word != null ? w.word : (w.text != null ? w.text : ''));
  const activeTrackIdx = tracks.findIndex((t) => head >= Number(t.start) && head < Number(t.end));
  const activeTrack = activeTrackIdx >= 0 ? tracks[activeTrackIdx] : null;
  const activeSeg = segments.find((s) => head >= Number(s.start) && head < Number(s.end)) || null;
  const capColor = (activeTrack && activeTrack.color) || cap.color || '#FFFFFF';
  const capScale = Number(activeTrack && activeTrack.wordScale) || 1;
  const capFont = (activeTrack && activeTrack.fontFamily) || cap.fontFamily || '';
  // janela de exibição: se há um trecho (track) ativo, restringe às palavras DELE; senão, a fala inteira
  const winA = activeTrack ? Number(activeTrack.start) : (activeSeg ? Number(activeSeg.start) : null);
  const winB = activeTrack ? Number(activeTrack.end) : (activeSeg ? Number(activeSeg.end) : null);
  const inWin = winA != null && head >= winA && head <= winB;
  const capWords = inWin ? words.filter((w) => Number(w.end) > winA - 0.05 && Number(w.start) < winB + 0.05) : [];
  const capFallback = inWin
    ? segments
      .filter((s) => Number(s.end) > winA && Number(s.start) < winB)
      .map((s) => String(s.text || '').trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';
  const capStr = capWords.length ? '' : (capFallback || (!inWin && !playing ? capText : ''));
  const renderCap = capWords.length > 0 || !!capStr;
  const capBg = cap.background && cap.background.enabled;
  const capMaxLines = Math.max(1, Number(cap.maxLines) || 2); // respeita 1/2 linhas na prévia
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
          return <Box key={`m${i}`} onClick={() => pickSel({ kind: 'motion', i })} sx={{
            position: 'absolute', left: 0, right: 0, [m.position === 'superior' ? 'top' : 'bottom']: 0, height: 6, bgcolor: 'rgba(255,255,255,.2)', cursor: 'pointer'
          }}><Box sx={{ width: `${progress * 100}%`, height: '100%', bgcolor: c }} /></Box>; // eslint-disable-line react/no-array-index-key
        }
        if (m.type === 'lowerThird') {
          return (
            <Box key={`m${i}`} onClick={() => pickSel({ kind: 'motion', i })} sx={{
              position: 'absolute', left: '6%', [m.position === 'superior' ? 'top' : 'bottom']: '9%', maxWidth: '84%', px: 1, py: 0.5, borderRadius: 1.5, bgcolor: c, cursor: 'pointer', outline: on ? '2px solid #fff' : 'none', animation: playing ? `${kFade} .3s ease-out` : 'none'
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
            <Box key={`m${i}`} onClick={() => pickSel({ kind: 'motion', i })} sx={{
              position: 'absolute', left: '9%', right: '9%', top: '50%', transform: 'translateY(-50%)', p: 1, borderRadius: 1.5, bgcolor: 'rgba(13,13,20,.8)', borderLeft: `4px solid ${c}`, cursor: 'pointer', outline: on ? '2px solid #fff' : 'none', animation: playing ? `${kFade} .3s ease-out` : 'none'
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
          <Box key={`m${i}`} onPointerDown={(e) => { drag.current = { kind: 'motion', i }; pickSel({ kind: 'motion', i }); e.preventDefault(); }} sx={{
            position: 'absolute', left: `${clamp01(m.x != null ? m.x : 0.5) * 100}%`, top: `${clamp01(m.y != null ? m.y : 0.2) * 100}%`, transform: 'translate(-50%,-50%)', px: 1, py: 0.35, borderRadius: 5, bgcolor: c, color: '#fff', fontWeight: 800, fontSize: 12, whiteSpace: 'nowrap', cursor: 'grab', textTransform: 'uppercase', outline: on ? '2px solid #fff' : 'none', animation: playing ? `${kFade} .3s ease-out` : 'none'
          }}>{m.text || 'chip'}</Box> // eslint-disable-line react/no-array-index-key
        );
      })}

      {/* destaques (arrastáveis) */}
      {emphasis.map((w, i) => {
        if (!liveEmph(w)) return null;
        const on = sel && sel.kind === 'emph' && sel.i === i;
        return (
          <Box key={`e${i}`} onPointerDown={(e) => { drag.current = { kind: 'emph', i }; pickSel({ kind: 'emph', i }); e.preventDefault(); }} sx={{
            position: 'absolute', left: `${clamp01(w.x) * 100}%`, top: `${clamp01(w.y) * 100}%`, transform: 'translate(-50%,-50%)', fontFamily: w.fontFamily ? `'${w.fontFamily}'` : undefined, fontWeight: 900, fontSize: `${Math.max(11, Math.min(40, 12 * (Number(w.scale) || 1.8)))}px`, color: emphColor, textShadow: '0 1px 2px #000,0 0 3px #000', whiteSpace: 'nowrap', cursor: 'grab', opacity: w.behind ? 0.75 : 1, outline: on ? '2px solid #fff' : 'none', borderRadius: 1, animation: emphAnimCss(w.animation, playing)
          }}>{String(w.text || '').toUpperCase()}</Box> // eslint-disable-line react/no-array-index-key
        );
      })}

      {/* legenda WYSIWYG por trecho — só o texto da região do playhead, realce por palavra (karaokê) */}
      {renderCap ? (
        <Box
          onClick={() => { if (activeTrackIdx >= 0) pickSel({ kind: 'track', i: activeTrackIdx }); }}
          sx={{
            position: 'absolute', left: 0, right: 0, [cap.position === 'superior' ? 'top' : cap.position === 'centro' ? 'top' : 'bottom']: cap.position === 'centro' ? '50%' : '8%', transform: cap.position === 'centro' ? 'translateY(-50%)' : 'none', textAlign: 'center', px: '6%', cursor: activeTrackIdx >= 0 ? 'pointer' : 'default',
          }}
        >
          <Box
            component="span"
            sx={{
              display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: capMaxLines, maxWidth: '100%', bgcolor: capBg ? alpha(cap.background.color || '#000', cap.background.opacity != null ? cap.background.opacity : 0.55) : 'transparent', color: capColor, fontFamily: capFont ? `'${capFont}'` : undefined, fontWeight: 800, fontSize: `${Math.round(15 * capScale)}px`, lineHeight: 1.2, px: 0.8, py: 0.3, borderRadius: 1, textShadow: capBg ? 'none' : '0 2px 6px rgba(0,0,0,.9)', outline: activeTrackIdx >= 0 && sel && sel.kind === 'track' && sel.i === activeTrackIdx ? '2px solid rgba(76,134,255,.9)' : 'none', opacity: capWords.length || capFallback ? 1 : 0.5, overflow: 'hidden',
            }}
          >
            {capWords.length ? capWords.map((w, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <Box key={i} component="span" sx={{ opacity: Number(w.start) <= head ? 1 : 0.4, transition: 'opacity .1s linear' }}>{`${wordText(w)} `}</Box>
            )) : capStr}
          </Box>
        </Box>
      ) : null}

      {/* PRÉVIA REAL queimada — toca por cima do palco (cobre os overlays de edição) */}
      {previewUrl ? (
        <Box sx={{
          position: 'absolute', inset: 0, bgcolor: '#000', zIndex: 10,
        }}
        >
          <Box
            component="video"
            src={previewUrl}
            controls
            autoPlay
            muted={muted}
            sx={{
              width: '100%', height: '100%', objectFit: 'cover', bgcolor: '#000',
            }}
          />
          <Chip size="small" label="Prévia real" sx={{
            position: 'absolute', top: 6, left: 6, zIndex: 11, bgcolor: 'rgba(0,0,0,.6)', color: '#fff', fontWeight: 700,
          }}
          />
          <Tooltip title="Fechar prévia (voltar à edição)">
            <IconButton size="small" onClick={closePreview} sx={{
              position: 'absolute', top: 4, right: 4, zIndex: 11, bgcolor: 'rgba(0,0,0,.5)', color: '#fff', '&:hover': { bgcolor: 'rgba(0,0,0,.75)' },
            }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ) : null}
      {previewBusy ? (
        <Box sx={{
          position: 'absolute', inset: 0, zIndex: 12, bgcolor: 'rgba(10,12,20,.85)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, px: 2, textAlign: 'center',
        }}
        >
          <CircularProgress size={26} />
          <Typography variant="caption" sx={{ color: '#fff' }}>{(previewProg && previewProg.phase) || 'Gerando prévia…'}</Typography>
          <Box sx={{ width: '82%' }}>
            <LinearProgress variant={previewProg ? 'determinate' : 'indeterminate'} value={previewProg ? previewProg.pct : undefined} sx={{ height: 6, borderRadius: 1 }} />
          </Box>
          <Typography variant="caption" sx={{ color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{previewProg ? `${previewProg.pct}%` : ''}</Typography>
        </Box>
      ) : null}
    </Box>
  );

  const TOOLS = [
    ['props', 'Camadas', <TuneIcon fontSize="small" key="i" />],
    ['corte', 'Corte', <ContentCutIcon fontSize="small" key="i" />],
    ['estilo', 'Estilo', <BrushIcon fontSize="small" key="i" />],
    ['transcricao', 'Fala', <SubtitlesIcon fontSize="small" key="i" />],
    ['capa', 'Capa', <ImageIcon fontSize="small" key="i" />],
    ['previa', 'Prévia', <SmartDisplayIcon fontSize="small" key="i" />],
  ];

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Tooltip title={hasSource ? 'Reproduzir do cursor até o fim do recorte' : 'Sem vídeo-fonte para reproduzir'}>
          <span>
            <Button variant={playing ? 'contained' : 'outlined'} color={playing ? 'secondary' : 'primary'} startIcon={playing ? <PauseIcon /> : <PlayArrowIcon />} onClick={togglePlay} disabled={busy || !hasSource}>{playing ? 'Pausar' : 'Reproduzir'}</Button>
          </span>
        </Tooltip>
        <Tooltip title="Divide a legenda no cursor — cada lado vira um trecho com estilo próprio">
          <Button variant="outlined" color="primary" startIcon={<ContentCutIcon />} onClick={cutCaptionAtHead} disabled={busy}>Cortar legenda (Ctrl+K)</Button>
        </Tooltip>
        <Button variant="outlined" startIcon={<TextFieldsIcon />} onClick={() => addAt('emph')} disabled={busy}>+ Destaque</Button>
        <Button variant="outlined" startIcon={<MovieFilterIcon />} endIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={(e) => setAddAnchor(e.currentTarget)} disabled={busy}>Motion</Button>
        <Menu anchorEl={addAnchor} open={!!addAnchor} onClose={() => setAddAnchor(null)}>
          <MenuItem onClick={() => addAt('lowerThird')}>▭ Tarja</MenuItem>
          <MenuItem onClick={() => addAt('keywordChip')}>◗ Chip</MenuItem>
          <MenuItem onClick={() => addAt('quoteCard')}>❝ Citação</MenuItem>
          <MenuItem onClick={() => addAt('verseCard')}>📖 Versículo</MenuItem>
          <MenuItem onClick={() => addAt('progressBar')}>▬ Barra de progresso</MenuItem>
        </Menu>
        <Button variant="text" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />} endIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={(e) => setAiAnchor(e.currentTarget)} disabled={busy}>IA</Button>
        <Menu anchorEl={aiAnchor} open={!!aiAnchor} onClose={() => setAiAnchor(null)}>
          <MenuItem onClick={() => { setAiAnchor(null); suggestAll(); }}>✨ Sugerir tudo</MenuItem>
          <MenuItem onClick={() => suggestOne('caption')}>🅰 Só legenda (trechos)</MenuItem>
          <MenuItem onClick={() => suggestOne('emph')}>✨ Só destaques</MenuItem>
          <MenuItem onClick={() => suggestOne('voice')}>🎙 Ênfase pela voz</MenuItem>
          <MenuItem onClick={() => suggestOne('motion')}>◆ Só motion</MenuItem>
          <MenuItem onClick={() => suggestOne('verses')}>📖 Versículos ditos</MenuItem>
        </Menu>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<SaveIcon />} onClick={save} disabled={busy || !isDirty}>{isDirty ? 'Salvar tudo' : 'Salvo'}</Button>
      </Stack>

      <Typography variant="caption" color="textSecondary" sx={{ px: 0.5 }}>
        Fluxo: <b>dê play</b> pra revisar → <b>Cortar legenda (Ctrl+K)</b> no cursor e <b>clique no trecho</b> pra estilizar (fonte/cor por parte) → <b>+ Destaque / Motion</b> entram no cursor → <b>Salvar tudo</b>.
      </Typography>

      {StyleBar}

      {/* WORKSPACE: trilho de ferramentas · palco tocável · painel contextual */}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={{ xs: 1.5, md: 2 }} alignItems="flex-start">
        {/* trilho */}
        <ToggleButtonGroup
          exclusive
          orientation={isMd ? 'vertical' : 'horizontal'}
          value={tool}
          onChange={(e, v) => { if (v) setTool(v); }}
          sx={{
            flexShrink: 0,
            maxWidth: { xs: '100%', md: 60 },
            overflowX: { xs: 'auto', md: 'visible' },
            '& .MuiToggleButton-root': {
              flexDirection: 'column', gap: 0.25, px: 1, py: 0.75, border: 'none', borderRadius: 2, color: 'text.secondary', textTransform: 'none', fontSize: 9, fontWeight: 700, lineHeight: 1,
            },
            '& .Mui-selected': { bgcolor: 'action.selected', color: 'primary.main' },
          }}
        >
          {TOOLS.map(([id, label, icon]) => (
            <ToggleButton key={id} value={id}>
              {icon}
              <Box component="span" sx={{ display: { xs: 'none', md: 'block' } }}>{label}</Box>
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        {/* palco */}
        <Box sx={{ width: { xs: '100%', md: 300 }, flexShrink: 0 }}>{Stage}</Box>

        {/* painel contextual */}
        <Box sx={{
          flex: 1, minWidth: 0, width: '100%', maxHeight: { md: 620 }, overflowY: { md: 'auto' },
        }}
        >
          {tool === 'props' ? (
            <PropertyPanel
              sel={sel}
              emphasis={emphasis}
              motion={motion}
              tracks={tracks}
              segments={segments}
              emphColor={emphColor}
              motionColor={motionColor}
              onEmphColor={(c) => { setEmphColor(c); markDirty('emph'); }}
              onMotionColor={(c) => { setMotionColor(c); markDirty('motion'); }}
              patchEmph={patchEmph}
              patchMotion={patchMotion}
              patchTrack={patchTrack}
              onSplit={splitTrack}
              onRemove={removeSel}
              onEditSegment={editSegment}
              clipStart={start}
              clipEnd={end}
            />
          ) : null}
          {tool === 'corte' ? (
            <CortePanel
              start={start}
              end={end}
              head={head}
              caption={caption}
              enhanceAudio={enhanceAudio}
              hasSource={hasSource}
              onMarkStart={markStart}
              onMarkEnd={markEnd}
              onSetStart={(s) => doTrim(clampN(s, 0, end - 0.5), end)}
              onSetEnd={(e) => doTrim(start, Math.max(start + 0.5, Number(e) || end))}
              onCaption={setCaptionLocal}
              onToggleAudio={toggleAudio}
            />
          ) : null}
          {tool === 'estilo' ? (
            <ClipStylePanel clip={clip} plan={plan} setPlan={(v) => { setPlan(v); markDirty('style'); }} notify={notify} windowStart={start} windowEnd={end} />
          ) : null}
          {tool === 'transcricao' ? (
            <ClipTranscriptPanel
              clipId={clipId}
              start={start}
              end={end}
              current={head}
              playing={playing}
              onSeek={seekTo}
              onSetStart={(s) => doTrim(clampN(s, 0, end - 0.5), end)}
              onSetEnd={(e) => doTrim(start, Math.max(start + 0.5, Number(e) || end))}
              onNotify={notify}
            />
          ) : null}
          {tool === 'capa' ? <ClipCoverPanel clip={clip} plan={plan} notify={notify} /> : null}
          {tool === 'previa' ? (
            <Paper elevation={0} sx={{
              p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider',
            }}
            >
              <Stack spacing={1.5}>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Prévia real (queimada) no palco</Typography>
                <Typography variant="body2" color="textSecondary">
                  Gera o vídeo como vai ficar no render (legenda queimada + destaques + motion) e toca no palco à esquerda — sem abrir um segundo player.
                </Typography>
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Button variant="outlined" startIcon={previewBusy ? <CircularProgress size={16} /> : <PlayCircleOutlineIcon />} onClick={() => genPreview(false)} disabled={previewBusy || !hasSource}>Rápida (libass)</Button>
                  <Button variant="contained" color="secondary" startIcon={previewBusy ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />} onClick={() => genPreview(true)} disabled={previewBusy || !hasSource}>Prévia real (recorte inteiro)</Button>
                  {previewUrl ? <Button color="inherit" startIcon={<CloseIcon />} onClick={closePreview}>Fechar prévia</Button> : null}
                </Stack>
                {previewBusy ? (
                  <Box>
                    <Typography variant="caption" color="textSecondary">{(previewProg && previewProg.phase) || 'Gerando…'}{previewProg ? ` · ${previewProg.pct}%` : ''}</Typography>
                    <LinearProgress variant={previewProg ? 'determinate' : 'indeterminate'} value={previewProg ? previewProg.pct : undefined} sx={{ height: 6, borderRadius: 1, mt: 0.5 }} />
                  </Box>
                ) : null}
                <Typography variant="caption" color="textSecondary">
                  {`Motor: ${plan.captionEngine === 'remotion' ? 'Remotion (mais lento)' : plan.captionEngine === 'libass' ? 'libass' : 'padrão do servidor'}. Salve antes para incluir edições não salvas.`}
                </Typography>
              </Stack>
            </Paper>
          ) : null}
        </Box>
      </Stack>

      {/* TIMELINE (sempre visível) */}
      <Paper elevation={0} sx={{
        p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider'
      }}>
        <Timeline
          tracks={tracks}
          emphasis={emphasis}
          motion={motion}
          segments={segments}
          sel={sel}
          onSel={pickSel}
          clipStart={start}
          clipEnd={end}
          dur={dur}
          head={head}
          onScrub={seekTo}
          onScrubCommit={hasSource ? null : fetchFrameAt}
          onRetime={onRetime}
          onEdge={onEdge}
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

// ───────── Corte (trim + legenda do recorte) ─────────
function CortePanel({
  start, end, head, caption, enhanceAudio, hasSource, onMarkStart, onMarkEnd, onSetStart, onSetEnd, onCaption, onToggleAudio,
}) {
  return (
    <Paper elevation={0} sx={{
      p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider',
    }}
    >
      <Stack spacing={2}>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Chip size="small" icon={<ContentCutIcon sx={{ fontSize: 15 }} />} label={`Recorte · ${fmt(end - start)}`} sx={{ bgcolor: LANE.legenda, color: '#fff', fontWeight: 700 }} />
          <Box sx={{ flex: 1 }} />
          <Typography variant="caption" color="textSecondary">{`cursor em ${fmt(head - start)}`}</Typography>
        </Stack>
        <Typography variant="body2" color="textSecondary">
          Dê play no palco, pause no ponto certo e marque início/fim pelo cursor — sem arrastar. Ou ajuste os segundos.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button size="small" variant="outlined" startIcon={<LoginIcon />} onClick={onMarkStart} disabled={!hasSource}>Início no cursor</Button>
          <Button size="small" variant="outlined" startIcon={<LogoutIcon />} onClick={onMarkEnd} disabled={!hasSource}>Fim no cursor</Button>
        </Stack>
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', gap: 1 }}>
          <TextField label="Início (s)" type="number" size="small" value={Number(start).toFixed(2)} onChange={(e) => onSetStart(e.target.value)} sx={{ width: 130 }} />
          <TextField label="Fim (s)" type="number" size="small" value={Number(end).toFixed(2)} onChange={(e) => onSetEnd(e.target.value)} sx={{ width: 130 }} />
        </Stack>
        <FormControlLabel control={<Switch checked={enhanceAudio} onChange={onToggleAudio} />} label="Limpar áudio (ruído + volume)" />
        <Box>
          <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>Legenda do recorte (texto que aparece no Reels)</Typography>
          <TextField value={caption || ''} onChange={(e) => onCaption(e.target.value)} placeholder="Frase de destaque do trecho…" multiline minRows={2} fullWidth size="small" />
        </Box>
      </Stack>
    </Paper>
  );
}
CortePanel.propTypes = {
  start: PropTypes.number.isRequired,
  end: PropTypes.number.isRequired,
  head: PropTypes.number.isRequired,
  caption: PropTypes.string,
  enhanceAudio: PropTypes.bool.isRequired,
  hasSource: PropTypes.bool.isRequired,
  onMarkStart: PropTypes.func.isRequired,
  onMarkEnd: PropTypes.func.isRequired,
  onSetStart: PropTypes.func.isRequired,
  onSetEnd: PropTypes.func.isRequired,
  onCaption: PropTypes.func.isRequired,
  onToggleAudio: PropTypes.func.isRequired,
};
CortePanel.defaultProps = { caption: '' };

// Uma fala editável inline (lápis → texto → salvar corrige a transcrição real).
function SegRow({
  index, time, text, onSave,
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(text);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setVal(text); }, [text]);
  const commit = async () => {
    const v = val.trim();
    if (!v || !onSave) { setEditing(false); return; }
    setSaving(true);
    try { await onSave(index, v); setEditing(false); } finally { setSaving(false); }
  };
  if (!editing) {
    return (
      <Stack direction="row" alignItems="flex-start" spacing={0.5} sx={{ '&:hover .segedit': { opacity: 1 } }}>
        <Chip size="small" variant="outlined" label={time} sx={{ height: 18, fontSize: 10, mt: 0.25 }} />
        <Typography variant="body2" sx={{ flex: 1, lineHeight: 1.35 }}>{text}</Typography>
        <IconButton className="segedit" size="small" sx={{ opacity: 0.35, transition: 'opacity .15s' }} onClick={() => setEditing(true)}><EditIcon sx={{ fontSize: 15 }} /></IconButton>
      </Stack>
    );
  }
  return (
    <Stack direction="row" alignItems="flex-start" spacing={0.5}>
      <TextField
        size="small"
        fullWidth
        multiline
        autoFocus
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); } }}
      />
      <IconButton size="small" color="primary" onClick={commit} disabled={saving}>{saving ? <CircularProgress size={14} /> : <CheckIcon sx={{ fontSize: 16 }} />}</IconButton>
      <IconButton size="small" onClick={() => { setVal(text); setEditing(false); }}><CloseIcon sx={{ fontSize: 16 }} /></IconButton>
    </Stack>
  );
}
SegRow.propTypes = {
  index: PropTypes.number.isRequired,
  time: PropTypes.string.isRequired,
  text: PropTypes.string.isRequired,
  onSave: PropTypes.func,
};
SegRow.defaultProps = { onSave: null };

// ───────── Propriedades do item selecionado ─────────
function PropertyPanel({
  sel, emphasis, motion, tracks, segments, emphColor, motionColor, onEmphColor, onMotionColor, patchEmph, patchMotion, patchTrack, onSplit, onRemove, onEditSegment, clipStart, clipEnd,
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
      <Stack key="adj" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
        <TextField select size="small" label="Fonte" value={m.fontFamily || ''} onChange={(e) => patchMotion(sel.i, { fontFamily: e.target.value || null })} sx={{ minWidth: 120 }}>
          {FONTS.map((f) => <MenuItem key={f || 'base'} value={f}>{f || 'Padrão'}</MenuItem>)}
        </TextField>
        <FormControlLabel control={<Switch size="small" checked={!!m.uppercase} onChange={(e) => patchMotion(sel.i, { uppercase: e.target.checked })} />} label="MAIÚSC" />
        {m.type !== 'progressBar' ? <FormControlLabel control={<Switch size="small" checked={!!m.persistent} onChange={(e) => patchMotion(sel.i, { persistent: e.target.checked })} />} label="Fixo" /> : null}
        {hasBg ? <FormControlLabel control={<Switch size="small" checked={m.shadow !== false} onChange={(e) => patchMotion(sel.i, { shadow: e.target.checked })} />} label="Sombra" /> : null}
      </Stack>,
      hasBg ? (
        <Stack key="adj2" direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="caption" color="textSecondary">{`Cantos · ${Math.round(m.radius != null ? Number(m.radius) : 16)}`}</Typography>
            <Slider size="small" min={0} max={40} step={1} value={Number(m.radius != null ? m.radius : 16)} onChange={(_, v) => patchMotion(sel.i, { radius: v })} />
          </Box>
          <Box sx={{ flex: 1 }}>
            <Typography variant="caption" color="textSecondary">{`Opacidade · ${Math.round((m.opacity != null ? m.opacity : 1) * 100)}%`}</Typography>
            <Slider size="small" min={0.2} max={1} step={0.05} value={Number(m.opacity != null ? m.opacity : 1)} onChange={(_, v) => patchMotion(sel.i, { opacity: v })} />
          </Box>
        </Stack>
      ) : null,
      m.type === 'keywordChip' ? <Typography key="hint" variant="caption" color="textSecondary">Arraste o chip no palco para posicionar.</Typography> : null,
    ]);
  }

  // track
  const t = tracks[sel.i]; if (!t) return null;
  const ts = Number(t.start); const te = Number(t.end);
  // falas da transcrição que caem nesse trecho (com o índice GLOBAL p/ salvar)
  const segsInTrack = segments
    .map((s, gi) => ({ s, gi }))
    .filter(({ s }) => Number(s.end) > ts && Number(s.start) < te);
  return box([
    <Stack key="h" direction="row" alignItems="center" spacing={1}>
      <Chip size="small" label="Legenda · trecho" sx={{ bgcolor: LANE.legenda, color: '#fff', fontWeight: 700 }} />
      <Chip size="small" variant="outlined" label={`${fmt(ts - clipStart)}–${fmt(te - clipStart)}`} />
      <Box sx={{ flex: 1 }} />
      <Tooltip title="Dividir ao meio"><span><IconButton size="small" onClick={() => onSplit(sel.i)} disabled={(te - ts) < 1.5}><CallSplitIcon fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title="Excluir trecho"><IconButton size="small" color="error" onClick={onRemove}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
    </Stack>,
    <Stack key="time" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
      <TextField type="number" size="small" label="Início (s)" inputProps={{ step: 0.1 }} value={ts.toFixed(2)} onChange={(e) => patchTrack(sel.i, { start: Math.max(clipStart, Math.min(te - 0.2, Number(e.target.value))) })} sx={{ width: 120 }} />
      <TextField type="number" size="small" label="Fim (s)" inputProps={{ step: 0.1 }} value={te.toFixed(2)} onChange={(e) => patchTrack(sel.i, { end: Math.min(clipEnd, Math.max(ts + 0.2, Number(e.target.value))) })} sx={{ width: 120 }} />
    </Stack>,
    <Stack key="r1" direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
      <TextField select size="small" label="Animação" value={t.animation || 'palavra'} onChange={(e) => patchTrack(sel.i, { animation: e.target.value })} sx={{ minWidth: 140 }}>
        {['nenhuma', 'fade', 'palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'].map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="Fonte" value={t.fontFamily || ''} onChange={(e) => patchTrack(sel.i, { fontFamily: e.target.value || null })} sx={{ minWidth: 140 }}>
        {FONTS.map((f) => <MenuItem key={f || 'base'} value={f}>{f || 'Padrão (base)'}</MenuItem>)}
      </TextField>
      <TextField type="number" size="small" label="Tamanho" inputProps={{ step: 0.05, min: 1, max: 1.8 }} value={Number(t.wordScale) || 1.15} onChange={(e) => patchTrack(sel.i, { wordScale: Math.min(1.8, Math.max(1, Number(e.target.value))) })} sx={{ width: 100 }} />
      <TextField type="color" size="small" label="Cor" value={t.color || '#FFFFFF'} onChange={(e) => patchTrack(sel.i, { color: e.target.value.toUpperCase() })} sx={{ width: 64 }} />
    </Stack>,
    <Box key="seg">
      <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>Fala neste trecho (edita a transcrição de verdade)</Typography>
      {segsInTrack.length ? (
        <Stack spacing={0.75}>
          {segsInTrack.map(({ s, gi }) => <SegRow key={gi} index={gi} time={fmt(Number(s.start) - clipStart)} text={s.text || ''} onSave={onEditSegment} />)}
        </Stack>
      ) : <Typography variant="caption" color="textSecondary">Sem fala com tempo neste intervalo.</Typography>}
    </Box>,
  ]);
}
PropertyPanel.propTypes = {
  sel: PropTypes.object,
  emphasis: PropTypes.arrayOf(PropTypes.object).isRequired,
  motion: PropTypes.arrayOf(PropTypes.object).isRequired,
  tracks: PropTypes.arrayOf(PropTypes.object).isRequired,
  segments: PropTypes.arrayOf(PropTypes.object),
  emphColor: PropTypes.string.isRequired,
  motionColor: PropTypes.string.isRequired,
  onEmphColor: PropTypes.func.isRequired,
  onMotionColor: PropTypes.func.isRequired,
  patchEmph: PropTypes.func.isRequired,
  patchMotion: PropTypes.func.isRequired,
  patchTrack: PropTypes.func.isRequired,
  onSplit: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  onEditSegment: PropTypes.func,
  clipStart: PropTypes.number.isRequired,
  clipEnd: PropTypes.number.isRequired,
};
PropertyPanel.defaultProps = { sel: null, segments: [], onEditSegment: null };

// ───────── Timeline (3 pistas) ─────────
function Timeline({
  tracks, emphasis, motion, segments, sel, onSel, clipStart, clipEnd, dur, head, onScrub, onScrubCommit, onRetime, onEdge,
  playing, canPlay, onPlayToggle, onInteract, muted, onToggleMute,
}) {
  const isSel = (kind, i) => sel && sel.kind === kind && sel.i === i;
  const [view, setView] = useState(null); // janela visível (zoom); null = recorte todo
  // texto real da legenda dentro de um intervalo (p/ rotular os blocos da pista Legenda)
  const rangeText = (a, b) => {
    const t = segments
      .filter((s) => Number(s.end) > Number(a) && Number(s.start) < Number(b))
      .map((s) => String(s.text || '').trim())
      .join(' ');
    return t.replace(/\s+/g, ' ').trim();
  };
  const scrubRef = useRef(null);
  const act = useRef(null);
  const headRef = useRef(head); headRef.current = head;
  const total = Math.max(0.2, clipEnd - clipStart);
  const vs = view ? view.start : clipStart;
  const ve = view ? view.end : clipEnd;
  const vspan = Math.max(0.2, ve - vs);
  const pct = (t) => ((Number(t) - vs) / vspan) * 100; // posição na janela visível
  const opct = (t) => ((Number(t) - clipStart) / total) * 100; // posição no overview (recorte todo)
  const inView = (t) => Number(t) >= vs - 0.01 && Number(t) <= ve + 0.01;
  const timeAt = (clientX, el) => {
    if (!el) return vs;
    const r = el.getBoundingClientRect();
    return vs + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * vspan;
  };
  // se o recorte mudou (trim), reencaixa/zera a janela de zoom
  useEffect(() => {
    if (!view) return;
    const s = Math.max(clipStart, Math.min(view.start, clipEnd - 0.2));
    const e = Math.min(clipEnd, Math.max(view.end, s + 0.2));
    if (e - s >= total - 0.01) setView(null);
    else if (s !== view.start || e !== view.end) setView({ start: s, end: e });
  }, [clipStart, clipEnd]);

  // ---- snap: gruda no limite mais próximo (blocos/fala/cursor/bordas do recorte) ----
  const buildSnaps = (exKind, exI, withHead) => {
    const pts = [clipStart, clipEnd];
    if (withHead) pts.push(headRef.current);
    tracks.forEach((t, idx) => { if (!(exKind === 'track' && idx === exI)) pts.push(Number(t.start), Number(t.end)); });
    motion.forEach((m, idx) => { if (m.type !== 'progressBar' && !(exKind === 'motion' && idx === exI)) pts.push(Number(m.start), Number(m.end)); });
    emphasis.forEach((w, idx) => { if (!(exKind === 'emph' && idx === exI)) pts.push(Number(w.start)); });
    segments.forEach((s) => pts.push(Number(s.start), Number(s.end)));
    return pts;
  };
  const snapT = (t) => {
    const a = act.current;
    if (!a || !a.snaps || !a.trackEl) return t;
    const r = a.trackEl.getBoundingClientRect();
    const thr = (7 / Math.max(1, r.width)) * vspan; // ~7px de tolerância
    let best = t; let bd = thr;
    for (let k = 0; k < a.snaps.length; k += 1) { const d = Math.abs(a.snaps[k] - t); if (d < bd) { bd = d; best = a.snaps[k]; } }
    return Math.round(best * 100) / 100;
  };

  const onMove = useCallback((e) => {
    const a = act.current; if (!a) return;
    if (a.mode === 'scrub') { onScrub(snapT(timeAt(e.clientX, scrubRef.current))); return; }
    if (a.mode === 'pan') {
      const t = clipStart + ((e.clientX - a.ovRect.left) / Math.max(1, a.ovRect.width)) * total;
      let s = t - a.span / 2; let en = t + a.span / 2;
      if (s < clipStart) { s = clipStart; en = clipStart + a.span; }
      if (en > clipEnd) { en = clipEnd; s = clipEnd - a.span; }
      setView({ start: s, end: en });
      return;
    }
    const t = timeAt(e.clientX, a.trackEl);
    if (a.mode === 'edge') {
      const raw = snapT(t);
      if (a.edge === 'start') onEdge(a.kind, a.i, { start: Math.min(a.opp - 0.3, Math.max(clipStart, raw)) });
      else onEdge(a.kind, a.i, { end: Math.max(a.opp + 0.3, Math.min(clipEnd, raw)) });
    } else {
      onRetime(a.kind, a.i, snapT(t - a.grab));
    }
  }, [onScrub, onRetime, onEdge, vspan, vs, clipStart, clipEnd, total]);
  const onUp = useCallback(() => {
    const a = act.current; act.current = null;
    if (a && a.mode === 'scrub' && onScrubCommit) onScrubCommit(headRef.current);
  }, [onScrubCommit]);
  useEffect(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [onMove, onUp]);

  const startScrub = (e) => { if (playing && onInteract) onInteract(); act.current = { mode: 'scrub', trackEl: scrubRef.current, snaps: buildSnaps(null, null, false) }; onScrub(snapT(timeAt(e.clientX, scrubRef.current))); };
  const startMove = (kind, i, itemStart, e) => {
    if (playing && onInteract) onInteract();
    const trackEl = e.currentTarget.closest('[data-track]');
    act.current = {
      mode: 'move', kind, i, trackEl, grab: timeAt(e.clientX, trackEl) - Number(itemStart), snaps: buildSnaps(kind, i, true),
    };
    onSel({ kind, i }); e.stopPropagation(); e.preventDefault();
  };
  const startEdge = (kind, i, edge, opp, e) => {
    if (playing && onInteract) onInteract();
    const trackEl = e.currentTarget.closest('[data-track]');
    act.current = {
      mode: 'edge', kind, i, edge, opp: Number(opp), trackEl, snaps: buildSnaps(kind, i, true),
    };
    onSel({ kind, i }); e.stopPropagation(); e.preventDefault();
  };
  const startPan = (e) => {
    const ovRect = e.currentTarget.getBoundingClientRect();
    act.current = { mode: 'pan', ovRect, span: vspan };
    const t = clipStart + ((e.clientX - ovRect.left) / Math.max(1, ovRect.width)) * total;
    let s = t - vspan / 2; let en = t + vspan / 2;
    if (s < clipStart) { s = clipStart; en = clipStart + vspan; }
    if (en > clipEnd) { en = clipEnd; s = clipEnd - vspan; }
    setView({ start: s, end: en });
    e.preventDefault();
  };
  const zoomBy = (factor) => {
    const span = Math.max(0.5, Math.min(total, vspan * factor));
    const center = Math.max(clipStart, Math.min(clipEnd, headRef.current));
    let s = center - span / 2; let en = center + span / 2;
    if (s < clipStart) { s = clipStart; en = clipStart + span; }
    if (en > clipEnd) { en = clipEnd; s = clipEnd - span; }
    setView(en - s >= total - 0.01 ? null : { start: s, end: en });
  };

  const playline = inView(head) ? (
    <Box sx={{
      position: 'absolute', top: 0, bottom: 0, left: `${pct(head)}%`, width: '2px', bgcolor: 'primary.main', zIndex: 5, pointerEvents: 'none',
    }}
    />
  ) : null;
  const edgeSx = {
    position: 'absolute', top: 0, bottom: 0, width: 8, cursor: 'ew-resize', zIndex: 4, '&:hover': { bgcolor: 'rgba(255,255,255,.4)' },
  };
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
        <Typography variant="caption" color="textSecondary">arraste o meio p/ mover • as pontas p/ redimensionar (com ímã) • use o zoom</Typography>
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
          position: 'relative', flex: 1, height: 16, borderRadius: 1, bgcolor: 'action.hover', cursor: 'pointer', border: '1px solid', borderColor: 'divider',
        }}>
          {inView(head) ? (
            <>
              <Box sx={{
                position: 'absolute', top: -3, height: 22, width: '2px', bgcolor: 'primary.main', left: `${pct(head)}%`,
              }} />
              <Box sx={{
                position: 'absolute', top: -6, left: `${pct(head)}%`, transform: 'translateX(-50%)', width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '6px solid', borderTopColor: 'primary.main',
              }} />
            </>
          ) : null}
        </Box>
        <Tooltip title="Menos zoom"><span><IconButton size="small" onClick={() => zoomBy(1.8)} disabled={!view}><ZoomOutIcon fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Mais zoom"><span><IconButton size="small" onClick={() => zoomBy(1 / 1.8)}><ZoomInIcon fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Recorte inteiro"><span><IconButton size="small" onClick={() => setView(null)} disabled={!view}><FitScreenIcon fontSize="small" /></IconButton></span></Tooltip>
      </Stack>
      {/* Overview (só com zoom): faixa do recorte todo com a janela visível arrastável */}
      {view ? (
        <Box
          onPointerDown={startPan}
          sx={{
            position: 'relative', height: 14, ml: '90px', borderRadius: 1, bgcolor: 'action.hover', border: '1px solid', borderColor: 'divider', cursor: 'grab', touchAction: 'none',
          }}
        >
          <Box sx={{
            position: 'absolute', top: -1, bottom: -1, left: `${opct(vs)}%`, width: `${Math.max(3, opct(ve) - opct(vs))}%`, bgcolor: (th) => alpha(th.palette.primary.main, 0.28), border: '1px solid', borderColor: 'primary.main', borderRadius: 1,
          }}
          />
          <Box sx={{
            position: 'absolute', top: 0, bottom: 0, left: `${opct(head)}%`, width: '2px', bgcolor: 'primary.main',
          }}
          />
        </Box>
      ) : null}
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
              onPointerDown={(e) => startMove('track', i, t.start, e)}
              sx={{
                position: 'absolute', top: 2, bottom: 2, left: `${pct(t.start)}%`, width: `${Math.max(1.5, pct(t.end) - pct(t.start))}%`, bgcolor: t.color || LANE.legenda, borderRadius: 0.75, cursor: 'grab', border: isSel('track', i) ? '2px solid #fff' : '1.5px solid transparent', display: 'flex', alignItems: 'center', overflow: 'hidden',
              }}
              title={rangeText(t.start, t.end) || t.animation || ''}
            >
              <Box onPointerDown={(e) => startEdge('track', i, 'start', t.end, e)} sx={{ ...edgeSx, left: 0 }} />
              <Typography noWrap sx={{
                color: '#fff', fontSize: 9.5, fontWeight: 700, px: 1, flex: 1, pointerEvents: 'none',
              }}>{rangeText(t.start, t.end) || t.animation || '—'}</Typography>
              <Box onPointerDown={(e) => startEdge('track', i, 'end', t.start, e)} sx={{ ...edgeSx, right: 0 }} />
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
              onPointerDown={(e) => startMove('emph', i, w.start, e)}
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
            const width = whole ? 100 : Math.max(2, pct(m.end) - pct(m.start));
            return (
              <Box
                // eslint-disable-next-line react/no-array-index-key
                key={i}
                onPointerDown={(e) => { if (whole) onSel({ kind: 'motion', i }); else startMove('motion', i, m.start, e); }}
                sx={{
                  position: 'absolute', top: whole ? 'auto' : 2, bottom: whole ? 2 : 2, height: whole ? 5 : undefined, left: `${left}%`, width: `${width}%`, bgcolor: m.color || LANE.motion, borderRadius: 0.75, cursor: whole ? 'pointer' : 'grab', border: isSel('motion', i) ? '2px solid #fff' : '1.5px solid transparent', display: 'flex', alignItems: 'center', overflow: 'hidden', opacity: whole ? 0.9 : 1,
                }}
              >
                {!whole ? <Box onPointerDown={(e) => startEdge('motion', i, 'start', m.end, e)} sx={{ ...edgeSx, left: 0 }} /> : null}
                {!whole ? <Typography noWrap sx={{
                  color: '#fff', fontSize: 9.5, fontWeight: 700, px: 1, flex: 1, pointerEvents: 'none',
                }}>{MOTION_LABEL[m.type] || m.type}</Typography> : null}
                {!whole ? <Box onPointerDown={(e) => startEdge('motion', i, 'end', m.start, e)} sx={{ ...edgeSx, right: 0 }} /> : null}
              </Box>
            );
          })}
          {!motion.length ? <Typography variant="caption" sx={{
            position: 'absolute', left: 8, top: 6, color: 'text.disabled'
          }}>sem motion</Typography> : null}
        </Box>
      </Stack>
      <Typography variant="caption" color="textSecondary" sx={{ mt: 0.5 }}>
        {view ? `Zoom: ${fmt(vs - clipStart)}–${fmt(ve - clipStart)} de ${fmt(dur)}` : `Recorte 0:00–${fmt(dur)}`}
        {' · clique num item para editar acima'}
      </Typography>
    </Stack>
  );
}
Timeline.propTypes = {
  tracks: PropTypes.arrayOf(PropTypes.object).isRequired,
  emphasis: PropTypes.arrayOf(PropTypes.object).isRequired,
  motion: PropTypes.arrayOf(PropTypes.object).isRequired,
  segments: PropTypes.arrayOf(PropTypes.object),
  sel: PropTypes.object,
  onSel: PropTypes.func.isRequired,
  clipStart: PropTypes.number.isRequired,
  clipEnd: PropTypes.number.isRequired,
  dur: PropTypes.number.isRequired,
  head: PropTypes.number.isRequired,
  onScrub: PropTypes.func.isRequired,
  onScrubCommit: PropTypes.func,
  onRetime: PropTypes.func.isRequired,
  onEdge: PropTypes.func.isRequired,
  playing: PropTypes.bool.isRequired,
  canPlay: PropTypes.bool.isRequired,
  onPlayToggle: PropTypes.func.isRequired,
  onInteract: PropTypes.func.isRequired,
  muted: PropTypes.bool.isRequired,
  onToggleMute: PropTypes.func.isRequired,
};
Timeline.defaultProps = { sel: null, onScrubCommit: null, segments: [] };

ClipStudio.propTypes = {
  clip: PropTypes.object.isRequired,
  plan: PropTypes.object.isRequired,
  setPlan: PropTypes.func.isRequired,
  notify: PropTypes.func.isRequired,
  onSaved: PropTypes.func,
  windowStart: PropTypes.number,
  windowEnd: PropTypes.number,
  onTrim: PropTypes.func.isRequired,
  caption: PropTypes.string,
  onCaption: PropTypes.func.isRequired,
};
ClipStudio.defaultProps = {
  onSaved: null, windowStart: 0, windowEnd: 1, caption: '',
};

export default ClipStudio;
