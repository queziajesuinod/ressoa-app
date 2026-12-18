const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createViralSelector, selectMoments, rankScore, gateFailure, fitToSentences, buildDigest,
} = require('../desktop/viralSelector');

// Frases de 5 s cada: 0-5, 5-10, ... até 300 s.
const SEGMENTS = Array.from({ length: 60 }, (_, i) => ({ start: i * 5, end: i * 5 + 4.8, text: `Frase ${i}.` }));
const GOOD = {
  hook: 9, proposition_clarity: 9, first_value_speed: 8, context_efficiency: 8, curiosity_integrity: 8,
  progression: 8, payoff: 9, self_contained: 9, shareability: 8, novelty: 7, truthfulness: 10,
};
const moment = (over = {}) => ({
  start: 50, end: 95, title: 'Deus não desiste de você', hook_quote: 'Frase 10.', hook: 'promessa forte',
  development: 'história do filho pródigo', payoff: 'o pai corre ao encontro', profile: 'story',
  scores: GOOD, hard_fails: [], ...over,
});

test('a hard fail rejects the moment even with top scores', () => {
  assert.match(gateFailure(moment({ hard_fails: ['comeca_dependendo'] })), /depende do que veio antes/);
  assert.match(gateFailure(moment({ scores: { ...GOOD, truthfulness: 5 } })), /fiel/);
  assert.match(gateFailure(moment({ scores: { ...GOOD, payoff: 3 } })), /payoff/);
  assert.match(gateFailure(moment({ development: '' })), /desenvolvimento/);
  assert.equal(gateFailure(moment()), null);
});

test('rank score is penalized by the weakest critical score', () => {
  const strong = rankScore(GOOD);
  const weakPayoff = rankScore({ ...GOOD, payoff: 5 });
  assert.ok(strong > 8 && strong <= 10);
  assert.ok(weakPayoff < strong - 0.8, 'payoff fraco derruba a nota além da média');
});

test('fitToSentences starts on the hook sentence and ends on the payoff sentence, within 35-60 s', () => {
  assert.deepEqual(fitToSentences({ start: 52.3, end: 93 }, SEGMENTS), { start: 50, end: 94.8 });
  const long = fitToSentences({ start: 0, end: 120 }, SEGMENTS);
  assert.ok(long.end - long.start <= 60, 'corta no fim da última frase que cabe em 60 s');
  const short = fitToSentences({ start: 100, end: 115 }, SEGMENTS);
  assert.ok(short.end - short.start >= 35, 'estende até frases seguintes para chegar a 35 s');
});

test('selectMoments keeps up to N, best first, without overlaps, and never fills with failures', () => {
  const moments = [
    moment({ title: 'A', start: 50, end: 95 }),
    moment({ title: 'B (sobrepõe A)', start: 60, end: 100, scores: { ...GOOD, hook: 6 } }),
    moment({ title: 'C', start: 150, end: 195, scores: { ...GOOD, hook: 10 } }),
    moment({ title: 'D (reprovado)', start: 220, end: 260, hard_fails: ['promessa_nao_paga'] }),
  ];
  const { clips, rejected } = selectMoments(moments, SEGMENTS, { count: 5, durationSeconds: 300 });
  assert.deepEqual(clips.map((c) => c.title), ['A', 'C']); // em ordem do vídeo
  assert.equal(clips[0].caption, 'Frase 10.');
  assert.match(clips[0].reason, /Gancho: .*Desenvolvimento: .*Fechamento: /);
  assert.deepEqual(rejected.map((r) => r.title).sort(), ['B (sobrepõe A)', 'D (reprovado)']);
  const one = selectMoments(moments, SEGMENTS, { count: 1, durationSeconds: 300 });
  assert.deepEqual(one.clips.map((c) => c.title), ['C']); // a melhor nota
});

test('the digest marks strong signals and orphan starts', () => {
  const digest = buildDigest([
    { start: 1, end: 3, text: 'Eu lembro quando eu perdi tudo' },
    { start: 3, end: 5, text: 'isso aí que eu falei' },
    { start: 5, end: 7, text: 'bom dia igreja' },
  ]);
  assert.equal(digest, '[1.0] » Eu lembro quando eu perdi tudo\n[3.0] ⚠ isso aí que eu falei\n[5.0] bom dia igreja');
});

