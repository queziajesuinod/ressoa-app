import React, {
  useState, useEffect, useCallback,
} from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Chip from '@mui/material/Chip';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckIcon from '@mui/icons-material/Check';
import MovieCreationIcon from '@mui/icons-material/MovieCreation';
import DownloadIcon from '@mui/icons-material/Download';
import DescriptionIcon from '@mui/icons-material/Description';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import {
  fetchClip, updateClip, duplicateClip,
  approveClip, renderClip, cancelRenderClip, downloadClipFile, downloadClipSrt,
} from '../../../utils/youtubeClient';
import { mergeStyle } from './ClipStylePanel';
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

// Editor do recorte — o Studio é a página inteira: palco tocável (preview),
// timeline multipista sempre visível e um trilho de ferramentas (Corte, Fala,
// Estilo, Destaques, Motion, IA, Capa, Prévia). A barra de baixo cuida do ciclo
// de vida (aprovar / renderizar / baixar).
function ClipEditor() {
  const { clipId } = useParams();
  const history = useHistory();

  const [clip, setClip] = useState(null);
  const [plan, setPlan] = useState(mergeStyle(null));
  const [loading, setLoading] = useState(true);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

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

  // Enquanto renderiza, acompanha o progresso sem recarregar a página toda.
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

  const onTrim = (s, e) => { setStart(Number(s)); setEnd(Number(e)); };

  const withBusy = async (fn, msg) => {
    setBusy(true);
    try { await fn(); if (msg) notify(msg); await load(); } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };
  // Aprovar/Renderizar salvam o corte atual antes, pra não renderizar tempos antigos.
  const saveCore = () => updateClip(clipId, { startSeconds: Number(start), endSeconds: Number(end), caption });
  const handleApprove = () => withBusy(async () => { await saveCore(); await approveClip(clipId); }, 'Recorte aprovado.');
  const handleRender = () => withBusy(async () => { await saveCore(); await renderClip(clipId); }, 'Render na fila.');
  const handleDuplicate = () => withBusy(async () => {
    const copy = await duplicateClip(clipId);
    notify('Recorte duplicado.');
    history.push(`/app/recortes/${copy.id}/editor`);
  });
  const handleDownload = () => downloadClipFile(clipId, `${(clip.title || 'reel').replace(/[^\w-]+/g, '_') || 'reel'}.mp4`)
    .catch((err) => notify(err.message, 'error'));
  const handleDownloadSrt = () => downloadClipSrt(clipId, `${(clip.title || 'recorte').replace(/[^\w-]+/g, '_') || 'recorte'}.srt`)
    .catch((err) => notify(err.message, 'error'));

  const statusCfg = clip ? (CLIP_STATUS[clip.status] || { label: clip.status, color: 'default' }) : null;

  return (
    <div>
      <Helmet><title>Ressoa — Editor do recorte</title></Helmet>

      {/* Header */}
      <Box sx={{ mb: 2.5 }}>
        <Button startIcon={<ArrowBackIcon />} onClick={() => history.goBack()} sx={{ mb: 1, ml: -1 }}>Voltar</Button>
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <ContentCutIcon color="primary" />
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Studio do recorte</Typography>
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
        <ClipStudio
          clip={clip}
          plan={plan}
          setPlan={setPlan}
          notify={notify}
          windowStart={Number(start)}
          windowEnd={Number(end)}
          onTrim={onTrim}
          caption={caption}
          onCaption={setCaption}
          onSaved={() => { load(); }}
        />
      )}

      {/* ---- Barra de ações fixa (ciclo de vida) ---- */}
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
          {clip.status !== 'approved' && clip.status !== 'rendered' && clip.status !== 'rendering' ? (
            <Button variant="contained" color="success" startIcon={<CheckIcon />} onClick={handleApprove} disabled={busy || !(end > start)}>Aprovar</Button>
          ) : null}
          {['approved', 'rendered', 'failed'].includes(clip.status) ? (
            <Button variant="contained" startIcon={<MovieCreationIcon />} onClick={handleRender} disabled={busy}>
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
