import React, {
  useState, useEffect, useRef, useCallback,
} from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import PropTypes from 'prop-types';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SaveIcon from '@mui/icons-material/Save';
import CheckIcon from '@mui/icons-material/Check';
import MovieCreationIcon from '@mui/icons-material/MovieCreation';
import DownloadIcon from '@mui/icons-material/Download';
import DescriptionIcon from '@mui/icons-material/Description';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import BrushIcon from '@mui/icons-material/Brush';
import SmartDisplayIcon from '@mui/icons-material/SmartDisplay';
import ImageIcon from '@mui/icons-material/Image';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import DashboardCustomizeIcon from '@mui/icons-material/DashboardCustomize';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import LoginIcon from '@mui/icons-material/Login';
import LogoutIcon from '@mui/icons-material/Logout';
import {
  fetchClip, clipSourceVideoUrl, fetchClipWaveform, updateClip, duplicateClip,
  approveClip, renderClip, cancelRenderClip, downloadClipFile, downloadClipSrt, setClipStyle,
} from '../../../utils/youtubeClient';
import ClipStylePanel, { mergeStyle } from './ClipStylePanel';
import ClipTimeline from './ClipTimeline';
import ClipPreview from './ClipPreview';
import ClipTranscriptPanel from './ClipTranscriptPanel';
import ClipCoverPanel from './ClipCoverPanel';
import ClipDynamicEditPanel from './ClipDynamicEditPanel';
import ClipEmphasisPanel from './ClipEmphasisPanel';
import ClipMotionPanel from './ClipMotionPanel';
import ClipStudio from './ClipStudio';

