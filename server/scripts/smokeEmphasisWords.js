/* Smoke test das PALAVRAS DE DESTAQUE (Fase 20) + texto atrás do sujeito. Valida a CADEIA
 * ROBUSTA usada no render/preview: texto QUEIMADO (libass ass=) sobre frames opacos e a pessoa
 * recomposta por cima via matte de LUMINÂNCIA + alphamerge (alfa in-graph). Sem depender de
 * alfa de ProRes no overlay (não confiável em alguns builds). Roda ffmpeg de verdade e salva
 * um PNG para inspeção.
 *
 * Uso: node server/scripts/smokeEmphasisWords.js [pngDestDir]
 */
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const ffmpeg = require('../services/ffmpegService');
const ass = require('../services/videoAssService');

const W = 1080;
const H = 1920;
const DUR = 2;

async function main() {
  const destDir = process.argv[2] || os.tmpdir();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'smoke-emph-'));
  const base = path.join(dir, 'base.mp4');
  const matte = path.join(dir, 'matte.mp4');
  const outPng = path.join(dir, 'out.png');

  // base: fundo cinza-escuro com "pessoa" = barra vertical central (simula o sujeito).
  await ffmpeg.runFfmpeg(['-y', '-f', 'lavfi', '-i', `color=c=0x222831:s=${W}x${H}:r=30:d=${DUR}`,
    '-vf', `drawbox=x=${W / 2 - 180}:y=0:w=360:h=${H}:color=0x00ADB5@1.0:t=fill`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', base]);
  // matte de luminância: branco na barra (pessoa), preto no resto.
  await ffmpeg.runFfmpeg(['-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=${DUR}`,
    '-vf', `drawbox=x=${W / 2 - 180}:y=0:w=360:h=${H}:color=white@1.0:t=fill,format=yuv420p`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', matte]);

  const behind = [{
    text: 'ATRÁS', start: 0, end: DUR, x: 0.5, y: 0.5, scale: 2.8, color: '#FFE14D', animation: 'nenhuma', behind: true,
  }];
  const front = [{
    text: 'FRENTE', start: 0, end: DUR, x: 0.5, y: 0.32, scale: 2.0, color: '#00E5FF', animation: 'nenhuma', behind: false,
  }];
  const be = ass.buildEmphasisAss(behind, null, 0, DUR, { behind: true });
  const fe = ass.buildEmphasisAss(front, null, 0, DUR, { behind: false });
  if (!be.hasEvents || !fe.hasEvents) throw new Error('esperava eventos em ambas as camadas');
  await fsp.writeFile(path.join(dir, 'be.ass'), be.content, 'utf8');
  await fsp.writeFile(path.join(dir, 'fe.ass'), fe.content, 'utf8');

  // cadeia robusta: base -> queima ATRÁS -> pessoa(alphamerge base+matte) por cima -> queima FRENTE.
  const parts = [
    '[0:v]ass=be.ass[bt]', // texto atrás queimado na base
    '[1:v]format=gray,format=yuv420p[mk]', // matte -> cinza
    '[0:v][mk]alphamerge[person]', // pessoa com alfa in-graph
    '[bt][person]overlay=0:0[pp]', // pessoa por cima do texto atrás
    '[pp]ass=fe.ass[v]', // texto frente por cima de tudo
  ].join(';');
  await ffmpeg.runFfmpeg(['-y', '-i', base, '-i', matte, '-filter_complex', parts, '-map', '[v]', '-ss', '1', '-frames:v', '1', outPng], { cwd: dir });

  const finalPng = path.join(destDir, 'smoke_emphasis.png');
  await fsp.copyFile(outPng, finalPng);
  console.log('OK: cadeia robusta compôs sem erro.');
  console.log('- "ATRÁS" (amarelo) deve ficar OCLUÍDO pela barra da pessoa no centro; pontas visíveis.');
  console.log('- "FRENTE" (ciano) deve aparecer POR CIMA de tudo, inclusive da barra.');
  console.log('PNG:', finalPng);
  await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
}

main().catch((e) => { console.error('SMOKE FALHOU:', e.message); process.exit(1); });
