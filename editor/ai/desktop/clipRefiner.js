// Ressoa Desktop: 3ª passada do método corte-viral (clip-builder).
// Para CADA corte já escolhido, a IA vê só as palavras com tempo ao redor dos trechos e acerta a
// entrada e a saída palavra a palavra: começa na 1ª palavra da ideia, termina na última que a
// completa, e pode partir um trecho para tirar repetição/enchimento. Barato: só a janela do corte.
// Se a IA errar (tempo fora da janela, soma fora de 35–60 s), o corte fica como estava.

const { CUT_MIN_SECONDS, CUT_MAX_SECONDS } = require('./videoTypes');
const { ROLES, normalizeRole } = require('./cutMontage');

const MAX_TOKENS = 2048;
/** Palavras de folga antes e depois de cada trecho (segundos). */
const WINDOW_PAD_SECONDS = 12;
const WORDS_PER_LINE = 12;
/** Tolerância para casar o tempo devolvido com o início de uma palavra (a IA às vezes arredonda). */
const MATCH_SECONDS = 0.6;
const MIN_PIECE_SECONDS = 3;
const MIN_EDGE_PIECE_SECONDS = 1.5;
const DURATION_TOLERANCE = 2;
const CONCURRENCY = 3;

const TOOL = {
  name: 'ajustar_corte',
  description: 'Devolve os trechos do corte com entrada e saída exatas, palavra a palavra.',
  input_schema: {
    type: 'object',
    properties: {
      segments: {
        type: 'array',
        description: 'Trechos na ordem em que tocam.',
        items: {
          type: 'object',
          properties: {
            start: { type: 'number', description: 'Tempo da PRIMEIRA palavra do trecho (como aparece em tempo|palavra).' },
            end_word: { type: 'number', description: 'Tempo da ÚLTIMA palavra do trecho (como aparece em tempo|palavra).' },
            role: { type: 'string', enum: [...ROLES] },
          },
          required: ['start', 'end_word', 'role'],
        },
      },
      note: { type: 'string', description: 'O que foi ajustado, em uma frase.' },
    },
    required: ['segments'],
  },
};

const SYSTEM = `Você é o Clip Builder do método corte-viral. Recebe UM corte já escolhido (gancho, desenvolvimento,
fechamento e os trechos atuais) e as palavras com tempo ao redor de cada trecho, no formato tempo|palavra.
O sinal ‖ depois de uma palavra é uma PAUSA REAL medida no áudio: é ali que a fala respira e a emenda
não corta ninguém no meio. Todo trecho COMEÇA logo depois de um ‖ (ou de um ponto final) e TERMINA numa
palavra seguida de ‖ (ou de ponto final). Emendar fora de uma pausa corta a fala no ar e perde o sentido.
Ajuste os trechos para virar uma timeline publicável:
- INÍCIO de cada trecho: na primeira palavra da ideia. Nunca no meio de uma frase. Pule gagueira, repetição
  e muleta inicial sem função ("é…", "então…", "bom…", "e aí…").
- FIM de cada trecho: na última palavra que completa a ideia. Nunca deixe a frase pendurada. O último trecho
  termina depois do fechamento (payoff), não antes.
- O PRIMEIRO trecho é o gancho (role "gancho"): a frase mais forte, que prende sem contexto.
- Pode encurtar um trecho, ou partir um trecho em dois para tirar repetição, desvio ou enchimento do meio.
- Tire fala dirigida à equipe técnica ou ao público presente que não faz sentido no feed ("põe a imagem",
  "solta o vídeo", "busca aí", "levanta a mão", "fala amém").
- Não use palavras fora das janelas, não mude a ordem dos trechos, não tire negação nem ressalva,
  não faça a pessoa parecer dizer o que não disse.
- A soma dos trechos fica entre ${CUT_MIN_SECONDS} e ${CUT_MAX_SECONDS} segundos.
Use os tempos EXATAMENTE como aparecem antes da barra.

RESPOSTA: só um objeto json válido (sem markdown):
{"segments":[{"start":number,"end_word":number,"role":string}],"note":string}`;

const fmt = (n) => Number(n).toFixed(2);

