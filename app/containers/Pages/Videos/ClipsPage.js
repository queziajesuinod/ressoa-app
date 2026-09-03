import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet';
import { useParams, useHistory, useLocation } from 'react-router-dom';
import { alpha } from '@mui/material/styles';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Tooltip from '@mui/material/Tooltip';
import LinearProgress from '@mui/material/LinearProgress';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import BrushIcon from '@mui/icons-material/Brush';
import MovieCreationIcon from '@mui/icons-material/MovieCreation';
import DownloadIcon from '@mui/icons-material/Download';
import DeleteIcon from '@mui/icons-material/Delete';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import ScheduleIcon from '@mui/icons-material/Schedule';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import Collapse from '@mui/material/Collapse';
import Link from '@mui/material/Link';
import TuneIcon from '@mui/icons-material/Tune';
import { PageHero, EmptyState, SECTION } from 'dan-components/ui/PageKit';
import {
  suggestClips, fetchClips, approveClip, discardClip, deleteClip,
  renderClip, cancelRenderClip, downloadClipFile,
  startAutoProduce, fetchAutoProduceStatus, fetchVideoSettings,
} from '../../../utils/youtubeClient';
import ProductionRulesForm, { EMPTY_RULES } from './ProductionRulesForm';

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

const STATUS_ACCENT = {
  suggested: '#8892a6',
  approved: '#2BB673',
  rendering: '#22B8CF',
  rendered: '#22B8CF',
  publishing: '#4C9AFF',
  published: '#2BB673',
  discarded: '#8892a6',
  failed: '#E53935',
};

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function ClipsPage() {
  const { videoId } = useParams();
  const history = useHistory();
  const location = useLocation();
  const [clips, setClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [suggesting, setSuggesting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });
  // Produção em 1 clique
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoCount, setAutoCount] = useState(5);
  const [autoRender, setAutoRender] = useState(true);
  const [autoRules, setAutoRules] = useState(EMPTY_RULES); // regras de produção deste run
  const [showRules, setShowRules] = useState(false);
  const [auto, setAuto] = useState(null); // { status, phase, total, done, warnings, error }
  const [starting, setStarting] = useState(false);
  const running = !!(auto && auto.status === 'running');

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchClips(videoId);
      setClips(data.items || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => { load(); }, [load]);

  // Poll enquanto algum recorte renderiza (progresso + fim).
  useEffect(() => {
    if (!clips.some((c) => c.status === 'rendering')) return undefined;
    const t = setInterval(() => {
      fetchClips(videoId).then((d) => setClips(d.items || [])).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [clips, videoId]);

  const handleSuggest = async () => {
    setSuggesting(true);
    try {
      const data = await suggestClips(videoId, {});
      notify(`${(data.items || []).length} novo(s) recorte(s) sugerido(s).`, 'success');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSuggesting(false);
    }
  };

  // Ao entrar na página, retoma um job de produção que já esteja rodando (ex.: voltou pra cá).
  useEffect(() => {
    fetchAutoProduceStatus(videoId).then((j) => {
      if (j && j.status && j.status !== 'idle') setAuto(j);
    }).catch(() => {});
  }, [videoId]);

  // Atalho "Produção automática" (vindo da lista de Vídeos/Análise com ?auto=1): abre o diálogo.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('auto') === '1') {
      setAutoOpen(true);
      history.replace(`/app/videos/${videoId}/recortes`);
    }
  }, [location.search, history, videoId]);

  // Enquanto a produção roda, faz poll do progresso; ao terminar, recarrega os recortes.
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(async () => {
      try {
        const j = await fetchAutoProduceStatus(videoId);
        setAuto(j);
        if (j.status !== 'running') {
          clearInterval(t);
          await load();
          if (j.status === 'done') notify(j.phase || 'Produção concluída.', 'success');
          else if (j.status === 'error') notify(j.error || 'A produção automática falhou.', 'error');
        }
      } catch (_) { /* poll best-effort */ }
    }, 2500);
    return () => clearInterval(t);
  }, [running, videoId, load]);

  // Ao abrir o diálogo, semeia as regras com o PADRÃO do contrato (o usuário ajusta só o run).
  useEffect(() => {
    if (!autoOpen) return;
    fetchVideoSettings().then((s) => {
      if (s && s.productionRules) {
        setAutoRules(s.productionRules);
        if (s.productionRules.clips && s.productionRules.clips.count) setAutoCount(s.productionRules.clips.count);
      }
    }).catch(() => {});
  }, [autoOpen]);

  const startAuto = async () => {
    setStarting(true);
    try {
      const rules = { ...autoRules, clips: { ...autoRules.clips, count: autoCount } };
      const job = await startAutoProduce(videoId, { count: autoCount, render: autoRender, rules });
      setAuto(job);
      setAutoOpen(false);
      notify('Produção automática iniciada — acompanhe o progresso aqui.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const withBusy = async (id, fn, msg) => {
    setBusyId(id);
    try {
      await fn();
      if (msg) notify(msg);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = (c) => downloadClipFile(c.id, `${(c.title || 'reel').replace(/[^\w-]+/g, '_') || 'reel'}.mp4`)
    .catch((err) => notify(err.message, 'error'));

  const goEditor = (c) => history.push(`/app/recortes/${c.id}/editor`);

  // Ação principal contextual de cada card.
  const primaryAction = (c) => {
    const busy = busyId === c.id;
    if (c.status === 'rendering') {
      return (
        <Button size="small" variant="outlined" color="warning" fullWidth startIcon={<StopCircleIcon />} disabled={busy} onClick={() => withBusy(c.id, () => cancelRenderClip(c.id), 'Render cancelado.')}>
          Cancelar render
        </Button>
      );
    }
    if (c.status === 'rendered' || c.status === 'published') {
      return (
        <Button size="small" variant="contained" fullWidth startIcon={<DownloadIcon />} onClick={() => handleDownload(c)}>
          Baixar Reel
        </Button>
      );
    }
    if (c.status === 'approved' || c.status === 'failed') {
      return (
        <Button size="small" variant="contained" fullWidth startIcon={<MovieCreationIcon />} disabled={busy} onClick={() => withBusy(c.id, () => renderClip(c.id), 'Render na fila.')}>
          {c.status === 'failed' ? 'Renderizar de novo' : 'Renderizar'}
        </Button>
      );
    }
    // suggested ou discarded -> aprovar (traz de volta)
    return (
      <Button size="small" variant="contained" color="success" fullWidth startIcon={<CheckIcon />} disabled={busy} onClick={() => withBusy(c.id, () => approveClip(c.id), 'Aprovado.')}>
        Aprovar
      </Button>
    );
  };

  const heroActions = (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <Button
        variant="contained"
        size="large"
        startIcon={starting ? <CircularProgress size={16} color="inherit" /> : <AutoFixHighIcon />}
        onClick={() => setAutoOpen(true)}
        disabled={running || starting || suggesting}
        sx={{
          borderRadius: 2.5,
          px: 3,
          boxShadow: 'none',
          bgcolor: '#fff',
          color: SECTION.cortes.main,
          fontWeight: 800,
          '&:hover': { bgcolor: alpha('#fff', 0.9), boxShadow: 'none' },
        }}
      >
        {running ? 'Produzindo…' : 'Produção automática'}
      </Button>
      <Button
        variant="outlined"
        size="large"
        startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
        onClick={handleSuggest}
        disabled={suggesting || running}
        sx={{
          borderRadius: 2.5,
          px: 2.5,
          color: '#fff',
          borderColor: 'rgba(255,255,255,0.6)',
          fontWeight: 700,
          '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.12)' },
        }}
      >
        {suggesting ? 'Analisando…' : 'Só sugerir'}
      </Button>
    </Stack>
  );

  return (
    <div>
      <Helmet><title>Ressoa — Recortes</title></Helmet>

      <PageHero
        icon={<ContentCutIcon />}
        grad={SECTION.cortes.grad}
        title="Recortes"
        subtitle="Trechos sugeridos para virar Reels — aprove, edite e renderize. Cada clique traz trechos novos, nunca repete os que já existem."
        onBack={() => history.goBack()}
        actions={heroActions}
        stats={loading ? [] : [
          {
            icon: <ContentCutIcon fontSize="small" />,
            value: clips.length,
            label: clips.length === 1 ? 'recorte' : 'recortes',
          },
        ]}
      />

      {auto && auto.status && auto.status !== 'idle' ? (
        <Paper
          elevation={0}
          sx={{
            p: 2,
            mb: 3,
            borderRadius: 3,
            border: '1px solid',
            borderColor: auto.status === 'error' ? 'error.main' : alpha(SECTION.cortes.main, 0.4),
            bgcolor: alpha(SECTION.cortes.main, 0.06),
          }}
        >
          <Stack direction="row" alignItems="center" spacing={1.5}>
            {running ? (
              <CircularProgress size={22} sx={{ color: SECTION.cortes.main }} />
            ) : (
              <AutoFixHighIcon sx={{ color: auto.status === 'error' ? 'error.main' : SECTION.cortes.main }} />
            )}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                {auto.status === 'error' ? 'Produção falhou' : auto.status === 'done' ? 'Produção concluída ✨' : 'Produzindo automaticamente…'}
              </Typography>
              <Typography variant="caption" color="textSecondary">{auto.error || auto.phase}</Typography>
            </Box>
            {running && auto.total > 0 ? (
              <Typography variant="subtitle2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{`${auto.done}/${auto.total}`}</Typography>
            ) : null}
            {!running ? (
              <Tooltip title="Dispensar">
                <IconButton size="small" onClick={() => setAuto(null)}><CloseIcon fontSize="small" /></IconButton>
              </Tooltip>
            ) : null}
          </Stack>
          {running ? (
            <LinearProgress
              variant={auto.total > 0 ? 'determinate' : 'indeterminate'}
              value={auto.total > 0 ? Math.round((auto.done / auto.total) * 100) : undefined}
              sx={{ mt: 1.25, borderRadius: 1, height: 6 }}
            />
          ) : null}
          {auto.warnings && auto.warnings.length ? (
            <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 0.75 }}>
              {`Alguns passos falharam em partes: ${auto.warnings.join(' · ')}`}
            </Typography>
          ) : null}
        </Paper>
      ) : null}

      {loading ? (
        <Box sx={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, p: 6
        }}>
          <CircularProgress sx={{ color: SECTION.cortes.main }} />
          <Typography color="textSecondary" variant="body2">Carregando recortes…</Typography>
        </Box>
      ) : clips.length === 0 ? (
        <EmptyState
          icon={<AutoAwesomeIcon />}
          title="Nenhum recorte ainda"
          desc="Deixe a IA analisar a transcrição deste vídeo e propor os melhores trechos para virarem Reels."
          color={SECTION.cortes.main}
          action={(
            <Button
              variant="contained"
              size="large"
              startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
              onClick={handleSuggest}
              disabled={suggesting}
              sx={{
                borderRadius: 2.5,
                px: 3,
                boxShadow: 'none',
                bgcolor: SECTION.cortes.main,
                fontWeight: 700,
                '&:hover': { bgcolor: SECTION.cortes.grad[0], boxShadow: 'none' },
              }}
            >
              {suggesting ? 'Analisando…' : 'Sugerir com IA'}
            </Button>
          )}
        />
      ) : (
        <Grid container spacing={2.5}>
          {clips.map((c) => {
            const cfg = CLIP_STATUS[c.status] || { label: c.status, color: 'default' };
            const busy = busyId === c.id;
            const dur = Number(c.endSeconds) - Number(c.startSeconds);
            return (
              <Grid item xs={12} sm={6} md={4} key={c.id}>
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
                    opacity: c.status === 'discarded' ? 0.55 : 1,
                    transition: 'transform .18s ease, box-shadow .18s ease',
                    '&:hover': { transform: 'translateY(-3px)', boxShadow: '0 10px 24px rgba(0,0,0,.10)' },
                  }}
                >
                  {c.status === 'rendering' ? (
                    <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, Number(c.renderProgress) || 0))} sx={{ height: 4 }} />
                  ) : <Box sx={{ height: 4, bgcolor: STATUS_ACCENT[c.status] || '#8892a6' }} />}

                  <Box sx={{
                    p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.25, flex: 1
                  }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Chip
                        size="small"
                        color={cfg.color}
                        variant={cfg.color === 'default' ? 'outlined' : 'filled'}
                        label={c.status === 'rendering' ? `Renderizando ${Math.round(Number(c.renderProgress) || 0)}%` : cfg.label}
                      />
                      <Box sx={{ flex: 1 }} />
                      <Chip
                        size="small"
                        variant="outlined"
                        icon={<ScheduleIcon sx={{ fontSize: 15 }} />}
                        label={`${fmt(c.startSeconds)}–${fmt(c.endSeconds)} · ${fmt(dur)}`}
                      />
                    </Stack>

                    <Typography
                      variant="subtitle1"
                      sx={{
                        fontWeight: 600,
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        minHeight: 46,
                      }}
                      title={c.title || ''}
                    >
                      {c.title || 'Recorte sem título'}
                    </Typography>

                    {c.caption ? (
                      <Typography
                        variant="body2"
                        color="textSecondary"
                        sx={{
                          display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}
                      >
                        {c.caption}
                      </Typography>
                    ) : null}

                    {c.reason ? (
                      <Typography variant="caption" color="textSecondary" sx={{ fontStyle: 'italic' }}>
                        {`Por quê: ${c.reason}`}
                      </Typography>
                    ) : null}

                    <Box sx={{ flex: 1 }} />

                    {/* Ações */}
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {primaryAction(c)}
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <Button size="small" variant="outlined" startIcon={<BrushIcon />} onClick={() => goEditor(c)} sx={{ flex: 1 }}>
                          Editar / Estilo
                        </Button>
                        {busy ? <CircularProgress size={18} sx={{ mx: 0.5 }} /> : null}
                        {(c.status === 'rendered' || c.status === 'published') ? (
                          <Tooltip title="Renderizar de novo (aplica a formatação/edição atual e substitui o arquivo)">
                            <span>
                              <IconButton size="small" color="primary" disabled={busy} onClick={() => withBusy(c.id, () => renderClip(c.id), 'Render na fila — vai substituir o arquivo.')}>
                                <MovieCreationIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        ) : null}
                        {c.status !== 'discarded' ? (
                          <Tooltip title="Descartar">
                            <span>
                              <IconButton size="small" disabled={busy} onClick={() => withBusy(c.id, () => discardClip(c.id))}>
                                <VisibilityOffIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        ) : null}
                        <Tooltip title="Remover recorte">
                          <span>
                            <IconButton size="small" color="error" disabled={busy} onClick={() => withBusy(c.id, () => deleteClip(c.id), 'Removido.')}>
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Stack>
                    </Box>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      )}

      <Dialog open={autoOpen} onClose={() => setAutoOpen(false)} maxWidth={showRules ? 'sm' : 'xs'} fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Produção automática (IA)</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            A IA analisa o vídeo, escolhe os melhores momentos e monta recortes
            <strong> completos</strong> — enquadramento, legenda animada, palavras de destaque e capa — e já aprova.
            As <strong>Regras de produção</strong> abaixo controlam o estilo e os elementos.
          </Typography>
          <TextField
            select
            fullWidth
            label="Quantos recortes"
            value={autoCount}
            onChange={(e) => setAutoCount(Number(e.target.value))}
            sx={{ mb: 2 }}
          >
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <MenuItem key={n} value={n}>{`${n} recortes`}</MenuItem>)}
          </TextField>
          <FormControlLabel
            control={<Switch checked={autoRender} onChange={(e) => setAutoRender(e.target.checked)} />}
            label="Renderizar automaticamente (já ficam prontos para baixar)"
          />
          <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1 }}>
            O render usa bastante CPU e roda em fila (um por vez). Sem marcar, os recortes ficam
            prontos para revisar e você renderiza quando quiser.
          </Typography>
          <Box sx={{ mt: 2 }}>
            <Link
              component="button"
              type="button"
              underline="hover"
              onClick={() => setShowRules((v) => !v)}
              sx={{
                display: 'inline-flex', alignItems: 'center', gap: 0.5, fontWeight: 700,
              }}
            >
              <TuneIcon sx={{ fontSize: 18 }} />
              {showRules ? 'Ocultar regras de produção' : 'Regras de produção (estilo, elementos)'}
            </Link>
            <Collapse in={showRules}>
              <Box sx={{ mt: 2 }}>
                <ProductionRulesForm rules={autoRules} onChange={setAutoRules} />
                <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1.5 }}>
                  Estas regras ficam salvas para <strong>este vídeo</strong>. Para mudar o padrão de todos, use a página de configurações.
                </Typography>
              </Box>
            </Collapse>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setAutoOpen(false)} color="inherit">Cancelar</Button>
          <Button
            variant="contained"
            startIcon={starting ? <CircularProgress size={16} color="inherit" /> : <AutoFixHighIcon />}
            onClick={startAuto}
            disabled={starting}
          >
            Produzir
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

export default ClipsPage;
