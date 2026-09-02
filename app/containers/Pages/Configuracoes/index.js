import React from 'react';
import PropTypes from 'prop-types';
import { Helmet } from 'react-helmet';
import { useHistory } from 'react-router-dom';
import { alpha } from '@mui/material/styles';
import Grid from '@mui/material/Grid';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import SettingsIcon from '@mui/icons-material/Settings';
import LogoutIcon from '@mui/icons-material/Logout';
import BadgeIcon from '@mui/icons-material/Badge';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import LinkIcon from '@mui/icons-material/Link';
import VideoLibraryIcon from '@mui/icons-material/VideoLibrary';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import brand from 'dan-api/dummy/brand';
import {
  PageHero, SectionTitle, OptionCard, SECTION,
} from 'dan-components/ui/PageKit';

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch (e) {
    return {};
  }
}

function Row({ label, value }) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1 }}>
      <Typography variant="body2" color="textSecondary">{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: 700, textAlign: 'right' }}>{value || '—'}</Typography>
    </Stack>
  );
}
Row.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string,
};
Row.defaultProps = { value: '' };

function Configuracoes() {
  const history = useHistory();
  const tenant = readJson('tenant');
  const user = readJson('user');

  const logout = () => {
    localStorage.clear();
    history.push('/login');
  };

  const tint = SECTION.config.main;
  const initial = (user.name || tenant.name || 'R').trim().charAt(0).toUpperCase();

  return (
    <div>
      <Helmet>
        <title>{`${brand.name} - Configurações`}</title>
      </Helmet>

      <PageHero
        icon={<SettingsIcon fontSize="inherit" />}
        grad={SECTION.config.grad}
        title="Configurações"
        subtitle="Sua conta, o contrato ativo e atalhos para o dia a dia do Ressoa."
      />

      <Grid container spacing={2.5}>
        <Grid item xs={12} md={6}>
          <Paper elevation={0} sx={{
            p: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider', height: '100%'
          }}>
            <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
              <Avatar sx={{
                bgcolor: alpha(tint, 0.18), color: tint, fontWeight: 800, width: 52, height: 52
              }}>{initial}</Avatar>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.15 }}>{user.name || 'Sua conta'}</Typography>
                <Typography variant="body2" color="textSecondary">{user.email || 'Sessão ativa'}</Typography>
              </Box>
            </Stack>
            <Divider />
            <Box sx={{ mt: 1 }}>
              <Row label="Contrato" value={tenant.name} />
              <Row label="Identificador" value={tenant.schemaName || tenant.slug} />
              <Row label="E-mail" value={user.email} />
            </Box>
            <Button
              variant="outlined"
              color="error"
              startIcon={<LogoutIcon />}
              onClick={logout}
              sx={{ mt: 2, borderRadius: 2 }}
            >
              Sair da conta
            </Button>
          </Paper>
        </Grid>

        <Grid item xs={12} md={6}>
          <Paper elevation={0} sx={{
            p: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider', height: '100%'
          }}>
            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1.5 }}>
              <Box sx={{
                width: 40, height: 40, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(SECTION.analise.main, 0.15), color: SECTION.analise.main
              }}>
                <AutoAwesomeIcon />
              </Box>
              <Typography variant="h6" sx={{ fontWeight: 800 }}>Instruções de análise</Typography>
            </Stack>
            <Typography variant="body2" color="textSecondary" sx={{ mb: 1.5 }}>
              Cada vídeo pode ter suas próprias instruções para a IA (tom, foco, público). Você ajusta isso na aba
              <strong> “Ajustes”</strong> de cada transcrição, na Biblioteca — assim os recortes e resumos saem no seu estilo.
            </Typography>
            <Button variant="text" startIcon={<BadgeIcon />} onClick={() => history.push('/app/videos')} sx={{ borderRadius: 2 }}>
              Abrir a Biblioteca
            </Button>
            <Divider sx={{ my: 2 }} />
            <Typography variant="caption" color="textSecondary">
              {`${brand.name} • tema claro/escuro no menu superior (canto direito).`}
            </Typography>
          </Paper>
        </Grid>
      </Grid>

      <Box sx={{ mt: 4 }}>
        <SectionTitle icon={<SettingsIcon fontSize="small" />} color={tint} title="Atalhos" />
        <Grid container spacing={2.5}>
          <Grid item xs={12} md={4}>
            <OptionCard icon={<LinkIcon />} tint={SECTION.canais.main} title="Canais & upload" desc="Conectar canal ou enviar vídeos." cta="Abrir" onClick={() => history.push('/app/canais')} />
          </Grid>
          <Grid item xs={12} md={4}>
            <OptionCard icon={<VideoLibraryIcon />} tint={SECTION.biblioteca.main} title="Biblioteca" desc="Vídeos, transcrições e análise." cta="Abrir" onClick={() => history.push('/app/videos')} />
          </Grid>
          <Grid item xs={12} md={4}>
            <OptionCard icon={<ContentCutIcon />} tint={SECTION.cortes.main} title="Cortes" desc="Galeria de Reels prontos." cta="Abrir" onClick={() => history.push('/app/cortes')} />
          </Grid>
        </Grid>
      </Box>
    </div>
  );
}

export default Configuracoes;
