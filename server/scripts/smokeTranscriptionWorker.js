/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');

const AUDIO_ROOT = path.join(os.tmpdir(), `ressoa-smoke-worker-${Date.now()}`);
process.env.AUDIO_STORAGE_PATH = AUDIO_ROOT;
process.env.TRANSCRIPT_WORKER_ENABLED = 'true';
process.env.TRANSCRIPT_WORKER_MAX_PER_TICK = '5';

const { sequelize, control } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const whisper = require('../services/transcription');
const videoSummary = require('../services/videoSummaryService');
const worker = require('../services/videoTranscriptWorker');

// Valida o WORKER de transcricao CROSS-TENANT com Whisper + LLM mockados.
// Prova: (1) processTick varre contratos ativos e transcreve pendentes com audio,
// (2) cada transcricao fica no schema do seu contrato, (3) runOnceForTenant processa
// só o contrato pedido, (4) recoverStaleTranscripts reseta 'processing' orfas.
// Roda: npm run smoke:transcription-worker

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

whisper.getEngine = () => 'api';
whisper.transcribeAudioFile = async () => ({
  text: 'transcricao mockada do worker.',
  language: 'pt',
  duration: 5,
  segments: [{ start: 0, end: 5, text: 'transcricao mockada do worker.' }],
});
videoSummary.hasConfiguredProvider = () => false; // pula resumo (foca no worker)

// Cria contrato + tenant no control plane + 1 video pending com audio em disco.
async function seedTenant(tag) {
  const slug = `wrk_${tag}_${Date.now()}`;
  const schema = schemaForTenant(slug);
  await provisionTenantSchema(schema);
  const tenant = await control.Tenant.create({
    slug, name: `Contrato ${tag}`, schemaName: schema, status: 'active'
  });
  const M = tenantModels(schema);

  const channel = M.YoutubeChannel.build({
    ownerName: `Dono ${tag}`, channelId: `UC_${tag}`, channelName: `Canal ${tag}`, uploadsPlaylistId: `UU_${tag}`,
  });
  channel.setRefreshToken('fake');
  await channel.save();

  const video = await M.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: `vid_${tag}`, title: `Video ${tag}`, publishedAt: new Date(), durationSeconds: 300,
  });
  fs.mkdirSync(path.join(AUDIO_ROOT, schema), { recursive: true });
  const audioPath = path.join(AUDIO_ROOT, schema, `vid_${tag}.mp3`);
  fs.writeFileSync(audioPath, 'FAKE');
  await video.update({ audioPath, audioSizeBytes: 4, audioUploadedAt: new Date() });
  await M.VideoTranscript.create({ youtubeVideoId: video.id, status: 'pending' });

  return {
    slug, schema, tenant, models: M, video,
  };
}

async function main() {
  await sequelize.authenticate();

  const A = await seedTenant('a');
  const B = await seedTenant('b');

  // --- 1) processTick varre os 2 contratos e transcreve os pendentes ---
  const tickRes = await worker.processTick({ force: true });
  assert(tickRes.processed === 2, `esperava 2 processadas no tick, veio ${tickRes.processed}`);
  const trxA = await A.models.VideoTranscript.findOne({ where: { youtubeVideoId: A.video.id } });
  const trxB = await B.models.VideoTranscript.findOne({ where: { youtubeVideoId: B.video.id } });
  assert(trxA.status === 'done' && trxA.source === 'whisper_api', `A deveria estar done: ${trxA.status}/${trxA.source}`);
  assert(trxB.status === 'done', `B deveria estar done: ${trxB.status}`);
  assert(String(trxA.transcript).includes('mockada'), 'texto nao gravou em A');
  console.log('[smoke] processTick OK: 2 contratos varridos, ambos done (source whisper_api).');

  // --- 2) idempotencia: sem pendentes, tick nao processa nada ---
  const tick2 = await worker.processTick({ force: true });
  assert(tick2.processed === 0, `segundo tick deveria processar 0, veio ${tick2.processed}`);
  console.log('[smoke] segundo tick OK: nada pendente, 0 processadas.');

  // --- 3) runOnceForTenant processa só o contrato pedido ---
  const v2 = await A.models.YoutubeVideo.create({
    youtubeChannelId: (await A.models.YoutubeChannel.findOne()).id, videoId: 'vid_a2', title: 'Video A2', publishedAt: new Date(), durationSeconds: 200,
  });
  const a2audio = path.join(AUDIO_ROOT, A.schema, 'vid_a2.mp3');
  fs.writeFileSync(a2audio, 'FAKE');
  await v2.update({ audioPath: a2audio, audioSizeBytes: 4, audioUploadedAt: new Date() });
  await A.models.VideoTranscript.create({ youtubeVideoId: v2.id, status: 'pending' });

  const runA = await worker.runOnceForTenant(A.models, { limit: 5 });
  assert(runA.processed === 1, `runOnceForTenant(A) deveria processar 1, veio ${runA.processed}`);
  const doneCountB = await B.models.VideoTranscript.count({ where: { status: 'pending' } });
  assert(doneCountB === 0, 'B nao deveria ter pendentes (nao foi tocado)');
  console.log('[smoke] runOnceForTenant OK: processou so o contrato A.');

  // --- 4) recoverStaleTranscripts reseta processing orfas ---
  await trxA.update({ status: 'processing', progressPercent: 42 });
  const recovered = await worker.recoverStaleTranscripts();
  assert(recovered >= 1, `esperava >=1 recuperada, veio ${recovered}`);
  const trxAafter = await A.models.VideoTranscript.findByPk(trxA.id);
  assert(trxAafter.status === 'pending' && Number(trxAafter.progressPercent) === 0, 'recover nao resetou para pending/0');
  console.log('[smoke] recoverStaleTranscripts OK: processing orfa -> pending.');

  // Limpeza
  await A.tenant.destroy();
  await B.tenant.destroy();
  await dropTenantSchema(A.schema);
  await dropTenantSchema(B.schema);
  fs.rmSync(AUDIO_ROOT, { recursive: true, force: true });
  console.log('[smoke] tenants, schemas e arquivos temporarios removidos');

  console.log('\n✅ WORKER de transcricao cross-tenant OK: varredura multi-contrato, isolamento, run-once e recover.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke transcription-worker falhou:', err.message);
  process.exit(1);
});
