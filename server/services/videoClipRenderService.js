const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { control } = require('../db');
const { tenantModels } = require('../db/tenancy');
const ffmpeg = require('./ffmpegService');
const videoLayout = require('./videoLayoutService');
const clipStyle = require('./videoClipStyleService');
const ass = require('./videoAssService');
const remotion = require('./remotionCaptionService');
const remotionMotion = require('./remotionMotionService');
const subjectMatte = require('./subjectMatteService');
const emphasisWords = require('./emphasisWordsService');
const clipStorage = require('./clipStorageService');

// Render do RECORTE em Reels 9:16 (Fase 11): corta o trecho, compõe o layout
// (videoLayoutService), queima a legenda .ass (libass) e encoda MP4 (libx264+aac).
// Reaproveita o filtergraph do preview — agora sobre o clipe inteiro, com texto.

const RENDERABLE = ['approved', 'rendered', 'failed'];
// Status a partir dos quais o USUÁRIO pode disparar um render (não inclui 'rendering').
const REQUESTABLE = ['approved', 'rendered', 'failed'];

// Fila SERIAL de renders: um ffmpeg por vez (renders concorrentes saturam a CPU e
// parecem travados em 0%). `active` guarda o job corrente para permitir o cancelamento.
const queue = [];
let active = null;

// Escreve o .ass num tmp e devolve { dir, name } (o ffmpeg roda com cwd=dir e usa o
// nome relativo no filtro, evitando escapar caminhos com ":" no Windows).
async function writeAss(content, clipId) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-ass-'));
  const name = `clip-${clipId}.ass`;
  await fsp.writeFile(path.join(dir, name), content, 'utf8');
  return { dir, name };
}

async function loadClip(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  return clip;
}

// Parâmetros de encode do H.264 final (compartilhados pelo render normal e o "texto atrás").
function encodeArgs(outPath) {
  return [
    '-c:v', 'libx264', '-preset', process.env.CLIP_RENDER_PRESET || 'slow',
    '-crf', process.env.CLIP_RENDER_CRF || '18', '-profile:v', 'high', '-level', '4.2',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', process.env.CLIP_RENDER_AUDIO_BITRATE || '192k',
    '-movflags', '+faststart', outPath,
  ];
}

