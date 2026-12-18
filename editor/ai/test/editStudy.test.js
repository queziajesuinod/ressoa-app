const test = require('node:test');
const assert = require('node:assert/strict');
const { createEditStudy, sanitizeRecorte, buildTool, sanitizeEditStudy, sanitizeEdicao, sanitizeExtraCaptions, sanitizeInventory, missingCaptionRoles, lookGroups, uncoveredLooks, colorFamily, classifyArrangement } = require('../desktop/editStudy');
const { createDesktopAiService } = require('../desktop/aiService');

// Estudar edição: vídeos de referência de edição -> modelo (recorte + legenda).

const IMG = { mime: 'image/jpeg', data: Buffer.from('fake-jpeg').toString('base64'), label: 'ref.mp4: 8 momentos' };
const LEGENDA = { name: 'Legenda', fonts: { base: { family: 'Inter', weight: 800, italic: false, color: '#FFFFFF' }, emphasis: { family: 'Inter', weight: 900, italic: false, color: '#FFFFFF' } } };

test('the tool asks for the reading, the recorte and the caption model', () => {
  const tool = buildTool(['Inter']);
  const modelo = tool.input_schema.properties.modelo;
  assert.deepEqual(modelo.required, ['name', 'description', 'recorte', 'edicao', 'legenda', 'legendas_extras']);
  assert.ok(modelo.properties.legendas_extras.items.properties.papel.enum.includes('trechos'));
  assert.ok(modelo.properties.edicao.properties.trilha);
  assert.ok(modelo.properties.recorte.properties.pessoaSaindo);
  assert.ok(modelo.properties.legenda.properties.fonts);
  assert.deepEqual(modelo.properties.legenda.properties.fonts.properties.base.properties.family.enum, ['Inter']);
});

test('sanitizeRecorte keeps the box inside the frame and clamps everything', () => {
  const r = sanitizeRecorte({
    usar: true, caixa: { x: 1050, y: -40, largura: 9000, altura: 50 }, cantos: 900, fundo: '#0b2c8c',
    pessoaSaindo: true, cortarEmbaixo: 3, cortarEmCima: 'x',
  });
  assert.equal(r.usar, true);
  assert.equal(r.caixa.x, 980);
  assert.equal(r.caixa.y, 0);
  assert.equal(r.caixa.largura, 100);
  assert.equal(r.caixa.altura, 100);
  assert.equal(r.cantos, 160);
  assert.equal(r.fundo, '#0B2C8C');
  assert.equal(r.pessoaSaindo, true);
  assert.equal(r.cortarEmbaixo, 0.4);
  assert.equal(r.cortarEmCima, 0);
  const empty = sanitizeRecorte(null);
  assert.equal(empty.usar, false);
  assert.equal(empty.fundo, '#141518');
});

test('the study sends the frames to a vision call and returns a clean template', async () => {
  let sent;
  const llm = {
    generateJson: async (req) => {
      sent = req;
      return {
        provider: 'fake',
        parsed: {
          leitura: { enquadramento: 'cartão', fundo: 'azul' },
          modelo: { name: '  Cartão azul  ', description: 'x', recorte: { usar: true, caixa: { x: 120, y: 370, largura: 840, altura: 820 }, fundo: '#0B2C8C', pessoaSaindo: true }, legenda: LEGENDA },
        },
      };
    },
  };
  const result = await createEditStudy(llm)({ images: [IMG], notes: 'pessoa saindo da caixa' });
  assert.equal(sent.images.length, 1);
  assert.match(sent.user, /pessoa saindo da caixa/);
  assert.equal(sent.tool.name, 'criar_modelo_edicao');
  assert.equal(result.template.name, 'Cartão azul');
  assert.deepEqual(result.template.recorte.caixa, { x: 120, y: 370, largura: 840, altura: 820 });
  assert.equal(result.template.legenda.name, 'Legenda');
  assert.equal(result.reading.fundo, 'azul');
});

test('a reply without a caption model is an error; bad images never reach the AI', async () => {
  const llm = { generateJson: async () => ({ provider: 'fake', parsed: { leitura: {}, modelo: { name: 'x', recorte: {} } } }) };
  await assert.rejects(createEditStudy(llm)({ images: [IMG] }), /não devolveu um modelo de edição/);
  let called = false;
  const spy = { generateJson: async () => { called = true; return {}; } };
  await assert.rejects(createEditStudy(spy)({ images: [{ mime: 'text/html', data: 'aGk=' }] }), /inválida/);
  assert.equal(called, false);
});

