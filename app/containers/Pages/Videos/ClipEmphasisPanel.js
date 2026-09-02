import React, {
  useState, useEffect, useRef, useCallback,
} from 'react';
import PropTypes from 'prop-types';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Slider from '@mui/material/Slider';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import ReplayIcon from '@mui/icons-material/Replay';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import TitleIcon from '@mui/icons-material/Title';
import {
  suggestEmphasisWords, saveEmphasisWords, refreshEmphasisAnchor, previewClipFrames, suggestEmphasisFromVoice,
} from '../../../utils/youtubeClient';

const ZONES = [
  { value: 'acima', label: 'Acima do sujeito' },
  { value: 'esquerda', label: 'À esquerda' },
  { value: 'direita', label: 'À direita' },
  { value: 'topo', label: 'Topo' },
  { value: 'centro', label: 'Centro' },
  { value: 'livre', label: 'Livre (arrastada)' },
];

const ANIMS = [
  { value: 'cair', label: 'Cair (de cima)' },
  { value: 'subir', label: 'Subir (de baixo)' },
  { value: 'zoom', label: 'Zoom (gigante → normal)' },
  { value: 'pop', label: 'Pop (carimbo)' },
  { value: 'elastico', label: 'Elástico (mola)' },
  { value: 'girar', label: 'Girar (entra rodando)' },
  { value: 'deslizar', label: 'Deslizar (da lateral)' },
  { value: 'tremor', label: 'Tremor (tensão)' },
  { value: 'nenhuma', label: 'Nenhuma' },
];

// Keyframes CSS que APROXIMAM cada animação do render (libass) — usadas no pré-visualizador.
const ANIM_KEYFRAMES = {
  '@keyframes emfCair': { from: { opacity: 0, transform: 'translateY(-70%)' }, to: { opacity: 1, transform: 'translateY(0)' } },
  '@keyframes emfSubir': { from: { opacity: 0, transform: 'translateY(70%)' }, to: { opacity: 1, transform: 'translateY(0)' } },
  '@keyframes emfZoom': { from: { opacity: 0, transform: 'scale(3)' }, to: { opacity: 1, transform: 'scale(1)' } },
  '@keyframes emfPop': { '0%': { opacity: 0, transform: 'scale(.45)' }, '65%': { opacity: 1, transform: 'scale(1.12)' }, '100%': { transform: 'scale(1)' } },
  '@keyframes emfElastico': {
    '0%': { opacity: 0, transform: 'scale(0)' }, '55%': { opacity: 1, transform: 'scale(1.22)' }, '75%': { transform: 'scale(.9)' }, '100%': { transform: 'scale(1)' },
  },
  '@keyframes emfGirar': { from: { opacity: 0, transform: 'rotate(-28deg) scale(.6)' }, to: { opacity: 1, transform: 'rotate(0) scale(1)' } },
  '@keyframes emfDeslizar': { from: { opacity: 0, transform: 'translateX(-130%)' }, to: { opacity: 1, transform: 'translateX(0)' } },
  '@keyframes emfTremor': {
    '0%,100%': { transform: 'translateX(0)' }, '20%': { transform: 'translateX(-4px)' }, '40%': { transform: 'translateX(4px)' }, '60%': { transform: 'translateX(-3px)' }, '80%': { transform: 'translateX(2px)' },
  },
  '@keyframes emfNenhuma': { from: { opacity: 0 }, to: { opacity: 1 } },
};
const ANIM_NAME = {
  cair: 'emfCair', subir: 'emfSubir', zoom: 'emfZoom', pop: 'emfPop', elastico: 'emfElastico', girar: 'emfGirar', deslizar: 'emfDeslizar', tremor: 'emfTremor', nenhuma: 'emfNenhuma',
};

// Fontes de impacto (variam POR PALAVRA; a cor é única). '' = mesma fonte da legenda.
const FONTS = [
  { value: '', label: 'Padrão (legenda)' },
  { value: 'Anton', label: 'Anton' },
  { value: 'Bebas Neue', label: 'Bebas Neue' },
  { value: 'Oswald', label: 'Oswald' },
  { value: 'Montserrat', label: 'Montserrat' },
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Archivo Black', label: 'Archivo Black' },
  { value: 'Impact', label: 'Impact' },
  { value: 'Arial Black', label: 'Arial Black' },
];

