// RESSOA (Fase 2b): separar fala de canto pelo volume (regra simples).
import { describe, expect, it } from "vitest";
import { classifySeconds, createTimeMap, FRAME_SECONDS, speechRegions, speechSelectFilter, subtractRanges } from "../electron/ressoa/cuts/speechDetect";

const PER_SECOND = Math.round(1 / FRAME_SECONDS);

// Fala: sílabas (~250 ms alto) e pausas curtas (~150 ms baixo), com variação.
function speech(seconds: number, base = -18): number[] {
  const out: number[] = [];
  for (let i = 0; i < seconds * PER_SECOND; i += 1) {
    const phase = i % 8;
    out.push(phase < 5 ? base + ((i * 7) % 5) : base - 28);
  }
  return out;
}

// Louvor com banda: som contínuo, volume quase constante.
function music(seconds: number, base = -14): number[] {
  return Array.from({ length: seconds * PER_SECOND }, (_, i) => base + Math.sin(i / 3) * 2);
}

const silence = (seconds: number) => Array.from({ length: seconds * PER_SECOND }, () => -70);

describe("classifySeconds + speechRegions", () => {
  it("keeps preaching and drops worship songs", () => {
    // 0-120 louvor, 120-420 pregação, 420-540 louvor, 540-700 pregação
    const levels = [...music(120), ...speech(300), ...music(120), ...speech(160)];
    const regions = speechRegions(classifySeconds(levels));
    expect(regions).toHaveLength(2);
    expect(regions[0].start).toBeGreaterThanOrEqual(115);
    expect(regions[0].start).toBeLessThanOrEqual(125);
    expect(regions[0].end).toBeGreaterThanOrEqual(415);
    expect(regions[0].end).toBeLessThanOrEqual(425);
    expect(regions[1].start).toBeGreaterThanOrEqual(535);
    expect(regions[1].end).toBeGreaterThanOrEqual(695);
  });

  it("keeps short music bursts inside a sermon as part of the speech", () => {
    const levels = [...speech(200), ...music(8), ...speech(200)];
    const regions = speechRegions(classifySeconds(levels));
    expect(regions).toHaveLength(1);
    expect(regions[0].end - regions[0].start).toBeGreaterThan(400);
  });

  it("drops isolated short speech between songs and pure silence", () => {
    const levels = [...music(100), ...speech(8), ...music(100), ...silence(60)];
    expect(speechRegions(classifySeconds(levels))).toEqual([]);
  });
});

describe("speechSelectFilter + createTimeMap", () => {
  const regions = [{ start: 120, end: 420 }, { start: 540, end: 700 }];

  it("builds an ffmpeg filter that keeps only speech", () => {
    expect(speechSelectFilter(regions)).toBe("aselect='between(t,120.000,420.000)+between(t,540.000,700.000)',asetpts=N/SR/TB");
  });

  it("maps times of the joined speech audio back to the original video", () => {
    const toOriginal = createTimeMap(regions);
    expect(toOriginal(0)).toBe(120);
    expect(toOriginal(299)).toBe(419);
    expect(toOriginal(300)).toBe(540);
    expect(toOriginal(310.5)).toBe(550.5);
    expect(toOriginal(10000)).toBe(700);
  });
});

describe("subtractRanges", () => {
  it("removes informative videos from the speech moments", () => {
    expect(subtractRanges([{ start: 100, end: 400 }], [{ start: 150, end: 200 }, { start: 390, end: 500 }]))
      .toEqual([{ start: 100, end: 150 }, { start: 200, end: 390 }]);
    expect(subtractRanges([{ start: 0, end: 10 }], [{ start: 0, end: 10 }])).toEqual([]);
  });
});
