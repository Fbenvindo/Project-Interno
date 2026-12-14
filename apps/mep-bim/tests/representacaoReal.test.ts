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

  it("tubulação: contorno das peças do 3D vistas de cima e linha de centro traço-ponto", () => {
    const d = input("real");
    const pipe = d.prims.filter((p) => p.layer.endsWith("-TRECHOS"));
    expect(pipe.length).toBeGreaterThan(0);
    // Todo o contorno fica no tubo (Ø50) ou na conexão (esfera do 3D, Ø60) em volta do eixo (0,0)→(3,0)→(3,2).
    const axisDist = ([x, y]: [number, number]) => Math.min(x >= 0 && x <= 3 ? Math.abs(y) : Infinity, y >= 0 && y <= 2 ? Math.abs(x - 3) : Infinity, Math.hypot(x - 3, y));
    const pts = pipe.flatMap((p) => (p.t === "poly" ? p.pts : p.t === "line" ? [p.a, p.b] : [])) as [number, number][];
    expect(Math.max(...pts.map(axisDist))).toBeLessThan(0.031);
    // As bordas do tubo, a 25 mm do eixo.
    const edges = pipe.flatMap((p) => (p.t === "poly" ? p.pts.slice(1).map((q, i) => [p.pts[i], q]) : [])) as [number, number][][];
    const along = edges.filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(b[0] - a[0]) > 1);
    expect(along.map(([a]) => Math.abs(a[1])).every((y) => Math.abs(y - 0.025) < 0.0015)).toBe(true);
    expect(along.length).toBe(2);
    const axis = d.prims.filter((p) => p.layer.endsWith("-EIXOS"));
    expect(axis).toHaveLength(1);
    expect(axis[0]).toMatchObject({ t: "poly", closed: false, dashdot: true });
    expect(axis[0].color).toBe(pipe[0].color);
  });

  it("equipamento no tamanho real (luminária 600×600, a peça do 3D)", () => {
    const d = input("real");
    const pts = d.prims.filter((p) => p.id === lum.id && p.t === "poly").flatMap((p) => (p.t === "poly" ? p.pts : []));
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.6, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.6, 2);
  });

  it("simbólica continua como antes (linha sem preenchimento)", () => {
    const d = input();
    expect(d.prims.some((p) => p.layer.endsWith("-EIXOS"))).toBe(false);
    expect(d.prims.some((p) => p.layer.endsWith("-TRECHOS") && p.t === "line")).toBe(true);
  });
});
