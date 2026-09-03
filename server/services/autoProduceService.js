const llmJson = require('./llmJsonService');
const analysis = require('./videoAnalysisService');
const clips = require('./videoClipService');
const style = require('./videoClipStyleService');
const director = require('./captionDirectorService');
const emphasis = require('./emphasisWordsService');
const motion = require('./motionGraphicsService');
const cover = require('./videoClipCoverService');
const render = require('./videoClipRenderService');
const settings = require('./videoSettingsService');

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
async function produceClip(models, schema, clip, rules) {
  const failed = [];
  const st = rules.style;
  const el = rules.elements;
  try {
    // lockStyle = não roda a IA de estilo (parte do estilo salvo/default e aplica os fixos).
    const base = st.lockStyle ? style.getEffectiveStyle(clip) : await style.suggestStyle(models, clip.id);
    await style.setStyle(models, clip.id, style.applyRules(base, st));
  } catch (_) { failed.push('estilo'); }
  if (el.dynamicCaption) {
    try { await director.generateCaptionPlan(models, clip.id); } catch (_) { failed.push('edição'); }
  }
  if (el.emphasis) {
    try { await emphasis.generateEmphasis(models, clip.id, { density: el.emphasisDensity }); } catch (_) { failed.push('destaques'); }
  }
  if (el.motion) {
    try { await motion.generateMotion(models, clip.id); } catch (_) { failed.push('motion'); }
  }
  if (el.cover) {
    try {
      const s = Number(clip.startSeconds) || 0;
      const e = Number(clip.endSeconds) || (s + 1);
      const at = Math.max(0, s + (e - s) * 0.15);
      await cover.setCoverFromFrame(models, schema, clip.id, at, null);
    } catch (_) { failed.push('capa'); }
  }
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
    const video = await models.YoutubeVideo.findByPk(videoId);
    if (!video) throw new Error('Vídeo não encontrado.');
    const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: videoId } });
    const segs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
    if (!segs.length) {
      throw new Error('Este vídeo ainda não tem transcrição com marcação de tempo. Rode a transcrição antes.');
    }

    // 0) REGRAS DE PRODUÇÃO (Fase 27): padrão do contrato + override do vídeo + ajuste do request.
    // Se o request trouxe regras, persiste como override do vídeo (fica lembrado).
    if (opts.rules && typeof opts.rules === 'object') {
      try { await video.update({ productionRulesOverride: opts.rules }); } catch (_) { /* segue com merge em memória */ }
    }
    const rules = await settings.resolveProductionRules(models, video, opts.rules);
    job.rules = rules;

    // 1) Análise (ganchos/emoções) — enriquece destaques e edição. Só se faltar.
    const hasHooks = transcript && Array.isArray(transcript.hooks) && transcript.hooks.length;
    const hasEmotions = transcript && Array.isArray(transcript.emotions) && transcript.emotions.length;
    if (!hasHooks || !hasEmotions) {
      job.phase = 'Analisando ganchos e emoções…';
      try { await analysis.generateAndSave(models, videoId); } catch (_) { job.warnings.push('análise (ganchos/emoções)'); }
    }

    // 2) Escolher os melhores momentos (sugerir recortes) — quantidade/duração das regras.
    job.phase = 'Escolhendo os melhores momentos…';
    const count = Math.min(Math.max(Number(opts.count) || rules.clips.count || 5, 1), MAX_CLIPS);
    const { clips: created } = await clips.suggestAndSave(models, videoId, {
      count, minSeconds: rules.clips.minSeconds, maxSeconds: rules.clips.maxSeconds,
    });
    const chosen = (created || []).slice(0, count);
    if (!chosen.length) {
      throw new Error('A IA não encontrou trechos para recortar. Ajuste as instruções do vídeo e tente de novo.');
    }
    job.total = chosen.length;

    // 3) Produzir cada recorte conforme as regras (estilo + elementos + capa + aprovar) e renderizar.
    for (const clip of chosen) {
      job.phase = `Produzindo recorte ${job.done + 1} de ${job.total}…`;
      // eslint-disable-next-line no-await-in-loop
      const failed = await produceClip(models, schema, clip, rules);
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
