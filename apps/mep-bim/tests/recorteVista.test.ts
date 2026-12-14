import { describe, expect, it } from "vitest";
import { clipSegmentPoly, cropPrims, insidePolygon, normalizeCrop, signedArea, triangulate } from "../src/core/plan/crop";
import type { Prim } from "../src/core/plan/drawing";
import type { P2 } from "../src/core/plan/section";

const base = { layer: "L", color: "#000" };
// Recorte em "L" (côncavo): quadrado 0–10 sem o canto superior direito (5–10, 5–10).
const L: P2[] = [
  [0, 0],
  [10, 0],
  [10, 5],
  [5, 5],
  [5, 10],
  [0, 10],
];
const area = (ps: Prim[]) => ps.reduce((s, p) => s + (p.t === "poly" && p.fill ? Math.abs(signedArea(p.pts)) : 0), 0);

describe("recorte de vista por polígono", () => {
  it("valida o polígono e testa ponto dentro, inclusive côncavo", () => {
    expect(normalizeCrop([[0, 0], [1, 0]])).toBeNull();
    expect(normalizeCrop([[0, 0], [1, 0], [1, 1], [0, 0]])?.length).toBe(3);
    expect(insidePolygon([2, 2], L)).toBe(true);
    expect(insidePolygon([7, 7], L)).toBe(false);
    expect(insidePolygon([10, 2], L)).toBe(true); // borda
  });

  it("corta linhas na borda e descarta o trecho no recorte côncavo", () => {
    // Linha y=7 de -2 a 12: só fica 0–5.
    expect(clipSegmentPoly([-2, 7], [12, 7], L)).toEqual([[[0, 7], [5, 7]]]);
    // Diagonal 0,0 → 10,10: fica até 5,5.
    const d = clipSegmentPoly([0, 0], [10, 10], L);
    expect(d).toHaveLength(1);
    expect(d[0][1][0]).toBeCloseTo(5);
  });

  it("triangula o polígono côncavo preservando a área", () => {
    const t = triangulate(L);
    expect(t).toHaveLength(4);
    expect(t.reduce((s, x) => s + Math.abs(signedArea(x)), 0)).toBeCloseTo(75);
  });

  it("recorta preenchimentos, contornos, textos e símbolos", () => {
    const prims: Prim[] = [
      { t: "poly", pts: [[-5, -5], [15, -5], [15, 15], [-5, 15]], closed: true, fill: "#ccc", weight: 0.25, ...base },
      { t: "poly", pts: [[1, 1], [2, 1], [2, 2]], closed: true, fill: "#ccc", weight: 0.25, ...base },
      { t: "poly", pts: [[-1, 2], [3, 2], [3, 8], [8, 8]], closed: false, weight: 0.25, ...base },
      { t: "text", p: [2, 2], text: "dentro", height: 0.2, anchor: "start", ...base },
      { t: "text", p: [8, 8], text: "fora", height: 0.2, anchor: "start", ...base },
      { t: "circle", c: [7, 7], r: 0.1, weight: 0.2, ...base },
    ];
    const out = cropPrims(prims, L);
    // Preenchimento grande vira a área do recorte (75) + o pequeno inteiro (0,5).
    expect(area(out)).toBeCloseTo(75.5);
    expect(out.filter((p) => p.t === "text").map((p) => (p.t === "text" ? p.text : ""))).toEqual(["dentro"]);
    expect(out.some((p) => p.t === "circle")).toBe(false);
    // Poligonal aberta: 0,2 → 3,2 → 3,8 → 5,8 (pedaços contíguos emendados).
    const open = out.find((p) => p.t === "poly" && !p.closed);
    expect(open && open.t === "poly" ? open.pts : null).toEqual([[0, 2], [3, 2], [3, 8], [5, 8]]);
    // Nenhum vértice fora do recorte.
    for (const p of out) {
      const pts = p.t === "line" ? [p.a, p.b] : p.t === "poly" ? p.pts : [];
      for (const q of pts) expect(insidePolygon(q, L)).toBe(true);
    }
  });

  it("recorte inválido não altera o desenho", () => {
    const prims: Prim[] = [{ t: "line", a: [0, 0], b: [1, 1], weight: 0.2, ...base }];
    expect(cropPrims(prims, [[0, 0], [1, 1]])).toBe(prims);
  });
});

describe("recorte da ampliação", () => {
  it("aumentar o recorte aumenta a região da ampliação (e diminuir, diminui)", async () => {
    const { withCrop } = await import("../src/core/views");
    const amp = { id: "a", name: "Amp", kind: "ampliacao", section: "trabalho", storey: "T", scale: 25, region: { min: [0, 0], max: [4, 5] } } as import("../src/core/views").ViewDef;
    const big = withCrop(amp, [[0, 0], [7, 0], [7, 5], [0, 5]]);
    expect(big.region).toEqual({ min: [0, 0], max: [7, 5] });
    expect(big.crop).toHaveLength(4);
    const small = withCrop(big, [[1, 1], [3, 1], [3, 2]]);
    expect(small.region).toEqual({ min: [1, 1], max: [3, 2] });
    // Outras vistas: só o recorte muda.
    const planta = { ...amp, kind: "planta", region: undefined } as import("../src/core/views").ViewDef;
    expect(withCrop(planta, [[0, 0], [7, 0], [7, 5]]).region).toBeUndefined();
    // Remover o recorte mantém a região.
    expect(withCrop(big, undefined).region).toEqual({ min: [0, 0], max: [7, 5] });
  });
});
