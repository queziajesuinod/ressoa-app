const fs = require('fs');
const path = require('path');
const { Op, fn, col } = require('sequelize');
const audioStorage = require('../services/audioStorageService');
const transcriptionService = require('../services/transcriptionService');
const videoTranscriptWorker = require('../services/videoTranscriptWorker');
const videoSettingsService = require('../services/videoSettingsService');
const videoUploadService = require('../services/videoUploadService');
const videoSummary = require('../services/videoSummaryService');
const videoSubtitleService = require('../services/videoSubtitleService');
const { slugify } = require('../utils/slugify');

// Rotas AUTENTICADAS de transcricao (autenticado + tenantContext -> req.models).
// Portado do portal-iecg para multi-tenant: models vem de req.models; o audio e
// gravado sob o schema do contrato (req.tenantSchema). Sem clips/webhooks nesta fase.

async function listar(req, res) {
  try {
    const {
      status, channelId, published, category, speaker,
    } = req.query;
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;

    const where = {};
    if (status) where.status = status;
    if (published !== undefined) where.published = published === 'true';
    if (category) where.category = category;
    if (speaker) {
      const value = String(speaker).trim();
      if (value) where.speaker = { [Op.iLike]: `%${value}%` };
    }

    const include = [
      {
        model: req.models.YoutubeVideo,
        as: 'video',
        required: true,
        ...(channelId ? { where: { youtubeChannelId: channelId } } : {}),
        // Só o necessário do canal (evita trafegar/expor tokens OAuth e campos grandes).
        include: [{
          model: req.models.YoutubeChannel,
          as: 'channel',
          attributes: ['id', 'channelId', 'channelName', 'channelThumbnailUrl'],
        }],
      },
    ];

    const { rows, count } = await req.models.VideoTranscript.findAndCountAll({
      // A listagem só usa status/progresso/idioma + dados do vídeo/canal. Exclui as colunas
      // PESADAS (words/segments podem ter milhares de itens; texto/resumo/keywords são grandes)
      // — elas só trafegam no DETALHE. Corta drasticamente o tamanho/tempo da resposta.
      attributes: {
        exclude: ['segments', 'words', 'emotions', 'chapters', 'hooks', 'transcript', 'summary', 'bulletPoints', 'seoKeywords'],
      },
      where,
      include,
      order: [['updatedAt', 'DESC']],
      limit,
      offset,
      distinct: true,
    });

    const items = rows.map((row) => {
      const t = row.toJSON();
      if (t.video) {
        t.video.audioReady = Boolean(t.video.audioPath) && fs.existsSync(t.video.audioPath);
        t.video.videoReady = Boolean(t.video.videoPath) && fs.existsSync(t.video.videoPath);
      }
      return t;
    });

    return res.status(200).json({
      items, total: count, limit, offset,
    });
  } catch (err) {
    console.error('[videoTranscript] listar:', err);
    return res.status(500).json({ message: err.message });
  }
}

async function listarSpeakers(req, res) {
  try {
    const search = String(req.query.search || '').trim();
    const where = { speaker: { [Op.ne]: null } };
    if (search) {
      where.speaker = { [Op.and]: [{ [Op.ne]: null }, { [Op.iLike]: `%${search}%` }] };
    }

    const rows = await req.models.VideoTranscript.findAll({
      attributes: [
        'speaker',
        [fn('COUNT', col('VideoTranscript.id')), 'count'],
        [fn('MAX', col('VideoTranscript.processedAt')), 'lastProcessedAt'],
      ],
      where,
      group: ['speaker'],
      order: [[fn('COUNT', col('VideoTranscript.id')), 'DESC']],
      raw: true,
    });

    return res.status(200).json(rows.map((r) => ({
      speaker: r.speaker,
      count: Number(r.count) || 0,
      lastProcessedAt: r.lastProcessedAt,
    })));
  } catch (err) {
    console.error('[videoTranscript] listarSpeakers:', err);
    return res.status(500).json({ message: err.message });
  }
}

