const youtubeApi = require('./youtubeApiService');

// MULTI-TENANT: os models vem ligados ao schema do contrato (req.models),
// nao mais importados globalmente. `channel` ja e uma instancia tenant-scoped.
async function syncSingleChannel(models, channel, { maxPages = 5 } = {}) {
  if (!channel.getRefreshToken()) {
    throw new Error('Canal sem refresh_token. Refaca a autorizacao OAuth.');
  }

  const result = await youtubeApi.syncChannelVideos(channel, { maxPages });

  let created = 0;
  let updated = 0;

  for (const video of result.items) {
    // eslint-disable-next-line no-await-in-loop
    const existing = await models.YoutubeVideo.findOne({ where: { videoId: video.videoId } });
    if (existing) {
      const updatePayload = { ...video };
      if (existing.ignored) {
        delete updatePayload.ignored;
        delete updatePayload.ignoreReason;
      }
      // eslint-disable-next-line no-await-in-loop
      await existing.update(updatePayload);
      updated += 1;
    } else {
      // eslint-disable-next-line no-await-in-loop
      await models.YoutubeVideo.create({ ...video, youtubeChannelId: channel.id });
      created += 1;
    }
  }

  channel.lastSyncedAt = new Date();
  await channel.save();

  return {
    created,
    updated,
    total: result.items.length,
    skippedByPrivacy: result.skippedByPrivacy,
    skippedByDuration: result.skippedByDuration,
    filters: result.filters,
  };
}

// Sincroniza todos os canais ativos DO CONTRATO (models ja escopados no schema dele).
async function syncAllChannelsForTenant(models, { maxPages = 5 } = {}) {
  const channels = await models.YoutubeChannel.scope('withTokens').findAll({ where: { active: true } });

  const results = [];
  for (const channel of channels) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const stats = await syncSingleChannel(models, channel, { maxPages });
      results.push({ channelId: channel.id, channelName: channel.channelName, success: true, ...stats });
    } catch (err) {
      results.push({ channelId: channel.id, channelName: channel.channelName, success: false, error: err.message });
    }
  }
  return results;
}

module.exports = { syncSingleChannel, syncAllChannelsForTenant };
