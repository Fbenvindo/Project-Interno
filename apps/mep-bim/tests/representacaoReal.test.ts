import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { bandOutline } from "../src/core/plan/realShape";
import { polygonArea } from "../src/core/plan/section";
import { CoordinateSystem } from "../src/core/math";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";

describe("faixa da tubulação real", () => {
  it("reto: retângulo da largura real", () => {
    const o = bandOutline([[0, 0], [2, 0]], 0.1);
    expect(o).toHaveLength(4);
    expect(Math.abs(polygonArea(o))).toBeCloseTo(0.2);
  });
  it("em L: um contorno só, canto em meia-esquadria (sem sobrepor)", () => {
    const o = bandOutline([[0, 0], [2, 0], [2, 2]], 0.1);
    expect(o).toHaveLength(6);
    // Área = comprimento do eixo × largura (os cantos se compensam).
    expect(Math.abs(polygonArea(o))).toBeCloseTo(0.4, 6);
  });
});

describe("planta em representação real", () => {
  const run: Run = { id: newRunId(), guid: newGuid(), typeId: "agua-fria", tag: "AF-1", size: { label: "Ø50", width: 50, height: 50 }, system: "", slope: 0, vertices: [[0, 0.5, 0], [3, 0.5, 0], [3, 0.5, -2]], params: {} };
  const lum: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: "lum-embutir-6060", tag: "L1", position: [1, 2.8, -1], rotation: 0, height: 0, refLevel: 2.8, storey: "T", system: "", params: {} };
  const input = (mepStyle?: "simbolica" | "real") =>
    buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: [{ name: "T", level: 0 }], storey: "T", cutHeight: 1.2, points: [lum], runs: [run], scale: 50, disciplines: new Set(["hidraulica", "eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, mepStyle });

  it("tubulação: faixa preenchida a 50% na cor da rede e linha de centro traço-ponto", () => {
    const d = input("real");
    const fill = d.prims.filter((p) => p.t === "poly" && p.closed && p.fill && p.layer.endsWith("-TRECHOS"));
    expect(fill).toHaveLength(1);
    expect(fill[0].opacity).toBe(0.5);
    expect(Math.abs(polygonArea((fill[0] as { pts: [number, number][] }).pts))).toBeCloseTo(5 * 0.05, 4);
    const axis = d.prims.filter((p) => p.layer.endsWith("-EIXOS"));
    expect(axis).toHaveLength(1);
    expect(axis[0]).toMatchObject({ t: "poly", closed: false, dashdot: true });
    expect(axis[0].color).toBe(fill[0].color);
  });

  it("equipamento no tamanho real (luminária 600×600)", () => {
    const d = input("real");
    const lp = d.prims.filter((p) => p.id === lum.id && p.t === "poly" && p.fill);
    expect(lp).toHaveLength(1);
    expect(Math.abs(polygonArea((lp[0] as { pts: [number, number][] }).pts))).toBeCloseTo(0.36, 4);
  });

  it("simbólica continua como antes (linha sem preenchimento)", () => {
    const d = input();
    expect(d.prims.some((p) => p.layer.endsWith("-EIXOS"))).toBe(false);
    expect(d.prims.some((p) => p.layer.endsWith("-TRECHOS") && p.t === "line")).toBe(true);
  });
});
