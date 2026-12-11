import { describe, expect, it } from "vitest";
import { nextRevision, parseTitleLayout, renderTitleLayout, stampValues, visibleRevisions, type TitleLayout } from "../src/core/plan/titleLayout";
import { renderSheetViews } from "../src/core/plan/sheet";

// Modelo fictício (não é o carimbo de nenhum escritório).
const L: TitleLayout = {
  width: 100,
  height: 60,
  lines: [[0, 0, 100, 0], [0, 20, 100, 20]],
  labels: [{ x: 1, y: 23, text: "CLIENTE", size: 2 }],
  fields: [
    { key: "cliente", x: 1, y: 30, size: 5, maxW: 40 },
    { key: "revisao", x: 90, y: 30, size: 5, anchor: "middle" },
    { key: "escala", x: 90, y: 50, size: 3, anchor: "middle" },
    { key: "responsavel", x: 1, y: 50, size: 3 },
  ],
  logos: [{ key: "logoCliente", x: 60, y: 22, w: 30, h: 10 }],
  revisions: { bottom: 20, rowH: 5, rows: 2, size: 3, cols: [{ key: "rev", x: 5, anchor: "middle" }, { key: "descricao", x: 12 }] },
};

describe("carimbo padronizado", () => {
  it("campos do projeto e da folha, com o padrão do projeto nas pessoas e a revisão pela tabela", () => {
    const v = stampValues({ cliente: "ACME", responsavel: "Eng. A" }, { revisoes: [{ rev: "R00", data: "1", descricao: "a" }, { rev: "R01", data: "2", descricao: "b" }] }, { escala: "1:50", arquivo: "X-101" });
    expect(v.cliente).toBe("ACME");
    expect(v.responsavel).toBe("Eng. A");
    expect(v.revisao).toBe("R01");
    expect(v.arquivo).toBe("X-101");
    expect(stampValues({ responsavel: "Eng. A" }, { responsavel: "Eng. B", arquivo: "Y" }, { escala: "" }).responsavel).toBe("Eng. B");
  });

  it("revisões de baixo para cima; só as mais recentes que cabem", () => {
    const revs = ["R00", "R01", "R02"].map((rev) => ({ rev, data: "", descricao: rev === "R00" ? "EMISSÃO INICIAL" : "" }));
    expect(visibleRevisions(revs, 2).map((r) => r.rev)).toEqual(["R01", "R02"]);
    const svg = renderTitleLayout(L, { values: {}, revisions: revs, logos: {} });
    const y = (rev: string) => Number(new RegExp(`y="([\\d.]+)"[^>]*>${rev}<`).exec(svg)![1]);
    expect(svg).not.toContain(">R00<");
    expect(y("R01")).toBeGreaterThan(y("R02")); // a mais nova fica acima
    expect(nextRevision(revs)).toBe("R03");
    expect(nextRevision([])).toBe("R00");
  });

  it("texto longo é comprimido na célula e o logo entra sem distorcer", () => {
    const svg = renderTitleLayout(L, { values: { cliente: "UM CLIENTE COM NOME MUITO GRANDE" }, revisions: [], logos: { logoCliente: "data:image/png;base64,AAAA" } });
    expect(svg).toContain('textLength="40"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
  });

  it("entra na folha com a escala das vistas", () => {
    const { layout } = parseTitleLayout(JSON.stringify({ nome: "Teste", layout: L }));
    const info = { projeto: "", conteudo: "", responsavel: "", data: "", folha: "", revisao: "", stamp: { values: { cliente: "ACME" }, revisions: [], logos: {} } };
    const r = renderSheetViews([], "A1", info, { id: "t", name: "Teste", kind: "layout", layout, content: "", viewBox: [0, 0, 100, 60], width: 100, height: 60 });
    expect(r.svg).toContain(">ACME<");
    expect(r.svg).toContain(">INDICADAS<");
  });
});
