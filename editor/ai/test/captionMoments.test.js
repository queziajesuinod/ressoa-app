const test = require('node:test');
const assert = require('node:assert/strict');
const { createCaptionMoments, sanitizeRequest, sanitizeMoments } = require('../desktop/captionMoments');
const { createDesktopAiService } = require('../desktop/aiService');

// 30 palavras, uma a cada 0,5 s.
const WORDS = 'o reino de deus chega através da pessoa de jesus cristo e quando pregamos o evangelho ele transforma a vida de pessoas que estavam perdidas sem esperança nenhuma hoje agora'
  .split(' ').map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));

test('sanitizeRequest valida a fala, o limite e o estilo', () => {
  assert.throws(() => sanitizeRequest({ words: WORDS.slice(0, 3) }), /curta demais/);
  const ok = sanitizeRequest({ words: [...WORDS].reverse(), max: 99, style: 'x'.repeat(500) });
  assert.equal(ok.max, 4);
  assert.equal(ok.style.length, 300);
  assert.equal(ok.words[0].w, 'o'); // em ordem de tempo
  assert.equal(sanitizeRequest({ words: WORDS }).max, 2);
});

test('os trechos viram segundos, em ordem, sem encavalar, curtos/longos ajustados e no limite', () => {
  const req = sanitizeRequest({ words: WORDS, max: 2 });
  const out = sanitizeMoments({
    trechos: [
      { inicio: 12, fim: 20, motivo: 'transformação' },
      { inicio: 0, fim: 10, motivo: 'declaração' },
      { inicio: 5, fim: 8, motivo: 'encavala com o primeiro' },
      { inicio: 25, fim: 25, motivo: 'curto demais' },
      { inicio: 40, fim: 50, motivo: 'fora da fala' },
      { inicio: 'x', fim: 2 },
    ],
  }, req);
  assert.deepEqual(out.map((x) => [x.start, x.end]), [[0, 5.4], [6, 10.4]]);
  assert.equal(out[0].why, 'declaração');
  // Trecho de 0 a 29 (15 s) é encurtado pelo fim até caber em 8 s.
  const long = sanitizeMoments({ trechos: [{ inicio: 0, fim: 29, motivo: '' }] }, req);
  assert.ok(long[0].end - long[0].start <= 8);
  // Índices trocados e lista solta (modo JSON de alguns provedores).
  assert.deepEqual(sanitizeMoments([{ inicio: 4, fim: 1 }], req).map((x) => [x.start, x.end]), [[0.5, 2.4]]);
});

test('a IA recebe a fala com índices e o estilo, e o uso conta as palavras', async () => {
  let seen = null;
  const llm = { generateJson: async (req) => { seen = req; return { parsed: { trechos: [{ inicio: 0, fim: 10, motivo: 'forte' }] }, provider: 'fake' }; } };
  const result = await createCaptionMoments(llm)({ words: WORDS, max: 1, style: 'Espalhado' });
  assert.deepEqual(result.segments.map((x) => [x.start, x.end]), [[0, 5.4]]);
  assert.match(seen.user, /LEGENDA ESPECIAL: Espalhado/);
  assert.match(seen.user, /0:o 1:reino/);
  assert.equal(seen.tool.name, 'escolher_trechos');

  const usage = [];
  const service = createDesktopAiService({
    transcribe: async () => ({}), suggestClips: async () => ({ clips: [] }), recordUsage: async (row) => { usage.push(row); },
    captionMoments: createCaptionMoments(llm),
  });
  const out = await service.moments({ auth: { tokenId: 't', activationId: 'a' }, words: WORDS, max: 1, style: '' });
  assert.equal(out.segments.length, 1);
  assert.deepEqual(usage.map((u) => [u.action, u.units, u.unit, u.status]), [['caption_moments', WORDS.length, 'words', 'ok']]);
});
