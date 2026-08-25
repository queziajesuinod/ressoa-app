import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import StopIcon from '@mui/icons-material/Stop';
import { PapperBlock } from 'dan-components';
import brand from 'dan-api/dummy/brand';
import {
  fetchTranscripts, updateTranscript, deleteTranscript, cancelTranscript, regenerateSummary,
} from '../../../utils/youtubeClient';

const STATUS_OPTIONS = [
  { value: '', label: 'Todos os status' },
  { value: 'pending', label: 'Pendente' },
  { value: 'processing', label: 'Processando' },
  { value: 'done', label: 'Concluída' },
  { value: 'failed', label: 'Falhou' },
];

function statusChip(status, pct) {
  switch (status) {
    case 'processing': return <Chip size="small" color="info" label={`Processando ${Math.round(Number(pct) || 0)}%`} />;
    case 'done': return <Chip size="small" color="success" label="Concluída" />;
    case 'failed': return <Chip size="small" color="error" label="Falhou" />;
    default: return <Chip size="small" variant="outlined" label="Pendente" />;
  }
}

function Transcricoes() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  const [editing, setEditing] = useState(null); // transcript sendo editado
  const [saving, setSaving] = useState(false);

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchTranscripts({ status: status || undefined, speaker: speaker || undefined });
      setItems(data.items || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [status, speaker]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const anyProcessing = items.some((t) => t.status === 'processing');
    if (!anyProcessing) return undefined;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [items, load]);

  const openEdit = (t) => setEditing({
    id: t.id,
    videoTitle: t.video ? t.video.title : '',
    transcript: t.transcript || '',
    summary: t.summary || '',
    speaker: t.speaker || '',
    published: !!t.published,
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateTranscript(editing.id, {
        transcript: editing.transcript,
        summary: editing.summary,
        speaker: editing.speaker,
        published: editing.published,
      });
      notify('Transcrição salva.', 'success');
      setEditing(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    setSaving(true);
    try {
      const updated = await regenerateSummary(editing.id);
      setEditing((e) => ({ ...e, summary: updated.summary || '', speaker: updated.speaker || e.speaker }));
      notify('Resumo regenerado.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (t) => {
    try {
      await cancelTranscript(t.id);
      notify('Transcrição cancelada.', 'success');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = async (t) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Remover esta transcrição?')) return;
    try {
      await deleteTranscript(t.id);
      setItems((prev) => prev.filter((x) => x.id !== t.id));
      notify('Transcrição removida.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div>
      <Helmet><title>{`${brand.name} - Biblioteca`}</title></Helmet>
      <PapperBlock title="Biblioteca de transcrições" desc="Todas as transcrições dos seus canais, com resumo e SEO gerados por IA." whiteBg icon="ion-ios-film-outline">
        <Stack direction="row" spacing={2} sx={{ mb: 2, flexWrap: 'wrap' }}>
          <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 180 }}>
            {STATUS_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Orador" value={speaker} onChange={(e) => setSpeaker(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') load(); }} />
        </Stack>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}><CircularProgress /></Box>
        ) : items.length === 0 ? (
          <Typography color="textSecondary" sx={{ p: 2 }}>Nenhuma transcrição encontrada.</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Vídeo</TableCell>
                <TableCell>Canal</TableCell>
                <TableCell>Orador</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="center">Publicada</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((t) => (
                <TableRow key={t.id} hover>
                  <TableCell>{t.video ? t.video.title : '—'}</TableCell>
                  <TableCell>{t.video && t.video.channel ? t.video.channel.channelName : '—'}</TableCell>
                  <TableCell>{t.speaker || '—'}</TableCell>
                  <TableCell>{statusChip(t.status, t.progressPercent)}</TableCell>
                  <TableCell align="center">{t.published ? <Chip size="small" color="success" label="Sim" /> : <Chip size="small" variant="outlined" label="Não" />}</TableCell>
                  <TableCell align="right">
                    <Tooltip title="Ver / editar">
                      <IconButton size="small" onClick={() => openEdit(t)}><EditIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    {t.status === 'processing' ? (
                      <Tooltip title="Cancelar">
                        <IconButton size="small" color="warning" onClick={() => handleCancel(t)}><StopIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    ) : null}
                    <Tooltip title="Remover">
                      <span>
                        <IconButton size="small" color="error" disabled={t.status === 'processing'} onClick={() => handleDelete(t)}><DeleteIcon fontSize="small" /></IconButton>
                      </span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PapperBlock>

      <Dialog open={!!editing} onClose={() => !saving && setEditing(null)} fullWidth maxWidth="md">
        <DialogTitle>{editing ? editing.videoTitle || 'Transcrição' : ''}</DialogTitle>
        <DialogContent dividers>
          {editing ? (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField label="Orador" value={editing.speaker} onChange={(e) => setEditing((s) => ({ ...s, speaker: e.target.value }))} fullWidth size="small" />
              <TextField label="Resumo (HTML)" value={editing.summary} onChange={(e) => setEditing((s) => ({ ...s, summary: e.target.value }))} fullWidth multiline minRows={4} />
              <TextField label="Transcrição" value={editing.transcript} onChange={(e) => setEditing((s) => ({ ...s, transcript: e.target.value }))} fullWidth multiline minRows={8} />
              <FormControlLabel
                control={<Switch checked={editing.published} onChange={(e) => setEditing((s) => ({ ...s, published: e.target.checked }))} />}
                label="Publicada"
              />
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={handleRegenerate} disabled={saving || !editing || !editing.transcript}>Regenerar resumo</Button>
          <Box sx={{ flex: 1 }} />
          <Button onClick={() => setEditing(null)} disabled={saving}>Fechar</Button>
          <Button variant="contained" onClick={handleSave} disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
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

export default Transcricoes;
