const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const ffmpeg = require('./ffmpegService');
const videoLayout = require('./videoLayoutService');
const style = require('./videoClipStyleService');
const clipStorage = require('./clipStorageService');
const ass = require('./videoAssService');
const remotion = require('./remotionCaptionService');
const remotionMotion = require('./remotionMotionService');
const subjectMatte = require('./subjectMatteService');
const emphasisWords = require('./emphasisWordsService');

// Prévia do enquadramento do recorte (Fase 10): extrai UM frame do vídeo no meio do
// trecho e o compõe no canvas 9:16 conforme o layout. Sem texto — a legenda é
// sobreposta como HTML no frontend. Retorna a imagem em data URL (base64).

// Resolve a janela [start,end] do trecho: override do editor (não salvo) tem prioridade.
function resolveWindow(clip, win) {
  const start = win && Number.isFinite(Number(win.start)) ? Number(win.start) : (Number(clip.startSeconds) || 0);
  let end = win && Number.isFinite(Number(win.end)) ? Number(win.end) : (Number(clip.endSeconds) || (start + 1));
  if (!(end > start)) end = start + 1;
  return { start: Math.max(0, start), end };
}

async function generatePreview(models, clipId, rawPlan, win) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');

  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Prévia indisponível: este vídeo não tem o arquivo de vídeo no servidor. Envie o vídeo para ver o enquadramento.');
  }

  // Plano vindo do formulário (não salvo) tem prioridade; senão o salvo/normalizado.
  const plan = rawPlan ? style.normalizeStyle(rawPlan) : style.getEffectiveStyle(clip);
  const { filter } = videoLayout.buildLayoutFilter(plan);

  const { start, end } = resolveWindow(clip, win);
  const at = Math.max(0, (start + end) / 2);

  const outPng = path.join(os.tmpdir(), `ressoa-preview-${crypto.randomBytes(4).toString('hex')}.png`);
  try {
    await ffmpeg.runFfmpeg([
      '-ss', String(at),
      '-i', video.videoPath,
      '-frames:v', '1',
      '-filter_complex', filter,
      '-map', '[v]',
      '-y', outPng,
    ]);
    const buf = await fsp.readFile(outPng);
    return {
      image: `data:image/png;base64,${buf.toString('base64')}`,
      atSeconds: Math.round(at * 100) / 100,
      width: videoLayout.OUT_W,
      height: videoLayout.OUT_H,
      plan,
    };
  } finally {
    await fsp.unlink(outPng).catch(() => {});
  }
}

// Prévia em VÍDEO: renderiza o trecho no layout 9:16 em baixa resolução (sem queimar
// legenda — a legenda é sobreposta em HTML no player). Permite "rodar o vídeo" para
// avaliar o enquadramento em movimento antes do render final. Cap de duração p/ ser rápido.
const PREVIEW_W = 540;
const PREVIEW_H = 960;

// Progresso da PRÉVIA (o recorte inteiro pode demorar) — mapa em memória consultável por poll.
const previewProgress = new Map();
const progKey = (schema, clipId) => `${schema}:${clipId}`;
function getPreviewProgress(schema, clipId) {
  return previewProgress.get(progKey(schema, clipId)) || null;
}

