import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import type { ElementInfo } from "../src/core/types";

/** Caixa (x0..x1, y0..y1, z0..z1) como malha de 12 triângulos. */
function box(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
) {
  const v = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ].flat();
  const f = [
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1,
    2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7,
  ];
  return { positions: Float32Array.from(v), indices: Uint32Array.from(f) };
}
const el = (id: number, name: string, y0: number, y1: number): ElementInfo =>
  ({
    expressID: id,
    globalId: `g${id}`,
    ifcType: "IFCFURNISHINGELEMENT",
    name,
    objectType: null,
    predefinedType: null,
    storey: "T",
    systems: [],
    discipline: "arquitetura",
    category: "construtivo",
    bbox: { min: [id, y0, 0], max: [id + 0.8, y1, 0.6] },
    length: null,
    size: null,
  }) as ElementInfo;

describe("layout na planta: sempre a vista de cima", () => {
  for (const cut of [0.3, 1.2, 2.5]) {
    it(`cama baixa e armário alto aparecem inteiros (corte a ${cut} m)`, () => {
      const cama = el(1, "Cama casal", 0, 0.5);
      const armario = el(3, "Armário roupeiro", 0, 2.2);
      const d = buildPlan({
        elements: [cama, armario],
        meshes: new Map([
          [1, box(1, 1.8, 0, 0.5, 0, 0.6)],
          [3, box(3, 3.8, 0, 2.2, 0, 0.6)],
        ]),
        cs: new CoordinateSystem(),
        storeyLevels: [{ name: "T", level: 0 }],
        storey: "T",
        cutHeight: cut,
        points: [],
        runs: [],
        scale: 50,
        disciplines: new Set(["arquitetura"]),
        labels: { tags: false, circuits: false, power: false, sizes: false },
        roomLabels: false,
      });
      for (const id of [1, 3]) {
        const prims = d.prims.filter((p) => p.id === id);
        expect(prims.length).toBeGreaterThan(0);
        expect(
          prims.every(
            (p) => p.layer === "ARQ-LAYOUT" && !("fill" in p && p.fill),
          ),
        ).toBe(true);
        // Contorno inteiro (0,8 × 0,6 m), sem hachura de corte.
        const pts = prims.flatMap((p) =>
          p.t === "poly" ? p.pts : p.t === "line" ? [p.a, p.b] : [],
        );
        const xs = pts.map((q) => q[0]);
        const ys = pts.map((q) => q[1]);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.8, 3);
        expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.6, 3);
      }
    });
  }
});
