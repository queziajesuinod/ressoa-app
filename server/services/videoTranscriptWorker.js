const { Op } = require('sequelize');
const { control } = require('../db');
const { tenantModels } = require('../db/tenancy');
const transcriptionService = require('./transcriptionService');
const whisper = require('./transcription');

// WORKER de transcricao CROSS-TENANT. Varre todos os contratos ativos, pega
// transcricoes 'pending' cujo audio ja esta no volume e roda o Whisper — uma de
// cada vez (o motor local processa 1 por vez; o motor API tambem serializamos p/
// nao estourar rate limit). Sem infra propria: reaproveita transcriptionService.

let isWorking = false;

function getConfig() {
  return {
    enabled: process.env.TRANSCRIPT_WORKER_ENABLED !== 'false',
    intervalMs: Number(process.env.TRANSCRIPT_WORKER_INTERVAL_MS) || 60000,
    hourStart: process.env.TRANSCRIPT_WORKER_HOUR_START,
    hourEnd: process.env.TRANSCRIPT_WORKER_HOUR_END,
    maxPerTick: Number(process.env.TRANSCRIPT_WORKER_MAX_PER_TICK) || 1,
    tz: process.env.TRANSCRIPT_WORKER_TZ || null,
    engine: whisper.getEngine(),
  };
}

function currentHour(tz) {
  if (!tz) return new Date().getHours();
  const s = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: tz }).format(new Date());
  return Number(s) % 24;
}

// Janela horaria opcional: se HOUR_START/HOUR_END nao estiverem definidos (ou forem
// iguais), o worker roda 24h. Senao, so dentro de [start, end) — inclusive quando a
// janela cruza a meia-noite (ex.: 22-6).
function isInWindow() {
  const cfg = getConfig();
  if (cfg.hourStart == null || cfg.hourEnd == null || cfg.hourStart === '' || cfg.hourEnd === '') return true;
  const start = Number(cfg.hourStart);
  const end = Number(cfg.hourEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return true;
  const h = currentHour(cfg.tz);
  return start < end ? (h >= start && h < end) : (h >= start || h < end);
}

async function listActiveTenants() {
  return control.Tenant.findAll({ where: { status: 'active' } });
}

async function getNextPending(models) {
  return models.VideoTranscript.findOne({
    where: { status: 'pending' },
    include: [{
      model: models.YoutubeVideo,
      as: 'video',
      required: true,
      where: { ignored: false, audioPath: { [Op.ne]: null } },
    }],
    order: [['updatedAt', 'ASC']],
  });
}

// Processa ate `limit` pendentes de UM contrato. Retorna resumo do que rodou.
async function processTenant(models, tenantLabel, { limit = 1 } = {}) {
  const processed = [];
  for (let i = 0; i < limit; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const next = await getNextPending(models);
    if (!next) break;
    // eslint-disable-next-line no-await-in-loop
    try {
      // eslint-disable-next-line no-await-in-loop
      const updated = await transcriptionService.processPendingTranscript(models, next.id);
      processed.push({ transcriptId: updated.id, status: updated.status, videoId: next.video.videoId });
      console.log(`[transcriptWorker] ${tenantLabel}: "${next.video.title}" -> ${updated.status}`);
    } catch (err) {
      processed.push({ transcriptId: next.id, status: 'failed', error: err.message });
      console.error(`[transcriptWorker] ${tenantLabel}: erro em ${next.video.videoId}: ${err.message}`);
    }
  }
  return processed;
}

// Um ciclo: varre todos os contratos ativos. `force` ignora a janela horaria.
async function processTick({ force = false } = {}) {
  const cfg = getConfig();
  if (!cfg.enabled) return { skipped: true, reason: 'worker desativado (TRANSCRIPT_WORKER_ENABLED=false)' };
  if (!force && !isInWindow()) return { skipped: true, reason: 'fora da janela horaria' };
  if (isWorking) return { skipped: true, reason: 'ja rodando' };

  isWorking = true;
  const results = [];
  try {
    const tenants = await listActiveTenants();
    for (const tenant of tenants) {
      const models = tenantModels(tenant.schemaName);
      // eslint-disable-next-line no-await-in-loop
      const processed = await processTenant(models, tenant.slug, { limit: cfg.maxPerTick });
      if (processed.length) results.push({ tenant: tenant.slug, processed });
    }
  } finally {
    isWorking = false;
  }
  const total = results.reduce((n, r) => n + r.processed.length, 0);
  return { processed: total, tenants: results };
}

// Disparo manual (admin) para UM contrato — ignora janela; processa 1 pendente.
async function runOnceForTenant(models, { limit = 1 } = {}) {
  if (isWorking) return { skipped: true, reason: 'worker ja rodando' };
  isWorking = true;
  try {
    const processed = await processTenant(models, 'on-demand', { limit });
    return { processed: processed.length, items: processed };
  } finally {
    isWorking = false;
  }
}

// Reseta transcricoes 'processing' orfas (restart do servidor) de volta para 'pending',
// em todos os contratos ativos.
async function recoverStaleTranscripts() {
  let total = 0;
  const tenants = await listActiveTenants();
  for (const tenant of tenants) {
    const models = tenantModels(tenant.schemaName);
    // eslint-disable-next-line no-await-in-loop
    const [count] = await models.VideoTranscript.update(
      {
        status: 'pending', progressPercent: 0, progressStage: null, errorMessage: 'Reiniciado apos restart do servidor',
      },
      { where: { status: 'processing' } }
    );
    total += count;
  }
  if (total > 0) console.log(`[transcriptWorker] ${total} transcricao(oes) orfa(s) resetada(s) para pending apos restart`);
  return total;
}

function getStatus() {
  const cfg = getConfig();
  return {
    config: cfg,
    isWorking,
    inWindow: isInWindow(),
    now: new Date().toISOString(),
  };
}

module.exports = {
  getConfig,
  isInWindow,
  processTick,
  runOnceForTenant,
  recoverStaleTranscripts,
  getStatus,
};
