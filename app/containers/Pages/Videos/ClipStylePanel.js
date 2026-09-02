import React, { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Slider from '@mui/material/Slider';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import CircularProgress from '@mui/material/CircularProgress';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import OpenWithIcon from '@mui/icons-material/OpenWith';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import {
  suggestClipStyle, fetchClipSourceFrame, detectSpeaker, fetchHighlightSuggestions,
} from '../../../utils/youtubeClient';
import CropOverlay from './CropOverlay';

// Espelha o DEFAULT_STYLE do backend (videoClipStyleService).
export const DEFAULT_STYLE = {
  layout: 'cheio',
  caption: {
    fontFamily: 'Montserrat',
    fontSize: 64,
    color: '#FFFFFF',
    weight: 'bold',
    position: 'inferior',
    uppercase: false,
    animation: 'nenhuma',
    wordScale: 1.15,
    maxLines: 2,
    maxCharsPerLine: 0,
    background: { enabled: true, color: '#000000', opacity: 0.55 },
    highlight: {
      enabled: false, color: '#FFE14D', fontFamily: '', fontScale: 1, breakLine: false, words: [],
    },
  },
  speakerCrop: null,
  slideCrop: null,
  audio: { enhance: false },
  captionEngine: null, // 'libass' | 'remotion' | null (padrão do .env)
  textBehindSubject: false, // texto atrás da pessoa (matting no render)
};

const LAYOUTS = [
  { value: 'slide', label: 'Slide completo (sem cortar)' },
  { value: 'empilhado', label: 'Empilhado (slide + orador)' },
  { value: 'foco-orador', label: 'Foco no orador' },
  { value: 'cheio', label: 'Tela cheia (corta laterais)' },
  { value: 'dinamico', label: 'Dinâmico' },
];
const SPEAKER_PRESETS = [
  {
    label: 'Direita',
    crop: {
      x: 0.7, y: 0.32, w: 0.3, h: 0.5
    }
  },
  {
    label: 'Inf. direita',
    crop: {
      x: 0.66, y: 0.6, w: 0.34, h: 0.4
    }
  },
  {
    label: 'Inf. esquerda',
    crop: {
      x: 0, y: 0.6, w: 0.34, h: 0.4
    }
  },
  {
    label: 'Sup. direita',
    crop: {
      x: 0.7, y: 0, w: 0.3, h: 0.45
    }
  },
  {
    label: 'Centro',
    crop: {
      x: 0.3, y: 0.25, w: 0.4, h: 0.5
    }
  },
];
const POSITIONS = [
  { value: 'superior', label: 'Topo' },
  { value: 'centro', label: 'Centro' },
  { value: 'inferior', label: 'Rodapé' },
];
// Presets de legenda (aplicam só à legenda; mantêm layout/enquadramento/áudio).
// "Redes" reproduz o visual de Reels: caixa alta, negrito, palavra-a-palavra e caixa
// de destaque colorida na palavra-chave (auto-preenchida por sugestão).
const CAPTION_PRESETS = [
  {
    key: 'redes',
    label: 'Redes (impacto)',
    autoHighlight: true,
    caption: {
      weight: 'bold',
      uppercase: true,
      animation: 'palavra',
      color: '#FFFFFF',
      position: 'inferior',
      maxLines: 2,
      background: { enabled: true, color: '#000000', opacity: 0.5 },
      highlight: {
        enabled: true, color: '#FFE14D', fontScale: 1.1, breakLine: false
      },
    },
  },
  {
    key: 'legenda',
    label: 'Legenda limpa',
    caption: {
      weight: 'normal',
      uppercase: false,
      animation: 'nenhuma',
      color: '#FFFFFF',
      position: 'inferior',
      maxLines: 2,
      background: { enabled: true, color: '#000000', opacity: 0.55 },
      highlight: { enabled: false },
    },
  },
  {
    key: 'karaoke',
    label: 'Karaokê',
    caption: {
      weight: 'bold',
      uppercase: false,
      animation: 'karaoke',
      position: 'centro',
      maxLines: 2,
      highlight: { enabled: true, color: '#FFE14D' },
    },
  },
];
const ANIMATIONS = [
  { value: 'nenhuma', label: 'Nenhuma' },
  { value: 'fade', label: 'Fade (bloco)' },
  { value: 'palavra', label: 'Palavra a palavra' },
  { value: 'pop', label: 'Pop (stamp)' },
  { value: 'bounce', label: 'Bounce (mola)' },
  { value: 'slide', label: 'Slide (sobe)' },
  { value: 'impacto', label: 'Impacto (palavra gigante)' },
  { value: 'karaoke', label: 'Karaokê (preenche)' },
];
// Animações palavra-a-palavra usam o "tamanho da palavra ativa" (wordScale).
const WORD_ANIMS = ['palavra', 'pop', 'bounce', 'slide', 'impacto'];

export function mergeStyle(saved) {
  const s = saved || {};
  const cap = s.caption || {};
  const bg = cap.background || {};
  const hl = cap.highlight || {};
  return {
    ...DEFAULT_STYLE,
    ...s,
    caption: {
      ...DEFAULT_STYLE.caption,
      ...cap,
      background: { ...DEFAULT_STYLE.caption.background, ...bg },
      highlight: { ...DEFAULT_STYLE.caption.highlight, ...hl, words: Array.isArray(hl.words) ? hl.words : [] },
    },
    audio: { ...DEFAULT_STYLE.audio, ...(s.audio || {}) },
  };
}

// Formulário de estilo/legenda/recorte CONTROLADO (a prévia 9:16 fica no ClipPreview).
function ClipStylePanel({
  clip, plan, setPlan, notify, windowStart, windowEnd,
}) {
  const [sourceImg, setSourceImg] = useState(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [cropTarget, setCropTarget] = useState('speaker');
  const [suggesting, setSuggesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  // Palavras de destaque
  const [hlSuggest, setHlSuggest] = useState([]);
  const [hlLoading, setHlLoading] = useState(false);
  const [hlInput, setHlInput] = useState('');

  const clipId = clip && clip.id;
  useEffect(() => { setSourceImg(null); setHlSuggest([]); }, [clipId]);

  const setCap = (field, value) => setPlan((p) => ({ ...p, caption: { ...p.caption, [field]: value } }));
  const setBg = (field, value) => setPlan((p) => ({
    ...p, caption: { ...p.caption, background: { ...p.caption.background, [field]: value } },
  }));
  const setCrop = (key, axis, value) => setPlan((p) => {
    const cur = p[key] || {
      x: 0, y: 0, w: 1, h: 1
    };
    return { ...p, [key]: { ...cur, [axis]: Math.max(0, Math.min(1, Number(value))) } };
  });
  const setCropObj = (key, cropVal) => setPlan((p) => ({ ...p, [key]: cropVal }));
  const setSpeakerPreset = (crop) => setPlan((p) => ({ ...p, speakerCrop: { ...crop } }));

  const loadSourceFrame = async () => {
    if (!clipId) return;
    setSourceLoading(true);
    try {
      const data = await fetchClipSourceFrame(clipId, { start: windowStart, end: windowEnd });
      setSourceImg(data.image);
    } catch (err) { notify(err.message, 'error'); } finally { setSourceLoading(false); }
  };

  const handleDetect = async () => {
    if (!clipId) return;
    setDetecting(true);
    try {
      const data = await detectSpeaker(clipId);
      setCropObj('speakerCrop', data.speakerCrop);
      notify('Orador centralizado pela detecção de rosto.', 'success');
    } catch (err) { notify(err.message, 'error'); } finally { setDetecting(false); }
  };

  const handleSuggest = async () => {
    if (!clipId) return;
    setSuggesting(true);
    try {
      const data = await suggestClipStyle(clipId);
      setPlan((p) => mergeStyle({ ...data.plan, audio: p.audio }));
      notify('Estilo sugerido pela IA. Revise e salve.', 'success');
    } catch (err) { notify(err.message, 'error'); } finally { setSuggesting(false); }
  };

  const cap = plan.caption;
  const hl = cap.highlight || DEFAULT_STYLE.caption.highlight;
  const setHl = (field, value) => setPlan((p) => ({
    ...p, caption: { ...p.caption, highlight: { ...(p.caption.highlight || {}), [field]: value } },
  }));
  const hasWord = (w) => hl.words.some((x) => x.toLowerCase() === w.toLowerCase());
  const toggleWord = (w) => setPlan((p) => {
    const cur = (p.caption.highlight && p.caption.highlight.words) || [];
    const exists = cur.some((x) => x.toLowerCase() === w.toLowerCase());
    const words = exists ? cur.filter((x) => x.toLowerCase() !== w.toLowerCase()) : [...cur, w];
    return { ...p, caption: { ...p.caption, highlight: { ...p.caption.highlight, words } } };
  });
  const addWord = () => {
    const w = hlInput.trim();
    if (w && !hasWord(w)) toggleWord(w);
    setHlInput('');
  };
  const loadHlSuggestions = async () => {
    if (!clipId) return;
    setHlLoading(true);
    try { setHlSuggest(await fetchHighlightSuggestions(clipId)); } catch (err) { notify(err.message, 'error'); } finally { setHlLoading(false); }
  };

  // Aplica um preset de legenda (mescla na legenda atual; preserva layout/enquadramento).
  const applyPreset = async (preset) => {
    setPlan((p) => ({
      ...p,
      caption: {
        ...p.caption,
        ...preset.caption,
        background: { ...p.caption.background, ...(preset.caption.background || {}) },
        highlight: { ...p.caption.highlight, ...(preset.caption.highlight || {}) },
      },
    }));
    notify(`Preset “${preset.label}” aplicado.`, 'success');
    if (preset.autoHighlight && clipId) {
      try {
        const words = await fetchHighlightSuggestions(clipId);
        if (words && words.length) {
          setHlSuggest(words);
          setPlan((p) => ({
            ...p,
            caption: {
              ...p.caption,
              highlight: { ...p.caption.highlight, enabled: true, words: words.slice(0, 4) },
            },
          }));
        }
      } catch (err) { /* sugestão é opcional */ }
    }
  };

  const needsSpeaker = plan.layout === 'empilhado' || plan.layout === 'foco-orador' || plan.layout === 'dinamico';
  const needsSlide = plan.layout === 'empilhado' || plan.layout === 'slide' || plan.layout === 'dinamico';
  const activeCropKey = (needsSpeaker && !needsSlide) ? 'speakerCrop'
    : (!needsSpeaker && needsSlide) ? 'slideCrop'
      : (cropTarget === 'slide' ? 'slideCrop' : 'speakerCrop');
  const activeCropVal = activeCropKey === 'slideCrop'
    ? (plan.slideCrop || {
      x: 0, y: 0, w: 1, h: 1
    })
    : (plan.speakerCrop || {
      x: 0.66, y: 0.62, w: 0.34, h: 0.38
    });

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="subtitle2" color="textSecondary" sx={{ mb: 0.75 }}>Presets de legenda</Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
          {CAPTION_PRESETS.map((pr) => (
            <Button key={pr.key} size="small" variant="outlined" onClick={() => applyPreset(pr)}>{pr.label}</Button>
          ))}
        </Stack>
      </Box>

      <Stack direction="row" spacing={1} alignItems="center">
        <TextField select label="Enquadramento (layout)" value={plan.layout} onChange={(e) => setPlan((p) => ({ ...p, layout: e.target.value }))} size="small" sx={{ flex: 1, minWidth: 200 }}>
          {LAYOUTS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
        </TextField>
        <Button startIcon={suggesting ? <CircularProgress size={16} /> : <AutoAwesomeIcon />} onClick={handleSuggest} disabled={suggesting}>Sugerir (IA)</Button>
      </Stack>

      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField
          select
          label="Motor da legenda"
          value={plan.captionEngine || ''}
          onChange={(e) => setPlan((p) => ({ ...p, captionEngine: e.target.value || null }))}
          size="small"
          sx={{ minWidth: 210 }}
        >
          <MenuItem value="">Padrão do servidor</MenuItem>
          <MenuItem value="libass">libass (rápido)</MenuItem>
          <MenuItem value="remotion">Remotion (motion pro)</MenuItem>
        </TextField>
        <Typography variant="caption" color="textSecondary" sx={{ flex: 1, minWidth: 180 }}>
          Remotion = animações ricas (springs, cor por trecho, palavra gigante) no render final; é mais pesado.
        </Typography>
      </Stack>

      <Box sx={{
        p: 1.25, borderRadius: 2, bgcolor: 'action.hover',
      }}
      >
        <FormControlLabel
          control={(
            <Switch
              checked={!!plan.textBehindSubject}
              onChange={(e) => setPlan((p) => ({ ...p, textBehindSubject: e.target.checked }))}
            />
          )}
          label="Texto atrás do sujeito (recorta a pessoa)"
        />
        <Typography variant="caption" color="textSecondary" sx={{ display: 'block' }}>
          A legenda fica ATRÁS da pessoa (a IA recorta o sujeito quadro a quadro no render). Só faz sentido
          com uma pessoa em cena; deixa o render bem mais lento e exige o matting instalado no servidor.
        </Typography>
      </Box>

      <Typography variant="subtitle2" color="textSecondary">Legenda</Typography>
      <Grid container spacing={2}>
        <Grid item xs={12} sm={7}><TextField label="Fonte" value={cap.fontFamily} onChange={(e) => setCap('fontFamily', e.target.value)} size="small" fullWidth /></Grid>
        <Grid item xs={6} sm={5}><TextField label="Tamanho" type="number" value={cap.fontSize} onChange={(e) => setCap('fontSize', Number(e.target.value))} size="small" fullWidth /></Grid>
        <Grid item xs={6} sm={3}>
          <TextField select label="Peso" value={cap.weight} onChange={(e) => setCap('weight', e.target.value)} size="small" fullWidth>
            <MenuItem value="normal">Normal</MenuItem>
            <MenuItem value="bold">Negrito</MenuItem>
          </TextField>
        </Grid>
        <Grid item xs={6} sm={3}>
          <TextField select label="Posição" value={cap.position} onChange={(e) => setCap('position', e.target.value)} size="small" fullWidth>
            {POSITIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
        </Grid>
        <Grid item xs={6} sm={3}><TextField label="Cor do texto" type="color" value={cap.color} onChange={(e) => setCap('color', e.target.value.toUpperCase())} size="small" fullWidth /></Grid>
        <Grid item xs={6} sm={3}>
          <TextField select label="Animação" value={cap.animation} onChange={(e) => setCap('animation', e.target.value)} size="small" fullWidth>
            {ANIMATIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
        </Grid>
        <Grid item xs={6} sm={3}>
          <TextField select label="Máx. de linhas" value={cap.maxLines} onChange={(e) => setCap('maxLines', Number(e.target.value))} size="small" fullWidth>
            <MenuItem value={1}>1 linha</MenuItem>
            <MenuItem value={2}>2 linhas</MenuItem>
            <MenuItem value={3}>3 linhas</MenuItem>
          </TextField>
        </Grid>
        <Grid item xs={6} sm={3}>
          <TextField label="Chars/linha" type="number" helperText="0 = auto" value={cap.maxCharsPerLine} onChange={(e) => setCap('maxCharsPerLine', Math.max(0, Number(e.target.value)))} size="small" fullWidth />
        </Grid>
        <Grid item xs={12} sm={3}><FormControlLabel control={<Switch checked={cap.uppercase} onChange={(e) => setCap('uppercase', e.target.checked)} />} label="Caixa alta" /></Grid>
      </Grid>

      {WORD_ANIMS.includes(cap.animation) ? (
        <Box sx={{ maxWidth: 340 }}>
          <Typography variant="caption" color="textSecondary">
            {`Tamanho da palavra ativa: ${(Number(cap.wordScale) || 1.15).toFixed(2)}×`}
          </Typography>
          <Slider
            value={Number(cap.wordScale) || 1.15}
            onChange={(e, v) => setCap('wordScale', v)}
            min={1}
            max={1.8}
            step={0.05}
            size="small"
            marks={[{ value: 1, label: '1×' }, { value: 1.4, label: '1.4×' }, { value: 1.8, label: '1.8×' }]}
          />
        </Box>
      ) : null}

      <Stack direction="row" spacing={2} alignItems="center" sx={{ flexWrap: 'wrap' }}>
        <FormControlLabel control={<Switch checked={cap.background.enabled} onChange={(e) => setBg('enabled', e.target.checked)} />} label="Fundo / tarja" />
        {cap.background.enabled ? (
          <>
            <TextField label="Cor do fundo" type="color" value={cap.background.color} onChange={(e) => setBg('color', e.target.value.toUpperCase())} size="small" sx={{ width: 120 }} />
            <Box sx={{ width: 160 }}>
              <Typography variant="caption" color="textSecondary">Opacidade</Typography>
              <Slider value={cap.background.opacity} onChange={(e, v) => setBg('opacity', v)} min={0} max={1} step={0.05} size="small" />
            </Box>
          </>
        ) : null}
      </Stack>

      {/* Palavras de destaque */}
      <Box>
        <FormControlLabel
          control={<Switch checked={!!hl.enabled} onChange={(e) => setHl('enabled', e.target.checked)} />}
          label="Palavras/frases de destaque (cor/fonte próprias)"
        />
        {hl.enabled ? (
          <Stack spacing={1.5} sx={{ mt: 0.5, pl: 0.5 }}>
            <Stack direction="row" spacing={2} alignItems="flex-start" sx={{ flexWrap: 'wrap' }}>
              <TextField label="Cor do destaque" type="color" value={hl.color} onChange={(e) => setHl('color', e.target.value.toUpperCase())} size="small" sx={{ width: 120 }} />
              <TextField label="Fonte do destaque" placeholder="mesma da legenda" helperText="Vazio = mesma fonte da legenda" value={hl.fontFamily} onChange={(e) => setHl('fontFamily', e.target.value)} size="small" sx={{ minWidth: 200, flex: 1 }} />
            </Stack>
            <Stack direction="row" spacing={3} alignItems="center" sx={{ flexWrap: 'wrap' }}>
              <Box sx={{ width: 220 }}>
                <Typography variant="caption" color="textSecondary">{`Tamanho da palavra: ${Number(hl.fontScale || 1).toFixed(1)}×`}</Typography>
                <Slider value={Number(hl.fontScale) || 1} onChange={(e, v) => setHl('fontScale', v)} min={0.8} max={2} step={0.1} size="small" marks={[{ value: 1, label: '1×' }, { value: 2, label: '2×' }]} />
              </Box>
              <FormControlLabel
                control={<Switch checked={!!hl.breakLine} onChange={(e) => setHl('breakLine', e.target.checked)} />}
                label="Quebrar linha na palavra destacada"
              />
            </Stack>

            {hl.words.length ? (
              <Box>
                <Typography variant="caption" color="textSecondary">Destacadas (clique no × para remover):</Typography>
                <Box sx={{
                  display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5
                }}>
                  {hl.words.map((w) => (
                    <Chip key={w} label={w} size="small" onDelete={() => toggleWord(w)} sx={{ bgcolor: hl.color, color: '#1a1a1a', fontWeight: 700 }} />
                  ))}
                </Box>
              </Box>
            ) : (
              <Typography variant="caption" color="textSecondary">Nenhuma palavra/frase destacada ainda. Sugira ou adicione abaixo.</Typography>
            )}

            <Stack direction="row" spacing={1} alignItems="center">
              <TextField
                label="Adicionar palavra ou frase"
                value={hlInput}
                onChange={(e) => setHlInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addWord(); } }}
                size="small"
                sx={{ flex: 1 }}
              />
              <Button onClick={addWord} disabled={!hlInput.trim()}>Adicionar</Button>
              <Button
                variant="outlined"
                startIcon={hlLoading ? <CircularProgress size={14} /> : <AutoAwesomeIcon />}
                onClick={loadHlSuggestions}
                disabled={hlLoading}
              >
                Sugerir
              </Button>
            </Stack>

            {hlSuggest.length ? (
              <Box>
                <Typography variant="caption" color="textSecondary">Sugestões (clique para destacar):</Typography>
                <Box sx={{
                  display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5
                }}>
                  {hlSuggest.map((w) => (
                    <Chip
                      key={w}
                      label={w}
                      size="small"
                      variant={hasWord(w) ? 'filled' : 'outlined'}
                      color={hasWord(w) ? 'primary' : 'default'}
                      onClick={() => toggleWord(w)}
                    />
                  ))}
                </Box>
              </Box>
            ) : null}
          </Stack>
        ) : null}
      </Box>

      {(needsSpeaker || needsSlide) ? (
        <>
          <Typography variant="subtitle2" color="textSecondary">Enquadramento do orador / slide</Typography>
          {needsSpeaker ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Button size="small" variant="contained" color="secondary" startIcon={detecting ? <CircularProgress size={14} color="inherit" /> : <CenterFocusStrongIcon />} onClick={handleDetect} disabled={detecting}>
                Centralizar orador (IA)
              </Button>
              {SPEAKER_PRESETS.map((p) => (
                <Button key={p.label} size="small" variant="outlined" onClick={() => setSpeakerPreset(p.crop)}>{p.label}</Button>
              ))}
            </Stack>
          ) : null}

          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" startIcon={sourceLoading ? <CircularProgress size={14} /> : <OpenWithIcon />} onClick={loadSourceFrame} disabled={sourceLoading}>
              Ajustar arrastando
            </Button>
            {sourceImg && needsSpeaker && needsSlide ? (
              <>
                <Button size="small" variant={cropTarget === 'speaker' ? 'contained' : 'text'} onClick={() => setCropTarget('speaker')}>Orador</Button>
                <Button size="small" variant={cropTarget === 'slide' ? 'contained' : 'text'} onClick={() => setCropTarget('slide')}>Slide</Button>
              </>
            ) : null}
          </Stack>
          {sourceImg ? (
            <Box sx={{
              position: 'relative', width: '100%', maxWidth: 460, borderRadius: 1, overflow: 'hidden', userSelect: 'none'
            }}>
              <img src={sourceImg} alt="Frame do vídeo" style={{ display: 'block', width: '100%' }} draggable={false} />
              <CropOverlay crop={activeCropVal} onChange={(cr) => setCropObj(activeCropKey, cr)} color={activeCropKey === 'slideCrop' ? '#ffb300' : '#00e5ff'} />
            </Box>
          ) : null}

          <Grid container spacing={1}>
            {['x', 'y', 'w', 'h'].map((axis) => (
              <Grid item xs={3} key={axis}>
                <TextField label={`${activeCropKey === 'slideCrop' ? 'Slide' : 'Orador'} ${axis.toUpperCase()}`} type="number" inputProps={{ step: 0.01, min: 0, max: 1 }} value={activeCropVal[axis]} onChange={(e) => setCrop(activeCropKey, axis, e.target.value)} size="small" fullWidth />
              </Grid>
            ))}
          </Grid>
        </>
      ) : null}
    </Stack>
  );
}

ClipStylePanel.propTypes = {
  clip: PropTypes.object,
  plan: PropTypes.object.isRequired,
  setPlan: PropTypes.func.isRequired,
  notify: PropTypes.func.isRequired,
  windowStart: PropTypes.number,
  windowEnd: PropTypes.number,
};

ClipStylePanel.defaultProps = { clip: null, windowStart: undefined, windowEnd: undefined };

export default ClipStylePanel;
