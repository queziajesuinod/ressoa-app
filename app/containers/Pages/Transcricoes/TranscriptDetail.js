import React, {
  useState, useEffect, useCallback, useMemo, useRef,
} from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Chip from '@mui/material/Chip';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import InputAdornment from '@mui/material/InputAdornment';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Slider from '@mui/material/Slider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import DownloadIcon from '@mui/icons-material/Download';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import SaveIcon from '@mui/icons-material/Save';
import SearchIcon from '@mui/icons-material/Search';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ScheduleIcon from '@mui/icons-material/Schedule';
import ArticleIcon from '@mui/icons-material/Article';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import TuneIcon from '@mui/icons-material/Tune';
import PropTypes from 'prop-types';
import { PageHero, SECTION } from 'dan-components/ui/PageKit';
import {
  fetchTranscriptById, updateTranscript, regenerateSummary, updateVideoAnalysisInstructions,
  videoAudioUrl, downloadTranscriptExport,
} from '../../../utils/youtubeClient';

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

function statusChip(status, pct) {
  switch (status) {
    case 'processing': return <Chip size="small" color="info" label={`Processando ${Math.round(Number(pct) || 0)}%`} />;
    case 'done': return <Chip size="small" color="success" label="Concluída" />;
    case 'failed': return <Chip size="small" color="error" label="Falhou" />;
    default: return <Chip size="small" variant="outlined" label="Pendente" />;
  }
}

// Transcrição com timecode: segmentos { start, end, text } com busca, copiar, clicar
// para navegar no áudio e realce da fala atual (karaokê) quando o player toca.
function TimecodedTranscript({
  segments, onCopySeg, current, onSeek, playing,
}) {
  const [query, setQuery] = useState('');
  const activeRef = useRef(null);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const withIdx = (segments || []).map((s, i) => ({ s, i }));
    if (!q) return withIdx;
    return withIdx.filter(({ s }) => String(s.text || '').toLowerCase().includes(q));
  }, [segments, query]);

  const activeIndex = useMemo(
    () => (segments || []).findIndex((s) => current >= Number(s.start) && current < Number(s.end)),
    [segments, current],
  );
  useEffect(() => {
    if (playing && activeRef.current) activeRef.current.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, playing]);

  if (!segments || !segments.length) {
    return (
      <Alert severity="info">
        Esta transcrição não tem marcação de tempo (timecode). Ela foi gerada só como texto.
        Rode a transcrição pelo Whisper para ter os segmentos com tempo.
      </Alert>
    );
  }

  const canSeek = typeof onSeek === 'function';

  return (
    <Box>
      <TextField
        size="small"
        fullWidth
        placeholder="Buscar na transcrição…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        sx={{ mb: 1.5 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />
      <Box sx={{
        maxHeight: 560,
        overflowY: 'auto',
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        p: 0.5,
        '&::-webkit-scrollbar': { width: 8 },
        '&::-webkit-scrollbar-thumb': { bgcolor: 'divider', borderRadius: 8 },
      }}
      >
        {rows.map(({ s, i }) => {
          const active = i === activeIndex;
          return (
            <Box
              key={i}
              ref={active ? activeRef : null}
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1.25,
                px: 1,
                py: 0.85,
                borderRadius: 1.5,
                borderLeft: '3px solid',
                borderColor: active ? 'primary.main' : 'transparent',
                bgcolor: active ? 'action.selected' : 'transparent',
                '&:hover': { bgcolor: 'action.hover' },
                '&:hover .seg-copy': { opacity: 1 },
              }}
            >
              <Chip
                size="small"
                variant={active ? 'filled' : 'outlined'}
                color={active ? 'primary' : 'default'}
                label={fmt(s.start)}
                onClick={canSeek ? () => onSeek(Number(s.start)) : undefined}
                sx={{
                  fontVariantNumeric: 'tabular-nums', height: 22, flexShrink: 0, fontWeight: 600, cursor: canSeek ? 'pointer' : 'default',
                }}
              />
              <Typography
                variant="body2"
                onClick={canSeek ? () => onSeek(Number(s.start)) : undefined}
                sx={{
                  flex: 1, lineHeight: 1.5, cursor: canSeek ? 'pointer' : 'default', fontWeight: active ? 600 : 400,
                }}
              >
                {String(s.text || '').trim()}
              </Typography>
              <Tooltip title="Copiar “[mm:ss] fala”">
                <IconButton
                  size="small"
                  className="seg-copy"
                  onClick={() => onCopySeg(`[${fmt(s.start)}] ${String(s.text || '').trim()}`)}
                  sx={{ opacity: { xs: 1, md: 0.25 }, transition: 'opacity .12s ease', flexShrink: 0 }}
                >
                  <ContentCopyIcon sx={{ fontSize: 15 }} />
                </IconButton>
              </Tooltip>
            </Box>
          );
        })}
        {!rows.length ? (
          <Typography variant="body2" color="textSecondary" sx={{ p: 2, textAlign: 'center' }}>Nada encontrado.</Typography>
        ) : null}
      </Box>
    </Box>
  );
}