test('the selector sends the corte-viral prompt and returns the chosen clips', async () => {
  let sent;
  const llm = { generateJson: async (req) => { sent = req; return { parsed: { moments: [moment()] }, provider: 'fake' }; } };
  const result = await createViralSelector(llm)(SEGMENTS, { count: 3, instructions: 'Culto', title: 'T', durationSeconds: 300 });
  assert.equal(result.provider, 'fake');
  assert.equal(result.clips.length, 1);
  assert.match(sent.system, /GANCHO/);
  assert.match(sent.system, /DESENVOLVIMENTO/);
  assert.match(sent.system, /FECHAMENTO/);
  assert.match(sent.system, /até 7 candidatos/);
  assert.equal(sent.tool.name, 'marcar_momentos');
});

test('"more cuts": already suggested ranges are never returned again and go to the prompt', async () => {
  const existing = [{ start: 50, end: 95, title: 'Deus não desiste de você', hook: 'Frase 10.' }];
  const { clips, rejected } = selectMoments(
    [moment({ title: 'A de novo', start: 52, end: 90 }), moment({ title: 'Nova', start: 150, end: 195 })],
    SEGMENTS,
    { count: 5, durationSeconds: 300, existing },
  );
  assert.deepEqual(clips.map((c) => c.title), ['Nova']);
  assert.deepEqual(rejected, [{ title: 'A de novo', reason: 'já sugerido antes' }]);

  let sent;
  const llm = { generateJson: async (req) => { sent = req; return { parsed: { moments: [] }, provider: 'fake' }; } };
  await createViralSelector(llm)(SEGMENTS, { count: 3, existing, durationSeconds: 300 });
  assert.match(sent.user, /JÁ SUGERIDOS/);
  assert.match(sent.user, /\[50\.0–95\.0\] Deus não desiste de você — gancho: "Frase 10\."/);
});

// ---------- montagem com vários trechos (clip-builder do corte-viral) ----------

const { fitPieces } = require('../desktop/cutMontage');
const { clipPieces } = require('../desktop/aiService');

const montage = (segments, over = {}) => moment({ start: undefined, end: undefined, segments, ...over });

test('a cut can jump: highlight first, then context and payoff, each piece on sentence edges', () => {
  const { clips, rejected } = selectMoments([
    montage([
      { start: 120.2, end: 129, role: 'gancho' }, // frases 24-25 (o highlight vem depois no vídeo)
      { start: 60, end: 74.5, role: 'contexto' }, // frases 12-14
      { start: 90, end: 109, role: 'payoff' }, // frases 18-21 (pula 75-90: enrolação)
    ]),
  ], SEGMENTS, { count: 3, durationSeconds: 300 });
  assert.deepEqual(rejected, []);
  assert.equal(clips.length, 1);
  assert.deepEqual(clips[0].segments.map((p) => [p.startSeconds, p.endSeconds, p.role]), [
    [120, 129.8, 'gancho'], [60, 74.8, 'contexto'], [90, 109.8, 'payoff'],
  ]);
  assert.equal(clips[0].startSeconds, 60);
  assert.equal(clips[0].endSeconds, 129.8);
});

test('pieces that follow each other in the video become one piece', () => {
  const r = fitPieces(montage([{ start: 50, end: 69, role: 'gancho' }, { start: 70, end: 94, role: 'payoff' }]), SEGMENTS, 300);
  assert.deepEqual(r.pieces.map((p) => [p.start, p.end]), [[50, 94.8]]);
});

