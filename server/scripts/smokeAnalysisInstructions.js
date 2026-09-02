/* eslint-disable no-console */
require('dotenv').config();

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const videoSummary = require('../services/videoSummaryService');
const videoSettings = require('../services/videoSettingsService');
const transcriptionService = require('../services/transcriptionService');
const transcriptController = require('../controllers/videoTranscriptController');

// Valida a Fase 8 (instrucoes de analise configuraveis):
// (1) migrations 0005/0006 criam video_settings + coluna override,
// (2) videoSettingsService singleton + resolveInstructions (override > contrato > null),
// (3) prompt neutralizado: buildSystemPrompt injeta instrucoes e nao contem o texto gospel fixo,
// (4) regenerateSummary passa as instrucoes resolvidas ao generateSummary,
// (5) endpoints de video-settings + override por video.
// Roda: npm run smoke:analysis-instructions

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

// --- Spy no gerador de resumo: captura as instrucoes recebidas, sem chamar LLM ---
const captured = [];
videoSummary.hasConfiguredProvider = () => true;
videoSummary.generateSummary = async (text, opts = {}) => {
  captured.push(opts.instructions);
  return {
    summary: '<p>Resumo de teste.</p>',
    bulletPoints: ['A', 'B'],
    metaTitle: 'Titulo teste',
    metaDescription: 'Descricao de teste para SEO com tamanho suficiente aqui.',
    keywords: ['teste'],
    slug: 'titulo-teste',
    speaker: 'Dra. Teste',
  };
};

