import type { MediaAsset } from "../core/types";
// RESSOA: ponte da licença entre o processo principal e a página (window.ressoaAPI).

export type RessoaLicenseState =
  | { status: "checking" }
  | { status: "inactive" | "misconfigured"; message: string }
  | {
      status: "active";
      planCode: string;
      planName: string;
      limits: { devices: number; publishAccounts: number } | null;
      expiresAt: string;
      paidUntil: string | null;
    };

export type YoutubeBrowser = "firefox" | "chrome" | "edge" | "brave" | "safari" | "chromium" | "opera" | "vivaldi";

export interface YoutubeDownloadRequest {
  url: string;
  /** 0 = melhor disponível */
  maxHeight: 0 | 720 | 1080 | 1440 | 2160;
  cookiesMode: "none" | "browser";
  browser?: YoutubeBrowser;
}

export interface YoutubeDownloadResult {
  filepath: string;
  title: string;
  width: number | null;
  height: number | null;
  duration: number | null;
}

export type YoutubeProgressEvent =
  | { type: "progress"; part: number; downloaded: number | null; total: number | null; percent: number | null; speed: number | null; eta: number | null }
  | { type: "stage"; stage: "merging" };

export type CutsVideoType = "podcast" | "palestra" | "culto" | "aula";

export interface CutsRequest {
  filepath: string;
  title: string;
  duration: number;
  videoType: CutsVideoType;
  count: number;
  /** "local" = whisper.cpp neste computador (grátis); "cloud" = Groq, com a chave da pessoa (modo local) ou o servidor do Ressoa (modo servidor). */
  transcription: CutsTranscription;
}

export type CutsTranscription = "local" | "cloud";

export interface ReferenceFile {
  path: string;
  name: string;
  kind: "video" | "imagem";
}

/** Fontes do computador: instaladas (só o nome) e adicionadas (nome + arquivo guardado no app). */
export interface FontsList {
  system: string[];
  added: { family: string; file: string }[];
}

/** Fase 8: a biblioteca de animações ligada (peças que servem num corte vertical). */
export interface PiecesStatus {
  root: string | null;
  pieces: { id: string; nome: string; tipo: string; linha: string; alfa: boolean }[];
  /** Estilos prontos da biblioteca (nomes dos temas). */
  estilos: string[];
  error?: string;
}

export interface PiecePlanItem {
  id: string;
  /** Segundo do timeline em que a peça entra. */
  at: number;
  dur: number;
  values: Record<string, unknown>;
  why: string;
}

/** Cores, fontes e fundo das animações. */
export interface PieceThemeChoice {
  estilo: string | null;
  colors: { fundo?: string; texto?: string; bloco?: string; marcador?: string };
  textura: boolean;
  fonts: { titulo?: string | null; texto?: string | null };
}

/** Fase 7: overlay de transição da biblioteca da pessoa (fica só no computador dela). */
export interface OverlayItem {
  id: string;
  name: string;
  /** Como o fundo virou transparência: já tinha alfa, fundo preto (Tela) ou fundo branco (Multiplicar). */
  blend: "alfa" | "tela" | "multiplicar";
  /** Transição (cobre a tela num instante) ou textura (passa por cima). */
  kind: "transicao" | "textura";
  duration: number;
  /** Segundo em que o overlay mais cobre a tela: a troca cai aqui. */
  peak: number;
  /** Quanto da tela fica coberto no pico (0–1). */
  coverage: number;
  /** Miniatura no pico (data:image/jpeg). */
  thumbnail: string | null;
}

export interface CaptionEditsData {
  emphasisOn: string[];
  emphasisOff: string[];
  corrections: Record<string, string>;
}

export interface WhisperStatus {
  supported: boolean;
  installed: boolean;
  downloadMB: number;
}

export interface CutsResult {
  language: string | null;
  words: { word: string; start: number; end: number }[];
  /** `segments`: corte montado (trechos na ordem em que tocam). */
  cuts: { start: number; end: number; title: string; segments?: { start: number; end: number }[] }[];
  /** Pausas reais do áudio (bordas dos cortes encostam nelas). */
  silences?: { start: number; end: number }[];
  /** Momentos de fala (sem louvor cantado nem vídeos informativos), em segundos do vídeo original. */
  speech: { start: number; end: number }[];
}

