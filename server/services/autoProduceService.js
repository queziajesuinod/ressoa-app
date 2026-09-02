const llmJson = require('./llmJsonService');
const analysis = require('./videoAnalysisService');
const clips = require('./videoClipService');
const style = require('./videoClipStyleService');
const director = require('./captionDirectorService');
const emphasis = require('./emphasisWordsService');
const cover = require('./videoClipCoverService');
const render = require('./videoClipRenderService');

// ───────────────────────── PRODUÇÃO EM 1 CLIQUE (Fase 21) ─────────────────────────
// Orquestra TODO o pipeline a partir de um vídeo: analisa (ganchos/emoções, se faltar) →
// escolhe os melhores momentos (sugere recortes) → em cada recorte aplica estilo (diretor
// de arte) + edição dinâmica (tracks) + palavras de destaque + capa automática → aprova →
// (opcional) enfileira o render. Roda em BACKGROUND com progresso consultável (poll),
// espelhando o padrão da fila de render. Cada passo de IA é best-effort (uma falha não
// aborta o lote — o recorte segue com o que deu certo).

const jobs = new Map(); // key `${schema}:${videoId}` -> job (com refs internas)
const keyOf = (schema, videoId) => `${schema}:${videoId}`;
const MAX_CLIPS = 10;

function getJob(schema, videoId) {
  return jobs.get(keyOf(schema, videoId)) || null;
}

// Versão segura p/ enviar ao cliente (sem models/sequelize dentro).
function publicJob(job) {
  if (!job) return { status: 'idle' };
  return {
    status: job.status,
    phase: job.phase,
    total: job.total,
    done: job.done,
    render: job.render,
    clipIds: job.clipIds,
    warnings: job.warnings,
    error: job.error || null,
  };
}

// Aplica estilo + edição + destaques + capa e aprova UM recorte. Retorna a lista de etapas
// que falharam (para avisar sem quebrar o lote).
async function produceClip(models, schema, clip) {
  const failed = [];
  try {
    const plan = await style.suggestStyle(models, clip.id);
    await style.setStyle(models, clip.id, plan);
  } catch (_) { failed.push('estilo'); }
  try {
    await director.generateCaptionPlan(models, clip.id);
  } catch (_) { failed.push('edição'); }
  try {
    await emphasis.generateEmphasis(models, clip.id);
  } catch (_) { failed.push('destaques'); }
  try {
    const s = Number(clip.startSeconds) || 0;
    const e = Number(clip.endSeconds) || (s + 1);
    const at = Math.max(0, s + (e - s) * 0.15);
    await cover.setCoverFromFrame(models, schema, clip.id, at, null);
  } catch (_) { failed.push('capa'); }
  try {
    await clips.setStatus(models, clip.id, 'approve');
  } catch (_) { /* pode já estar aprovado */ }
  return failed;
}

async function runJob(models, schema, videoId, opts) {
  const job = {
    status: 'running',
    phase: 'Preparando…',
    total: 0,
    done: 0,
    clipIds: [],
    warnings: [],
    error: null,
    render: !!opts.render,
    models,
    schema,
  };
  jobs.set(keyOf(schema, videoId), job);
  try {
    const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: videoId } });
    const segs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
    if (!segs.length) {
      throw new Error('Este vídeo ainda não tem transcrição com marcação de tempo. Rode a transcrição antes.');
    }

    // 1) Análise (ganchos/emoções) — enriquece destaques e edição. Só se faltar.
    const hasHooks = transcript && Array.isArray(transcript.hooks) && transcript.hooks.length;
    const hasEmotions = transcript && Array.isArray(transcript.emotions) && transcript.emotions.length;
    if (!hasHooks || !hasEmotions) {
      job.phase = 'Analisando ganchos e emoções…';
      try { await analysis.generateAndSave(models, videoId); } catch (_) { job.warnings.push('análise (ganchos/emoções)'); }
    }

    // 2) Escolher os melhores momentos (sugerir recortes).
    job.phase = 'Escolhendo os melhores momentos…';
    const count = Math.min(Math.max(Number(opts.count) || 5, 1), MAX_CLIPS);
    const { clips: created } = await clips.suggestAndSave(models, videoId, { count });
    const chosen = (created || []).slice(0, count);
    if (!chosen.length) {
      throw new Error('A IA não encontrou trechos para recortar. Ajuste as instruções do vídeo e tente de novo.');
    }
    job.total = chosen.length;

    // 3) Produzir cada recorte (estilo + edição + destaques + capa + aprovar) e opcionalmente renderizar.
    for (const clip of chosen) {
      job.phase = `Produzindo recorte ${job.done + 1} de ${job.total}…`;
      // eslint-disable-next-line no-await-in-loop
      const failed = await produceClip(models, schema, clip);
      if (failed.length) job.warnings.push(`recorte ${job.done + 1}: ${failed.join(', ')}`);
      job.clipIds.push(clip.id);
      job.done += 1;
      if (opts.render) {
        // fila serial de render (não bloqueia o lote); ignora erro individual.
        Promise.resolve(render.requestRender(models, schema, clip.id)).catch(() => {});
      }
    }

    job.phase = opts.render
      ? `${job.total} recorte(s) prontos — renderizando em segundo plano.`
      : `${job.total} recorte(s) prontos para revisar.`;
    job.status = 'done';
  } catch (err) {
    job.status = 'error';
    job.error = err.message;
    job.phase = 'Falhou';
  }
}

// Inicia a produção (fire-and-forget). Retorna o job atual (público). Impede 2 jobs no mesmo vídeo.
function start(models, schema, videoId, opts = {}) {
  const existing = getJob(schema, videoId);
  if (existing && existing.status === 'running') return publicJob(existing);
  runJob(models, schema, videoId, opts);
  return publicJob(getJob(schema, videoId));
}

function hasProvider() {
  return llmJson.hasConfiguredProvider();
}

module.exports = {
  start, getJob, publicJob, hasProvider,
};
