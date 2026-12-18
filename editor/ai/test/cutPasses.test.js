const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeMap, mapBlock } = require('../desktop/contextMap');
const { resolvePieces, wordWindows, windowText, refineClip } = require('../desktop/clipRefiner');
const { createViralSelector } = require('../desktop/viralSelector');

// Frases de 5 s (0–300 s) e palavras de 0,5 s.
const SEGMENTS = Array.from({ length: 60 }, (_, i) => ({ start: i * 5, end: i * 5 + 4.8, text: `Frase ${i}.` }));
const WORDS = Array.from({ length: 600 }, (_, i) => ({ word: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.45 }));
const GOOD = {
  hook: 9, proposition_clarity: 9, first_value_speed: 8, context_efficiency: 8, curiosity_integrity: 8,
  progression: 8, payoff: 9, self_contained: 9, shareability: 8, novelty: 7, truthfulness: 10,
};

test('the context map keeps valid units in order, inside the video, with their marks', () => {
  const map = sanitizeMap({
    premise: 'Pregação sobre gratidão',
    units: [
      { start: 120, end: 200, kind: 'historia', topic: 'O boi', summary: 's', setups: [{ at: 125, quote: 'Como um animal...' }], payoffs: [{ at: 500, quote: 'fora da parte' }] },
      { start: 0, end: 60, kind: 'inventado', topic: 'Abertura', summary: 's', setups: [], payoffs: [] },
      { start: 90, end: 80, kind: 'ensino' },
    ],
  }, 150);
  assert.deepEqual(map.units.map((u) => [u.start, u.end, u.kind]), [[0, 60, 'outro'], [120, 150, 'historia']]);
  assert.equal(map.units[1].setups.length, 1);
  assert.equal(map.units[1].payoffs.length, 0, 'marca fora da parte é descartada');
  assert.match(mapBlock(map), /MAPA DO VÍDEO[\s\S]*\[120\.0–150\.0\] \(historia\) O boi[\s\S]*setup \[125\.0\] "Como um animal\.\.\."/);
  assert.equal(sanitizeMap({ units: [] }, 100), null);
});

test('the refiner turns word times into exact pieces and refuses what it cannot trust', () => {
  const windows = wordWindows([{ start: 100, end: 120 }, { start: 30, end: 50 }]);
  assert.deepEqual(windows, [{ start: 18, end: 62 }, { start: 88, end: 132 }]);
  assert.match(windowText(windows, WORDS), /--- janela 1 \(18\.00–62\.00\)\n18\.00\|w36 18\.50\|w37/);

  const ok = resolvePieces([
    { start: 100.5, end_word: 119.5, role: 'gancho' }, { start: 30, end_word: 49.5, role: 'payoff' },
  ], WORDS, windows);
  assert.deepEqual(ok.pieces, [{ start: 100.5, end: 119.95, role: 'gancho' }, { start: 30, end: 49.95, role: 'payoff' }]);

  assert.match(resolvePieces([{ start: 110, end_word: 100 }], WORDS, windows).error, /palavra/);
  assert.match(resolvePieces([{ start: 'x', end_word: 119.5 }], WORDS, windows).error, /palavra/);
  assert.match(resolvePieces([{ start: 70, end_word: 110 }], WORDS, windows).error, /fora das janelas/);
  assert.match(resolvePieces([{ start: 100, end_word: 110 }], WORDS, windows).error, /soma/);
  assert.match(resolvePieces([{ start: 100, end_word: 120 }, { start: 110, end_word: 125 }], WORDS, windows).error, /sobrepõem/);
});

test('a refinement that fails leaves the cut as it was', async () => {
  const clip = { title: 'A', segments: [{ startSeconds: 50, endSeconds: 94.8, role: 'payoff' }], startSeconds: 50, endSeconds: 94.8 };
  const broken = { generateJson: async () => ({ parsed: { segments: [{ start: 999, end_word: 1000 }] }, provider: 'fake' }) };
  assert.deepEqual(await refineClip(broken, clip, WORDS), clip);
  const good = { generateJson: async () => ({ parsed: { segments: [{ start: 51, end_word: 93.5, role: 'payoff' }] }, provider: 'fake' }) };
  const refined = await refineClip(good, clip, WORDS);
  assert.equal(refined.refined, true);
  assert.deepEqual([refined.startSeconds, refined.endSeconds], [51, 93.95]);
});

test('three passes: map the video, hunt with the map, then refine each cut word by word', async () => {
  const calls = [];
  const llm = {
    generateJson: async (req) => {
      calls.push(req.tool.name);
      if (req.tool.name === 'mapear_video') {
        return { parsed: { premise: 'P', units: [{ start: 0, end: 300, kind: 'historia', topic: 'T', summary: 'S', setups: [], payoffs: [] }] }, provider: 'fake' };
      }
      if (req.tool.name === 'marcar_momentos') {
        assert.match(req.user, /MAPA DO VÍDEO/);
        return { parsed: { moments: [{
          segments: [{ start: 50, end: 95, role: 'payoff' }], title: 'A', hook_quote: 'Frase 10.', hook: 'h', development: 'd', payoff: 'p',
          profile: 'story', scores: GOOD, hard_fails: [],
        }] }, provider: 'fake' };
      }
      return { parsed: { segments: [{ start: 51, end_word: 93.5, role: 'payoff' }] }, provider: 'fake' };
    },
  };
  const r = await createViralSelector(llm)(SEGMENTS, { count: 3, durationSeconds: 300, words: WORDS });
  assert.deepEqual(calls, ['mapear_video', 'marcar_momentos', 'ajustar_corte']);
  assert.equal(r.clips[0].refined, true);
  assert.equal(r.map.units.length, 1);
});