async function generatePreviewClip(models, schema, clipId, rawPlan, win, opts = {}) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');

  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Prévia indisponível: este vídeo não tem o arquivo de vídeo no servidor. Envie o vídeo.');
  }

  const plan = rawPlan ? style.normalizeStyle(rawPlan) : style.getEffectiveStyle(clip);
  const { filter } = videoLayout.buildLayoutFilter(plan);

  // Motor: forçado por opts.engine (ex.: "Reproduzir" força libass rápido) ou o do recorte.
  const engine = (opts.engine === 'remotion' || opts.engine === 'libass') ? opts.engine : style.resolveEngine(plan);

  const { start, end } = resolveWindow(clip, win);
  const maxSecs = Number(opts.maxSeconds) || Number(process.env.CLIP_PREVIEW_MAX_SECONDS) || 30;
  const dur = Math.max(1, Math.min(end - start, maxSecs));
  const capped = (end - start) > dur;

  // Progresso (poll) — o passo final (composição) usa o tempo real do ffmpeg; os passos
  // intermediários (enquadrar/matte/legenda) são marcadores de fase.
  const key = progKey(schema, clip.id);
  const setProg = (pct, phase) => previewProgress.set(key, { pct: Math.min(100, Math.max(0, Math.round(pct))), phase });
  const mapProg = (base, top, phase) => (p) => setProg(base + (p / 100) * (top - base), phase);
  setProg(3, 'Preparando…');

  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: video.id } });
  const segments = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const words = transcript && Array.isArray(transcript.words) ? transcript.words : null;

  // Palavras de destaque: na "Prévia real" respeitam atrás/frente (com matting). No "Reproduzir"
  // (rápido, sem matting) mostramos TODAS na frente — validação instantânea de texto/posição/tamanho.
  const emph = emphasisWords.emphasisInWindow(clip.captionPlan, start, start + dur);
  const behindItems = opts.real ? emph.filter((i) => i.behind) : [];
  const frontItems = opts.real ? emph.filter((i) => !i.behind) : emph;
  const needMatte = opts.real && (plan.textBehindSubject || behindItems.length > 0);

  const outPath = await clipStorage.previewFilePath(schema, clip.id);
  // Remove a prévia ANTERIOR antes de gerar a nova — deixa só a vigente no disco (e evita
  // servir um arquivo obsoleto/parcial se a nova geração falhar no meio).
  await clipStorage.removeClipFile(outPath).catch(() => {});
  // Limita as threads do ffmpeg da PRÉVIA p/ não saturar a CPU (o player-fonte no editor
  // travava enquanto a prévia gerava). Padrão 2; ajuste com CLIP_PREVIEW_THREADS.
  const previewThreads = String(Math.max(1, Number(process.env.CLIP_PREVIEW_THREADS) || 2));
  const enc = ['-threads', previewThreads, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart'];
  const af = style.audioFilter(plan);
  const S = `scale=${PREVIEW_W}:${PREVIEW_H}`;
  // .ass da frente-emphasis (queimado). Conteúdo; o arquivo é escrito no cwd de cada ramo.
  let feContent = null;
  if (frontItems.length) {
    const r = ass.buildEmphasisAss(frontItems, plan, start, start + dur, { behind: false });
    if (r.hasEvents) feContent = r.content;
  }
  let assDir = null;
  let capPath = null;
  let tbsDir = null;
  let motionPath = null;
  try {
    if (needMatte) {
      // PRÉVIA REAL em camadas (baixa res, cadeia robusta): texto queimado sobre frames opacos +
      // pessoa recomposta via matte de luminância (alphamerge in-graph).
      tbsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-tbsp-'));
      const base = path.join(tbsDir, 'base.mp4');
      const matte = path.join(tbsDir, 'matte.mp4');
      setProg(8, 'Enquadrando o recorte…');
      await ffmpeg.runFfmpeg([
        '-y', '-ss', String(start), '-i', video.videoPath, '-t', String(dur),
        '-filter_complex', `${filter};[v]${S}[vs]`, '-map', '[vs]', '-an',
        '-threads', previewThreads, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', base,
      ]);
      setProg(22, 'Recortando o sujeito (matte)…');
      await subjectMatte.matteSubject(base, matte, { procHeight: 480 });

      const writeAssFile = async (name, content) => { await fsp.writeFile(path.join(tbsDir, name), content, 'utf8'); return name; };
      let capName = null;
      {
        const { content, hasEvents } = ass.buildAss(segments, plan, start, start + dur, clip.caption || clip.title, words, clip.captionPlan);
        if (hasEvents) capName = await writeAssFile('cap.ass', content);
      }
      let beName = null;
      if (behindItems.length) {
        const { content, hasEvents } = ass.buildEmphasisAss(behindItems, plan, start, start + dur, { behind: true });
        if (hasEvents) beName = await writeAssFile('be.ass', content);
      }
      if (feContent) await writeAssFile('fe.ass', feContent);

      const inputs = ['-ss', String(start), '-t', String(dur), '-i', video.videoPath, '-i', base, '-i', matte];
      const parts = [];
      let cur = '[1:v]';
      if (beName) { parts.push(`${cur}ass=${beName}[be]`); cur = '[be]'; }
      if (capName && plan.textBehindSubject) { parts.push(`${cur}ass=${capName}[cb]`); cur = '[cb]'; }
      parts.push(`[2:v]${S},format=gray,format=yuv420p[mk]`);
      parts.push('[1:v][mk]alphamerge[person]');
      parts.push(`${cur}[person]overlay=0:0[pp]`); cur = '[pp]';
      if (capName && !plan.textBehindSubject) { parts.push(`${cur}ass=${capName}[cf]`); cur = '[cf]'; }
      if (feContent) { parts.push(`${cur}ass=fe.ass[ff]`); cur = '[ff]'; }
      parts.push(`${cur}null[vout]`);
      setProg(50, 'Compondo legenda + sujeito…');
      await ffmpeg.runFfmpegWithProgress(['-y', ...inputs, '-filter_complex', parts.join(';'), '-map', '[vout]', '-map', '0:a?', ...(af ? ['-af', af] : []), ...enc, outPath], { cwd: tbsDir, durationSeconds: dur, onProgress: mapProg(50, 95, 'Compondo legenda + sujeito…') });
    } else if (engine === 'remotion') {
      // Prévia no motor Remotion: camada de legenda sobreposta ao layout, escalada p/ prévia.
      const prep = remotion.prepare({
        words, segments, captionPlan: clip.captionPlan, plan,
      }, start, start + dur);
      const inputs = ['-ss', String(start), '-t', String(dur), '-i', video.videoPath];
      let graph;
      let label = '[vbody]';
      if (prep.words.length) {
        setProg(22, 'Renderizando legenda (Remotion)…');
        capPath = path.join(os.tmpdir(), `ressoa-prevcap-${clip.id}-${crypto.randomBytes(4).toString('hex')}.mov`);
        await remotion.renderCaptionLayer(capPath, prep);
        inputs.push('-i', capPath);
        graph = `${filter};[v][1:v]overlay=0:0[full];[full]${S}[vbody]`;
      } else {
        graph = `${filter};[v]${S}[vbody]`;
      }
      let cwd;
      if (feContent) {
        assDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-emphp-'));
        await fsp.writeFile(path.join(assDir, 'fe.ass'), feContent, 'utf8');
        cwd = assDir;
        graph = `${graph};${label}ass=fe.ass[vout]`;
        label = '[vout]';
      }
      setProg(45, 'Compondo o vídeo…');
      await ffmpeg.runFfmpegWithProgress([
        '-y', ...inputs, '-filter_complex', graph, '-map', label, '-map', '0:a?',
        ...(af ? ['-af', af] : []), ...enc, outPath,
      ], { cwd, durationSeconds: dur, onProgress: mapProg(45, 95, 'Compondo o vídeo…') });
    } else {
      // Motor LIBASS (rápido): layout -> escala p/ prévia -> queima legenda (+ frente-emphasis).
      const { content: assContent, hasEvents } = ass.buildAss(segments, plan, start, start + dur, clip.caption || clip.title, words, clip.captionPlan);
      const inputs = ['-ss', String(start), '-t', String(dur), '-i', video.videoPath];
      let graph = `${filter};[v]${S}[vbody]`;
      let label = '[vbody]';
      let cwd;
      if (hasEvents || feContent) {
        assDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-assp-'));
        cwd = assDir;
        if (hasEvents) {
          await fsp.writeFile(path.join(assDir, 'preview.ass'), assContent, 'utf8');
          graph = `${filter};[v]${S}[pv];[pv]ass=preview.ass[vcap]`;
          label = '[vcap]';
        }
        if (feContent) {
          await fsp.writeFile(path.join(assDir, 'fe.ass'), feContent, 'utf8');
          graph = `${graph};${label}ass=fe.ass[vout]`;
          label = '[vout]';
        }
      }
      setProg(8, 'Renderizando…');
      await ffmpeg.runFfmpegWithProgress([
        '-y', ...inputs, '-filter_complex', graph, '-map', label, '-map', '0:a?',
        ...(af ? ['-af', af] : []), ...enc, outPath,
      ], { cwd, durationSeconds: dur, onProgress: mapProg(8, 95, 'Renderizando…') });
    }

    // MOTION GRAPHICS (só na "Prévia real"): pós-composição por cima do preview já gerado —
    // isolado dos 3 ramos (uma passada extra), robusto e simples.
    if (opts.real) {
      const motionItems = remotionMotion.motionInWindow(clip.captionPlan, start, start + dur);
      if (motionItems.length) {
        setProg(96, 'Aplicando motion…');
        const prep = remotionMotion.prepareMotion(clip.captionPlan.motion, start, start + dur, plan);
        if (prep.elements.length) {
          motionPath = path.join(os.tmpdir(), `ressoa-motionp-${clip.id}-${crypto.randomBytes(4).toString('hex')}.mov`);
          await remotionMotion.renderMotionLayer(motionPath, prep);
          const tmp2 = `${outPath}.mg.mp4`;
          await ffmpeg.runFfmpeg(['-y', '-i', outPath, '-i', motionPath, '-filter_complex', `[1:v]${S}[m];[0:v][m]overlay=0:0[v]`, '-map', '[v]', '-map', '0:a?', ...enc, tmp2]);
          await fsp.rename(tmp2, outPath).catch(async () => { await fsp.copyFile(tmp2, outPath); await fsp.unlink(tmp2).catch(() => {}); });
        }
      }
    }
  } finally {
    if (assDir) await fsp.rm(assDir, { recursive: true, force: true }).catch(() => {});
    if (capPath) await fsp.rm(capPath, { force: true }).catch(() => {});
    if (tbsDir) await fsp.rm(tbsDir, { recursive: true, force: true }).catch(() => {});
    if (motionPath) await fsp.rm(motionPath, { force: true }).catch(() => {});
    previewProgress.delete(key);
  }

  return {
    path: outPath, durationSeconds: Math.round(dur), capped, plan, engine,
  };
}

