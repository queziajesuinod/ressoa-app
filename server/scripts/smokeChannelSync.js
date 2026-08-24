/* eslint-disable no-console */
require('dotenv').config();
const { sequelize } = require('../db');
const { schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels } = require('../db/tenancy');
const youtubeApi = require('../services/youtubeApiService');
const channelSync = require('../services/channelSyncService');

// Valida o SYNC tenant-scoped com o YouTube MOCKADO (sem Google real).
// Prova: sync grava videos no schema do contrato certo e NAO vaza para outro.
// Roda: npm run smoke:channel-sync
async function main() {
  await sequelize.authenticate();

  // Mock da API do YouTube: 2 videos, 1 curto (ignored) e 1 valido
  youtubeApi.syncChannelVideos = async () => ({
    items: [
      { videoId: 'vid_long', title: 'Culto completo', durationSeconds: 3600, hasCaption: true, lastSyncedAt: new Date(), ignored: false, ignoreReason: null },
      { videoId: 'vid_short', title: 'Short', durationSeconds: 30, lastSyncedAt: new Date(), ignored: true, ignoreReason: 'too_short' },
    ],
    skippedByPrivacy: 0, skippedByDuration: 1, filters: {},
  });

  const schemaA = schemaForTenant(`sync_a_${Date.now()}`);
  const schemaB = schemaForTenant(`sync_b_${Date.now()}`);
  await provisionTenantSchema(schemaA);
  await provisionTenantSchema(schemaB);
  const A = tenantModels(schemaA);
  const B = tenantModels(schemaB);

  // Canal no contrato A (com refresh token fake, cifrado)
  const channel = A.YoutubeChannel.build({ ownerName: 'Dono A', channelId: 'UC_A', channelName: 'Canal A', uploadsPlaylistId: 'UU_A' });
  channel.setRefreshToken('fake-refresh');
  await channel.save();

  const stats = await channelSync.syncSingleChannel(A, channel, { maxPages: 1 });
  console.log('[smoke] sync stats A:', JSON.stringify(stats));

  const videosA = await A.YoutubeVideo.count();
  const videosB = await B.YoutubeVideo.count();
  console.log('[smoke] videos no contrato A:', videosA, '| no contrato B:', videosB);

  const channelReload = await A.YoutubeChannel.findByPk(channel.id);
  const syncedAtOk = !!channelReload.lastSyncedAt;

  const ok = stats.created === 2 && stats.total === 2 && videosA === 2 && videosB === 0 && syncedAtOk;

  await dropTenantSchema(schemaA);
  await dropTenantSchema(schemaB);
  console.log('[smoke] schemas removidos');

  if (!ok) throw new Error(`FALHOU: created=${stats.created} videosA=${videosA} videosB=${videosB} syncedAt=${syncedAtOk}`);
  console.log('\n✅ SYNC tenant-scoped OK: videos gravados no contrato certo, isolados do outro, lastSyncedAt atualizado.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke channel-sync falhou:', err.message);
  process.exit(1);
});