/** Palavras que nunca fecham uma frase: trecho que termina nelas fica pendurado ("…desistir mas"). */
const DANGLING = new Set(['mas', 'e', 'se', 'que', 'porque', 'então', 'entao', 'quando', 'como', 'ou', 'nem', 'pois',
  'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'pra', 'para', 'com', 'por', 'pelo', 'pela', 'ao', 'à']);
const bare = (w) => String(w.word).trim().toLowerCase().replace(/[^\p{L}]/gu, '');

const SENTENCE_END = /[.!?…]["')\]]*$/;
/** Depois desta palavra a fala respira (pausa real no áudio) ou a frase acaba: lugar de emenda. */
const isBreak = (w) => Boolean(w && (w.pause || SENTENCE_END.test(String(w.word).trim())));
/** Lugar bom para TERMINAR um trecho: pausa/ponto e a palavra não deixa a frase pendurada. */
const goodEnd = (w) => isBreak(w) && !DANGLING.has(bare(w));
/** Quanto a borda pode andar atrás de uma pausa real (segundos). */
const START_BACK_SECONDS = 3;
const START_FORWARD_SECONDS = 2;
const END_FORWARD_SECONDS = 3;
const END_BACK_SECONDS = 4;

function indexAt(words, t, key) {
  let best = -1;
  let diff = Infinity;
  for (let i = 0; i < words.length; i += 1) {
    const d = Math.abs(words[i][key] - t);
    if (d < diff) { diff = d; best = i; }
    if (words[i].start > t + 1) break;
  }
  return best;
}

/**
 * Com as pausas reais (`pause` nas palavras): o trecho começa logo depois de uma pausa/ponto e
 * termina numa palavra seguida de pausa/ponto que não deixa a frase pendurada. Prefere completar a
 * frase (o fim anda para frente) a cortá-la; o começo volta até o início da frase.
 */
function alignToPauses(piece, words, { floor = -Infinity, ceil = Infinity } = {}) {
  let i = indexAt(words, piece.start, 'start');
  let j = indexAt(words, piece.end, 'end');
  if (i < 0 || j < i) return piece;
  // Nunca invade outro trecho do mesmo corte (floor/ceil = vizinhos no vídeo).
  const fits = (k) => words[k].start >= floor - 0.001 && words[k].end <= ceil + 0.001;
  if (i > 0 && !isBreak(words[i - 1])) {
    let found = -1;
    for (let k = i - 1; k >= 0 && fits(k) && words[i].start - words[k].start <= START_BACK_SECONDS; k -= 1) {
      if (k === 0 || isBreak(words[k - 1])) { found = k; break; }
    }
    if (found < 0) {
      for (let k = i + 1; k <= j && words[k].start - words[i].start <= START_FORWARD_SECONDS; k += 1) {
        if (isBreak(words[k - 1])) { found = k; break; }
      }
    }
    if (found >= 0) i = found;
  }
  if (!goodEnd(words[j])) {
    let found = -1;
    for (let k = j + 1; k < words.length && fits(k) && words[k].end - words[j].end <= END_FORWARD_SECONDS; k += 1) {
      if (goodEnd(words[k])) { found = k; break; }
    }
    if (found < 0) {
      for (let k = j - 1; k > i && words[j].end - words[k].end <= END_BACK_SECONDS; k -= 1) {
        if (goodEnd(words[k])) { found = k; break; }
      }
    }
    if (found >= 0) j = found;
  }
  return j >= i ? { ...piece, start: words[i].start, end: words[j].end } : piece;
}

/** Tira do fim do trecho as palavras penduradas (sem pontuação final), sem encurtar demais. */
function dropDanglingEnd(piece, words) {
  const inside = words.filter((w) => w.start >= piece.start - 0.001 && w.end <= piece.end + 0.001);
  let k = inside.length - 1;
  while (k > 0 && DANGLING.has(bare(inside[k])) && !/[.!?…]$/.test(String(inside[k].word).trim())
    && inside[k - 1].end - piece.start >= MIN_EDGE_PIECE_SECONDS) k -= 1;
  return k >= 0 && k < inside.length - 1 ? { ...piece, end: inside[k].end } : piece;
}

/** Janelas (trecho ± folga), juntando as que se encostam. */
function wordWindows(pieces, pad = WINDOW_PAD_SECONDS) {
  const sorted = pieces.map((p) => ({ start: Math.max(0, p.start - pad), end: p.end + pad })).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) merged[merged.length - 1] = { ...last, end: Math.max(last.end, w.end) };
    else merged.push(w);
  }
  return merged;
}

const insideAny = (t, windows) => windows.some((w) => t >= w.start - 0.01 && t <= w.end + 0.01);

/** Texto das janelas para a IA: linhas de "tempo|palavra". */
function windowText(windows, words) {
  return windows.map((w, i) => {
    const inside = words.filter((x) => x.start >= w.start && x.start <= w.end);
    const lines = [];
    for (let k = 0; k < inside.length; k += WORDS_PER_LINE) {
      lines.push(inside.slice(k, k + WORDS_PER_LINE).map((x) => `${fmt(x.start)}|${String(x.word).trim()}${x.pause ? ' ‖' : ''}`).join(' '));
    }
    return `--- janela ${i + 1} (${fmt(w.start)}–${fmt(w.end)})\n${lines.join('\n')}`;
  }).join('\n');
}

/** Palavra cujo início é o mais perto de t (dentro da tolerância). */
function nearestWord(words, t) {
  if (!Number.isFinite(t) || !words.length) return null;
  let lo = 0;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start < t) lo = mid + 1;
    else hi = mid;
  }
  const near = [words[lo - 1], words[lo]].filter(Boolean);
  // Tempo dentro de uma palavra (a IA deu o meio ou o fim dela) também vale.
  const containing = near.find((w) => t >= w.start && t <= w.end);
  if (containing) return containing;
  const best = near.sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0];
  return best && Math.abs(best.start - t) <= MATCH_SECONDS ? best : null;
}

