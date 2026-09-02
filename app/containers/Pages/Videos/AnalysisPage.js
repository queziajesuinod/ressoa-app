import React, { useState, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';
import { Helmet } from 'react-helmet';
import { useParams, useHistory } from 'react-router-dom';
import { alpha } from '@mui/material/styles';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Tooltip from '@mui/material/Tooltip';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import LinearProgress from '@mui/material/LinearProgress';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import BoltIcon from '@mui/icons-material/Bolt';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import DescriptionIcon from '@mui/icons-material/Description';
import ArticleIcon from '@mui/icons-material/Article';
import ScheduleIcon from '@mui/icons-material/Schedule';
import FavoriteIcon from '@mui/icons-material/Favorite';
import {
  fetchVideoAnalysis, generateVideoInsights, createClip,
} from '../../../utils/youtubeClient';

function fmt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function scoreColor(score) {
  if (score >= 80) return '#2BB673';
  if (score >= 55) return '#4C9AFF';
  if (score >= 30) return '#F5A623';
  return '#8892a6';
}

// Rótulos com acento + COR por emoção (o enum do backend é ASCII).
const EMOTION_LABELS = {
  alegria: 'Alegria',
  gratidao: 'Gratidão',
  esperanca: 'Esperança',
  amor: 'Amor',
  fe: 'Fé',
  inspiracao: 'Inspiração',
  surpresa: 'Surpresa',
  curiosidade: 'Curiosidade',
  tensao: 'Tensão',
  medo: 'Medo',
  tristeza: 'Tristeza',
  indignacao: 'Indignação',
  urgencia: 'Urgência',
  humor: 'Humor',
  seriedade: 'Seriedade',
  compaixao: 'Compaixão',
};
const EMOTION_COLORS = {
  alegria: '#F5A623',
  gratidao: '#2BB673',
  esperanca: '#22B8CF',
  amor: '#FF5C8A',
  fe: '#7C4DFF',
  inspiracao: '#FF8A3D',
  surpresa: '#9B51E0',
  curiosidade: '#4C9AFF',
  tensao: '#FF6B3D',
  medo: '#5A6472',
  tristeza: '#5B7FB0',
  indignacao: '#E53935',
  urgencia: '#FF3D57',
  humor: '#9CCC3C',
  seriedade: '#78849A',
  compaixao: '#3DB39E',
};
const HOOK_LABELS = {
  pergunta: 'Pergunta',
  afirmacao: 'Afirmação',
  historia: 'História',
  estatistica: 'Estatística',
  tensao: 'Tensão',
  ensino: 'Ensino',
  outro: 'Outro',
};
const emoLabel = (e) => EMOTION_LABELS[e] || (e ? String(e) : '');
const emoColor = (e) => EMOTION_COLORS[e] || '#8892a6';
const hookLabel = (t) => HOOK_LABELS[t] || (t ? String(t) : '');

// Card de métrica (entregável) com acento colorido, ícone tonal e número em destaque.
function StatCard({
  icon, count, label, color, onClick, ready,
}) {
  return (
    <Paper
      elevation={0}
      onClick={onClick}
      sx={{
        p: 2,
        borderRadius: 3,
        border: '1px solid',
        borderColor: 'divider',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        position: 'relative',
        overflow: 'hidden',
        cursor: onClick ? 'pointer' : 'default',
        opacity: ready ? 1 : 0.5,
        transition: 'transform .18s ease, box-shadow .18s ease',
        '&:hover': onClick ? { transform: 'translateY(-3px)', boxShadow: `0 12px 28px ${alpha(color, 0.25)}` } : {},
      }}
    >
      <Box sx={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 4, bgcolor: color,
      }}
      />
      <Box sx={{
        width: 42, height: 42, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(color, 0.15), color, mb: 0.5,
      }}
      >
        {icon}
      </Box>
      <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1 }}>{count}</Typography>
      <Typography variant="body2" color="textSecondary" sx={{ lineHeight: 1.25 }}>{label}</Typography>
    </Paper>
  );
}
StatCard.propTypes = {
  icon: PropTypes.node.isRequired,
  count: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  label: PropTypes.string.isRequired,
  color: PropTypes.string.isRequired,
  onClick: PropTypes.func,
  ready: PropTypes.bool,
};
StatCard.defaultProps = { count: 0, onClick: undefined, ready: true };

