const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { VIDEO_TYPES, isVideoType, suggestionOptions } = require('../desktop/videoTypes');
const { createDesktopAiService, AiInputError, sanitizeSegments, isMusicSegment, musicShare } = require('../desktop/aiService');
const { createLicenseService, LicenseError } = require('../licensing/licenseService');
const { generateAccessToken, hashAccessToken } = require('../licensing/accessToken');
const { generateSigningKeys, loadSigningKeys } = require('../licensing/license');
const { readPolicyConfig } = require('../licensing/policy');
const { createMemoryRepo, PLANS } = require('./helpers/memoryRepo');

const DAY = 24 * 3600 * 1000;
const AUTH = { tokenId: 'tok-1', activationId: 'act-1', planCode: 'pro' };
const machine = (c) => c.repeat(64);

// ---------- tipos de vídeo ----------

test('video types cover podcast, palestra, culto and aula', () => {
  assert.deepEqual(Object.keys(VIDEO_TYPES).sort(), ['aula', 'culto', 'palestra', 'podcast']);
  assert.equal(isVideoType('culto'), true);
  assert.equal(isVideoType('toString'), false);
  assert.equal(isVideoType('show'), false);
});

test('suggestionOptions asks for up to N clips (a ceiling, never filler) with the type duration range', () => {
  const opts = suggestionOptions('culto', 5);
  assert.equal(opts.count, 5);
  assert.equal(opts.minSeconds, 35);
  assert.equal(opts.maxSeconds, 60);
  assert.match(opts.instructions, /NUNCA escolha trechos de música/);
  assert.match(opts.instructions, /até 5 corte/);
  assert.match(opts.instructions, /teto, não meta/);
  assert.match(opts.instructions, /versículo/);
});

test('suggestionOptions rejects unknown types and bad counts', () => {
  assert.throws(() => suggestionOptions('show', 3), /Tipo de vídeo inválido/);
  for (const bad of [0, 21, 2.5, 'x', null]) assert.throws(() => suggestionOptions('aula', bad), /entre 1 e 20/);
});

// ---------- serviço de IA ----------

function serviceWith({ transcribe, suggestClips } = {}) {
  const usage = [];
  const svc = createDesktopAiService({
    transcribe: transcribe || (async () => ({ text: 'oi', language: 'pt', duration: 125.5, segments: [{ start: 0, end: 2, text: 'oi' }], words: [{ word: 'oi', start: 0, end: 0.5 }] })),
    suggestClips: suggestClips || (async (segments, opts) => ({ clips: [{ startSeconds: 0, endSeconds: 40, title: 'A', opts }], provider: 'groq' })),
    recordUsage: async (row) => { usage.push(row); },
    transcriptionProvider: 'api:groq',
  });
  return { svc, usage };
}

const SEGMENTS = [{ start: 0, end: 10, text: 'a' }, { start: 10, end: 20, text: 'b' }];

test('transcribeAudio returns segments + words and records seconds used', async () => {
  const { svc, usage } = serviceWith();
  const r = await svc.transcribeAudio({ auth: AUTH, audioPath: '/tmp/a.mp3', languageHint: 'xx' });
  assert.equal(r.duration, 125.5);
  assert.equal(r.words.length, 1);
  assert.deepEqual(usage, [{ accessTokenId: 'tok-1', activationId: 'act-1', status: 'ok', action: 'transcribe', provider: 'api:groq', units: 125.5, unit: 'seconds' }]);
});

test('transcribeAudio records an error usage and rethrows', async () => {
  const { svc, usage } = serviceWith({ transcribe: async () => { throw new Error('groq caiu'); } });
  await assert.rejects(svc.transcribeAudio({ auth: AUTH, audioPath: '/tmp/a.mp3' }), /groq caiu/);
  assert.equal(usage[0].status, 'error');
});

test('suggest passes the type options and the requested count to the AI', async () => {
  const { svc, usage } = serviceWith();
  const r = await svc.suggest({ auth: AUTH, segments: SEGMENTS, title: 'Culto de domingo', durationSeconds: 3600, videoType: 'culto', count: 3 });
  const sent = r.clips[0].opts;
  assert.equal(sent.count, 3);
  assert.equal(sent.minSeconds, 35);
  assert.equal(sent.maxSeconds, 60);
  assert.equal(sent.title, 'Culto de domingo');
  assert.equal(sent.durationSeconds, 3600);
  assert.deepEqual(usage[0], { accessTokenId: 'tok-1', activationId: 'act-1', status: 'ok', action: 'suggest_clips', provider: 'groq', units: 2, unit: 'segments' });
});

