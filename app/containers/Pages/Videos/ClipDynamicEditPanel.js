import React, { useState, useEffect } from 'react';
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
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SaveIcon from '@mui/icons-material/Save';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import EditIcon from '@mui/icons-material/Edit';
import DoneIcon from '@mui/icons-material/Done';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import {
  suggestCaptionPlan, saveCaptionPlan, fetchClipTranscript, updateClipTranscriptSegment,
} from '../../../utils/youtubeClient';

const ANIMS = [
  { value: 'nenhuma', label: 'Nenhuma' },
  { value: 'fade', label: 'Fade (calmo)' },
  { value: 'palavra', label: 'Palavra a palavra' },
  { value: 'pop', label: 'Pop (energia)' },
  { value: 'bounce', label: 'Bounce (animado)' },
  { value: 'slide', label: 'Slide (fluido)' },
  { value: 'impacto', label: 'Impacto (gigante)' },
  { value: 'karaoke', label: 'Karaokê' },
];

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Edição dinâmica da legenda (Fase 19): timeline em que cada trecho tem sua própria
// animação/energia — a IA sugere o arco e o usuário ajusta trecho a trecho.
function ClipDynamicEditPanel({ clip, notify, onSaved }) {
  const clipId = clip && clip.id;
  const clipStart = Number(clip && clip.startSeconds) || 0;
  const [tracks, setTracks] = useState([]);
  const [segments, setSegments] = useState([]);
  const [editSeg, setEditSeg] = useState(-1);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const tr = (clip && clip.captionPlan && Array.isArray(clip.captionPlan.tracks)) ? clip.captionPlan.tracks : [];
    setTracks(tr.map((t) => ({ ...t })));
    setDirty(false);
  }, [clipId, clip && clip.captionPlan]);

  // Falas (transcrição) do recorte — mostradas por trecho (por tempo), para o texto acompanhar
  // a divisão e poder ser corrigido ali mesmo.
  useEffect(() => {
    if (!clipId) return;
    fetchClipTranscript(clipId).then((d) => setSegments(Array.isArray(d.segments) ? d.segments : [])).catch(() => {});
  }, [clipId]);

  // Segmentos (com índice global) cujo MEIO cai dentro do trecho.
  const trackSegs = (t, isLast) => segments
    .map((s, gi) => ({ s, gi }))
    .filter(({ s }) => {
      const mid = (Number(s.start) + Number(s.end)) / 2;
      return mid >= Number(t.start) && (isLast ? mid <= Number(t.end) + 0.001 : mid < Number(t.end));
    });

  const saveEdit = async (gi) => {
    setSavingEdit(true);
    try {
      const r = await updateClipTranscriptSegment(clipId, gi, editText);
      if (r && Array.isArray(r.segments)) setSegments(r.segments);
      setEditSeg(-1);
      notify('Fala corrigida — gere a prévia para ver na legenda.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSavingEdit(false); }
  };

  const patchTrack = (i, patch) => {
    setTracks((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
    setDirty(true);
  };

  // Exclui um trecho — o tempo dele é absorvido pelos vizinhos (o backend re-normaliza contíguo).
  const removeTrack = (i) => {
    setTracks((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  };

  // Divide o trecho AO MEIO em dois (contíguos). Útil quando um trecho ficou com muito texto:
  // parte em dois para dar animações diferentes / quebrar melhor a legenda. As metades herdam
  // o estilo; o backend re-normaliza mantendo tudo contíguo ao salvar.
  const splitTrack = (i) => {
    setTracks((prev) => {
      const t = prev[i];
      const s = Number(t.start);
      const e = Number(t.end);
      const mid = Math.round(((s + e) / 2) * 10) / 10;
      if (!(mid > s && mid < e)) return prev;
      const first = { ...t, end: mid };
      const second = { ...t, start: mid, label: null };
      const next = [...prev];
      next.splice(i, 1, first, second);
      return next;
    });
    setDirty(true);
  };

  const handleSuggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestCaptionPlan(clipId);
      setTracks((r.tracks || []).map((t) => ({ ...t })));
      setDirty(false);
      notify(`Edição gerada: ${(r.tracks || []).length} trecho(s). Ajuste e veja na prévia.`, 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSuggesting(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const r = await saveCaptionPlan(clipId, { tracks });
      setTracks((r.tracks || []).map((t) => ({ ...t })));
      setDirty(false);
      notify('Edição dinâmica salva. Gere a prévia para ver.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await saveCaptionPlan(clipId, null);
      setTracks([]);
      setDirty(false);
      notify('Edição dinâmica removida — a legenda volta ao estilo único.', 'success');
      if (onSaved) onSaved();
    } catch (err) { notify(err.message, 'error'); } finally { setSaving(false); }
  };

  return (
    <Stack spacing={2}>
      <Box sx={{
        p: 1.5, borderRadius: 2, bgcolor: 'action.hover',
      }}
      >
        <Typography variant="body2" color="textSecondary">
          A legenda pode <strong>mudar de animação ao longo do recorte</strong> para dar emoção — calmo no
          começo, impacto no clímax. A IA sugere o arco a partir das falas e emoções; você ajusta cada trecho.
        </Typography>
      </Box>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button
          variant="contained"
          startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
          onClick={handleSuggest}
          disabled={suggesting || saving}
        >
          {suggesting ? 'Dirigindo…' : tracks.length ? 'Regerar edição (IA)' : 'Sugerir edição (IA)'}
        </Button>
        {tracks.length ? (
          <>
            <Button variant="outlined" startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />} onClick={handleSave} disabled={saving || !dirty}>
              Salvar edição
            </Button>
            <Button color="inherit" startIcon={<DeleteSweepIcon />} onClick={handleClear} disabled={saving}>
              Remover (estilo único)
            </Button>
          </>
        ) : null}
      </Stack>

      {!tracks.length ? (
        <Paper elevation={0} sx={{
          p: 4, textAlign: 'center', borderRadius: 3, border: '1px dashed', borderColor: 'divider',
        }}
        >
          <MovieFilterIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
          <Typography color="textSecondary">
            Sem edição dinâmica. Clique em “Sugerir edição (IA)” para a IA montar o arco de animação por trecho.
            (A legenda usa o estilo único da aba “Estilo & legenda”.)
          </Typography>
        </Paper>
      ) : (
        <Stack spacing={1.25}>
          {tracks.map((t, i) => {
            const isLast = i === tracks.length - 1;
            const segs = trackSegs(t, isLast);
            return (
              <Paper
                // eslint-disable-next-line react/no-array-index-key
                key={i}
                elevation={0}
                sx={{
                  p: 1.5, borderRadius: 2, border: '1px solid', borderColor: 'divider',
                }}
              >
                <Stack direction="row" spacing={1.25} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`${fmt(Number(t.start) - clipStart)}–${fmt(Number(t.end) - clipStart)} · ${Math.round(Number(t.end) - Number(t.start))}s`}
                    sx={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                  />
                  {t.label ? <Chip size="small" color="primary" variant="outlined" label={t.label} /> : null}
                  <Tooltip title="Dividir este trecho ao meio (quebra um trecho com muito texto em dois)">
                    <span>
                      <IconButton
                        size="small"
                        onClick={() => splitTrack(i)}
                        disabled={(Number(t.end) - Number(t.start)) < 1.5}
                      >
                        <CallSplitIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Excluir este trecho (o tempo é absorvido pelo vizinho)">
                    <span>
                      <IconButton size="small" color="error" onClick={() => removeTrack(i)} disabled={tracks.length <= 1}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Box sx={{ flex: 1 }} />
                  <TextField
                    select
                    size="small"
                    label="Animação"
                    value={t.animation || 'palavra'}
                    onChange={(e) => patchTrack(i, { animation: e.target.value })}
                    sx={{ minWidth: 170 }}
                  >
                    {ANIMS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                  </TextField>
                  <TextField
                    type="number"
                    size="small"
                    label="Tamanho"
                    inputProps={{ step: 0.05, min: 1, max: 1.8 }}
                    value={Number(t.wordScale) || 1.15}
                    onChange={(e) => patchTrack(i, { wordScale: Math.min(1.8, Math.max(1, Number(e.target.value))) })}
                    sx={{ width: 96 }}
                  />
                  <Tooltip title={t.color ? 'Cor de destaque (clique no × para remover)' : 'Sem cor de destaque'}>
                    <TextField
                      type="color"
                      size="small"
                      label="Cor"
                      value={t.color || '#FFFFFF'}
                      onChange={(e) => patchTrack(i, { color: e.target.value.toUpperCase() })}
                      sx={{ width: 68 }}
                    />
                  </Tooltip>
                  {t.color ? (
                    <IconButton size="small" onClick={() => patchTrack(i, { color: null })} title="Remover cor">×</IconButton>
                  ) : null}
                </Stack>

                {/* Fala REAL da transcrição deste trecho (acompanha a divisão) — editável ali mesmo. */}
                <Box sx={{ mt: 1, pl: 0.5 }}>
                  {segs.length ? segs.map(({ s, gi }) => (
                    editSeg === gi ? (
                      <Stack key={gi} direction="row" spacing={0.5} alignItems="flex-start" sx={{ mb: 0.5 }}>
                        <TextField
                          size="small"
                          fullWidth
                          multiline
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(gi); }
                            if (e.key === 'Escape') setEditSeg(-1);
                          }}
                          autoFocus
                        />
                        <Tooltip title="Salvar"><span><IconButton size="small" color="primary" onClick={() => saveEdit(gi)} disabled={savingEdit}><DoneIcon fontSize="small" /></IconButton></span></Tooltip>
                        <IconButton size="small" onClick={() => setEditSeg(-1)}><CloseIcon fontSize="small" /></IconButton>
                      </Stack>
                    ) : (
                      <Stack key={gi} direction="row" spacing={0.5} alignItems="flex-start" sx={{ mb: 0.25 }}>
                        <Typography variant="body2" sx={{ flex: 1, color: 'text.secondary' }}>{s.text}</Typography>
                        <Tooltip title="Corrigir esta fala (palavra errada)">
                          <IconButton size="small" onClick={() => { setEditSeg(gi); setEditText(s.text || ''); }}>
                            <EditIcon sx={{ fontSize: 15 }} />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    )
                  )) : (
                    <Typography variant="caption" color="textSecondary">(sem fala com tempo neste trecho)</Typography>
                  )}
                </Box>
              </Paper>
            );
          })}
          <Typography variant="caption" color="textSecondary">
            Cada trecho mostra a fala real da transcrição (o lápis corrige palavras). Depois de salvar, gere a prévia para ver.
          </Typography>
        </Stack>
      )}
    </Stack>
  );
}

ClipDynamicEditPanel.propTypes = {
  clip: PropTypes.object.isRequired,
  notify: PropTypes.func.isRequired,
  onSaved: PropTypes.func,
};
ClipDynamicEditPanel.defaultProps = { onSaved: null };

export default ClipDynamicEditPanel;
