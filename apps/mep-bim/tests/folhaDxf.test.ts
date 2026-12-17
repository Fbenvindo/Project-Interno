import { describe, expect, it } from "vitest";
import { foldMarks, FOLDS, renderSheetViews, SHEETS } from "../src/core/plan/sheet";
import { DEFAULT_TITLE_BLOCK } from "../src/core/plan/titleLayout";
import { sheetSvgToDxf } from "../src/core/plan/svgToDxf";
import { readDxf } from "../src/core/dxf/readDxf";

const info = {
  projeto: "",
  conteudo: "",
  responsavel: "",
  data: "",
  folha: "",
  revisao: "",
  stamp: { values: { cliente: "ACME ÇÃO", titulo1: "PLANTA BAIXA", folha: "01/02" }, revisions: [{ rev: "R00", data: "01/12/2026", descricao: "EMISSÃO INICIAL" }], logos: {} },
};

describe("folha: dobras, carimbo padrão e DXF", () => {
  it("dobras da NBR 16752 somam o formato e deixam painéis de até 210 × 297", () => {
    for (const f of ["A0", "A1", "A2", "A3"] as const) {
      const F = FOLDS[f]!;
      const xs = [0, ...F.v, SHEETS[f].w];
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(210);
      const ys = [0, ...F.h, SHEETS[f].h];
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeLessThanOrEqual(297);
      expect(ys[ys.length - 1] - ys[ys.length - 2]).toBe(297); // painel de baixo (com o carimbo) com 297
      expect(xs[xs.length - 1] - xs[xs.length - 2]).toBeLessThanOrEqual(192); // painel da frente
    }
    expect(foldMarks("A4")).toBe("");
    expect(renderSheetViews([], "A1", info).svg).toContain('id="dobras"');
    expect(renderSheetViews([], "A1", info, null, null, { folds: false }).svg).not.toContain('id="dobras"');
  });

  it("carimbo padrão preenche os campos e a folha vira DXF em mm", () => {
    const r = renderSheetViews([{ id: "v", title: "PLANTA", subtitle: "ESCALA 1:50", image: { href: "data:image/png;base64,AA", widthMm: 200, aspect: 2 } }], "A1", info, DEFAULT_TITLE_BLOCK);
    expect(r.svg).toContain(">ACME ÇÃO<");
    expect(r.svg).toContain(">PLANTA BAIXA<");
    expect(r.svg).toContain(">EMISSÃO INICIAL<");
    const dxf = sheetSvgToDxf(r.svg, SHEETS.A1.h);
    const d = readDxf(dxf);
    const texts = d.items.filter((i) => i.k === "tx").map((i) => (i.k === "tx" ? i.text : ""));
    expect(texts).toContain("ACME ÇÃO");
    expect(texts).toContain("PLANTA BAIXA");
    expect(texts).toContain("PLANTA");
    const layers = new Set(d.items.map((i) => i.layer));
    for (const l of ["FOLHA", "CARIMBO", "DOBRAS", "IMAGENS", "VISTA-1"]) expect(layers).toContain(l);
    // Quadro: de 25 a 831 em x, 10 a 584 em y (Y para cima no DXF).
    const xs = d.items.flatMap((i) => (i.k === "pl" ? i.pts.map((p) => p[0]) : []));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(841);
    // Carimbo no canto inferior direito.
    const cli = d.items.find((i) => i.k === "tx" && i.text === "ACME ÇÃO");
    expect(cli && cli.k === "tx" && cli.p[0] > 600 && cli.p[1] < 120).toBe(true);
  });

  it("DWG/DXF da folha: limite do papel, fonte Arial e sem texto duplicado do halo", () => {
    const r = renderSheetViews([{ id: "v", title: "COBERTURA — PARTE 2", subtitle: "ESCALA 1:50", image: { href: "data:image/png;base64,AA", widthMm: 200, aspect: 2 } }], "A1", info, DEFAULT_TITLE_BLOCK);
    const dxf = sheetSvgToDxf(r.svg, SHEETS.A1.h);
    // Estilo STANDARD em Arial (TrueType): o travessão sai como travessão, não "?".
    expect(dxf).toMatch(/\nSTYLE\n2\nSTANDARD\n[\s\S]*?\n3\narial\.ttf\n/);
    expect(dxf).toContain("COBERTURA \\U+2014 PARTE 2");
    const d = readDxf(dxf);
    const edge = d.items.find((i) => i.layer === "FOLHA-LIMITE");
    expect(edge && edge.k === "pl" ? edge.pts.slice(0, 4) : null).toEqual([[0, 594], [841, 594], [841, 0], [0, 0]]);
    // Texto com halo branco (legibilidade na tela) vira um texto só.
    const halo =
      '<svg><text x="10" y="10" font-size="3" fill="#000" stroke="#ffffff" stroke-width="1" paint-order="stroke">T1</text><text x="10" y="10" font-size="3" fill="#000">T1</text></svg>';
    expect(readDxf(sheetSvgToDxf(halo, 100)).items.filter((i) => i.k === "tx")).toHaveLength(1);
  });
});

describe("título das vistas na folha", () => {
  const vp = { id: "v1", title: "PLANTA", subtitle: "ESCALA 1:50", image: { href: "data:image/png;base64,AAAA", aspect: 2, widthMm: 200 } };
  const titleOf = (svg: string) => svg.match(/<text x="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>PLANTA<\/text>/)!;
  it("à esquerda por padrão (alinhado à borda esquerda da vista); centro e direita como opção", () => {
    const r = renderSheetViews([vp], "A1", info);
    const t = titleOf(r.svg);
    expect(t[2]).toBe("start");
    expect(Number(t[1])).toBeCloseTo(r.viewports[0].x, 1);
    const d = renderSheetViews([vp], "A1", info, null, null, { caption: "direita" });
    expect(titleOf(d.svg)[2]).toBe("end");
    expect(Number(titleOf(d.svg)[1])).toBeCloseTo(d.viewports[0].x + d.viewports[0].w, 1);
    expect(titleOf(renderSheetViews([vp], "A1", info, null, null, { caption: "centro" }).svg)[2]).toBe("middle");
  });
});

describe("folha grande", () => {
  it("exporta 300 mil linhas sem estourar a pilha", () => {
    const lines: string[] = [];
    for (let i = 0; i < 300000; i++) lines.push(`<line x1="${i % 800}" y1="10" x2="${(i % 800) + 1}" y2="20" stroke="#000"/>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 841 594"><g id="planta">${lines.join("")}</g></svg>`;
    const dxf = sheetSvgToDxf(svg, 594);
    expect(dxf.match(/\nLINE\n/g)?.length).toBe(300000);
    expect(dxf.endsWith("0\nENDSEC\n0\nEOF\n")).toBe(true);
  });
});