// Composição "texto/palavras ATRÁS do sujeito" — robusta a builds de ffmpeg que não leem
// o alfa de ProRes no overlay. Estratégia: o texto é QUEIMADO (libass `ass=`) sobre frames
// OPACOS; a pessoa é recomposta por cima via matte de LUMINÂNCIA (branco=pessoa) usando
// `alphamerge` DENTRO do grafo (alfa in-graph é respeitado). Ordem de profundidade:
//   base → [emphasis-ATRÁS] → [legenda, se textBehind] → PESSOA → [legenda, senão] → [emphasis-FRENTE]
// A legenda corrida usa libass aqui (queima confiável) mesmo se o motor do recorte for Remotion.
// Devolve { inputs, filter, dir, cwd }. Só é usada quando há algo atrás.
async function buildComposite({
  videoPath, plan, layoutFilter, start, dur, segments, words, captionPlan, caption,
  behindItems, frontItems, textBehind, motionPath,
}) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ressoa-tbs-'));
  const base = path.join(dir, 'base.mp4');
  const matte = path.join(dir, 'matte.mp4');
  const W = videoLayout.OUT_W;
  const H = videoLayout.OUT_H;

  // 1) base 9:16 (layout, SEM legenda, sem áudio) — nítida p/ matting + composição.
  await ffmpeg.runFfmpeg([
    '-y', '-sws_flags', 'lanczos', '-ss', String(start), '-i', videoPath, '-t', String(dur),
    '-filter_complex', layoutFilter, '-map', '[v]', '-an',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', base,
  ]);

  // 2) matte da pessoa (tons de cinza, branco=pessoa).
  await subjectMatte.matteSubject(base, matte);

  // 3) escreve os .ass (queimados no grafo). cwd = dir (nomes relativos evitam escapar ":").
  const writeAssFile = async (name, content) => { await fsp.writeFile(path.join(dir, name), content, 'utf8'); return name; };
  let capName = null;
  {
    const { content, hasEvents } = ass.buildAss(segments, plan, start, start + dur, caption, words, captionPlan);
    if (hasEvents) capName = await writeAssFile('cap.ass', content);
  }
  let beName = null;
  if (behindItems && behindItems.length) {
    const { content, hasEvents } = ass.buildEmphasisAss(behindItems, plan, start, start + dur, { behind: true });
    if (hasEvents) beName = await writeAssFile('be.ass', content);
  }
  let feName = null;
  if (frontItems && frontItems.length) {
    const { content, hasEvents } = ass.buildEmphasisAss(frontItems, plan, start, start + dur, { behind: false });
    if (hasEvents) feName = await writeAssFile('fe.ass', content);
  }

  // 4) grafo. input 0 = fonte (áudio); 1 = base (opaca, já com a pessoa); 2 = matte.
  // -ss/-t ANTES do -i da fonte: corta áudio+vídeo no ponto certo. (Se o -t vier depois do -i,
  // ele vira opção do PRÓXIMO input e o áudio da fonte não é cortado -> o Reel continua além do corte.)
  const inputs = ['-ss', String(start), '-t', String(dur), '-i', videoPath, '-i', base, '-i', matte];
  const parts = [];
  let cur = '[1:v]';
  // texto ATRÁS: queimado sobre a base (fica atrás da pessoa depois do alphamerge/overlay).
  if (beName) { parts.push(`${cur}ass=${beName}[be]`); cur = '[be]'; }
  if (capName && textBehind) { parts.push(`${cur}ass=${capName}[cb]`); cur = '[cb]'; }
  // pessoa: alfa in-graph a partir do matte (branco=pessoa) sobre a base ORIGINAL (input 1).
  parts.push(`[2:v]scale=${W}:${H}:flags=bicubic,format=gray,format=yuv420p[mk]`);
  parts.push('[1:v][mk]alphamerge[person]');
  parts.push(`${cur}[person]overlay=0:0[pp]`); cur = '[pp]';
  // texto na FRENTE: legenda (se não for "texto atrás") e as palavras-destaque da frente.
  if (capName && !textBehind) { parts.push(`${cur}ass=${capName}[cf]`); cur = '[cf]'; }
  if (feName) { parts.push(`${cur}ass=${feName}[ff]`); cur = '[ff]'; }
  // motion graphics no TOPO (camada Remotion transparente). input 3 (após fonte/base/matte).
  if (motionPath) {
    inputs.push('-i', motionPath);
    parts.push(`${cur}[3:v]overlay=0:0[vout]`);
  } else {
    parts.push(`${cur}null[vout]`);
  }
  return {
    inputs, filter: parts.join(';'), dir, cwd: dir,
  };
}

