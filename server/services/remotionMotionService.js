const remotionCaption = require('./remotionCaptionService');

// Render da camada de MOTION GRAPHICS (Fase 22) com o Remotion (composição 'MotionReel',
// fundo transparente -> ProRes 4444 com alfa). Reaproveita o MESMO bundle do remotionCaption
// (getServeUrl) — o Root registra as duas composições. O ffmpeg compõe por cima do vídeo 9:16.

const OUT_W = 1080;
const OUT_H = 1920;
const FPS = 30;

// Rebaseia os elementos (tempos ABSOLUTOS do vídeo) p/ 0..dur relativo ao recorte + monta o style.
function prepareMotion(motionItems, windowStart, windowEnd, plan) {
  const dur = Math.max(0.1, windowEnd - windowStart);
  const elements = (Array.isArray(motionItems) ? motionItems : [])
    .map((el) => {
      const s = Math.max(0, Number(el.start) - windowStart);
      const e = Math.min(dur, Number(el.end) - windowStart);
      if (!(e > s)) return null;
      return {
        ...el, start: Math.round(s * 1000) / 1000, end: Math.round(e * 1000) / 1000,
      };
    })
    .filter(Boolean);

  const cap = (plan && plan.caption) || {};
  const accent = (cap.highlight && cap.highlight.color) || cap.color || '#FFE14D';
  const style = {
    accent,
    fontFamily: cap.fontFamily ? `${cap.fontFamily}, Arial, sans-serif` : 'Montserrat, Arial, sans-serif',
  };
  return { elements, style, durationSeconds: dur };
}

async function renderMotionLayer(outPath, prep) {
  const { renderMedia, selectComposition, ensureBrowser } = require('@remotion/renderer');
  await ensureBrowser();
  const serveUrl = await remotionCaption.getServeUrl();
  const inputProps = {
    elements: prep.elements,
    style: prep.style,
    durationSeconds: prep.durationSeconds,
    fps: FPS,
    width: OUT_W,
    height: OUT_H,
  };
  const composition = await selectComposition({ serveUrl, id: 'MotionReel', inputProps });
  const doRender = () => renderMedia({
    composition,
    serveUrl,
    codec: 'prores',
    proResProfile: '4444',
    pixelFormat: 'yuva444p10le',
    imageFormat: 'png',
    outputLocation: outPath,
    inputProps,
    concurrency: Number(process.env.REMOTION_CONCURRENCY) || 1,
    overwrite: true,
    logLevel: 'error',
  });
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

// Elementos de motion DENTRO da janela [s,e] (tempos absolutos).
function motionInWindow(captionPlan, s, e) {
  const list = (captionPlan && Array.isArray(captionPlan.motion)) ? captionPlan.motion : [];
  return list.filter((el) => Number(el.end) > s && Number(el.start) < e);
}

module.exports = {
  prepareMotion, renderMotionLayer, motionInWindow, OUT_W, OUT_H, FPS,
};
