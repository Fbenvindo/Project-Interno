import { describe, expect, it } from "vitest";
import { pullBoxes } from "../src/core/conduits";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";

const lum = (x: number): PlacedPoint => ({ id: newPointId(), guid: newGuid(), componentId: "lum-embutir-6060", tag: "L", position: [x, 2.8, 0], rotation: 0, height: 0, refLevel: 2.8, storey: "T", system: "", params: {} });
const conduit = (typeId: string, vertices: Run["vertices"]): Run => ({ id: newRunId(), guid: newGuid(), typeId, tag: "ELD-1", size: RUN_TYPE_BY_ID[typeId].sizes[1], system: "", slope: 0, vertices, params: {} });

describe("eletroduto flexível", () => {
  it("sem caixas de passagem calculadas (pontas livres, distância, curvas)", () => {
    const path: Run["vertices"] = [[0, 2.9, 0], [20, 2.9, 0], [20, 2.9, 20], [0, 2.9, 20], [0, 2.9, 40]];
    expect(pullBoxes([conduit("eletroduto-pvc", path)], []).length).toBeGreaterThan(0);
    expect(pullBoxes([conduit("eletroduto-flexivel", path)], [])).toEqual([]);
    expect(pullBoxes([conduit("eletroduto-pead", path)], [])).toEqual([]);
  });

  it("na planta chega ao centro da caixa (o rígido é recortado no contorno do símbolo)", () => {
    const a = lum(0);
    const b = lum(4);
    const span = (typeId: string) => {
      const run = conduit(typeId, [[0, 2.8, 0], [4, 2.8, 0]]);
      const d = buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: [{ name: "T", level: 0 }], storey: "T", cutHeight: 1.2, points: [a, b], runs: [run], scale: 50, disciplines: new Set(["eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false } });
      const l = d.prims.find((p) => p.t === "line" && p.layer.endsWith("-TRECHOS")) as { a: [number, number]; b: [number, number] };
      return Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
    };
    expect(span("eletroduto-flexivel")).toBeCloseTo(4, 6);
    expect(span("eletroduto-pvc")).toBeLessThan(3.9);
  });
});

describe("ligação nas caixas de parede", () => {
  it("tomada embutida: o eletroduto liga no centro da caixa, dentro da parede, e continua ligado ao ponto", async () => {
    const { pointAnchor } = await import("../src/core/conduits");
    const { COMPONENT_BY_ID } = await import("../src/core/library");
    const { endInPoint } = await import("../src/core/points");
    const { defaultAssembly } = await import("../src/core/devices");
    const def = COMPONENT_BY_ID["tomada-baixa"];
    for (const rotation of [0, Math.PI / 2, 2.5]) {
      const p: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: def.id, tag: "T1", position: [1, 0.3, 2], rotation, height: 300, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def)! };
      const a = pointAnchor(p);
      // Placa de 10 mm na face acabada, 25 mm de acabamento e caixa de 5 cm com a face na alvenaria:
      // centro da caixa a 5 + 25 + 25 = 55 mm da placa, na mesma altura.
      expect(Math.hypot(a[0] - p.position[0], a[2] - p.position[2])).toBeCloseTo(0.055, 6);
      // Sem acabamento: a caixa encosta na placa.
      const b = pointAnchor({ ...p, assembly: { ...p.assembly!, finish: 0 } });
      expect(Math.hypot(b[0] - p.position[0], b[2] - p.position[2])).toBeCloseTo(0.03, 6);
      expect(a[1]).toBe(p.position[1]);
      expect(endInPoint(a, p, def)).toBe(true);
      // Aparente (condulete): no centro da peça.
      expect(pointAnchor({ ...p, assembly: { ...p.assembly!, install: "aparente" } })).toEqual(p.position);
    }
  });
});

describe("traçado automático em cadeia", () => {
  it("duas tomadas a 30 cm na mesma parede: ligadas pela lateral das caixas, sem subir", async () => {
    const { routePoints, pointAnchor } = await import("../src/core/conduits");
    const { COMPONENT_BY_ID } = await import("../src/core/library");
    const { defaultAssembly } = await import("../src/core/devices");
    const def = COMPONENT_BY_ID["tomada-baixa"];
    const tom = (x: number): PlacedPoint => ({ id: newPointId(), guid: newGuid(), componentId: def.id, tag: "T", position: [x, 0.3, 0], rotation: 0, height: 300, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def)! });
    const t1 = tom(1);
    const t2 = tom(2.5);
    const routes = routePoints([t1, t2], [0, 1.2, 5], 2.9, "cadeia");
    expect(routes).toHaveLength(2);
    // Do quadro até a tomada mais próxima: pela cota da instalação.
    expect(Math.max(...routes[0].vertices.map((v) => v[1]))).toBeCloseTo(2.9);
    // Entre as tomadas: reto, na altura das caixas, dentro da parede.
    expect(routes[1].mode).toBe("alvenaria");
    expect(routes[1].vertices).toHaveLength(2);
    expect(routes[1].vertices.every((v) => Math.abs(v[1] - 0.3) < 1e-9)).toBe(true);
    // Da lateral de uma caixa (4×2: 51 mm de largura) à lateral da outra.
    const [a, b] = routes[1].vertices;
    expect(a[0]).toBeCloseTo(pointAnchor(t2)[0] - 0.0255, 6);
    expect(b[0]).toBeCloseTo(pointAnchor(t1)[0] + 0.0255, 6);
    expect(a[2]).toBeCloseTo(pointAnchor(t2)[2], 6);
  });

  it("subida e descida saem pela base ou pelo topo da caixa, não pelo centro", async () => {
    const { routePoints, pointAnchor } = await import("../src/core/conduits");
    const { COMPONENT_BY_ID } = await import("../src/core/library");
    const { defaultAssembly } = await import("../src/core/devices");
    const { endInPoint, trimAtBoxes } = await import("../src/core/points");
    const def = COMPONENT_BY_ID["tomada-baixa"];
    const t: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: def.id, tag: "T", position: [1, 0.3, 0], rotation: 0, height: 300, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def)! };
    const c = pointAnchor(t);
    // Para o teto: sai pelo topo (caixa 4×2 com 102 mm de altura).
    const up = routePoints([t], [3, 2.9, 0], 2.9, "individual")[0].vertices;
    expect(up[0][1]).toBeCloseTo(0.3 + 0.051, 6);
    expect(up[0][0]).toBeCloseTo(c[0], 6);
    expect(endInPoint(up[0], t, def)).toBe(true);
    // Para o piso: pela base.
    const down = trimAtBoxes([c, [c[0], -0.05, c[2]], [3, -0.05, 0]], [t]);
    expect(down[0][1]).toBeCloseTo(0.3 - 0.051, 6);
    expect(endInPoint(down[0], t, def)).toBe(true);
  });
});
