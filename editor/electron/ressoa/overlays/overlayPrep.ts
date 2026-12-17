// RESSOA (Fase 7): OVERLAYS DE TRANSIÇÃO da biblioteca da pessoa. Funções puras (testáveis): como
// o fundo do vídeo vira transparência, o filtro do ffmpeg e onde o overlay mais cobre a tela.
//
// Três tipos de arquivo de pacote de transição:
// - "alfa": já tem transparência (ProRes 4444, PNG, WebM com alfa) — só converte.
// - "tela": luz/fogo/poeira clara em FUNDO PRETO (feito para o modo "Tela"): o brilho vira opacidade
//   e a cor é "desmultiplicada" — sobre o vídeo dá praticamente o mesmo resultado do modo Tela.
// - "multiplicar": sujeira/papel escuro em FUNDO BRANCO (modo "Multiplicar"): o escuro vira opacidade.
// Tudo vira WebM VP9 com alfa em 9:16 (o preview do Chromium toca com transparência; a exportação lê
// o alfa com o decodificador libvpx).

export type OverlayBlend = "alfa" | "tela" | "multiplicar";
export type OverlayKind = "transicao" | "textura";

/** Tamanho do overlay convertido (9:16): leve para o preview; na exportação escala para 1080×1920. */
export const OVERLAY_SIZE = { width: 720, height: 1280 } as const;
export const OVERLAY_FPS = 30;
/** Overlays mais longos que isto não são transição (e pesariam muito). */
export const MAX_OVERLAY_SECONDS = 20;
/** Cobertura (fração da tela) a partir da qual é transição: esconde a troca. */
const TRANSITION_COVERAGE = 0.45;
const TRANSITION_MAX_SECONDS = 8;

const ALPHA_PIXELS = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya[0-9]|pal8)/;

/** O vídeo já tem transparência? (formato de pixel com alfa, ou WebM marcado com alpha_mode=1). */
export function hasAlpha(stream: { pix_fmt?: string; tags?: Record<string, string | undefined> }): boolean {
  if (ALPHA_PIXELS.test(stream.pix_fmt ?? "")) return true;
  const tags = stream.tags ?? {};
  return Object.entries(tags).some(([k, v]) => k.toLowerCase() === "alpha_mode" && String(v) === "1");
}

/** Luminância por quadro (0–255): YLOW = 10% mais escuros, YAVG = média. */
export interface FrameLevels {
  low: number;
  avg: number;
  high: number;
}

/**
 * Sem transparência, como o overlay foi feito para ser usado: em pacote de transição quase tudo é
 * luz/queima de filme para o modo TELA (o escuro some, a luz fica) — inclusive "film burns" que
 * enchem o quadro de luz e só começam/terminam escuros. MULTIPLICAR só quando o fundo é branco do
 * primeiro ao último quadro (poeira, papel, tinta escura sobre branco). null: nada para ler.
 */
export function classifyBackground(frames: FrameLevels[]): Exclude<OverlayBlend, "alfa"> | null {
  if (!frames.length) return null;
  const white = (f: FrameLevels) => f.avg >= 200 && f.high >= 235;
  const share = frames.filter(white).length / frames.length;
  if (share >= 0.8 && white(frames[0]) && white(frames[frames.length - 1])) return "multiplicar";
  return "tela";
}

const MAX = "max(max(r(X,Y),g(X,Y)),b(X,Y))";
const MIN = "min(min(r(X,Y),g(X,Y)),b(X,Y))";

/** Cadeia de filtros (-vf) que enche o 9:16 e transforma o fundo em transparência. */
export function prepFilter(blend: OverlayBlend, size: { width: number; height: number } = OVERLAY_SIZE, fps = OVERLAY_FPS): string {
  const fit = `fps=${fps},scale=${size.width}:${size.height}:force_original_aspect_ratio=increase:flags=bicubic,crop=${size.width}:${size.height},setsar=1`;
  if (blend === "alfa") return `${fit},format=yuva420p`;
  if (blend === "tela") {
    // Opacidade = canal mais forte; cor = cor ÷ opacidade (desmultiplica: sobre preto volta ao original).
    const channel = (c: "r" | "g" | "b") => `if(gt(${MAX},0),min(255,255*${c}(X,Y)/${MAX}),0)`;
    return `${fit},format=gbrap,geq=r='${channel("r")}':g='${channel("g")}':b='${channel("b")}':a='${MAX}',format=yuva420p`;
  }
  // Multiplicar (fundo branco): opacidade = quanto escurece; cor = o que sobra sobre o branco.
  const channel = (c: "r" | "g" | "b") => `if(lt(${MIN},255),max(0,255*(${c}(X,Y)-${MIN})/(255-${MIN})),0)`;
  return `${fit},format=gbrap,geq=r='${channel("r")}':g='${channel("g")}':b='${channel("b")}':a='255-${MIN}',format=yuva420p`;
}

