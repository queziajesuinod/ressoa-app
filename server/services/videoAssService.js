const style = require('./videoClipStyleService');
const layout = require('./videoLayoutService');

// Gera a legenda .ass (libass) do Reels, SINCRONIZADA com a fala (portado do portal-iecg):
// usa timestamps por palavra (transcript.words) quando existem — sincronismo REAL — e senão
// estima o tempo de cada palavra pelo TAMANHO dela (não por igual). Agrupa por respiração
// (pausas reais) e mostra pouco texto por vez. CAPTION_OFFSET_SEC ajusta atraso/adianto global.

const ALIGN = { inferior: 2, centro: 5, superior: 8 }; // numpad libass (bottom/mid/top center)
const OFFSET = () => Number(process.env.CAPTION_OFFSET_SEC) || 0;
const PAUSE = () => Number(process.env.CAPTION_PAUSE_SEC) || 0.35;

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Segundos -> H:MM:SS.CC (centésimos) do formato ASS.
function assTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const cs = Math.round((s - Math.floor(s)) * 100);
  const csFix = cs === 100 ? 99 : cs;
  return `${h}:${pad2(m)}:${pad2(whole)}.${pad2(csFix)}`;
}

// #RRGGBB + alpha(0..255, 0=opaco) -> &HAABBGGRR (ordem/alpha invertidos do ASS).
function assColor(hex, alpha = 0) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#FFFFFF');
  const r = m ? m[1] : 'FF';
  const g = m ? m[2] : 'FF';
  const b = m ? m[3] : 'FF';
  const a = pad2(Math.round(Math.min(255, Math.max(0, alpha))).toString(16)).toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

