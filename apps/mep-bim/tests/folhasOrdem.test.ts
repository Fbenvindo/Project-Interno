import { describe, expect, it } from "vitest";
import { sortSheets } from "../src/renderer/src/shell/VistasBrowser";
import { viewSubtitle } from "../src/core/viewDrawing";
import { renderSheetViews } from "../src/core/plan/sheet";

describe("folhas: ordem no navegador e textos da folha", () => {
  const sheets = [
    "CSP-Z6-MOR-ELE-PB-001",
    "CSP-Z6-MOR-ELE-PB-002",
    "CSP-Z6-MOR-ELE-PB-101",
    "CSP-Z6-MOR-ELE-PB-003",
    "FOLHA 10",
    "FOLHA 2",
  ].map((name) => ({ name }));
  it("crescente e decrescente pelo nome (números em ordem numérica); criação mantém a ordem", () => {
    const names = (o: "criacao" | "asc" | "desc") =>
      sortSheets(sheets, o).map((s) => s.name);
    expect(names("criacao")).toEqual(sheets.map((s) => s.name));
    expect(names("asc")).toEqual([
      "CSP-Z6-MOR-ELE-PB-001",
      "CSP-Z6-MOR-ELE-PB-002",
      "CSP-Z6-MOR-ELE-PB-003",
      "CSP-Z6-MOR-ELE-PB-101",
      "FOLHA 2",
      "FOLHA 10",
    ]);
    expect(names("desc")).toEqual([...names("asc")].reverse());
  });

  it("escala da vista sem a altura de corte; sem o texto 'Gerado pelo SmartEasyBIM'", () => {
    expect(
      viewSubtitle({
        id: "p1",
        name: "Planta",
        kind: "planta",
        section: "documentacao",
        storey: "T",
        scale: 50,
        cutHeight: 1.2,
      }),
    ).toBe("ESCALA 1:50");
    expect(
      viewSubtitle({
        id: "a1",
        name: "Amp",
        kind: "ampliacao",
        section: "documentacao",
        storey: "T",
        scale: 25,
      }),
    ).toBe("ESCALA 1:25");
    const info = {
      projeto: "",
      conteudo: "",
      responsavel: "",
      data: "",
      folha: "",
      revisao: "",
    };
    expect(renderSheetViews([], "A1", info).svg).not.toContain("Gerado pelo");
  });
});