test('suggest rejects bad input before calling the AI', async () => {
  let called = false;
  const { svc, usage } = serviceWith({ suggestClips: async () => { called = true; return { clips: [], provider: 'x' }; } });
  const base = { auth: AUTH, segments: SEGMENTS, title: 't', durationSeconds: 100, videoType: 'aula', count: 2 };
  await assert.rejects(svc.suggest({ ...base, videoType: 'show' }), AiInputError);
  await assert.rejects(svc.suggest({ ...base, count: 50 }), AiInputError);
  await assert.rejects(svc.suggest({ ...base, segments: [] }), AiInputError);
  await assert.rejects(svc.suggest({ ...base, durationSeconds: -1 }), AiInputError);
  assert.equal(called, false);
  assert.equal(usage.length, 0);
});

test('sanitizeSegments keeps only start/end/text and validates times', () => {
  assert.deepEqual(sanitizeSegments([{ start: '1', end: 2, text: 'x', evil: true }]), [{ start: 1, end: 2, text: 'x' }]);
  assert.throws(() => sanitizeSegments([{ start: 5, end: 2, text: 'x' }]), /tempos inválidos/);
});

// ---------- authorize (licença em cada pedido de IA) ----------

async function licensed() {
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: PLANS.pro.id, status: 'active', paidUntil: new Date(Date.now() + 30 * DAY) };
  repo.tokens.set(token.id, token);
  const service = createLicenseService({ repo, keys: loadSigningKeys(generateSigningKeys().signingKeyEnv), config: readPolicyConfig({}) });
  const { license } = await service.activate({ accessToken, machineId: machine('a') });
  return { service, token, license };
}

test('authorize accepts the license of this machine and returns token + activation', async () => {
  const { service, token, license } = await licensed();
  const auth = await service.authorize({ license, machineId: machine('a') });
  assert.equal(auth.tokenId, token.id);
  assert.equal(auth.planCode, 'pro');
  assert.ok(auth.activationId);
});

test('authorize rejects another machine, forged licenses and blocked tokens', async () => {
  const { service, token, license } = await licensed();
  await assert.rejects(service.authorize({ license, machineId: machine('b') }), (e) => e instanceof LicenseError && e.code === 'invalid_license');
  await assert.rejects(service.authorize({ license: 'x.y', machineId: machine('a') }), (e) => e.code === 'invalid_license');
  token.status = 'blocked';
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e.code === 'token_blocked');
});

test('authorize rejects a deactivated computer', async () => {
  const { service, license } = await licensed();
  await service.deactivate({ license, machineId: machine('a') });
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e.code === 'device_revoked');
});

test('authorize and renew refuse cleanly when the token no longer exists', async () => {
  const repo = createMemoryRepo();
  const accessToken = generateAccessToken();
  const token = { id: crypto.randomUUID(), tokenHash: hashAccessToken(accessToken), planId: PLANS.pro.id, status: 'active', paidUntil: new Date(Date.now() + 30 * DAY) };
  repo.tokens.set(token.id, token);
  const service = createLicenseService({ repo, keys: loadSigningKeys(generateSigningKeys().signingKeyEnv), config: readPolicyConfig({}) });
  const { license } = await service.activate({ accessToken, machineId: machine('a') });
  repo.tokens.delete(token.id);
  await assert.rejects(service.authorize({ license, machineId: machine('a') }), (e) => e instanceof LicenseError && e.code === 'device_revoked');
  await assert.rejects(service.renew({ license, machineId: machine('a') }), (e) => e instanceof LicenseError && e.code === 'device_revoked');
});

// ---------- música e duração máxima ----------

test('every video type cuts between 35 and 60 seconds', () => {
  for (const type of Object.keys(VIDEO_TYPES)) {
    const opts = suggestionOptions(type, 3);
    assert.equal(opts.minSeconds, 35, type);
    assert.equal(opts.maxSeconds, 60, type);
  }
});

test('isMusicSegment recognizes how the transcription marks singing', () => {
  for (const text of ['♪ Grande é o Senhor ♪', '[Música]', '[música]', '(Music)', '[Louvor]', '♫']) assert.equal(isMusicSegment({ text }), true, text);
  for (const text of ['A música do coral foi linda', 'louvor é atitude', 'Deus é fiel']) assert.equal(isMusicSegment({ text }), false, text);
});

test('musicShare measures how much of a clip is music', () => {
  const music = [{ start: 10, end: 20 }];
  assert.equal(musicShare({ start: 0, end: 40 }, music), 0.25);
  assert.equal(musicShare({ start: 30, end: 60 }, music), 0);
});

