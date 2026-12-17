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
