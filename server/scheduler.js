const videoTranscriptWorker = require('./services/videoTranscriptWorker');
const videoClipRenderService = require('./services/videoClipRenderService');

// Scheduler minimalista. Por ora so o worker de transcricao cross-tenant; outros
// jobs (sync automatico de canais, limpeza de clips, etc.) entram nas proximas fases.

let started = false;

async function tick() {
  try {
    const result = await videoTranscriptWorker.processTick();
    if (result && result.processed > 0) {
      console.log(`[scheduler] transcricao: ${result.processed} processada(s) neste ciclo`);
    }
  } catch (err) {
    console.error('[scheduler] erro no tick de transcricao:', err.message);
  }
}

function startScheduler() {
  if (started) return;
  started = true;

  // Recupera recortes travados em 'rendering' (a fila em memória não sobrevive ao restart).
  videoClipRenderService.recoverStaleRenders().catch((err) => {
    console.error('[scheduler] erro ao recuperar renders orfaos:', err.message);
  });

  const cfg = videoTranscriptWorker.getConfig();
  if (!cfg.enabled) {
    console.log('[scheduler] worker de transcricao desativado (TRANSCRIPT_WORKER_ENABLED=false)');
    return;
  }

  // Recupera transcricoes orfas do restart, depois entra no loop.
  videoTranscriptWorker.recoverStaleTranscripts().catch((err) => {
    console.error('[scheduler] erro ao recuperar transcricoes orfas:', err.message);
  });

  tick();
  setInterval(tick, cfg.intervalMs);
  console.log(`[scheduler] iniciado — transcricao cross-tenant a cada ${Math.round(cfg.intervalMs / 1000)}s (motor: ${cfg.engine})`);
}

module.exports = { startScheduler };
