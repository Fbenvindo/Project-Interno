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
    // Todo o contorno fica no tubo (Ø50), nas bolsas (1,08 D) ou na curva (raio 1 D) em volta do eixo (0,0)→(3,0)→(3,2).
    const axisDist = ([x, y]: [number, number]) => Math.min(x >= 0 && x <= 3 ? Math.abs(y) : Infinity, y >= 0 && y <= 2 ? Math.abs(x - 3) : Infinity, Math.hypot(x - 3, y));
    const pts = pipe.flatMap((p) => (p.t === "poly" ? p.pts : p.t === "line" ? [p.a, p.b] : [])) as [number, number][];
    expect(Math.max(...pts.map(axisDist))).toBeLessThan(0.04);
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

  it("legenda da planta real traz o símbolo convencional, igual ao da simbólica", () => {
    const real = input("real").legend.find((l) => l.key.startsWith("lum-embutir-6060"))!;
    const simb = input("simbolica").legend.find((l) => l.key.startsWith("lum-embutir-6060"))!;
    expect(real.prims).toEqual(simb.prims);
    expect(real.prims.length).toBeGreaterThan(1);
  });

  it("simbólica continua como antes (linha sem preenchimento)", () => {
    const d = input();
    expect(d.prims.some((p) => p.layer.endsWith("-EIXOS"))).toBe(false);
    expect(d.prims.some((p) => p.layer.endsWith("-TRECHOS") && p.t === "line")).toBe(true);
  });
});

describe("planta real: eletrodutos e caixa de passagem", () => {
  it("o contorno do tubo chega à caixa e a linha de centro para na borda dela", async () => {
    const { pullBoxes } = await import("../src/core/conduits");
    const { RUN_TYPE_BY_ID } = await import("../src/core/runs");
    const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
    const size = t.sizes.find((s) => s.label === "Ø25")!;
    const Y = 2.8;
    const mk = (vertices: [number, number, number][]): Run => ({ id: newRunId(), guid: newGuid(), typeId: t.id, tag: "ELD", size, system: "", slope: 0, vertices, params: {}, install: { mode: "entreforro", layout: "horizontal" } });
    const runs = [mk([[-1.6, Y, -0.6], [0, Y, -0.6], [0, Y, 0.6]]), mk([[0, Y, 0.6], [0, Y, -0.6], [1.6, Y, -0.6]]), mk([[0, Y, 0.6], [0, Y, 2.2]])];
    const boxes = pullBoxes(runs, []);
    const cp = boxes.find((b) => Math.hypot(b.position[0], b.position[2] - 0.6) < 0.01)!;
    const d = buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: [{ name: "T", level: 0 }], storey: "T", cutHeight: 1.2, points: [], runs, boxes, scale: 25, disciplines: new Set(["eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, mepStyle: "real" });
    // Caixa em planta: centro (0, −0,6) (Y da planta = −Z da cena), meia largura.
    const half = cp.spec.dims[0] / 2000;
    const c: [number, number] = [0, -0.6];
    const inBox = (q: [number, number]) => Math.abs(q[0] - c[0]) < half - 1e-4 && Math.abs(q[1] - c[1]) < half - 1e-4;
    const axisPts = d.prims.filter((p) => p.layer.endsWith("-EIXOS")).flatMap((p) => (p.t === "poly" ? p.pts : [])) as [number, number][];
    expect(axisPts.length).toBeGreaterThan(0);
    expect(axisPts.some(inBox)).toBe(false);
    // Ponta da linha de centro na borda da caixa.
    expect(axisPts.some((q) => Math.abs(Math.abs(q[1] - c[1]) - half) < 1e-3 && Math.abs(q[0]) < half)).toBe(true);
    // Contorno do tubo de baixo (ELD saindo para −Y... +Z) chega à borda da caixa.
    const pipePts = d.prims.filter((p) => p.layer === "ELE-TRECHOS").flatMap((p) => (p.t === "poly" ? p.pts : [])) as [number, number][];
    expect(pipePts.some((q) => Math.abs(q[1] - (c[1] - half)) < 2e-3 && Math.abs(q[0]) < half)).toBe(true);
  });
});

describe("planta real: linha de centro para na borda das peças (todas as instalações)", () => {
  const pt = (componentId: string, position: [number, number, number], refLevel = 0): PlacedPoint => ({ id: newPointId(), guid: newGuid(), componentId, tag: "P", position, rotation: 0, height: 0, refLevel, storey: "T", system: "", params: {} });
  const mk = (typeId: string, label: string, w: number, h: number, vertices: [number, number, number][]): Run => ({ id: newRunId(), guid: newGuid(), typeId, tag: "T", size: { label, width: w, height: h }, system: "", slope: 0, vertices, params: {} });
  const plan = (points: PlacedPoint[], runs: Run[]) =>
    buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: [{ name: "T", level: 0 }], storey: "T", cutHeight: 1.2, points, runs, scale: 50, disciplines: new Set(["hidraulica", "hvac", "eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, mepStyle: "real" });
  const axisPts = (d: ReturnType<typeof plan>) => d.prims.filter((p) => p.layer.endsWith("-EIXOS")).flatMap((p) => (p.t === "poly" ? p.pts : []));

  it("esgoto chegando à bacia sanitária", () => {
    // Bacia 380×650 centrada em (2, 0) da planta (z = 0).
    const d = plan([pt("bacia-sanitaria", [2, 0, 0])], [mk("esgoto", "Ø100", 100, 100, [[-1, 0.05, 0], [2, 0.05, 0]])]);
    const xs = axisPts(d).map((q) => q[0]);
    expect(Math.max(...xs)).toBeLessThan(2 - 0.15);
    expect(Math.max(...xs)).toBeGreaterThan(2 - 0.21);
  });

  it("duto chegando ao difusor do forro", () => {
    const d = plan([pt("difusor-6060", [3, 2.8, 0], 2.8)], [mk("duto-retangular", "300×200", 300, 200, [[0, 2.6, 0], [3, 2.6, 0]])]);
    const xs = axisPts(d).map((q) => q[0]);
    expect(xs.length).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(3 - 0.25);
  });

  it("trecho que só passa por cima da peça segue inteiro", () => {
    const d = plan([pt("bacia-sanitaria", [2, 0, 0])], [mk("agua-fria", "Ø25", 25, 25, [[0, 0.5, 0], [4, 0.5, 0]])]);
    const xs = axisPts(d).map((q) => q[0]);
    expect(Math.min(...xs)).toBeCloseTo(0, 3);
    expect(Math.max(...xs)).toBeCloseTo(4, 3);
    expect(d.prims.filter((p) => p.layer.endsWith("-EIXOS"))).toHaveLength(1);
  });
});
