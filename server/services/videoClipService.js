const suggestion = require('./videoClipSuggestionService');
const videoSettings = require('./videoSettingsService');
const clipStorage = require('./clipStorageService');
const clipStyle = require('./videoClipStyleService');

// Persistencia/orquestracao dos RECORTES (Fase 9). Todas as funcoes recebem `models`
// (ligados ao schema do contrato). A geracao em si vive no videoClipSuggestionService.

async function loadVideoWithTranscript(models, youtubeVideoId) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId, {
    include: [{ model: models.VideoTranscript, as: 'transcript' }],
  });
  if (!video) throw new Error('Vídeo não encontrado');
  return video;
}

// Gera sugestoes e as persiste como VideoClip 'suggested'. Substitui as sugestoes
// anteriores (status 'suggested'/'failed'); mantem as ja aprovadas/renderizadas.
async function suggestAndSave(models, youtubeVideoId, opts = {}) {
  const video = await loadVideoWithTranscript(models, youtubeVideoId);
  const { transcript } = video;
  // Recortes exigem SEGMENTOS com timestamps (não só o texto). O status ('pending' etc.)
  // não bloqueia: basta haver segmentos — assim uma transcrição já concluída mas ainda
  // marcada como pendente é liberada para recorte.
  const segments = transcript && Array.isArray(transcript.segments) ? transcript.segments : null;
  if (!segments || !segments.length) {
    const temTexto = transcript && transcript.transcript && String(transcript.transcript).trim();
    throw new Error(temTexto
      ? 'A transcrição tem texto, mas sem marcações de tempo (timestamps) necessárias para recortar. Gere a transcrição pelo Whisper (não apenas texto) para liberar os recortes.'
      : 'Vídeo sem transcrição com timestamps. Rode a transcrição antes de sugerir recortes.');
  }

  // Recortes JÁ existentes (qualquer status): não são apagados e servem para NÃO repetir.
  const existingClips = await models.VideoClip.findAll({
    where: { youtubeVideoId },
    order: [['position', 'ASC']],
  });
  const existing = existingClips.map((c) => ({ start: Number(c.startSeconds), end: Number(c.endSeconds) }));

  const instructions = await videoSettings.resolveInstructions(models, video);
  const { clips, provider } = await suggestion.suggestClips(segments, {
    title: video.title,
    durationSeconds: video.durationSeconds,
    instructions,
    count: opts.count,
    minSeconds: opts.minSeconds,
    maxSeconds: opts.maxSeconds,
    existing,
  });

  // NÃO apaga nada — APÊNDA os novos, continuando a numeração de position.
  const basePos = existingClips.reduce((max, c) => Math.max(max, Number(c.position) || 0), -1) + 1;
  const created = await models.VideoClip.bulkCreate(
    clips.map((c, i) => ({
      youtubeVideoId,
      position: basePos + i,
      startSeconds: c.startSeconds,
      endSeconds: c.endSeconds,
      title: c.title,
      caption: c.caption,
      reason: c.reason,
      status: 'suggested',
    })),
    { returning: true },
  );

  await video.update({ clipsRequested: true });
  return { clips: created, provider };
}

