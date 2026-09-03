import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useHistory } from 'react-router-dom';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Collapse from '@mui/material/Collapse';
import Skeleton from '@mui/material/Skeleton';
import DeleteIcon from '@mui/icons-material/Delete';
import StopIcon from '@mui/icons-material/Stop';
import TuneIcon from '@mui/icons-material/Tune';
import SearchIcon from '@mui/icons-material/Search';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PersonIcon from '@mui/icons-material/Person';
import EditIcon from '@mui/icons-material/Edit';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import VideoLibraryIcon from '@mui/icons-material/VideoLibrary';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import LinkIcon from '@mui/icons-material/Link';
import { PageHero, EmptyState, SECTION } from 'dan-components/ui/PageKit';
import {
  fetchTranscripts, deleteTranscript, cancelTranscript,
  fetchVideoSettings, updateVideoSettings,
} from '../../../utils/youtubeClient';
import ProductionRulesForm, { EMPTY_RULES } from '../Videos/ProductionRulesForm';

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
  const history = useHistory();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  // Instrucoes de analise padrao do contrato (Fase 8) — painel inline colapsável.
  const [instrOpen, setInstrOpen] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [instructionsPlaceholder, setInstructionsPlaceholder] = useState('');
  const [rules, setRules] = useState(EMPTY_RULES);
  const [savingInstructions, setSavingInstructions] = useState(false);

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
    fetchVideoSettings()
      .then((data) => {
        setInstructions(data.analysisInstructions || '');
        setInstructionsPlaceholder(data.defaultInstructions || '');
        if (data.productionRules) setRules(data.productionRules);
      })
      .catch(() => { /* silencioso: painel opcional */ });
  }, []);

  useEffect(() => {
    const anyProcessing = items.some((t) => t.status === 'processing');
    if (!anyProcessing) return undefined;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [items, load]);

  const handleSaveInstructions = async () => {
    setSavingInstructions(true);
    try {
      const data = await updateVideoSettings(instructions, rules);
      setInstructions(data.analysisInstructions || '');
      if (data.productionRules) setRules(data.productionRules);
      notify('Instruções e regras de produção salvas.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingInstructions(false);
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

  const open = (t) => history.push(`/app/transcricoes/${t.id}`);

  const hasFilter = Boolean(status || speaker);
  const doneCount = items.filter((t) => t.status === 'done').length;
  const heroStats = items.length ? [
    { icon: <VideoLibraryIcon fontSize="small" />, value: items.length, label: items.length === 1 ? 'vídeo' : 'vídeos' },
    { icon: <CheckCircleIcon fontSize="small" />, value: doneCount, label: 'concluídos' },
  ] : null;

  return (
    <div>
      <Helmet><title>Ressoa — Biblioteca</title></Helmet>

      <PageHero
        icon={<VideoLibraryIcon />}
        grad={SECTION.biblioteca.grad}
        title="Biblioteca"
        subtitle="Seus vídeos transcritos — abra a análise com IA e transforme trechos em recortes."
        stats={heroStats}
      />

      {/* Instruções de análise (inline, colapsável) */}
      <Paper elevation={0} sx={{
        mb: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider', overflow: 'hidden'
      }}>
        <Box
          role="button"
          tabIndex={0}
          onClick={() => setInstrOpen((v) => !v)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setInstrOpen((v) => !v); } }}
          sx={{
            px: 2.5, py: 1.75, display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'pointer',
          }}
        >
          <TuneIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          <Box sx={{ flex: 1 }}>
            <Typography sx={{ fontWeight: 600 }}>Instruções e regras de produção (padrão deste contrato)</Typography>
            <Typography variant="caption" color="textSecondary">
              Como a IA resume/analisa e como monta os recortes automáticos (estilo, elementos). Pode sobrescrever por vídeo.
            </Typography>
          </Box>
          <ExpandMoreIcon sx={{ transform: instrOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
        </Box>
        <Collapse in={instrOpen}>
          <Box sx={{ px: 2.5, pb: 2.5, pt: 0.5 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.5 }}>Instruções (domínio, público, tom, o que priorizar/evitar)</Typography>
            <TextField
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={instructionsPlaceholder}
              fullWidth
              multiline
              minRows={3}
              size="small"
            />
            <Box sx={{ mt: 2.5, mb: 1 }}>
              <ProductionRulesForm rules={rules} onChange={setRules} />
            </Box>
            <Box sx={{ mt: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="contained" size="small" onClick={handleSaveInstructions} disabled={savingInstructions}>
                {savingInstructions ? 'Salvando…' : 'Salvar instruções e regras'}
              </Button>
            </Box>
          </Box>
        </Collapse>
      </Paper>

      {/* Filtros */}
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
        <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 180 }}>
          {STATUS_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
        </TextField>
        <TextField
          size="small"
          placeholder="Filtrar por orador…"
          value={speaker}
          onChange={(e) => setSpeaker(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
          InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>) }}
          sx={{ minWidth: 220, flex: 1 }}
        />
      </Paper>

      {loading ? (
        <Grid container spacing={2.5}>
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <Grid item xs={12} sm={6} lg={4} key={k}>
              <Paper elevation={0} sx={{
                p: 2.5, borderRadius: 3, border: '1px solid', borderColor: 'divider',
              }}>
                <Skeleton variant="rounded" width={96} height={24} sx={{ borderRadius: 2, mb: 1.5 }} />
                <Skeleton variant="text" width="90%" height={26} />
                <Skeleton variant="text" width="60%" height={26} sx={{ mb: 1.5 }} />
                <Skeleton variant="text" width="40%" height={18} sx={{ mb: 2 }} />
                <Skeleton variant="rounded" height={34} sx={{ borderRadius: 2 }} />
              </Paper>
            </Grid>
          ))}
        </Grid>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<VideoLibraryIcon fontSize="inherit" />}
          color={SECTION.biblioteca.main}
          title={hasFilter ? 'Nenhum resultado para esse filtro' : 'Sua biblioteca está vazia'}
          desc={hasFilter
            ? 'Ajuste o status ou o orador para ver mais transcrições.'
            : 'Conecte um canal ou envie vídeos para gerar transcrições, resumos e SEO com IA — e depois transformar os melhores trechos em recortes.'}
          action={hasFilter ? null : (
            <Button
              variant="contained"
              startIcon={<LinkIcon />}
              onClick={() => history.push('/app/canais')}
              sx={{ borderRadius: 3, bgcolor: SECTION.biblioteca.main, '&:hover': { bgcolor: SECTION.biblioteca.main } }}
            >
              Conectar canal / enviar vídeo
            </Button>
          )}
        />
      ) : (
        <Grid container spacing={2.5}>
          {items.map((t) => {
            const isProcessing = t.status === 'processing';
            return (
              <Grid item xs={12} sm={6} lg={4} key={t.id}>
                <Paper
                  elevation={0}
                  sx={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    borderRadius: 3,
                    border: '1px solid',
                    borderColor: 'divider',
                    overflow: 'hidden',
                    transition: 'transform .18s ease, box-shadow .18s ease',
                    '&:hover': { transform: 'translateY(-3px)', boxShadow: '0 10px 24px rgba(0,0,0,.10)' },
                  }}
                >
                  {isProcessing ? (
                    <LinearProgress variant="determinate" value={Math.round(Number(t.progressPercent) || 0)} sx={{ height: 4 }} />
                  ) : <Box sx={{ height: 4 }} />}

                  <Box sx={{
                    p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.25, flex: 1
                  }}>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                      {statusChip(t.status, t.progressPercent)}
                      {t.published ? <Chip size="small" color="success" variant="outlined" label="Publicada" /> : null}
                    </Stack>

                    <Typography
                      variant="subtitle1"
                      sx={{
                        fontWeight: 600,
                        lineHeight: 1.35,
                        cursor: 'pointer',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        minHeight: 46,
                      }}
                      onClick={() => open(t)}
                      title={t.video ? t.video.title : ''}
                    >
                      {t.video ? t.video.title : '—'}
                    </Typography>

                    <Stack direction="row" spacing={1.5} sx={{ color: 'text.secondary' }}>
                      {t.video && t.video.channel ? (
                        <Typography variant="caption" noWrap>{t.video.channel.channelName}</Typography>
                      ) : null}
                      {t.speaker ? (
                        <Typography variant="caption" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
                          <PersonIcon sx={{ fontSize: 14 }} />
                          {t.speaker}
                        </Typography>
                      ) : null}
                    </Stack>

                    <Box sx={{ flex: 1 }} />

                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Button size="small" variant="outlined" startIcon={<EditIcon />} onClick={() => open(t)} sx={{ flex: 1 }}>
                        Ver / editar
                      </Button>
                      {t.video && t.video.id ? (
                        <Tooltip title="Resultado da análise (capítulos, ganchos, cortes)">
                          <IconButton size="small" color="primary" onClick={() => history.push(`/app/videos/${t.video.id}/analise`)}>
                            <AutoAwesomeIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      ) : null}
                      {isProcessing ? (
                        <Tooltip title="Cancelar">
                          <IconButton size="small" color="warning" onClick={() => handleCancel(t)}><StopIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      ) : null}
                      <Tooltip title="Remover">
                        <span>
                          <IconButton size="small" color="error" disabled={isProcessing} onClick={() => handleDelete(t)}><DeleteIcon fontSize="small" /></IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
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

export default Transcricoes;
