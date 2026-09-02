const fss = require('fs');
const whisper = require('./transcription');
const videoSummary = require('./videoSummaryService');
const videoSettings = require('./videoSettingsService');
const { slugify } = require('../utils/slugify');

// MULTI-TENANT: todas as funcoes recebem `models` (ligados ao schema do contrato).
// Nunca importam models globalmente. Portado do portal-iecg (single-tenant).
// Webhooks, backfill e clips ficam para fases posteriores.

function htmlToPlainText(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function hasTranscriptText(transcript) {
  return Boolean(htmlToPlainText(transcript && transcript.transcript).trim());
}

// Resolve o arquivo de midia para transcricao, verificando existencia em DISCO
// (nao confia so na coluna do banco). Prefere o audio; cai para o video se preciso.
function resolveMediaForTranscription(video) {
  const audio = video.audioPath && fss.existsSync(video.audioPath) ? video.audioPath : null;
  const videoFile = video.videoPath && fss.existsSync(video.videoPath) ? video.videoPath : null;
  const mediaPath = audio || videoFile;
  return { mediaPath, isAudio: Boolean(audio), isVideo: !audio && Boolean(videoFile) };
}

async function getOrCreateTranscript(models, youtubeVideoId) {
  let transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId } });
  if (!transcript) {
    transcript = await models.VideoTranscript.create({ youtubeVideoId, status: 'pending' });
  }
  return transcript;
}

async function markTranscriptPending(models, youtubeVideoId) {
  let transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId } });
  if (!transcript) {
    transcript = await models.VideoTranscript.create({ youtubeVideoId, status: 'pending' });
  } else {
    if (transcript.status === 'processing') {
      throw new Error('Transcricao em processamento nao pode ser alterada');
    }
    transcript.status = 'pending';
    transcript.errorMessage = null;
    transcript.progressPercent = 0;
    transcript.progressStage = null;
    transcript.processedAt = null;
    await transcript.save();
  }
  return transcript;
}

async function generateAndSaveSummary(models, transcript, video) {
  if (!videoSummary.hasConfiguredProvider()) {
    console.warn('[summary] nenhum provedor de LLM configurado, pulando geracao de resumo');
    return null;
  }
  try {
    const instructions = await videoSettings.resolveInstructions(models, video);
    const result = await videoSummary.generateSummary(htmlToPlainText(transcript.transcript), {
      title: video.title,
      language: transcript.language || 'pt',
      instructions,
    });
    transcript.summary = result.summary;
    transcript.bulletPoints = result.bulletPoints;
    transcript.seoMetaTitle = result.metaTitle || (video.title || '').slice(0, 160);
    transcript.seoMetaDescription = result.metaDescription;
    transcript.seoKeywords = result.keywords;
    transcript.seoSlug = slugify(result.slug || video.title || '', { maxLength: 200 });
    if (result.speaker) transcript.speaker = result.speaker;
    await transcript.save();
    console.log(`[summary] gerado para "${video.title}" (speaker="${transcript.speaker || '?'}", ${result.bulletPoints.length} bullets, ${result.keywords.length} keywords)`);
    return result;
  } catch (err) {
    console.error('[summary] erro ao gerar resumo:', err.message);
    return null;
  }
}

// Executa o Whisper e finaliza o transcript (done/failed). NAO marca 'processing'
// (o chamador ja marcou). Salva progresso ao longo do caminho.
async function runTranscriptionJob(models, video, transcript, mediaPath) {
  try {
    console.log(`[whisper:${whisper.getEngine()}] transcrevendo ${video.videoId} (${mediaPath})...`);
    let lastSavedPct = 0;
    let lastSaveAt = 0;
    const VT = models.VideoTranscript;
    const result = await whisper.transcribeAudioFile(mediaPath, {
      languageHint: 'pt',
      onProgress: (evt) => {
        if (evt.event !== 'progress') return;
        const pct = Number(evt.percent || 0);
        const now = Date.now();
        if (pct - lastSavedPct >= 2 || (now - lastSaveAt >= 10000 && pct > lastSavedPct) || pct >= 99) {
          lastSavedPct = pct;
          lastSaveAt = now;
          VT.update(
            { progressPercent: Math.min(pct, 99.99) },
            { where: { id: transcript.id } }
          ).catch((err) => console.warn('[progress] falha ao salvar:', err.message));
        }
      },
    });

    transcript.transcript = result.text;
    transcript.segments = Array.isArray(result.segments) && result.segments.length ? result.segments : null;
    transcript.words = Array.isArray(result.words) && result.words.length ? result.words : null;
    transcript.language = result.language || 'pt';
    transcript.source = whisper.getEngine() === 'local' ? 'whisper' : 'whisper_api';
    transcript.status = 'done';
    transcript.processedAt = new Date();
    transcript.errorMessage = null;
    transcript.progressPercent = 100;
    transcript.progressStage = 'summary';
    await transcript.save();

    await generateAndSaveSummary(models, transcript, video);
    transcript.progressStage = null;
    await transcript.save();

    return transcript;
  } catch (err) {
    transcript.status = 'failed';
    transcript.errorMessage = err.message;
    transcript.progressPercent = 0;
    transcript.progressStage = null;
    await transcript.save();
    throw err;
  }
}

