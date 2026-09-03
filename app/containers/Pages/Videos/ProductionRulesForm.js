import React from 'react';
import PropTypes from 'prop-types';
import { alpha } from '@mui/material/styles';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Slider from '@mui/material/Slider';
import Divider from '@mui/material/Divider';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';

const FONTS = ['Montserrat', 'Anton', 'Bebas Neue', 'Oswald', 'Poppins', 'Archivo Black', 'Impact', 'Arial Black'];
const POSITIONS = [['superior', 'Topo'], ['centro', 'Centro'], ['inferior', 'Rodapé']];
const DENSITIES = [['low', 'Poucos'], ['medium', 'Equilibrado'], ['high', 'Intenso']];

// Defaults espelhando o backend (videoSettingsService.DEFAULT_RULES) — usado se vier vazio.
export const EMPTY_RULES = {
  clips: { count: 5, minSeconds: 15, maxSeconds: 60 },
  style: {
    lockStyle: false, fontFamily: null, color: null, position: null, captionEngine: null, textBehindSubject: null, background: null,
  },
  elements: {
    dynamicCaption: true, emphasis: true, emphasisDensity: 'medium', motion: false, cover: true,
  },
};

const DENS_LABEL = { low: 'poucos', medium: 'equilibrado', high: 'intenso' };

// Mini-prévia 9:16 do que as regras produzem: legenda no estilo escolhido + selos dos elementos.
function RulesPreview({ rules }) {
  const s = rules.style || {};
  const el = rules.elements || {};
  const c = rules.clips || {};
  const font = s.fontFamily || 'Montserrat';
  const color = s.color || '#FFFFFF';
  const pos = s.position || 'inferior';
  const bg = s.background;
  const posSx = pos === 'superior'
    ? { top: '8%' }
    : pos === 'centro' ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: '8%' };
  return (
    <Paper
      variant="outlined"
      sx={{
        p: 1.5, borderRadius: 3, display: 'flex', gap: 1.5, alignItems: 'center',
      }}
    >
      <Box sx={{
        width: 104, aspectRatio: '9 / 16', borderRadius: 2, position: 'relative', overflow: 'hidden', bgcolor: '#11131c', flexShrink: 0, border: '1px solid', borderColor: 'divider',
      }}
      >
        <Box sx={{ position: 'absolute', inset: 0, background: 'linear-gradient(160deg,#2a2a4e,#11131c)' }} />
        {el.cover ? (
          <Box sx={{
            position: 'absolute', top: 4, left: 4, fontSize: 7, fontWeight: 800, px: 0.4, borderRadius: 0.5, bgcolor: 'rgba(255,255,255,.85)', color: '#111',
          }}
          >
            CAPA
          </Box>
        ) : null}
        {el.emphasis ? (
          <Box sx={{
            position: 'absolute', top: '25%', left: '50%', transform: 'translateX(-50%)', fontFamily: `'${font}'`, fontWeight: 900, fontSize: 13, color: '#FFE14D', textShadow: '0 1px 2px #000', whiteSpace: 'nowrap',
          }}
          >
            PALAVRA
          </Box>
        ) : null}
        {el.motion ? (
          <Box sx={{
            position: 'absolute', left: '6%', bottom: '25%', px: 0.5, py: 0.15, borderRadius: 0.5, bgcolor: '#7635DE', color: '#fff', fontSize: 6.5, fontWeight: 800,
          }}
          >
            TARJA
          </Box>
        ) : null}
        <Box sx={{
          position: 'absolute', left: 0, right: 0, textAlign: 'center', px: '6%', ...posSx,
        }}
        >
          <Box
            component="span"
            sx={{
              display: 'inline-block', fontFamily: `'${font}'`, fontWeight: 800, fontSize: 9, lineHeight: 1.15, color, bgcolor: bg && bg.enabled ? alpha(bg.color || '#000', bg.opacity != null ? bg.opacity : 0.55) : 'transparent', px: 0.4, borderRadius: 0.5, textShadow: bg && bg.enabled ? 'none' : '0 1px 3px #000',
            }}
          >
            legenda de exemplo
          </Box>
        </Box>
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 800, display: 'block', mb: 0.75 }}>Prévia das regras</Typography>
        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          <Chip size="small" label={`${c.count} recortes`} />
          <Chip size="small" variant="outlined" label={`${c.minSeconds}–${c.maxSeconds}s`} />
          <Chip size="small" variant="outlined" label={s.lockStyle ? `${s.fontFamily || 'fonte'} · travado` : (s.fontFamily || 'fonte: IA')} />
          {el.dynamicCaption ? null : <Chip size="small" variant="outlined" label="legenda simples" />}
          {el.emphasis ? <Chip size="small" color="primary" label={`destaques: ${DENS_LABEL[el.emphasisDensity] || 'equilibrado'}`} /> : <Chip size="small" variant="outlined" label="sem destaques" />}
          {el.motion ? <Chip size="small" color="secondary" label="motion" /> : null}
          {el.cover ? <Chip size="small" variant="outlined" label="capa" /> : null}
        </Stack>
      </Box>
    </Paper>
  );
}
RulesPreview.propTypes = { rules: PropTypes.object.isRequired };

