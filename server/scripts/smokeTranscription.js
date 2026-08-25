/* eslint-disable no-console */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Isola o storage de audio deste smoke num tmp dedicado (antes de qualquer require
// que leia a env). audioStorageService le AUDIO_STORAGE_PATH em tempo de chamada.
const AUDIO_ROOT = path.join(os.tmpdir(), `ressoa-smoke-audio-${Date.now()}`);
process.env.AUDIO_STORAGE_PATH = AUDIO_ROOT;

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const whisper = require('../services/transcription');
const videoSummary = require('../services/videoSummaryService');
const transcriptionService = require('../services/transcriptionService');
const helperController = require('../controllers/youtubeHelperController');
const transcriptController = require('../controllers/videoTranscriptController');

// Valida o pipeline de TRANSCRICAO tenant-scoped com Whisper + LLM MOCKADOS
// (sem chamar API/python real). Prova: (1) motor abstrato produz done + segments +
// source whisper_api, (2) resumo/SEO salvos, (3) upload do helper grava audio no
// schema do contrato e deixa pending, (4) isolamento entre contratos.
// Roda: npm run smoke:transcription

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

function mockRes() {
  const r = { statusCode: null, body: undefined };
  r.status = (code) => { r.statusCode = code; return r; };
  r.json = (body) => { r.body = body; return r; };
  r.send = () => { r.body = null; return r; };
  return r;
}

// --- Mocks: motor de transcricao + provedor de resumo ---
whisper.getEngine = () => 'api';
whisper.transcribeAudioFile = async () => ({
  text: 'Esta e a transcricao de teste do sermao sobre fe.',
  language: 'pt',
  duration: 12.5,
  segments: [
    { start: 0, end: 4.2, text: 'Esta e a transcricao de teste' },
    { start: 4.2, end: 12.5, text: 'do sermao sobre fe.' },
  ],
});
videoSummary.hasConfiguredProvider = () => true;
videoSummary.generateSummary = async () => ({
  summary: '<p>Um resumo devocional de teste.</p>',
  bulletPoints: ['Ponto 1', 'Ponto 2'],
  metaTitle: 'Fe que transforma',
  metaDescription: 'Uma meditacao curta sobre confianca e fe no dia a dia.',
  keywords: ['fe', 'confianca'],
  slug: 'fe-que-transforma',
  speaker: 'Pr. Teste',
});

async function main() {
  await sequelize.authenticate();

  const schemaA = schemaForTenant(`trx_a_${Date.now()}`);
  const schemaB = schemaForTenant(`trx_b_${Date.now()}`);
  await provisionTenantSchema(schemaA);
  await provisionTenantSchema(schemaB);
  const A = tenantModels(schemaA);
  const B = tenantModels(schemaB);

  // Seed no contrato A: canal + video, com um audio "em disco".
  const channel = A.YoutubeChannel.build({
    ownerName: 'Dono A', channelId: 'UC_A', channelName: 'Canal A', uploadsPlaylistId: 'UU_A',
  });
  channel.setRefreshToken('fake-refresh');
  await channel.save();

  const video = await A.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_trx', title: 'Sermao sobre fe', publishedAt: new Date(), durationSeconds: 600,
  });

  // Arquivo de audio dummy em disco (resolveMediaForTranscription checa existsSync).
  fs.mkdirSync(AUDIO_ROOT, { recursive: true });
  const audioPath = path.join(AUDIO_ROOT, 'vid_trx-seed.mp3');
  fs.writeFileSync(audioPath, 'FAKE_AUDIO');
  await video.update({ audioPath, audioSizeBytes: 10, audioUploadedAt: new Date() });

  // --- 1) on-demand: prepare marca processing ---
  const prepared = await transcriptionService.prepareOnDemandTranscription(A, video.id);
  assert(prepared.transcript.status === 'processing', 'prepare deveria marcar processing');
  assert(prepared.mediaPath === audioPath, 'mediaPath deveria ser o audio em disco');
  console.log('[smoke] prepareOnDemandTranscription OK (processing).');

  // --- 2) runTranscriptionJob: done + segments + source + resumo ---
  const done = await transcriptionService.runTranscriptionJob(A, prepared.video, prepared.transcript, prepared.mediaPath);
  assert(done.status === 'done', `esperava done, veio ${done.status}`);
  assert(done.source === 'whisper_api', `esperava source whisper_api, veio ${done.source}`);
  assert(Array.isArray(done.segments) && done.segments.length === 2, 'segments deveriam ter 2 itens');
  assert(String(done.transcript).includes('transcricao de teste'), 'texto da transcricao nao gravou');
  assert(done.summary && done.summary.includes('resumo devocional'), 'resumo nao gravou');
  assert(done.seoSlug === 'fe-que-transforma', `slug errado: ${done.seoSlug}`);
  assert(done.speaker === 'Pr. Teste', `speaker errado: ${done.speaker}`);
  assert(Number(done.progressPercent) === 100, 'progresso deveria ser 100');
  console.log('[smoke] runTranscriptionJob OK (done, segments, source whisper_api, resumo/SEO).');

  // --- 3) listar (admin) traz o transcript com video+channel ---
  const listRes = mockRes();
  await transcriptController.listar({ models: A, query: {} }, listRes);
  assert(listRes.statusCode === 200 && listRes.body.total === 1, 'listar deveria trazer 1 transcript');
  assert(listRes.body.items[0].video && listRes.body.items[0].video.channel, 'include video+channel faltando');
  assert(listRes.body.items[0].segments === undefined, 'segments nao deveriam trafegar na listagem');
  console.log('[smoke] listar (admin) OK (include video+channel, sem segments).');

  // --- 4) upload do helper: grava audio no schema do contrato e deixa pending ---
  const video2 = await A.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_helper', title: 'Outro culto', publishedAt: new Date(), durationSeconds: 500,
  });
  const srcTmp = path.join(os.tmpdir(), `helper-src-${crypto.randomBytes(3).toString('hex')}.mp3`);
  fs.writeFileSync(srcTmp, 'HELPER_AUDIO');
  const upRes = mockRes();
  await helperController.uploadAudioHelper(
    {
      params: { videoId: 'vid_helper' },
      file: { path: srcTmp, originalname: 'vid_helper.mp3', size: 12 },
      models: A,
      tenantSchema: schemaA,
    },
    upRes,
  );
  assert(upRes.statusCode === 200, `upload helper status ${upRes.statusCode}`);
  const video2Reload = await A.YoutubeVideo.findByPk(video2.id);
  assert(video2Reload.audioPath && fs.existsSync(video2Reload.audioPath), 'audio do helper nao gravou em disco');
  assert(video2Reload.audioPath.includes(schemaA), 'audio deveria estar namespaced pelo schema do contrato');
  const trx2 = await A.VideoTranscript.findOne({ where: { youtubeVideoId: video2.id } });
  assert(trx2 && trx2.status === 'pending', 'transcript do helper deveria ficar pending');
  console.log('[smoke] uploadAudioHelper OK (audio no schema do contrato, transcript pending).');

  // --- 5) isolamento: contrato B nao ve transcricoes de A ---
  const countB = await B.VideoTranscript.count();
  assert(countB === 0, `contrato B deveria ver 0 transcricoes, viu ${countB}`);
  console.log('[smoke] isolamento tenant OK: contrato B ve 0 transcricoes.');

  // Limpeza
  await dropTenantSchema(schemaA);
  await dropTenantSchema(schemaB);
  fs.rmSync(AUDIO_ROOT, { recursive: true, force: true });
  fs.rmSync(srcTmp, { force: true });
  console.log('[smoke] schemas e arquivos temporarios removidos');

  console.log('\n✅ TRANSCRICAO tenant-scoped OK: motor abstrato (api), segments+resumo/SEO, upload helper por contrato e isolamento.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke transcription falhou:', err.message);
  process.exit(1);
});
