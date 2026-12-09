import { describe, expect, it } from "vitest";
import { alignDelta, arrayOffsets, offsetEntity, offsetPolyline } from "../src/core/modifyOps";
import type { DraftEntity } from "../src/core/draft";

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("Alinhar", () => {
  it("desloca a face paralela até a referência (só na perpendicular)", () => {
    // Referência: face esquerda x = 2 (vertical). Face clicada: x = 3,5.
    const d = alignDelta([[2, 0], [2, 5]], [[3.5, 1], [3.5, 1.4]], [3.5, 1.2])!;
    close(d, [-1.5, 0]);
  });
  it("sem face paralela usa o ponto clicado", () => {
    const d = alignDelta([[0, 1], [10, 1]], [[4, 3], [5, 3]] /* paralela */, [4.2, 3])!;
    close(d, [0, -2]);
    const d2 = alignDelta([[0, 1], [10, 1]], [[4, 3], [4, 4]] /* perpendicular */, [4, 3.5])!;
    close(d2, [0, -2.5]);
  });
});

describe("Offset", () => {
  const base = { id: -899999, storey: "T" };
  it("linha: paralela do lado do clique", () => {
    const e = { ...base, kind: "linha", a: [0, 0], b: [4, 0] } as DraftEntity;
    const up = offsetEntity(e, 0.5, [2, 3]) as Extract<DraftEntity, { kind: "linha" }>;
    close([...up.a, ...up.b], [0, 0.5, 4, 0.5]);
    const dn = offsetEntity(e, 0.5, [2, -3]) as Extract<DraftEntity, { kind: "linha" }>;
    close([...dn.a, ...dn.b], [0, -0.5, 4, -0.5]);
    expect(up.id).not.toBe(e.id);
  });
  it("círculo e arco: raio maior por fora, menor por dentro", () => {
    const c = { ...base, kind: "circulo", c: [0, 0], r: 1 } as DraftEntity;
    expect((offsetEntity(c, 0.2, [3, 0]) as { r: number }).r).toBeCloseTo(1.2);
    expect((offsetEntity(c, 0.2, [0.1, 0]) as { r: number }).r).toBeCloseTo(0.8);
    expect(offsetEntity(c, 2, [0.1, 0])).toBeNull();
    const a = { ...base, kind: "arco", c: [0, 0], r: 2, a0: 0, a1: 1 } as DraftEntity;
    const ao = offsetEntity(a, 0.5, [3, 0]) as Extract<DraftEntity, { kind: "arco" }>;
    expect([ao.r, ao.a0, ao.a1]).toEqual([2.5, 0, 1]);
  });
  it("retângulo fechado: para fora e para dentro (qualquer sentido)", () => {
    const sq: [number, number][] = [[0, 0], [2, 0], [2, 2], [0, 2]];
    for (const pts of [sq, [...sq].reverse()]) {
      const e = { ...base, kind: "poligono", pts, closed: true, shape: "retangulo" } as DraftEntity;
      const out = offsetEntity(e, 0.5, [5, 1]) as Extract<DraftEntity, { kind: "poligono" }>;
      const xs = out.pts.map((p) => p[0]);
      expect(Math.min(...xs)).toBeCloseTo(-0.5);
      expect(Math.max(...xs)).toBeCloseTo(2.5);
      const inn = offsetEntity(e, 0.5, [1, 1]) as Extract<DraftEntity, { kind: "poligono" }>;
      expect(Math.min(...inn.pts.map((p) => p[1]))).toBeCloseTo(0.5);
      expect(Math.max(...inn.pts.map((p) => p[1]))).toBeCloseTo(1.5);
    }
  });
  it("poligonal aberta: cantos pela interseção, pontas deslocadas", () => {
    const r = offsetPolyline([[0, 0], [4, 0], [4, 3]], false, 1);
    close(r.flat(), [0, 1, 3, 1, 3, 3]);
  });
  it("textos e cotas não têm offset", () => {
    expect(offsetEntity({ ...base, kind: "texto", p: [0, 0], text: "a", size: 2, rot: 0 } as DraftEntity, 1, [1, 1])).toBeNull();
  });
});

describe("Matriz", () => {
  it("gera nx × ny − 1 deslocamentos", () => {
    expect(arrayOffsets(3, 2, 1, 0.5)).toEqual([[1, 0], [2, 0], [0, 0.5], [1, 0.5], [2, 0.5]]);
    expect(arrayOffsets(1, 1, 1, 1)).toEqual([]);
  });
});