function Section({ title, hint, children }) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{title}</Typography>
      {hint ? <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mb: 1 }}>{hint}</Typography> : null}
      <Box sx={{ mt: hint ? 0 : 1 }}>{children}</Box>
    </Box>
  );
}
Section.propTypes = { title: PropTypes.string.isRequired, hint: PropTypes.string, children: PropTypes.node.isRequired };
Section.defaultProps = { hint: null };

// Editor estruturado das Regras de Produção. Controlado: recebe `rules` e emite `onChange`.
function ProductionRulesForm({ rules, onChange }) {
  const r = rules || EMPTY_RULES;
  const clips = r.clips || EMPTY_RULES.clips;
  const style = r.style || EMPTY_RULES.style;
  const elements = r.elements || EMPTY_RULES.elements;

  const setClips = (p) => onChange({ ...r, clips: { ...clips, ...p } });
  const setStyle = (p) => onChange({ ...r, style: { ...style, ...p } });
  const setEl = (p) => onChange({ ...r, elements: { ...elements, ...p } });

  const behind = style.textBehindSubject === true ? 'yes' : style.textBehindSubject === false ? 'no' : '';
  const bgOn = !!style.background;

  return (
    <Stack spacing={2.5} divider={<Divider flexItem />}>
      <RulesPreview rules={r} />

      {/* Trechos */}
      <Section title="Trechos" hint="Quantos recortes e a faixa de duração que a IA deve mirar.">
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', gap: 1 }}>
          <TextField select size="small" label="Quantidade" value={clips.count} onChange={(e) => setClips({ count: Number(e.target.value) })} sx={{ width: 120 }}>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
          </TextField>
          <TextField type="number" size="small" label="Mín (s)" value={clips.minSeconds} onChange={(e) => setClips({ minSeconds: Number(e.target.value) })} sx={{ width: 100 }} inputProps={{ min: 5, max: 180 }} />
          <TextField type="number" size="small" label="Máx (s)" value={clips.maxSeconds} onChange={(e) => setClips({ maxSeconds: Number(e.target.value) })} sx={{ width: 100 }} inputProps={{ min: 8, max: 180 }} />
        </Stack>
      </Section>

      {/* Estilo padrão */}
      <Section title="Estilo padrão da legenda" hint="Deixe em “IA decide” para variar, ou fixe para manter a identidade em todos os recortes.">
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', gap: 1 }}>
            <TextField select size="small" label="Fonte" value={style.fontFamily || ''} onChange={(e) => setStyle({ fontFamily: e.target.value || null })} sx={{ minWidth: 150 }}>
              <MenuItem value="">IA decide</MenuItem>
              {FONTS.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Posição" value={style.position || ''} onChange={(e) => setStyle({ position: e.target.value || null })} sx={{ minWidth: 130 }}>
              <MenuItem value="">IA decide</MenuItem>
              {POSITIONS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Linhas" value={style.maxLines || ''} onChange={(e) => setStyle({ maxLines: e.target.value ? Number(e.target.value) : null })} sx={{ minWidth: 120 }}>
              <MenuItem value="">IA decide</MenuItem>
              <MenuItem value={1}>1 linha</MenuItem>
              <MenuItem value={2}>2 linhas</MenuItem>
            </TextField>
            <TextField select size="small" label="Motor" value={style.captionEngine || ''} onChange={(e) => setStyle({ captionEngine: e.target.value || null })} sx={{ minWidth: 130 }}>
              <MenuItem value="">Padrão</MenuItem>
              <MenuItem value="libass">libass</MenuItem>
              <MenuItem value="remotion">Remotion</MenuItem>
            </TextField>
            <TextField select size="small" label="Texto atrás" value={behind} onChange={(e) => setStyle({ textBehindSubject: e.target.value === 'yes' ? true : e.target.value === 'no' ? false : null })} sx={{ minWidth: 130 }}>
              <MenuItem value="">IA decide</MenuItem>
              <MenuItem value="yes">Sim</MenuItem>
              <MenuItem value="no">Não</MenuItem>
            </TextField>
          </Stack>
          <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <FormControlLabel
              control={<Switch size="small" checked={style.color != null} onChange={(e) => setStyle({ color: e.target.checked ? '#FFFFFF' : null })} />}
              label="Cor fixa"
            />
            {style.color != null ? (
              <TextField type="color" size="small" label="Cor" value={style.color} onChange={(e) => setStyle({ color: e.target.value.toUpperCase() })} sx={{ width: 64 }} />
            ) : null}
            <FormControlLabel
              control={<Switch size="small" checked={bgOn} onChange={(e) => setStyle({ background: e.target.checked ? { enabled: true, color: '#000000', opacity: 0.55 } : null })} />}
              label="Fundo fixo"
            />
            {bgOn ? (
              <>
                <TextField type="color" size="small" label="Fundo" value={style.background.color || '#000000'} onChange={(e) => setStyle({ background: { ...style.background, color: e.target.value.toUpperCase() } })} sx={{ width: 64 }} />
                <Box sx={{ width: 120 }}>
                  <Typography variant="caption" color="textSecondary">{`Opacidade ${Math.round((style.background.opacity != null ? style.background.opacity : 0.55) * 100)}%`}</Typography>
                  <Slider size="small" min={0} max={1} step={0.05} value={Number(style.background.opacity != null ? style.background.opacity : 0.55)} onChange={(_, v) => setStyle({ background: { ...style.background, opacity: v } })} />
                </Box>
              </>
            ) : null}
          </Stack>
          <FormControlLabel
            control={<Switch size="small" checked={!!style.lockStyle} onChange={(e) => setStyle({ lockStyle: e.target.checked })} />}
            label="Não usar a IA de estilo (usar só o que está fixado acima)"
          />
        </Stack>
      </Section>

      {/* Elementos */}
      <Section title="Elementos" hint="Ligue/desligue o que entra em cada recorte — para não poluir (ou dar mais vida).">
        <Stack spacing={0.5}>
          <FormControlLabel control={<Switch size="small" checked={!!elements.dynamicCaption} onChange={(e) => setEl({ dynamicCaption: e.target.checked })} />} label="Legenda com estilo por trecho (edição dinâmica)" />
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <FormControlLabel control={<Switch size="small" checked={!!elements.emphasis} onChange={(e) => setEl({ emphasis: e.target.checked })} />} label="Palavras de destaque" />
            {elements.emphasis ? (
              <TextField select size="small" label="Densidade" value={elements.emphasisDensity || 'medium'} onChange={(e) => setEl({ emphasisDensity: e.target.value })} sx={{ width: 150 }}>
                {DENSITIES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
              </TextField>
            ) : null}
          </Stack>
          <FormControlLabel control={<Switch size="small" checked={!!elements.motion} onChange={(e) => setEl({ motion: e.target.checked })} />} label="Motion (tarjas / chips) — a IA sugere onde faz sentido" />
          <FormControlLabel control={<Switch size="small" checked={!!elements.cover} onChange={(e) => setEl({ cover: e.target.checked })} />} label="Capa automática (frame do recorte)" />
        </Stack>
      </Section>
    </Stack>
  );
}
ProductionRulesForm.propTypes = {
  rules: PropTypes.object,
  onChange: PropTypes.func.isRequired,
};
ProductionRulesForm.defaultProps = { rules: null };

export default ProductionRulesForm;
