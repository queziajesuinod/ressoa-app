// RESSOA: editor em português (padrão) e fontes do computador.
import { describe, expect, it } from "vitest";
import { toPortuguese, translateUI } from "../src/i18n/uiTranslation";
import { localizeMessage } from "../src/i18n/messages";
import { DEFAULT_LANGUAGE, detectLanguage } from "../src/i18n/languageStore";
import { PT_BR_UI, PT_BR_UI_TEMPLATES } from "../src/i18n/locales/ptBR-ui";
import { ptBR } from "../src/i18n/locales/pt-BR";
import { en } from "../src/i18n/locales/en";
import { fontGroups } from "../src/ressoa/captions/userFonts";
import { familyFromFile } from "../electron/ressoa/fonts";
import { themeCss, DEFAULT_THEME } from "../electron/ressoa/pieces/theme";

describe("português", () => {
  it("é o padrão do app; inglês do sistema não troca", () => {
    expect(DEFAULT_LANGUAGE).toBe("pt-BR");
    expect(detectLanguage(["pt-BR"])).toBe("pt-BR");
    expect(detectLanguage(["en-US"])).toBe("pt-BR");
    expect(detectLanguage(["zh-CN"])).toBe("zh-CN");
  });

  it("frases fixas e com variáveis saem em português; o desconhecido fica como está", () => {
    expect(translateUI("导出视频", "Export video", "pt-BR")).toBe(PT_BR_UI["Export video"]);
    expect(translateUI("导出视频", "Export video", "zh-CN")).toBe("导出视频");
    expect(translateUI("导出视频", "Export video", "en")).toBe("Export video");
    const [model, portuguese] = Object.entries(PT_BR_UI_TEMPLATES).find(([k]) => /^[^{]*[A-Za-z]{3}[^{]*\{0\}[^{]*$/.test(k))!;
    const filled = model.replace("{0}", "42");
    expect(toPortuguese(filled)).toBe(portuguese.replace("{0}", "42"));
    expect(toPortuguese("Texto que não existe no dicionário")).toBe("Texto que não existe no dicionário");
  });

  it("todo modelo traduzido mantém os mesmos {0}, {1}…", () => {
    for (const [k, v] of Object.entries(PT_BR_UI_TEMPLATES)) {
      expect((v.match(/\{\d+\}/g) ?? []).sort(), k).toEqual((k.match(/\{\d+\}/g) ?? []).sort());
    }
  });

  it("o dicionário de chaves tem todas as chaves do inglês", () => {
    expect(Object.keys(ptBR).sort()).toEqual(Object.keys(en).sort());
  });

  it("erro do ffprobe escolhido aparece em português (inclusive dentro do erro do Electron)", () => {
    const chinese = "所选 ffprobe 不可用，请在设置中重新选择可执行文件。";
    expect(localizeMessage(chinese, "pt-BR")).toBe("O ffprobe escolhido não está disponível. Escolha o programa ffprobe de novo em Configurações → Ferramentas de mídia.");
    expect(localizeMessage(`Error invoking remote method 'import-media': Error: ${chinese}`, "pt-BR"))
      .toContain("O ffprobe escolhido não está disponível.");
  });

  it("mensagens de erro do editor (em chinês) aparecem em português", () => {
    const chinese = "请先选择关键帧";
    expect(localizeMessage(chinese, "en")).toBe("Select keyframes first.");
    expect(localizeMessage(chinese, "pt-BR")).toBe(PT_BR_UI["Select keyframes first."]);
  });
});

describe("fontes do computador", () => {
  it("grupos: as do Ressoa primeiro, depois as suas, depois as instaladas (sem repetir)", () => {
    const groups = fontGroups({ system: ["Arial", "Inter", "Georgia"], added: [{ family: "Bebas Neue", file: "BebasNeue-Regular.ttf" }] });
    expect(groups.map((g) => g.label)).toEqual(["Fontes do Ressoa", "Suas fontes", "Fontes do computador"]);
    expect(groups[2].families).toEqual(["Arial", "Georgia"]); // Inter já é do Ressoa
  });

  it("nome legível a partir do arquivo", () => {
    expect(familyFromFile("BebasNeue-Regular.ttf")).toBe("Bebas Neue");
    expect(familyFromFile("Montserrat[wght].ttf")).toBe("Montserrat");
  });

  it("animações: fonte instalada usa local(); arquivo usa url()", () => {
    const css = themeCss({ ...DEFAULT_THEME, fonts: { titulo: { family: "Georgia", url: null }, texto: { family: "Bebas Neue", url: "file:///C:/f/BebasNeue.ttf" } } }, null, () => null);
    expect(css).toContain("src:local(\"Georgia\")");
    expect(css).toContain("src:url(\"file:///C:/f/BebasNeue.ttf\")");
  });
});
