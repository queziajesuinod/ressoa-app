/* eslint-disable no-console */
require('dotenv').config();
const { sequelize } = require('../db');
const {
  schemaForTenant, provisionTenantSchema, dropTenantSchema, tenantModels
} = require('../db/tenancy');
const videoController = require('../controllers/youtubeVideoController');

// Valida os endpoints de VIDEO tenant-scoped chamando os handlers reais do controller
// com req/res mockados. Prova: (1) listagem traz status da transcricao + hasText,
// (2) isolamento entre contratos, (3) filtro de ignorados, (4) exclusao bloqueada
// enquanto a transcricao esta 'processing'.
// Roda: npm run smoke:videos

function mockRes() {
  const r = { statusCode: null, body: undefined };
  r.status = (code) => { r.statusCode = code; return r; };
  r.json = (body) => { r.body = body; return r; };
  r.send = () => { r.body = null; return r; };
  return r;
}

async function call(handler, {
  params = {}, query = {}, body = {}, models
}) {
  const req = {
    params, query, body, models
  };
  const res = mockRes();
  await handler(req, res);
  return res;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

async function main() {
  await sequelize.authenticate();

  const schemaA = schemaForTenant(`vid_a_${Date.now()}`);
  const schemaB = schemaForTenant(`vid_b_${Date.now()}`);
  await provisionTenantSchema(schemaA);
  await provisionTenantSchema(schemaB);
  const A = tenantModels(schemaA);
  const B = tenantModels(schemaB);

  // --- Seed no contrato A: 1 canal, 3 videos ---
  const channel = A.YoutubeChannel.build({
    ownerName: 'Dono A', channelId: 'UC_A', channelName: 'Canal A', uploadsPlaylistId: 'UU_A'
  });
  channel.setRefreshToken('fake-refresh');
  await channel.save();

  const vComTexto = await A.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_texto', title: 'Culto com transcricao', publishedAt: new Date('2026-01-03'), durationSeconds: 3600,
  });
  const vProcessando = await A.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_proc', title: 'Em processamento', publishedAt: new Date('2026-01-02'), durationSeconds: 3000,
  });
  await A.YoutubeVideo.create({
    youtubeChannelId: channel.id, videoId: 'vid_ign', title: 'Ignorado', publishedAt: new Date('2026-01-01'), durationSeconds: 20, ignored: true, ignoreReason: 'too_short',
  });

  await A.VideoTranscript.create({
    youtubeVideoId: vComTexto.id, status: 'done', source: 'whisper', transcript: 'ola mundo, esta e a transcricao.'
  });
  await A.VideoTranscript.create({ youtubeVideoId: vProcessando.id, status: 'processing' });

  // --- 1) listarPorCanal (default: exclui ignorados) ---
  const list = await call(videoController.listarPorCanal, { params: { channelId: channel.id }, models: A });
  assert(list.statusCode === 200, `listar status ${list.statusCode}`);
  assert(list.body.total === 2, `esperava 2 videos nao-ignorados, veio ${list.body.total}`);
  const texto = list.body.items.find((v) => v.videoId === 'vid_texto');
  assert(texto && texto.transcript && texto.transcript.status === 'done', 'transcript status nao veio no include');
  assert(texto.transcript.hasText === true, 'hasText deveria ser true para video com transcricao');
  assert(texto.audioReady === false, 'audioReady deveria ser false (sem audio em disco)');
  const proc = list.body.items.find((v) => v.videoId === 'vid_proc');
  assert(proc.transcript.hasText === false, 'hasText deveria ser false para transcript sem texto');
  console.log('[smoke] listarPorCanal OK: 2 itens, include de transcript + hasText corretos.');

  // --- 2) includeIgnored=true traz os 3 ---
  const listAll = await call(videoController.listarPorCanal, { params: { channelId: channel.id }, query: { includeIgnored: 'true' }, models: A });
  assert(listAll.body.total === 3, `com includeIgnored esperava 3, veio ${listAll.body.total}`);
  console.log('[smoke] includeIgnored OK: 3 itens.');

  // --- 3) Isolamento: contrato B nao ve os videos do canal de A ---
  const listB = await call(videoController.listarPorCanal, { params: { channelId: channel.id }, query: { includeIgnored: 'true' }, models: B });
  assert(listB.body.total === 0, `contrato B deveria ver 0 videos, viu ${listB.body.total}`);
  console.log('[smoke] isolamento tenant OK: contrato B ve 0.');

  // --- 4) alternarIgnorado ---
  const toggled = await call(videoController.alternarIgnorado, { params: { id: vComTexto.id }, body: { ignored: true, ignoreReason: 'manual' }, models: A });
  assert(toggled.statusCode === 200 && toggled.body.ignored === true && toggled.body.ignoreReason === 'manual', 'alternarIgnorado nao aplicou');
  await vComTexto.update({ ignored: false, ignoreReason: null }); // restaura p/ proximo passo
  console.log('[smoke] alternarIgnorado OK.');

  // --- 5) removerVideo bloqueado enquanto transcript = processing ---
  const delBloq = await call(videoController.removerVideo, { params: { id: vProcessando.id }, models: A });
  assert(delBloq.statusCode === 400, `exclusao deveria ser bloqueada (400), veio ${delBloq.statusCode}`);
  console.log('[smoke] removerVideo bloqueado durante processing OK.');

  // --- 6) removerVideo normal (204) ---
  const delOk = await call(videoController.removerVideo, { params: { id: vComTexto.id }, models: A });
  assert(delOk.statusCode === 204, `exclusao normal deveria ser 204, veio ${delOk.statusCode}`);
  const remaining = await A.YoutubeVideo.count();
  assert(remaining === 2, `apos exclusao esperava 2 videos, tem ${remaining}`);
  console.log('[smoke] removerVideo (204) OK.');

  await dropTenantSchema(schemaA);
  await dropTenantSchema(schemaB);
  console.log('[smoke] schemas removidos');

  console.log('\n✅ VIDEOS tenant-scoped OK: listagem+transcript status, isolamento, filtros e exclusao com guarda.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke videos falhou:', err.message);
  process.exit(1);
});
