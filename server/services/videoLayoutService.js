const style = require('./videoClipStyleService');

// Monta o filtergraph FFmpeg que compõe o frame/vídeo-fonte no canvas vertical 9:16
// (1080x1920) conforme o layout do plano de estilo. SEM texto: a legenda é sobreposta
// como HTML na prévia (Fase 10) e queimada com libass no render (Fase 11). Este serviço
// é o coração do enquadramento e é reaproveitado pelo render.

const OUT_W = 1080;
const OUT_H = 1920;

function hexToFfmpeg(hex) {
  return isHexColor(hex) ? `0x${hex.replace('#', '').toUpperCase()}` : '0x000000';
}

function isHexColor(c) {
  return typeof c === 'string' && /^#?[0-9a-fA-F]{6}$/.test(c);
}

// crop=iw*w:ih*h:iw*x:ih*y a partir de frações 0..1.
function cropExpr(frac) {
  const {
    x, y, w, h,
  } = frac;
  return `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y}`;
}

// Retorna o filtergraph (string p/ -filter_complex) que leva [0:v] -> [v] em 1080x1920.
function buildLayoutFilter(rawPlan) {
  const plan = style.normalizeStyle(rawPlan);
  const bg = hexToFfmpeg(plan.caption.background.color); // fundo do canvas = cor do box (harmoniza)
  const canvas = '0x000000';

  const speaker = plan.speakerCrop || style.DEFAULT_SPEAKER_CROP;
  const slide = plan.slideCrop || style.DEFAULT_SLIDE_CROP;

  let graph;
  switch (plan.layout) {
    case 'foco-orador':
      graph = `[0:v]${cropExpr(speaker)},scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},setsar=1[v]`;
      break;

    case 'slide':
      // Slide inteiro sem cortar: encaixa o frame (ou o slideCrop) no 9:16 com tarja.
      graph = `[0:v]${cropExpr(slide)},scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=decrease,pad=${OUT_W}:${OUT_H}:(ow-iw)/2:(oh-ih)/2:color=${canvas},setsar=1[v]`;
      break;

    case 'empilhado':
    case 'dinamico': {
      // Topo 1080x1080 = slide (encaixado, com padding); base 1080x840 = orador (preenche).
      graph = [
        `[0:v]${cropExpr(slide)},scale=${OUT_W}:1080:force_original_aspect_ratio=decrease,pad=${OUT_W}:1080:(ow-iw)/2:(oh-ih)/2:color=${canvas},setsar=1[top]`,
        `[0:v]${cropExpr(speaker)},scale=${OUT_W}:840:force_original_aspect_ratio=increase,crop=${OUT_W}:840,setsar=1[bot]`,
        '[top][bot]vstack=inputs=2[v]',
      ].join(';');
      break;
    }

    case 'cheio':
    default:
      graph = `[0:v]scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},setsar=1[v]`;
      break;
  }

  return {
    filter: graph, width: OUT_W, height: OUT_H, bg,
  };
}

module.exports = {
  OUT_W,
  OUT_H,
  hexToFfmpeg,
  buildLayoutFilter,
};
