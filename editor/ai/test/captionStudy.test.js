const test = require('node:test');
const assert = require('node:assert/strict');
const { createCaptionStudy, sanitizeStudy, DEFAULT_FONTS } = require('../desktop/captionStudy');
const { createDesktopAiService } = require('../desktop/aiService');

const IMG = { mime: 'image/jpeg', data: Buffer.from('fake-jpeg').toString('base64'), label: 'ref1 folha' };
const MODEL = { name: 'Do estudo', fonts: { base: { family: 'Archivo Black', weight: 900, italic: false, color: '#FFFFFF' }, emphasis: { family: 'Playfair Display Italic', weight: 700, italic: true, color: '#FFFFFF' } } };

test('sanitizeStudy validates images, notes, fonts and base', () => {
  assert.throws(() => sanitizeStudy({ images: [] }), /ao menos uma/);
  assert.throws(() => sanitizeStudy({ images: [{ mime: 'text/html', data: 'aGk=' }] }), /inválida/);
  assert.throws(() => sanitizeStudy({ images: [{ mime: 'image/png', data: '<script>' }] }), /inválida/);
  assert.throws(() => sanitizeStudy({ images: Array(9).fill(IMG) }), /No máximo 8/);
  const ok = sanitizeStudy({ images: [IMG], notes: 'x'.repeat(5000), fonts: ['Inter', '<bad>'], base: { a: 1 } });
  assert.equal(ok.notes.length, 4000);
  assert.deepEqual(ok.fonts, ['Inter']);
  assert.deepEqual(sanitizeStudy({ images: [IMG] }).fonts, DEFAULT_FONTS);
});

test('the study sends images to a vision call and returns the template and the reading', async () => {
  let sent;
  const llm = { generateJson: async (req) => { sent = req; return { parsed: { leitura: { letra: 'grossa' }, modelo: MODEL }, provider: 'fake' }; } };
  const result = await createCaptionStudy(llm)({ images: [IMG], notes: 'destaque em itálico', base: { name: 'Pregação' } });
  assert.equal(result.template.name, 'Do estudo');
  assert.equal(result.reading.letra, 'grossa');
  assert.equal(sent.images.length, 1);
  assert.match(sent.system, /DUAS fontes/);
  assert.match(sent.system, /MODELO BASE/);
  assert.match(sent.user, /destaque em itálico/);
  assert.deepEqual(sent.tool.input_schema.properties.modelo.properties.fonts.properties.base.properties.family.enum, DEFAULT_FONTS);
});

test('the AI service records study usage per image', async () => {
  const usage = [];
  const service = createDesktopAiService({
    transcribe: async () => ({}), suggestClips: async () => ({ clips: [] }), recordUsage: async (row) => { usage.push(row); },
    studyCaptions: async () => ({ template: MODEL, reading: {}, provider: 'fake' }),
  });
  await service.study({ auth: { tokenId: 't', activationId: 'a' }, images: [IMG, IMG] });
  assert.deepEqual(usage.map((u) => [u.action, u.units, u.unit, u.status]), [['study_captions', 2, 'images', 'ok']]);
});
