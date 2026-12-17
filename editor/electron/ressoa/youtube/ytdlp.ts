// RESSOA: partes puras do download com yt-dlp (link, argumentos, progresso, erros, binários).
// Portado de desktop/src/main/ytdlp/* (Fase 0, testado no Windows com vídeo real).

export const PROGRESS_PREFIX = "RESSOA_PROGRESS";
export const DONE_PREFIX = "RESSOA_DONE";

// Melhor vídeo (qualquer codec) + melhor áudio m4a (muxa limpo em mp4); cai p/ o melhor disponível.
const FORMAT = "bv*+ba[ext=m4a]/bv*+ba/b";
const OUTPUT_TEMPLATE = "%(title).150B [%(id)s].%(ext)s";
const PROGRESS_TEMPLATE = `download:${PROGRESS_PREFIX}|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.format_id)s`;
const DONE_TEMPLATE = `after_move:${DONE_PREFIX} %(.{id,title,duration,width,height,filepath,ext})j`;

export const BROWSERS = ["firefox", "chrome", "edge", "brave", "safari", "chromium", "opera", "vivaldi"] as const;
export const MAX_HEIGHTS = [0, 720, 1080, 1440, 2160] as const;
export type Browser = (typeof BROWSERS)[number];
export type CookiesOption = { mode: "none" } | { mode: "browser"; browser: Browser };

