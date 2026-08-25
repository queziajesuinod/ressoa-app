import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useHistory, useLocation } from 'react-router-dom';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Avatar from '@mui/material/Avatar';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import TextField from '@mui/material/TextField';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import SyncIcon from '@mui/icons-material/Sync';
import DeleteIcon from '@mui/icons-material/Delete';
import VideocamIcon from '@mui/icons-material/Videocam';
import AddIcon from '@mui/icons-material/Add';
import { PapperBlock } from 'dan-components';
import brand from 'dan-api/dummy/brand';
import {
  fetchChannels, startChannelOAuth, syncChannelVideos, updateChannel, deleteChannel,
} from '../../../utils/youtubeClient';

function formatDate(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('pt-BR');
  } catch (e) {
    return '—';
  }
}

function Canais() {
  const history = useHistory();
  const location = useLocation();
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchChannels();
      setChannels(Array.isArray(data) ? data : []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Retorno do OAuth: o backend redireciona para /app/canais?oauth=success|error&reason=...
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const oauth = params.get('oauth');
    if (!oauth) return;
    if (oauth === 'success') notify('Canal conectado com sucesso!', 'success');
    else notify(`Falha ao conectar canal: ${params.get('reason') || 'erro desconhecido'}`, 'error');
    history.replace('/app/canais');
  }, [location.search, history]);

  const handleConnect = async () => {
    if (!ownerName.trim()) return;
    setConnecting(true);
    try {
      const { url } = await startChannelOAuth(ownerName.trim());
      window.location.href = url; // redireciona para o consentimento do Google
    } catch (err) {
      notify(err.message, 'error');
      setConnecting(false);
    }
  };

  const handleSync = async (channel) => {
    setBusyId(channel.id);
    try {
      const stats = await syncChannelVideos(channel.id);
      notify(`Sincronizado: ${stats.created} novo(s), ${stats.updated} atualizado(s).`, 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (channel) => {
    setBusyId(channel.id);
    try {
      await updateChannel(channel.id, { active: !channel.active });
      setChannels((prev) => prev.map((c) => (c.id === channel.id ? { ...c, active: !c.active } : c)));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (channel) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remover o canal "${channel.channelName}"? Os vídeos sincronizados também serão removidos.`)) return;
    setBusyId(channel.id);
    try {
      await deleteChannel(channel.id);
      setChannels((prev) => prev.filter((c) => c.id !== channel.id));
      notify('Canal removido.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <Helmet><title>{`${brand.name} - Canais`}</title></Helmet>
      <PapperBlock
        title="Canais"
        desc="Conecte seus canais do YouTube e sincronize os vídeos para transcrição."
        whiteBg
        icon="ion-logo-youtube"
      >
        <Box sx={{ mb: 2 }}>
          <Button variant="contained" color="primary" startIcon={<AddIcon />} onClick={() => { setOwnerName(''); setConnectOpen(true); }}>
            Conectar canal
          </Button>
        </Box>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress /></Box>
        ) : channels.length === 0 ? (
          <Typography color="textSecondary" sx={{ p: 2 }}>
            Nenhum canal conectado ainda. Clique em “Conectar canal” para autorizar seu canal do YouTube.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Canal</TableCell>
                <TableCell>Responsável</TableCell>
                <TableCell>Últ. sincronização</TableCell>
                <TableCell align="center">Ativo</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {channels.map((c) => (
                <TableRow key={c.id} hover>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Avatar src={c.channelThumbnailUrl} alt={c.channelName} sx={{ width: 32, height: 32 }} />
                      <span>{c.channelName}</span>
                    </Box>
                  </TableCell>
                  <TableCell>{c.ownerName || '—'}</TableCell>
                  <TableCell>{formatDate(c.lastSyncedAt)}</TableCell>
                  <TableCell align="center">
                    <Switch checked={!!c.active} onChange={() => handleToggleActive(c)} disabled={busyId === c.id} size="small" />
                  </TableCell>
                  <TableCell align="right">
                    {busyId === c.id ? <CircularProgress size={20} sx={{ mr: 1 }} /> : null}
                    <Tooltip title="Sincronizar vídeos">
                      <span>
                        <IconButton size="small" onClick={() => handleSync(c)} disabled={busyId === c.id}><SyncIcon fontSize="small" /></IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Ver vídeos">
                      <IconButton size="small" onClick={() => history.push(`/app/canais/${c.id}/videos`)}><VideocamIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title="Remover canal">
                      <span>
                        <IconButton size="small" color="error" onClick={() => handleDelete(c)} disabled={busyId === c.id}><DeleteIcon fontSize="small" /></IconButton>
                      </span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PapperBlock>

      <Dialog open={connectOpen} onClose={() => !connecting && setConnectOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Conectar canal do YouTube</DialogTitle>
        <DialogContent>
          <Typography color="textSecondary" variant="body2" sx={{ mb: 2 }}>
            Informe um nome para o responsável por este canal. Em seguida você será levado ao Google para autorizar o acesso.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            label="Responsável pelo canal"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConnect(); }}
            disabled={connecting}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConnectOpen(false)} disabled={connecting}>Cancelar</Button>
          <Button variant="contained" onClick={handleConnect} disabled={connecting || !ownerName.trim()}>
            {connecting ? 'Redirecionando…' : 'Autorizar no Google'}
          </Button>
        </DialogActions>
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

export default Canais;
