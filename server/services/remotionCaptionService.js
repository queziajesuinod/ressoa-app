const path = require('path');

// Renderiza a CAMADA de legenda (9:16, fundo transparente) com o Remotion, a partir do
// MESMO timeline (captionPlan) + palavras + estilo do libass. O ffmpeg depois compõe essa
// camada por cima do vídeo 9:16 (videoClipRenderService, engine=remotion). ProRes 4444 = alfa.

const OUT_W = 1080;
const OUT_H = 1920;
const FPS = 30;

let bundlePromise = null;
async function getServeUrl() {
  if (!bundlePromise) {
    const { bundle } = require('@remotion/bundler');
    const entry = path.join(__dirname, '..', 'remotion', 'index.jsx');
    // O browserslist do app inclui "maintained node versions" -> o webpack do Remotion não
    // decide o chunk format. Forçamos alvo WEB (JSONP/array-push) só para este bundle.
    const webpackOverride = (config) => ({
      ...config,
      target: ['web'],
      output: {
        ...(config.output || {}),
        chunkFormat: 'array-push',
        chunkLoading: 'jsonp',
      },
    });
    bundlePromise = bundle({ entryPoint: entry, webpackOverride, onProgress: () => {} }).catch((err) => {
      bundlePromise = null; // permite retry num próximo render
      throw err;
    });
  }
  return bundlePromise;
}

// Rebase palavras/tracks (tempos ABSOLUTOS) para 0-based relativo ao recorte + monta o style.
function prepare({
  words, segments, captionPlan, plan,
}, windowStart, windowEnd) {
  const dur = Math.max(0.1, windowEnd - windowStart);
  let rel = [];
  if (Array.isArray(words) && words.length) {
    rel = words
      .filter((w) => Number(w.end) > windowStart && Number(w.start) < windowEnd)
      .map((w) => ({
        text: String(w.word || '').trim(),
        start: Math.max(0, Number(w.start) - windowStart),
        end: Math.max(0, Number(w.end) - windowStart),
      }))
      .filter((w) => w.text);
  } else {
    for (const s of segments || []) {
      const ss = Number(s.start);
      const se = Number(s.end);
      if (!(se > windowStart && ss < windowEnd)) continue;
      const a = Math.max(0, ss - windowStart);
      const b = Math.max(a + 0.1, Math.min(windowEnd, se) - windowStart);
      const ws = String(s.text || '').trim().split(/\s+/).filter(Boolean);
      const totW = ws.reduce((x, w) => x + Math.max(1, w.length), 0) || 1;
      let tt = a;
      ws.forEach((w, i) => {
        const d = (b - a) * (Math.max(1, w.length) / totW);
        const we = i === ws.length - 1 ? b : tt + d;
        rel.push({ text: w, start: tt, end: we });
        tt = we;
      });
    }
  }
  // dedup/monotônico
  let prev = 0;
  for (const w of rel) { if (w.start < prev) w.start = prev; if (w.end <= w.start) w.end = w.start + 0.12; prev = w.end; }

  const tracks = (captionPlan && Array.isArray(captionPlan.tracks) ? captionPlan.tracks : [])
    .map((t) => ({
      start: Math.max(0, Number(t.start) - windowStart),
      end: Math.max(0, Number(t.end) - windowStart),
      animation: t.animation,
      wordScale: t.wordScale,
      color: t.color,
    }))
    .filter((t) => t.end > t.start);

  const cap = (plan && plan.caption) || {};
  const style = {
    fontFamily: cap.fontFamily ? `${cap.fontFamily}, Arial, sans-serif` : 'Montserrat, Arial, sans-serif',
    fontSize: Number(cap.fontSize) || 64,
    color: cap.color || '#FFFFFF',
    weight: cap.weight || 'bold',
    uppercase: !!cap.uppercase,
    position: cap.position || 'inferior',
    background: cap.background || { enabled: true, color: '#000000', opacity: 0.5 },
    highlight: cap.highlight || { enabled: false },
  };
  return { words: rel, tracks, style, durationSeconds: dur };
}

// Renderiza a camada para um .mov ProRes 4444 (com alfa) em `outPath`.
async function renderCaptionLayer(outPath, prep) {
  const { renderMedia, selectComposition, ensureBrowser } = require('@remotion/renderer');
  await ensureBrowser();
  const serveUrl = await getServeUrl();
  const inputProps = {
    words: prep.words,
    tracks: prep.tracks,
    style: prep.style,
    durationSeconds: prep.durationSeconds,
    fps: FPS,
    width: OUT_W,
    height: OUT_H,
  };
  const composition = await selectComposition({ serveUrl, id: 'CaptionReel', inputProps });
  const doRender = () => renderMedia({
    composition,
    serveUrl,
    codec: 'prores',
    proResProfile: '4444',
    pixelFormat: 'yuva444p10le', // 4 canais (com ALFA) — a camada é transparente
    imageFormat: 'png', // frames em PNG para preservar a transparência
    outputLocation: outPath,
    inputProps,
    concurrency: Number(process.env.REMOTION_CONCURRENCY) || 1,
    overwrite: true,
    logLevel: 'error',
  });
  // Windows/antivírus às vezes trava o rename final (EPERM/EBUSY) por um instante — retenta.
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await doRender();
      return outPath;
    } catch (err) {
      lastErr = err;
      if (!/EPERM|EBUSY|EACCES|in-progress/i.test(String(err && err.message))) throw err;
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function isEnabled() {
  return String(process.env.CAPTION_ENGINE || '').toLowerCase() === 'remotion';
}

module.exports = {
  prepare, renderCaptionLayer, getServeUrl, isEnabled, OUT_W, OUT_H, FPS,
};