TimecodedTranscript.propTypes = {
  segments: PropTypes.arrayOf(PropTypes.object),
  onCopySeg: PropTypes.func.isRequired,
  current: PropTypes.number,
  onSeek: PropTypes.func,
  playing: PropTypes.bool,
};
TimecodedTranscript.defaultProps = {
  segments: [], current: 0, onSeek: null, playing: false,
};

function TranscriptDetail() {
  const { id } = useParams();
  const history = useHistory();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState(0);
  const [tcView, setTcView] = useState('timecode'); // 'timecode' | 'texto'
  const [editSummary, setEditSummary] = useState(false);
  const [form, setForm] = useState({
    speaker: '', summary: '', transcript: '', published: false, analysisInstructionsOverride: '',
  });
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioErr, setAudioErr] = useState(false);
  const [exportAnchor, setExportAnchor] = useState(null);
  const audioRef = useRef(null);

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });
  const setField = (patch) => setForm((f) => ({ ...f, ...patch }));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const t = await fetchTranscriptById(id);
      setData(t);
      setForm({
        speaker: t.speaker || '',
        summary: t.summary || '',
        transcript: t.transcript || '',
        published: !!t.published,
        analysisInstructionsOverride: t.video ? (t.video.analysisInstructionsOverride || '') : '',
      });
      setEditSummary(!(t.summary && t.summary.trim()));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const video = data && data.video;
  const videoId = video ? video.id : null;
  const videoTitle = video ? video.title : 'Transcrição';
  const channelName = video && video.channel ? video.channel.channelName : null;
  const segments = (data && Array.isArray(data.segments)) ? data.segments : [];
  const wordsReady = !!(data && Array.isArray(data.words) && data.words.length);
  const durationSeconds = (video && video.durationSeconds)
    || (segments.length ? segments[segments.length - 1].end : 0);
  const keywords = (data && Array.isArray(data.seoKeywords)) ? data.seoKeywords : [];
  const canClip = data && (data.status === 'done' || (form.transcript && form.transcript.trim().length > 0));

  const hasAudio = !!(video && video.audioPath) && !audioErr;

  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); notify('Copiado.'); } catch (e) { notify('Não foi possível copiar.', 'error'); }
  };
  const copyAllTimecoded = () => copyText(segments.map((s) => `[${fmt(s.start)}] ${String(s.text || '').trim()}`).join('\n'));

  const seek = (t) => { const a = audioRef.current; if (a) { a.currentTime = t; setCurrent(t); } };
  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) { a.play(); setPlaying(true); } else { a.pause(); setPlaying(false); }
  };

  const doExport = (format) => {
    setExportAnchor(null);
    downloadTranscriptExport(id, format).catch((err) => notify(err.message, 'error'));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateTranscript(id, {
        transcript: form.transcript,
        summary: form.summary,
        speaker: form.speaker,
        published: form.published,
      });
      if (videoId) await updateVideoAnalysisInstructions(videoId, form.analysisInstructionsOverride);
      notify('Transcrição salva.', 'success');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      if (videoId) await updateVideoAnalysisInstructions(videoId, form.analysisInstructionsOverride);
      const updated = await regenerateSummary(id);
      setField({ summary: updated.summary || '', speaker: updated.speaker || form.speaker });
      setEditSummary(false);
      notify('Resumo regenerado.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setRegenerating(false);
    }
  };

  if (loading) {
    return (
      <Stack alignItems="center" justifyContent="center" spacing={1.5} sx={{ py: 10 }}>
        <CircularProgress />
        <Typography variant="body2" color="textSecondary">Carregando transcrição…</Typography>
      </Stack>
    );
  }

  const metaChips = (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2.5, flexWrap: 'wrap', gap: 1 }}>
      {data ? statusChip(data.status, data.progressPercent) : null}
      {channelName ? <Chip size="small" variant="outlined" label={channelName} /> : null}
      {durationSeconds ? <Chip size="small" variant="outlined" icon={<ScheduleIcon sx={{ fontSize: 15 }} />} label={fmt(durationSeconds)} /> : null}
      {segments.length ? <Chip size="small" variant="outlined" label={`${segments.length} trechos`} /> : null}
      {wordsReady ? <Chip size="small" color="primary" variant="outlined" label="timecode por palavra" /> : null}
      {form.published ? <Chip size="small" color="success" variant="outlined" label="Publicada" /> : null}
    </Stack>
  );

  return (
    <div>
      <Helmet><title>{`Ressoa — ${videoTitle}`}</title></Helmet>

      {/* Cabeçalho */}
      <PageHero
        icon={<SubtitlesIcon />}
        title={videoTitle}
        subtitle="Resumo, transcrição com timecode e exportações."
        grad={SECTION.biblioteca.grad}
        onBack={() => history.push('/app/videos')}
      />
      {metaChips}

      <Grid container spacing={2.5}>
        {/* Coluna principal: abas */}
        <Grid item xs={12} md={8}>
          <Paper elevation={0} sx={{
            borderRadius: 3, border: '1px solid', borderColor: 'divider', overflow: 'hidden',
          }}
          >
            <Tabs
              value={tab}
              onChange={(e, v) => setTab(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{
                borderBottom: 1, borderColor: 'divider', px: 1, minHeight: 52
              }}
            >
              <Tab icon={<ArticleIcon fontSize="small" />} iconPosition="start" label="Resumo" sx={{ minHeight: 52 }} />
              <Tab icon={<SubtitlesIcon fontSize="small" />} iconPosition="start" label="Transcrição" sx={{ minHeight: 52 }} />
              <Tab icon={<TuneIcon fontSize="small" />} iconPosition="start" label="Ajustes" sx={{ minHeight: 52 }} />
            </Tabs>

            <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
              {/* Aba: Resumo */}
              {tab === 0 ? (
                <Box>
                  <Stack direction="row" alignItems="center" sx={{ mb: 1.5 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, flex: 1 }}>Resumo</Typography>
                    <Button
                      size="small"
                      startIcon={editSummary ? <VisibilityIcon /> : <EditIcon />}
                      onClick={() => setEditSummary((v) => !v)}
                    >
                      {editSummary ? 'Pré-visualizar' : 'Editar'}
                    </Button>
                  </Stack>
                  {editSummary ? (
                    <TextField
                      label="Resumo (HTML)"
                      value={form.summary}
                      onChange={(e) => setField({ summary: e.target.value })}
                      fullWidth
                      multiline
                      minRows={12}
                    />
                  ) : form.summary && form.summary.trim() ? (
                    <Box
                      sx={{
                        '& p': { my: 1.25, lineHeight: 1.7 },
                        '& h3': { mt: 2, mb: 1, fontWeight: 700 },
                        '& blockquote': {
                          my: 1.5, pl: 2, borderLeft: '3px solid', borderColor: 'primary.main', color: 'text.secondary', fontStyle: 'italic',
                        },
                        '& strong': { fontWeight: 700 },
                        maxWidth: '68ch',
                      }}
                      // eslint-disable-next-line react/no-danger
                      dangerouslySetInnerHTML={{ __html: form.summary }}
                    />
                  ) : (
                    <Alert severity="info">
                      Ainda não há resumo. Clique em “Regenerar resumo (IA)” para gerar a partir da transcrição.
                    </Alert>
                  )}
                </Box>
              ) : null}

              {/* Aba: Transcrição */}
              {tab === 1 ? (
                <Box>
                  {/* Player de áudio: clicar num trecho pula aqui; a fala atual fica em destaque */}
                  {hasAudio && durationSeconds ? (
                    <Box sx={{
                      display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, p: 1, pl: 0.5, borderRadius: 2, bgcolor: 'action.hover',
                    }}
                    >
                      <audio
                        ref={audioRef}
                        src={videoAudioUrl(videoId)}
                        preload="metadata"
                        onTimeUpdate={() => { const a = audioRef.current; if (a) setCurrent(a.currentTime); }}
                        onPlay={() => setPlaying(true)}
                        onPause={() => setPlaying(false)}
                        onEnded={() => setPlaying(false)}
                        onError={() => setAudioErr(true)}
                        style={{ display: 'none' }}
                      />
                      <IconButton color="primary" onClick={togglePlay}>{playing ? <PauseIcon /> : <PlayArrowIcon />}</IconButton>
                      <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmt(current)}</Typography>
                      <Slider
                        size="small"
                        value={Math.min(current, durationSeconds)}
                        max={durationSeconds}
                        onChange={(e, v) => seek(v)}
                        sx={{ mx: 1 }}
                      />
                      <Typography variant="caption" color="textSecondary" sx={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{fmt(durationSeconds)}</Typography>
                    </Box>
                  ) : null}

                  <Stack direction="row" alignItems="center" sx={{ mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
                    <ToggleButtonGroup
                      size="small"
                      exclusive
                      value={tcView}
                      onChange={(e, v) => v && setTcView(v)}
                    >
                      <ToggleButton value="timecode">Com timecode</ToggleButton>
                      <ToggleButton value="texto">Texto corrido</ToggleButton>
                    </ToggleButtonGroup>
                    <Box sx={{ flex: 1 }} />
                    {tcView === 'timecode' && segments.length ? (
                      <Button size="small" startIcon={<ContentCopyIcon />} onClick={copyAllTimecoded}>Copiar tudo</Button>
                    ) : null}
                  </Stack>
                  {tcView === 'timecode' ? (
                    <TimecodedTranscript
                      segments={segments}
                      onCopySeg={copyText}
                      current={current}
                      onSeek={hasAudio ? seek : null}
                      playing={playing}
                    />
                  ) : (
                    <TextField
                      label="Texto transcrito"
                      value={form.transcript}
                      onChange={(e) => setField({ transcript: e.target.value })}
                      fullWidth
                      multiline
                      minRows={16}
                    />
                  )}
                </Box>
              ) : null}

              {/* Aba: Ajustes */}
              {tab === 2 ? (
                <Stack spacing={2.5}>
                  <TextField
                    label="Orador"
                    value={form.speaker}
                    onChange={(e) => setField({ speaker: e.target.value })}
                    fullWidth
                    size="small"
                  />
                  <TextField
                    label="Instruções de análise (só este vídeo)"
                    helperText="Sobrescreve o padrão do contrato ao regenerar o resumo. Em branco = usa o padrão."
                    value={form.analysisInstructionsOverride}
                    onChange={(e) => setField({ analysisInstructionsOverride: e.target.value })}
                    fullWidth
                    multiline
                    minRows={2}
                    size="small"
                    disabled={!videoId}
                  />
                  {keywords.length ? (
                    <Box>
                      <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 700 }}>Palavras-chave (SEO)</Typography>
                      <Box sx={{
                        display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5,
                      }}
                      >
                        {keywords.map((k) => <Chip key={k} size="small" variant="outlined" label={k} />)}
                      </Box>
                    </Box>
                  ) : null}
                  <FormControlLabel
                    control={<Switch checked={form.published} onChange={(e) => setField({ published: e.target.checked })} />}
                    label="Publicada"
                  />
                </Stack>
              ) : null}
            </Box>
          </Paper>
        </Grid>

        {/* Coluna lateral: ações (sticky) */}
        <Grid item xs={12} md={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2.5, borderRadius: 3, border: '1px solid', borderColor: 'divider', position: { md: 'sticky' }, top: { md: 88 },
            }}
          >
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>Ações</Typography>
            <Stack spacing={1.5}>
              <Button
                variant="contained"
                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />}
                onClick={handleSave}
                disabled={saving}
                fullWidth
              >
                {saving ? 'Salvando…' : 'Salvar'}
              </Button>
              <Button
                variant="outlined"
                startIcon={regenerating ? <CircularProgress size={16} /> : <AutoAwesomeIcon />}
                onClick={handleRegenerate}
                disabled={regenerating || !form.transcript}
                fullWidth
              >
                {regenerating ? 'Regenerando…' : 'Regenerar resumo (IA)'}
              </Button>
              <Button
                variant="outlined"
                startIcon={<AutoAwesomeIcon />}
                onClick={() => history.push(`/app/videos/${videoId}/analise`)}
                disabled={!videoId}
                fullWidth
              >
                Análise (capítulos, ganchos, emoções)
              </Button>
              <Button
                variant="contained"
                color="secondary"
                startIcon={<ContentCutIcon />}
                onClick={() => history.push(`/app/videos/${videoId}/recortes`)}
                disabled={!canClip || !videoId}
                fullWidth
              >
                Recortes / Reels
              </Button>
              <Button
                variant="outlined"
                startIcon={<DownloadIcon />}
                onClick={(e) => setExportAnchor(e.currentTarget)}
                disabled={!(segments.length || (form.transcript && form.transcript.trim()))}
                fullWidth
              >
                Exportar transcrição
              </Button>
              <Menu anchorEl={exportAnchor} open={!!exportAnchor} onClose={() => setExportAnchor(null)}>
                <MenuItem onClick={() => doExport('srt')} disabled={!segments.length}>Legenda SRT (.srt)</MenuItem>
                <MenuItem onClick={() => doExport('vtt')} disabled={!segments.length}>Legenda WebVTT (.vtt)</MenuItem>
                <MenuItem onClick={() => doExport('txt-tc')} disabled={!segments.length}>Texto com timecode (.txt)</MenuItem>
                <MenuItem onClick={() => doExport('txt')}>Texto simples (.txt)</MenuItem>
              </Menu>
            </Stack>
            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 2 }}>
              Lembre de salvar após editar o texto, o orador ou a publicação.
            </Typography>
          </Paper>
        </Grid>
      </Grid>

      <Snackbar
        open={snack.open}
        autoHideDuration={4000}
        onClose={() => setSnack((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert severity={snack.severity} onClose={() => setSnack((s) => ({ ...s, open: false }))} variant="filled">
          {snack.msg}
        </Alert>
      </Snackbar>
    </div>
  );
}

export default TranscriptDetail;