test('suggest hides music from the AI, drops cuts over music and caps cuts at 60 s', async () => {
  const segments = [
    { start: 0, end: 30, text: 'pregação parte um' },
    { start: 30, end: 90, text: '♪ Grande é o Senhor ♪' },
    { start: 90, end: 300, text: 'pregação parte dois' },
  ];
  let seen = null;
  const { svc } = serviceWith({
    suggestClips: async (segs) => {
      seen = segs;
      return { provider: 'groq', clips: [
        { startSeconds: 35, endSeconds: 85, title: 'louvor' },
        { startSeconds: 100, endSeconds: 190, title: 'longo demais' },
        { startSeconds: 200, endSeconds: 245, title: 'bom' },
      ] };
    },
  });
  const r = await svc.suggest({ auth: AUTH, segments, title: 't', durationSeconds: 300, videoType: 'culto', count: 3 });
  assert.equal(seen[1].text, '[MÚSICA]');
  assert.deepEqual(r.clips.map((c) => c.title), ['longo demais', 'bom']);
  assert.equal(r.clips[0].endSeconds, 160);
  assert.equal(r.discardedMusic, 1);
});

// ---------- vídeos informativos / avisos ----------

const { detectInformative } = require('../desktop/informativeDetector');

test('detectInformative sends timed transcript and keeps only valid ranges', async () => {
  let sent = null;
  const llm = {
    generateJson: async (req) => {
      sent = req;
      return { parsed: { ranges: [
        { start: 30, end: 90, kind: 'video_informativo' },
        { start: 50, end: 40, kind: 'aviso' },
        { start: 9999, end: 10000, kind: 'aviso' },
      ] } };
    },
  };
  const segments = [{ start: 0, end: 30, text: 'boa noite igreja' }, { start: 30, end: 90, text: 'neste sábado teremos o encontro de casais' }, { start: 90, end: 300, text: 'a palavra de hoje' }];
  const ranges = await detectInformative(segments, llm);
  assert.deepEqual(ranges, [{ start: 30, end: 90, kind: 'video_informativo' }]);
  assert.match(sent.user, /\[30\.0-90\.0\] neste sábado/);
  assert.equal(sent.tool.name, 'marcar_informativos');
});

test('suggest drops cuts over informative videos and returns them as excluded', async () => {
  const usage = [];
  const svc = createDesktopAiService({
    transcribe: async () => ({}),
    suggestClips: async () => ({ provider: 'groq', clips: [
      { startSeconds: 30, endSeconds: 80, title: 'aviso' },
      { startSeconds: 120, endSeconds: 170, title: 'pregação' },
    ] }),
    recordUsage: async (row) => { usage.push(row); },
    detectInformative: async () => [{ start: 25, end: 95, kind: 'aviso' }],
  });
  const r = await svc.suggest({ auth: AUTH, segments: SEGMENTS, title: 't', durationSeconds: 300, videoType: 'culto', count: 2 });
  assert.deepEqual(r.clips.map((c) => c.title), ['pregação']);
  assert.deepEqual(r.excluded, [{ start: 25, end: 95, kind: 'aviso' }]);
});

test('suggest still returns cuts when informative detection fails', async () => {
  const svc = createDesktopAiService({
    transcribe: async () => ({}),
    suggestClips: async () => ({ provider: 'groq', clips: [{ startSeconds: 0, endSeconds: 40, title: 'ok' }] }),
    recordUsage: async () => {},
    detectInformative: async () => { throw new Error('llm fora'); },
  });
  const r = await svc.suggest({ auth: AUTH, segments: SEGMENTS, title: 't', durationSeconds: 300, videoType: 'culto', count: 1 });
  assert.equal(r.clips.length, 1);
  assert.deepEqual(r.excluded, []);
});

test('sanitizeExisting validates the already-suggested list for "more cuts"', () => {
  const { sanitizeExisting } = require('../desktop/aiService');
  assert.deepEqual(sanitizeExisting(undefined), []);
  assert.deepEqual(sanitizeExisting([{ start: 1, end: 40, title: 'T', hook: 'H', extra: 'x' }]), [{ start: 1, end: 40, title: 'T', hook: 'H' }]);
  assert.throws(() => sanitizeExisting('x'), /inválida/);
  assert.throws(() => sanitizeExisting([{ start: 5, end: 2 }]), /tempos inválidos/);
  assert.throws(() => sanitizeExisting(Array.from({ length: 301 }, () => ({ start: 0, end: 1 }))), /demais/);
});
