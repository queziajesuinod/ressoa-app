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

export interface RessoaAPI {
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
