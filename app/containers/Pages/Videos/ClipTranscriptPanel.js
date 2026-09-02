import React, {
  useState, useEffect, useRef, useMemo, useCallback,
} from 'react';
import PropTypes from 'prop-types';
import { alpha } from '@mui/material/styles';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';
import SearchIcon from '@mui/icons-material/Search';
import FirstPageIcon from '@mui/icons-material/FirstPage';
import LastPageIcon from '@mui/icons-material/LastPage';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import EditIcon from '@mui/icons-material/Edit';
import DoneIcon from '@mui/icons-material/Done';
import CloseIcon from '@mui/icons-material/Close';
import { fetchClipTranscript, updateClipTranscriptSegment } from '../../../utils/youtubeClient';

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Painel de transcrição clicável (Fase 15). As falas DENTRO do corte ganham um trilho
// lateral contínuo + fundo tonal e ficam em destaque; as de fora ficam esmaecidas —
// fica óbvio o que já está no recorte e é fácil estender início/fim para incluir mais.
function ClipTranscriptPanel({
  clipId, start, end, current, playing, onSeek, onSetStart, onSetEnd, onNotify,
}) {
  const [segments, setSegments] = useState(null); // null = carregando
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [editingIdx, setEditingIdx] = useState(-1);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const activeRef = useRef(null);
  const scrollRef = useRef(null);

  const startEdit = (i, text) => { setEditingIdx(i); setEditText(text); };
  const cancelEdit = () => { setEditingIdx(-1); setEditText(''); };
  const saveEdit = async (i) => {
    const t = editText.trim();
    if (!t) return;
    setSavingEdit(true);
    try {
      const r = await updateClipTranscriptSegment(clipId, i, t);
      if (Array.isArray(r.segments)) setSegments(r.segments);
      setEditingIdx(-1);
      setEditText('');
      if (onNotify) onNotify('Transcrição corrigida — gere a prévia para ver na legenda.');
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error'); else setError(err.message);
    } finally { setSavingEdit(false); }
  };

  useEffect(() => {
    let alive = true;
    setSegments(null);
    setError(null);
    fetchClipTranscript(clipId)
      .then((d) => { if (alive) setSegments(Array.isArray(d.segments) ? d.segments : []); })
      .catch((err) => { if (alive) { setError(err.message); setSegments([]); } });
    return () => { alive = false; };
  }, [clipId]);

  // Índice do segmento que contém o tempo atual (realce + auto-scroll ao tocar).
  const activeIndex = useMemo(() => {
    if (!segments) return -1;
    return segments.findIndex((s) => current >= Number(s.start) && current < Number(s.end));
  }, [segments, current]);

  useEffect(() => {
    if (playing && activeRef.current) activeRef.current.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, playing]);

  // Um segmento está "no corte" se sobrepõe [start, end].
  const inClip = useCallback((s) => Number(s.end) > start && Number(s.start) < end, [start, end]);

  const includedCount = useMemo(
    () => (segments ? segments.filter(inClip).length : 0),
    [segments, inClip],
  );

  const filtered = useMemo(() => {
    if (!segments) return [];
    const q = query.trim().toLowerCase();
    const withIdx = segments.map((s, i) => ({ s, i }));
    if (!q) return withIdx;
    return withIdx.filter(({ s }) => String(s.text || '').toLowerCase().includes(q));
  }, [segments, query]);

  if (segments === null) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress size={24} /></Box>;
  }
  if (!segments.length) {
    return (
      <Box sx={{
        p: 3, textAlign: 'center', borderRadius: 2, border: '1px dashed', borderColor: 'divider',
      }}
      >
        <GraphicEqIcon sx={{ fontSize: 34, color: 'text.disabled', mb: 0.5 }} />
        <Typography variant="body2" color="textSecondary">
          {error || 'Sem transcrição com marcação de tempo para este vídeo. Rode a transcrição (Whisper) para usar o painel.'}
        </Typography>
      </Box>
    );
  }

  return (
    <Box>
      {/* Resumo da seleção + dica */}
      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}
      >
        <Chip
          size="small"
          color="primary"
          icon={<CheckCircleIcon sx={{ fontSize: 16 }} />}
          label={`No recorte: ${fmt(start)}–${fmt(end)} · ${fmt(Math.max(0, end - start))}`}
          sx={{ fontWeight: 700 }}
        />
        <Typography variant="caption" color="textSecondary">
          {`${includedCount} fala${includedCount === 1 ? '' : 's'} selecionada${includedCount === 1 ? '' : 's'}`}
        </Typography>
      </Stack>

      <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mb: 1.25 }}>
        Toque numa fala para ir até ela. Use
        {' '}
        <FirstPageIcon sx={{ fontSize: 15, verticalAlign: 'middle', color: 'primary.main' }} />
        {' '}
        para começar o corte e
        {' '}
        <LastPageIcon sx={{ fontSize: 15, verticalAlign: 'middle', color: 'primary.main' }} />
        {' '}
        para terminar — as falas destacadas são as que entram no recorte.
      </Typography>

      <TextField
        size="small"
        fullWidth
        placeholder="Buscar na transcrição…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        sx={{ mb: 1.25 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />

      <Box
        ref={scrollRef}
        sx={{
          maxHeight: 420,
          overflowY: 'auto',
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: (t) => (t.palette.mode === 'dark' ? 'rgba(255,255,255,.02)' : 'rgba(0,0,0,.015)'),
          p: 0.5,
          // Scrollbar discreta
          '&::-webkit-scrollbar': { width: 8 },
          '&::-webkit-scrollbar-thumb': { bgcolor: 'divider', borderRadius: 8 },
        }}
      >
        {filtered.map(({ s, i }) => {
          const active = i === activeIndex;
          const within = inClip(s);
          if (i === editingIdx) {
            return (
              <Box key={i} sx={{
                display: 'flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.85,
              }}
              >
                <Chip size="small" variant="outlined" label={fmt(s.start)} sx={{ flexShrink: 0, height: 22, fontVariantNumeric: 'tabular-nums' }} />
                <TextField
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  size="small"
                  fullWidth
                  multiline
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(i); } else if (e.key === 'Escape') { cancelEdit(); }
                  }}
                />
                <Tooltip title="Salvar correção">
                  <span>
                    <IconButton size="small" color="primary" onClick={() => saveEdit(i)} disabled={savingEdit}>
                      {savingEdit ? <CircularProgress size={16} /> : <DoneIcon fontSize="small" />}
                    </IconButton>
                  </span>
                </Tooltip>
                <IconButton size="small" onClick={cancelEdit} disabled={savingEdit}><CloseIcon fontSize="small" /></IconButton>
              </Box>
            );
          }
          return (
            <Box
              key={i}
              ref={active ? activeRef : null}
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1,
                px: 1,
                py: 0.85,
                borderRadius: 1.5,
                position: 'relative',
                borderLeft: '4px solid',
                borderLeftColor: within ? 'primary.main' : 'transparent',
                bgcolor: (t) => {
                  if (active) return alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.32 : 0.2);
                  if (within) return alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.16 : 0.09);
                  return 'transparent';
                },
                transition: 'background-color .12s ease',
                '&:hover': { bgcolor: (t) => (within ? alpha(t.palette.primary.main, 0.22) : 'action.hover') },
                '&:hover .seg-actions': { opacity: 1 },
              }}
            >
              <Chip
                size="small"
                variant={within ? 'filled' : 'outlined'}
                color={within ? 'primary' : 'default'}
                label={fmt(s.start)}
                onClick={() => onSeek(Number(s.start))}
                sx={{
                  cursor: 'pointer',
                  fontVariantNumeric: 'tabular-nums',
                  height: 22,
                  flexShrink: 0,
                  fontWeight: within ? 700 : 500,
                }}
              />
              <Typography
                variant="body2"
                onClick={() => onSeek(Number(s.start))}
                sx={{
                  flex: 1,
                  cursor: 'pointer',
                  lineHeight: 1.45,
                  color: within ? 'text.primary' : 'text.secondary',
                  fontWeight: active ? 700 : within ? 500 : 400,
                  opacity: within ? 1 : 0.75,
                }}
              >
                {String(s.text || '').trim()}
              </Typography>
              <Stack
                direction="row"
                spacing={0.25}
                className="seg-actions"
                sx={{
                  opacity: { xs: 1, md: within ? 0.9 : 0.3 },
                  transition: 'opacity .12s ease',
                  flexShrink: 0,
                }}
              >
                <Tooltip title="Começar o corte nesta fala">
                  <IconButton
                    size="small"
                    color="primary"
                    onClick={() => onSetStart(Number(s.start))}
                    sx={{ width: 30, height: 30 }}
                  >
                    <FirstPageIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Terminar o corte nesta fala">
                  <IconButton
                    size="small"
                    color="primary"
                    onClick={() => onSetEnd(Number(s.end))}
                    sx={{ width: 30, height: 30 }}
                  >
                    <LastPageIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Corrigir esta fala (palavra errada)">
                  <IconButton
                    size="small"
                    onClick={() => startEdit(i, String(s.text || '').trim())}
                    sx={{ width: 30, height: 30 }}
                  >
                    <EditIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </Stack>
            </Box>
          );
        })}
        {!filtered.length ? (
          <Typography variant="body2" color="textSecondary" sx={{ p: 2, textAlign: 'center' }}>
            Nenhuma fala encontrada para “{query}”.
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}

ClipTranscriptPanel.propTypes = {
  clipId: PropTypes.string.isRequired,
  start: PropTypes.number.isRequired,
  end: PropTypes.number.isRequired,
  current: PropTypes.number.isRequired,
  playing: PropTypes.bool,
  onSeek: PropTypes.func.isRequired,
  onSetStart: PropTypes.func.isRequired,
  onSetEnd: PropTypes.func.isRequired,
  onNotify: PropTypes.func,
};
ClipTranscriptPanel.defaultProps = { playing: false, onNotify: null };

export default ClipTranscriptPanel;
