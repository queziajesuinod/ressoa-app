import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/Replay';
import DeleteIcon from '@mui/icons-material/Delete';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { PapperBlock } from 'dan-components';
import brand from 'dan-api/dummy/brand';
import {
  fetchChannelVideos, toggleVideoIgnored, transcribeVideoNow, reactivateFailedTranscript, deleteVideo,
} from '../../../utils/youtubeClient';

function formatDuration(sec) {
  if (!sec) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function statusChip(t) {
  if (!t) return <Chip size="small" label="Sem transcrição" variant="outlined" />;
  switch (t.status) {
    case 'processing':
      return <Chip size="small" color="info" label={`Processando ${Math.round(Number(t.progressPercent) || 0)}%`} />;
    case 'done':
      return <Chip size="small" color="success" label="Concluída" />;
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

  return (
    <div>
      <Helmet><title>{`${brand.name} - Vídeos do canal`}</title></Helmet>
      <PapperBlock title="Vídeos do canal" desc="Sincronizados do YouTube. Dispare a transcrição dos que já têm áudio no servidor." whiteBg icon="ion-ios-film-outline">
        <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2, flexWrap: 'wrap' }}>
          <Button startIcon={<ArrowBackIcon />} onClick={() => history.push('/app/canais')}>Canais</Button>
          <TextField
            size="small"
            label="Buscar por título"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
          />
          <FormControlLabel
            control={<Switch checked={includeIgnored} onChange={(e) => setIncludeIgnored(e.target.checked)} />}
            label="Incluir ignorados"
          />
        </Stack>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress /></Box>
        ) : videos.length === 0 ? (
          <Typography color="textSecondary" sx={{ p: 2 }}>Nenhum vídeo. Sincronize o canal na tela de Canais.</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Título</TableCell>
                <TableCell>Duração</TableCell>
                <TableCell>Áudio</TableCell>
                <TableCell>Transcrição</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {videos.map((v) => {
                const t = v.transcript;
                const isProcessing = t && t.status === 'processing';
                return (
                  <TableRow key={v.id} hover sx={v.ignored ? { opacity: 0.5 } : undefined}>
                    <TableCell>{v.title}</TableCell>
                    <TableCell>{formatDuration(v.durationSeconds)}</TableCell>
                    <TableCell>
                      {v.audioReady
                        ? <Chip size="small" color="success" variant="outlined" label="Pronto" />
                        : <Chip size="small" variant="outlined" label="Sem áudio" />}
                    </TableCell>
                    <TableCell>{statusChip(t)}</TableCell>
                    <TableCell align="right">
                      {busyId === v.id ? <CircularProgress size={18} sx={{ mr: 1 }} /> : null}
                      <Tooltip title={v.audioReady ? 'Transcrever agora' : 'Anexe o áudio (helper) antes de transcrever'}>
                        <span>
                          <IconButton
                            size="small"
                            color="primary"
                            disabled={!v.audioReady || isProcessing || busyId === v.id}
                            onClick={() => withBusy(v.id, () => transcribeVideoNow(v.id), 'Transcrição iniciada.')}
                          >
                            <PlayArrowIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      {t && t.status === 'failed' ? (
                        <Tooltip title="Reativar transcrição">
                          <span>
                            <IconButton size="small" disabled={busyId === v.id} onClick={() => withBusy(v.id, () => reactivateFailedTranscript(v.id), 'Transcrição reativada.')}>
                              <ReplayIcon fontSize="small" />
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
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </PapperBlock>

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