test('over 60 s after the refinement: words come off the longest middle piece, never the payoff', () => {
  const { trimWordsToMax } = require('../desktop/clipRefiner');
  const pieces = [{ start: 0, end: 10, role: 'gancho' }, { start: 20, end: 60, role: 'desenvolvimento' }, { start: 100, end: 120, role: 'payoff' }];
  const out = trimWordsToMax(pieces, WORDS);
  const total = out.reduce((s, p) => s + p.end - p.start, 0);
  assert.ok(total <= 60 && total > 58, `total ${total}`);
  assert.deepEqual(out[2], pieces[2]);
  assert.deepEqual(out[0], pieces[0]);
  assert.equal(trimWordsToMax([{ start: 0, end: 70 }], WORDS), null, 'corte de um trecho só não é encurtado no fechamento');
});

test('a long draft from the hunt is accepted when the word pass will refine it', async () => {
  const { selectMoments } = require('../desktop/viralSelector');
  const draft = {
    segments: [{ start: 50, end: 140, role: 'gancho' }], title: 'Longo', hook_quote: 'x', hook: 'h', development: 'd', payoff: 'p',
    profile: 'story', scores: GOOD, hard_fails: [],
  };
  assert.equal(selectMoments([draft], SEGMENTS, { count: 3, durationSeconds: 300, maxSeconds: 120 }).clips.length, 1);
  const strict = selectMoments([draft], SEGMENTS, { count: 3, durationSeconds: 300 });
  assert.ok(strict.clips[0].segments.reduce((s, p) => s + p.endSeconds - p.startSeconds, 0) <= 60, 'sem palavras: reduz frase a frase');
});

test('a time in the middle of a word, or a little rounded, still lands on that word', () => {
  const windows = wordWindows([{ start: 100, end: 140 }]);
  const r = resolvePieces([{ start: 100.3, end_word: 139.9 }], WORDS, windows);
  assert.deepEqual(r.pieces.map((p) => [p.start, p.end]), [[100, 139.95]]);
});

test('a piece never ends hanging on a connective ("…desistir mas")', () => {
  const { dropDanglingEnd } = require('../desktop/clipRefiner');
  const words = ['eu', 'já', 'tive', 'vontade', 'de', 'desistir', 'mas', 'o'].map((w, i) => ({ word: w, start: i, end: i + 0.9 }));
  assert.deepEqual(dropDanglingEnd({ start: 0, end: 7.9 }, words), { start: 0, end: 5.9 });
  const closed = [...words.slice(0, 6), { word: 'mas.', start: 6, end: 6.9 }];
  assert.deepEqual(dropDanglingEnd({ start: 0, end: 6.9 }, closed), { start: 0, end: 6.9 }, 'com ponto final fica');
});

test('with real pauses, every refined piece starts after a pause and ends on a pause, never mid-sentence', () => {
  const { alignToPauses } = require('../desktop/clipRefiner');
  // "eu já tive vontade de desistir ‖ mas Deus me segurou ‖ e eu fiquei"
  const words = ['eu', 'já', 'tive', 'vontade', 'de', 'desistir', 'mas', 'Deus', 'me', 'segurou', 'e', 'eu', 'fiquei']
    .map((w, i) => ({ word: w, start: i * 0.5, end: (i + 1) * 0.5, ...([5, 9].includes(i) ? { pause: true } : {}) }));
  // A IA começou em "tive" e terminou em "Deus": volta ao início da frase e completa até a pausa.
  assert.deepEqual(alignToPauses({ start: 1, end: 4, role: 'gancho' }, words), { start: 0, end: 5, role: 'gancho' });
  // Fim em "mas" (pendurado): anda até "segurou ‖".
  assert.deepEqual(alignToPauses({ start: 3, end: 3.5 }, words), { start: 3, end: 5 }, '"mas" vem logo depois da pausa: começo válido');
});

test('aligning to pauses never pushes a piece into its neighbour from the same cut', () => {
  const words = Array.from({ length: 160 }, (_, i) => ({ word: `w${i}`, start: i * 0.5, end: (i + 1) * 0.5, ...([39, 119].includes(i) ? { pause: true } : {}) }));
  const windows = wordWindows([{ start: 0, end: 60 }]);
  // O trecho do meio acaba em w79 (sem pausa) e o seguinte começa em w80: o fim não pode andar até a pausa em w119.
  const r = resolvePieces([{ start: 40, end_word: 59.5 }, { start: 0, end_word: 19.5 }, { start: 20, end_word: 39.5 }], words, windows);
  assert.ok(!r.error, r.error);
  const sorted = [...r.pieces].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i].start >= sorted[i - 1].end - 0.001);
});

test('a moment keeps its valid pieces when one piece comes with broken times', () => {
  const { fitPieces } = require('../desktop/cutMontage');
  const r = fitPieces({ segments: [{ start: 50, end: 70 }, { start: 'x', end: 3 }, { start: 90, end: 104 }] }, SEGMENTS, 300);
  assert.equal(r.pieces.length, 2);
  assert.deepEqual([r.pieces[0].start, r.pieces[0].end, r.pieces[1].start], [50, 69.8, 90]);
});