function fmt(t) {
  const s = Math.max(0, Math.round(Number(t) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const CLIP_STATUS = {
  suggested: { label: 'Sugerido', color: 'default' },
  approved: { label: 'Aprovado', color: 'success' },
  rendering: { label: 'Renderizando', color: 'info' },
  rendered: { label: 'Pronto', color: 'primary' },
  publishing: { label: 'Publicando', color: 'info' },
  published: { label: 'Publicado', color: 'success' },
  discarded: { label: 'Descartado', color: 'default' },
  failed: { label: 'Falhou', color: 'error' },
};

// Card de agrupamento (usado na coluna da direita) com cabeçalho: ícone tonal + título.
function Card({
  title, subtitle, icon, children,
}) {
  return (
    <Paper elevation={0} sx={{
      p: { xs: 2, sm: 2.5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider',
    }}
    >
      {title ? (
        <Stack direction="row" alignItems="center" spacing={1.25} sx={{ mb: 1.75 }}>
          {icon ? (
            <Box sx={{
              width: 32, height: 32, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'action.hover', color: 'primary.main', flexShrink: 0,
            }}
            >
              {icon}
            </Box>
          ) : null}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>{title}</Typography>
            {subtitle ? <Typography variant="caption" color="textSecondary">{subtitle}</Typography> : null}
          </Box>
        </Stack>
      ) : null}
      {children}
    </Paper>
  );
}
Card.propTypes = {
  title: PropTypes.string,
  subtitle: PropTypes.string,
  icon: PropTypes.node,
  children: PropTypes.node.isRequired,
};
Card.defaultProps = {
  title: null, subtitle: null, icon: null,
};

// Painel de aba: mantém os filhos MONTADOS (display none) para preservar o <video>/refs
// e o estado entre as abas — trocar de aba não recarrega nada.
function TabPanel({ active, children }) {
  return <Box role="tabpanel" sx={{ display: active ? 'block' : 'none' }}>{children}</Box>;
}
TabPanel.propTypes = { active: PropTypes.bool.isRequired, children: PropTypes.node.isRequired };

function ClipEditor() {
  const { clipId } = useParams();
  const history = useHistory();
  const videoRef = useRef(null);

  const [clip, setClip] = useState(null);
  const [plan, setPlan] = useState(mergeStyle(null));
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [caption, setCaption] = useState('');
  const [current, setCurrent] = useState(0);
  const [videoDur, setVideoDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [waveform, setWaveform] = useState(null);
  const [view, setView] = useState(null); // janela visível da timeline (zoom); null = tudo
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0); // bump p/ regenerar a prévia (ex.: edição dinâmica salva)
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });
  const hasSource = clip && clip.video && clip.video.hasSource;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const c = await fetchClip(clipId);
      setClip(c);
      setPlan(mergeStyle(c.stylePlan));
      setStart(Number(c.startSeconds) || 0);
      setEnd(Number(c.endSeconds) || 0);
      setCaption(c.caption || '');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [clipId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetchClipWaveform(clipId).then((d) => setWaveform(d.image)).catch(() => { /* opcional */ });
  }, [clipId]);

  // Enquanto renderiza, acompanha o progresso e detecta o fim (sem recarregar a página
  // toda — atualiza só o clip, preservando as edições em andamento).
  const status = clip && clip.status;
  useEffect(() => {
    if (status !== 'rendering') return undefined;
    const timer = setInterval(() => {
      fetchClip(clipId).then((c) => setClip((prev) => (prev ? {
        ...prev, status: c.status, renderProgress: c.renderProgress, errorMessage: c.errorMessage,
      } : c))).catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [status, clipId]);

  const dur = videoDur || (clip && clip.video && clip.video.durationSeconds) || end || 1;

  // ── Zoom / navegação da timeline ──
  const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const viewStart = view ? view.start : 0;
  const viewEnd = view ? view.end : dur;
  const fitToClip = (s = start, e = end, total = dur) => {
    const len = Math.max(1, e - s);
    const pad = Math.max(2, len * 0.6);
    const ns = Math.max(0, s - pad);
    const ne = Math.min(total, e + pad);
    if (ne - ns >= total - 0.01) setView(null); else setView({ start: ns, end: ne });
  };
  const zoomBy = (factor) => {
    const span = clampN((viewEnd - viewStart) * factor, 1, dur);
    const center = clampN(current || (viewStart + viewEnd) / 2, viewStart, viewEnd);
    let s = center - span / 2;
    let e = center + span / 2;
    if (s < 0) { s = 0; e = span; }
    if (e > dur) { e = dur; s = dur - span; }
    if (e - s >= dur - 0.01) setView(null); else setView({ start: s, end: e });
  };
  const showAll = () => setView(null);

  const onLoadedMeta = () => {
    const v = videoRef.current;
    if (!v) return;
    const d = v.duration || 0;
    setVideoDur(d);
    v.currentTime = start;
    if (d > 0 && (end - start) < d * 0.25) fitToClip(start, end, d);
  };
  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrent(v.currentTime);
    if (v.currentTime >= end) { v.pause(); v.currentTime = start; setPlaying(false); }
  };
  const seek = (t) => { const v = videoRef.current; if (v) { v.currentTime = t; setCurrent(t); } };
  // Clicar numa fala da transcrição: pula o player E abre a aba "Corte" (onde o vídeo aparece).
  const seekFromTranscript = (t) => { seek(t); setTab(0); };
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < start || v.currentTime >= end) v.currentTime = start;
      v.play(); setPlaying(true);
    } else { v.pause(); setPlaying(false); }
  };
  const onTrim = ({ start: s, end: e }) => { setStart(s); setEnd(e); };
  const setStartHere = () => setStart(clampN(current, 0, end - 0.5));
  const setEndHere = () => setEnd(clampN(current, start + 0.5, dur));
  const setStartFromSec = (sec) => setStart(clampN(Number(sec), 0, Math.max(0, end - 0.5)));
  const setEndFromSec = (sec) => setEnd(clampN(Number(sec), start + 0.5, dur));

  const saveAll = async () => {
    setSaving(true);
    try {
      await updateClip(clipId, { startSeconds: Number(start), endSeconds: Number(end), caption });
      await setClipStyle(clipId, plan);
      notify('Recorte salvo (corte + legenda + estilo).');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const withBusy = async (fn, msg) => {
    setBusy(true);
    try { await fn(); if (msg) notify(msg); await load(); } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };
  const handleDuplicate = () => withBusy(async () => {
    const copy = await duplicateClip(clipId);
    notify('Recorte duplicado.');
    history.push(`/app/recortes/${copy.id}/editor`);
  });
  const handleDownload = () => downloadClipFile(clipId, `${(clip.title || 'reel').replace(/[^\w-]+/g, '_') || 'reel'}.mp4`)
    .catch((err) => notify(err.message, 'error'));
  const handleDownloadSrt = () => downloadClipSrt(clipId, `${(clip.title || 'recorte').replace(/[^\w-]+/g, '_') || 'recorte'}.srt`)
    .catch((err) => notify(err.message, 'error'));

  const enhanceAudio = !!(plan.audio && plan.audio.enhance);
  const toggleAudio = () => setPlan((p) => ({ ...p, audio: { ...p.audio, enhance: !(p.audio && p.audio.enhance) } }));

  const statusCfg = clip ? (CLIP_STATUS[clip.status] || { label: clip.status, color: 'default' }) : null;

  return (
    <div>
      <Helmet><title>Ressoa — Editor do recorte</title></Helmet>

      {/* Header */}
      <Box sx={{ mb: 2.5 }}>
        <Button startIcon={<ArrowBackIcon />} onClick={() => history.goBack()} sx={{ mb: 1, ml: -1 }}>Voltar</Button>
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <ContentCutIcon color="primary" />
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Editor do recorte</Typography>
          {statusCfg ? (
            <Chip
              size="small"
              color={statusCfg.color}
              variant={statusCfg.color === 'default' ? 'outlined' : 'filled'}
              label={clip.status === 'rendering' ? `Renderizando ${Math.round(Number(clip.renderProgress) || 0)}%` : statusCfg.label}
            />
          ) : null}
          {clip && Number(end) > Number(start) ? (
            <Chip size="small" variant="outlined" icon={<ContentCutIcon sx={{ fontSize: 15 }} />} label={fmt(end - start)} />
          ) : null}
        </Stack>
        {clip && clip.title ? (
          <Typography color="textSecondary" sx={{ mt: 0.5 }} noWrap title={clip.title}>{clip.title}</Typography>
        ) : null}
      </Box>

      {clip && clip.status === 'rendering' ? (
        <Paper elevation={0} sx={{
          p: 1.75, mb: 2.5, borderRadius: 3, border: '1px solid', borderColor: 'divider',
        }}
        >
          <Stack direction="row" alignItems="center" spacing={2}>
            <MovieCreationIcon color="info" />
            <Box sx={{ flex: 1 }}>
              <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>Renderizando o Reels…</Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{`${Math.round(Number(clip.renderProgress) || 0)}%`}</Typography>
              </Stack>
              <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, Number(clip.renderProgress) || 0))} sx={{ height: 8, borderRadius: 1 }} />
            </Box>
            <Button size="small" color="warning" startIcon={<StopCircleIcon />} onClick={() => withBusy(() => cancelRenderClip(clipId), 'Render cancelado.')} disabled={busy}>Cancelar</Button>
          </Stack>
        </Paper>
      ) : null}
      {clip && clip.status === 'failed' && clip.errorMessage ? (
        <Alert severity="error" sx={{ mb: 2 }}>{`Render falhou: ${clip.errorMessage}`}</Alert>
      ) : null}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}><CircularProgress /></Box>
      ) : !clip ? (
        <Typography color="error">Recorte não encontrado.</Typography>
      ) : (
        <Grid container spacing={2}>
          {/* ---- Workspace com abas (esquerda) ---- */}
          <Grid item xs={12} md={7} lg={8}>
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
                <Tab icon={<ContentCutIcon fontSize="small" />} iconPosition="start" label="Corte" sx={{ minHeight: 52 }} />
                <Tab icon={<SubtitlesIcon fontSize="small" />} iconPosition="start" label="Transcrição" sx={{ minHeight: 52 }} />
                <Tab icon={<BrushIcon fontSize="small" />} iconPosition="start" label="Estilo & legenda" sx={{ minHeight: 52 }} />
                <Tab icon={<ImageIcon fontSize="small" />} iconPosition="start" label="Capa" sx={{ minHeight: 52 }} />
                <Tab icon={<AutoFixHighIcon fontSize="small" />} iconPosition="start" label="Edição (IA)" sx={{ minHeight: 52 }} />
                <Tab icon={<TextFieldsIcon fontSize="small" />} iconPosition="start" label="Destaques" sx={{ minHeight: 52 }} />
                <Tab icon={<MovieFilterIcon fontSize="small" />} iconPosition="start" label="Motion" sx={{ minHeight: 52 }} />
                <Tab icon={<DashboardCustomizeIcon fontSize="small" />} iconPosition="start" label="Studio" sx={{ minHeight: 52 }} />
              </Tabs>

              <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
                {/* Aba: Corte */}
                <TabPanel active={tab === 0}>
                  {!hasSource ? (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                      Este vídeo não tem o arquivo completo no servidor — a linha do tempo e a prévia em vídeo ficam
                      indisponíveis. Envie o vídeo (Canais → Enviar vídeo) para editar aqui. Você ainda pode ajustar
                      tempos e estilo manualmente.
                    </Alert>
                  ) : null}
                  {hasSource ? (
                    <>
                      <video
                        ref={videoRef}
                        src={clipSourceVideoUrl(clipId)}
                        onLoadedMetadata={onLoadedMeta}
                        onTimeUpdate={onTimeUpdate}
                        style={{
                          width: '100%', maxHeight: 380, background: '#000', borderRadius: 8, display: 'block',
                        }}
                      />
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ my: 1 }}>
                        <IconButton color="primary" onClick={togglePlay}>{playing ? <PauseIcon /> : <PlayArrowIcon />}</IconButton>
                        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{`${fmt(current)} / ${fmt(dur)}`}</Typography>
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
                        <Button size="small" variant="outlined" startIcon={<LoginIcon />} onClick={setStartHere}>Início aqui</Button>
                        <Button size="small" variant="outlined" startIcon={<LogoutIcon />} onClick={setEndHere}>Fim aqui</Button>
                        <Box sx={{ flex: 1 }} />
                        <Tooltip title="Menos zoom"><span><IconButton size="small" onClick={() => zoomBy(2)}><ZoomOutIcon fontSize="small" /></IconButton></span></Tooltip>
                        <Tooltip title="Mais zoom"><span><IconButton size="small" onClick={() => zoomBy(0.5)}><ZoomInIcon fontSize="small" /></IconButton></span></Tooltip>
                        <Button size="small" onClick={() => fitToClip()}>Ajustar ao corte</Button>
                        <Button size="small" onClick={showAll} disabled={!view}>Ver tudo</Button>
                      </Stack>
                      <ClipTimeline durationSeconds={dur} start={start} end={end} current={current} waveform={waveform} onTrim={onTrim} onSeek={seek} viewStart={viewStart} viewEnd={viewEnd} onViewChange={setView} />
                      <Typography variant="caption" color="textSecondary">
                        Pause no frame e use “Início aqui”/“Fim aqui” para cortar sem arrastar. Também dá para arrastar as
                        bordas azuis. Use o zoom e a faixa de baixo para navegar.
                      </Typography>
                    </>
                  ) : null}
                  <Stack direction="row" spacing={2} alignItems="center" sx={{
                    mt: 2, p: 1.5, borderRadius: 2, bgcolor: 'action.hover', flexWrap: 'wrap',
                  }}
                  >
                    <TextField label="Início (s)" type="number" size="small" value={Number(start).toFixed(2)} onChange={(e) => setStart(Math.max(0, Number(e.target.value)))} sx={{ width: 130 }} />
                    <TextField label="Fim (s)" type="number" size="small" value={Number(end).toFixed(2)} onChange={(e) => setEnd(Math.max(0, Number(e.target.value)))} sx={{ width: 130 }} />
                    <FormControlLabel control={<Switch checked={enhanceAudio} onChange={toggleAudio} />} label="Limpar áudio (ruído + volume)" />
                  </Stack>
                </TabPanel>

                {/* Aba: Transcrição */}
                <TabPanel active={tab === 1}>
                  <ClipTranscriptPanel
                    clipId={clipId}
                    start={Number(start)}
                    end={Number(end)}
                    current={Number(current)}
                    playing={playing}
                    onSeek={seekFromTranscript}
                    onSetStart={setStartFromSec}
                    onSetEnd={setEndFromSec}
                    onNotify={notify}
                  />
                </TabPanel>

                {/* Aba: Estilo & legenda */}
                <TabPanel active={tab === 2}>
                  <ClipStylePanel clip={clip} plan={plan} setPlan={setPlan} notify={notify} windowStart={start} windowEnd={end} />
                </TabPanel>

                {/* Aba: Capa */}
                <TabPanel active={tab === 3}>
                  <ClipCoverPanel clip={clip} plan={plan} notify={notify} />
                </TabPanel>

                {/* Aba: Edição dinâmica (IA) */}
                <TabPanel active={tab === 4}>
                  <ClipDynamicEditPanel
                    clip={clip}
                    notify={notify}
                    onSaved={() => { load(); setPreviewNonce((n) => n + 1); }}
                  />
                </TabPanel>

                {/* Aba: Palavras de destaque (kinetic emphasis) */}
                <TabPanel active={tab === 5}>
                  <ClipEmphasisPanel
                    clip={clip}
                    notify={notify}
                    onSaved={() => { load(); setPreviewNonce((n) => n + 1); }}
                  />
                </TabPanel>

                {/* Aba: Motion graphics (Remotion) */}
                <TabPanel active={tab === 6}>
                  <ClipMotionPanel
                    clip={clip}
                    notify={notify}
                    onSaved={() => { load(); setPreviewNonce((n) => n + 1); }}
                  />
                </TabPanel>

                {/* Aba: Studio (editor unificado) */}
                <TabPanel active={tab === 7}>
                  <ClipStudio
                    clip={clip}
                    plan={plan}
                    setPlan={setPlan}
                    notify={notify}
                    windowStart={Number(start)}
                    windowEnd={Number(end)}
                    onSaved={() => { load(); setPreviewNonce((n) => n + 1); }}
                  />
                </TabPanel>
              </Box>
            </Paper>
          </Grid>

          {/* ---- Coluna fixa: prévia + resumo/legenda ---- */}
          <Grid item xs={12} md={5} lg={4}>
            <Box sx={{
              position: { md: 'sticky' }, top: 16, display: 'flex', flexDirection: 'column', gap: 2,
            }}
            >
              <Card title="Prévia" subtitle="Reels 9:16 ao vivo" icon={<SmartDisplayIcon fontSize="small" />}>
                <ClipPreview clip={clip} plan={plan} windowStart={start} windowEnd={end} refreshKey={previewNonce} />
              </Card>

              <Card title="Legenda do recorte" subtitle="Texto que aparece no Reels" icon={<DescriptionIcon fontSize="small" />}>
                <TextField
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Frase de destaque do trecho…"
                  multiline
                  minRows={2}
                  fullWidth
                  size="small"
                />
                {clip.reason ? (
                  <Box sx={{
                    mt: 1.5, p: 1.25, borderRadius: 2, bgcolor: 'action.hover',
                  }}
                  >
                    <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 700, display: 'block', mb: 0.25 }}>
                      Por que a IA sugeriu este trecho
                    </Typography>
                    <Typography variant="body2" color="textSecondary" sx={{ fontStyle: 'italic' }}>{clip.reason}</Typography>
                  </Box>
                ) : null}
              </Card>
            </Box>
          </Grid>
        </Grid>
      )}

      {/* ---- Barra de ações fixa ---- */}
      {clip && !loading ? (
        <Paper
          elevation={0}
          sx={{
            position: 'sticky',
            bottom: 16,
            zIndex: 3,
            mt: 2,
            p: 1.5,
            borderRadius: 3,
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: '0 8px 28px rgba(0,0,0,.12)',
            backdropFilter: 'blur(6px)',
            bgcolor: 'background.paper',
            display: 'flex',
            gap: 1,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />} onClick={saveAll} disabled={saving || !(end > start)}>
            {saving ? 'Salvando…' : 'Salvar tudo'}
          </Button>
          {clip.status !== 'approved' && clip.status !== 'rendered' && clip.status !== 'rendering' ? (
            <Button variant="outlined" color="success" startIcon={<CheckIcon />} onClick={() => withBusy(() => approveClip(clipId), 'Recorte aprovado.')} disabled={busy}>Aprovar</Button>
          ) : null}
          {['approved', 'rendered', 'failed'].includes(clip.status) ? (
            <Button variant="outlined" startIcon={<MovieCreationIcon />} onClick={() => withBusy(() => renderClip(clipId), 'Render na fila.')} disabled={busy}>
              {clip.status === 'rendered' ? 'Renderizar de novo' : 'Renderizar'}
            </Button>
          ) : null}
          {clip.status === 'rendering' ? (
            <Button variant="outlined" color="warning" startIcon={<StopCircleIcon />} onClick={() => withBusy(() => cancelRenderClip(clipId), 'Render cancelado.')} disabled={busy}>
              Cancelar render
            </Button>
          ) : null}
          {clip.status === 'rendered' ? (
            <Button variant="outlined" startIcon={<DownloadIcon />} onClick={handleDownload}>Baixar</Button>
          ) : null}
          <Box sx={{ flex: 1 }} />
          <Button color="inherit" startIcon={<DescriptionIcon />} onClick={handleDownloadSrt}>Legenda (SRT)</Button>
          <Button color="inherit" startIcon={<ContentCopyIcon />} onClick={handleDuplicate} disabled={busy}>Duplicar</Button>
        </Paper>
      ) : null}

      <Snackbar
        open={snack.open}
        autoHideDuration={5000}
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

export default ClipEditor;
