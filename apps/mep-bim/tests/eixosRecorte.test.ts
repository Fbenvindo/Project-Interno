import { describe, expect, it } from "vitest";
import { gridPlanPrims, type GridAxis } from "../src/core/grids";
import { cropPrims, insidePolygon } from "../src/core/plan/crop";

const axes: GridAxis[] = [
  { key: "g|1", tag: "1", a: [0, -5], b: [0, 25], storey: null },
  { key: "g|2", tag: "2", a: [10, -5], b: [10, 25], storey: null },
  { key: "g|A", tag: "A", a: [-5, 0], b: [45, 0], storey: null },
  { key: "g|9", tag: "9", a: [40, -5], b: [40, 25], storey: null },
];
const crop: [number, number][] = [
  [-2, -2],
  [20, -2],
  [20, 15],
  [-2, 15],
];

describe("eixos na vista recortada", () => {
  it("o eixo acompanha o recorte, com os círculos e nomes dentro dele", () => {
    const out = cropPrims(gridPlanPrims(axes, 50), crop);
    const circles = out.filter((p) => p.t === "circle");
    const texts = out
      .filter((p) => p.t === "text")
      .map((p) => (p.t === "text" ? p.text : ""));
    // 1, 2 e A aparecem (dois círculos cada); o 9 fica fora do recorte.
    expect(texts.sort()).toEqual(["1", "1", "2", "2", "A", "A"]);
    expect(circles.length).toBe(6);
    for (const c of circles)
      if (c.t === "circle") {
        expect(insidePolygon([c.c[0], c.c[1] + c.r], crop)).toBe(true);
        expect(insidePolygon([c.c[0], c.c[1] - c.r], crop)).toBe(true);
        expect(insidePolygon([c.c[0] + c.r, c.c[1]], crop)).toBe(true);
        expect(insidePolygon([c.c[0] - c.r, c.c[1]], crop)).toBe(true);
      }
    // Círculo junto da borda do recorte (não lá no fim do eixo do pavimento inteiro).
    const top1 = circles
      .filter((c) => c.t === "circle" && Math.abs(c.c[0]) < 1e-6)
      .map((c) => (c.t === "circle" ? c.c[1] : 0));
    expect(Math.max(...top1)).toBeGreaterThan(14);
    expect(Math.max(...top1)).toBeLessThan(15);
  });
  it("sem recorte, o eixo fica inteiro", () => {
    const p = gridPlanPrims(axes, 50);
    expect(p.filter((q) => q.t === "circle").length).toBe(8);
  });
});
