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
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import Switch from '@mui/material/Switch';
import Slider from '@mui/material/Slider';
import FormControlLabel from '@mui/material/FormControlLabel';
import Collapse from '@mui/material/Collapse';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import AddIcon from '@mui/icons-material/Add';
import TuneIcon from '@mui/icons-material/Tune';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import { suggestMotion, saveMotion, suggestVerseCards } from '../../../utils/youtubeClient';

const DEFAULT_COLOR = '#7635DE';
const POSITIONS = [{ value: 'inferior', label: 'Rodapé' }, { value: 'superior', label: 'Topo' }];
const TYPE_LABEL = {
  lowerThird: 'Tarja', keywordChip: 'Palavra-chave', quoteCard: 'Citação', verseCard: 'Versículo', progressBar: 'Barra de progresso',
};
const ANIMS = [
  { value: 'deslizar', label: 'Deslizar' },
  { value: 'pop', label: 'Pop' },
  { value: 'fade', label: 'Fade' },
  { value: 'typewriter', label: 'Máquina de escrever' },
  { value: 'cair', label: 'Cair' },
];
const BG_STYLES = [
  { value: 'solid', label: 'Sólido' },
  { value: 'glass', label: 'Vidro (blur)' },
  { value: 'gradient', label: 'Gradiente' },
  { value: 'none', label: 'Sem fundo' },
];
const FONTS = [
  { value: '', label: 'Padrão' },
  { value: 'Anton', label: 'Anton' },
  { value: 'Bebas Neue', label: 'Bebas Neue' },
  { value: 'Oswald', label: 'Oswald' },
  { value: 'Montserrat', label: 'Montserrat' },
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Archivo Black', label: 'Archivo Black' },
];
const ANIM_DEFAULT = { lowerThird: 'deslizar', keywordChip: 'pop', quoteCard: 'fade' };

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function clamp01(v) { return Math.min(1, Math.max(0, Number(v) || 0)); }

