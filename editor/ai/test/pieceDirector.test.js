const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createPieceDirector, sanitizeRequest, sanitizePlan, speechLines,
} = require('../desktop/pieceDirector');
const { createDesktopAiService } = require('../desktop/aiService');

const WORDS = 'hoje eu quero falar sobre a fé que move montanhas e três passos simples para começar'
  .split(' ').map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const PIECES = [
  { id: 't_frase', nome: 'Frase em tela cheia', tipo: 'Destacar', linha: 'Uma frase enche a tela', alfa: false, params: { l1: 'linha 1', l2: 'linha 2', dur: '5' } },
  { id: 'l_passos', nome: 'Passo a passo', tipo: 'Listar', linha: 'O passo da vez', alfa: true, params: { itens: 'a|b|c', dur: '6' } },
];

test('sanitizeRequest valida fala, peças, densidade e roteiro', () => {
  assert.throws(() => sanitizeRequest({ words: WORDS.slice(0, 3), pieces: PIECES }), /curta demais/);
  assert.throws(() => sanitizeRequest({ words: WORDS, pieces: [{ id: '../x' }] }), /Nenhuma animação/);
  const ok = sanitizeRequest({ words: WORDS, pieces: PIECES, density: 'xyz', max: 99, brief: 'x'.repeat(5000) });
  assert.equal(ok.density, 'media');
  assert.equal(ok.max, 8);
  assert.equal(ok.brief.length, 4000);
});

test('a fala vai em frases com o índice de cada palavra', () => {
  const lines = speechLines([{ w: 'oi.', s: 0, e: 0.3 }, { w: 'tudo', s: 1.2, e: 1.4 }, { w: 'bem', s: 1.5, e: 1.7 }]);
  assert.equal(lines, '(0.0–0.3 s) 0:oi.\n(1.2–1.7 s) 1:tudo 2:bem');
});

test('o plano fica só com peças e chaves válidas, em ordem, sem encavalar e no limite', () => {
  const req = sanitizeRequest({ words: WORDS, pieces: PIECES, max: 2 });
  const plan = sanitizePlan({
    plano: [
      { peca: 'l_passos', palavra: 15, dur: 20, textos: { itens: 'respirar|orar|agir', hack: 'x' }, motivo: 'lista' },
      { peca: 't_frase', palavra: 6, dur: 9, textos: { l1: 'A fé', l2: 'que move' }, motivo: 'frase' },
      { peca: 't_frase', palavra: 7, dur: 3, textos: { l1: 'encavalada' } },
      { peca: 'nao_existe', palavra: 1, dur: 3, textos: {} },
      { peca: 'l_passos', palavra: 999, dur: 3, textos: {} },
    ],
  }, req);
  assert.deepEqual(plan.map((p) => p.id), ['t_frase', 'l_passos']);
  assert.equal(plan[0].at, 3);
  assert.equal(plan[0].dur, 4); // tela cheia: no máximo 4 s
  assert.equal(plan[1].dur, 8); // por cima: no máximo 8 s
  assert.deepEqual(plan[1].values, { itens: 'respirar|orar|agir' }); // chave estranha fora
});

test('aceita a lista solta (modo JSON) e números nos textos', () => {
  const req = sanitizeRequest({ words: WORDS, pieces: PIECES, max: 3 });
  const plan = sanitizePlan([{ peca: 'l_passos', palavra: 2, dur: 3, textos: { itens: 'a|b', dur: 9 } }], req);
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].values, { itens: 'a|b' });
  const numbers = sanitizePlan({ plano: [{ peca: 't_frase', palavra: 0, dur: 3, textos: { l1: 'Oi', l2: 7 } }] }, req);
  assert.deepEqual(numbers[0].values, { l1: 'Oi', l2: '7' });
});

test('a direção manda o roteiro primeiro e as peças com os textos do exemplo', async () => {
  let sent;
  const llm = { generateJson: async (r) => { sent = r; return { parsed: { plano: [{ peca: 't_frase', palavra: 0, dur: 3, textos: { l1: 'Hoje' }, motivo: 'abre' }] }, provider: 'fake' }; } };
  const result = await createPieceDirector(llm)({ words: WORDS, pieces: PIECES, brief: 'Abrir com a frase da fé', density: 'calma', max: 3 });
  assert.equal(result.plan.length, 1);
  assert.match(sent.user, /^ROTEIRO \/ CONTEXTO DA PESSOA \(siga isto\):\nAbrir com a frase da fé/);
  assert.match(sent.user, /t_frase \[Destacar, TELA CHEIA/);
  assert.match(sent.user, /textos: l1=linha 1; l2=linha 2/);
  assert.match(sent.system, /~12 s/);
  assert.deepEqual(sent.tool.input_schema.properties.plano.items.properties.peca.enum, ['t_frase', 'l_passos']);
});

test('o serviço registra o uso por palavras', async () => {
  const usage = [];
  const service = createDesktopAiService({
    transcribe: async () => ({}), suggestClips: async () => ({ clips: [] }), recordUsage: async (row) => { usage.push(row); },
    directPieces: async () => ({ plan: [], provider: 'fake' }),
  });
  await service.direct({ auth: { tokenId: 't', activationId: 'a' }, words: WORDS, pieces: PIECES });
  assert.deepEqual(usage.map((u) => [u.action, u.units, u.unit, u.status]), [['direct_pieces', WORDS.length, 'words', 'ok']]);
});