test('the service records usage as study_edit (images) and refuses when not configured', async () => {
  const rows = [];
  const service = createDesktopAiService({
    transcribe: async () => ({}), suggestClips: async () => ({}), recordUsage: async (row) => { rows.push(row); },
    studyEdit: async () => ({ template: { name: 'ok' }, reading: {}, provider: 'fake' }),
  });
  const result = await service.studyEdit({ auth: { licenseId: 'l1', machineId: 'm1' }, images: [IMG, IMG], notes: '' });
  assert.equal(result.template.name, 'ok');
  assert.equal(rows.at(-1).action, 'study_edit');
  assert.equal(rows.at(-1).units, 2);
  const none = createDesktopAiService({ transcribe: async () => ({}), suggestClips: async () => ({}), recordUsage: async () => {} });
  await assert.rejects(none.studyEdit({ auth: {}, images: [IMG] }), /não está disponível/);
});

const VIDEO = { mime: 'video/mp4', data: Buffer.from('fake-mp4').toString('base64'), label: 'ref.mp4 (vídeo inteiro reduzido)' };

test('the whole video goes to the AI with the frames and the camera cuts', async () => {
  let sent;
  const llm = { generateJson: async (req) => { sent = req; return { provider: 'fake', parsed: { leitura: { linha_do_tempo: '0–8 s tela cheia; 8–16 s cartão' }, modelo: { name: 'x', recorte: { usar: true, trecho: { inicio: 0.32, fim: 0.66 } }, legenda: LEGENDA } } }; } };
  const result = await createEditStudy(llm)({ images: [IMG], videos: [VIDEO], timeline: [{ label: 'ref.mp4', duration: 24.98, cuts: [3.2, 8.1] }] });
  assert.equal(sent.videos.length, 1);
  assert.equal(sent.videos[0].mime, 'video/mp4');
  assert.match(sent.user, /ref\.mp4: 25\.0 s; cortes em 3\.2, 8\.1 s/);
  assert.match(sent.system, /VÍDEO INTEIRO/);
  assert.deepEqual(result.template.recorte.trecho, { inicio: 0.32, fim: 0.66 });
  assert.match(result.reading.linha_do_tempo, /cartão/);
});

test('videos and images are validated (type, size, count); the timeline is cleaned', () => {
  assert.throws(() => sanitizeEditStudy({ images: [IMG], videos: [{ ...VIDEO, mime: 'video/webm' }] }), /Vídeo 1 inválido/);
  assert.throws(() => sanitizeEditStudy({ images: [IMG], videos: [VIDEO, VIDEO, VIDEO] }), /No máximo 2/);
  assert.throws(() => sanitizeEditStudy({ images: [IMG], videos: [{ ...VIDEO, data: 'A'.repeat(13 * 1024 * 1024) }] }), /grande demais/);
  assert.throws(() => sanitizeEditStudy({ images: Array(13).fill(IMG) }), /No máximo 12/);
  const ok = sanitizeEditStudy({ images: [IMG], timeline: [{ label: 'a', duration: 'x', cuts: [1, 'b', -2, 3] }] });
  assert.deepEqual(ok.timeline, [{ label: 'a', duration: 0, cuts: [1, 3] }]);
  assert.deepEqual(ok.videos, []);
});

test('the recorte span: fractions inside 0..1, tiny or whole-video spans become null', () => {
  assert.deepEqual(sanitizeRecorte({ trecho: { inicio: 0.3, fim: 0.7 } }).trecho, { inicio: 0.3, fim: 0.7 });
  assert.equal(sanitizeRecorte({ trecho: { inicio: 0.5, fim: 0.55 } }).trecho, null);
  assert.equal(sanitizeRecorte({ trecho: { inicio: 0, fim: 1 } }).trecho, null);
  assert.equal(sanitizeRecorte({ trecho: null }).trecho, null);
  assert.deepEqual(sanitizeRecorte({ trecho: { inicio: -1, fim: 0.4 } }).trecho, { inicio: 0, fim: 0.4 });
});

