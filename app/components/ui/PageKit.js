import React from 'react';
import PropTypes from 'prop-types';
import { alpha } from '@mui/material/styles';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

// ────────────────────────────────────────────────────────────────────────────
// Kit de UI compartilhado do Ressoa — dá identidade e consistência às telas:
// hero com gradiente por seção, cards de métrica, títulos de seção, estados
// vazios e cards de opção. Tema-aware (usa o theme do MUI + alpha).
// Cada seção tem sua COR/gradiente próprio (mantém a identidade das telas).
// ────────────────────────────────────────────────────────────────────────────

// Paleta por seção derivada da cor-base da marca #111184 (índigo profundo): tons análogos
// (índigo/azul/violeta/teal) + UM coral quente (complementar) p/ dar energia aos atalhos.
export const SECTION = {
  home: { main: '#2A2AAE', grad: ['#111184', '#3A3AC4'] },
  canais: { main: '#F26B42', grad: ['#E85D3D', '#FF9152'] },
  biblioteca: { main: '#12A2AA', grad: ['#0E8E9E', '#1EC0C0'] },
  analise: { main: '#3A63E6', grad: ['#2954D6', '#5B86FF'] },
  cortes: { main: '#7635DE', grad: ['#5B27C4', '#8E4BEC'] },
  editor: { main: '#1785C0', grad: ['#1466B0', '#22A6D6'] },
  config: { main: '#3C3C74', grad: ['#2E2E66', '#4C4C86'] },
};

function gradientCss(grad) {
  const [a, b] = Array.isArray(grad) ? grad : [grad, grad];
  return `linear-gradient(120deg, ${a} 0%, ${b} 100%)`;
}

// Hero de página: banner com gradiente, ícone em vidro, título/subtítulo, voltar,
// ações à direita e pílulas de métrica opcionais. É a "assinatura" de cada tela.
export function PageHero({
  icon, title, subtitle, grad, onBack, actions, stats,
}) {
  return (
    <Paper
      elevation={0}
      sx={{
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 4,
        p: { xs: 2.5, sm: 3 },
        mb: 3,
        color: '#fff',
        background: gradientCss(grad),
        boxShadow: `0 18px 40px ${alpha(Array.isArray(grad) ? grad[0] : grad, 0.35)}`,
      }}
    >
      {/* brilhos decorativos */}
      <Box sx={{
        position: 'absolute', top: -70, right: -40, width: 220, height: 220, borderRadius: '50%', background: 'rgba(255,255,255,0.16)', filter: 'blur(4px)',
      }}
      />
      <Box sx={{
        position: 'absolute', bottom: -90, left: '30%', width: 200, height: 200, borderRadius: '50%', background: 'rgba(255,255,255,0.10)',
      }}
      />
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        spacing={2}
        sx={{ position: 'relative' }}
      >
        {onBack ? (
          <Tooltip title="Voltar">
            <IconButton onClick={onBack} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,0.16)', '&:hover': { bgcolor: 'rgba(255,255,255,0.28)' } }}>
              <ArrowBackIcon />
            </IconButton>
          </Tooltip>
        ) : null}
        <Box sx={{
          width: 56, height: 56, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'rgba(255,255,255,0.20)', backdropFilter: 'blur(6px)', flexShrink: 0, fontSize: 30,
        }}
        >
          {icon}
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="h5" sx={{ fontWeight: 800, lineHeight: 1.15, letterSpacing: -0.3 }}>{title}</Typography>
          {subtitle ? (
            <Typography variant="body2" sx={{ opacity: 0.92, mt: 0.5, maxWidth: 720 }}>{subtitle}</Typography>
          ) : null}
        </Box>
        {actions ? <Box sx={{ flexShrink: 0 }}>{actions}</Box> : null}
      </Stack>
      {stats && stats.length ? (
        <Stack direction="row" spacing={1} sx={{
          position: 'relative', mt: 2, flexWrap: 'wrap', gap: 1
        }}>
          {stats.map((s) => (
            <Box
              key={s.label}
              sx={{
                display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.75, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(6px)',
              }}
            >
              {s.icon ? <Box sx={{ display: 'flex', fontSize: 18 }}>{s.icon}</Box> : null}
              <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{s.value}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.9 }}>{s.label}</Typography>
            </Box>
          ))}
        </Stack>
      ) : null}
    </Paper>
  );
}
PageHero.propTypes = {
  icon: PropTypes.node.isRequired,
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.node,
  grad: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]).isRequired,
  onBack: PropTypes.func,
  actions: PropTypes.node,
  stats: PropTypes.arrayOf(PropTypes.object),
};
PageHero.defaultProps = {
  subtitle: null, onBack: null, actions: null, stats: null,
};

