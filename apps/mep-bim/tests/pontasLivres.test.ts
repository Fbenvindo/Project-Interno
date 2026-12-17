import { describe, expect, it } from "vitest";
import { freeEnds, stretchRunEnd, type Run } from "../src/core/runs";
import type { PlacedPoint } from "../src/core/points";
import type { Vec3 } from "../src/core/types";

const run = (id: number, vertices: Vec3[]): Run => ({
  id,
  guid: `r${id}`,
  typeId: "eletroduto-pvc",
  tag: `ELD-${id}`,
  size: { label: "25", width: 25, height: 25 },
  system: "",
  slope: 0,
  vertices,
  params: {},
});

describe("pontas livres dos trechos", () => {
  it("ponta encostada em outro trecho ou num ponto não é livre", () => {
    const a = run(1, [
      [0, 2.8, 0],
      [3, 2.8, 0],
    ]);
    const b = run(2, [
      [3, 2.8, 0],
      [3, 2.8, 2],
    ]);
    expect(freeEnds(a, [a, b], [])).toEqual(["start"]);
    expect(freeEnds(b, [a, b], [])).toEqual(["end"]);
    const caixa = {
      id: -1,
      guid: "p",
      componentId: "tomada-baixa",
      tag: "T1",
      position: [0, 2.8, 0],
      rotation: 0,
      height: 2800,
      refLevel: 0,
      storey: "T",
      system: "",
      params: {},
    } as PlacedPoint;
    expect(freeEnds(a, [a, b], [caixa])).toEqual([]);
  });

  it("esticar e encurtar pela ponta, ao longo do último segmento", () => {
    const r = run(1, [
      [0, 2.8, 0],
      [2, 2.8, 0],
      [2, 2.8, 4],
    ]);
    expect(stretchRunEnd(r, "end", 1.5).vertices[2]).toEqual([2, 2.8, 6]);
    expect(stretchRunEnd(r, "end", 0.25).vertices[2]).toEqual([2, 2.8, 1]);
    expect(stretchRunEnd(r, "start", 2).vertices[0]).toEqual([-2, 2.8, 0]);
    // Não inverte: no mínimo 2 cm.
    expect(stretchRunEnd(r, "end", -1).vertices[2][2]).toBeCloseTo(0.02);
  });
});