/**
 * Converte a resposta da IA em trechos reais (início/fim de palavra) e confere tudo.
 * @returns {{ pieces: {start:number,end:number,role:string|null}[] } | { error: string }}
 */
function resolvePieces(raw, words, windows) {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: 'sem trechos' };
  const hasPauses = words.some((w) => w.pause);
  const resolved = [];
  for (const p of list) {
    const first = nearestWord(words, Number(p && p.start));
    const last = nearestWord(words, Number(p && p.end_word));
    if (!first || !last || last.start < first.start) return { error: 'tempo que não é de uma palavra' };
    if (!insideAny(first.start, windows) || !insideAny(last.start, windows)) return { error: 'palavra fora das janelas' };
    resolved.push({ start: first.start, end: last.end, role: normalizeRole(p.role) });
  }
  if (hasPauses) {
    // Alinha cada trecho às pausas sem passar dos vizinhos no vídeo (trechos de lugares próximos).
    const aligned = resolved.map((r) => {
      const floor = Math.max(-Infinity, ...resolved.filter((o) => o !== r && o.end <= r.start + 0.001).map((o) => o.end));
      const ceil = Math.min(Infinity, ...resolved.filter((o) => o !== r && o.start >= r.end - 0.001).map((o) => o.start));
      return alignToPauses(r, words, { floor, ceil });
    });
    resolved.splice(0, resolved.length, ...aligned);
  } else {
    resolved.splice(0, resolved.length, ...resolved.map((r) => dropDanglingEnd(r, words)));
  }
  if (resolved.some((r, i) => resolved.slice(0, i).some((o) => Math.max(o.start, r.start) < Math.min(o.end, r.end) - 0.05))) {
    return { error: 'trechos se sobrepõem' };
  }
  const len = (r) => r.end - r.start;
  const kept = resolved.filter((r, i) => i === 0 || i === resolved.length - 1 || len(r) >= MIN_PIECE_SECONDS);
  if (kept.some((r) => len(r) < MIN_EDGE_PIECE_SECONDS)) return { error: 'trecho curto demais' };
  // A IA erra a conta: passou de 60 s, o servidor tira palavras do fim do trecho do meio mais longo.
  const pieces = trimWordsToMax(kept, words, hasPauses);
  if (!pieces) return { error: `passa de ${CUT_MAX_SECONDS} s sem trecho do meio para encurtar` };
  const total = pieces.reduce((s, r) => s + len(r), 0);
  if (total < CUT_MIN_SECONDS - DURATION_TOLERANCE || total > CUT_MAX_SECONDS + 0.5) {
    return { error: `soma ${total.toFixed(1)} s fora de ${CUT_MIN_SECONDS}–${CUT_MAX_SECONDS}` };
  }
  return { pieces };
}

/**
 * Passou de 60 s: encurta, palavra a palavra, o fim do trecho mais longo que não é o fechamento
 * (o último). Trecho do meio que fica curto demais sai. null = não dá sem mexer no fechamento.
 */