// Frame CRU do vídeo-fonte (16:9, sem compor layout) no meio do trecho, reduzido, em
// data URL. Serve para o editor visual de recorte: o usuário arrasta um retângulo sobre
// ESTE frame (as frações de crop são relativas à imagem-fonte).
async function generateSourceFrame(models, clipId, win) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');

  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
    throw new Error('Ajuste indisponível: este vídeo não tem o arquivo de vídeo no servidor.');
  }

  const { start, end } = resolveWindow(clip, win);
  const at = Math.max(0, (start + end) / 2);

  const outJpg = path.join(os.tmpdir(), `ressoa-src-${crypto.randomBytes(4).toString('hex')}.jpg`);
  try {
    await ffmpeg.runFfmpeg([
      '-ss', String(at),
      '-i', video.videoPath,
      '-frames:v', '1',
      '-vf', 'scale=640:-2',
      '-q:v', '4',
      '-y', outJpg,
    ]);
    const buf = await fsp.readFile(outJpg);
    return { image: `data:image/jpeg;base64,${buf.toString('base64')}`, atSeconds: Math.round(at * 100) / 100 };
  } finally {
    await fsp.unlink(outJpg).catch(() => {});
  }
}

// Waveform (forma de onda) do áudio do trecho -> PNG base64 (fundo da timeline do editor).
async function generateWaveform(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');

  const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
  const mediaPath = (video && video.videoPath && fs.existsSync(video.videoPath)) ? video.videoPath
    : (video && video.audioPath && fs.existsSync(video.audioPath)) ? video.audioPath : null;
  if (!mediaPath) throw new Error('Áudio/vídeo do fonte não disponível para gerar a forma de onda.');

  // Waveform do vídeo INTEIRO (a timeline mostra o vídeo todo; os handles marcam o corte).
  const outPng = path.join(os.tmpdir(), `ressoa-wave-${crypto.randomBytes(4).toString('hex')}.png`);
  try {
    await ffmpeg.runFfmpeg([
      '-i', mediaPath,
      '-filter_complex', '[0:a]aformat=channel_layouts=mono,showwavespic=s=1600x120:colors=0x4fc3f7[wave]',
      '-map', '[wave]', '-frames:v', '1',
      '-y', outPng,
    ]);
    const buf = await fsp.readFile(outPng);
    return { image: `data:image/png;base64,${buf.toString('base64')}` };
  } finally {
    await fsp.unlink(outPng).catch(() => {});
  }
}

module.exports = {
  generatePreview, generatePreviewClip, generateSourceFrame, generateWaveform, getPreviewProgress,
};
