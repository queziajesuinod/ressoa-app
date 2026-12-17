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
  /** "local" = whisper.cpp neste computador (grátis); "cloud" = servidor do Ressoa. */
  transcription: CutsTranscription;
}

export type CutsTranscription = "local" | "cloud";

export interface ReferenceFile {
  path: string;
  name: string;
  kind: "video" | "imagem";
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
  cuts: { start: number; end: number; title: string }[];
  /** Momentos de fala (sem louvor cantado nem vídeos informativos), em segundos do vídeo original. */
  speech: { start: number; end: number }[];
}

export type CutsProgressEvent = { stage: "setup" | "audio" | "speech" | "transcribe" | "suggest"; percent?: number };

export interface RessoaAPI {
  /** Transcrição guardada do vídeo (null se ainda não foi transcrito). */
  loadTranscript: (videoPath: string) => Promise<{ assetPath: string; videoType: CutsVideoType; words: { word: string; start: number; end: number }[]; edits?: CaptionEditsData } | null>;
  /** Fase 5: guarda destaques e correções da legenda deste vídeo. */
  saveCaptionEdits: (request: { filepath: string; edits: CaptionEditsData }) => Promise<CaptionEditsData>;
  /** Transcrição no computador: disponível neste sistema? já baixada? */
  whisperStatus: () => Promise<WhisperStatus>;
  generateCuts: (request: CutsRequest) => Promise<CutsResult>;
  /** Fase 5c: escolher referências de legenda (vídeos/imagens). */
  chooseReferences: () => Promise<ReferenceFile[]>;
  /** Fase 5c: a IA estuda as referências e devolve um modelo de legenda (bruto, validar no app). */
  studyCaptions: (request: { references: string[]; notes: string; base?: unknown; fonts?: string[] }) => Promise<{ template: unknown; reading: Record<string, string>; images: number }>;
  cancelStudy: () => Promise<boolean>;
  /** "Mais cortes": outros trechos do mesmo vídeo, sem repetir os já sugeridos. */
  moreCuts: (request: { filepath: string; count: number }) => Promise<CutsResult>;
  cancelCuts: () => Promise<boolean>;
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