/** Argumentos do ffmpeg para converter (sem áudio; VP9 com alfa exige auto-alt-ref 0). */
export function prepArgs(input: string, output: string, blend: OverlayBlend): string[] {
  return [
    "-v", "error", "-y", "-i", input, "-an", "-t", String(MAX_OVERLAY_SECONDS),
    "-vf", prepFilter(blend),
    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0",
    "-crf", "32", "-b:v", "0", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1",
    output,
  ];
}

/** Lê a saída de `metadata=print` (pts_time + uma chave numérica por quadro). */
export function parseFrameMetadata(text: string, key: string): { t: number; value: number }[] {
  const out: { t: number; value: number }[] = [];
  let t: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const time = /pts_time:(-?[\d.]+)/.exec(line);
    if (time) {
      t = Number(time[1]);
      continue;
    }
    const at = line.indexOf(`${key}=`);
    if (at >= 0 && t !== null) {
      const value = Number(line.slice(at + key.length + 1));
      if (Number.isFinite(value)) out.push({ t, value });
    }
  }
  return out;
}

/** Níveis de luz por quadro a partir de três chaves do signalstats. */
export function parseFrameLevels(text: string): FrameLevels[] {
  const low = parseFrameMetadata(text, "lavfi.signalstats.YLOW");
  const avg = parseFrameMetadata(text, "lavfi.signalstats.YAVG");
  const high = parseFrameMetadata(text, "lavfi.signalstats.YHIGH");
  return low.map((l, i) => ({ low: l.value, avg: avg[i]?.value ?? l.value, high: high[i]?.value ?? l.value }));
}

/**
 * Onde o overlay mais cobre a tela: o PICO (a troca de enquadramento/emenda cai aqui) e a cobertura
 * máxima (0–1). A curva vem da média do canal alfa de cada quadro (0–255), suavizada em 3 quadros.
 */
export function coverageSummary(curve: { t: number; value: number }[]): { peak: number; coverage: number } {
  if (!curve.length) return { peak: 0, coverage: 0 };
  const smooth = curve.map((p, i) => {
    const near = curve.slice(Math.max(0, i - 1), i + 2);
    return { t: p.t, v: near.reduce((s, x) => s + x.value, 0) / near.length };
  });
  const top = Math.max(...smooth.map((p) => p.v));
  // Platô de cobertura: o meio dos quadros a 95% do máximo (tela toda coberta por um tempo).
  const plateau = smooth.filter((p) => p.v >= top * 0.95);
  const peak = plateau.length ? (plateau[0].t + plateau[plateau.length - 1].t) / 2 : smooth[0].t;
  return { peak: Math.round(peak * 1000) / 1000, coverage: Math.round(Math.min(1, top / 255) * 1000) / 1000 };
}

/** Transição (cobre a tela num instante) ou textura (passa por cima sem esconder o quadro). */
export function overlayKind(duration: number, coverage: number): OverlayKind {
  return coverage >= TRANSITION_COVERAGE && duration <= TRANSITION_MAX_SECONDS ? "transicao" : "textura";
}

const VIDEO_EXTENSIONS = new Set([".mov", ".mp4", ".m4v", ".webm", ".mkv", ".avi", ".gif"]);

export function isOverlayCandidate(file: string): boolean {
  const dot = file.lastIndexOf(".");
  return dot >= 0 && VIDEO_EXTENSIONS.has(file.slice(dot).toLowerCase());
}

/** Nome para a tela: sem extensão, sem sufixos de pacote ("-2023-11-27-05-30-45-utc"). */
export function overlayName(file: string): string {
  const base = file.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  return base.replace(/-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-utc$/i, "").replace(/[_]+/g, " ").trim().slice(0, 60) || "Overlay";
}