// Cria um recorte MANUAL (a partir de um gancho, da seleção da transcrição, etc.).
// Nasce já 'approved' (o usuário escolheu explicitamente o trecho). Sem sobrepor-checagem:
// o usuário é dono da decisão.
async function createClip(models, youtubeVideoId, patch = {}) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId);
  if (!video) throw new Error('Vídeo não encontrado');
  const start = Math.max(0, Number(patch.startSeconds));
  const end = Math.max(0, Number(patch.endSeconds));
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start)) {
    throw new Error('Informe início e fim válidos (fim maior que o início).');
  }
  const last = await models.VideoClip.findOne({
    where: { youtubeVideoId },
    order: [['position', 'DESC']],
    attributes: ['position'],
  });
  const position = (last ? Number(last.position) || 0 : -1) + 1;

  // Semeia o estilo do recorte com as REGRAS DE PRODUÇÃO (Fase 27): recortes manuais também
  // seguem a identidade fixada (fonte/cor/posição/fundo/motor/texto-atrás). Só grava se houver
  // algum campo fixado — senão deixa null (usa o default na hora de editar/renderizar).
  let stylePlan;
  try {
    const rules = await videoSettings.resolveProductionRules(models, video);
    const sr = rules.style;
    const hasFixed = !!(sr.fontFamily || sr.color || sr.position || sr.maxLines || sr.captionEngine || sr.background || sr.textBehindSubject !== null);
    if (hasFixed) stylePlan = clipStyle.normalizeStyle(clipStyle.applyRules(clipStyle.DEFAULT_STYLE, sr));
  } catch (_) { /* sem regras → estilo default */ }

  const clip = await models.VideoClip.create({
    youtubeVideoId,
    position,
    startSeconds: Math.round(start * 1000) / 1000,
    endSeconds: Math.round(end * 1000) / 1000,
    title: patch.title ? String(patch.title).trim().slice(0, 200) : null,
    caption: patch.caption ? String(patch.caption).trim() : null,
    reason: patch.reason ? String(patch.reason).trim() : null,
    status: patch.status === 'suggested' ? 'suggested' : 'approved',
    ...(stylePlan ? { stylePlan } : {}),
  });
  await video.update({ clipsRequested: true });
  return clip;
}

// Corrige o TEXTO de um segmento da transcrição do vídeo-fonte do recorte (ex.: palavra
// que a IA transcreveu errado) e RE-SINCRONIZA as words daquele trecho — para a legenda
// queimada refletir a correção. Se a contagem de palavras não mudar, preserva o timing
// palavra-a-palavra; senão, redistribui proporcional ao tamanho dentro do trecho.
async function updateTranscriptSegment(models, clipId, index, text) {
  const clip = await models.VideoClip.findByPk(clipId, { attributes: ['id', 'youtubeVideoId'] });
  if (!clip) throw new Error('Recorte não encontrado');
  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  if (!transcript) throw new Error('Vídeo sem transcrição');

  const segments = Array.isArray(transcript.segments) ? transcript.segments.map((s) => ({ ...s })) : [];
  const i = Number(index);
  if (!Number.isInteger(i) || !segments[i]) throw new Error('Trecho não encontrado');

  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('O texto do trecho não pode ficar vazio');
  const seg = segments[i];
  seg.text = clean;
  const s = Number(seg.start);
  const e = Number(seg.end);

  let words = Array.isArray(transcript.words) ? transcript.words.map((w) => ({ ...w })) : null;
  if (words && words.length && Number.isFinite(s) && Number.isFinite(e)) {
    const before = words.filter((w) => Number(w.end) <= s);
    const after = words.filter((w) => Number(w.start) >= e);
    const inRange = words.filter((w) => Number(w.end) > s && Number(w.start) < e);
    const tokens = clean.split(' ').filter(Boolean);
    let repl;
    if (tokens.length === inRange.length && inRange.length) {
      repl = inRange.map((w, k) => ({ ...w, word: tokens[k] })); // mesma contagem: só troca o texto
    } else {
      const weights = tokens.map((t) => Math.max(1, t.length));
      const tot = weights.reduce((a, b) => a + b, 0) || 1;
      let tt = s;
      repl = tokens.map((t, k) => {
        const d = (e - s) * (weights[k] / tot);
        const we = k === tokens.length - 1 ? e : tt + d;
        const obj = { word: t, start: Math.round(tt * 1000) / 1000, end: Math.round(we * 1000) / 1000 };
        tt = we;
        return obj;
      });
    }
    words = [...before, ...repl, ...after].sort((a, b) => Number(a.start) - Number(b.start));
  }

  const patch = { segments };
  if (words) patch.words = words;
  // Mantém o texto corrido em sincronia com os segmentos.
  patch.transcript = segments.map((x) => String(x.text || '').trim()).filter(Boolean).join(' ');
  await transcript.update(patch);
  return { segments, words };
}

async function listClips(models, youtubeVideoId) {
  return models.VideoClip.findAll({
    where: { youtubeVideoId },
    order: [['position', 'ASC'], ['startSeconds', 'ASC']],
  });
}