test('a montage that repeats a piece, spans different talks or is too long is rejected', () => {
  assert.match(fitPieces(montage([{ start: 50, end: 70 }, { start: 60, end: 90 }]), SEGMENTS, 300).error, /repete/);
  const far = Array.from({ length: 200 }, (_, i) => ({ start: i * 5, end: i * 5 + 4.8, text: `F${i}.` }));
  assert.match(fitPieces(montage([{ start: 0, end: 20 }, { start: 900, end: 920 }]), far, 1000).error, /distantes/);
  const withShort = [{ start: 0, end: 1, text: 'Sim.' }, ...SEGMENTS.slice(1)];
  assert.match(fitPieces(montage([{ start: 0, end: 1 }, { start: 40, end: 80 }]), withShort, 300).error, /picote/);
  assert.match(fitPieces(montage(Array.from({ length: 7 }, (_, i) => ({ start: i * 20, end: i * 20 + 6 }))), SEGMENTS, 300).error, /picotado/);
});

test('a montage over 60 s loses sentences from its longest middle piece, never the payoff', () => {
  const r = fitPieces(montage([
    { start: 0, end: 39, role: 'gancho' }, { start: 100, end: 129, role: 'payoff' },
  ]), SEGMENTS, 300);
  const total = r.pieces.reduce((s, p) => s + p.end - p.start, 0);
  assert.ok(total <= 60, `total ${total}`);
  assert.deepEqual([r.pieces[1].start, r.pieces[1].end], [100, 129.8]);
});

test('"more cuts" never reuses any piece of a montage already suggested', () => {
  const existing = [{ start: 60, end: 129.8, title: 'Montado', hook: '', segments: [{ start: 120, end: 129.8 }, { start: 60, end: 74.8 }] }];
  const { clips, rejected } = selectMoments(
    [moment({ title: 'Usa o meio', start: 80, end: 119 }), moment({ title: 'Reusa', start: 61, end: 100 })],
    SEGMENTS, { count: 5, durationSeconds: 300, existing },
  );
  assert.deepEqual(clips.map((c) => c.title), ['Usa o meio'], 'o intervalo 75-120 ficou livre: pode virar corte');
  assert.deepEqual(rejected.map((r) => r.reason), ['já sugerido antes']);
});

test('the AI service measures music over every piece of a montage', () => {
  assert.deepEqual(clipPieces({ startSeconds: 0, endSeconds: 100, segments: [{ startSeconds: 50, endSeconds: 60 }, { startSeconds: 0, endSeconds: 10 }] }),
    [{ start: 50, end: 60 }, { start: 0, end: 10 }]);
  assert.deepEqual(clipPieces({ startSeconds: 5, endSeconds: 45 }), [{ start: 5, end: 45 }]);
});

test('roles in English or with accents are understood', () => {
  const r = fitPieces(montage([{ start: 120, end: 129, role: 'Hook' }, { start: 60, end: 74.5, role: 'Contexto' }, { start: 90, end: 109, role: 'conclusão' }]), SEGMENTS, 300);
  assert.deepEqual(r.pieces.map((p) => p.role), ['gancho', 'contexto', 'payoff']);
});

test('a short filler piece in the middle is dropped; the hook and payoff stay', () => {
  const withShort = SEGMENTS.map((s, i) => (i === 16 ? { ...s, end: s.start + 2 } : s)); // frase 16 = 2 s ("sabe, queridos")
  const r = fitPieces(montage([
    { start: 120, end: 129, role: 'gancho' }, { start: 80, end: 82, role: 'desenvolvimento' }, { start: 50, end: 74.5, role: 'contexto' }, { start: 90, end: 104, role: 'payoff' },
  ]), withShort, 300);
  assert.deepEqual(r.pieces.map((p) => p.role), ['gancho', 'contexto', 'payoff']);
});

test('the cut selector asks Claude first (overridable by CUTS_AI_PROVIDERS)', async () => {
  let sent;
  const llm = { generateJson: async (req) => { sent = req; return { parsed: { moments: [] }, provider: 'fake' }; } };
  await createViralSelector(llm)(SEGMENTS, { count: 3, durationSeconds: 300 });
  assert.deepEqual(sent.providers, ['claude', 'gemini', 'groq']);
  process.env.CUTS_AI_PROVIDERS = 'gemini';
  try {
    await createViralSelector(llm)(SEGMENTS, { count: 3, durationSeconds: 300 });
    assert.deepEqual(sent.providers, ['gemini']);
  } finally { delete process.env.CUTS_AI_PROVIDERS; }
});