const DEFAULT_COLOR = '#FFE14D';

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, Number(v) || 0));
}

// Palco 9:16 com um FRAME real do recorte ao fundo (guia do sujeito) + as palavras
// posicionadas. Arrastar a palavra MOVE (vira zona "livre"); puxar o cantinho ↘ REDIMENSIONA
// (escala 1.2–5×). Reflete x,y (frações 0..1) e scale de cada item.
function Stage({
  items, anchor, frame, color, onDrag, onResize, clipStart,
}) {
  const ref = useRef(null);
  // action: { type: 'move'|'resize'|null, idx, cx, cy, d0, s0 }
  const action = useRef({ type: null, idx: -1 });

  const onMove = useCallback((e) => {
    const act = action.current;
    if (!act.type || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    if (act.type === 'move') {
      onDrag(act.idx, clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
    } else {
      const d = Math.hypot(e.clientX - act.cx, e.clientY - act.cy);
      const scale = Math.min(5, Math.max(1.2, (act.s0 * d) / (act.d0 || 1)));
      onResize(act.idx, Math.round(scale * 10) / 10);
    }
  }, [onDrag, onResize]);

  const onUp = useCallback(() => { action.current = { type: null, idx: -1 }; }, []);

  useEffect(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onMove, onUp]);

  const startResize = (i, it, e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = ref.current.getBoundingClientRect();
    const cx = r.left + clamp01(it.x) * r.width;
    const cy = r.top + clamp01(it.y) * r.height;
    const d0 = Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy));
    action.current = {
      type: 'resize', idx: i, cx, cy, d0, s0: Number(it.scale) || 1.8,
    };
  };

  const a = anchor || { cx: 0.5, headTopY: 0.18, shoulderY: 0.5 };
  const headTop = clamp01(a.headTopY);
  const shoulderY = clamp01(a.shoulderY);
  const faint = !!frame; // com frame real, a silhueta fica discreta (só referência)
  return (
    <Box
      ref={ref}
      sx={{
        position: 'relative',
        width: '100%',
        maxWidth: 260,
        aspectRatio: '9 / 16',
        mx: 'auto',
        borderRadius: 2,
        overflow: 'hidden',
        bgcolor: '#11151c',
        border: '1px solid',
        borderColor: 'divider',
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      {frame ? (
        <Box
          component="img"
          src={frame}
          alt="frame do recorte"
          sx={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none',
          }}
        />
      ) : null}
      {/* silhueta/âncora do sujeito (cabeça + ombros) */}
      <Box sx={{
        position: 'absolute',
        left: `${a.cx * 100}%`,
        top: `${headTop * 100}%`,
        width: '38%',
        height: `${Math.max(6, (shoulderY - headTop) * 100)}%`,
        transform: 'translateX(-50%)',
        borderRadius: '46% 46% 30% 30%',
        bgcolor: faint ? 'transparent' : 'rgba(120,144,180,0.20)',
        border: faint ? '1.5px dashed rgba(0,229,255,0.8)' : '1px dashed rgba(150,170,200,0.5)',
        pointerEvents: 'none',
      }}
      />
      <Box sx={{
        position: 'absolute', left: 0, right: 0, top: `${shoulderY * 100}%`, borderTop: '1px dashed rgba(0,229,255,0.4)', pointerEvents: 'none',
      }}
      />
      <Typography sx={{
        position: 'absolute', left: `${a.cx * 100}%`, top: `${headTop * 100}%`, transform: 'translate(-50%,-120%)', fontSize: 9, color: faint ? 'rgba(0,229,255,0.9)' : 'rgba(180,195,220,0.7)', pointerEvents: 'none', textShadow: '0 1px 2px #000',
      }}
      >
        ombros
      </Typography>

      {items.map((it, i) => (
        <Box
          // eslint-disable-next-line react/no-array-index-key
          key={i}
          onPointerDown={(e) => { action.current = { type: 'move', idx: i }; e.preventDefault(); }}
          sx={{
            position: 'absolute',
            left: `${clamp01(it.x) * 100}%`,
            top: `${clamp01(it.y) * 100}%`,
            transform: 'translate(-50%,-50%)',
            px: 0.6,
            py: 0.2,
            borderRadius: 0.75,
            cursor: 'grab',
            whiteSpace: 'nowrap',
            fontWeight: 800,
            fontFamily: it.fontFamily ? `'${it.fontFamily}', sans-serif` : 'inherit',
            fontSize: `${Math.max(9, Math.min(84, 22 * (Number(it.scale) || 1.8)))}px`,
            lineHeight: 1.05,
            color: color || it.color || DEFAULT_COLOR,
            textShadow: '0 1px 2px #000, 0 0 3px #000',
            border: it.behind ? '1px dashed rgba(255,255,255,0.6)' : '1px solid transparent',
            opacity: it.behind ? 0.8 : 1,
            bgcolor: 'rgba(0,0,0,0.18)',
          }}
          title={`${fmt(Number(it.start) - clipStart)} • ${it.behind ? 'atrás do sujeito' : 'na frente'} • arraste p/ mover, puxe o canto p/ aumentar`}
        >
          {String(it.text || '').toUpperCase()}
          {/* alça de redimensionamento (canto ↘) */}
          <Box
            onPointerDown={(e) => startResize(i, it, e)}
            sx={{
              position: 'absolute',
              right: -6,
              bottom: -6,
              width: 14,
              height: 14,
              borderRadius: '50%',
              bgcolor: '#00E5FF',
              border: '2px solid #06121a',
              cursor: 'nwse-resize',
              boxShadow: '0 1px 3px rgba(0,0,0,0.6)',
            }}
          />
        </Box>
      ))}
    </Box>
  );
}
Stage.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  anchor: PropTypes.object,
  frame: PropTypes.string,
  color: PropTypes.string,
  onDrag: PropTypes.func.isRequired,
  onResize: PropTypes.func.isRequired,
  clipStart: PropTypes.number.isRequired,
};
Stage.defaultProps = { anchor: null, frame: null, color: DEFAULT_COLOR };

