const test = require('node:test');
const assert = require('node:assert/strict');

const { sanitizeSettings, DEFAULTS } = require('../src/main/settingsSchema');

test('sanitizeSettings returns defaults for garbage input', () => {
  assert.deepEqual(sanitizeSettings(null, DEFAULTS), DEFAULTS);
  assert.deepEqual(sanitizeSettings('x', DEFAULTS), DEFAULTS);
});

test('sanitizeSettings keeps valid values', () => {
  const out = sanitizeSettings({
    cookiesMode: 'browser', browser: 'firefox', maxHeight: 2160, outputDir: '/videos',
  }, DEFAULTS);
  assert.equal(out.cookiesMode, 'browser');
  assert.equal(out.browser, 'firefox');
  assert.equal(out.maxHeight, 2160);
  assert.equal(out.outputDir, '/videos');
});

test('sanitizeSettings rejects unknown enum values', () => {
  const out = sanitizeSettings({ cookiesMode: 'hack', browser: 'netscape', maxHeight: 999 }, DEFAULTS);
  assert.equal(out.cookiesMode, DEFAULTS.cookiesMode);
  assert.equal(out.browser, DEFAULTS.browser);
  assert.equal(out.maxHeight, DEFAULTS.maxHeight);
});

test('sanitizeSettings ignores unknown keys and does not mutate input', () => {
  const input = { cookiesMode: 'file', evil: true };
  const out = sanitizeSettings(input, DEFAULTS);
  assert.equal('evil' in out, false);
  assert.deepEqual(input, { cookiesMode: 'file', evil: true });
});

test('sanitizeSettings only accepts string paths', () => {
  const out = sanitizeSettings({ cookiesFile: 42, outputDir: { a: 1 } }, DEFAULTS);
  assert.equal(out.cookiesFile, DEFAULTS.cookiesFile);
  assert.equal(out.outputDir, DEFAULTS.outputDir);
});
