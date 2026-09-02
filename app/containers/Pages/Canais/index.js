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
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Chip from '@mui/material/Chip';
import SyncIcon from '@mui/icons-material/Sync';
import DeleteIcon from '@mui/icons-material/Delete';
import VideocamIcon from '@mui/icons-material/Videocam';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import YouTubeIcon from '@mui/icons-material/YouTube';
import LinkIcon from '@mui/icons-material/Link';
import {
  PageHero, EmptyState, OptionCard, SECTION,
} from 'dan-components/ui/PageKit';
import {
  fetchChannels, startChannelOAuth, syncChannelVideos, updateChannel, deleteChannel,
  uploadVideoFile, importVideoFromUrl,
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
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  // Conectar canal (OAuth)
  const [connectOpen, setConnectOpen] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [connecting, setConnecting] = useState(false);
  // Upload de vídeo do PC
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  // Importar por link (YouTube etc.)
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [importing, setImporting] = useState(false);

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

  const handleUpload = async () => {
    if (!uploadFile) return;
    setUploading(true);
    try {
      const result = await uploadVideoFile(uploadFile, uploadTitle.trim() || undefined);
      const base = result.warning
        ? `Vídeo enviado, mas: ${result.warning}`
        : 'Vídeo enviado! Áudio extraído e pronto para transcrever.';
      notify(base, result.warning ? 'warning' : 'success');
      setUploadOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      await load();
      if (result.channelId) history.push(`/app/canais/${result.channelId}/videos`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    if (!linkUrl.trim()) return;
    setImporting(true);
    try {
      const result = await importVideoFromUrl(linkUrl.trim(), linkTitle.trim() || undefined);
      const base = result.warning
        ? `Vídeo importado, mas: ${result.warning}`
        : 'Vídeo baixado e importado! Pronto para transcrever.';
      notify(base, result.warning ? 'warning' : 'success');
      setLinkOpen(false);
      setLinkUrl('');
      setLinkTitle('');
      await load();
      if (result.channelId) history.push(`/app/canais/${result.channelId}/videos`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setImporting(false);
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
    if (!window.confirm(`Remover "${channel.channelName}"? Os vídeos sincronizados também serão removidos.`)) return;
    setBusyId(channel.id);
    try {
      await deleteChannel(channel.id);
      setChannels((prev) => prev.filter((c) => c.id !== channel.id));
      notify('Fonte removida.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const isUploads = (c) => c.channelId === '__uploads__';

  return (
    <div>
      <Helmet><title>Ressoa — Fontes de vídeo</title></Helmet>

      {/* Hero */}
      <PageHero
        icon={<YouTubeIcon />}
        grad={SECTION.canais.grad}
        title="Canais & vídeos"
        subtitle="Escolha de onde vêm seus vídeos. A gente transcreve e sugere os melhores cortes para Reels."
        stats={loading ? [] : [
          { icon: <VideocamIcon fontSize="small" />, value: channels.length, label: channels.length === 1 ? 'fonte conectada' : 'fontes conectadas' },
        ]}
      />

      {/* Cards de opções */}
      <Grid container spacing={2.5} sx={{ mb: 4 }}>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<YouTubeIcon sx={{ fontSize: 30 }} />}
            tint="#e53935"
            title="Conectar canal do YouTube"
            desc="Autorize seu canal e sincronize os vídeos automaticamente para transcrever e recortar."
            cta="Conectar canal"
            onClick={() => { setOwnerName(''); setConnectOpen(true); }}
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<UploadFileIcon sx={{ fontSize: 28 }} />}
            tint="#1e88e5"
            title="Enviar do computador"
            desc="Suba um arquivo de vídeo (mp4, mov, webm…). Extraímos o áudio e deixamos pronto."
            cta="Escolher arquivo"
            onClick={() => { setUploadFile(null); setUploadTitle(''); setUploadOpen(true); }}
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<LinkIcon sx={{ fontSize: 28 }} />}
            tint="#8e24aa"
            title="Colar link do YouTube"
            desc="Cole o link de um vídeo e nós baixamos e importamos por você — sem conectar o canal."
            cta="Colar link"
            onClick={() => { setLinkUrl(''); setLinkTitle(''); setLinkOpen(true); }}
          />
        </Grid>
      </Grid>

      {/* Fontes conectadas */}
      <Paper elevation={0} sx={{
        borderRadius: 3, border: '1px solid', borderColor: 'divider', overflow: 'hidden'
      }}>
        <Box sx={{
          px: 3, py: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Suas fontes</Typography>
          <Button size="small" startIcon={<SyncIcon />} onClick={load} disabled={loading}>Atualizar</Button>
        </Box>

        {loading ? (
          <Box sx={{ px: 3, py: 2.5 }}>
            {[0, 1, 2].map((i) => (
              <Box key={i} sx={{
                display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25
              }}>
                <Skeleton variant="circular" width={36} height={36} />
                <Box sx={{ flex: 1 }}>
                  <Skeleton variant="text" width="40%" height={20} />
                  <Skeleton variant="text" width="22%" height={16} />
                </Box>
                <Skeleton variant="rounded" width={90} height={28} />
              </Box>
            ))}
          </Box>
        ) : channels.length === 0 ? (
          <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
            <EmptyState
              icon={<YouTubeIcon />}
              color={SECTION.canais.main}
              title="Nenhuma fonte ainda"
              desc="Conecte um canal do YouTube, envie um arquivo do computador ou cole um link para começar a transcrever e recortar."
              action={(
                <Button
                  variant="contained"
                  startIcon={<YouTubeIcon />}
                  onClick={() => { setOwnerName(''); setConnectOpen(true); }}
                  sx={{ borderRadius: 2, bgcolor: SECTION.canais.main, '&:hover': { bgcolor: SECTION.canais.main } }}
                >
                  Conectar canal
                </Button>
              )}
            />
          </Box>
        ) : (
          <Table size="medium">
            <TableHead>
              <TableRow>
                <TableCell>Fonte</TableCell>
                <TableCell>Responsável</TableCell>
                <TableCell>Últ. sincronização</TableCell>
                <TableCell align="center">Ativo</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {channels.map((c) => (
                <TableRow
                  key={c.id}
                  hover
                  sx={{ transition: 'background-color .15s ease', '&:last-child td': { border: 0 } }}
                >
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                      {isUploads(c) ? (
                        <Avatar sx={{ width: 36, height: 36, bgcolor: '#1e88e5' }}><UploadFileIcon fontSize="small" /></Avatar>
                      ) : (
                        <Avatar src={c.channelThumbnailUrl} alt={c.channelName} sx={{ width: 36, height: 36 }} />
                      )}
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.channelName}</Typography>
                        {isUploads(c) ? (
                          <Chip size="small" variant="outlined" label="Uploads e links" sx={{ height: 18, fontSize: 11 }} />
                        ) : (
                          <Chip size="small" color="error" variant="outlined" label="YouTube" sx={{ height: 18, fontSize: 11 }} />
                        )}
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell>{c.ownerName || '—'}</TableCell>
                  <TableCell>{isUploads(c) ? '—' : formatDate(c.lastSyncedAt)}</TableCell>
                  <TableCell align="center">
                    <Switch checked={!!c.active} onChange={() => handleToggleActive(c)} disabled={busyId === c.id} size="small" />
                  </TableCell>
                  <TableCell align="right">
                    {busyId === c.id ? <CircularProgress size={20} sx={{ mr: 1 }} /> : null}
                    {!isUploads(c) ? (
                      <Tooltip title="Sincronizar vídeos">
                        <span>
                          <IconButton size="small" onClick={() => handleSync(c)} disabled={busyId === c.id}><SyncIcon fontSize="small" /></IconButton>
                        </span>
                      </Tooltip>
                    ) : null}
                    <Tooltip title="Ver vídeos">
                      <IconButton size="small" onClick={() => history.push(`/app/canais/${c.id}/videos`)}><VideocamIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title="Remover">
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
      </Paper>

      {/* Dialog: conectar canal (OAuth) */}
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

      {/* Dialog: enviar do computador */}
      <Dialog open={uploadOpen} onClose={() => !uploading && setUploadOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Enviar do computador</DialogTitle>
        <DialogContent>
          <Typography color="textSecondary" variant="body2" sx={{ mb: 2 }}>
            Envie um arquivo de vídeo (mp4, mov, webm…). Extraímos o áudio automaticamente e
            deixamos pronto para transcrever. O vídeo fica na fonte “Uploads e links”.
          </Typography>
          <Button variant="outlined" component="label" startIcon={<UploadFileIcon />} disabled={uploading} fullWidth sx={{ mb: 2 }}>
            {uploadFile ? uploadFile.name : 'Escolher arquivo de vídeo'}
            <input
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                setUploadFile(f || null);
                if (f && !uploadTitle) setUploadTitle(f.name.replace(/\.[^.]+$/, ''));
              }}
            />
          </Button>
          <TextField
            fullWidth
            label="Título (opcional)"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
            disabled={uploading}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setUploadOpen(false)} disabled={uploading}>Cancelar</Button>
          <Button variant="contained" onClick={handleUpload} disabled={uploading || !uploadFile}>
            {uploading ? 'Enviando…' : 'Enviar'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Dialog: colar link do YouTube */}
      <Dialog open={linkOpen} onClose={() => !importing && setLinkOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Colar link do YouTube</DialogTitle>
        <DialogContent>
          <Typography color="textSecondary" variant="body2" sx={{ mb: 2 }}>
            Cole o link de um vídeo público do YouTube (ou outra plataforma suportada). Nós baixamos,
            extraímos o áudio e deixamos pronto para transcrever. Pode levar alguns minutos.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            label="Link do vídeo"
            placeholder="https://www.youtube.com/watch?v=…"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            disabled={importing}
            sx={{ mb: 2 }}
          />
          <TextField
            fullWidth
            label="Título (opcional)"
            helperText="Deixe em branco para usar o título original do vídeo."
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
            disabled={importing}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLinkOpen(false)} disabled={importing}>Cancelar</Button>
          <Button variant="contained" onClick={handleImportLink} disabled={importing || !linkUrl.trim()} startIcon={importing ? <CircularProgress size={16} color="inherit" /> : null}>
            {importing ? 'Baixando…' : 'Importar'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snack.open}
        autoHideDuration={6000}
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
