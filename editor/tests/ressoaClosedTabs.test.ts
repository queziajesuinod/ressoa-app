// RESSOA: fechar a aba de um corte na linha do tempo e abrir de novo pela galeria.
import { describe, expect, it } from "vitest";
import { closeTab, reopenTab, visibleTabs } from "../src/ressoa/workspace/closedTabs";

const labels = [{ id: "c1" }, { id: "c2" }, { id: "c3" }, { id: "full" }];

describe("abas fechadas", () => {
  it("a aba fechada some da linha do tempo, mas a aberta sempre aparece", () => {
    expect(visibleTabs(labels, ["c2"], "c1").map((l) => l.id)).toEqual(["c1", "c3", "full"]);
    expect(visibleTabs(labels, ["c2"], "c2").map((l) => l.id)).toEqual(["c1", "c2", "c3", "full"]);
  });

  it("fechar outra aba não troca o corte aberto", () => {
    expect(closeTab(labels, [], "c3", "c1")).toEqual({ closed: ["c3"], open: null });
  });

  it("fechar a aba aberta abre a vizinha da direita (ou da esquerda, na última)", () => {
    expect(closeTab(labels, [], "c2", "c2")).toEqual({ closed: ["c2"], open: "c3" });
    expect(closeTab(labels, ["c3"], "full", "full")).toEqual({ closed: ["c3", "full"], open: "c2" });
  });

  it("a última aba que sobra não fecha", () => {
    const closed = ["c2", "c3", "full"];
    expect(closeTab(labels, closed, "c1", "c1")).toEqual({ closed, open: null });
  });

  it("abrir de novo (clique duplo na galeria) põe a aba de volta", () => {
    expect(reopenTab(["c2", "c3"], "c2")).toEqual(["c3"]);
    expect(reopenTab(["c3"], "c1")).toEqual(["c3"]);
  });
});
