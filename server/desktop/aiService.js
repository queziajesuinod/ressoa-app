const { suggestionOptions, CUT_MAX_SECONDS } = require('./videoTypes');

// Ressoa Desktop (Fase 2b): IA usada pelo app — transcrição e sugestão de cortes.
// Independe do Express/banco: recebe as funções reais (ou falsas, nos testes).
// Cada uso é registrado (ai_usage); a cobrança de créditos entra depois, no mesmo ponto.

class AiInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiInputError';
    this.status = 400;
    this.code = 'invalid_input';
  }
}

const MAX_SEGMENTS = 20000;
const MAX_EXISTING = 300;
const MAX_SEGMENT_TEXT = 2000;
const MAX_TITLE = 300;
const MAX_DURATION_SECONDS = 6 * 60 * 60;
const LANGUAGES = new Set(['pt', 'en', 'es']);

// A transcrição (Whisper) marca canto/música assim: "♪ ... ♪", "[Música]", "(música)", "[Louvor]".
const MUSIC_MARK = /[\u266A\u266B\u{1F3B5}\u{1F3B6}]|[[(]\s*(m[uú]sica|music|louvor|canto|cantando|instrumental)\s*[\])]/iu;
// Corte que tenha mais que isto de música é descartado.
const MAX_MUSIC_SHARE = 0.2;

function isMusicSegment(segment) {
  return MUSIC_MARK.test(segment.text);
}

/** Fração do trecho [start, end] coberta por segmentos de música. */
function musicShare(clip, musicSegments) {
  const length = clip.end - clip.start;
  if (length <= 0) return 0;
  const covered = musicSegments.reduce((sum, m) => sum + Math.max(0, Math.min(clip.end, m.end) - Math.max(clip.start, m.start)), 0);
  return covered / length;
}

/** Valida e limpa os segmentos vindos do app (só start/end/text). */
function sanitizeSegments(input) {
  if (!Array.isArray(input) || !input.length) throw new AiInputError('Transcrição vazia: não há trechos para analisar.');
  if (input.length > MAX_SEGMENTS) throw new AiInputError('Transcrição longa demais para analisar de uma vez.');
  return input.map((s) => {
    const start = Number(s && s.start);
    const end = Number(s && s.end);
    const text = typeof (s && s.text) === 'string' ? s.text.slice(0, MAX_SEGMENT_TEXT) : '';
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
      throw new AiInputError('Transcrição com tempos inválidos.');
    }
    return { start, end, text };
  });
}

/**
 * Cortes já sugeridos para este vídeo ("pedir mais cortes" não pode repeti-los).
 * @returns {{ start: number, end: number, title: string, hook: string }[]}
 */
function sanitizeExisting(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new AiInputError('Lista de cortes já sugeridos inválida.');
  if (input.length > MAX_EXISTING) throw new AiInputError('Cortes já sugeridos demais para este vídeo.');
  return input.map((e) => {
    const start = Number(e && e.start);
    const end = Number(e && e.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new AiInputError('Corte já sugerido com tempos inválidos.');
    }
    const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    return { start, end, title: text(e.title, 200), hook: text(e.hook, 300) };
  });
}

/**
 * @param {{
 *   transcribe: (audioPath: string, opts: { languageHint: string }) => Promise<{ text: string, language: string|null, duration: number|null, segments: object[], words: object[] }>,
 *   suggestClips: (segments: object[], opts: object) => Promise<{ clips: object[], provider: string }>,
 *   recordUsage: (row: object) => Promise<void>,
 *   transcriptionProvider?: string,
 * }} deps
 */
