const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeUrl, isHttpUrl } = require('../src/main/ytdlp/url');
const { buildDownloadArgs, PROGRESS_PREFIX, DONE_PREFIX } = require('../src/main/ytdlp/args');
const { parseLine } = require('../src/main/ytdlp/progress');
const { friendlyError } = require('../src/main/ytdlp/errors');
const { ytDlpAssetName, parseSha256Sums } = require('../src/main/ytdlp/assets');

test('normalizeUrl adds https and strips quotes/brackets', () => {
  assert.equal(normalizeUrl('  "youtu.be/abc"  '), 'https://youtu.be/abc');
  assert.equal(normalizeUrl('<https://www.youtube.com/watch?v=x>'), 'https://www.youtube.com/watch?v=x');
  assert.equal(normalizeUrl(''), '');
  assert.equal(normalizeUrl(null), '');
});

test('isHttpUrl rejects local paths and non-http schemes', () => {
  assert.equal(isHttpUrl('youtube.com/watch?v=1'), true);
  assert.equal(isHttpUrl('file:///etc/passwd'), false);
  assert.equal(isHttpUrl('C:\\videos\\a.mp4'), false);
  assert.equal(isHttpUrl('localhost'), false);
  assert.equal(isHttpUrl('--exec=calc'), false);
});

const BASE = {
  url: 'https://youtu.be/abc',
  outputDir: '/out',
  ffmpegPath: '/bin/ffmpeg',
  denoPath: '/bin/deno',
  maxHeight: 1080,
  cookies: { mode: 'none' },
};

function valueAfter(args, flag) {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
}

test('buildDownloadArgs wires embedded binaries, quality and output', () => {
  const args = buildDownloadArgs(BASE);
  assert.equal(valueAfter(args, '--ffmpeg-location'), '/bin/ffmpeg');
  assert.equal(valueAfter(args, '--js-runtimes'), 'deno:/bin/deno');
  assert.equal(valueAfter(args, '-S'), 'res:1080,fps,br');
  assert.equal(valueAfter(args, '-P'), '/out');
  assert.equal(valueAfter(args, '--merge-output-format'), 'mp4');
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--newline'));
  assert.ok(args.includes('--ignore-config'));
  assert.ok(args.includes('--no-plugin-dirs'), 'never load plugin code from next to the binary');
  assert.equal(valueAfter(args, '--encoding'), 'utf-8');
  assert.equal(valueAfter(args, '--playlist-items'), '1');
  assert.ok(valueAfter(args, '--progress-template').startsWith(`download:${PROGRESS_PREFIX}`));
  assert.ok(valueAfter(args, '--print').startsWith(`after_move:${DONE_PREFIX}`));
});

test('buildDownloadArgs puts the URL after "--" so it is never parsed as an option', () => {
  const args = buildDownloadArgs({ ...BASE, url: 'youtu.be/abc' });
  assert.deepEqual(args.slice(-2), ['--', 'https://youtu.be/abc']);
});

test('buildDownloadArgs omits the sort limit for "best"', () => {
  const args = buildDownloadArgs({ ...BASE, maxHeight: 0 });
  assert.equal(valueAfter(args, '-S'), 'res,fps,br');
});

test('buildDownloadArgs adds browser or file cookies', () => {
  const fromBrowser = buildDownloadArgs({ ...BASE, cookies: { mode: 'browser', browser: 'firefox' } });
  assert.equal(valueAfter(fromBrowser, '--cookies-from-browser'), 'firefox');
  const fromFile = buildDownloadArgs({ ...BASE, cookies: { mode: 'file', file: '/c/cookies.txt' } });
  assert.equal(valueAfter(fromFile, '--cookies'), '/c/cookies.txt');
  const none = buildDownloadArgs(BASE);
  assert.equal(none.includes('--cookies'), false);
  assert.equal(none.includes('--cookies-from-browser'), false);
});

test('buildDownloadArgs rejects an invalid URL', () => {
  assert.throws(() => buildDownloadArgs({ ...BASE, url: 'nada' }), /link/i);
});

test('parseLine reads progress lines', () => {
  const ev = parseLine(`${PROGRESS_PREFIX}|500|1000|NA|250000.5|2|137`);
  assert.deepEqual(ev, {
    type: 'progress', downloaded: 500, total: 1000, percent: 50, speed: 250000.5, eta: 2, formatId: '137',
  });
});

test('parseLine falls back to the estimated total', () => {
  const ev = parseLine(`${PROGRESS_PREFIX}|250|NA|1000|NA|NA|251`);
  assert.equal(ev.total, 1000);
  assert.equal(ev.percent, 25);
  assert.equal(ev.speed, null);
  assert.equal(ev.eta, null);
});

test('parseLine reads the final info line', () => {
  const info = {
    id: 'abc', title: 'Culto | domingo', duration: 61.5, width: 1920, height: 1080, filepath: '/out/a.mp4', ext: 'mp4',
  };
  const ev = parseLine(`${DONE_PREFIX} ${JSON.stringify(info)}`);
  assert.equal(ev.type, 'done');
  assert.equal(ev.info.title, 'Culto | domingo');
  assert.equal(ev.info.height, 1080);
});

test('parseLine detects the merge stage and ignores noise', () => {
  assert.deepEqual(parseLine('[Merger] Merging formats into "a.mp4"'), { type: 'stage', stage: 'merging' });
  assert.equal(parseLine('[youtube] abc: Downloading webpage'), null);
  assert.equal(parseLine(`${DONE_PREFIX} {not json`), null);
});

test('friendlyError explains bot detection without cookies', () => {
  const msg = friendlyError("ERROR: [youtube] x: Sign in to confirm you're not a bot", { cookiesMode: 'none', platform: 'win32' });
  assert.match(msg, /cookies/i);
});

test('friendlyError explains Chromium cookie decryption on Windows', () => {
  const msg = friendlyError('WARNING: failed to decrypt with DPAPI', { cookiesMode: 'browser', platform: 'win32' });
  assert.match(msg, /Firefox|cookies\.txt/);
});

test('friendlyError explains a locked cookie database', () => {
  const msg = friendlyError('ERROR: Could not copy Chrome cookie database', { cookiesMode: 'browser', platform: 'win32' });
  assert.match(msg, /feche/i);
});

test('friendlyError keeps the tail of unknown errors', () => {
  const msg = friendlyError('ERROR: something odd happened', { cookiesMode: 'none', platform: 'darwin' });
  assert.match(msg, /something odd happened/);
});

test('ytDlpAssetName maps platforms to official release assets', () => {
  assert.equal(ytDlpAssetName('win32', 'x64'), 'yt-dlp.exe');
  assert.equal(ytDlpAssetName('win32', 'arm64'), 'yt-dlp_arm64.exe');
  assert.equal(ytDlpAssetName('darwin', 'arm64'), 'yt-dlp_macos');
  assert.equal(ytDlpAssetName('darwin', 'x64'), 'yt-dlp_macos');
  assert.equal(ytDlpAssetName('linux', 'x64'), 'yt-dlp_linux');
  assert.throws(() => ytDlpAssetName('sunos', 'x64'), /suportad/);
});

test('parseSha256Sums reads the official checksum file', () => {
  const sums = parseSha256Sums('aa11  yt-dlp.exe\nbb22  yt-dlp_macos\n\n');
  assert.equal(sums.get('yt-dlp.exe'), 'aa11');
  assert.equal(sums.get('yt-dlp_macos'), 'bb22');
  assert.equal(sums.size, 2);
});