// Cabeçalho de seção com ícone tonal.
function SectionTitle({
  icon, color, title, count, hint
}) {
  return (
    <Stack direction="row" alignItems="center" spacing={1.25} sx={{ mb: 1.75, flexWrap: 'wrap', gap: 1 }}>
      <Box sx={{
        width: 34, height: 34, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(color, 0.15), color,
      }}
      >
        {icon}
      </Box>
      <Typography variant="h6" sx={{ fontWeight: 800 }}>{title}</Typography>
      {count !== undefined ? <Chip size="small" label={count} sx={{ fontWeight: 700 }} /> : null}
      {hint ? <Typography variant="caption" color="textSecondary" sx={{ ml: 0.5 }}>{hint}</Typography> : null}
    </Stack>
  );
}
SectionTitle.propTypes = {
  icon: PropTypes.node.isRequired,
  color: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  count: PropTypes.number,
  hint: PropTypes.string,
};
SectionTitle.defaultProps = { count: undefined, hint: null };

function AnalysisPage() {
  const { videoId } = useParams();
  const history = useHistory();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const [snack, setSnack] = useState({ open: false, msg: '', severity: 'success' });

  const notify = (msg, severity = 'success') => setSnack({ open: true, msg, severity });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchVideoAnalysis(videoId));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => { load(); }, [load]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const r = await generateVideoInsights(videoId);
      notify(`Análise pronta: ${(r.chapters || []).length} capítulo(s), ${(r.hooks || []).length} gancho(s) e ${(r.emotions || []).length} emoção(ões).`);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const clipFromRange = async (key, range) => {
    setBusyKey(key);
    try {
      const clip = await createClip(videoId, range);
      notify('Recorte criado — abrindo o editor para ajustar.');
      history.push(`/app/recortes/${clip.id}/editor`);
    } catch (err) {
      notify(err.message, 'error');
      setBusyKey(null);
    }
  };

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', p: 8 }}><CircularProgress /></Box>;
  }
  if (!data) return null;

  const {
    video, transcript, counts, chapters = [], hooks = [], emotions = [],
  } = data;
  const segmentsReady = transcript && transcript.segmentsReady;
  const hasInsights = chapters.length > 0 || hooks.length > 0 || emotions.length > 0;
  const maxIntensity = emotions.reduce((m, e) => Math.max(m, Number(e.intensity) || 0), 0) || 100;

  return (
    <div>
      <Helmet><title>Ressoa — Análise do vídeo</title></Helmet>

      <Button startIcon={<ArrowBackIcon />} onClick={() => history.goBack()} sx={{ mb: 1.5, ml: -1 }}>Voltar</Button>

      {/* HERO */}
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2.5, sm: 4 },
          mb: 3,
          borderRadius: 4,
          position: 'relative',
          overflow: 'hidden',
          border: '1px solid',
          borderColor: 'divider',
          background: (t) => `linear-gradient(135deg, ${alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.22 : 0.14)} 0%, ${alpha('#9B51E0', t.palette.mode === 'dark' ? 0.18 : 0.1)} 55%, ${alpha('#FF5C8A', t.palette.mode === 'dark' ? 0.16 : 0.08)} 100%)`,
        }}
      >
        <Box sx={{
          position: 'absolute', right: -40, top: -40, width: 200, height: 200, borderRadius: '50%', background: (t) => alpha(t.palette.primary.main, 0.12), filter: 'blur(8px)', pointerEvents: 'none',
        }}
        />
        <Stack direction="row" spacing={3} alignItems="flex-start" sx={{ position: 'relative', flexWrap: 'wrap', gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 260 }}>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
              <AutoAwesomeIcon sx={{ color: 'primary.main' }} />
              <Typography variant="overline" sx={{ fontWeight: 800, letterSpacing: 1.5, color: 'primary.main' }}>
                Resultado da análise
              </Typography>
            </Stack>
            <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15, mb: 1.25 }}>
              {video.title || 'Vídeo sem título'}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, mb: 2 }}>
              {video.durationSeconds ? <Chip size="small" icon={<ScheduleIcon sx={{ fontSize: 15 }} />} label={fmt(video.durationSeconds)} /> : null}
              {transcript ? (
                <Chip
                  size="small"
                  color={transcript.status === 'done' ? 'success' : 'default'}
                  variant={transcript.status === 'done' ? 'filled' : 'outlined'}
                  label={`Transcrição ${transcript.status === 'done' ? 'concluída' : transcript.status}`}
                />
              ) : null}
              {transcript && transcript.wordsReady ? <Chip size="small" variant="outlined" label="timecode por palavra" /> : null}
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ flexWrap: 'wrap', gap: 1.25 }}>
              <Button
                variant="contained"
                size="large"
                startIcon={generating ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
                onClick={handleGenerate}
                disabled={generating || !segmentsReady}
                sx={{ borderRadius: 2.5, px: 3, boxShadow: 'none' }}
              >
                {generating ? 'Analisando…' : hasInsights ? 'Regerar análise (IA)' : 'Analisar conteúdo (IA)'}
              </Button>
              <Tooltip title={segmentsReady ? 'Gera recortes completos (estilo + legenda + destaques + capa) automaticamente' : 'Transcreva o vídeo primeiro'}>
                <span>
                  <Button
                    variant="outlined"
                    size="large"
                    color="secondary"
                    startIcon={<AutoFixHighIcon />}
                    onClick={() => history.push(`/app/videos/${videoId}/recortes?auto=1`)}
                    disabled={!segmentsReady}
                    sx={{ borderRadius: 2.5, px: 3 }}
                  >
                    Produção automática
                  </Button>
                </span>
              </Tooltip>
            </Stack>
          </Box>
          {video.thumbnailUrl ? (
            <Box
              component="img"
              src={video.thumbnailUrl}
              alt=""
              sx={{
                width: 168, height: 94, objectFit: 'cover', borderRadius: 2.5, boxShadow: 3, display: { xs: 'none', sm: 'block' },
              }}
            />
          ) : null}
        </Stack>
      </Paper>

      {!segmentsReady ? (
        <Alert severity="info" sx={{ mb: 3, borderRadius: 2 }}>
          Este vídeo ainda não tem transcrição com marcação de tempo. Rode a transcrição (Whisper)
          para liberar capítulos, ganchos e recortes.
        </Alert>
      ) : null}

      {/* MÉTRICAS */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard icon={<BoltIcon />} count={counts.hooks} label="ganchos de retenção" color="#F5A623" ready={counts.hooks > 0} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard icon={<FavoriteIcon />} count={counts.emotions} label="picos de emoção" color="#FF5C8A" ready={counts.emotions > 0} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard icon={<MenuBookIcon />} count={counts.chapters} label="capítulos" color="#7C4DFF" ready={counts.chapters > 0} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard icon={<ContentCutIcon />} count={counts.clips.total} label="cortes verticais" color="#22B8CF" onClick={() => history.push(`/app/videos/${videoId}/recortes`)} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard icon={<DescriptionIcon />} count={counts.segments} label="trechos com timecode" color="#2BB673" onClick={transcript ? () => history.push(`/app/transcricoes/${transcript.id}`) : undefined} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <StatCard
            icon={<ArticleIcon />}
            count={transcript && transcript.hasSummary ? '✓' : '—'}
            label={transcript && transcript.hasSummary ? 'resumo pronto' : 'resumo pendente'}
            color="#8892a6"
            onClick={transcript ? () => history.push(`/app/transcricoes/${transcript.id}`) : undefined}
            ready={Boolean(transcript && transcript.hasSummary)}
          />
        </Grid>
      </Grid>

      {segmentsReady && !hasInsights ? (
        <Paper elevation={0} sx={{
          p: 6, textAlign: 'center', borderRadius: 4, border: '1px dashed', borderColor: 'divider', mb: 3,
        }}
        >
          <Box sx={{
            width: 64, height: 64, borderRadius: '50%', mx: 'auto', mb: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: (t) => alpha(t.palette.primary.main, 0.12), color: 'primary.main',
          }}
          >
            <AutoAwesomeIcon sx={{ fontSize: 32 }} />
          </Box>
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 0.5 }}>Descubra o potencial deste vídeo</Typography>
          <Typography color="textSecondary" sx={{ maxWidth: 480, mx: 'auto' }}>
            A IA separa em capítulos por tema, mapeia as emoções e encontra os ganchos de maior retenção —
            prontos para virar recorte.
          </Typography>
        </Paper>
      ) : null}

      {/* MAPA DE EMOÇÕES */}
      {emotions.length ? (
        <Box sx={{ mb: 3 }}>
          <SectionTitle icon={<FavoriteIcon />} color="#FF5C8A" title="Mapa de emoções" count={emotions.length} hint="clique para recortar o momento" />
          <Paper elevation={0} sx={{
            p: { xs: 1.5, sm: 2 }, borderRadius: 3, border: '1px solid', borderColor: 'divider',
          }}
          >
            <Stack spacing={0.5}>
              {emotions.map((em, i) => {
                const key = `emo-${i}`;
                const busy = busyKey === key;
                const c = emoColor(em.emotion);
                const pct = Math.round(((Number(em.intensity) || 0) / maxIntensity) * 100);
                return (
                  <Box
                    key={key}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 1.5, p: 1, borderRadius: 2, transition: 'background-color .12s ease', '&:hover': { bgcolor: alpha(c, 0.08) },
                    }}
                  >
                    <Box sx={{
                      width: 118, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1,
                    }}
                    >
                      <Box sx={{
                        width: 10, height: 10, borderRadius: '50%', bgcolor: c, flexShrink: 0,
                      }}
                      />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.1 }} noWrap>{emoLabel(em.emotion)}</Typography>
                        {em.theme ? <Typography variant="caption" color="textSecondary" noWrap>{em.theme}</Typography> : null}
                      </Box>
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <LinearProgress
                        variant="determinate"
                        value={pct}
                        sx={{
                          height: 10, borderRadius: 5, bgcolor: alpha(c, 0.15), '& .MuiLinearProgress-bar': { bgcolor: c, borderRadius: 5 },
                        }}
                      />
                      {em.quote ? (
                        <Typography variant="caption" color="textSecondary" noWrap title={em.quote} sx={{ display: 'block', mt: 0.25 }}>“{em.quote}”</Typography>
                      ) : null}
                    </Box>
                    <Typography variant="body2" sx={{
                      fontWeight: 800, color: c, width: 34, textAlign: 'right', flexShrink: 0
                    }}>{em.intensity}</Typography>
                    <Tooltip title="Criar recorte deste momento">
                      <span>
                        <Button
                          size="small"
                          startIcon={busy ? <CircularProgress size={14} /> : <ContentCutIcon />}
                          disabled={busy}
                          onClick={() => clipFromRange(key, {
                            startSeconds: em.startSeconds,
                            endSeconds: em.endSeconds,
                            title: em.quote ? em.quote.slice(0, 80) : em.theme,
                            caption: em.quote || null,
                            reason: em.theme ? `Emoção: ${emoLabel(em.emotion)} — ${em.theme}` : `Emoção: ${emoLabel(em.emotion)}`,
                          })}
                          sx={{ flexShrink: 0, color: c }}
                        >
                          Recortar
                        </Button>
                      </span>
                    </Tooltip>
                  </Box>
                );
              })}
            </Stack>
          </Paper>
        </Box>
      ) : null}

      <Grid container spacing={3}>
        {/* GANCHOS */}
        {hooks.length ? (
          <Grid item xs={12} md={6}>
            <SectionTitle icon={<BoltIcon />} color="#F5A623" title="Ganchos de retenção" count={hooks.length} />
            <Stack spacing={1.5}>
              {hooks.map((h, i) => {
                const key = `hook-${i}`;
                const busy = busyKey === key;
                const c = scoreColor(h.score);
                return (
                  <Paper key={key} elevation={0} sx={{
                    p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider', display: 'flex', gap: 1.5,
                  }}
                  >
                    <Box sx={{
                      width: 46, height: 46, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, color: '#fff', bgcolor: c, fontSize: 16,
                    }}
                    >
                      {h.score}
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
                        {h.type ? <Chip size="small" variant="outlined" label={hookLabel(h.type)} /> : null}
                        <Chip size="small" variant="outlined" icon={<ScheduleIcon sx={{ fontSize: 14 }} />} label={`${fmt(h.startSeconds)}–${fmt(h.endSeconds)}`} />
                      </Stack>
                      {h.quote ? <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>“{h.quote}”</Typography> : null}
                      {h.reason ? <Typography variant="caption" color="textSecondary" sx={{ fontStyle: 'italic' }}>{h.reason}</Typography> : null}
                      <Box sx={{ mt: 1 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={busy ? <CircularProgress size={14} /> : <ContentCutIcon />}
                          disabled={busy}
                          onClick={() => clipFromRange(key, {
                            startSeconds: h.startSeconds,
                            endSeconds: h.endSeconds,
                            title: h.quote ? h.quote.slice(0, 80) : null,
                            caption: h.quote || null,
                            reason: h.reason || null,
                          })}
                        >
                          Virar recorte
                        </Button>
                      </Box>
                    </Box>
                  </Paper>
                );
              })}
            </Stack>
          </Grid>
        ) : null}

        {/* CAPÍTULOS — timeline */}
        {chapters.length ? (
          <Grid item xs={12} md={6}>
            <SectionTitle icon={<MenuBookIcon />} color="#7C4DFF" title="Capítulos por tema" count={chapters.length} />
            <Box sx={{ position: 'relative', pl: 3 }}>
              <Box sx={{
                position: 'absolute', left: 7, top: 6, bottom: 6, width: 2, bgcolor: (t) => alpha('#7C4DFF', t.palette.mode === 'dark' ? 0.35 : 0.2),
              }}
              />
              <Stack spacing={1.5}>
                {chapters.map((ch, i) => {
                  const key = `chap-${i}`;
                  const busy = busyKey === key;
                  return (
                    <Box key={key} sx={{ position: 'relative' }}>
                      <Box sx={{
                        position: 'absolute', left: -22, top: 16, width: 12, height: 12, borderRadius: '50%', bgcolor: '#7C4DFF', border: '2px solid', borderColor: 'background.paper', boxShadow: `0 0 0 3px ${alpha('#7C4DFF', 0.15)}`,
                      }}
                      />
                      <Paper elevation={0} sx={{
                        p: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider',
                      }}
                      >
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
                          <Chip size="small" variant="outlined" icon={<ScheduleIcon sx={{ fontSize: 14 }} />} label={`${fmt(ch.startSeconds)}–${fmt(ch.endSeconds)}`} />
                          {ch.theme ? <Chip size="small" label={ch.theme} sx={{ bgcolor: alpha('#7C4DFF', 0.12), color: '#7C4DFF', fontWeight: 600 }} /> : null}
                        </Stack>
                        <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>{ch.title}</Typography>
                        {ch.summary ? <Typography variant="body2" color="textSecondary" sx={{ mt: 0.25 }}>{ch.summary}</Typography> : null}
                        <Box sx={{ mt: 1.25 }}>
                          <Tooltip title="Cria um recorte com a essência deste tema (~30-90s) para ajustar no editor">
                            <span>
                              <Button
                                size="small"
                                variant="outlined"
                                startIcon={busy ? <CircularProgress size={14} /> : <ContentCutIcon />}
                                disabled={busy}
                                onClick={() => clipFromRange(key, {
                                  startSeconds: Number.isFinite(ch.clipStart) ? ch.clipStart : ch.startSeconds,
                                  endSeconds: Number.isFinite(ch.clipEnd) ? ch.clipEnd : ch.endSeconds,
                                  title: ch.title ? ch.title.slice(0, 80) : null,
                                })}
                              >
                                Recortar essência
                              </Button>
                            </span>
                          </Tooltip>
                        </Box>
                      </Paper>
                    </Box>
                  );
                })}
              </Stack>
            </Box>
          </Grid>
        ) : null}
      </Grid>

      {generating ? <LinearProgress sx={{ mt: 3, borderRadius: 1 }} /> : null}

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

export default AnalysisPage;
