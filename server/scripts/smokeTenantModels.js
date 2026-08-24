/* eslint-disable no-console */
require('dotenv').config();
const { sequelize } = require('../db');
const { schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels } = require('../db/tenancy');

// Valida a Fase 2 (models de video tenant-scoped): provisiona um contrato,
// cria as 4 entidades no schema dele, e testa o ponto de RISCO -> includes
// entre models ligados via .schema() propagam o schema? Roda: npm run smoke:tenant-models
async function main() {
  await sequelize.authenticate();
  const schema = schemaForTenant(`vid_${Date.now()}`);
  await provisionTenantSchema(schema);
  console.log('[smoke] schema provisionado:', schema);

  // Tabelas criadas?
  const tables = await sequelize.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = :s ORDER BY 1`,
    { replacements: { s: schema }, type: sequelize.QueryTypes.SELECT }
  );
  const names = tables.map((t) => t.tablename);
  console.log('[smoke] tabelas:', names.join(', '));
  const expected = ['video_clips', 'video_transcripts', 'youtube_channels', 'youtube_videos'];
  const hasAll = expected.every((t) => names.includes(t));

  const m = tenantModels(schema);

  // Cria canal (com token OAuth cifrado)
  const channel = m.YoutubeChannel.build({ ownerName: 'Fulano', channelId: 'UC_smoke_1', channelName: 'Canal Smoke' });
  channel.setRefreshToken('refresh-secreto-123');
  channel.setAccessToken('access-secreto-456', new Date(Date.now() + 3600000));
  await channel.save();

  const video = await m.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_abc', title: 'Video Smoke', durationSeconds: 600,
  });
  await m.VideoTranscript.create({ youtubeVideoId: video.id, status: 'done', source: 'whisper', transcript: 'ola mundo' });
  await m.VideoClip.create({ youtubeVideoId: video.id, position: 0, startSeconds: 10.5, endSeconds: 40.25, title: 'Corte 1', status: 'suggested' });

  // PONTO DE RISCO: include aninhado entre models tenant-scoped
  const loaded = await m.YoutubeChannel.findOne({
    where: { id: channel.id },
    include: [{
      model: m.YoutubeVideo, as: 'videos',
      include: [{ model: m.VideoTranscript, as: 'transcript' }, { model: m.VideoClip, as: 'clips' }],
    }],
  });
  const includeOk = !!(loaded && loaded.videos && loaded.videos.length === 1
    && loaded.videos[0].transcript && loaded.videos[0].transcript.transcript === 'ola mundo'
    && loaded.videos[0].clips && loaded.videos[0].clips.length === 1);
  console.log('[smoke] include aninhado (channel->videos->transcript/clips) OK?', includeOk);

  // Token cifrado: defaultScope esconde, withTokens + getters decifram
  const withTok = await m.YoutubeChannel.scope('withTokens').findByPk(channel.id);
  const tokenOk = withTok.getRefreshToken() === 'refresh-secreto-123' && withTok.getAccessToken() === 'access-secreto-456';
  console.log('[smoke] token cifrado/decifrado OK?', tokenOk);

  // defaultScope esconde a coluna crua
  const noTok = await m.YoutubeChannel.findByPk(channel.id);
  const hiddenOk = noTok.oauthRefreshToken === undefined;
  console.log('[smoke] defaultScope esconde token cru?', hiddenOk);

  await dropTenantSchema(schema);
  console.log('[smoke] schema removido');

  if (!(hasAll && includeOk && tokenOk && hiddenOk)) {
    throw new Error(`FALHOU: tables=${hasAll} include=${includeOk} token=${tokenOk} hidden=${hiddenOk}`);
  }
  console.log('\n✅ FASE 2 (models) OK: 4 tabelas no schema do contrato, includes tenant-scoped e tokens cifrados funcionam.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke tenant-models falhou:', err.message);
  process.exit(1);
});