async function buscarPorId(req, res) {
  try {
    const transcript = await req.models.VideoTranscript.findByPk(req.params.id, {
      include: [
        {
          model: req.models.YoutubeVideo,
          as: 'video',
          include: [{ model: req.models.YoutubeChannel, as: 'channel' }],
        },
      ],
    });
    if (!transcript) return res.status(404).json({ message: 'Transcricao nao encontrada' });
    return res.status(200).json(transcript);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

const PROGRESS_ATTRS = ['id', 'status', 'source', 'progressPercent', 'progressStage', 'errorMessage', 'processedAt', 'updatedAt'];

async function buscarProgresso(req, res) {
  try {
    const transcript = await req.models.VideoTranscript.findByPk(req.params.id, { attributes: PROGRESS_ATTRS });
    if (!transcript) return res.status(404).json({ message: 'Transcricao nao encontrada' });
    return res.status(200).json(transcript);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

async function buscarProgressoBatch(req, res) {
  try {
    const ids = String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) return res.status(200).json([]);
    const transcripts = await req.models.VideoTranscript.findAll({ where: { id: ids }, attributes: PROGRESS_ATTRS });
    return res.status(200).json(transcripts);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

// Upload de audio pelo ADMIN (multipart). Grava sob o schema do contrato e deixa
// a transcricao 'pending' (o admin dispara depois, ou o helper ja fez o upload).
async function uploadAudio(req, res) {
  try {
    const { videoId } = req.params; // aqui videoId = PK (uuid) do YoutubeVideo
    if (!req.file) return res.status(400).json({ message: 'Arquivo de audio nao enviado' });

    const video = await req.models.YoutubeVideo.findByPk(videoId);
    if (!video) {
      await audioStorage.removeAudio(req.file.path).catch(() => {});
      return res.status(404).json({ message: 'Video nao encontrado' });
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

    return res.status(200).json({
      video: {
        id: video.id, videoId: video.videoId, audioSizeBytes: saved.size, audioUploadedAt: video.audioUploadedAt,
      },
      transcript,
    });
  } catch (err) {
    if (req.file && req.file.path) {
      await audioStorage.removeAudio(req.file.path).catch(() => {});
    }
    console.error('[videoTranscript] uploadAudio:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Upload de VIDEO avulso (Fase 7): sem canal do YouTube. Salva o video, extrai o
// audio e cria o YoutubeVideo + transcript 'pending' no canal virtual "Uploads manuais".
async function uploadVideo(req, res) {
  try {
    if (!req.file) return res.status(400).json({ message: 'Arquivo de vídeo não enviado' });

    const result = await videoUploadService.processVideoUpload(
      req.models, req.tenantSchema, req.file, { title: req.body.title }
    );

    return res.status(201).json({
      video: {
        id: result.video.id,
        videoId: result.video.videoId,
        title: result.video.title,
        durationSeconds: result.video.durationSeconds,
        audioReady: Boolean(result.video.audioPath),
      },
      channelId: result.channel.id,
      transcript: { id: result.transcript.id, status: result.transcript.status },
      warning: result.warning || null,
    });
  } catch (err) {
    if (req.file && req.file.path) {
      await fs.promises.unlink(req.file.path).catch(() => {});
    }
    console.error('[videoTranscript] uploadVideo:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Importa um VIDEO por URL (YouTube etc.): o yt-dlp baixa e o resto segue o mesmo
// fluxo do upload manual. Pode demorar (download); responde 201 ao concluir.
async function importVideoFromUrl(req, res) {
  try {
    const url = String(req.body.url || '').trim();
    if (!url) return res.status(400).json({ message: 'Informe o link do vídeo' });

    const result = await videoUploadService.processVideoFromUrl(
      req.models, req.tenantSchema, url, { title: req.body.title }
    );

    return res.status(201).json({
      video: {
        id: result.video.id,
        videoId: result.video.videoId,
        title: result.video.title,
        durationSeconds: result.video.durationSeconds,
        audioReady: Boolean(result.video.audioPath),
      },
      channelId: result.channel.id,
      transcript: { id: result.transcript.id, status: result.transcript.status },
      warning: result.warning || null,
    });
  } catch (err) {
    console.error('[videoTranscript] importVideoFromUrl:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Dispara a transcricao on-demand: marca 'processing' de forma sincrona (feedback
// imediato) e roda o Whisper em background; done/failed ficam gravados no transcript.
async function transcribeUploadedAudio(req, res) {
  const { videoId } = req.params; // PK (uuid) do YoutubeVideo
  let prepared;
  try {
    prepared = await transcriptionService.prepareOnDemandTranscription(req.models, videoId);
  } catch (err) {
    console.error('[videoTranscript] disparo falhou:', err.message);
    return res.status(400).json({ message: err.message });
  }

  res.status(202).json(prepared.transcript);

  setImmediate(() => {
    transcriptionService.runTranscriptionJob(req.models, prepared.video, prepared.transcript, prepared.mediaPath)
      .catch((err) => console.error(`[videoTranscript] job de transcricao falhou (video ${videoId}):`, err.message));
  });
  return undefined;
}

async function baixarAudio(req, res) {
  try {
    const { videoId } = req.params; // PK (uuid) do YoutubeVideo
    const video = await req.models.YoutubeVideo.findByPk(videoId);
    if (!video) return res.status(404).json({ message: 'Video nao encontrado' });
    if (!video.audioPath) return res.status(404).json({ message: 'Este video nao tem audio anexado' });
    if (!fs.existsSync(video.audioPath)) {
      return res.status(410).json({ message: 'Arquivo de audio foi removido do servidor' });
    }

    const stat = fs.statSync(video.audioPath);
    const ext = path.extname(video.audioPath).toLowerCase();
    const mimeMap = {
      '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/opus', '.flac': 'audio/flac', '.aac': 'audio/aac', '.webm': 'audio/webm',
    };
    const contentType = mimeMap[ext] || 'audio/mpeg';
    const filename = `${video.videoId}${ext}`;
    const isDownload = req.query.download === '1' || req.query.download === 'true';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="${filename}"`);

    const { range } = req.headers;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : stat.size - 1;
        if (Number.isFinite(start) && start < stat.size && end >= start) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(video.audioPath, { start, end }).pipe(res);
          return null;
        }
      }
    }

    fs.createReadStream(video.audioPath).pipe(res);
    return null;
  } catch (err) {
    console.error('[videoTranscript] baixarAudio:', err);
    return res.status(500).json({ message: err.message });
  }
}

// Edicao manual do transcript/resumo/SEO + flag published. (Webhooks de publicacao
// serao ligados na fase de catalogo/webhooks.)
async function atualizar(req, res) {
  try {
    const transcript = await req.models.VideoTranscript.findByPk(req.params.id);
    if (!transcript) return res.status(404).json({ message: 'Transcricao nao encontrada' });

    const allowed = {};
    if (typeof req.body.transcript === 'string') allowed.transcript = req.body.transcript;
    if (typeof req.body.summary === 'string') allowed.summary = req.body.summary;
    if (Array.isArray(req.body.bulletPoints)) allowed.bulletPoints = req.body.bulletPoints;
    if (typeof req.body.published === 'boolean') allowed.published = req.body.published;
    if (typeof req.body.seoMetaTitle === 'string') allowed.seoMetaTitle = req.body.seoMetaTitle.slice(0, 160);
    if (typeof req.body.seoMetaDescription === 'string') allowed.seoMetaDescription = req.body.seoMetaDescription.slice(0, 320);
    if (Array.isArray(req.body.seoKeywords)) {
      allowed.seoKeywords = req.body.seoKeywords.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim().toLowerCase());
    }
    if (typeof req.body.seoSlug === 'string') allowed.seoSlug = slugify(req.body.seoSlug, { maxLength: 200 });
    if (req.body.category === null || req.body.category === '') {
      allowed.category = null;
    } else if (typeof req.body.category === 'string') {
      allowed.category = req.body.category.trim().slice(0, 80);
    }
    if (req.body.speaker === null || req.body.speaker === '') {
      allowed.speaker = null;
    } else if (typeof req.body.speaker === 'string') {
      allowed.speaker = req.body.speaker.trim().slice(0, 160);
    }

    await transcript.update(allowed);
    return res.status(200).json(transcript);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function remover(req, res) {
  try {
    const transcript = await req.models.VideoTranscript.findByPk(req.params.id);
    if (!transcript) return res.status(404).json({ message: 'Transcricao nao encontrada' });
    await transcript.destroy();
    return res.status(204).send();
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Exporta a transcrição inteira (?format=srt|vtt|txt|txt-tc) como download.
async function exportarTranscricao(req, res) {
  try {
    const transcript = await req.models.VideoTranscript.findByPk(req.params.id, {
      attributes: ['transcript', 'segments'],
      include: [{ model: req.models.YoutubeVideo, as: 'video', attributes: ['title', 'videoId'] }],
    });
    if (!transcript) return res.status(404).json({ message: 'Transcricao nao encontrada' });

    const { content, ext, mime } = videoSubtitleService.exportTranscript(transcript, req.query.format);
    if (!content || !content.trim()) return res.status(400).json({ message: 'Transcrição vazia (sem texto para exportar)' });

    const base = (transcript.video && transcript.video.title) || 'transcricao';
    const filename = `${slugify(base, { maxLength: 60 }) || 'transcricao'}.${ext}`;
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(content);
  } catch (err) {
    console.error('[videoTranscript] exportar:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

async function cancelar(req, res) {
  try {
    const result = await transcriptionService.cancelTranscript(req.models, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoTranscript] cancelar:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

async function reativarTranscricao(req, res) {
  try {
    const result = await transcriptionService.reactivateFailedTranscriptByVideoId(req.models, req.params.videoId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoTranscript] reativar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

async function enfileirar(req, res) {
  try {
    const result = await transcriptionService.markTranscriptPending(req.models, req.params.videoId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoTranscript] enfileirar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

async function regerarResumo(req, res) {
  try {
    const transcript = await transcriptionService.regenerateSummary(req.models, req.params.id);
    return res.status(200).json(transcript);
  } catch (err) {
    console.error('[videoTranscript] regerarResumo:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// --- Configuracoes de analise (Fase 8) ---

// Padrao de instrucoes de analise do CONTRATO (+ o default do sistema como placeholder).
async function buscarVideoSettings(req, res) {
  try {
    const settings = await videoSettingsService.getSettings(req.models);
    return res.status(200).json({
      analysisInstructions: settings.analysisInstructions || '',
      defaultInstructions: videoSummary.DEFAULT_INSTRUCTIONS,
      productionRules: videoSettingsService.normalizeRules(settings.productionRules || videoSettingsService.DEFAULT_RULES),
    });
  } catch (err) {
    console.error('[videoSettings] buscar:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

async function atualizarVideoSettings(req, res) {
  try {
    const settings = await videoSettingsService.updateSettings(req.models, {
      analysisInstructions: req.body.analysisInstructions,
      productionRules: req.body.productionRules,
    });
    return res.status(200).json({
      analysisInstructions: settings.analysisInstructions || '',
      defaultInstructions: videoSummary.DEFAULT_INSTRUCTIONS,
      productionRules: videoSettingsService.normalizeRules(settings.productionRules || videoSettingsService.DEFAULT_RULES),
    });
  } catch (err) {
    console.error('[videoSettings] atualizar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Override das instrucoes de analise so para um video (string vazia limpa o override).
async function atualizarInstrucoesVideo(req, res) {
  try {
    const video = await req.models.YoutubeVideo.findByPk(req.params.videoId);
    if (!video) return res.status(404).json({ message: 'Video nao encontrado' });
    const raw = req.body.analysisInstructionsOverride;
    const value = typeof raw === 'string' ? raw.trim() : '';
    await video.update({ analysisInstructionsOverride: value || null });
    return res.status(200).json({ id: video.id, analysisInstructionsOverride: video.analysisInstructionsOverride || '' });
  } catch (err) {
    console.error('[videoSettings] atualizarInstrucoesVideo:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Status do worker cross-tenant (config + se esta rodando + janela horaria).
async function statusWorker(req, res) {
  try {
    return res.status(200).json(videoTranscriptWorker.getStatus());
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

// Dispara o worker agora para ESTE contrato (processa 1 pendente com audio em disco).
async function rodarWorkerAgora(req, res) {
  try {
    const limit = Math.min(Number(req.body && req.body.limit) || 1, 10);
    const result = await videoTranscriptWorker.runOnceForTenant(req.models, { limit });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

module.exports = {
  listar,
  listarSpeakers,
  buscarVideoSettings,
  atualizarVideoSettings,
  atualizarInstrucoesVideo,
  statusWorker,
  rodarWorkerAgora,
  buscarPorId,
  buscarProgresso,
  buscarProgressoBatch,
  uploadAudio,
  uploadVideo,
  importVideoFromUrl,
  baixarAudio,
  transcribeUploadedAudio,
  atualizar,
  remover,
  exportarTranscricao,
  cancelar,
  reativarTranscricao,
  enfileirar,
  regerarResumo,
};
