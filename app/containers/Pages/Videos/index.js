import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/Replay';
import DeleteIcon from '@mui/icons-material/Delete';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import MovieIcon from '@mui/icons-material/Movie';
import VideocamIcon from '@mui/icons-material/Videocam';
import {
  PageHero, EmptyState, SECTION,
} from 'dan-components/ui/PageKit';
import {
  fetchChannelVideos, toggleVideoIgnored, transcribeVideoNow, reactivateFailedTranscript, deleteVideo,
} from '../../../utils/youtubeClient';

function formatDuration(sec) {
  if (!sec) return null;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Chip de status da transcrição.
function statusChip(t) {
  if (!t) return <Chip size="small" label="Sem transcrição" variant="outlined" />;
  switch (t.status) {
    case 'processing':
      return <Chip size="small" color="info" label={`Processando ${Math.round(Number(t.progressPercent) || 0)}%`} />;
    case 'done':
      return <Chip size="small" color="success" label="Transcrita" />;
    case 'failed':
      return <Chip size="small" color="error" label="Falhou" />;
    case 'needs_audio_transcription':
      return <Chip size="small" color="warning" label="Aguardando áudio" />;
    default:
      return <Chip size="small" label="Pendente" variant="outlined" />;
  }
}

function Videos() {
  const { channelId } = useParams();
  const history = useHistory();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [search, setSearch] = useState('');
  const [includeIgnored, setIncludeIgnored] = useState(false);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchChannelVideos(channelId, { search, includeIgnored });
      setVideos(data.items || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [channelId, search, includeIgnored]);

  useEffect(() => { load(); }, [load]);

  // Auto-atualiza enquanto houver transcrição em processamento.
  useEffect(() => {
    const anyProcessing = videos.some((v) => v.transcript && v.transcript.status === 'processing');
    if (!anyProcessing) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [videos, load]);

  const withBusy = async (id, fn, okMsg) => {
    setBusyId(id);
    try {
      await fn();
      if (okMsg) notify(okMsg, 'success');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (v) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remover o vídeo "${v.title}"?`)) return;
    withBusy(v.id, () => deleteVideo(v.id), 'Vídeo removido.');
  };

  // Ação principal contextual de cada card.
  const primaryAction = (v) => {
    const t = v.transcript;
    const busy = busyId === v.id;
    if (t && t.status === 'processing') {
      return (
        <Button size="small" variant="outlined" disabled fullWidth startIcon={<CircularProgress size={14} />}>
          {`Processando ${Math.round(Number(t.progressPercent) || 0)}%`}
        </Button>
      );
    }
    if (t && (t.status === 'done' || t.hasText)) {
      return (
        <Button size="small" variant="contained" color="secondary" fullWidth startIcon={<ContentCutIcon />} onClick={() => history.push(`/app/videos/${v.id}/recortes`)}>
          Recortes / Reels
        </Button>
      );
    }
    if (t && t.status === 'failed') {
      return (
        <Button size="small" variant="outlined" color="warning" fullWidth disabled={busy} startIcon={<ReplayIcon />} onClick={() => withBusy(v.id, () => reactivateFailedTranscript(v.id), 'Transcrição reativada.')}>
          Reativar
        </Button>
      );
    }
    return (
      <Tooltip title={v.audioReady ? '' : 'Anexe o áudio (helper) antes de transcrever'}>
        <span style={{ width: '100%' }}>
          <Button size="small" variant="contained" fullWidth disabled={!v.audioReady || busy} startIcon={<PlayArrowIcon />} onClick={() => withBusy(v.id, () => transcribeVideoNow(v.id), 'Transcrição iniciada.')}>
            Transcrever
          </Button>
        </span>
      </Tooltip>
    );
  };

  const duration = (v) => formatDuration(v.durationSeconds);

  return (
    <div>
      <Helmet><title>Ressoa — Vídeos</title></Helmet>

      {/* Cabeçalho */}
      <PageHero
        icon={<VideocamIcon />}
        grad={SECTION.biblioteca.grad}
        title="Vídeos"
        subtitle="Transcreva um vídeo e gere os recortes verticais para Reels."
        onBack={() => history.push('/app/canais')}
        stats={!loading && videos.length ? [
          { icon: <VideocamIcon fontSize="small" />, value: videos.length, label: videos.length === 1 ? 'vídeo' : 'vídeos' },
        ] : null}
      />

      {/* Barra de filtros */}
      <Paper
        elevation={0}
        sx={{
          p: 1.5,
          mb: 3,
          borderRadius: 3,
          border: '1px solid',
          borderColor: 'divider',
          display: 'flex',
          gap: 2,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <TextField
          size="small"
          placeholder="Buscar por título…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
          InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>) }}
          sx={{ minWidth: 240, flex: 1 }}
        />
        <FormControlLabel
          control={<Switch checked={includeIgnored} onChange={(e) => setIncludeIgnored(e.target.checked)} />}
          label="Incluir ignorados"
        />
        <Button startIcon={<RefreshIcon />} onClick={load} disabled={loading}>Atualizar</Button>
      </Paper>

      {loading ? (
        <Grid container spacing={2.5}>
          {Array.from({ length: 8 }).map((_, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <Grid item xs={12} sm={6} md={4} lg={3} key={i}>
              <Paper
                elevation={0}
                sx={{
                  height: '100%',
                  borderRadius: 3,
                  overflow: 'hidden',
                  border: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <Skeleton variant="rectangular" sx={{ aspectRatio: '16 / 9', width: '100%' }} />
                <Box sx={{ p: 2 }}>
                  <Skeleton width="90%" />
                  <Skeleton width="60%" />
                  <Skeleton variant="rounded" height={32} sx={{ mt: 1.5, borderRadius: 2 }} />
                </Box>
              </Paper>
            </Grid>
          ))}
        </Grid>
      ) : videos.length === 0 ? (
        <EmptyState
          icon={<VideocamIcon />}
          color={SECTION.biblioteca.main}
          title="Nenhum vídeo por aqui ainda"
          desc="Sincronize o canal ou envie/importe um vídeo na tela de Fontes para começar a transcrever e gerar recortes."
          action={(
            <Button variant="contained" startIcon={<VideocamIcon />} onClick={() => history.push('/app/canais')}>
              Ir para Fontes
            </Button>
          )}
        />
      ) : (
        <Grid container spacing={2.5}>
          {videos.map((v) => {
            const t = v.transcript;
            const isProcessing = t && t.status === 'processing';
            const dur = duration(v);
            return (
              <Grid item xs={12} sm={6} md={4} lg={3} key={v.id}>
                <Paper
                  elevation={0}
                  sx={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    borderRadius: 3,
                    overflow: 'hidden',
                    border: '1px solid',
                    borderColor: 'divider',
                    opacity: v.ignored ? 0.55 : 1,
                    transition: 'transform .18s ease, box-shadow .18s ease',
                    '&:hover': { transform: 'translateY(-3px)', boxShadow: '0 10px 24px rgba(0,0,0,.10)' },
                  }}
                >
                  {/* Thumbnail 16:9 */}
                  <Box sx={{
                    position: 'relative',
                    aspectRatio: '16 / 9',
                    bgcolor: 'grey.100',
                    backgroundImage: 'linear-gradient(135deg,#e3f2fd,#ede7f6)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  >
                    {v.thumbnailUrl ? (
                      <Box
                        component="img"
                        src={v.thumbnailUrl}
                        alt={v.title}
                        sx={{
                          position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
                        }}
                      />
                    ) : (
                      <MovieIcon sx={{ fontSize: 42, color: 'rgba(0,0,0,.25)' }} />
                    )}
                    {dur ? (
                      <Chip
                        size="small"
                        label={dur}
                        sx={{
                          position: 'absolute',
                          bottom: 8,
                          right: 8,
                          height: 22,
                          bgcolor: 'rgba(0,0,0,.72)',
                          color: '#fff',
                          fontWeight: 600,
                          fontSize: 12,
                        }}
                      />
                    ) : null}
                    {isProcessing ? (
                      <LinearProgress
                        variant="determinate"
                        value={Math.round(Number(t.progressPercent) || 0)}
                        sx={{
                          position: 'absolute', left: 0, right: 0, bottom: 0, height: 4
                        }}
                      />
                    ) : null}
                  </Box>

                  {/* Corpo */}
                  <Box sx={{
                    p: 2, display: 'flex', flexDirection: 'column', gap: 1, flex: 1
                  }}>
                    <Typography
                      variant="subtitle2"
                      title={v.title}
                      sx={{
                        fontWeight: 600,
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        minHeight: 38,
                      }}
                    >
                      {v.title}
                    </Typography>

                    <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                      {statusChip(t)}
                      {v.audioReady
                        ? <Chip size="small" color="success" variant="outlined" label="Áudio pronto" />
                        : <Chip size="small" variant="outlined" label="Sem áudio" />}
                    </Stack>

                    <Box sx={{ flex: 1 }} />

                    {/* Ações */}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Box sx={{ flex: 1 }}>{primaryAction(v)}</Box>
                      {v.transcript && (v.transcript.status === 'done' || v.transcript.hasText) ? (
                        <Tooltip title="Produção automática (IA): gera recortes completos deste vídeo">
                          <span>
                            <IconButton size="small" color="secondary" onClick={() => history.push(`/app/videos/${v.id}/recortes?auto=1`)}>
                              <AutoFixHighIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      ) : null}
                      <Tooltip title={v.ignored ? 'Reincluir' : 'Ignorar'}>
                        <span>
                          <IconButton size="small" disabled={busyId === v.id} onClick={() => withBusy(v.id, () => toggleVideoIgnored(v.id, !v.ignored))}>
                            {v.ignored ? <VisibilityIcon fontSize="small" /> : <VisibilityOffIcon fontSize="small" />}
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title="Remover vídeo">
                        <span>
                          <IconButton size="small" color="error" disabled={busyId === v.id || isProcessing} onClick={() => handleDelete(v)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Box>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      )}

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

export default Videos;