test('the edition read from the video is cleaned (unknown values fall back, null stays null)', () => {
  assert.equal(sanitizeEdicao(null), null);
  const e = sanitizeEdicao({ visual: 'neon', zoom: { ativo: true, ritmo: 'rapidissimo', forca: 'forte', batidaNosDestaques: 1 }, momentoPB: true, transicoes: { ativo: true, tipo: 'flash', cor: '#ff0000' }, sons: true, trilha: { ativo: true, clima: 'epico' } });
  assert.deepEqual(e, {
    visual: 'neutro', zoom: { ativo: true, ritmo: 'media', forca: 'forte', batidaNosDestaques: false }, momentoPB: true,
    transicoes: { ativo: true, tipo: 'flash', cor: '#FF0000', quantidade: 2, nasEmendas: false, silhueta: false }, sons: true,
    somDetalhe: { transicao: 'whoosh', destaque: 'nenhum', pb: 'grave' }, trilha: { ativo: true, clima: 'epico', volume: 'media' },
  });
  const full = sanitizeEdicao({ transicoes: { ativo: true, tipo: 'misto', cor: '#f26b21', quantidade: 9, nasEmendas: true }, somDetalhe: { transicao: 'impacto', destaque: 'pop', pb: 'x' }, trilha: { ativo: true, clima: 'leve', volume: 'baixa' } });
  assert.deepEqual(full.transicoes, { ativo: true, tipo: 'misto', cor: '#F26B21', quantidade: 6, nasEmendas: true, silhueta: false });
  assert.equal(sanitizeEdicao({ transicoes: { silhueta: true } }).transicoes.silhueta, true);
  assert.deepEqual(full.somDetalhe, { transicao: 'impacto', destaque: 'pop', pb: 'grave' });
  assert.equal(full.trilha.volume, 'baixa');
});

test('the extra caption types keep a known role, a short "when", 1-4 per cut and at most 4 types', () => {
  assert.deepEqual(sanitizeExtraCaptions(null), []);
  const list = sanitizeExtraCaptions([
    { papel: 'trechos', quando: 'frase forte', porCorte: 1, legenda: { layout: 'espalhado' } },
    { papel: 'inventado', quando: 'x'.repeat(500), porCorte: 0, legenda: { layout: 'linha' } },
    { papel: 'pb', quando: 'sem legenda' },
    { papel: 'destaque', quando: 'a', porCorte: 2, legenda: {} }, { papel: 'abertura', quando: 'b', porCorte: 1, legenda: {} },
    { papel: 'fechamento', quando: 'c', porCorte: 1, legenda: {} },
  ]);
  assert.equal(list.length, 4);
  assert.deepEqual(list[0], { papel: 'trechos', quando: 'frase forte', porCorte: 1, legenda: { layout: 'espalhado' } });
  assert.equal(list[1].papel, 'outro');
  assert.equal(list[1].quando.length, 200);
  assert.equal(list[1].porCorte, 1);
  assert.deepEqual(list.map((x) => x.papel), ['trechos', 'outro', 'destaque', 'abertura']);
});

test('the inventory covers the video in order and tells which caption types have no model yet', () => {
  const inv = sanitizeInventory([
    { inicio: 9, fim: 12, legenda: 'pb', enquadramento: 'perto', efeitos: 'preto e branco' },
    { inicio: 0, fim: 5.04, legenda: 'principal', enquadramento: 'tela cheia', efeitos: 'nenhum' },
    { inicio: 5, fim: 9, legenda: 'trechos', enquadramento: 'tela cheia', efeitos: 'nenhum' },
    { inicio: 'x', fim: 2 }, { inicio: 3, fim: 1, legenda: 'inventada' },
  ]);
  assert.deepEqual(inv.map((x) => [x.inicio, x.fim, x.legenda]), [[0, 5, 'principal'], [3, 3, 'outro'], [5, 9, 'trechos'], [9, 12, 'pb']]);
  assert.deepEqual(missingCaptionRoles(inv, [{ papel: 'trechos' }]), ['outro', 'pb']);
  assert.deepEqual(missingCaptionRoles(inv.filter((x) => x.legenda !== 'outro'), [{ papel: 'trechos' }, { papel: 'pb' }]), []);
});

