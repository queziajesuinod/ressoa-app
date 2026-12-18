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
const MAX_WORDS = 100000;
const MAX_WORD_TEXT = 60;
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

/** Trechos de um corte (montado ou contínuo), em segundos do vídeo. */
function clipPieces(clip) {
  const pieces = Array.isArray(clip.segments) && clip.segments.length
    ? clip.segments.map((p) => ({ start: Number(p.startSeconds), end: Number(p.endSeconds) }))
    : [{ start: Number(clip.startSeconds), end: Number(clip.endSeconds) }];
  return pieces.filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.end > p.start);
}

/** Fração do corte (somando todos os trechos) coberta por música/avisos. */
function piecesMusicShare(pieces, ranges) {
  const length = pieces.reduce((sum, p) => sum + (p.end - p.start), 0);
  if (length <= 0) return 0;
  return pieces.reduce((sum, p) => sum + musicShare(p, ranges) * (p.end - p.start), 0) / length;
}

/** Corte contínuo passa de 60 s: corta no limite. Montagem já vem conferida pelo seletor. */
function capClip(clip) {
  if (Array.isArray(clip.segments) && clip.segments.length > 1) return clip;
  const endSeconds = Math.min(Number(clip.endSeconds), Number(clip.startSeconds) + CUT_MAX_SECONDS);
  const segments = Array.isArray(clip.segments) && clip.segments.length
    ? [{ ...clip.segments[0], endSeconds: Math.min(Number(clip.segments[0].endSeconds), endSeconds) }]
    : clip.segments;
  return { ...clip, endSeconds, ...(segments ? { segments } : {}) };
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

/** Palavras com tempo (3ª passada: entrada/saída exatas). Opcional; inválidas são descartadas. */
function sanitizeWords(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new AiInputError('Lista de palavras inválida.');
  if (input.length > MAX_WORDS) throw new AiInputError('Transcrição longa demais para analisar de uma vez.');
  return input
    .map((w) => ({
      word: typeof (w && w.word) === 'string' ? w.word.slice(0, MAX_WORD_TEXT) : '',
      start: Number(w && w.start),
      end: Number(w && w.end),
      // Pausa real medida no áudio depois da palavra (onde a emenda pode cair).
      ...(w && w.pause === true ? { pause: true } : {}),
    }))
    .filter((w) => w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end) && w.start >= 0 && w.end >= w.start);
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
    const segments = Array.isArray(e.segments)
      ? e.segments.slice(0, 10)
        .map((p) => ({ start: Number(p && p.start), end: Number(p && p.end) }))
        .filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.start >= 0 && p.end > p.start)
      : [];
    return { start, end, title: text(e.title, 200), hook: text(e.hook, 300), ...(segments.length ? { segments } : {}) };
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
  directPieces = null, studyEdit = null, captionMoments = null,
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

  async function suggest({ auth, segments, words, title, durationSeconds, videoType, count, existing }) {
    let opts;
    try {
      opts = suggestionOptions(videoType, count);
    } catch (err) {
      throw new AiInputError(err.message);
    }
    const clean = sanitizeSegments(segments);
    const already = sanitizeExisting(existing);
    const timedWords = sanitizeWords(words);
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
          suggestClips(forAi, { ...opts, title: safeTitle, durationSeconds: duration, existing: already, words: timedWords }),
          informativeRanges(forAi),
        ]);
        const kept = clips
          .map(capClip)
          .filter((c) => piecesMusicShare(clipPieces(c), music) <= MAX_MUSIC_SHARE)
          .filter((c) => piecesMusicShare(clipPieces(c), excluded) <= MAX_MUSIC_SHARE);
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

  /** Fase 8: a IA escolhe as animações da biblioteca da pessoa para um corte. Uso = nº de palavras. */
  async function direct({ auth, words, brief, density, max, pieces }) {
    if (!directPieces) throw new AiInputError('A direção de animações não está disponível neste servidor.');
    const count = Array.isArray(words) ? words.length : 0;
    return track(
      auth,
      (r) => ({ action: 'direct_pieces', provider: r ? r.provider : null, units: count, unit: 'words' }),
      () => directPieces({ words, brief, density, max, pieces }),
    );
  }

  /** A IA escolhe os trechos do corte que recebem a legenda especial. Uso = nº de palavras. */
  async function moments({ auth, words, max, style }) {
    if (!captionMoments) throw new AiInputError('A escolha de trechos da legenda não está disponível neste servidor.');
    const count = Array.isArray(words) ? words.length : 0;
    return track(
      auth,
      (r) => ({ action: 'caption_moments', provider: r ? r.provider : null, units: count, unit: 'words' }),
      () => captionMoments({ words, max, style }),
    );
  }

  /** A IA estuda vídeos de referência de EDIÇÃO e devolve um modelo (recorte + legenda). Uso = nº de imagens. */
  async function studyEditModel({ auth, images, videos, timeline, notes, fonts }) {
    if (!studyEdit) throw new AiInputError('O estudo de edição não está disponível neste servidor.');
    const count = Array.isArray(images) ? images.length : 0;
    return track(
      auth,
      (r) => ({ action: 'study_edit', provider: r ? r.provider : null, units: count, unit: 'images' }),
      () => studyEdit({ images, videos, timeline, notes, fonts }),
    );
  }

  return Object.freeze({ transcribeAudio, suggest, study, direct, studyEdit: studyEditModel, moments });
}

module.exports = {
  createDesktopAiService, AiInputError, sanitizeSegments, sanitizeExisting, sanitizeWords, isMusicSegment, musicShare, clipPieces,
};