// Pré-visualizador AO VIVO da animação: mostra a palavra animando (CSS que aproxima o libass).
// Re-toca sozinho ao trocar a animação e pelo botão ▶.
function WordPreview({
  text, animation, color, fontFamily,
}) {
  const [nonce, setNonce] = useState(0);
  useEffect(() => { setNonce((n) => n + 1); }, [animation]);
  const name = ANIM_NAME[animation] || ANIM_NAME.pop;
  return (
    <Box sx={{
      position: 'relative',
      height: 60,
      minWidth: 150,
      flex: 1,
      px: 1,
      borderRadius: 1.5,
      bgcolor: '#0d1117',
      border: '1px solid',
      borderColor: 'divider',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    }}
    >
      <Box
        component="span"
        key={`${animation}-${nonce}`}
        sx={{
          ...ANIM_KEYFRAMES,
          color: color || DEFAULT_COLOR,
          fontFamily: fontFamily ? `'${fontFamily}', sans-serif` : 'inherit',
          fontWeight: 800,
          fontSize: 22,
          whiteSpace: 'nowrap',
          textShadow: '0 1px 2px #000, 0 0 3px #000',
          animation: `${name} 0.7s cubic-bezier(.2,.9,.25,1) both`,
        }}
      >
        {String(text || 'PALAVRA').toUpperCase()}
      </Box>
      <IconButton
        size="small"
        onClick={() => setNonce((n) => n + 1)}
        title="Repetir animação"
        sx={{
          position: 'absolute', right: 2, bottom: 2, color: 'rgba(255,255,255,0.7)',
        }}
      >
        <ReplayIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Box>
  );
}
WordPreview.propTypes = {
  text: PropTypes.string,
  animation: PropTypes.string,
  color: PropTypes.string,
  fontFamily: PropTypes.string,
};
WordPreview.defaultProps = {
  text: 'PALAVRA', animation: 'pop', color: DEFAULT_COLOR, fontFamily: '',
};