test('a caption type in the inventory without a model is asked again (only the missing one) and the inventory is shown', async () => {
  const calls = [];
  const first = {
    leitura: {
      linha_do_tempo: 'x', legendas: 'principal, espalhada e neon',
      inventario: [
        { inicio: 0, fim: 5, legenda: 'principal', enquadramento: 'tela cheia', efeitos: 'nenhum' },
        { inicio: 5, fim: 9, legenda: 'trechos', arrumacao: 'espalhada', posicao: 'bordas', enquadramento: 'tela cheia', efeitos: 'nenhum' },
        { inicio: 9, fim: 12, legenda: 'pb', cor: '#D4FF3A', enquadramento: 'perto', efeitos: 'preto e branco' },
      ],
    },
    modelo: { name: 'M', description: '', recorte: { usar: false }, edicao: {}, legenda: LEGENDA, legendas_extras: [{ papel: 'trechos', quando: '5–9 s', porCorte: 1, legenda: LEGENDA }] },
  };
  const llm = { generateJson: async (req) => {
    calls.push(req);
    return calls.length === 1
      ? { parsed: first, provider: 'fake' }
      : { parsed: { legendas_extras: [{ papel: 'pb', quando: '9–12 s', porCorte: 1, legenda: LEGENDA }, { papel: 'destaque', quando: 'não pedido', porCorte: 1, legenda: LEGENDA }] }, provider: 'fake' };
  } };
  const result = await createEditStudy(llm)({ images: [IMG] });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].temperature, 0.15);
  assert.match(calls[1].user, /- papel pb: 9–12 s/);
  assert.doesNotMatch(calls[1].user, /- papel trechos:/);
  assert.equal(calls[1].tool.name, 'completar_legendas');
  assert.equal(calls[1].videos, undefined); // o complemento vai só com as imagens
  assert.deepEqual(calls[1].providers, ['fake']); // no provedor que já respondeu
  assert.equal(calls[0].videoTimeoutMs, 150000);
  assert.deepEqual(result.template.legendasExtras.map((x) => x.papel), ['trechos', 'pb']); // o não pedido fica de fora
  assert.match(result.reading.inventario, /^0–5 s: legenda principal \(linha, meio, branca, media\) · tela cheia · nenhum\n5–9 s: legenda trechos \(espalhada, bordas/);
});

test('nothing missing: one call only; a failed completion keeps the first answer', async () => {
  let n = 0;
  const ok = { generateJson: async () => { n += 1; return { parsed: { leitura: { inventario: [{ inicio: 0, fim: 4, legenda: 'principal', enquadramento: 'a', efeitos: 'b' }] }, modelo: { name: 'M', legenda: LEGENDA, legendas_extras: [] } }, provider: 'fake' }; } };
  await createEditStudy(ok)({ images: [IMG] });
  assert.equal(n, 1);
  let m = 0;
  const failing = { generateJson: async () => {
    m += 1;
    if (m === 2) throw new Error('caiu');
    return { parsed: { leitura: { inventario: [{ inicio: 0, fim: 4, legenda: 'principal', enquadramento: 'a', efeitos: 'b' }, { inicio: 4, fim: 6, legenda: 'pb', cor: '#D4FF3A', enquadramento: 'a', efeitos: 'b' }] }, modelo: { name: 'M', legenda: LEGENDA, legendas_extras: [] } }, provider: 'fake' };
  } };
  const r = await createEditStudy(failing)({ images: [IMG] });
  assert.equal(m, 2);
  assert.deepEqual(r.template.legendasExtras, []);
});

test('looks: what the caption IS decides the types, not the name the AI gave', () => {
  assert.equal(colorFamily('#FFFFFF'), 'branca');
  assert.equal(colorFamily('#D4FF3A'), 'amarela');
  assert.equal(colorFamily('#CCFF00'), 'amarela');
  assert.equal(colorFamily('#F26B21'), 'laranja');
  const inv = sanitizeInventory([
    { inicio: 0, fim: 3, legenda: 'principal', arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena' },
    { inicio: 3, fim: 5, legenda: 'principal', arrumacao: 'linha', posicao: 'meio', cor: '#FAFAFA', tamanho: 'pequena' },
    // A IA chamou de "principal", mas é espalhada nas bordas: é outro tipo.
    { inicio: 5, fim: 8, legenda: 'principal', arrumacao: 'espalhada', posicao: 'bordas', cor: '#FFFFFF', tamanho: 'grande' },
    { inicio: 8, fim: 9, legenda: 'nenhuma', arrumacao: 'sem-legenda', posicao: 'meio', cor: '#FFFFFF', tamanho: 'media' },
    { inicio: 9, fim: 12, legenda: 'pb', arrumacao: 'linha', posicao: 'meio', cor: '#D4FF3A', tamanho: 'pequena' },
  ]);
  const groups = lookGroups(inv);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].key, 'linha|meio|branca|pequena'); // a principal (mais tempo)
  const open = uncoveredLooks(inv, [{ papel: 'pb' }]);
  assert.deepEqual(open.map((g) => g.key), ['espalhada|bordas|branca|grande']);
  assert.deepEqual(uncoveredLooks(inv, [{ papel: 'pb' }, { papel: 'trechos' }]).length, 1); // o grupo foi chamado de principal: ainda falta
});

