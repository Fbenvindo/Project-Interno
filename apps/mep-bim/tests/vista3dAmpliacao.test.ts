import { describe, expect, it } from "vitest";
import { CoordinateSystem } from "../src/core/math";
import {
  ampliacaoBox,
  HOST_MODEL_KEY,
  modelDisplayOf,
} from "../src/core/view3d";

const cs = new CoordinateSystem();
const levels = [
  { name: "Térreo", level: 0 },
  { name: "Pav. 1", level: 3 },
];
const inside = (clip: { normal: number[]; point: number[] }[], p: number[]) =>
  clip.every(
    (c) => c.normal.reduce((s, n, k) => s + n * (p[k] - c.point[k]), 0) >= 0,
  );

describe("vista 3D de ampliação", () => {
  it("recorta pela região da ampliação, do piso ao pavimento de cima", () => {
    const box = ampliacaoBox(cs, levels, {
      region: { min: [2, 1], max: [6, 4] },
      storey: "Térreo",
    })!;
    expect(box.clip).toHaveLength(6);
    // Cena: x = X do IFC, y = cota, z = −Y do IFC.
    expect(inside(box.clip, [4, 1.5, -2])).toBe(true);
    expect(inside(box.clip, [7, 1.5, -2])).toBe(false);
    expect(inside(box.clip, [4, 1.5, -5])).toBe(false);
    expect(inside(box.clip, [4, 3.5, -2])).toBe(false);
    expect(inside(box.clip, [4, -0.5, -2])).toBe(false);
    expect(box.frame.min[1]).toBeCloseTo(-0.05);
    expect(box.frame.max[1]).toBeCloseTo(2.95);
  });

  it("sem região não há vista 3D", () => {
    expect(ampliacaoBox(cs, levels, { storey: "Térreo" })).toBeNull();
  });

  it("cada modelo: simplificado/renderizado e transparência só na vista", () => {
    const view = {
      models: {
        [HOST_MODEL_KEY]: { transparency: 60 },
        l1: { mode: "renderizado" as const },
      },
    };
    expect(
      modelDisplayOf(view, HOST_MODEL_KEY, { detailed: false, opacity: 1 }),
    ).toEqual({ detailed: false, opacity: 0.4 });
    expect(
      modelDisplayOf(view, "l1", { detailed: false, opacity: 0.3 }),
    ).toEqual({ detailed: true, opacity: 0.3 });
    expect(modelDisplayOf(null, "l2", { detailed: true, opacity: 1 })).toEqual({
      detailed: true,
      opacity: 1,
    });
  });
});

describe("vista 3D de ampliação: topo no pavimento de cima", () => {
  it("o forro do mesmo andar não corta a vista", () => {
    const lv = [
      { name: "PAV. 01", level: 0 },
      { name: "PAV. 01 - FORRO", level: 1.4 },
      { name: "PAV. 02", level: 3 },
    ];
    const box = ampliacaoBox(cs, lv, { region: { min: [0, 0], max: [2, 2] }, storey: "PAV. 01" })!;
    expect(box.frame.max[1]).toBeCloseTo(2.95);
  });
});