// Palavras de destaque (kinetic emphasis) — Fase 20. A IA escolhe palavras-chave e as posiciona
// (acima dos ombros do sujeito, ao lado…), grandes, coloridas e animadas conforme a emoção; cada
// palavra pode passar ATRÁS ou na FRENTE do sujeito. O usuário ajusta e arrasta.
function ClipEmphasisPanel({ clip, notify, onSaved }) {
  const clipId = clip && clip.id;
  const clipStart = Number(clip && clip.startSeconds) || 0;
  const clipEnd = Number(clip && clip.endSeconds) || (clipStart + 1);
  const [items, setItems] = useState([]);
  const [anchor, setAnchor] = useState(null);
  const [frame, setFrame] = useState(null);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [suggesting, setSuggesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const cp = clip && clip.captionPlan;
    setItems((cp && Array.isArray(cp.emphasis)) ? cp.emphasis.map((x) => ({ ...x })) : []);
    setAnchor((cp && cp.subjectAnchor) || null);
    setColor((cp && cp.emphasisColor) || DEFAULT_COLOR);
    setDirty(false);
  }, [clipId, clip && clip.captionPlan]);

  // Frame real (9:16 composto, no meio do recorte) como guia do sujeito no palco.
  const loadFrame = useCallback(async () => {
    if (!clipId) return;
    try {
      const data = await previewClipFrames(clipId, null, null);
      setFrame(data && data.image);
    } catch (_) { setFrame(null); }
  }, [clipId]);
  useEffect(() => { setFrame(null); loadFrame(); }, [loadFrame]);

  const patch = (i, p) => {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...p } : it)));
    setDirty(true);
  };
  const remove = (i) => { setItems((prev) => prev.filter((_, idx) => idx !== i)); setDirty(true); };
  const onDrag = (i, x, y) => patch(i, { x, y, zone: 'livre' });
  const onResize = (i, scale) => patch(i, { scale });

  // Ajusta QUANDO a palavra aparece (segundos relativos ao início do recorte), preservando a duração.
  const patchStart = (i, relSec) => {
    setItems((prev) => prev.map((it, idx) => {
      if (idx !== i) return it;
      const dur = Math.max(0.4, (Number(it.end) - Number(it.start)) || 1.4);
      const s = Math.min(clipEnd - 0.2, Math.max(clipStart, clipStart + (Number(relSec) || 0)));
      return { ...it, start: s, end: Math.min(clipEnd, s + dur) };
    }));
    setDirty(true);
  };

  // Adiciona uma palavra manual no meio do recorte (o usuário edita texto/tempo/posição).
  const addWord = () => {
    const a = anchor || { cx: 0.5, headTopY: 0.18 };
    const mid = clipStart + (clipEnd - clipStart) / 2;
    setItems((prev) => [...prev, {
      text: 'PALAVRA',
      start: mid,
      end: Math.min(clipEnd, mid + 1.4),
      zone: 'acima',
      x: clamp01(a.cx),
      y: clamp01((a.headTopY || 0.18) - 0.05),
      scale: 1.8,
      fontFamily: '',
      animation: 'pop',
      behind: false,
      emotion: null,
    }]);
    setDirty(true);
  };

  const handleSuggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestEmphasisWords(clipId);
      setItems((r.items || []).map((x) => ({ ...x })));
      setAnchor(r.anchor || null);
      if (r.color) setColor(r.color);
      setDirty(false);
      notify(`${(r.items || []).length} palavra(s) de destaque geradas. Ajuste, arraste e salve.`, 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSuggesting(false); }
  };

  const handleVoice = async () => {
    setVoicing(true);
    try {
      const r = await suggestEmphasisFromVoice(clipId);
      setItems((r.items || []).map((x) => ({ ...x })));
      setAnchor(r.anchor || null);
      if (r.color) setColor(r.color);
      setDirty(false);
      notify(`${(r.items || []).length} palavra(s) destacadas pela energia da voz.`, 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setVoicing(false); }
  };

  const handleDetect = async () => {
    setDetecting(true);
    try {
      const [r] = await Promise.all([refreshEmphasisAnchor(clipId), loadFrame()]);
      setItems((r.items || []).map((x) => ({ ...x })));
      setAnchor(r.anchor || null);
      setDirty(false);
      notify(r.anchor && r.anchor.found ? 'Sujeito detectado — veja o frame e a marca dos ombros; ajuste as palavras.' : 'Não detectei rosto; usei a posição padrão.', r.anchor && r.anchor.found ? 'success' : 'warning');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setDetecting(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const r = await saveEmphasisWords(clipId, items, color);
      setItems((r.items || []).map((x) => ({ ...x })));
      if (r.color) setColor(r.color);
      setDirty(false);
      notify('Palavras de destaque salvas. Clique em “Reproduzir” para ver.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await saveEmphasisWords(clipId, []);
      setItems([]);
      setDirty(false);
      notify('Palavras de destaque removidas.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  return (
    <Stack spacing={2}>
      <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>
          Palavras-chave que <strong>saltam na tela</strong> — grandes e animadas, posicionadas
          <strong> acima dos ombros do sujeito</strong> (ou onde você arrastar). Para dar <strong>harmonia</strong>, todas
          usam <strong>uma cor só</strong>; o que varia é a <strong>fonte</strong> (por palavra), o tamanho, a posição e a
          animação. Cada palavra pode passar <strong>atrás</strong> ou <strong>na frente</strong> do sujeito.
        </Typography>
        <Typography variant="caption" color="textSecondary" sx={{ display: 'block' }}>
          <strong>Como as abas se combinam no render:</strong> “Estilo &amp; legenda” define a legenda base e o
          <em> motor</em> (libass/Remotion). “Edição (IA)” anima a legenda corrida por trecho. “Destaques” (esta aba) são
          estas palavras sobrepostas — sempre por cima, independentes do motor. As três valem juntas no mesmo render.
        </Typography>
      </Box>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button
          variant="contained"
          startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
          onClick={handleSuggest}
          disabled={suggesting || saving || detecting}
        >
          {suggesting ? 'Analisando…' : items.length ? 'Regerar (IA)' : 'Sugerir com IA'}
        </Button>
        <Tooltip title="Ênfase pela VOZ: destaca as palavras onde o orador aumentou a energia/tom">
          <span>
            <Button
              variant="outlined"
              startIcon={voicing ? <CircularProgress size={16} /> : <GraphicEqIcon />}
              onClick={handleVoice}
              disabled={voicing || suggesting || saving || detecting}
            >
              {voicing ? 'Ouvindo…' : 'Ênfase pela voz'}
            </Button>
          </span>
        </Tooltip>
        <Button
          variant="outlined"
          startIcon={detecting ? <CircularProgress size={16} /> : <CenterFocusStrongIcon />}
          onClick={handleDetect}
          disabled={detecting || suggesting || saving || !items.length}
        >
          {detecting ? 'Detectando…' : 'Detectar sujeito'}
        </Button>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={addWord} disabled={suggesting || saving}>
          Adicionar palavra
        </Button>
        <Tooltip title="Cor ÚNICA de todas as palavras de destaque (harmonia)">
          <TextField
            type="color"
            size="small"
            label="Cor única"
            value={color}
            onChange={(e) => { setColor(e.target.value.toUpperCase()); setDirty(true); }}
            sx={{ width: 96 }}
          />
        </Tooltip>
        {items.length ? (
          <>
            <Button variant="outlined" startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />} onClick={handleSave} disabled={saving || !dirty}>
              Salvar
            </Button>
            <Button color="inherit" startIcon={<DeleteSweepIcon />} onClick={handleClear} disabled={saving}>
              Limpar
            </Button>
          </>
        ) : null}
      </Stack>

      {!items.length ? (
        <Paper elevation={0} sx={{
          p: 4, textAlign: 'center', borderRadius: 3, border: '1px dashed', borderColor: 'divider',
        }}
        >
          <TitleIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
          <Typography color="textSecondary" sx={{ mb: 2 }}>
            Nenhuma palavra de destaque. Deixe a IA escolher e posicionar as palavras-chave conforme a emoção do recorte,
            ou adicione uma manualmente.
          </Typography>
          <Button variant="text" startIcon={<AddIcon />} onClick={addWord}>Adicionar palavra manual</Button>
        </Paper>
      ) : (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
          <Box sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0 }}>
            <Stage items={items} anchor={anchor} frame={frame} color={color} onDrag={onDrag} onResize={onResize} clipStart={clipStart} />
            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 0.75, textAlign: 'center' }}>
              Arraste para mover; puxe o ponto ◔ do canto para aumentar. Tracejado = atrás do sujeito.
              {frame ? '' : ' (Clique em “Detectar sujeito” para ver o frame do vídeo.)'}
            </Typography>
          </Box>

          <Stack spacing={1.25} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            {items.map((it, i) => (
              <Paper
                // eslint-disable-next-line react/no-array-index-key
                key={i}
                elevation={0}
                sx={{
                  p: 1.5, borderRadius: 2, border: '1px solid', borderColor: 'divider',
                }}
              >
                <Stack spacing={1.25}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
                    <Tooltip title="Quando aparece (s, a partir do início do recorte)">
                      <TextField
                        type="number"
                        size="small"
                        label="Em (s)"
                        value={(Number(it.start) - clipStart).toFixed(1)}
                        onChange={(e) => patchStart(i, e.target.value)}
                        inputProps={{ step: 0.1, min: 0, style: { fontVariantNumeric: 'tabular-nums' } }}
                        sx={{ width: 92, flexShrink: 0 }}
                      />
                    </Tooltip>
                    {it.emotion ? <Chip size="small" color="secondary" variant="outlined" label={it.emotion} /> : null}
                    <TextField
                      size="small"
                      value={it.text || ''}
                      onChange={(e) => patch(i, { text: e.target.value })}
                      sx={{ flex: 1, minWidth: 120 }}
                      inputProps={{ maxLength: 26 }}
                    />
                    <Tooltip title="Remover">
                      <IconButton size="small" color="error" onClick={() => remove(i)}><DeleteIcon fontSize="small" /></IconButton>
                    </Tooltip>
                  </Stack>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
                    <TextField
                      select
                      size="small"
                      label="Posição"
                      value={it.zone || 'acima'}
                      onChange={(e) => patch(i, { zone: e.target.value })}
                      sx={{ minWidth: 150 }}
                    >
                      {ZONES.map((z) => <MenuItem key={z.value} value={z.value}>{z.label}</MenuItem>)}
                    </TextField>
                    <TextField
                      select
                      size="small"
                      label="Animação"
                      value={it.animation || 'pop'}
                      onChange={(e) => patch(i, { animation: e.target.value })}
                      sx={{ minWidth: 150 }}
                    >
                      {ANIMS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                    </TextField>
                    <TextField
                      select
                      size="small"
                      label="Fonte"
                      value={it.fontFamily || ''}
                      onChange={(e) => patch(i, { fontFamily: e.target.value })}
                      sx={{ minWidth: 150 }}
                    >
                      {FONTS.map((o) => (
                        <MenuItem key={o.value || 'default'} value={o.value} sx={{ fontFamily: o.value ? `'${o.value}', sans-serif` : 'inherit' }}>
                          {o.label}
                        </MenuItem>
                      ))}
                    </TextField>
                    <FormControlLabel
                      control={<Switch size="small" checked={!!it.behind} onChange={(e) => patch(i, { behind: e.target.checked })} />}
                      label="Atrás do sujeito"
                    />
                  </Stack>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', sm: 'center' }}>
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="caption" color="textSecondary" sx={{ minWidth: 56 }}>Tamanho</Typography>
                      <Slider
                        size="small"
                        min={1.2}
                        max={5}
                        step={0.1}
                        value={Number(it.scale) || 1.8}
                        onChange={(_, v) => patch(i, { scale: v })}
                        valueLabelDisplay="auto"
                        valueLabelFormat={(v) => `${Math.round(110 * v)}px`}
                        marks={[{ value: 1.2, label: 'P' }, { value: 3, label: 'M' }, { value: 5, label: 'G' }]}
                        sx={{ flex: 1, minWidth: 120 }}
                      />
                      <Typography variant="caption" color="textSecondary" sx={{ minWidth: 48, textAlign: 'right' }}>
                        {`${Math.round(110 * (Number(it.scale) || 1.8))}px`}
                      </Typography>
                    </Stack>
                    <WordPreview text={it.text} animation={it.animation} color={color} fontFamily={it.fontFamily} />
                  </Stack>
                </Stack>
              </Paper>
            ))}
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}

ClipEmphasisPanel.propTypes = {
  clip: PropTypes.object.isRequired,
  notify: PropTypes.func.isRequired,
  onSaved: PropTypes.func,
};
ClipEmphasisPanel.defaultProps = { onSaved: null };

export default ClipEmphasisPanel;