test('an uncovered look triggers the completion call even when every role has a model', async () => {
  const calls = [];
  const llm = { generateJson: async (req) => {
    calls.push(req);
    if (calls.length === 2) return { parsed: { legendas_extras: [{ papel: 'trechos', quando: '5–8 s', porCorte: 1, legenda: LEGENDA }] }, provider: 'fake' };
    return { parsed: {
      leitura: { inventario: [
        { inicio: 0, fim: 5, legenda: 'principal', arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena', enquadramento: 'a', efeitos: 'b' },
        { inicio: 5, fim: 8, legenda: 'principal', arrumacao: 'espalhada', posicao: 'bordas', cor: '#FFFFFF', tamanho: 'grande', enquadramento: 'a', efeitos: 'b' },
      ] },
      modelo: { name: 'M', legenda: LEGENDA, legendas_extras: [] },
    }, provider: 'fake' };
  } };
  const r = await createEditStudy(llm)({ images: [IMG] });
  assert.equal(calls.length, 2);
  assert.match(calls[1].user, /legenda espalhada, bordas, branca, grande \(diferente da principal\): 5–8 s/);
  assert.deepEqual(r.template.legendasExtras.map((x) => x.papel), ['trechos']);
});

test('the arrangement comes from where the words are on screen', () => {
  const W = (texto, x, y, altura = 0.03) => ({ texto, x, y, altura });
  assert.equal(classifyArrangement([]), null);
  assert.equal(classifyArrangement([W('você', 0.22, 0.2), W('quer', 0.21, 0.24), W('ver', 0.2, 0.28), W('Deus', 0.8, 0.46), W('agindo', 0.76, 0.51, 0.05), W('na', 0.2, 0.66), W('sua', 0.21, 0.7)]), 'cascata');
  assert.equal(classifyArrangement([W('o', 0.15, 0.17), W('Reino', 0.85, 0.17), W('de', 0.15, 0.3), W('Deus', 0.85, 0.3)]), 'espalhada');
  assert.equal(classifyArrangement([W('poder', 0.36, 0.5), W('de', 0.5, 0.5), W('Deus', 0.64, 0.5)]), 'linha'); // linha larga no meio
  assert.equal(classifyArrangement([W('pra', 0.38, 0.5), W('salvar', 0.62, 0.5)]), 'linha');
  assert.equal(classifyArrangement([W('1% de oração', 0.2, 0.5, 0.01), W('1% de sucesso', 0.8, 0.5, 0.01)]), 'comparacao');
  assert.equal(classifyArrangement([W('vamos', 0.45, 0.47, 0.02), W('bombardear', 0.5, 0.5, 0.05), W('os', 0.4, 0.53, 0.02)]), 'palavra-grande');
  assert.equal(classifyArrangement([W('uma', 0.5, 0.4), W('fé', 0.5, 0.45), W('viva', 0.5, 0.5)]), 'empilhada');
});

test('positions override the AI label; same look as the main caption is the main caption; layouts follow positions', async () => {
  const W = (texto, x, y, altura = 0.03) => ({ texto, x, y, altura });
  const cascade = [W('você', 0.22, 0.2), W('quer', 0.21, 0.24), W('ver', 0.2, 0.28), W('Deus', 0.8, 0.46), W('agindo', 0.76, 0.51, 0.05), W('na', 0.2, 0.66), W('sua', 0.21, 0.7)];
  const line = [W('vamos', 0.44, 0.5), W('orar', 0.56, 0.5)];
  const llm = { generateJson: async () => ({ parsed: {
    leitura: { inventario: [
      { inicio: 0, fim: 4, legenda: 'trechos', palavras: cascade, arrumacao: 'espalhada', posicao: 'bordas', cor: '#FFFFFF', tamanho: 'grande' },
      { inicio: 4, fim: 7, legenda: 'abertura', palavras: line, arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena' },
      { inicio: 7, fim: 12, legenda: 'principal', palavras: line, arrumacao: 'linha', posicao: 'meio', cor: '#FFFFFF', tamanho: 'pequena' },
    ] },
    modelo: { name: 'M', legenda: { ...LEGENDA, layout: 'espalhado' }, legendas_extras: [
      { papel: 'trechos', quando: '0–4 s', porCorte: 1, legenda: { ...LEGENDA, layout: 'espalhado' } },
      { papel: 'abertura', quando: '4–7 s', porCorte: 1, legenda: LEGENDA },
    ] },
  }, provider: 'fake' }) };
  const r = await createEditStudy(llm)({ images: [IMG] });
  assert.deepEqual(r.template.legendasExtras.map((x) => [x.papel, x.legenda.layout]), [['trechos', 'cascata']]); // "abertura" era a principal
  assert.equal(r.template.legenda.layout, 'linha');
  assert.match(r.reading.inventario, /0–4 s: legenda trechos \(cascata, bordas, branca, grande\) "você quer ver Deus agindo na sua"/);
  assert.match(r.reading.inventario, /4–7 s: legenda principal/);
});
