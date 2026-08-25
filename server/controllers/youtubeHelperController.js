const fs = require('fs');
const { sequelize } = require('../db');
const audioStorage = require('../services/audioStorageService');
const transcriptionService = require('../services/transcriptionService');

// Endpoints consumidos pelo HELPER (daemon no PC residencial). helperAuth ja
// resolveu o contrato -> req.models + req.tenantSchema ligados ao schema dele.

const audioNoVolume = (v) => Boolean(v.audioPath) && fs.existsSync(v.audioPath);

// Lista videos do contrato que ainda precisam de audio (pending + sem audioPath),
// para o helper baixar do YouTube e subir.
async function listarVideosPendentes(req, res) {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const where = { ignored: false, audioPath: null };
    if (req.query.channelId) where.youtubeChannelId = req.query.channelId;

    const videos = await req.models.YoutubeVideo.findAll({
      where,
      include: [
        { model: req.models.YoutubeChannel, as: 'channel' },
        {
          model: req.models.VideoTranscript, as: 'transcript', required: true, where: { status: 'pending' }
        },
      ],
      order: [['publishedAt', 'DESC']],
      limit,
    });

    const items = videos.map((v) => ({
      id: v.id,
      videoId: v.videoId,
      title: v.title,
      publishedAt: v.publishedAt,
      durationSeconds: v.durationSeconds,
      youtubeUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
      channel: v.channel ? { id: v.channel.id, channelId: v.channel.channelId, channelName: v.channel.channelName } : null,
      transcriptStatus: v.transcript ? v.transcript.status : null,
      audioReady: audioNoVolume(v),
    }));

    return res.status(200).json({ items, count: items.length });
  } catch (err) {
    console.error('[helper] listarVideosPendentes:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Lista canais do contrato com a contagem de pendencias (para o seletor do helper).
async function listarChannelsComPendencias(req, res) {
  try {
    const schema = req.tenantSchema;
    const channels = await req.models.YoutubeChannel.findAll({
      attributes: [
        'id',
        'channelId',
        'channelName',
        'ownerName',
        [
          sequelize.literal(`(
            SELECT COUNT(*)::int FROM "${schema}"."youtube_videos" v
            JOIN "${schema}"."video_transcripts" t ON t."youtubeVideoId" = v."id"
            WHERE v."youtubeChannelId" = "YoutubeChannel"."id"
              AND v."ignored" = false
              AND v."audioPath" IS NULL
              AND t."status" = 'pending'
          )`),
          'pendingCount',
        ],
      ],
      order: [['channelName', 'ASC']],
    });

    return res.status(200).json(channels.map((c) => ({
      id: c.id,
      channelId: c.channelId,
      channelName: c.channelName,
      ownerName: c.ownerName,
      pendingCount: Number(c.get('pendingCount')) || 0,
    })));
  } catch (err) {
    console.error('[helper] listarChannelsComPendencias:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Recebe o audio baixado pelo helper (multipart) e o anexa ao video, deixando a
// transcricao 'pending' (o admin dispara, ou o worker noturno pega — fase futura).
async function uploadAudioHelper(req, res) {
  try {
    const { videoId } = req.params; // videoId do YouTube (string)
    if (!req.file) return res.status(400).json({ message: 'Arquivo de audio nao enviado' });

    const video = await req.models.YoutubeVideo.findOne({ where: { videoId } });
    if (!video) {
      await audioStorage.removeAudio(req.file.path).catch(() => {});
      return res.status(404).json({ message: 'Video nao encontrado pelo videoId do YouTube' });
    }

    if (video.audioPath) {
      await audioStorage.removeAudio(video.audioPath).catch(() => {});
    }

    const saved = await audioStorage.saveAudio(req.tenantSchema, video.videoId, req.file.path, req.file.originalname);
    await video.update({ audioPath: saved.path, audioSizeBytes: saved.size, audioUploadedAt: new Date() });

    const transcript = await transcriptionService.getOrCreateTranscript(req.models, video.id);
    if (transcript.status !== 'processing') {
      transcript.status = 'pending';
      transcript.errorMessage = null;
      transcript.progressPercent = 0;
      transcript.progressStage = null;
      transcript.processedAt = null;
      await transcript.save();
    }

    console.log(`[helper] audio recebido pra ${video.videoId} (${(saved.size / 1024 / 1024).toFixed(2)} MB) no contrato ${req.tenantSchema}`);
    return res.status(200).json({
      video: { id: video.id, videoId: video.videoId, audioSizeBytes: saved.size },
      transcriptId: transcript.id,
    });
  } catch (err) {
    if (req.file && req.file.path) {
      await audioStorage.removeAudio(req.file.path).catch(() => {});
    }
    console.error('[helper] uploadAudioHelper:', err);
    return res.status(500).json({ message: err.message });
  }
}

module.exports = {
  listarVideosPendentes,
  listarChannelsComPendencias,
  uploadAudioHelper,
};
