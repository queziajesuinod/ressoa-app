const crypto = require('crypto');
const videoStorage = require('./videoStorageService');
const audioStorage = require('./audioStorageService');
const ffmpeg = require('./ffmpegService');
const transcriptionService = require('./transcriptionService');
const ytDlp = require('./ytDlpService');

// Upload de video AVULSO (Fase 7): sem canal do YouTube. Os videos enviados ficam
// pendurados num canal virtual "Uploads manuais" por contrato, reaproveitando todo o
// pipeline de transcricao/recorte (que sempre parte de um YoutubeVideo).

const UPLOADS_CHANNEL_ID = '__uploads__';

// Canal virtual (get-or-create) que agrupa os uploads manuais do contrato. Nao tem
// OAuth: serve so para pendurar os videos enviados.
async function getOrCreateUploadsChannel(models) {
  let channel = await models.YoutubeChannel.findOne({ where: { channelId: UPLOADS_CHANNEL_ID } });
  if (!channel) {
    channel = await models.YoutubeChannel.create({
      channelId: UPLOADS_CHANNEL_ID,
      ownerName: 'Uploads manuais',
      channelName: 'Uploads manuais',
      active: true,
    });
  }
  return channel;
}

// Processa um video enviado: salva o arquivo, extrai o audio (best-effort) e cria o
// YoutubeVideo + VideoTranscript 'pending'. `file` = objeto do multer ({ path, originalname, size }).
// Retorna { channel, video, transcript, warning }. Em falha, limpa o que criou e relanca.
async function processVideoUpload(models, schema, file, { title } = {}) {
  const channel = await getOrCreateUploadsChannel(models);
  // videoId sintetico (unico por schema); o arquivo em disco usa video.id (uuid) como chave.
  const videoKey = `upload:${crypto.randomUUID()}`;
  const cleanTitle = String(title || file.originalname || 'Vídeo enviado').trim().slice(0, 512) || 'Vídeo enviado';

  const video = await models.YoutubeVideo.create({
    youtubeChannelId: channel.id,
    videoId: videoKey,
    title: cleanTitle,
    publishedAt: new Date(),
  });

  let savedVideoPath = null;
  let savedAudioPath = null;
  let tmpAudio = null;
  try {
    // 1) salva o video em disco (chave = id do row -> nome de arquivo sem ':').
    const savedVideo = await videoStorage.saveVideo(schema, video.id, file.path, file.originalname);
    savedVideoPath = savedVideo.path;

    const patch = {
      videoPath: savedVideo.path,
      videoSizeBytes: savedVideo.size,
      videoUploadedAt: new Date(),
    };

    // 2) duracao (best-effort via ffprobe).
    const duration = await ffmpeg.probeDurationSeconds(savedVideo.path);
    if (duration) patch.durationSeconds = duration;

    // 3) extrai o audio para a transcricao. Se falhar, degrada: transcreve do video direto.
    let warning = null;
    try {
      tmpAudio = await ffmpeg.extractAudioToTemp(savedVideo.path);
      const savedAudio = await audioStorage.saveAudio(schema, video.id, tmpAudio, 'audio.mp3');
      savedAudioPath = savedAudio.path;
      tmpAudio = null; // saveAudio moveu o arquivo
      patch.audioPath = savedAudio.path;
      patch.audioSizeBytes = savedAudio.size;
      patch.audioUploadedAt = new Date();
    } catch (err) {
      warning = `Não foi possível extrair o áudio (${err.message}). A transcrição usará o vídeo diretamente.`;
      console.warn(`[videoUpload] ${warning}`);
    }

    await video.update(patch);

    // 4) cria o transcript 'pending' (o worker ou o disparo on-demand cuidam do resto).
    const transcript = await transcriptionService.getOrCreateTranscript(models, video.id);

    return {
      channel, video, transcript, warning,
    };
  } catch (err) {
    // Rollback do que foi criado, para nao deixar row/arquivo orfaos.
    await ffmpeg.cleanupTemp(tmpAudio);
    await videoStorage.removeVideo(savedVideoPath).catch(() => {});
    await audioStorage.removeAudio(savedAudioPath).catch(() => {});
    await video.destroy().catch(() => {});
    throw err;
  }
}

// Importa um video a partir de uma URL (YouTube etc.): baixa com o yt-dlp para um
// arquivo temporario e roda pelo MESMO fluxo do upload manual. Limpa o temporario
// ao final (sucesso ou erro). Retorna { channel, video, transcript, warning }.
async function processVideoFromUrl(models, schema, url, { title } = {}) {
  const dl = await ytDlp.downloadToTemp(url);
  try {
    const file = { path: dl.path, originalname: dl.originalname, size: dl.size };
    const result = await processVideoUpload(models, schema, file, { title: title || dl.title });
    // Avisa quando o YouTube só liberou baixa resolução (comum sem login) — o corte 9:16
    // amplia a imagem, então baixa resolução na origem fica bem visível no Reel.
    if (dl.heightPx && dl.heightPx < 720) {
      const note = `Atenção: o link só liberou ${dl.heightPx}p. Para 1080p+ configure cookies do YouTube (YTDLP_COOKIES_FROM_BROWSER=chrome|edge|firefox) ou envie o arquivo original.`;
      result.warning = result.warning ? `${result.warning} ${note}` : note;
    }
    return result;
  } finally {
    await ytDlp.cleanupDir(dl.dir);
  }
}

module.exports = {
  UPLOADS_CHANNEL_ID,
  getOrCreateUploadsChannel,
  processVideoUpload,
  processVideoFromUrl,
};
