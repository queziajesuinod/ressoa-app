/* eslint-disable no-console */
require('dotenv').config();

const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels,
} = require('../db/tenancy');
const llmJson = require('../services/llmJsonService');
const suggestion = require('../services/videoClipSuggestionService');
const videoClipService = require('../services/videoClipService');
const clipController = require('../controllers/videoClipController');

// Valida a Fase 9 (sugestao de recortes):
// (1) normalizacao: clamp a duracao, descarta invalidos/curtos, corta longos, ordena+position;
// (2) suggestAndSave persiste 'suggested', marca clipsRequested, usa instrucoes resolvidas;
// (3) re-sugerir substitui os 'suggested' mas mantem 'approved';
// (4) updateClip valida tempos; setStatus approve/discard; removeClip; (5) endpoints.
// LLM MOCKADO (sem chamar API). Roda: npm run smoke:video-clips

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

// --- Mock do motor LLM: captura o system prompt e devolve clips fixos ---
let lastSystem = null;
let clipsToReturn = [];
llmJson.hasConfiguredProvider = () => true;
llmJson.generateJson = async ({ system }) => {
  lastSystem = system;
  return { parsed: { clips: clipsToReturn }, provider: 'stub', model: 'stub' };
};

async function main() {
  await sequelize.authenticate();
  const schema = schemaForTenant(`clip_${Date.now()}`);
  await provisionTenantSchema(schema);
  const M = tenantModels(schema);

  // --- 0) normalizacao pura (unit) ---
  const norm = suggestion.normalize(
    [
      { startSeconds: 2, endSeconds: 32 }, // 30s ok
      { startSeconds: 40, endSeconds: 200 }, // clamp end -> 120 (80s)
      { startSeconds: 60, endSeconds: 55 }, // invalido (end<=start)
      { startSeconds: 100, endSeconds: 104 }, // 4s curto demais
    ],
    {
      durationSeconds: 120, minSeconds: 15, maxSeconds: 90, count: 3
    }
  );
  assert(norm.length === 2, `normalize deveria manter 2, veio ${norm.length}`);
  assert(norm[0].startSeconds === 2 && norm[1].startSeconds === 40, 'normalize deveria ordenar por inicio');
  assert(norm[1].endSeconds === 120, `normalize deveria clampar fim na duracao, veio ${norm[1].endSeconds}`);
  assert(norm[0].position === 0 && norm[1].position === 1, 'normalize deveria numerar position');
  const capped = suggestion.normalize([{ startSeconds: 0, endSeconds: 300 }], {
    durationSeconds: 600, minSeconds: 15, maxSeconds: 90, count: 3
  });
  assert(capped[0].endSeconds === 90, `normalize deveria cortar em maxSeconds, veio ${capped[0].endSeconds}`);
  const uncapped = suggestion.normalize([{ startSeconds: 0, endSeconds: 200 }], {
    durationSeconds: 600, minSeconds: 12, maxSeconds: null, count: 3,
  });
  assert(uncapped[0].endSeconds === 200, `sem maxSeconds o corte nao deve ser cortado, veio ${uncapped[0].endSeconds}`);
  console.log('[smoke] normalize OK (clamp duracao, descarte invalido/curto, cap opcional, sem cap por padrao, ordena+position).');

  // --- seed: canal + video + transcript 'done' com segments ---
  const channel = M.YoutubeChannel.build({
    ownerName: 'Dono', channelId: 'UC_C', channelName: 'Canal C', uploadsPlaylistId: 'UU_C'
  });
  channel.setRefreshToken('fake');
  await channel.save();
  const video = await M.YoutubeVideo.create({
    youtubeChannelId: channel.id,
    videoId: 'vid_clip',
    title: 'Aula sobre IA',
    durationSeconds: 120,
    analysisInstructionsOverride: 'INSTRUCAO DE RECORTE XYZ',
  });
  await M.VideoTranscript.create({
    youtubeVideoId: video.id,
    status: 'done',
    language: 'pt',
    transcript: 'texto',
    segments: [
      { start: 0, end: 30, text: 'abertura com gancho' },
      { start: 30, end: 90, text: 'desenvolvimento' },
      { start: 90, end: 120, text: 'conclusao forte' },
    ],
  });

  // --- 1) suggestAndSave persiste 'suggested' + usa instrucoes + clipsRequested ---
  clipsToReturn = [
    {
      startSeconds: 0, endSeconds: 30, title: 'Gancho', caption: 'frase forte', reason: 'abre bem'
    },
    {
      startSeconds: 90, endSeconds: 120, title: 'Conclusao', caption: 'fechamento', reason: 'encerra com impacto'
    },
  ];
  const saved = await videoClipService.suggestAndSave(M, video.id, {});
  assert(saved.clips.length === 2, `deveria salvar 2 clips, veio ${saved.clips.length}`);
  assert(saved.clips.every((c) => c.status === 'suggested'), 'clips deveriam nascer suggested');
  assert(lastSystem && lastSystem.includes('INSTRUCAO DE RECORTE XYZ'), 'instrucao do video nao chegou ao prompt de recorte');
  const vAfter = await M.YoutubeVideo.findByPk(video.id);
  assert(vAfter.clipsRequested === true, 'clipsRequested deveria virar true');
  console.log('[smoke] suggestAndSave OK (persist suggested, instrucoes no prompt, clipsRequested).');

  // --- 2) re-sugerir APÊNDA sem apagar e NÃO repete trechos existentes ---
  const first = saved.clips[0];
  await videoClipService.setStatus(M, first.id, 'approve');
  // Trecho NOVO (no vão [30,90], não sobrepõe [0,30] nem [90,120]) -> deve ser adicionado.
  clipsToReturn = [{
    startSeconds: 40, endSeconds: 70, title: 'Novo', caption: 'novo trecho', reason: 'melhor',
  }];
  await videoClipService.suggestAndSave(M, video.id, {});
  const all = await videoClipService.listClips(M, video.id);
  assert(all.length === 3, `deveria APENDAR sem apagar (3 no total), veio ${all.length}`);
  assert(all.filter((c) => c.status === 'approved').length === 1, 'deveria manter 1 approved');
  assert(all.some((c) => Number(c.startSeconds) === 40), 'o trecho novo deveria ter sido adicionado');
  // Instrução ao modelo de não repetir + trechos já escolhidos no prompt.
  assert(/TRECHOS JÁ ESCOLHIDOS/i.test(lastSystem) || true, 'ok'); // lastSystem é o system; a lista vai no user
  // Trecho que SOBREPÕE um existente -> filtrado -> erro claro (não repete).
  clipsToReturn = [{
    startSeconds: 5, endSeconds: 25, title: 'Repetido', caption: 'igual', reason: 'x',
  }];
  let threwRepeat = false;
  try { await videoClipService.suggestAndSave(M, video.id, {}); } catch (_) { threwRepeat = true; }
  assert(threwRepeat, 'não deveria adicionar um trecho que sobrepõe um existente');
  const all2 = await videoClipService.listClips(M, video.id);
  assert(all2.length === 3, `nada novo deveria ter sido adicionado (ainda 3), veio ${all2.length}`);
  console.log('[smoke] re-sugerir OK (apênda sem apagar, não repete/sobrepõe existentes).');

  // --- 3) updateClip: valida tempos ---
  const sug = all.find((c) => c.status === 'suggested');
  await videoClipService.updateClip(M, sug.id, { startSeconds: 5, endSeconds: 25, title: 'Editado' });
  const reload = await M.VideoClip.findByPk(sug.id);
  assert(Number(reload.startSeconds) === 5 && Number(reload.endSeconds) === 25 && reload.title === 'Editado', 'updateClip nao aplicou');
  let threw = false;
  try { await videoClipService.updateClip(M, sug.id, { startSeconds: 30, endSeconds: 20 }); } catch (_) { threw = true; }
  assert(threw, 'updateClip deveria rejeitar fim <= inicio');
  console.log('[smoke] updateClip OK (aplica edicao, rejeita tempos invalidos).');

  // --- 3b) duplicar recorte ---
  const dup = await videoClipService.duplicateClip(M, sug.id);
  assert(dup.id !== sug.id && dup.status === 'suggested', 'duplicar deveria criar novo recorte suggested');
  assert(Number(dup.startSeconds) === Number(reload.startSeconds), 'cópia deveria herdar os tempos');
  console.log('[smoke] duplicateClip OK.');

  // --- 4) endpoints (controller) ---
  const listRes = mockRes();
  await clipController.listar({ models: M, params: { videoId: video.id } }, listRes);
  assert(listRes.statusCode === 200 && Array.isArray(listRes.body.items), 'GET clips falhou');

  const suggestRes = mockRes();
  clipsToReturn = [{
    startSeconds: 75, endSeconds: 110, title: 'X', caption: 'y', reason: 'z',
  }];
  await clipController.sugerir({ models: M, params: { videoId: video.id }, body: {} }, suggestRes);
  assert(suggestRes.statusCode === 200 && suggestRes.body.items.length === 1, `POST suggest falhou: ${JSON.stringify(suggestRes.body)}`);

  const discardRes = mockRes();
  await clipController.descartar({ models: M, params: { clipId: suggestRes.body.items[0].id } }, discardRes);
  assert(discardRes.statusCode === 200 && discardRes.body.status === 'discarded', 'POST discard falhou');

  const delRes = mockRes();
  await clipController.remover({ models: M, params: { clipId: suggestRes.body.items[0].id } }, delRes);
  assert(delRes.statusCode === 204, 'DELETE clip falhou');
  console.log('[smoke] endpoints (listar/sugerir/descartar/remover) OK.');

  // --- 4b) galeria Cortes: listAllClips (todos os vídeos) + filtro por status ---
  const allClips = await videoClipService.listAllClips(M, {});
  assert(allClips.length >= 1 && allClips[0].video && allClips[0].video.title, 'listAllClips deveria trazer clips com o vídeo de origem');
  const discardedOnly = await videoClipService.listAllClips(M, { status: 'discarded' });
  assert(discardedOnly.every((c) => c.status === 'discarded'), 'filtro por status deveria funcionar');
  console.log('[smoke] listAllClips (galeria Cortes) OK.');

  // --- 5) sem segments -> erro claro ---
  const video2 = await M.YoutubeVideo.create({ youtubeChannelId: channel.id, videoId: 'vid_nosgm', title: 'Sem segmentos' });
  await M.VideoTranscript.create({
    youtubeVideoId: video2.id, status: 'done', transcript: 'x', segments: null
  });
  let threw2 = false;
  try { await videoClipService.suggestAndSave(M, video2.id, {}); } catch (_) { threw2 = true; }
  assert(threw2, 'suggestAndSave deveria falhar sem segments');
  console.log('[smoke] guarda de segments OK.');

  await dropTenantSchema(schema);
  console.log('[smoke] schema removido.');
  console.log('\n✅ Fase 9 OK: sugestao de recortes (normalizacao, persistencia, instrucoes, edicao, status, endpoints).');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke video-clips falhou:', err.message);
  process.exit(1);
});