// Disparo on-demand: valida a midia EM DISCO (audio ou video), marca 'processing'
// e devolve o necessario para o controller rodar em background e responder na hora.
async function prepareOnDemandTranscription(models, youtubeVideoId) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId);
  if (!video) throw new Error('Video nao encontrado');
  if (video.ignored) throw new Error('Este video esta marcado como ignorado.');

  const { mediaPath } = resolveMediaForTranscription(video);
  if (!mediaPath) {
    throw new Error('Nao ha audio nem video no volume para transcrever. Anexe o audio pelo helper.');
  }

  const transcript = await getOrCreateTranscript(models, youtubeVideoId);
  transcript.status = 'processing';
  transcript.errorMessage = null;
  transcript.progressPercent = 0;
  transcript.progressStage = 'whisper';
  await transcript.save();

  return { video, transcript, mediaPath };
}

// Processa um transcript 'pending' (caminho do WORKER): valida a midia em disco,
// marca 'processing' e roda o Whisper. Retorna o transcript finalizado (done/failed).
async function processPendingTranscript(models, transcriptId) {
  const transcript = await models.VideoTranscript.findByPk(transcriptId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!transcript) throw new Error('Transcricao nao encontrada');
  if (transcript.status === 'processing') return transcript; // ja em andamento

  const video = transcript.video || await models.YoutubeVideo.findByPk(transcript.youtubeVideoId);
  if (!video) throw new Error('Video nao encontrado');
  if (video.ignored) throw new Error('Video ignorado');

  const { mediaPath } = resolveMediaForTranscription(video);
  if (!mediaPath) throw new Error('Sem audio nem video no volume para transcrever');

  transcript.status = 'processing';
  transcript.errorMessage = null;
  transcript.progressPercent = 0;
  transcript.progressStage = 'whisper';
  await transcript.save();

  return runTranscriptionJob(models, video, transcript, mediaPath);
}

async function regenerateSummary(models, transcriptId) {
  const transcript = await models.VideoTranscript.findByPk(transcriptId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!transcript) throw new Error('Transcricao nao encontrada');
  if (!transcript.transcript) throw new Error('Transcricao sem texto para resumir');

  const instructions = transcript.video
    ? await videoSettings.resolveInstructions(models, transcript.video)
    : null;
  const result = await videoSummary.generateSummary(htmlToPlainText(transcript.transcript), {
    title: transcript.video && transcript.video.title,
    language: transcript.language || 'pt',
    instructions,
  });
  transcript.summary = result.summary;
  transcript.bulletPoints = result.bulletPoints;
  transcript.seoMetaTitle = result.metaTitle || ((transcript.video && transcript.video.title) || '').slice(0, 160);
  transcript.seoMetaDescription = result.metaDescription;
  transcript.seoKeywords = result.keywords;
  transcript.seoSlug = slugify(result.slug || (transcript.video && transcript.video.title) || '', { maxLength: 200 });
  if (result.speaker) transcript.speaker = result.speaker;
  await transcript.save();
  return transcript;
}

// Cancela uma transcricao em andamento: mata o processo local ativo (se houver)
// e marca 'failed'. No motor API nao ha processo para matar.
async function cancelTranscript(models, transcriptId) {
  const transcript = await models.VideoTranscript.findByPk(transcriptId);
  if (!transcript) throw new Error('Transcricao nao encontrada');

  const killedWhisper = whisper.killActiveTranscription();

  transcript.status = 'failed';
  transcript.errorMessage = 'Cancelada manualmente pelo administrador';
  transcript.progressPercent = 0;
  transcript.progressStage = null;
  await transcript.save();

  return { transcript, killed: { killedWhisper } };
}

async function reactivateFailedTranscriptByVideoId(models, youtubeVideoId) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId);
  if (!video) throw new Error('Video nao encontrado');

  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId } });
  if (!transcript) throw new Error('Transcricao nao encontrada');
  if (transcript.status === 'processing') {
    throw new Error('Transcricao em processamento nao pode ser reativada');
  }
  if (transcript.status !== 'failed') {
    throw new Error('Apenas transcricoes com falha podem ser reativadas');
  }

  transcript.status = 'pending';
  transcript.errorMessage = null;
  transcript.progressPercent = 0;
  transcript.progressStage = null;
  transcript.processedAt = null;
  await transcript.save();
  return transcript;
}

module.exports = {
  htmlToPlainText,
  hasTranscriptText,
  resolveMediaForTranscription,
  getOrCreateTranscript,
  markTranscriptPending,
  runTranscriptionJob,
  prepareOnDemandTranscription,
  processPendingTranscript,
  regenerateSummary,
  cancelTranscript,
  reactivateFailedTranscriptByVideoId,
};
