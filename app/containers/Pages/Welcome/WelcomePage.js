import React from 'react';
import { Helmet } from 'react-helmet';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import { PapperBlock } from 'dan-components';
import brand from 'dan-api/dummy/brand';

function readTenant() {
  try {
    return JSON.parse(localStorage.getItem('tenant') || '{}');
  } catch (e) {
    return {};
  }
}

function WelcomePage() {
  const tenant = readTenant();
  return (
    <div>
      <Helmet>
        <title>{`${brand.name} - Início`}</title>
      </Helmet>
      <PapperBlock
        title={`Bem-vindo${tenant.name ? `, ${tenant.name}` : ''}`}
        desc="Conecte seu canal do YouTube, transcreva os vídeos e gere cortes verticais prontos para publicar."
      >
        <Grid container spacing={3}>
          <Grid item xs={12} md={4}>
            <Typography variant="h6" gutterBottom>1. Conecte um canal</Typography>
            <Typography color="textSecondary">Autorize seu canal do YouTube em Vídeos → Canais.</Typography>
          </Grid>
          <Grid item xs={12} md={4}>
            <Typography variant="h6" gutterBottom>2. Transcreva</Typography>
            <Typography color="textSecondary">Os vídeos são sincronizados e transcritos automaticamente.</Typography>
          </Grid>
          <Grid item xs={12} md={4}>
            <Typography variant="h6" gutterBottom>3. Gere cortes</Typography>
            <Typography color="textSecondary">Cortes 9:16 com legenda, prontos para Shorts, Reels e TikTok.</Typography>
          </Grid>
        </Grid>
      </PapperBlock>
    </div>
  );
}

export default WelcomePage;
