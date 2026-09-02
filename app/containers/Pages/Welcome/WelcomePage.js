import React, { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet';
import { useHistory } from 'react-router-dom';
import { alpha } from '@mui/material/styles';
import PropTypes from 'prop-types';
import Grid from '@mui/material/Grid';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import LinkIcon from '@mui/icons-material/Link';
import VideoLibraryIcon from '@mui/icons-material/VideoLibrary';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import MovieFilterIcon from '@mui/icons-material/MovieFilter';
import YouTubeIcon from '@mui/icons-material/YouTube';
import brand from 'dan-api/dummy/brand';
import {
  PageHero, OptionCard, SectionTitle, SECTION,
} from 'dan-components/ui/PageKit';
import { fetchChannels, fetchAllClips } from '../../../utils/youtubeClient';

function readTenant() {
  try {
    return JSON.parse(localStorage.getItem('tenant') || '{}');
  } catch (e) {
    return {};
  }
}

// Passo do fluxo "como funciona" — número em bolha + ícone + texto.
function Step({
  n, icon, tint, title, desc,
}) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.5, borderRadius: 3, border: '1px solid', borderColor: 'divider', height: '100%', position: 'relative', overflow: 'hidden',
      }}
    >
      <Box sx={{
        position: 'absolute', top: -18, right: -6, fontSize: 84, fontWeight: 900, color: alpha(tint, 0.10), lineHeight: 1,
      }}
      >
        {n}
      </Box>
      <Box sx={{
        width: 44, height: 44, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(tint, 0.15), color: tint, mb: 1.5,
      }}
      >
        {icon}
      </Box>
      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>{title}</Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>{desc}</Typography>
    </Paper>
  );
}
Step.propTypes = {
  n: PropTypes.string.isRequired,
  icon: PropTypes.node.isRequired,
  tint: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  desc: PropTypes.string.isRequired,
};

function WelcomePage() {
  const history = useHistory();
  const tenant = readTenant();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [channels, clips] = await Promise.all([
          fetchChannels().catch(() => []),
          fetchAllClips('rendered').catch(() => ({ items: [] })),
        ]);
        if (!alive) return;
        const chList = Array.isArray(channels) ? channels : (channels && channels.items) || [];
        const clList = Array.isArray(clips) ? clips : (clips && clips.items) || [];
        setStats({ canais: chList.length, cortes: clList.length });
      } catch (e) { /* opcional */ }
    })();
    return () => { alive = false; };
  }, []);

  const heroStats = stats ? [
    { icon: <LinkIcon fontSize="small" />, value: stats.canais, label: 'canais' },
    { icon: <MovieFilterIcon fontSize="small" />, value: stats.cortes, label: 'cortes prontos' },
  ] : null;

  return (
    <div>
      <Helmet>
        <title>{`${brand.name} - Início`}</title>
      </Helmet>

      <PageHero
        icon={<RocketLaunchIcon fontSize="inherit" />}
        grad={SECTION.home.grad}
        title={`Bem-vindo${tenant.name ? `, ${tenant.name}` : ''} 👋`}
        subtitle="Do canal ao Reels em minutos: conecte um canal ou envie um vídeo, deixe a IA transcrever e analisar, e gere cortes verticais com legenda animada prontos para publicar."
        stats={heroStats}
      />

      <SectionTitle icon={<RocketLaunchIcon fontSize="small" />} color={SECTION.home.main} title="Comece por aqui" />
      <Grid container spacing={2.5} sx={{ mb: 4 }}>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<LinkIcon />}
            tint={SECTION.canais.main}
            title="Conectar canal ou enviar vídeo"
            desc="Autorize seu canal do YouTube ou envie um arquivo do computador para começar."
            cta="Ir para Canais"
            onClick={() => history.push('/app/canais')}
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<VideoLibraryIcon />}
            tint={SECTION.biblioteca.main}
            title="Biblioteca de vídeos"
            desc="Veja os vídeos transcritos, abra a análise com IA e transforme trechos em recortes."
            cta="Abrir biblioteca"
            onClick={() => history.push('/app/videos')}
          />
        </Grid>
        <Grid item xs={12} md={4}>
          <OptionCard
            icon={<ContentCutIcon />}
            tint={SECTION.cortes.main}
            title="Seus cortes"
            desc="Galeria dos Reels prontos: assista, baixe ou volte ao editor para ajustar."
            cta="Ver cortes"
            onClick={() => history.push('/app/cortes')}
          />
        </Grid>
      </Grid>

      <SectionTitle icon={<AutoAwesomeIcon fontSize="small" />} color={SECTION.home.main} title="Como funciona" hint="4 passos" />
      <Grid container spacing={2.5}>
        <Grid item xs={12} sm={6} md={3}>
          <Step n="1" icon={<YouTubeIcon />} tint={SECTION.canais.main} title="Conecte" desc="Canal do YouTube (OAuth) ou upload de um vídeo do PC." />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Step n="2" icon={<GraphicEqIcon />} tint={SECTION.biblioteca.main} title="Transcreva" desc="A IA transcreve com timecode por palavra, pronto para legenda sincronizada." />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Step n="3" icon={<AutoAwesomeIcon />} tint={SECTION.analise.main} title="Analise" desc="Ganchos, capítulos e picos de emoção para achar os melhores momentos." />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Step n="4" icon={<MovieFilterIcon />} tint={SECTION.cortes.main} title="Gere cortes" desc="Reels 9:16 com legenda animada e palavras de destaque, prontos para publicar." />
        </Grid>
      </Grid>
    </div>
  );
}

export default WelcomePage;
