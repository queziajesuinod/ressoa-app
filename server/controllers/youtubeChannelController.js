const { control } = require('../db');
const { tenantModels } = require('../db/tenancy');
const youtubeOAuth = require('../services/youtubeOAuthService');
const channelSync = require('../services/channelSyncService');
const audioStorage = require('../services/audioStorageService');
const videoStorage = require('../services/videoStorageService');
const clipStorage = require('../services/clipStorageService');

// ---- Rotas AUTENTICADAS (autenticado + tenantContext -> req.models) ----

async function listar(req, res) {
  try {
    const channels = await req.models.YoutubeChannel.findAll({ order: [['createdAt', 'DESC']] });
    return res.status(200).json(channels);
  } catch (err) {
    console.error('[youtubeChannel] listar:', err);
    return res.status(500).json({ message: 'Erro ao listar canais' });
  }
}

async function buscarPorId(req, res) {
  try {
    const channel = await req.models.YoutubeChannel.findByPk(req.params.id);
    if (!channel) return res.status(404).json({ message: 'Canal nao encontrado' });
    return res.status(200).json(channel);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

async function atualizar(req, res) {
  try {
    const channel = await req.models.YoutubeChannel.findByPk(req.params.id);
    if (!channel) return res.status(404).json({ message: 'Canal nao encontrado' });
    const allowed = {};
    if (typeof req.body.ownerName === 'string') allowed.ownerName = req.body.ownerName;
    if (typeof req.body.active === 'boolean') allowed.active = req.body.active;
    await channel.update(allowed);
    return res.status(200).json(channel);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function remover(req, res) {
  try {
    const channel = await req.models.YoutubeChannel.findByPk(req.params.id);
    if (!channel) return res.status(404).json({ message: 'Canal nao encontrado' });

    // A FK é CASCADE (canal → vídeos → recortes): as LINHAS somem no destroy, mas os ARQUIVOS
    // em disco ficariam órfãos. Apaga mídia dos vídeos (áudio/vídeo) + arquivos dos recortes.
    const videos = await req.models.YoutubeVideo.findAll({
      where: { youtubeChannelId: channel.id },
      attributes: ['id', 'videoPath', 'audioPath'],
    });
    for (const video of videos) {
      // eslint-disable-next-line no-await-in-loop
      const clips = await req.models.VideoClip.findAll({
        where: { youtubeVideoId: video.id },
        attributes: ['id', 'filePath'],
      });
      for (const clip of clips) {
        // eslint-disable-next-line no-await-in-loop
        await clipStorage.removeAllForClip(req.tenantSchema, clip.id).catch(() => {});
        // eslint-disable-next-line no-await-in-loop
        await clipStorage.removeClipFile(clip.filePath).catch(() => {});
      }
      // eslint-disable-next-line no-await-in-loop
      await audioStorage.removeAudio(video.audioPath).catch(() => {});
      // eslint-disable-next-line no-await-in-loop
      await videoStorage.removeVideo(video.videoPath).catch(() => {});
    }

    await channel.destroy();
    return res.status(204).send();
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Inicia o fluxo OAuth: gera a URL de consentimento do Google. O state carrega
// o tenantId (assinado) para o callback saber em qual contrato gravar o canal.
async function iniciarOAuth(req, res) {
  try {
    const channelId = req.body.channelId || null;
    let ownerName = (req.body.ownerName || '').trim();

    if (channelId) {
      const existing = await req.models.YoutubeChannel.findByPk(channelId);
      if (!existing) return res.status(404).json({ message: 'Canal nao encontrado' });
      ownerName = ownerName || existing.ownerName;
    }
    if (!ownerName) return res.status(400).json({ message: 'ownerName e obrigatorio' });

    const { url } = youtubeOAuth.buildAuthUrl({
      ownerName,
      tenantId: req.tenantId,
      userId: req.user && req.user.userId,
    });
    return res.status(200).json({ url });
  } catch (err) {
    console.error('[youtubeChannel] iniciarOAuth:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Sincroniza os videos de UM canal do contrato.
async function sincronizar(req, res) {
  try {
    const channel = await req.models.YoutubeChannel.scope('withTokens').findByPk(req.params.id);
    if (!channel) return res.status(404).json({ message: 'Canal nao encontrado' });
    const stats = await channelSync.syncSingleChannel(req.models, channel, { maxPages: Number(req.body.maxPages) || 5 });
    return res.status(200).json(stats);
  } catch (err) {
    console.error('[youtubeChannel] sincronizar:', err);
    return res.status(500).json({ message: err.message });
  }
}

// ---- Rota PUBLICA (callback do Google, sem JWT/tenantContext) ----
// Resolve o contrato pelo tenantId assinado no state e grava o canal no schema dele.
async function oauthCallback(req, res) {
  const { code, state, error } = req.query;
  const base = process.env.APP_BASE_URL || '';
  const back = (qs) => res.redirect(`${base}/app/canais?${qs}`);

  if (error) return back(`oauth=error&reason=${encodeURIComponent(error)}`);

  try {
    if (!code) throw new Error('code ausente no callback');
    const payload = youtubeOAuth.verifyState(state);

    const tenant = await control.Tenant.findByPk(payload.tenantId);
    if (!tenant || tenant.status !== 'active') throw new Error('Contrato invalido ou inativo');
    const models = tenantModels(tenant.schemaName);

    const tokens = await youtubeOAuth.exchangeCodeForTokens(code);
    const info = await youtubeOAuth.fetchOwnedChannel(tokens);

    const scopes = tokens.scope ? tokens.scope.split(' ') : [];
    const existing = await models.YoutubeChannel.scope('withTokens').findOne({ where: { channelId: info.channelId } });

    const target = existing || models.YoutubeChannel.build({ channelId: info.channelId });
    target.ownerName = payload.ownerName || target.ownerName;
    target.channelName = info.channelName;
    target.channelThumbnailUrl = info.channelThumbnailUrl;
    target.uploadsPlaylistId = info.uploadsPlaylistId;
    target.oauthScopes = scopes.length ? scopes : (target.oauthScopes || []);
    target.active = true;
    target.setRefreshToken(tokens.refresh_token);
    target.setAccessToken(tokens.access_token, tokens.expiry_date ? new Date(tokens.expiry_date) : null);
    await target.save();

    return back('oauth=success');
  } catch (err) {
    console.error('[youtubeChannel] oauthCallback:', err);
    return back(`oauth=error&reason=${encodeURIComponent(err.message)}`);
  }
}

module.exports = { listar, buscarPorId, atualizar, remover, iniciarOAuth, sincronizar, oauthCallback };
