import { describe, expect, it } from "vitest";
import { binaryDxfToText, isBinaryDxf, parseDxfTemplate } from "../src/core/plan/titleBlock";
import { layoutFromSvgTemplate, renderTitleLayout } from "../src/core/plan/titleLayout";

// Carimbo de teste desenhado com os nomes dos campos no lugar dos valores (R2010, mm).
const ents: [number, string | number][] = [];
const line = (x1: number, y1: number, x2: number, y2: number) => ents.push([0, "LINE"], [8, "0"], [10, x1], [20, y1], [11, x2], [21, y2]);
const text = (x: number, y: number, h: number, s: string) => ents.push([0, "TEXT"], [8, "0"], [10, x], [20, y], [40, h], [1, s]);
// Contorno 100 × 60 e divisões: revisões (2 linhas de 5) em cima, cliente, título/folha embaixo.
line(0, 0, 100, 0);
line(100, 0, 100, 60);
line(100, 60, 0, 60);
line(0, 60, 0, 0);
line(0, 55, 100, 55);
line(0, 50, 100, 50);
line(0, 45, 100, 45);
line(20, 45, 20, 60);
line(0, 30, 100, 30);
line(70, 0, 70, 30);
text(2, 46, 2.5, "R00");
text(22, 46, 2.5, "EMISSÃO INICIAL");
text(2, 41, 1.2, "CLIENTE");
text(2, 34, 3, "CLIENTE");
text(60, 34, 3, "LOGO DO CLIENTE");
text(2, 26, 1.2, "TÍTULO DO DESENHO");
text(2, 20, 3, "TÍTULO 1");
text(72, 26, 1.2, "FOLHA");
text(72, 20, 3, "FOLHA");
const pairs: [number, string | number][] = [[0, "SECTION"], [2, "HEADER"], [9, "$INSUNITS"], [70, 4], [0, "ENDSEC"], [0, "SECTION"], [2, "ENTITIES"], ...ents, [0, "ENDSEC"], [0, "EOF"]];

/** Codifica em DXF binário (código em 2 bytes; double, int16 ou string terminada em zero). */
function toBinary(ps: [number, string | number][]): Uint8Array {
  const parts: number[] = [..."AutoCAD Binary DXF\r\n\x1a\0"].map((c) => c.charCodeAt(0));
  for (const [code, v] of ps) {
    parts.push(code & 255, code >> 8);
    if ((code >= 10 && code <= 59) || (code >= 110 && code <= 149)) {
      const b = new DataView(new ArrayBuffer(8));
      b.setFloat64(0, Number(v), true);
      for (let i = 0; i < 8; i++) parts.push(b.getUint8(i));
    } else if (code >= 60 && code <= 79) {
      parts.push(Number(v) & 255, (Number(v) >> 8) & 255);
    } else {
      parts.push(...new TextEncoder().encode(String(v)), 0);
    }
  }
  return new Uint8Array(parts);
}
const ascii = pairs.map(([c, v]) => `${c}\n${v}`).join("\n");

describe("carimbo em DXF", () => {
  it("lê DXF binário igual ao ASCII", () => {
    const bin = toBinary(pairs);
    expect(isBinaryDxf(bin)).toBe(true);
    expect(isBinaryDxf(new TextEncoder().encode(ascii))).toBe(false);
    const a = parseDxfTemplate(ascii);
    const b = parseDxfTemplate(binaryDxfToText(bin));
    // Contorno de 100 × 60 mm (mais a folga do traço).
    expect(b.width).toBeCloseTo(101, 0);
    expect(b.height).toBeCloseTo(61, 0);
    expect(b.content).toBe(a.content);
    expect(b.content).toContain("EMISSÃO INICIAL");
  });

  it("vira carimbo padronizado: campos, rótulos, logo e tabela de revisões", () => {
    const r = parseDxfTemplate(binaryDxfToText(toBinary(pairs)));
    const L = layoutFromSvgTemplate(r.content, r.viewBox)!;
    expect(L.fields.map((f) => f.key).sort()).toEqual(["cliente", "folha", "titulo1"]);
    // Os textos menores com o mesmo nome continuam como rótulos.
    expect(L.labels.map((l) => l.text).sort()).toEqual(["CLIENTE", "FOLHA", "TÍTULO DO DESENHO"]);
    expect(L.logos).toHaveLength(1);
    expect(L.logos[0].key).toBe("logoCliente");
    // Revisões: a linha de exemplo e as duas acima (passo de 5 mm), de baixo para cima.
    expect(L.revisions).toMatchObject({ rows: 3, rowH: 5 });
    expect(L.revisions!.bottom).toBeCloseTo(15.5);
    expect(L.revisions!.cols.map((c) => c.key)).toEqual(["rev", "descricao"]);
    const svg = renderTitleLayout(L, {
      values: { cliente: "Construtora X", folha: "01/10", titulo1: "PLANTA" },
      revisions: [
        { rev: "R00", data: "", descricao: "EMISSÃO" },
        { rev: "R01", data: "", descricao: "REVISÃO" },
      ],
      logos: {},
    });
    expect(svg).toContain("Construtora X");
    expect(svg).toContain("R01");
    expect(svg).not.toContain(">LOGO DO CLIENTE<");
  });

  it("sem nomes de campos fica como desenho", () => {
    const r = parseDxfTemplate("0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n50\n21\n0\n0\nTEXT\n10\n1\n20\n1\n40\n2\n1\nQUALQUER\n0\nENDSEC\n0\nEOF");
    expect(layoutFromSvgTemplate(r.content, r.viewBox)).toBeNull();
  });
});