export type CutsProgressEvent = { stage: "setup" | "audio" | "speech" | "transcribe" | "suggest"; percent?: number };
/** Trabalho rodando no processo principal (transcrição, cortes ou "mais cortes"). */
export type CutsJobStatus = { kind: "transcricao" | "cortes" | "mais"; startedAt: number; stage: CutsProgressEvent["stage"] | null; percent: number | null };

export interface RessoaAPI {
  /** Transcrição guardada do vídeo (null se ainda não foi transcrito). */
  loadTranscript: (videoPath: string) => Promise<{ assetPath: string; videoType: CutsVideoType; words: { word: string; start: number; end: number }[]; edits?: CaptionEditsData; pauses?: { start: number; end: number }[] } | null>;
  /** Fase 5: guarda destaques e correções da legenda deste vídeo. */
  saveCaptionEdits: (request: { filepath: string; edits: CaptionEditsData }) => Promise<CaptionEditsData>;
  /** "Já tenho o corte": só transcreve o vídeo (sem gerar cortes), para legendar e editar. */
  transcribeVideo: (request: { filepath: string; title: string; duration: number; videoType?: string; transcription: "local" | "cloud" }) => Promise<{
    language: string | null;
    words: { word: string; start: number; end: number }[];
    speech: { start: number; end: number }[];
    silences: { start: number; end: number }[];
    /** Edições da legenda levadas para a transcrição nova (retranscrever). */
    edits?: CaptionEditsData;
  }>;
  /** Quadros pequenos (JPEG base64) do vídeo nos instantes pedidos — para achar o rosto. */
  faceFrames: (request: { filepath: string; times: number[]; crop?: { x: number; y: number; w: number; h: number } }) => Promise<{ t: number; jpeg: string | null }[]>;
  /** Recorte: vídeo só da pessoa (com alfa) de um trecho — quadros para a tela separar a pessoa, máscara de volta. */
  matteStart: (request: { filepath: string; start: number; duration: number; x: number; y: number; side: number }) => Promise<{ jobId: string; frames: number } | { asset: MediaAsset }>;
  matteRead: (jobId: string, max: number) => Promise<Uint8Array>;
  matteWrite: (jobId: string, masks: Uint8Array) => Promise<boolean>;
  matteFinish: (jobId: string) => Promise<MediaAsset>;
  matteCancel: (jobId: string) => Promise<boolean>;
  /** Transcrição no computador: disponível neste sistema? já baixada? */
  whisperStatus: () => Promise<WhisperStatus>;
  generateCuts: (request: CutsRequest) => Promise<CutsResult>;
  /** Publicar: escolhe a pasta e autoriza um arquivo .mp4 por nome (sem sobrescrever). */
  publishFolder: (names: string[]) => Promise<{ folder: string; paths: string[] } | null>;
  /** Fase 6b: imagem de cor sólida (painel/flash das transições), já importada. */
  solidAsset: (color: string) => Promise<import("../core/types").MediaAsset>;
  /** Fase 6c: som de efeito do banco (ReaCut ou sintetizado pelo Ressoa), já importado. */
  soundAsset: (soundId: string) => Promise<import("../core/types").MediaAsset>;
  /** Faixa CC0 incluída no app (aba Trilha), importada como mídia com o crédito. */
  bundledMusic: (trackId: string) => Promise<import("../core/types").MediaAsset>;
  /** Fase 7: biblioteca de overlays de transição da pessoa (convertidos para vídeo com alfa). */
  listOverlays: () => Promise<OverlayItem[]>;
  /** Escolhe vídeos (ou uma pasta) e converte; devolve a biblioteca inteira e o que falhou. */
  addOverlays: (from: "arquivos" | "pasta") => Promise<{ items: OverlayItem[]; added: number; failed: { name: string; reason: string }[] }>;
  removeOverlay: (id: string) => Promise<OverlayItem[]>;
  cancelOverlays: () => Promise<boolean>;
  onOverlaysProgress: (callback: (event: { done: number; total: number; name: string }) => void) => () => void;
  /** O overlay convertido, já importado como mídia do projeto. */
  overlayAsset: (id: string) => Promise<import("../core/types").MediaAsset>;
  /** Fontes do computador (instaladas) e as adicionadas pela pessoa (.ttf/.otf guardadas no app). */
  listFonts: () => Promise<FontsList>;
  addFonts: (from: "arquivos" | "pasta") => Promise<FontsList & { count: number }>;
  /** Bytes de uma fonte adicionada (a prévia registra com FontFace). */
  fontData: (file: string) => Promise<Uint8Array>;
  /** Fase 8: biblioteca de animações da pessoa (a pasta da fabrica dela). */
  piecesStatus: () => Promise<PiecesStatus>;
  connectPieces: () => Promise<PiecesStatus>;
  /** A IA escolhe as peças, os momentos (segundos do timeline) e os textos, seguindo o roteiro. */
  planPieces: (request: { words: { w: string; s: number; e: number }[]; brief: string; ids: string[]; density: "calma" | "media" | "intensa"; max: number }) => Promise<PiecePlanItem[]>;
  renderPiece: (request: { id: string; values: Record<string, unknown>; dur: number; theme: PieceThemeChoice }) => Promise<{ asset: import("../core/types").MediaAsset; duration: number; cues: { t: number; tipo: string }[]; alfa: boolean }>;
  cancelPieces: () => Promise<boolean>;
  onPiecesProgress: (callback: (event: { id: string; name: string; done: number; total: number }) => void) => () => void;
  /** Fase 5c: escolher referências de legenda (vídeos/imagens). */
  chooseReferences: () => Promise<ReferenceFile[]>;
  /** Fase 5c: a IA estuda as referências e devolve um modelo de legenda (bruto, validar no app). */
  studyCaptions: (request: { references: string[]; notes: string; base?: unknown; fonts?: string[] }) => Promise<{ template: unknown; reading: Record<string, string>; images: number }>;
  cancelStudy: () => Promise<boolean>;
  /** Estudar edição: a IA estuda vídeos de referência e devolve um modelo de edição (recorte + legenda; validar no app). */
  /** Modo local: chaves de IA guardadas neste computador (a tela só recebe o fim de cada uma). */
  aiKeysGet: () => Promise<Record<"GEMINI_API_KEY" | "ANTHROPIC_API_KEY" | "GROQ_API_KEY", string>>;
  aiKeysSet: (keys: Partial<Record<"GEMINI_API_KEY" | "ANTHROPIC_API_KEY" | "GROQ_API_KEY", string>>) => Promise<Record<"GEMINI_API_KEY" | "ANTHROPIC_API_KEY" | "GROQ_API_KEY", string>>;
  studyEdit: (request: { references: string[]; notes: string; fonts?: string[] }) => Promise<{ template: unknown; reading: Record<string, string>; images: number; videos?: number }>;
  /** A IA escolhe os trechos de um corte para a legenda especial (palavras e tempos do corte). */
  captionMoments: (request: { words: { w: string; s: number; e: number }[]; max: number; style: string }) => Promise<{ start: number; end: number; why: string }[]>;
  /** "Mais cortes": outros trechos do mesmo vídeo, sem repetir os já sugeridos. */
  moreCuts: (request: { filepath: string; count: number }) => Promise<CutsResult>;
  cancelCuts: () => Promise<boolean>;
  /** O que está rodando agora (null se nada). */
  cutsStatus: () => Promise<CutsJobStatus | null>;
  onCutsProgress: (callback: (event: CutsProgressEvent) => void) => () => void;
  licenseStatus: () => Promise<RessoaLicenseState>;
  activateLicense: (accessToken: string) => Promise<RessoaLicenseState>;
  deactivateLicense: () => Promise<RessoaLicenseState>;
  onLicenseChange: (callback: (state: RessoaLicenseState) => void) => () => void;
  downloadYoutube: (request: YoutubeDownloadRequest) => Promise<YoutubeDownloadResult>;
  cancelYoutube: () => Promise<boolean>;
  updateYtDlp: () => Promise<string>;
  onYoutubeProgress: (callback: (event: YoutubeProgressEvent) => void) => () => void;
}

declare global {
  interface Window {
    ressoaAPI?: RessoaAPI;
  }
}
