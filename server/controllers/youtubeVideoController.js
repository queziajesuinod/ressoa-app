const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize } = require('../db');
const audioStorage = require('../services/audioStorageService');
const videoStorage = require('../services/videoStorageService');
const clipStorage = require('../services/clipStorageService');

// ---- Rotas AUTENTICADAS (autenticado + tenantContext -> req.models) ----
// Portado do portal-iecg (single-tenant) para o modelo MULTI-TENANT do ressoa:
// os models vem de req.models (ligados ao schema do contrato), nunca importados
// globalmente. Assim cada contrato so enxerga os proprios videos.

// Lista os videos de UM canal do contrato, com o status da transcricao e um flag
// de midia disponivel EM DISCO (audio/video) — base para habilitar transcricao/clipes.
async function listarPorCanal(req, res) {
  try {
    const { channelId } = req.params;
    const { search } = req.query;
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;

    const where = { youtubeChannelId: channelId };
    if (search) {
      where.title = { [Op.iLike]: `%${search}%` };
    }
    if (req.query.ignoreReason) {
      // Filtra somente ignorados de um motivo especifico (ex.: 'manual').
      where.ignored = true;
      where.ignoreReason = req.query.ignoreReason;
    } else if (req.query.includeIgnored !== 'true') {
      where.ignored = false;
    }

    const { rows, count } = await req.models.YoutubeVideo.findAndCountAll({
      where,
      include: [
        {
          model: req.models.VideoTranscript,
          as: 'transcript',
          attributes: [
            'id',
            'status',
            'source',
            'published',
            'errorMessage',
            'processedAt',
            'progressPercent',
            'progressStage',
            [
              sequelize.literal(
                'CASE WHEN "transcript"."transcript" IS NOT NULL AND length(trim("transcript"."transcript")) > 0 THEN true ELSE false END'
              ),
              'hasText',
            ],
          ],
        },
      ],
      order: [['publishedAt', 'DESC']],
      limit,
      offset,
    });

    // Verifica no DISCO (volume) se audio/video existem de fato -> habilita transcricao/clipes.
    const items = rows.map((row) => {
      const v = row.toJSON();
      v.audioReady = Boolean(v.audioPath) && fs.existsSync(v.audioPath);
      v.videoReady = Boolean(v.videoPath) && fs.existsSync(v.videoPath);
      return v;
    });

    return res.status(200).json({
      items, total: count, limit, offset,
    });
  } catch (err) {
    console.error('[youtubeVideo] listarPorCanal:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Liga/desliga o flag "ignorado" (com motivo). Videos ignorados nao entram na fila
// de transcricao nem geram recortes.
async function alternarIgnorado(req, res) {
  try {
    const { id } = req.params;
    const video = await req.models.YoutubeVideo.findByPk(id);
    if (!video) return res.status(404).json({ message: 'Video nao encontrado' });

    const ignored = typeof req.body.ignored === 'boolean' ? req.body.ignored : !video.ignored;
    const ignoreReason = ignored ? (req.body.ignoreReason || 'manual') : null;

    await video.update({ ignored, ignoreReason });
    return res.status(200).json(video);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Remove o video do contrato. Bloqueia se a transcricao estiver em processamento
// (evita orfaos/estado inconsistente no worker).
async function removerVideo(req, res) {
  try {
    const { id } = req.params;
    const video = await req.models.YoutubeVideo.findByPk(id, {
      include: [{ model: req.models.VideoTranscript, as: 'transcript' }],
    });
    if (!video) return res.status(404).json({ message: 'Video nao encontrado' });
    if (video.transcript && video.transcript.status === 'processing') {
      return res.status(400).json({ message: 'Nao e possivel excluir video com transcricao em processamento' });
    }

    // Apaga os ARQUIVOS dos recortes deste vídeo (render/prévia/capa). A FK é CASCADE, então
    // as LINHAS somem no video.destroy(), mas os arquivos em disco ficariam órfãos.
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

    // Limpa a midia em disco (audio extraido + video de upload) antes de remover o row.
    await audioStorage.removeAudio(video.audioPath).catch(() => {});
    await videoStorage.removeVideo(video.videoPath).catch(() => {});

    await video.destroy();
    return res.status(204).send();
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

module.exports = {
  listarPorCanal,
  alternarIgnorado,
  removerVideo,
};