function trimWordsToMax(pieces, words, atPausesOnly = false) {
  let current = pieces.map((p) => ({ ...p }));
  const total = () => current.reduce((s, p) => s + p.end - p.start, 0);
  while (total() > CUT_MAX_SECONDS + 0.001) {
    const candidates = current
      .map((p, i) => ({ p, i }))
      .filter(({ i }) => i < current.length - 1)
      .sort((a, b) => (b.p.end - b.p.start) - (a.p.end - a.p.start));
    if (!candidates.length) return null;
    const { p, i } = candidates[0];
    const excess = total() - CUT_MAX_SECONDS;
    // Última palavra que termina até (fim - excesso), dentro do trecho.
    const target = p.end - excess;
    // Com pausas medidas, só corta onde a fala respira (nunca no meio da frase).
    const inside = words.filter((w) => w.start >= p.start && w.end <= target + 0.001 && (!atPausesOnly || goodEnd(w)));
    const newEnd = inside.length ? inside[inside.length - 1].end : p.start;
    if (newEnd - p.start < MIN_PIECE_SECONDS) current = current.filter((_, k) => k !== i);
    else current = current.map((q, k) => (k === i ? { ...q, end: newEnd } : q));
  }
  return current;
}

const round3 = (n) => Math.round(n * 1000) / 1000;

function clipPrompt(clip, windows, words) {
  const current = clip.segments.map((s, i) => `${i + 1}. ${s.role || 'trecho'}: ${fmt(s.startSeconds)}–${fmt(s.endSeconds)} (${(s.endSeconds - s.startSeconds).toFixed(1)} s)`).join('\n');
  const total = clip.segments.reduce((sum, s) => sum + s.endSeconds - s.startSeconds, 0);
  const goal = total > CUT_MAX_SECONDS
    ? `Os trechos atuais somam ${total.toFixed(1)} s: REDUZA para no máximo ${CUT_MAX_SECONDS} s, tirando o que menos importa (repetição, explicação longa, desvio), sem perder gancho nem fechamento.`
    : `Os trechos atuais somam ${total.toFixed(1)} s (alvo: ${CUT_MIN_SECONDS}–${CUT_MAX_SECONDS} s).`;
  return `Corte: ${clip.title || '(sem título)'}
${clip.reason || ''}
Gancho literal: "${clip.caption || ''}"

Trechos atuais (ordem em que tocam):
${current}
${goal}

Palavras com tempo:
${windowText(windows, words)}`;
}

/**
 * Refina UM corte. Qualquer falha devolve o corte como estava (nunca piora).
 * @param {{ generateJson: Function }} llm
 */
async function refineClip(llm, clip, words, { providers } = {}) {
  const pieces = (clip.segments || []).map((s) => ({ start: s.startSeconds, end: s.endSeconds }));
  if (!pieces.length || !words.length) return clip;
  const windows = wordWindows(pieces);
  try {
    const { parsed } = await llm.generateJson({
      system: SYSTEM, user: clipPrompt(clip, windows, words), tool: TOOL, maxTokens: MAX_TOKENS, providers,
    });
    const result = resolvePieces(parsed && parsed.segments, words, windows);
    if (result.error) {
      console.warn(`[corte-viral] ajuste de "${clip.title}" descartado: ${result.error}`);
      return clip;
    }
    const segments = result.pieces.map((p) => ({ startSeconds: round3(p.start), endSeconds: round3(p.end), role: p.role }));
    return {
      ...clip,
      segments,
      startSeconds: Math.min(...segments.map((s) => s.startSeconds)),
      endSeconds: Math.max(...segments.map((s) => s.endSeconds)),
      refined: true,
    };
  } catch (err) {
    console.warn(`[corte-viral] ajuste de "${clip.title}" falhou: ${err.message}`);
    return clip;
  }
}

/** Refina todos os cortes, poucos de cada vez. */
async function refineClips(llm, clips, words, opts = {}) {
  const sorted = [...words].filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end)).sort((a, b) => a.start - b.start);
  const out = new Array(clips.length);
  let next = 0;
  async function worker() {
    while (next < clips.length) {
      const i = next;
      next += 1;
      // eslint-disable-next-line no-await-in-loop
      out[i] = await refineClip(llm, clips[i], sorted, opts);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, clips.length) }, worker));
  return out;
}

module.exports = { refineClip, refineClips, resolvePieces, trimWordsToMax, dropDanglingEnd, alignToPauses, wordWindows, windowText, TOOL };