// Lista recortes de TODOS os vídeos do contrato (galeria "Cortes"). Filtra por status
// (ex.: 'rendered' = prontos p/ baixar). Traz o título do vídeo de origem.
async function listAllClips(models, { status } = {}) {
  const where = {};
  if (status) where.status = status;
  return models.VideoClip.findAll({
    where,
    // A galeria só usa capa/status/título/duração — exclui os planos JSONB pesados
    // (stylePlan/captionPlan, que crescem com destaques/edição). Só o editor precisa deles.
    attributes: { exclude: ['stylePlan', 'captionPlan'] },
    include: [{ model: models.YoutubeVideo, as: 'video', attributes: ['id', 'title'] }],
    order: [['updatedAt', 'DESC']],
    limit: 500,
  });
}

async function requestClips(models, youtubeVideoId) {
  const video = await models.YoutubeVideo.findByPk(youtubeVideoId);
  if (!video) throw new Error('Vídeo não encontrado');
  await video.update({ clipsRequested: true });
  return video;
}

// Edicao manual do recorte: tempos (arrastar inicio/fim), titulo e legenda.
async function updateClip(models, clipId, patch = {}) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  if (['rendering', 'publishing'].includes(clip.status)) {
    throw new Error('Recorte em processamento não pode ser editado');
  }

  const allowed = {};
  if (patch.startSeconds !== undefined) allowed.startSeconds = Math.max(0, Number(patch.startSeconds));
  if (patch.endSeconds !== undefined) allowed.endSeconds = Math.max(0, Number(patch.endSeconds));
  const nextStart = allowed.startSeconds !== undefined ? allowed.startSeconds : Number(clip.startSeconds);
  const nextEnd = allowed.endSeconds !== undefined ? allowed.endSeconds : Number(clip.endSeconds);
  if (!(nextEnd > nextStart)) throw new Error('O fim do recorte deve ser maior que o início');

  if (patch.title !== undefined) allowed.title = patch.title === null ? null : String(patch.title).trim().slice(0, 200);
  if (patch.caption !== undefined) allowed.caption = patch.caption === null ? null : String(patch.caption).trim();

  await clip.update(allowed);
  return clip;
}

const STATUS_ACTIONS = {
  approve: { to: 'approved', from: ['suggested', 'failed', 'discarded'] },
  discard: { to: 'discarded', from: ['suggested', 'approved', 'failed', 'rendered'] },
};

async function setStatus(models, clipId, action) {
  const cfg = STATUS_ACTIONS[action];
  if (!cfg) throw new Error(`Ação inválida: ${action}`);
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  if (!cfg.from.includes(clip.status)) {
    throw new Error(`Não é possível ${action === 'approve' ? 'aprovar' : 'descartar'} um recorte com status "${clip.status}"`);
  }
  await clip.update({ status: cfg.to });
  return clip;
}

// Duplica um recorte (novo 'suggested', sem herdar render/publicação).
async function duplicateClip(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  const copy = await models.VideoClip.create({
    youtubeVideoId: clip.youtubeVideoId,
    position: (Number(clip.position) || 0) + 1,
    startSeconds: clip.startSeconds,
    endSeconds: clip.endSeconds,
    title: clip.title ? `${clip.title} (cópia)`.slice(0, 200) : null,
    caption: clip.caption,
    reason: clip.reason,
    stylePlan: clip.stylePlan,
    status: 'suggested',
  });
  return copy;
}

async function removeClip(models, schema, clipId) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  if (['rendering', 'publishing'].includes(clip.status)) {
    throw new Error('Recorte em processamento não pode ser removido');
  }
  // Limpa o MP4 renderizado + a prévia do disco antes de apagar o registro.
  await clipStorage.removeClipFile(clip.filePath).catch(() => {});
  if (schema) await clipStorage.removeAllForClip(schema, clip.id).catch(() => {});
  await clip.destroy();
  return true;
}

module.exports = {
  suggestAndSave,
  createClip,
  updateTranscriptSegment,
  listClips,
  listAllClips,
  requestClips,
  updateClip,
  duplicateClip,
  setStatus,
  removeClip,
};
