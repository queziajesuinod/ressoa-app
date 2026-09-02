const llmJson = require('./llmJsonService');
const motion = require('./motionGraphicsService');

// ───────────────────── Cards de versículo automáticos (Fase 23) ─────────────────────
// Detecta REFERÊNCIAS BÍBLICAS realmente ditas na fala do recorte (ex.: "João 3 versículo 16",
// "no salmo 23") e cria elementos de MOTION do tipo `verseCard` (referência + texto do versículo),
// sincronizados com o momento em que são citadas. Mescla com o motion já existente do recorte.

const TOOL = {
  name: 'salvar_versiculos',
  description: 'Extrai as referências bíblicas realmente citadas na fala e o texto do versículo.',
  input_schema: {
    type: 'object',
    properties: {
      verses: {
        type: 'array',
        description: 'Só as referências REALMENTE ditas. Vazio se não houver nenhuma.',
        items: {
          type: 'object',
          properties: {
            reference: { type: 'string', description: 'Referência normalizada "Livro Cap:Vers" (ex.: "João 3:16", "Salmos 23:1", "1 Coríntios 13:4").' },
            verse: { type: 'string', description: 'O TEXTO do versículo em português (tradução amplamente conhecida — ARA/NVI). Fiel; não inventar.' },
            atSeconds: { type: 'number', description: 'Segundo ABSOLUTO em que a referência começa a ser dita.' },
          },
          required: ['reference', 'verse', 'atSeconds'],
        },
      },
    },
    required: ['verses'],
  },
};

function buildSystem() {
  return `Você identifica REFERÊNCIAS BÍBLICAS realmente ditas numa fala (ex.: "João capítulo 3 versículo 16", "no salmo 23", "primeira aos Coríntios 13") e devolve a referência normalizada + o TEXTO do versículo em português (tradução comum, ex.: ARA/NVI).

REGRAS:
- Só inclua referências que a pessoa REALMENTE cita no trecho. Se não houver nenhuma, devolva lista vazia.
- NÃO invente versículos: use a redação amplamente conhecida daquele versículo. Se não tiver certeza do texto exato, prefira omitir a incluir algo errado.
- "atSeconds": o segundo em que a referência é mencionada.

Responda APENAS com JSON: {"verses":[{"reference","verse","atSeconds"}]}`;
}

function buildUser(segments, { title, clipStart, clipEnd }) {
  const lines = segments.map((s) => `[${Number(s.start).toFixed(1)}s] ${String(s.text || '').trim()}`);
  return `Recorte: ${title || '(sem título)'} — de ${clipStart.toFixed(1)}s a ${clipEnd.toFixed(1)}s.\n\nFalas:\n${lines.join('\n')}`;
}

async function generateVerseCards(models, clipId) {
  const clip = await models.VideoClip.findByPk(clipId, {
    include: [{ model: models.YoutubeVideo, as: 'video' }],
  });
  if (!clip) throw new Error('Recorte não encontrado');
  const transcript = await models.VideoTranscript.findOne({ where: { youtubeVideoId: clip.youtubeVideoId } });
  const clipStart = Number(clip.startSeconds) || 0;
  const clipEnd = Number(clip.endSeconds) || (clipStart + 1);
  const allSegs = transcript && Array.isArray(transcript.segments) ? transcript.segments : [];
  const segments = allSegs.filter((s) => Number(s.end) > clipStart && Number(s.start) < clipEnd);
  if (!segments.length) throw new Error('Recorte sem falas com marcação de tempo. Rode a transcrição antes.');

  const { parsed, provider } = await llmJson.generateJson({
    system: buildSystem(),
    user: buildUser(segments, { title: clip.title || (clip.video && clip.video.title), clipStart, clipEnd }),
    tool: TOOL,
    maxTokens: 1536,
  });
  const verses = Array.isArray(parsed.verses) ? parsed.verses : [];
  if (!verses.length) throw new Error('Nenhuma referência bíblica detectada neste trecho.');

  const clampT = (v) => Math.min(clipEnd, Math.max(clipStart, Number(v) || clipStart));
  const items = verses
    .filter((v) => v && v.verse && v.reference)
    .map((v) => {
      const at = clampT(v.atSeconds);
      return {
        type: 'verseCard',
        start: at,
        end: Math.min(clipEnd, at + 4.5),
        reference: v.reference,
        text: v.verse,
        bgStyle: 'glass',
        anim: 'fade',
      };
    });
  if (!items.length) throw new Error('Nenhuma referência bíblica válida.');

  // Mescla com o motion existente (não apaga); dedup por referência já presente.
  const existing = (clip.captionPlan && Array.isArray(clip.captionPlan.motion)) ? clip.captionPlan.motion : [];
  const seen = new Set(existing.filter((e) => e.type === 'verseCard').map((e) => String(e.reference || '').toLowerCase()));
  const fresh = items.filter((it) => {
    const k = String(it.reference || '').toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!fresh.length) throw new Error('Esses versículos já estão no recorte.');

  const color = (clip.captionPlan && clip.captionPlan.motionColor) || undefined;
  const result = await motion.setMotion(models, clipId, [...existing, ...fresh], color);
  return { added: fresh.length, elements: result.elements, provider };
}

module.exports = { generateVerseCards };