/** Tira espaços/aspas/<> ao redor e põe "https://" quando falta o esquema. */
export function normalizeUrl(value: unknown): string {
  const v = String(value ?? "").trim().replace(/^["'<]+|["'>]+$/g, "").trim();
  if (!v) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
}

/** Só http(s) para um host com ponto (rejeita caminhos locais e outros esquemas). */
export function isHttpUrl(value: unknown): boolean {
  const v = normalizeUrl(value);
  if (!v || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function cookieArgs(cookies: CookiesOption): string[] {
  return cookies.mode === "browser" ? ["--cookies-from-browser", cookies.browser] : [];
}

export interface DownloadOptions {
  url: string;
  outputDir: string;
  ffmpegPath: string;
  denoPath: string;
  maxHeight: number;
  cookies: CookiesOption;
}

/** Argumentos do yt-dlp. A URL vai depois de "--" para nunca ser lida como opção. */
export function buildDownloadArgs(opts: DownloadOptions): string[] {
  if (!isHttpUrl(opts.url)) throw new Error("Informe um link válido do vídeo (ex.: https://youtube.com/watch?v=...).");
  // H.264 primeiro (na mesma resolução): toca liso no editor; VP9/AV1 só quando não houver H.264 (ex.: 4K).
  const sort = opts.maxHeight > 0 ? `res:${opts.maxHeight},vcodec:h264,fps,br` : "res,vcodec:h264,fps,br";
  return [
    "--ignore-config",
    "--no-plugin-dirs", // não carrega código de plugin de pastas do usuário
    "--encoding", "utf-8", // títulos acentuados intactos no stdout (Windows)
    "--no-playlist",
    "--playlist-items", "1", // link de playlist pura: só o 1º vídeo
    "--newline",
    "--progress",
    "--progress-template", PROGRESS_TEMPLATE,
    "--print", DONE_TEMPLATE,
    "--no-simulate",
    "--windows-filenames",
    "--retries", "5",
    "--fragment-retries", "10",
    "--ffmpeg-location", opts.ffmpegPath,
    "--js-runtimes", `deno:${opts.denoPath}`,
    ...cookieArgs(opts.cookies),
    "-S", sort,
    "-f", FORMAT,
    "--merge-output-format", "mp4",
    "-P", opts.outputDir,
    "-o", OUTPUT_TEMPLATE,
    "--",
    normalizeUrl(opts.url),
  ];
}

export type DownloadInfo = {
  id?: string;
  title?: string;
  duration?: number;
  width?: number;
  height?: number;
  filepath?: string;
  ext?: string;
};

export type YtDlpEvent =
  | { type: "progress"; downloaded: number | null; total: number | null; percent: number | null; speed: number | null; eta: number | null; formatId: string }
  | { type: "stage"; stage: "merging" }
  | { type: "done"; info: DownloadInfo };

function num(v: string | undefined): number | null {
  const n = Number(v);
  return v !== undefined && v !== "" && v !== "NA" && Number.isFinite(n) ? n : null;
}

/** Converte uma linha do stdout do yt-dlp em evento para a tela (ou null se não interessa). */
export function parseLine(line: string): YtDlpEvent | null {
  const text = String(line ?? "").trim();
  if (text.startsWith(`${PROGRESS_PREFIX}|`)) {
    const [, downloaded, total, estimate, speed, eta, formatId] = text.split("|");
    const d = num(downloaded);
    const t = num(total) ?? num(estimate);
    return {
      type: "progress",
      downloaded: d,
      total: t,
      percent: d !== null && t ? Math.min(100, Math.round((d / t) * 1000) / 10) : null,
      speed: num(speed),
      eta: num(eta),
      formatId: formatId || "",
    };
  }
  if (text.startsWith(`${DONE_PREFIX} `)) {
    try {
      return { type: "done", info: JSON.parse(text.slice(DONE_PREFIX.length + 1)) as DownloadInfo };
    } catch {
      return null;
    }
  }
  if (text.startsWith("[Merger]")) return { type: "stage", stage: "merging" };
  return null;
}

const ERROR_RULES: { test: RegExp; message: (ctx: { cookiesMode: string; platform: string }) => string }[] = [
  {
    test: /failed to decrypt with DPAPI|app-bound|Failed to decrypt/i,
    message: ({ platform }) => (platform === "win32"
      ? "O Windows não deixa ler os cookies do Chrome/Edge (criptografia do navegador). Use o Firefox logado no YouTube."
      : "Não foi possível ler os cookies do navegador. Tente outro navegador."),
  },
  {
    test: /Could not copy .* cookie database|Permission denied.*Cookies/i,
    message: () => "Feche o navegador escolhido (ele trava o arquivo de cookies) e tente de novo.",
  },
  {
    test: /could not find .* cookies database|cookies database .* not found/i,
    message: () => "Não achei o perfil desse navegador. Confira se ele está instalado e se você entrou no YouTube nele.",
  },
  {
    test: /confirm you.re not a bot|Sign in to confirm/i,
    message: ({ cookiesMode }) => (cookiesMode === "none"
      ? "O YouTube pediu confirmação de que você não é um robô. Ative os cookies do navegador onde você está logado no YouTube e tente de novo."
      : "O YouTube ainda pediu confirmação com esses cookies. Abra o YouTube nesse navegador, confirme que está logado e tente de novo."),
  },
  { test: /No supported JavaScript runtime/i, message: () => "O runtime JavaScript (Deno) embutido não foi encontrado. Reinstale o app." },
  { test: /Private video|members-only|This video is private/i, message: () => "Vídeo privado ou só para membros: entre no YouTube com a conta que tem acesso e use os cookies dela." },
  { test: /Video unavailable/i, message: () => "Vídeo indisponível (removido, bloqueado na região ou link errado)." },
  { test: /HTTP Error 403/i, message: () => "O YouTube recusou o download (403). Atualize o yt-dlp e, se continuar, ative os cookies." },
];

/** Traduz o stderr do yt-dlp em mensagem acionável em português. */
export function friendlyError(stderr: string, ctx: { cookiesMode: string; platform: string }): string {
  const text = String(stderr ?? "");
  const rule = ERROR_RULES.find((r) => r.test.test(text));
  if (rule) return rule.message(ctx);
  const tail = text.trim().split("\n").filter(Boolean).slice(-3).join("\n");
  return `Falha ao baixar o vídeo.${tail ? `\n${tail.slice(-500)}` : ""}`;
}

const ASSETS: Record<string, string> = {
  "win32:x64": "yt-dlp.exe",
  "win32:ia32": "yt-dlp_x86.exe",
  "win32:arm64": "yt-dlp_arm64.exe",
  "darwin:x64": "yt-dlp_macos",
  "darwin:arm64": "yt-dlp_macos", // binário universal
  "linux:x64": "yt-dlp_linux",
  "linux:arm64": "yt-dlp_linux_aarch64",
};

/** Nome do binário oficial nas releases de https://github.com/yt-dlp/yt-dlp. */
export function ytDlpAssetName(platform: string, arch: string): string {
  const name = ASSETS[`${platform}:${arch}`];
  if (!name) throw new Error(`Plataforma não suportada pelo yt-dlp: ${platform}/${arch}`);
  return name;
}

/** Lê o SHA2-256SUMS ("<hash>  <arquivo>" por linha) -> arquivo => hash minúsculo. */
export function parseSha256Sums(text: string): Map<string, string> {
  const entries = String(text ?? "")
    .split("\n")
    .map((l) => l.trim().split(/\s+/))
    .filter((parts) => parts.length === 2 && parts[0] && parts[1])
    .map(([hash, file]) => [file, hash.toLowerCase()] as [string, string]);
  return new Map(entries);
}
