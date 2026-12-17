// RESSOA: partes puras do download do YouTube (yt-dlp).
import { describe, expect, it } from "vitest";
import {
  DONE_PREFIX, PROGRESS_PREFIX, buildDownloadArgs, friendlyError, isHttpUrl, normalizeUrl,
  parseLine, parseSha256Sums, ytDlpAssetName,
} from "../electron/ressoa/youtube/ytdlp";

const base = {
  url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
  outputDir: "C:\\Videos\\Ressoa",
  ffmpegPath: "C:\\ff\\ffmpeg.exe",
  denoPath: "C:\\deno\\deno.exe",
  maxHeight: 1080,
  cookies: { mode: "none" as const },
};

describe("url", () => {
  it("normalizes pasted links and accepts only http(s) hosts", () => {
    expect(normalizeUrl(' "youtube.com/watch?v=x" ')).toBe("https://youtube.com/watch?v=x");
    expect(isHttpUrl("youtu.be/abc")).toBe(true);
    expect(isHttpUrl("C:\\videos\\a.mp4")).toBe(false);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isHttpUrl("https://exa mple.com")).toBe(false);
    expect(isHttpUrl("")).toBe(false);
  });
});

describe("buildDownloadArgs", () => {
  it("puts the URL after -- and hardens yt-dlp", () => {
    const args = buildDownloadArgs(base);
    expect(args.slice(-2)).toEqual(["--", base.url]);
    for (const flag of ["--ignore-config", "--no-plugin-dirs", "--no-playlist", "--windows-filenames"]) expect(args).toContain(flag);
    expect(args[args.indexOf("--encoding") + 1]).toBe("utf-8");
    expect(args[args.indexOf("--playlist-items") + 1]).toBe("1");
    expect(args[args.indexOf("--ffmpeg-location") + 1]).toBe(base.ffmpegPath);
    expect(args[args.indexOf("--js-runtimes") + 1]).toBe(`deno:${base.denoPath}`);
    expect(args[args.indexOf("-S") + 1]).toBe("res:1080,vcodec:h264,fps,br");
    expect(args).not.toContain("--cookies-from-browser");
  });

  it("uses best quality when maxHeight is 0 and browser cookies when asked", () => {
    const args = buildDownloadArgs({ ...base, maxHeight: 0, cookies: { mode: "browser", browser: "firefox" } });
    expect(args[args.indexOf("-S") + 1]).toBe("res,vcodec:h264,fps,br");
    expect(args[args.indexOf("--cookies-from-browser") + 1]).toBe("firefox");
  });

  it("rejects invalid links", () => {
    expect(() => buildDownloadArgs({ ...base, url: "--exec=calc" })).toThrow(/link válido/);
  });
});

describe("parseLine", () => {
  it("parses progress, falling back to the size estimate", () => {
    expect(parseLine(`${PROGRESS_PREFIX}|50|NA|200|1000|12|137`)).toEqual({
      type: "progress", downloaded: 50, total: 200, percent: 25, speed: 1000, eta: 12, formatId: "137",
    });
  });

  it("parses the final info, merge stage and ignores noise", () => {
    expect(parseLine(`${DONE_PREFIX} {"title":"Ação","filepath":"C:\\\\v.mp4"}`)).toEqual({ type: "done", info: { title: "Ação", filepath: "C:\\v.mp4" } });
    expect(parseLine("[Merger] Merging formats into x.mp4")).toEqual({ type: "stage", stage: "merging" });
    expect(parseLine("[youtube] extracting")).toBeNull();
    expect(parseLine(`${DONE_PREFIX} {broken`)).toBeNull();
  });
});

describe("friendlyError", () => {
  it("explains common YouTube failures in Portuguese", () => {
    expect(friendlyError("Sign in to confirm you're not a bot", { cookiesMode: "none", platform: "win32" })).toMatch(/robô.*cookies/);
    expect(friendlyError("ERROR: Failed to decrypt with DPAPI", { cookiesMode: "browser", platform: "win32" })).toMatch(/Firefox/);
    expect(friendlyError("ERROR: Video unavailable", { cookiesMode: "none", platform: "win32" })).toMatch(/indisponível/);
    expect(friendlyError("a\nb\nc\nd", { cookiesMode: "none", platform: "win32" })).toBe("Falha ao baixar o vídeo.\nb\nc\nd");
  });
});

describe("binaries", () => {
  it("maps platforms to official yt-dlp assets and parses checksums", () => {
    expect(ytDlpAssetName("win32", "x64")).toBe("yt-dlp.exe");
    expect(ytDlpAssetName("darwin", "arm64")).toBe("yt-dlp_macos");
    expect(() => ytDlpAssetName("aix", "ppc64")).toThrow(/não suportada/);
    expect(parseSha256Sums("ABC  yt-dlp.exe\n\ndef  yt-dlp_macos\n").get("yt-dlp.exe")).toBe("abc");
  });
});