function createDesktopAiService({
  transcribe, suggestClips, recordUsage, transcriptionProvider = null, detectInformative = null, studyCaptions = null,
}) {
  /** Avisos/vídeos informativos (IA de texto). Falhar aqui não impede os cortes. */
  async function informativeRanges(segments) {
    if (!detectInformative) return [];
    try {
      return await detectInformative(segments);
    } catch (err) {
      console.error('[desktop-ai] falha ao marcar informativos:', err.message);
      return [];
    }
  }

  async function track(auth, row, work) {
    try {
      const result = await work();
      await recordUsage({ accessTokenId: auth.tokenId, activationId: auth.activationId, status: 'ok', ...row(result) });
      return result;
    } catch (err) {
      await recordUsage({ accessTokenId: auth.tokenId, activationId: auth.activationId, status: 'error', ...row(null) })
        .catch((logErr) => console.error('[desktop-ai] falha ao registrar uso:', logErr.message));
      throw err;
    }
  }

  async function transcribeAudio({ auth, audioPath, languageHint }) {
    const language = LANGUAGES.has(languageHint) ? languageHint : 'pt';
    return track(
      auth,
      (r) => ({ action: 'transcribe', provider: transcriptionProvider, units: r ? Number(r.duration) || 0 : 0, unit: 'seconds' }),
      async () => {
        const r = await transcribe(audioPath, { languageHint: language });
        return {
          language: r.language || language,
          duration: Number(r.duration) || null,
          segments: Array.isArray(r.segments) ? r.segments : [],
          words: Array.isArray(r.words) ? r.words : [],
        };
      }
    );
  }

  async function suggest({ auth, segments, title, durationSeconds, videoType, count, existing }) {
    let opts;
    try {
      opts = suggestionOptions(videoType, count);
    } catch (err) {
      throw new AiInputError(err.message);
    }
    const clean = sanitizeSegments(segments);
    const already = sanitizeExisting(existing);
    const duration = Number(durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DURATION_SECONDS) {
      throw new AiInputError('Duração do vídeo inválida.');
    }
    const safeTitle = typeof title === 'string' ? title.slice(0, MAX_TITLE) : '';
    return track(
      auth,
      (r) => ({ action: 'suggest_clips', provider: r ? r.provider : null, units: clean.length, unit: 'segments' }),
      async () => {
        // Música: a IA vê só "[MÚSICA]" nesses trechos, e cortes em cima de música são descartados.
        const music = clean.filter(isMusicSegment);
        const forAi = clean.map((seg) => (isMusicSegment(seg) ? { ...seg, text: '[MÚSICA]' } : seg));
        const [{ clips, provider }, excluded] = await Promise.all([
          suggestClips(forAi, { ...opts, title: safeTitle, durationSeconds: duration, existing: already }),
          informativeRanges(forAi),
        ]);
        const kept = clips
          .map((c) => ({ ...c, endSeconds: Math.min(Number(c.endSeconds), Number(c.startSeconds) + CUT_MAX_SECONDS) }))
          .filter((c) => musicShare({ start: Number(c.startSeconds), end: Number(c.endSeconds) }, music) <= MAX_MUSIC_SHARE)
          .filter((c) => musicShare({ start: Number(c.startSeconds), end: Number(c.endSeconds) }, excluded) <= MAX_MUSIC_SHARE);
        return {
          clips: kept,
          provider,
          discardedMusic: clips.length - kept.length,
          // Avisos/vídeos informativos: o app tira esses trechos do "momento de fala".
          excluded: excluded.map((r) => ({ start: r.start, end: r.end, kind: r.kind })),
        };
      }
    );
  }

  /** Fase 5c: a IA estuda referências de legenda e devolve um modelo. Uso = nº de imagens. */
  async function study({ auth, images, notes, fonts, base }) {
    if (!studyCaptions) throw new AiInputError('O estudo de referências não está disponível neste servidor.');
    const count = Array.isArray(images) ? images.length : 0;
    return track(
      auth,
      (r) => ({ action: 'study_captions', provider: r ? r.provider : null, units: count, unit: 'images' }),
      () => studyCaptions({ images, notes, fonts, base }),
    );
  }

  return Object.freeze({ transcribeAudio, suggest, study });
}

module.exports = {
  createDesktopAiService, AiInputError, sanitizeSegments, sanitizeExisting, isMusicSegment, musicShare,
};
