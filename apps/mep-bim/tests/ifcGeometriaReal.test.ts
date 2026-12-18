import { beforeAll, describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { exportPointsIfc } from "../src/core/ifcExport";
import { CoordinateSystem } from "../src/core/math";
import { pullBoxes } from "../src/core/conduits";
import { runVisuals, visualMesh } from "../src/core/mepScene";
import {
  newGuid,
  newPointId,
  defaultParams,
  type PlacedPoint,
} from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import { COMPONENT_BY_ID } from "../src/core/library";
import type { Vec3 } from "../src/core/types";
import { loadIfc } from "../src/ifc/loadIfc";

let api: IfcAPI;
beforeAll(async () => {
  api = new IfcAPI();
  await api.Init();
});
const cs = new CoordinateSystem();
const storeys = [{ name: "Térreo", level: 0 }];
const tris = (m: { indices: ArrayLike<number> }) => m.indices.length / 3;

describe("exportação IFC com a geometria do 3D do app", () => {
  it("eletroduto com curva de raio real (não um nó) e tomada com a caixa", () => {
    const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
    const run: Run = {
      id: newRunId(),
      guid: newGuid(),
      typeId: "eletroduto-pvc",
      tag: "ELD-1",
      size: t.sizes[1],
      system: t.system,
      slope: 0,
      params: {},
      vertices: [
        [0, 0.3, 0],
        [0, 2.6, 0],
        [4, 2.6, 0],
      ] as Vec3[],
    };
    const def = COMPONENT_BY_ID["tomada-baixa"];
    const pt: PlacedPoint = {
      id: newPointId(),
      guid: newGuid(),
      componentId: def.id,
      position: [2, 0.3, 0.02],
      rotation: 0,
      height: 0.3,
      tag: "T1",
      system: def.system,
      storey: "Térreo",
      params: defaultParams(def),
    } as PlacedPoint;
    const text = exportPointsIfc([pt], {
      modelName: "x.ifc",
      storeys,
      cs,
      runs: [run],
    });
    const out = loadIfc(api, new TextEncoder().encode(text));
    const meshOf = (id: number) => out.meshes.find((m) => m.expressID === id)!;
    // Peças do trecho: as mesmas malhas do 3D (mesmo número de triângulos no total).
    const want = runVisuals([run], [pt], pullBoxes([run], [pt]))
      .filter((v) => v.id <= -1_000_000)
      .reduce((n, v) => n + tris(visualMesh(v)), 0);
    const runEls = out.elements.filter((e) => e.name.startsWith("ELD-1"));
    const got = runEls.reduce((n, e) => n + tris(meshOf(e.expressID)), 0);
    expect(got).toBe(want);
    // A curva tem raio: a malha vai além do canto vivo em vez de um cilindro curto no vértice.
    expect(runEls.length).toBeGreaterThanOrEqual(3);
    // Tomada: caixa e placa (muitos triângulos), não um bloco de 12 triângulos.
    const tom = out.elements.find((e) => e.name.startsWith("T1 "))!;
    expect(tris(meshOf(tom.expressID))).toBeGreaterThan(12);
  });
});