// Card de métrica com acento colorido, ícone tonal e número em destaque.
export function StatCard({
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
        opacity: ready ? 1 : 0.55,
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

// Cabeçalho de seção com ícone tonal + contagem + dica.
export function SectionTitle({
  icon, color, title, count, hint,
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

// Estado vazio criativo: ícone tonal grande, título, descrição e ação opcional.
export function EmptyState({
  icon, title, desc, action, color,
}) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 4, sm: 6 },
        textAlign: 'center',
        borderRadius: 4,
        border: '1.5px dashed',
        borderColor: 'divider',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Box sx={{
        width: 72, height: 72, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(color, 0.14), color, mb: 1, fontSize: 34,
      }}
      >
        {icon}
      </Box>
      <Typography variant="h6" sx={{ fontWeight: 800 }}>{title}</Typography>
      {desc ? <Typography color="textSecondary" sx={{ maxWidth: 460 }}>{desc}</Typography> : null}
      {action ? <Box sx={{ mt: 1.5 }}>{action}</Box> : null}
    </Paper>
  );
}
EmptyState.propTypes = {
  icon: PropTypes.node.isRequired,
  title: PropTypes.string.isRequired,
  desc: PropTypes.node,
  action: PropTypes.node,
  color: PropTypes.string,
};
EmptyState.defaultProps = { desc: null, action: null, color: '#6C5CE7' };

// Card de opção grande e clicável (navegação/atalho), com ícone colorido e CTA.
export function OptionCard({
  icon, tint, title, desc, cta, onClick,
}) {
  return (
    <Paper
      elevation={0}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
      sx={{
        p: 3,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        borderRadius: 3,
        cursor: 'pointer',
        border: '1px solid',
        borderColor: 'divider',
        transition: 'transform .18s ease, box-shadow .18s ease, border-color .18s ease',
        '&:hover, &:focus-visible': {
          transform: 'translateY(-4px)',
          boxShadow: `0 14px 30px ${alpha(tint, 0.28)}`,
          borderColor: tint,
          outline: 'none',
        },
      }}
    >
      <Box sx={{
        width: 52, height: 52, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', bgcolor: tint, boxShadow: `0 6px 16px ${alpha(tint, 0.45)}`,
      }}
      >
        {icon}
      </Box>
      <Typography variant="h6" sx={{ fontWeight: 700, fontSize: 18 }}>{title}</Typography>
      <Typography variant="body2" color="textSecondary" sx={{ flex: 1, lineHeight: 1.5 }}>{desc}</Typography>
      {cta ? (
        <Box sx={{
          display: 'flex', alignItems: 'center', gap: 0.5, color: tint, fontWeight: 700, fontSize: 14, mt: 0.5,
        }}
        >
          {cta}
          <ArrowForwardIcon sx={{ fontSize: 18 }} />
        </Box>
      ) : null}
    </Paper>
  );
}
OptionCard.propTypes = {
  icon: PropTypes.node.isRequired,
  tint: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  desc: PropTypes.node.isRequired,
  cta: PropTypes.string,
  onClick: PropTypes.func.isRequired,
};
OptionCard.defaultProps = { cta: null };
