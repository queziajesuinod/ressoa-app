const insights = require('./videoInsightsService');
const videoSettings = require('./videoSettingsService');

// Orquestra a ANÁLISE do vídeo (Fases 12-14): persiste capítulos/ganchos no transcript
// e monta o "Resultado da Análise" (hub por vídeo). Recebe `models` já ligados ao schema.

async function loadVideoWithTranscript(models, youtubeVideoId) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId, {
    include: [{ model: models.VideoTranscript, as: 'transcript' }],
  });
  if (!video) throw new Error('Vídeo não encontrado');
  return video;
}

function segmentsOf(transcript) {
  return transcript && Array.isArray(transcript.segments) ? transcript.segments : null;
}

// Gera capítulos + ganchos e grava no transcript (substitui a análise anterior).
async function generateAndSave(models, youtubeVideoId, opts = {}) {
  const video = await loadVideoWithTranscript(models, youtubeVideoId);
  const { transcript } = video;
  const segments = segmentsOf(transcript);
  if (!segments || !segments.length) {
    const temTexto = transcript && transcript.transcript && String(transcript.transcript).trim();
    throw new Error(temTexto
      ? 'A transcrição tem texto, mas sem marcações de tempo (timestamps). Gere a transcrição pelo Whisper para liberar a análise.'
      : 'Vídeo sem transcrição com timestamps. Rode a transcrição antes de analisar.');
  }

  const instructions = await videoSettings.resolveInstructions(models, video);
  const {
    chapters, hooks, emotions, provider,
  } = await insights.generateInsights(segments, {
    title: video.title,
    durationSeconds: video.durationSeconds,
    instructions,
    maxChapters: opts.maxChapters,
    maxHooks: opts.maxHooks,
    maxEmotions: opts.maxEmotions,
  });

  await transcript.update({
    chapters, hooks, emotions, insightsGeneratedAt: new Date(),
  });
  return {
    chapters, hooks, emotions, provider,
  };
}

// Conta recortes por status (para o card "cortes sugeridos" do hub).
async function clipCounts(models, youtubeVideoId) {
  const clips = await models.VideoClip.findAll({
    where: { youtubeVideoId },
    attributes: ['status'],
  });
  const counts = { total: 0, suggested: 0, approved: 0, rendered: 0, published: 0 };
  for (const c of clips) {
    counts.total += 1;
    if (counts[c.status] !== undefined) counts[c.status] += 1;
  }
  return counts;
}

// Monta o "Resultado da Análise" (hub): estado da transcrição + contadores + entregáveis.
async function getAnalysis(models, youtubeVideoId) {
  const video = await loadVideoWithTranscript(models, youtubeVideoId);
  const { transcript } = video;
  const segments = segmentsOf(transcript);
  const chapters = transcript && Array.isArray(transcript.chapters) ? transcript.chapters : [];
  const hooks = transcript && Array.isArray(transcript.hooks) ? transcript.hooks : [];
  const emotions = transcript && Array.isArray(transcript.emotions) ? transcript.emotions : [];
  const clips = await clipCounts(models, youtubeVideoId);

  return {
    video: {
      id: video.id,
      title: video.title,
      durationSeconds: video.durationSeconds,
      thumbnailUrl: video.thumbnailUrl,
      hasSource: Boolean(video.videoPath),
    },
    transcript: transcript ? {
      id: transcript.id,
      status: transcript.status,
      progressPercent: Number(transcript.progressPercent) || 0,
      hasSummary: Boolean(transcript.summary && String(transcript.summary).trim()),
      segmentsReady: Boolean(segments && segments.length),
      wordsReady: Boolean(transcript.words && transcript.words.length),
      insightsGeneratedAt: transcript.insightsGeneratedAt,
    } : null,
    counts: {
      chapters: chapters.length,
      hooks: hooks.length,
      emotions: emotions.length,
      segments: segments ? segments.length : 0,
      clips,
    },
    chapters,
    hooks,
    emotions,
  };
}

module.exports = {
  generateAndSave,
  getAnalysis,
  clipCounts,
};
