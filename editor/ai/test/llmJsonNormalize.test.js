const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeToolInput } = require('../services/llmJsonService');

const schema = { type: 'object', properties: { moments: { type: 'array' }, note: { type: 'string' } } };

test('a tool field Claude sent as JSON text is decoded (and unwrapped)', () => {
  assert.deepEqual(normalizeToolInput({ moments: '{"moments":[{"title":"A"}]}' }, schema), { moments: [{ title: 'A' }] });
  assert.deepEqual(normalizeToolInput({ moments: '[{"title":"B"}]' }, schema), { moments: [{ title: 'B' }] });
});

test('fields already in shape, real strings and broken JSON stay as they came', () => {
  assert.deepEqual(normalizeToolInput({ moments: [{ title: 'C' }], note: '[nota]' }, schema), { moments: [{ title: 'C' }], note: '[nota]' });
  assert.deepEqual(normalizeToolInput({ moments: '{quebrado' }, schema), { moments: '{quebrado' });
});