// Renderiza um recorte. Marca 'rendering' -> 'rendered' (ou 'failed'). Retorna o clip.
// `entry` (opcional) recebe o processo ffmpeg e o flag `cancelled` (fila/cancelamento).
async function renderClip(models, schema, clipId, { onProgress, entry } = {}) {
  const clip = await loadClip(models, clipId);
  // 'rendering' é aceito aqui porque a fila já marcou antes de chamar; bloqueia só o resto.
  if (![...RENDERABLE, 'rendering'].includes(clip.status)) {
    throw new Error(`Recorte com status "${clip.status}" não pode ser renderizado (aprove-o primeiro).`);
  }

  // Marca 'rendering' cedo: qualquer falha adiante (fonte ausente, ffmpeg) cai no catch e vira 'failed'.
  await clip.update({ status: 'rendering', renderProgress: 0, errorMessage: null });

  let assTmp = null;
  let captionLayerPath = null;
  let tbsDir = null;
  let motionLayerPath = null;
  const outPath = await clipStorage.clipFilePath(schema, clip.id);
  try {
    const video = clip.video || await models.YoutubeVideo.findByPk(clip.youtubeVideoId);
    if (!video || !video.videoPath || !fs.existsSync(video.videoPath)) {
      throw new Error('Render indisponível: o vídeo-fonte não está no servidor. Envie o vídeo completo.');
    }

    const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: video.id } });
    const segments = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];

    const start = Number(clip.startSeconds) || 0;
    const end = Number(clip.endSeconds) || (start + 1);
    const dur = Math.max(0.5, end - start);
    const plan = clipStyle.getEffectiveStyle(clip);

    const { filter: layoutFilter } = videoLayout.buildLayoutFilter(plan);
    const words = transcript && Array.isArray(transcript.words) ? transcript.words : null;

    const engine = clipStyle.resolveEngine(plan);
    const af = clipStyle.audioFilter(plan);
    let finalArgs;
    let finalCwd;

    // Palavras de destaque desta janela: cada uma pode ir ATRÁS ou na FRENTE do sujeito.
    const emph = emphasisWords.emphasisInWindow(clip.captionPlan, start, end);
    const behindItems = emph.filter((i) => i.behind);
    const frontItems = emph.filter((i) => !i.behind);
    // Precisa de matte (composição em camadas) se a legenda vai atrás OU há palavra atrás.
    const needMatte = plan.textBehindSubject || behindItems.length > 0;

    // Motion graphics (camada Remotion transparente) — renderizada uma vez e sobreposta por cima.
    const motionItems = remotionMotion.motionInWindow(clip.captionPlan, start, end);
    if (motionItems.length) {
      const prep = remotionMotion.prepareMotion(clip.captionPlan.motion, start, end, plan);
      if (prep.elements.length) {
        motionLayerPath = path.join(os.tmpdir(), `ressoa-motion-${clip.id}-${Date.now()}.mov`);
        await remotionMotion.renderMotionLayer(motionLayerPath, prep);
      }
    }

    if (needMatte) {
      // COMPOSIÇÃO EM CAMADAS: base + emphasis-atrás + legenda + pessoa (matte RVM) + emphasis-frente.
      const tb = await buildComposite({
        videoPath: video.videoPath,
        plan,
        layoutFilter,
        start,
        dur,
        segments,
        words,
        captionPlan: clip.captionPlan,
        caption: clip.caption || clip.title,
        behindItems,
        frontItems,
        textBehind: plan.textBehindSubject,
        motionPath: motionLayerPath,
      });
      tbsDir = tb.dir;
      finalCwd = tb.cwd;
      finalArgs = ['-y', ...tb.inputs, '-filter_complex', tb.filter, '-map', '[vout]', '-map', '0:a?',
        ...(af ? ['-af', af] : []), ...encodeArgs(outPath)];
    } else {
      // Render de UMA passada. -sws_flags lanczos: escala mais nítida ao redimensionar p/ 9:16.
      const args = ['-y', '-sws_flags', 'lanczos', '-ss', String(start), '-t', String(dur), '-i', video.videoPath];
      // As palavras-destaque da FRENTE são queimadas via libass (ass=) junto com a legenda.
      let feName = null;
      if (frontItems.length) {
        const { content, hasEvents } = ass.buildEmphasisAss(frontItems, plan, start, end, { behind: false });
        if (hasEvents) feName = content; // conteúdo; o arquivo é escrito no cwd abaixo
      }
      let body; // rótulo do vídeo final
      if (engine === 'remotion') {
        // Camada de legenda (transparente, ProRes 4444) sobreposta ao layout (motion pro).
        const prep = remotion.prepare({
          words, segments, captionPlan: clip.captionPlan, plan,
        }, start, end);
        let graph = layoutFilter;
        let label = '[v]';
        if (prep.words.length) {
          captionLayerPath = path.join(os.tmpdir(), `ressoa-caplayer-${clip.id}-${Date.now()}.mov`);
          await remotion.renderCaptionLayer(captionLayerPath, prep);
          args.push('-i', captionLayerPath);
          graph = `${layoutFilter};[v][1:v]overlay=0:0[vcap]`;
          label = '[vcap]';
        }
        if (feName) {
          assTmp = await writeAss(feName, `${clip.id}-fe`);
          finalCwd = assTmp.dir;
          graph = `${graph};${label}ass=${assTmp.name}[vout]`;
          label = '[vout]';
        }
        args.push('-filter_complex', graph);
        body = label;
      } else {
        // libass: legenda (+ frente-emphasis) queimadas via .ass (nomes relativos com cwd).
        const { content: assContent, hasEvents } = ass.buildAss(segments, plan, start, end, clip.caption || clip.title, words, clip.captionPlan);
        let graph = layoutFilter;
        let label = '[v]';
        if (hasEvents || feName) {
          assTmp = await writeAss(assContent, clip.id);
          finalCwd = assTmp.dir;
          if (hasEvents) { graph = `${layoutFilter};[v]ass=${assTmp.name}[vcap]`; label = '[vcap]'; }
          if (feName) {
            await fsp.writeFile(path.join(assTmp.dir, 'clip-fe.ass'), feName, 'utf8');
            graph = `${graph};${label}ass=clip-fe.ass[vout]`;
            label = '[vout]';
          }
        }
        args.push('-filter_complex', graph);
        body = label;
      }

      // Motion graphics por cima (sem matte): insere o input ANTES do -filter_complex e sobrepõe.
      if (motionLayerPath) {
        const fcIdx = args.indexOf('-filter_complex');
        const mi = args.slice(0, fcIdx).filter((a) => a === '-i').length;
        args.splice(fcIdx, 0, '-i', motionLayerPath);
        const fc = args.indexOf('-filter_complex');
        args[fc + 1] = `${args[fc + 1]};${body}[${mi}:v]overlay=0:0[vmot]`;
        body = '[vmot]';
      }

      args.push('-map', body, '-map', '0:a?', ...(af ? ['-af', af] : []), ...encodeArgs(outPath));
      finalArgs = args;
    }

    await ffmpeg.runFfmpegWithProgress(finalArgs, {
      cwd: finalCwd,
      durationSeconds: dur,
      onSpawn: (proc) => { if (entry) entry.proc = proc; },
      onProgress: async (pct) => {
        try {
          await models.VideoClip.update({ renderProgress: pct }, { where: { id: clip.id } });
        } catch (_) { /* progresso é best-effort */ }
        if (onProgress) onProgress(pct);
      },
    });

    const stat = fs.statSync(outPath);
    await clip.update({
      status: 'rendered',
      filePath: outPath,
      fileSizeBytes: stat.size,
      renderProgress: 100,
      errorMessage: null,
    });
    return clip;
  } catch (err) {
    await clipStorage.removeClipFile(outPath).catch(() => {});
    // Se foi CANCELADO, o cancelRender já reverteu o status para 'approved' — não marca 'failed'.
    if (entry && entry.cancelled) return clip;
    await clip.update({ status: 'failed', renderProgress: 0, errorMessage: err.message }).catch(() => {});
    throw err;
  } finally {
    if (assTmp) await fsp.rm(assTmp.dir, { recursive: true, force: true }).catch(() => {});
    if (captionLayerPath) await fsp.rm(captionLayerPath, { force: true }).catch(() => {});
    if (motionLayerPath) await fsp.rm(motionLayerPath, { force: true }).catch(() => {});
    if (tbsDir) await fsp.rm(tbsDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Processa a fila: um render por vez.
async function drain() {
  if (active || !queue.length) return;
  const job = queue.shift();
  const entry = { proc: null, cancelled: false };
  active = { clipId: job.clipId, entry };
  try {
    await renderClip(job.models, job.schema, job.clipId, { entry });
  } catch (err) {
    console.error(`[render] falha no recorte ${job.clipId}: ${err.message}`);
  } finally {
    active = null;
    setImmediate(drain);
  }
}

// Enfileira um render (valida + marca 'rendering' já, para a UI). Roda em background.
async function requestRender(models, schema, clipId) {
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  if (clip.status === 'rendering') throw new Error('Este recorte já está na fila de render.');
  if (!REQUESTABLE.includes(clip.status)) {
    throw new Error(`Aprove o recorte antes de renderizar (status atual: ${clip.status}).`);
  }
  await clip.update({ status: 'rendering', renderProgress: 0, errorMessage: null });
  queue.push({ models, schema, clipId });
  setImmediate(drain);
  return clip;
}

// Cancela um render (ativo ou na fila) e volta o recorte para 'approved' (para ajustar).
async function cancelRender(models, clipId) {
  const qi = queue.findIndex((j) => j.clipId === clipId);
  if (qi >= 0) queue.splice(qi, 1);
  if (active && active.clipId === clipId) {
    active.entry.cancelled = true;
    try { if (active.entry.proc) active.entry.proc.kill('SIGKILL'); } catch (_) { /* já morto */ }
  }
  const clip = await models.VideoClip.findByPk(clipId);
  if (!clip) throw new Error('Recorte não encontrado');
  if (clip.status === 'rendering') {
    await clip.update({ status: 'approved', renderProgress: 0, errorMessage: null });
  }
  return clip;
}

// Reseta recortes travados em 'rendering' (restart do servidor) para 'approved', em
// todos os contratos ativos. Chamado no boot — a fila em memória não sobrevive ao restart.
async function recoverStaleRenders() {
  if (!control || !control.Tenant) return 0;
  const tenants = await control.Tenant.findAll({ where: { status: 'active' } });
  let total = 0;
  for (const tenant of tenants) {
    const models = tenantModels(tenant.schemaName);
    // eslint-disable-next-line no-await-in-loop
    const [count] = await models.VideoClip.update(
      { status: 'approved', renderProgress: 0, errorMessage: 'Render reiniciado após restart do servidor' },
      { where: { status: 'rendering' } },
    );
    total += count;
  }
  if (total > 0) console.log(`[render] ${total} recorte(s) travado(s) em 'rendering' resetado(s) para 'approved' após restart`);
  return total;
}

module.exports = {
  renderClip, requestRender, cancelRender, recoverStaleRenders, RENDERABLE,
};
