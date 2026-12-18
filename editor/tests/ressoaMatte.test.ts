import { describe, expect, it } from "vitest";
import { decodeArgs, encodeArgs, matteKey, parseMatteRequest } from "../electron/ressoa/matte";

// RESSOA: vídeo só da pessoa (pessoa saindo da caixa do Recorte) — o pedido que chega da tela é conferido aqui.

const allowed = (file: unknown): file is string => file === "C:\\v\\culto.mp4";
const ok = { filepath: "C:\\v\\culto.mp4", start: 12.5, duration: 30, x: 420, y: 0, side: 1080 };

describe("pedido do vídeo da pessoa", () => {
  it("aceita um trecho válido de um vídeo autorizado", () => {
    expect(parseMatteRequest(ok, allowed)).toEqual(ok);
  });

  it("recusa vídeo não autorizado, trecho longo demais e área inválida", () => {
    expect(() => parseMatteRequest({ ...ok, filepath: "C:\\outro.mp4" }, allowed)).toThrow(/não autorizado/);
    expect(() => parseMatteRequest({ ...ok, duration: 500 }, allowed)).toThrow(/até 180 s/);
    expect(() => parseMatteRequest({ ...ok, duration: 0 }, allowed)).toThrow();
    expect(() => parseMatteRequest({ ...ok, x: -1 }, allowed)).toThrow(/Área/);
    expect(() => parseMatteRequest({ ...ok, side: 10.5 }, allowed)).toThrow(/Área/);
  });

  it("o ffmpeg lê e grava o mesmo quadrado do mesmo trecho; o arquivo sai com alfa (VP9)", () => {
    const dec = decodeArgs(ok).join(" ");
    const enc = encodeArgs(ok, "C:\\out.webm").join(" ");
    for (const args of [dec, enc]) {
      expect(args).toContain("-ss 12.500 -t 30.000");
      expect(args).toContain("crop=1080:1080:420:0");
    }
    expect(dec).toContain("-pix_fmt rgba");
    expect(enc).toContain("alphamerge");
    expect(enc).toContain("-c:v libvpx-vp9 -pix_fmt yuva420p");
  });

  it("mesmo trecho = mesmo arquivo guardado; trecho diferente = outro", () => {
    expect(matteKey(ok, 1, 2)).toBe(matteKey({ ...ok }, 1, 2));
    expect(matteKey(ok, 1, 2)).not.toBe(matteKey({ ...ok, x: 421 }, 1, 2));
    expect(matteKey(ok, 1, 2)).not.toBe(matteKey(ok, 2, 2));
    expect(matteKey(ok, 1, 2)).toMatch(/^[a-f0-9]{24}$/);
  });
});