async function main() {
  await sequelize.authenticate();

  const schema = schemaForTenant(`ai_${Date.now()}`);
  await provisionTenantSchema(schema);
  const M = tenantModels(schema);

  // --- 1) migrations: video_settings existe + coluna override no youtube_videos ---
  const s0 = await videoSettings.getSettings(M);
  assert(s0 && s0.id, 'getSettings deveria criar/retornar a linha singleton');
  const s1 = await videoSettings.getSettings(M);
  assert(s1.id === s0.id, 'getSettings deveria ser singleton (mesma linha)');
  console.log('[smoke] video_settings singleton OK.');

  const channel = M.YoutubeChannel.build({
    ownerName: 'Dono', channelId: 'UC_X', channelName: 'Canal X', uploadsPlaylistId: 'UU_X',
  });
  channel.setRefreshToken('fake');
  await channel.save();
  const video = await M.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_ai', title: 'Defesa sobre IA no Judiciario', durationSeconds: 600,
  });
  // A coluna override existe (migration 0006) — set/get funciona.
  await video.update({ analysisInstructionsOverride: 'Analise como defesa academica.' });
  const vReload = await M.YoutubeVideo.findByPk(video.id);
  assert(vReload.analysisInstructionsOverride === 'Analise como defesa academica.', 'coluna override nao persistiu');
  console.log('[smoke] coluna analysisInstructionsOverride OK.');

  // --- 2) resolveInstructions: override tem prioridade ---
  let resolved = await videoSettings.resolveInstructions(M, vReload);
  assert(resolved === 'Analise como defesa academica.', `override deveria vencer, veio: ${resolved}`);

  // sem override -> cai no padrao do contrato
  await vReload.update({ analysisInstructionsOverride: null });
  await videoSettings.updateSettings(M, { analysisInstructions: 'Conteudo juridico. Tom formal.' });
  resolved = await videoSettings.resolveInstructions(M, await M.YoutubeVideo.findByPk(video.id));
  assert(resolved === 'Conteudo juridico. Tom formal.', `deveria usar padrao do contrato, veio: ${resolved}`);

  // sem override e sem padrao -> null (o service usa o default do codigo)
  await videoSettings.updateSettings(M, { analysisInstructions: '' });
  resolved = await videoSettings.resolveInstructions(M, await M.YoutubeVideo.findByPk(video.id));
  assert(resolved === null, `sem config deveria ser null, veio: ${resolved}`);
  console.log('[smoke] resolveInstructions precedencia OK (override > contrato > null).');

  // --- 3) prompt neutralizado + injecao ---
  const promptCustom = videoSummary.buildSystemPrompt('MINHA INSTRUCAO XYZ', { json: false });
  assert(promptCustom.includes('MINHA INSTRUCAO XYZ'), 'instrucao do usuario nao foi injetada no prompt');
  assert(!promptCustom.includes('{{USER_INSTRUCTIONS}}'), 'placeholder nao foi substituido');
  assert(!/redator de blog crist/i.test(promptCustom), 'prompt ainda contem o texto fixo gospel');
  const promptDefault = videoSummary.buildSystemPrompt(null, { json: true });
  assert(promptDefault.includes(videoSummary.DEFAULT_INSTRUCTIONS), 'default de instrucoes nao aplicado');
  console.log('[smoke] prompt neutralizado + injecao de instrucoes OK.');

  // --- 4) regenerateSummary passa as instrucoes resolvidas ---
  const transcript = await transcriptionService.getOrCreateTranscript(M, video.id);
  await transcript.update({ transcript: 'Texto da defesa sobre IA e reserva de jurisdicao.', status: 'done', language: 'pt' });

  // 4a) com override no video
  await video.update({ analysisInstructionsOverride: 'INSTRUCAO DO VIDEO' });
  captured.length = 0;
  await transcriptionService.regenerateSummary(M, transcript.id);
  assert(captured[captured.length - 1] === 'INSTRUCAO DO VIDEO', `regenerate deveria usar override, veio: ${captured[captured.length - 1]}`);

  // 4b) sem override -> padrao do contrato
  await video.update({ analysisInstructionsOverride: null });
  await videoSettings.updateSettings(M, { analysisInstructions: 'PADRAO DO CONTRATO' });
  captured.length = 0;
  await transcriptionService.regenerateSummary(M, transcript.id);
  assert(captured[captured.length - 1] === 'PADRAO DO CONTRATO', `regenerate deveria usar padrao, veio: ${captured[captured.length - 1]}`);
  console.log('[smoke] regenerateSummary propaga instrucoes OK.');

  // --- 5) endpoints ---
  const getRes = mockRes();
  await transcriptController.buscarVideoSettings({ models: M }, getRes);
  assert(getRes.statusCode === 200 && getRes.body.analysisInstructions === 'PADRAO DO CONTRATO', 'GET video-settings errado');
  assert(getRes.body.defaultInstructions === videoSummary.DEFAULT_INSTRUCTIONS, 'GET deveria expor defaultInstructions');

  const putRes = mockRes();
  await transcriptController.atualizarVideoSettings({ models: M, body: { analysisInstructions: '  Novo padrao  ' } }, putRes);
  assert(putRes.statusCode === 200 && putRes.body.analysisInstructions === 'Novo padrao', 'PUT video-settings nao fez trim/salvou');

  const ovRes = mockRes();
  await transcriptController.atualizarInstrucoesVideo(
    { models: M, params: { videoId: video.id }, body: { analysisInstructionsOverride: 'Override via endpoint' } },
    ovRes,
  );
  assert(ovRes.statusCode === 200 && ovRes.body.analysisInstructionsOverride === 'Override via endpoint', 'PUT override por video errado');
  const vFinal = await M.YoutubeVideo.findByPk(video.id);
  assert(vFinal.analysisInstructionsOverride === 'Override via endpoint', 'override do endpoint nao persistiu');
  console.log('[smoke] endpoints video-settings + override por video OK.');

  await dropTenantSchema(schema);
  console.log('[smoke] schema removido.');

  console.log('\n✅ Fase 8 OK: instrucoes de analise configuraveis (contrato + override por video), prompt neutralizado.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke analysis-instructions falhou:', err.message);
  process.exit(1);
});