// Palco 9:16 com prévia dos elementos (aproximação). Chips (palavra-chave) são ARRASTÁVEIS.
function MotionStage({ items, color, onDragChip }) {
  const ref = useRef(null);
  const dragIdx = useRef(-1);
  const onMove = useCallback((e) => {
    if (dragIdx.current < 0 || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    onDragChip(dragIdx.current, clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
  }, [onDragChip]);
  const onUp = useCallback(() => { dragIdx.current = -1; }, []);
  useEffect(() => {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [onMove, onUp]);

  return (
    <Box
      ref={ref}
      sx={{
        position: 'relative', width: '100%', maxWidth: 260, aspectRatio: '9 / 16', mx: 'auto', borderRadius: 2, overflow: 'hidden', bgcolor: '#11151c', border: '1px solid', borderColor: 'divider', touchAction: 'none', userSelect: 'none',
      }}
    >
      {items.map((it, i) => {
        if (it.type === 'progressBar') {
          const top = it.position === 'superior';
          return (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              sx={{
                position: 'absolute', left: 0, right: 0, [top ? 'top' : 'bottom']: 0, height: 5, bgcolor: 'rgba(255,255,255,0.18)',
              }}
            >
              <Box sx={{ width: '55%', height: '100%', bgcolor: it.color || color }} />
            </Box>
          );
        }
        if (it.type === 'lowerThird') {
          const top = it.position === 'superior';
          return (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              sx={{
                position: 'absolute', left: '6%', [top ? 'top' : 'bottom']: '8%', maxWidth: '82%', px: 0.9, py: 0.5, borderRadius: 1.5, bgcolor: it.color || color, boxShadow: 2,
              }}
            >
              <Typography sx={{
                color: '#fff', fontWeight: 800, fontSize: 11, lineHeight: 1.1, whiteSpace: 'nowrap'
              }}>{(it.title || 'Título').toUpperCase()}</Typography>
              {it.subtitle ? <Typography sx={{ color: 'rgba(255,255,255,0.9)', fontSize: 8.5, lineHeight: 1.1 }}>{it.subtitle}</Typography> : null}
            </Box>
          );
        }
        if (it.type === 'quoteCard') {
          return (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              sx={{
                position: 'absolute', left: '10%', right: '10%', top: '50%', transform: 'translateY(-50%)', p: 1, borderRadius: 1.5, bgcolor: 'rgba(13,13,20,0.8)', borderLeft: `4px solid ${it.color || color}`,
              }}
            >
              <Typography sx={{
                color: '#fff', fontWeight: 700, fontSize: 12, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}
              >
                {`“${it.text || 'citação'}”`}
              </Typography>
            </Box>
          );
        }
        if (it.type === 'verseCard') {
          return (
            <Box
              // eslint-disable-next-line react/no-array-index-key
              key={i}
              sx={{
                position: 'absolute', left: '9%', right: '9%', top: '50%', transform: 'translateY(-50%)', p: 1, borderRadius: 1.5, bgcolor: 'rgba(13,13,20,0.82)', borderLeft: `4px solid ${it.color || color}`,
              }}
            >
              <Typography sx={{
                color: it.color || color, fontWeight: 800, fontSize: 10, mb: 0.4
              }}>{`📖 ${it.reference || ''}`}</Typography>
              <Typography sx={{
                color: '#fff', fontWeight: 600, fontStyle: 'italic', fontSize: 11, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}
              >
                {`“${it.text || 'versículo'}”`}
              </Typography>
            </Box>
          );
        }
        // keywordChip (arrastável)
        return (
          <Box
            // eslint-disable-next-line react/no-array-index-key
            key={i}
            onPointerDown={(e) => { dragIdx.current = i; e.preventDefault(); }}
            sx={{
              position: 'absolute', left: `${clamp01(it.x) * 100}%`, top: `${clamp01(it.y) * 100}%`, transform: 'translate(-50%,-50%)', px: 1, py: 0.35, borderRadius: 5, bgcolor: it.color || color, color: '#fff', fontWeight: 800, fontSize: 11, whiteSpace: 'nowrap', cursor: 'grab', boxShadow: 2, textTransform: 'uppercase',
            }}
          >
            {it.text || 'palavra'}
          </Box>
        );
      })}
    </Box>
  );
}
MotionStage.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  color: PropTypes.string.isRequired,
  onDragChip: PropTypes.func.isRequired,
};

// Motion graphics (Remotion) — Fase 22. Elementos gráficos animados (tarjas, chips, barra de
// progresso) sobre o Reels. A IA sugere; o usuário ajusta. Aparecem na "Prévia real" e no render.
function ClipMotionPanel({ clip, notify, onSaved }) {
  const clipId = clip && clip.id;
  const clipStart = Number(clip && clip.startSeconds) || 0;
  const clipEnd = Number(clip && clip.endSeconds) || (clipStart + 1);
  const [items, setItems] = useState([]);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [suggesting, setSuggesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detectingVerses, setDetectingVerses] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [configOpen, setConfigOpen] = useState({});
  const toggleConfig = (i) => setConfigOpen((o) => ({ ...o, [i]: !o[i] }));

  useEffect(() => {
    const cp = clip && clip.captionPlan;
    setItems((cp && Array.isArray(cp.motion)) ? cp.motion.map((x) => ({ ...x })) : []);
    setColor((cp && (cp.motionColor || cp.emphasisColor)) || DEFAULT_COLOR);
    setDirty(false);
  }, [clipId, clip && clip.captionPlan]);

  const patch = (i, p) => { setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...p } : it))); setDirty(true); };
  const remove = (i) => { setItems((prev) => prev.filter((_, idx) => idx !== i)); setDirty(true); };
  const onDragChip = (i, x, y) => patch(i, { x, y });
  const patchStart = (i, rel) => {
    setItems((prev) => prev.map((it, idx) => {
      if (idx !== i) return it;
      const dur = Math.max(1, (Number(it.end) - Number(it.start)) || 3);
      const s = Math.min(clipEnd - 0.2, Math.max(clipStart, clipStart + (Number(rel) || 0)));
      return { ...it, start: s, end: Math.min(clipEnd, s + dur) };
    }));
    setDirty(true);
  };

  const addEl = (type) => {
    const mid = clipStart + (clipEnd - clipStart) / 2;
    const base = { type, start: type === 'progressBar' ? clipStart : mid, end: type === 'progressBar' ? clipEnd : Math.min(clipEnd, mid + 3) };
    if (type === 'lowerThird') Object.assign(base, { title: 'Título', subtitle: '', position: 'inferior' });
    if (type === 'keywordChip') Object.assign(base, { text: 'PALAVRA', x: 0.5, y: 0.2 });
    if (type === 'quoteCard') Object.assign(base, { text: 'A melhor frase do trecho.', title: '' });
    if (type === 'verseCard') {
      Object.assign(base, {
        reference: 'João 3:16', text: 'Porque Deus amou o mundo de tal maneira…', bgStyle: 'glass', anim: 'fade'
      });
    }
    if (type === 'progressBar') Object.assign(base, { position: 'inferior' });
    setItems((prev) => [...prev, base]);
    setDirty(true);
  };

  const handleSuggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestMotion(clipId);
      setItems((r.elements || []).map((x) => ({ ...x })));
      if (r.color) setColor(r.color);
      setDirty(false);
      notify(`${(r.elements || []).length} elemento(s) de motion gerados. Ajuste e veja na “Prévia real”.`, 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSuggesting(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const r = await saveMotion(clipId, items, color);
      setItems((r.elements || []).map((x) => ({ ...x })));
      if (r.color) setColor(r.color);
      setDirty(false);
      notify('Motion graphics salvo. Gere a “Prévia real” para ver.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  const handleVerses = async () => {
    setDetectingVerses(true);
    try {
      const r = await suggestVerseCards(clipId);
      setItems((r.elements || []).map((x) => ({ ...x })));
      setDirty(false);
      notify(`${r.added} versículo(s) adicionado(s). Ajuste e veja na “Prévia real”.`, 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setDetectingVerses(false); }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await saveMotion(clipId, [], color);
      setItems([]);
      setDirty(false);
      notify('Motion graphics removido.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  // Controles de APARÊNCIA/ANIMAÇÃO por elemento (dentro do "Ajustes").
  const renderConfig = (it, i) => {
    const isText = it.type !== 'progressBar';
    const hasBg = ['lowerThird', 'keywordChip', 'quoteCard', 'verseCard'].includes(it.type);
    const canUpper = ['lowerThird', 'keywordChip'].includes(it.type);
    return (
      <Stack spacing={1.25} sx={{
        mt: 1, pt: 1.25, borderTop: '1px dashed', borderColor: 'divider'
      }}>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          {isText ? (
            <TextField select size="small" label="Animação" value={it.anim || ANIM_DEFAULT[it.type] || 'fade'} onChange={(e) => patch(i, { anim: e.target.value })} sx={{ minWidth: 170 }}>
              {ANIMS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          ) : null}
          {isText ? (
            <TextField select size="small" label="Fonte" value={it.fontFamily || ''} onChange={(e) => patch(i, { fontFamily: e.target.value })} sx={{ minWidth: 140 }}>
              {FONTS.map((o) => <MenuItem key={o.value || 'd'} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          ) : null}
          {hasBg ? (
            <TextField select size="small" label="Fundo" value={it.bgStyle || (it.type === 'quoteCard' ? 'glass' : 'solid')} onChange={(e) => patch(i, { bgStyle: e.target.value })} sx={{ minWidth: 140 }}>
              {BG_STYLES.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          ) : null}
          <Tooltip title="Cor deste elemento (override da cor única)">
            <TextField type="color" size="small" label="Cor" value={it.color || color} onChange={(e) => patch(i, { color: e.target.value.toUpperCase() })} sx={{ width: 72 }} />
          </Tooltip>
          {canUpper ? <FormControlLabel control={<Switch size="small" checked={it.uppercase !== false} onChange={(e) => patch(i, { uppercase: e.target.checked })} />} label="Maiúsc." /> : null}
          {hasBg ? <FormControlLabel control={<Switch size="small" checked={it.shadow !== false} onChange={(e) => patch(i, { shadow: e.target.checked })} />} label="Sombra" /> : null}
          <FormControlLabel control={<Switch size="small" checked={!!it.persistent} onChange={(e) => patch(i, { persistent: e.target.checked })} />} label="Fixo (vídeo todo)" />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <Box sx={{ flex: 1, minWidth: 150 }}>
            <Typography variant="caption" color="textSecondary">Tamanho</Typography>
            <Slider size="small" min={0.6} max={2.2} step={0.1} value={Number(it.scale) || 1} onChange={(_, v) => patch(i, { scale: v })} valueLabelDisplay="auto" />
          </Box>
          {hasBg ? (
            <Box sx={{ flex: 1, minWidth: 150 }}>
              <Typography variant="caption" color="textSecondary">Cantos</Typography>
              <Slider size="small" min={0} max={40} step={1} value={it.radius != null ? it.radius : 16} onChange={(_, v) => patch(i, { radius: v })} valueLabelDisplay="auto" />
            </Box>
          ) : null}
          {hasBg ? (
            <Box sx={{ flex: 1, minWidth: 150 }}>
              <Typography variant="caption" color="textSecondary">Opacidade do fundo</Typography>
              <Slider size="small" min={0} max={1} step={0.05} value={it.opacity != null ? it.opacity : 0.92} onChange={(_, v) => patch(i, { opacity: v })} valueLabelDisplay="auto" />
            </Box>
          ) : null}
        </Stack>
      </Stack>
    );
  };

  return (
    <Stack spacing={2}>
      <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
        <Typography variant="body2" color="textSecondary">
          Elementos gráficos animados (via <strong>Remotion</strong>) por cima do Reels: <strong>tarjas</strong> (tema/momento),
          <strong> chips</strong> de palavra-chave e <strong>barra de progresso</strong>. A IA sugere a partir do tema, ganchos e
          emoções. Aparecem na <strong>“Prévia real”</strong> e no render (é uma camada extra — o render fica um pouco mais lento).
        </Typography>
      </Box>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button
          variant="contained"
          startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
          onClick={handleSuggest}
          disabled={suggesting || saving}
        >
          {suggesting ? 'Dirigindo…' : items.length ? 'Regerar (IA)' : 'Sugerir com IA'}
        </Button>
        <Button
          variant="outlined"
          color="secondary"
          startIcon={detectingVerses ? <CircularProgress size={16} /> : <MenuBookIcon />}
          onClick={handleVerses}
          disabled={detectingVerses || suggesting || saving}
        >
          {detectingVerses ? 'Lendo…' : 'Detectar versículos'}
        </Button>
        <Tooltip title="Cor dos elementos (harmonia)">
          <TextField
            type="color"
            size="small"
            label="Cor"
            value={color}
            onChange={(e) => { setColor(e.target.value.toUpperCase()); setDirty(true); }}
            sx={{ width: 88 }}
          />
        </Tooltip>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => addEl('lowerThird')} disabled={suggesting || saving}>Tarja</Button>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => addEl('keywordChip')} disabled={suggesting || saving}>Chip</Button>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => addEl('quoteCard')} disabled={suggesting || saving}>Citação</Button>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => addEl('verseCard')} disabled={suggesting || saving}>Versículo</Button>
        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => addEl('progressBar')} disabled={suggesting || saving}>Barra</Button>
        {items.length ? (
          <>
            <Button variant="outlined" startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />} onClick={handleSave} disabled={saving || !dirty}>Salvar</Button>
            <Button color="inherit" startIcon={<DeleteSweepIcon />} onClick={handleClear} disabled={saving}>Limpar</Button>
          </>
        ) : null}
      </Stack>

      {!items.length ? (
        <Paper elevation={0} sx={{
          p: 4, textAlign: 'center', borderRadius: 3, border: '1px dashed', borderColor: 'divider',
        }}
        >
          <MovieFilterIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
          <Typography color="textSecondary">
            Sem motion graphics. Clique em “Sugerir com IA” — ou adicione tarja/chip/barra manualmente.
          </Typography>
        </Paper>
      ) : (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
          <Box sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0 }}>
            <MotionStage items={items} color={color} onDragChip={onDragChip} />
            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 0.75, textAlign: 'center' }}>
              Prévia aproximada. Arraste os chips para posicionar.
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
                    <Chip size="small" label={TYPE_LABEL[it.type] || it.type} sx={{ fontWeight: 700, bgcolor: color, color: '#fff' }} />
                    {it.type === 'progressBar' ? (
                      <Chip size="small" variant="outlined" label="recorte inteiro" />
                    ) : (
                      <Tooltip title="Quando aparece (s a partir do início do recorte)">
                        <TextField
                          type="number"
                          size="small"
                          label="Em (s)"
                          value={(Number(it.start) - clipStart).toFixed(1)}
                          onChange={(e) => patchStart(i, e.target.value)}
                          inputProps={{ step: 0.5, min: 0 }}
                          sx={{ width: 92 }}
                        />
                      </Tooltip>
                    )}
                    <Box sx={{ flex: 1 }} />
                    <Tooltip title="Aparência e animação">
                      <IconButton size="small" color={configOpen[i] ? 'primary' : 'default'} onClick={() => toggleConfig(i)}><TuneIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title="Remover"><IconButton size="small" color="error" onClick={() => remove(i)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                  </Stack>

                  {it.type === 'lowerThird' ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      <TextField size="small" label="Título" value={it.title || ''} onChange={(e) => patch(i, { title: e.target.value })} sx={{ flex: 1 }} inputProps={{ maxLength: 42 }} />
                      <TextField size="small" label="Subtítulo" value={it.subtitle || ''} onChange={(e) => patch(i, { subtitle: e.target.value })} sx={{ flex: 1 }} inputProps={{ maxLength: 52 }} />
                      <TextField select size="small" label="Posição" value={it.position || 'inferior'} onChange={(e) => patch(i, { position: e.target.value })} sx={{ minWidth: 110 }}>
                        {POSITIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                      </TextField>
                    </Stack>
                  ) : null}

                  {it.type === 'keywordChip' ? (
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
                      <TextField size="small" label="Palavra" value={it.text || ''} onChange={(e) => patch(i, { text: e.target.value })} sx={{ flex: 1, minWidth: 140 }} inputProps={{ maxLength: 24 }} />
                      <TextField type="number" size="small" label="Horiz. (0–1)" value={Number(it.x != null ? it.x : 0.5).toFixed(2)} onChange={(e) => patch(i, { x: Math.min(0.95, Math.max(0.05, Number(e.target.value))) })} inputProps={{ step: 0.05 }} sx={{ width: 110 }} />
                      <TextField type="number" size="small" label="Vert. (0–1)" value={Number(it.y != null ? it.y : 0.2).toFixed(2)} onChange={(e) => patch(i, { y: Math.min(0.95, Math.max(0.05, Number(e.target.value))) })} inputProps={{ step: 0.05 }} sx={{ width: 110 }} />
                    </Stack>
                  ) : null}

                  {it.type === 'quoteCard' ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      <TextField size="small" label="Rótulo (opcional)" value={it.title || ''} onChange={(e) => patch(i, { title: e.target.value })} sx={{ width: { xs: '100%', sm: 180 } }} inputProps={{ maxLength: 40 }} />
                      <TextField size="small" label="Citação" value={it.text || ''} onChange={(e) => patch(i, { text: e.target.value })} sx={{ flex: 1 }} multiline maxRows={3} inputProps={{ maxLength: 160 }} />
                    </Stack>
                  ) : null}

                  {it.type === 'verseCard' ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      <TextField size="small" label="Referência" value={it.reference || ''} onChange={(e) => patch(i, { reference: e.target.value })} sx={{ width: { xs: '100%', sm: 160 } }} inputProps={{ maxLength: 40 }} />
                      <TextField size="small" label="Versículo" value={it.text || ''} onChange={(e) => patch(i, { text: e.target.value })} sx={{ flex: 1 }} multiline maxRows={4} inputProps={{ maxLength: 240 }} />
                    </Stack>
                  ) : null}

                  {it.type === 'progressBar' ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                      <TextField select size="small" label="Posição" value={it.position || 'inferior'} onChange={(e) => patch(i, { position: e.target.value })} sx={{ minWidth: 110 }}>
                        {POSITIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                      </TextField>
                      <Typography variant="caption" color="textSecondary">Barra fina que enche do início ao fim do recorte.</Typography>
                    </Stack>
                  ) : null}

                  <Collapse in={!!configOpen[i]} unmountOnExit>
                    {renderConfig(it, i)}
                  </Collapse>
                </Stack>
              </Paper>
            ))}
            <Typography variant="caption" color="textSecondary">
              {`Recorte: ${fmt(clipStart)}–${fmt(clipEnd)}. Depois de salvar, use “Prévia real” para ver o motion animado.`}
            </Typography>
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}

ClipMotionPanel.propTypes = {
  clip: PropTypes.object.isRequired,
  notify: PropTypes.func.isRequired,
  onSaved: PropTypes.func,
};
ClipMotionPanel.defaultProps = { onSaved: null };

export default ClipMotionPanel;