// Normaliza um token de legenda: sem chaves (quebram tags), sem espaços duplos, opcional maiúsculo.
function tokenOf(raw, cap) {
  let t = String(raw || '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  if (cap.uppercase) t = t.toUpperCase();
  return t;
}

function computePerLine(cap) {
  return cap.maxCharsPerLine > 0
    ? cap.maxCharsPerLine
    : Math.max(8, Math.round((layout.OUT_W * 0.86) / (cap.fontSize * 0.52)));
}

// Distribui [s,e] entre as palavras proporcional ao TAMANHO de cada uma (não por igual).
function estimateWordTimings(words, s, e) {
  const weights = words.map((w) => Math.max(1, w.length));
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  let t = s;
  return words.map((w, i) => {
    const dur = (e - s) * (weights[i] / totalW);
    const ws = t;
    const we = i === words.length - 1 ? e : t + dur;
    t = we;
    return { word: w, start: ws, end: we };
  });
}

// Palavras com tempo (relativo ao recorte). Usa words REAIS (absolutos) do Whisper quando há;
// senão estima por segmento. Retorna { timed, hasReal }.
function collectTimed(segments, words, cap, windowStart, windowEnd) {
  if (Array.isArray(words) && words.length) {
    const rel = [];
    for (const w of words) {
      const ws = Number(w.start);
      const we = Number(w.end);
      if (!(Number.isFinite(ws) && Number.isFinite(we))) continue;
      if (!(we > windowStart && ws < windowEnd)) continue;
      const token = tokenOf(w.word, cap);
      if (!token) continue;
      rel.push({ word: token, start: Math.max(0, ws - windowStart), end: Math.max(0, we - windowStart) });
    }
    let prev = 0;
    for (const r of rel) {
      if (r.start < prev) r.start = prev;
      if (r.end <= r.start) r.end = r.start + 0.12;
      prev = r.end;
    }
    if (rel.length) return { timed: rel, hasReal: true };
  }
  const out = [];
  for (const seg of segments || []) {
    const ss = Number(seg.start);
    const se = Number(seg.end);
    if (!(Number.isFinite(ss) && Number.isFinite(se))) continue;
    if (!(se > windowStart && ss < windowEnd)) continue;
    const s = Math.max(0, ss - windowStart);
    const e = Math.max(s + 0.1, Math.min(windowEnd, se) - windowStart);
    const ws = tokenOf(seg.text, cap).split(' ').filter(Boolean);
    if (ws.length) out.push(...estimateWordTimings(ws, s, e));
  }
  return { timed: out, hasReal: false };
}

// Agrupa por RESPIRAÇÃO: pausa real >= PAUSE fecha o bloco (só com words reais). Teto de
// largura (3*perLine) fecha em falas longas sem pausa.
function groupByBreath(timed, hasReal, perLine) {
  const groups = [];
  let cur = [];
  for (let i = 0; i < timed.length; i += 1) {
    cur.push(timed[i]);
    const next = timed[i + 1];
    const chars = cur.reduce((a, w) => a + w.word.length, 0) + (cur.length - 1);
    const gap = next ? next.start - timed[i].end : Infinity;
    if (!next || (hasReal && gap >= PAUSE()) || chars >= 3 * perLine) {
      groups.push(cur);
      cur = [];
    }
  }
  if (cur.length) groups.push(cur);
  return groups;
}

// Empacota palavras (com tempo) em linhas <= perLine e depois em blocos de <= maxLines linhas.
// Cada bloco carrega suas palavras (p/ pegar o tempo real de início/fim) e o texto (linhas \N).
// `renderLine(lineWords)` monta o texto de cada linha (aplica destaque/quebra).
function packWordsIntoChunks(timed, perLine, maxLines, renderLine = (ln) => ln.map((w) => w.word).join(' ')) {
  const lines = [];
  let cur = [];
  let curLen = 0;
  for (const tw of timed) {
    const need = cur.length ? curLen + 1 + tw.word.length : tw.word.length;
    if (cur.length && need > perLine) { lines.push(cur); cur = [tw]; curLen = tw.word.length; } else { cur.push(tw); curLen = need; }
  }
  if (cur.length) lines.push(cur);

  const chunks = [];
  for (let i = 0; i < lines.length; i += maxLines) {
    const chunkLines = lines.slice(i, i + maxLines);
    const cw = [].concat(...chunkLines);
    const text = chunkLines.map((ln) => renderLine(ln)).join('\\N');
    chunks.push({ words: cw, text });
  }
  return chunks;
}

// Normaliza uma palavra p/ comparação com a lista de destaque (sem pontuação/caixa).
function normWord(w) {
  return String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

// Cria o destacador a partir do cap.highlight. Suporta PALAVRAS e FRASES (sequências
// de palavras). markHot(words) marca por casamento guloso (frase mais longa primeiro).
function makeHighlighter(cap) {
  const hl = cap.highlight || {};
  // Cada entrada vira uma sequência de tokens normalizados; ordena da mais longa p/ curta.
  const entries = (hl.enabled && Array.isArray(hl.words))
    ? hl.words.map((w) => String(w).split(/\s+/).map(normWord).filter(Boolean)).filter((a) => a.length)
    : [];
  entries.sort((a, b) => b.length - a.length);

  const color = assColor(hl.color || '#FFE14D', 0);
  const font = hl.fontFamily ? `\\fn${hl.fontFamily}` : '';
  const bold = hl.fontFamily ? '' : '\\b1';
  const scale = Number(hl.fontScale) || 1;
  const size = Math.round((Number(cap.fontSize) || 64) * scale);
  const fs = (scale && Math.abs(scale - 1) > 0.001) ? `\\fs${size}` : '';
  const tag = `\\c${color}${font}${bold}${fs}`;

  // Marca quais índices de `words` (array de strings) fazem parte de alguma palavra/frase.
  const markHot = (words) => {
    const nw = words.map(normWord);
    const hot = new Array(words.length).fill(false);
    let i = 0;
    while (i < words.length) {
      let matched = 0;
      for (const seq of entries) {
        if (i + seq.length > words.length) continue;
        let ok = true;
        for (let k = 0; k < seq.length; k += 1) { if (nw[i + k] !== seq[k]) { ok = false; break; } }
        if (ok) { matched = seq.length; break; }
      }
      if (matched) { for (let k = 0; k < matched; k += 1) hot[i + k] = true; i += matched; } else { i += 1; }
    }
    return hot;
  };

  const wrap = (word) => `{${tag}}${word}{\\r}`;
  return {
    entries, tag, markHot, wrap, breakLine: !!(entries.length && hl.breakLine),
  };
}

// Monta o texto de UMA linha aplicando destaque (palavras/frases) e, se breakLine,
// isola cada TRECHO destacado na própria linha (\N nas transições destaque<->normal).
function renderLineText(lineWords, hi) {
  const hot = hi.markHot(lineWords.map((w) => w.word));
  let out = '';
  lineWords.forEach((w, i) => {
    const piece = hot[i] ? hi.wrap(w.word) : w.word;
    if (i === 0) { out = piece; return; }
    const sep = (hi.breakLine && hot[i] !== hot[i - 1]) ? '\\N' : ' ';
    out += sep + piece;
  });
  return out;
}

function introTag(animation) {
  if (animation === 'fade') return '{\\fad(150,80)}';
  return ''; // 'nenhuma'
}

// Tags de ENTRADA da palavra ATIVA (a mais nova) nas animações palavra-a-palavra. A palavra
// sempre TERMINA em 100% (evita "pulo" ao virar palavra antiga); `scale` controla o PICO do
// efeito (quanto ela cresce). Tempos em ms dentro do \t (relativos ao início do evento).
function activeWordTag(mode, scale) {
  const peak = Math.round(Math.min(1.8, Math.max(1, scale)) * 100);
  switch (mode) {
    case 'pop': // aparece pequena, estica até o pico e assenta (estilo "stamp")
      return `\\fad(50,0)\\fscx60\\fscy60\\t(0,90,\\fscx${peak}\\fscy${peak})\\t(90,180,\\fscx100\\fscy100)`;
    case 'bounce': { // mola: cresce além do pico, recua e assenta
      const dip = Math.max(60, 200 - peak);
      return `\\fad(40,0)\\fscx0\\fscy0\\t(0,80,\\fscx${peak}\\fscy${peak})\\t(80,140,\\fscx${dip}\\fscy${dip})\\t(140,205,\\fscx100\\fscy100)`;
    }
    case 'slide': // sobe/estica verticalmente ao entrar
      return '\\fad(90,0)\\fscy55\\t(0,130,\\fscy100)';
    case 'palavra':
    default: // pop suave e limpo
      return `\\fad(60,30)\\fscx80\\fscy80\\t(0,90,\\fscx${peak}\\fscy${peak})\\t(90,170,\\fscx100\\fscy100)`;
  }
}

// Empacota palavras (com tempo) em LINHAS de até perLine caracteres (base do karaokê).
function packLines(timed, perLine) {
  const lines = [];
  let cur = [];
  let curLen = 0;
  for (const tw of timed) {
    const need = cur.length ? curLen + 1 + tw.word.length : tw.word.length;
    if (cur.length && need > perLine) { lines.push(cur); cur = [tw]; curLen = tw.word.length; } else { cur.push(tw); curLen = need; }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

// Uma linha "Style:" do ASS. `fontFamily`/`color` permitem estilos por trecho (mesma base).
function styleLine(name, cap, fontFamily, color) {
  const bold = cap.weight === 'bold' ? -1 : 0;
  const primary = assColor(color || cap.color, 0);
  const align = ALIGN[cap.position] || 2;
  const marginV = cap.position === 'centro' ? 0 : 140;
  let borderStyle;
  let outline;
  let shadow;
  let backColour;
  let outlineColour;
  if (cap.background.enabled) {
    borderStyle = 3;
    outline = 12;
    shadow = 0;
    backColour = assColor(cap.background.color, Math.round((1 - cap.background.opacity) * 255));
    outlineColour = backColour;
  } else {
    borderStyle = 1;
    outline = 3;
    shadow = 2;
    backColour = assColor('#000000', 80);
    outlineColour = assColor('#000000', 0);
  }
  return `Style: ${name},${fontFamily || cap.fontFamily},${cap.fontSize},${primary},${primary},${outlineColour},${backColour},${bold},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${align},80,80,${marginV},1`;
}

// Cabeçalho .ass. `extraStyles` = [{name,fontFamily,color}] p/ estilos por trecho (fonte/cor).
function buildStyleHeader(cap, extraStyles = []) {
  const styles = [styleLine('Default', cap)];
  extraStyles.forEach((s) => styles.push(styleLine(s.name, cap, s.fontFamily, s.color)));
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${layout.OUT_W}`,
    `PlayResY: ${layout.OUT_H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}

const CAPTION_ANIMS = ['nenhuma', 'fade', 'palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'];

// Gera os eventos ASS para um conjunto de palavras (com tempo RELATIVO) usando UM estilo de
// legenda `cap`. Extraído para permitir estilos DIFERENTES por trecho (timeline/captionPlan).
function emitEvents(timed, cap, {
  hasReal, off, dur, styleName = 'Default',
}) {
  const events = [];
  if (!timed || !timed.length) return events;
  const perLine = computePerLine(cap);
  const maxLines = Math.max(1, cap.maxLines || 2);
  const wordScale = Number(cap.wordScale) || 1.15;
  const hi = makeHighlighter(cap);
  const clamp = (v) => Math.max(0, Math.min(dur, v));

  if (cap.animation === 'impacto') {
    // Palavra GIGANTE, uma por vez, entrando DE CIMA para o centro (kinetic typography,
    // estilo "QUEREMOS"). Palavra-chave em cor de destaque; demais na cor da legenda.
    const CX = Math.round(layout.OUT_W / 2);
    const posY = cap.position === 'superior' ? 0.34 : (cap.position === 'inferior' ? 0.7 : 0.5);
    const CY = Math.round(layout.OUT_H * posY);
    const BIG = Math.min(320, Math.max(150, Math.round(170 * wordScale)));
    const hlColor = (cap.highlight && cap.highlight.color) || '#FFE14D';
    for (const w of timed) {
      const a = clamp(w.start + off);
      const b = clamp(w.end + off);
      if (b - a < 0.05) continue;
      const hot = hi.markHot([w.word])[0];
      const colorTag = hot ? `\\c${assColor(hlColor)}\\b1` : '';
      events.push(`Dialogue: 0,${assTime(a)},${assTime(b)},${styleName},,0,0,0,,{\\an5\\move(${CX},${CY - 240},${CX},${CY},0,160)\\fscx${BIG}\\fscy${BIG}\\fad(90,70)${colorTag}}${w.word}{\\r}`);
    }
    return events;
  }

  const karaokeMode = cap.animation === 'karaoke';
  const accumMode = ['palavra', 'pop', 'bounce', 'slide'].includes(cap.animation);
  for (const group of groupByBreath(timed, hasReal, perLine)) {
    if (karaokeMode) {
      // Karaokê REAL: a linha inteira aparece e vai PREENCHENDO palavra por palavra (\kf).
      // Não-cantado = esmaecido (secondary alpha), cantado = opaco. Sincroniza com a fala.
      const lines = packLines(group, perLine);
      for (let li = 0; li < lines.length; li += maxLines) {
        const chunkLines = lines.slice(li, li + maxLines);
        const flat = [].concat(...chunkLines);
        const a = clamp(flat[0].start + off);
        const b = clamp(flat[flat.length - 1].end + off);
        if (b - a < 0.05) continue;
        const body = chunkLines
          .map((ln) => ln.map((w) => {
            const cs = Math.max(1, Math.round((w.end - w.start) * 100));
            return `{\\kf${cs}}${w.word}`;
          }).join(' '))
          .join('\\N');
        const col = assColor(cap.color, 0);
        const pre = `\\1a&H00&\\2a&H96&\\1c${col}\\2c${col}\\fad(120,60)`;
        events.push(`Dialogue: 0,${assTime(a)},${assTime(b)},${styleName},,0,0,0,,{${pre}}${body}`);
      }
    } else if (accumMode) {
      // Palavra a palavra (palavra/pop/bounce/slide): acumula na linha; a palavra nova
      // entra com o efeito escolhido. Sem fade na linha inteira (evita piscar as antigas).
      for (const lineChunk of packWordsIntoChunks(group, perLine, 1)) {
        const lg = lineChunk.words;
        const hot = hi.markHot(lg.map((w) => w.word));
        for (let i = 0; i < lg.length; i += 1) {
          const a = clamp(lg[i].start + off);
          const b = clamp((i < lg.length - 1 ? lg[i + 1].start : lg[lg.length - 1].end) + off);
          if (b - a < 0.04) continue;
          const pieces = lg.slice(0, i + 1).map((w, idx) => (idx === i
            // Palavra atual: efeito de entrada (+ destaque, se for palavra/frase-chave).
            ? `{${hot[i] ? hi.tag : ''}${activeWordTag(cap.animation, wordScale)}}${w.word}{\\r}`
            : (hot[idx] ? hi.wrap(w.word) : w.word)));
          // maxLines=1 força linha ÚNICA (ignora a quebra por destaque).
          const text = (hi.breakLine && maxLines > 1)
            ? pieces.reduce((acc, piece, idx) => (idx === 0 ? piece : `${acc}${hot[idx] !== hot[idx - 1] ? '\\N' : ' '}${piece}`), '')
            : pieces.join(' ');
          events.push(`Dialogue: 0,${assTime(a)},${assTime(b)},${styleName},,0,0,0,,${text}`);
        }
      }
    } else {
      const intro = introTag(cap.animation);
      for (const chunk of packWordsIntoChunks(group, perLine, maxLines, (ln) => renderLineText(ln, hi))) {
        const a = clamp(chunk.words[0].start + off);
        const b = clamp(chunk.words[chunk.words.length - 1].end + off);
        if (b - a < 0.05) continue;
        events.push(`Dialogue: 0,${assTime(a)},${assTime(b)},${styleName},,0,0,0,,${intro}${chunk.text}`);
      }
    }
  }
  return events;
}

// Aplica o override de um trecho (track) sobre o estilo base da legenda.
function mergeTrackCap(cap, tr) {
  return {
    ...cap,
    animation: (tr.animation && CAPTION_ANIMS.includes(tr.animation)) ? tr.animation : cap.animation,
    wordScale: Number(tr.wordScale) > 0 ? Number(tr.wordScale) : cap.wordScale,
    color: (typeof tr.color === 'string' && tr.color) ? tr.color : cap.color,
    fontFamily: (typeof tr.fontFamily === 'string' && tr.fontFamily.trim()) ? tr.fontFamily.trim() : cap.fontFamily,
  };
}

// captionPlan.tracks (tempo ABSOLUTO) -> tracks CONTÍGUOS cobrindo [0,dur] (tempo relativo ao
// recorte). Contíguo garante que toda fala caia em exatamente um trecho (sem legenda perdida).
function normalizeCaptionTracks(captionPlan, windowStart, dur) {
  const raw = captionPlan && Array.isArray(captionPlan.tracks) ? captionPlan.tracks : [];
  const list = raw
    .map((t) => ({
      start: Number(t.start) - windowStart,
      end: Number(t.end) - windowStart,
      animation: t.animation,
      wordScale: t.wordScale,
      color: t.color,
      fontFamily: t.fontFamily,
    }))
    .filter((t) => Number.isFinite(t.start) && Number.isFinite(t.end) && t.end > t.start);
  if (!list.length) return [];
  list.sort((a, b) => a.start - b.start);
  list[0].start = 0;
  for (let i = 1; i < list.length; i += 1) list[i].start = list[i - 1].end;
  list[list.length - 1].end = dur;
  return list
    .map((t) => ({ ...t, start: Math.max(0, Math.min(dur, t.start)), end: Math.max(0, Math.min(dur, t.end)) }))
    .filter((t) => t.end > t.start);
}

// Constrói o .ass. `windowStart/windowEnd` absolutos; eventos ficam relativos ao início do
// recorte (0-based). `words` (opcional) = [{word,start,end}] absolutos do Whisper p/ sync real.
// `captionPlan` (opcional) = timeline com estilo/animação por trecho (edição dinâmica).
function buildAss(segments, rawPlan, windowStart, windowEnd, fallbackText, words, captionPlan) {
  const plan = style.normalizeStyle(rawPlan);
  const cap = plan.caption;
  const dur = Math.max(0.1, windowEnd - windowStart);
  const perLine = computePerLine(cap);
  const maxLines = Math.max(1, cap.maxLines || 2);
  const off = OFFSET();

  const { timed, hasReal } = collectTimed(segments, words, cap, windowStart, windowEnd);
  const hi = makeHighlighter(cap);
  let events = [];
  const extraStyles = []; // estilos por trecho (fonte/cor diferentes da base)

  if (timed.length) {
    const tracks = normalizeCaptionTracks(captionPlan, windowStart, dur);
    if (tracks.length) {
      // Timeline: cada trecho recebe seu estilo/animação/FONTE/COR (por midpoint da palavra).
      const styleMap = new Map(); // "font|color" -> nome do estilo
      tracks.forEach((tr, idx) => {
        const isLast = idx === tracks.length - 1;
        const merged = mergeTrackCap(cap, tr);
        let styleName = 'Default';
        if (merged.fontFamily !== cap.fontFamily || merged.color !== cap.color) {
          const key = `${merged.fontFamily}|${merged.color}`;
          if (!styleMap.has(key)) {
            const name = `C${styleMap.size + 1}`;
            styleMap.set(key, name);
            extraStyles.push({ name, fontFamily: merged.fontFamily, color: merged.color });
          }
          styleName = styleMap.get(key);
        }
        const trTimed = timed.filter((w) => {
          const mid = (w.start + w.end) / 2;
          return mid >= tr.start && (isLast ? mid <= tr.end : mid < tr.end);
        });
        events = events.concat(emitEvents(trTimed, merged, {
          hasReal, off, dur, styleName,
        }));
      });
    } else {
      events = emitEvents(timed, cap, { hasReal, off, dur });
    }
  } else if (fallbackText && String(fallbackText).trim()) {
    // Sem transcrição na janela: legenda estática (a frase de destaque do recorte).
    const ws = tokenOf(fallbackText, cap).split(' ').filter(Boolean).map((w) => ({ word: w, start: 0, end: dur }));
    const isWordMode = ['palavra', 'pop', 'bounce', 'slide', 'impacto', 'karaoke'].includes(cap.animation);
    const intro = introTag(isWordMode ? 'fade' : cap.animation);
    for (const chunk of packWordsIntoChunks(ws, perLine, maxLines, (ln) => renderLineText(ln, hi))) {
      events.push(`Dialogue: 0,${assTime(0)},${assTime(dur)},Default,,0,0,0,,${intro}${chunk.text}`);
    }
  }

  // BOM UTF-8 no início: garante leitura correta de acentos pelo FFmpeg/libass.
  const BOM = String.fromCharCode(0xFEFF);
  return {
    content: `${BOM}${buildStyleHeader(cap, extraStyles).concat(events).join('\n')}\n`,
    hasEvents: events.length > 0,
  };
}

// ───────────────────── PALAVRAS DE DESTAQUE (kinetic emphasis) ─────────────────────
// Camada independente da legenda corrida: cada palavra-chave aparece grande, posicionada
// (\pos/\move) e animada conforme a emoção. Renderizada como .ass TRANSPARENTE própria —
// permite compor `behind:true` ATRÁS do sujeito e `behind:false` na frente (por palavra).

function emphHeader(fontFamily, baseSize) {
  const primary = assColor('#FFFFFF', 0);
  const outline = assColor('#000000', 0);
  const back = assColor('#000000', 120);
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${layout.OUT_W}`,
    `PlayResY: ${layout.OUT_H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Emph,${fontFamily},${baseSize},${primary},${primary},${outline},${back},-1,0,0,0,100,100,0,0,1,6,3,5,40,40,40,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}

// Tags de posição+tamanho+animação de UMA palavra de destaque (tempos em ms dentro do \t).
function emphTags(item, size) {
  const px = Math.round(clampFrac(item.x) * layout.OUT_W);
  const py = Math.round(clampFrac(item.y) * layout.OUT_H);
  const font = item.fontFamily ? `\\fn${String(item.fontFamily).replace(/[{}\\]/g, '')}` : '';
  const colorTag = `\\c${assColor(item.color || '#FFE14D', 0)}${font}`;
  const fs = `\\fs${size}`;
  switch (item.animation) {
    case 'cair': // desce do alto até a posição
      return `\\an5\\move(${px},${Math.max(0, py - 300)},${px},${py},0,240)\\fad(90,90)${fs}${colorTag}`;
    case 'subir': // sobe de baixo até a posição
      return `\\an5\\move(${px},${Math.min(layout.OUT_H, py + 240)},${px},${py},0,240)\\fad(90,90)${fs}${colorTag}`;
    case 'zoom': // entra GIGANTE e assenta (reveal dramático)
      return `\\an5\\pos(${px},${py})\\fscx320\\fscy320\\t(0,220,\\fscx100\\fscy100)\\fad(60,90)${fs}${colorTag}`;
    case 'pop': // estica/assenta (carimbo)
      return `\\an5\\pos(${px},${py})\\fscx45\\fscy45\\t(0,130,\\fscx112\\fscy112)\\t(130,230,\\fscx100\\fscy100)\\fad(70,90)${fs}${colorTag}`;
    case 'elastico': // mola: cresce além, recua e assenta (overshoot)
      return `\\an5\\pos(${px},${py})\\fscx0\\fscy0\\t(0,120,\\fscx122\\fscy122)\\t(120,190,\\fscx90\\fscy90)\\t(190,260,\\fscx100\\fscy100)\\fad(40,80)${fs}${colorTag}`;
    case 'girar': // entra rodando (spin-in)
      return `\\an5\\pos(${px},${py})\\frz-28\\fscx60\\fscy60\\t(0,260,\\frz0\\fscx100\\fscy100)\\fad(70,90)${fs}${colorTag}`;
    case 'deslizar': // desliza da lateral esquerda
      return `\\an5\\move(${Math.max(-200, px - 300)},${py},${px},${py},0,240)\\fad(80,90)${fs}${colorTag}`;
    case 'tremor': // vibra (tensão/urgência)
      return `\\an5\\pos(${px},${py})\\fad(70,90)${fs}\\t(0,80,\\frz-3)\\t(80,160,\\frz3)\\t(160,240,\\frz-2)\\t(240,340,\\frz0)${colorTag}`;
    default: // nenhuma
      return `\\an5\\pos(${px},${py})\\fad(90,90)${fs}${colorTag}`;
  }
}

function clampFrac(v) {
  const n = Number(v);
  return Math.min(0.98, Math.max(0.02, Number.isFinite(n) ? n : 0.5));
}

// Constrói o .ass (transparente) das palavras de destaque de UMA camada (behind=true/false).
// `items` com tempos ABSOLUTOS; eventos ficam relativos a windowStart. Retorna {content,hasEvents}.
// Referência de tamanho das palavras de destaque (px numa tela de 1080 de largura). O `scale`
// (1.2..3.2) multiplica esta base — INDEPENDENTE do tamanho da legenda, p/ ser sempre grande/previsível.
const EMPHASIS_REF_PX = 110;

function buildEmphasisAss(items, rawPlan, windowStart, windowEnd, { behind = false } = {}) {
  const plan = style.normalizeStyle(rawPlan);
  const cap = plan.caption;
  const dur = Math.max(0.1, windowEnd - windowStart);
  const off = OFFSET();
  const clampT = (v) => Math.max(0, Math.min(dur, v));
  const list = (Array.isArray(items) ? items : []).filter((it) => !!it.behind === !!behind);
  const events = [];
  for (const it of list) {
    const a = clampT(Number(it.start) - windowStart + off);
    const b = clampT(Number(it.end) - windowStart + off);
    if (b - a < 0.05) continue;
    const size = Math.round(EMPHASIS_REF_PX * Math.min(5, Math.max(1.2, Number(it.scale) || 1.8)));
    const text = tokenOf(it.text, { uppercase: true });
    if (!text) continue;
    events.push(`Dialogue: 0,${assTime(a)},${assTime(b)},Emph,,0,0,0,,{${emphTags(it, size)}}${text}`);
  }
  const BOM = String.fromCharCode(0xFEFF);
  const fontFamily = cap.fontFamily || 'Montserrat';
  return {
    content: `${BOM}${emphHeader(fontFamily, EMPHASIS_REF_PX).concat(events).join('\n')}\n`,
    hasEvents: events.length > 0,
  };
}

module.exports = {
  buildAss,
  buildEmphasisAss,
  assTime,
  assColor,
};
