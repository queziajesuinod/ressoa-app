import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import Grid from '@mui/material/Grid';
import Skeleton from '@mui/material/Skeleton';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import RefreshIcon from '@mui/icons-material/Refresh';
import DownloadIcon from '@mui/icons-material/Download';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import BrushIcon from '@mui/icons-material/Brush';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import VideoLibraryIcon from '@mui/icons-material/VideoLibrary';
import { PageHero, EmptyState, SECTION } from 'dan-components/ui/PageKit';
import {
  fetchAllClips, downloadClipFile, fetchClipBlobUrl, clipCoverUrl,
} from '../../../utils/youtubeClient';

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const CLIP_STATUS = {
  suggested: { label: 'Sugerido', color: 'default' },
  approved: { label: 'Aprovado', color: 'success' },
  rendering: { label: 'Renderizando', color: 'info' },
  rendered: { label: 'Renderizado', color: 'primary' },
  published: { label: 'Publicado', color: 'success' },
  discarded: { label: 'Descartado', color: 'default' },
  failed: { label: 'Falhou', color: 'error' },
};

function Cortes() {
  const history = useHistory();
  const [statusFilter, setStatusFilter] = useState('rendered');
  const [clips, setClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [playUrl, setPlayUrl] = useState(null);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAllClips(statusFilter || undefined);
      setClips(data.items || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (playUrl) URL.revokeObjectURL(playUrl); }, [playUrl]);

  const handleWatch = async (c) => {
    try {
      const url = await fetchClipBlobUrl(c.id);
      setPlayUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDownload = (c) => downloadClipFile(c.id, `${(c.title || 'reel').replace(/[^\w-]+/g, '_') || 'reel'}.mp4`)
    .catch((err) => notify(err.message, 'error'));

  const cortesTint = SECTION.cortes.main;

  return (
    <div>
      <Helmet><title>Ressoa — Cortes</title></Helmet>

      <PageHero
        icon={<ContentCutIcon fontSize="inherit" />}
        title="Cortes"
        subtitle="Seus Reels prontos: assista, baixe ou volte ao editor."
        grad={SECTION.cortes.grad}
        stats={[{ value: clips.length, label: 'cortes' }]}
        actions={(
          <Button
            startIcon={<RefreshIcon />}
            onClick={load}
            disabled={loading}
            variant="outlined"
            sx={{
              color: '#fff',
              borderColor: 'rgba(255,255,255,0.5)',
              '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.12)' },
            }}
          >
            Atualizar
          </Button>
        )}
      />

      {/* Filtros por status */}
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
        <ToggleButtonGroup size="small" exclusive value={statusFilter} onChange={(e, v) => v !== null && setStatusFilter(v)}>
          <ToggleButton value="rendered">Prontos</ToggleButton>
          <ToggleButton value="approved">Aprovados</ToggleButton>
          <ToggleButton value="">Todos</ToggleButton>
        </ToggleButtonGroup>
      </Paper>

      {loading ? (
        <Grid container spacing={2.5}>
          {Array.from({ length: 8 }).map((_, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <Grid item xs={6} sm={4} md={3} lg={2} key={i}>
              <Paper
                elevation={0}
                sx={{
                  borderRadius: 3,
                  overflow: 'hidden',
                  border: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <Skeleton variant="rectangular" sx={{ width: '100%', aspectRatio: '9 / 16' }} />
                <Box sx={{ p: 2 }}>
                  <Skeleton width="80%" />
                  <Skeleton width="55%" />
                  <Skeleton variant="rounded" height={30} sx={{ mt: 1.5 }} />
                </Box>
              </Paper>
            </Grid>
          ))}
        </Grid>
      ) : clips.length === 0 ? (
        <EmptyState
          icon={<MovieFilterIcon fontSize="inherit" />}
          title="Nenhum corte por aqui ainda"
          desc={statusFilter === 'rendered'
            ? 'Gere recortes num vídeo da sua biblioteca e renderize para vê-los prontos aqui.'
            : 'Nenhum recorte neste filtro. Experimente outro status ou crie novos cortes.'}
          color={cortesTint}
          action={(
            <Button
              variant="contained"
              startIcon={<VideoLibraryIcon />}
              onClick={() => history.push('/app/videos')}
              sx={{ bgcolor: cortesTint, '&:hover': { bgcolor: cortesTint } }}
            >
              Ir para a Biblioteca
            </Button>
          )}
        />
      ) : (
        <Grid container spacing={2.5}>
          {clips.map((c) => {
            const cfg = CLIP_STATUS[c.status] || { label: c.status, color: 'default' };
            return (
              <Grid item xs={6} sm={4} md={3} lg={2} key={c.id}>
                <Paper
                  elevation={0}
                  sx={{
                    borderRadius: 3,
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1px solid',
                    borderColor: 'divider',
                    overflow: 'hidden',
                    transition: 'transform .2s ease, box-shadow .2s ease',
                    '&:hover': {
                      transform: 'translateY(-4px)',
                      boxShadow: '0 14px 30px rgba(0,0,0,.14)',
                    },
                    '&:hover .cortes-play': { opacity: 1 },
                  }}
                >
                  {/* Poster 9:16 */}
                  <Box
                    onClick={() => (c.status === 'rendered' ? handleWatch(c) : history.push(`/app/recortes/${c.id}/editor`))}
                    sx={{
                      position: 'relative',
                      aspectRatio: '9 / 16',
                      cursor: 'pointer',
                      background: `linear-gradient(150deg, ${SECTION.cortes.grad[0]} 0%, ${SECTION.cortes.grad[1]} 100%)`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {c.coverPath ? (
                      <Box
                        component="img"
                        src={clipCoverUrl(c.id, c.coverUpdatedAt)}
                        alt={c.title || 'Capa do recorte'}
                        sx={{
                          position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
                        }}
                      />
                    ) : (
                      <MovieFilterIcon sx={{ fontSize: 46, color: 'rgba(255,255,255,.85)' }} />
                    )}
                    {c.status === 'rendered' ? (
                      <Box
                        className="cortes-play"
                        sx={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: 'linear-gradient(180deg, rgba(0,0,0,.05) 0%, rgba(0,0,0,.35) 100%)',
                          opacity: 0,
                          transition: 'opacity .2s ease',
                        }}
                      >
                        <Box sx={{
                          width: 58,
                          height: 58,
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          bgcolor: 'rgba(255,255,255,.92)',
                          boxShadow: '0 6px 18px rgba(0,0,0,.35)',
                        }}
                        >
                          <PlayArrowIcon sx={{ fontSize: 34, color: cortesTint }} />
                        </Box>
                      </Box>
                    ) : null}
                    <Chip
                      size="small"
                      color={cfg.color}
                      label={cfg.label}
                      sx={{
                        position: 'absolute', top: 8, left: 8, fontWeight: 600,
                      }}
                    />
                    <Chip
                      size="small"
                      label={fmt(Number(c.endSeconds) - Number(c.startSeconds))}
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
                  </Box>

                  {/* Corpo */}
                  <Box sx={{
                    p: 2, display: 'flex', flexDirection: 'column', gap: 0.5, flex: 1,
                  }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }} noWrap title={c.title || ''}>{c.title || 'Recorte'}</Typography>
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0 }}>
                      <MovieFilterIcon sx={{ fontSize: 14, color: 'text.disabled', flexShrink: 0 }} />
                      <Typography variant="caption" color="textSecondary" noWrap>
                        {c.video ? c.video.title : '—'}
                      </Typography>
                    </Stack>
                    {c.caption ? (
                      <Typography
                        variant="body2"
                        color="textSecondary"
                        sx={{
                          mt: 0.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}
                      >
                        {c.caption}
                      </Typography>
                    ) : null}
                    <Box sx={{ flex: 1 }} />
                    <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
                      {c.status === 'rendered' ? (
                        <>
                          <Button size="small" variant="contained" startIcon={<DownloadIcon />} onClick={() => handleDownload(c)} sx={{ flex: 1 }}>Baixar</Button>
                          <Tooltip title="Assistir">
                            <IconButton size="small" color="primary" onClick={() => handleWatch(c)}><PlayArrowIcon fontSize="small" /></IconButton>
                          </Tooltip>
                        </>
                      ) : (
                        <Button size="small" variant="outlined" startIcon={<BrushIcon />} onClick={() => history.push(`/app/recortes/${c.id}/editor`)} sx={{ flex: 1 }}>Abrir no editor</Button>
                      )}
                      <Tooltip title="Editar / estilo">
                        <IconButton size="small" onClick={() => history.push(`/app/recortes/${c.id}/editor`)}>
                          <BrushIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      )}

      <Dialog open={!!playUrl} onClose={() => setPlayUrl((old) => { if (old) URL.revokeObjectURL(old); return null; })} maxWidth="xs">
        <DialogContent sx={{ p: 1, bgcolor: '#000' }}>
          {playUrl ? (
            <video src={playUrl} controls autoPlay style={{
              width: 320, maxWidth: '100%', display: 'block', borderRadius: 6,
            }} />
          ) : null}
        </DialogContent>
      </Dialog>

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

export default Cortes;
