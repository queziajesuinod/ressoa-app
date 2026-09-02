// Exportação de legendas SRT (Fase 16). Gera um .srt do trecho do recorte a partir dos
// segmentos (ou palavras) da transcrição, com timestamps RELATIVOS ao início do corte —
// pronto para importar em editores (Premiere, CapCut, YouTube) ou revisar.

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

// Segundos -> "HH:MM:SS,mmm" (formato SRT).
function srtTime(sec) {
  const clamped = Math.max(0, Number(sec) || 0);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const total = Math.floor(clamped);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

// Agrupa palavras em blocos curtos (para SRT a partir de word-level timestamps).
function blocksFromWords(words, { start, end, maxWords = 8 }) {
  const inWindow = words.filter((w) => Number(w.end) > start && Number(w.start) < end);
  const blocks = [];
  for (let i = 0; i < inWindow.length; i += maxWords) {
    const chunk = inWindow.slice(i, i + maxWords);
    if (!chunk.length) continue;
    blocks.push({
      start: Math.max(start, Number(chunk[0].start)),
      end: Math.min(end, Number(chunk[chunk.length - 1].end)),
      text: chunk.map((w) => String(w.word || w.text || '').trim()).join(' ').replace(/\s+/g, ' ').trim(),
    });
  }
  return blocks;
}

function blocksFromSegments(segments, { start, end }) {
  return segments
    .filter((s) => Number(s.end) > start && Number(s.start) < end)
    .map((s) => ({
      start: Math.max(start, Number(s.start)),
      end: Math.min(end, Number(s.end)),
      text: String(s.text || '').trim(),
    }))
    .filter((b) => b.text);
}

/**
 * Monta o SRT do trecho [start,end], com tempos relativos ao início do corte.
 * @param {object} transcript { segments, words }
 * @param {object} win { start, end }
 * @returns {string} conteúdo .srt (vazio se não houver nada na janela)
 */
function buildClipSrt(transcript, { start, end }) {
  const s = Number(start) || 0;
  const e = Number(end) || 0;
  const words = transcript && Array.isArray(transcript.words) ? transcript.words : [];
  const segments = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];

  let blocks = words.length ? blocksFromWords(words, { start: s, end: e }) : [];
  if (!blocks.length) blocks = blocksFromSegments(segments, { start: s, end: e });

  return blocks
    .map((b, i) => {
      const rs = srtTime(b.start - s);
      const re = srtTime(Math.max(b.end - s, b.start - s + 0.2));
      return `${i + 1}\n${rs} --> ${re}\n${b.text}\n`;
    })
    .join('\n');
}

// "HH:MM:SS.mmm" (formato WebVTT).
function vttTime(sec) {
  return srtTime(sec).replace(',', '.');
}

function usableSegments(segments) {
  return (Array.isArray(segments) ? segments : [])
    .filter((s) => String(s.text || '').trim() && Number.isFinite(Number(s.start)))
    .map((s) => ({
      start: Number(s.start),
      end: Number(s.end) > Number(s.start) ? Number(s.end) : Number(s.start) + 1,
      text: String(s.text).trim(),
    }));
}

// SRT da transcrição INTEIRA (tempos absolutos a partir de 0).
function buildSegmentsSrt(segments) {
  return usableSegments(segments)
    .map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${s.text}\n`)
    .join('\n');
}

// WebVTT da transcrição inteira.
function buildSegmentsVtt(segments) {
  const body = usableSegments(segments)
    .map((s) => `${vttTime(s.start)} --> ${vttTime(s.end)}\n${s.text}`)
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

// Texto puro: 1 fala por linha (com timecode opcional) ou o texto corrido salvo.
function buildPlainText(transcript, { withTimecode = false } = {}) {
  const segs = usableSegments(transcript && transcript.segments);
  if (segs.length) {
    return segs
      .map((s) => (withTimecode ? `[${srtTime(s.start).slice(0, 8)}] ${s.text}` : s.text))
      .join('\n');
  }
  return String((transcript && transcript.transcript) || '').trim();
}

/**
 * Exporta a transcrição inteira no formato pedido.
 * @param {object} transcript { transcript, segments }
 * @param {string} format 'srt' | 'vtt' | 'txt' | 'txt-tc'
 * @returns {{content:string, ext:string, mime:string}}
 */
function exportTranscript(transcript, format) {
  const f = String(format || 'txt').toLowerCase();
  if (f === 'srt') return { content: buildSegmentsSrt(transcript && transcript.segments), ext: 'srt', mime: 'application/x-subrip; charset=utf-8' };
  if (f === 'vtt') return { content: buildSegmentsVtt(transcript && transcript.segments), ext: 'vtt', mime: 'text/vtt; charset=utf-8' };
  if (f === 'txt-tc') return { content: buildPlainText(transcript, { withTimecode: true }), ext: 'txt', mime: 'text/plain; charset=utf-8' };
  return { content: buildPlainText(transcript), ext: 'txt', mime: 'text/plain; charset=utf-8' };
}

module.exports = {
  buildClipSrt,
  srtTime,
  buildSegmentsSrt,
  buildSegmentsVtt,
  buildPlainText,
  exportTranscript,
};
