import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import {
  baseMemorySize,
  cachedBuildPlan,
  clearBaseMemory,
} from "../src/core/plan/baseCache";
import { planRangeOf } from "../src/core/plan/levels";
import {
  prewarmViewBase,
  viewDrawing,
  type ModelContext,
} from "../src/core/viewDrawing";
import {
  beamOptions,
  docPlanOf,
  floorPlanOf,
  viewFilter,
} from "../src/core/views";
import type { TriangleMesh } from "../src/core/obb";
import { loadIfc, type LoadedModel } from "../src/ifc/loadIfc";

let model: LoadedModel;
let ctx: ModelContext;
beforeAll(async () => {
  const api = new IfcAPI();
  await api.Init();
  model = loadIfc(
    api,
    new Uint8Array(
      readFileSync(join(__dirname, "..", "samples", "exemplo-mep.ifc")),
    ),
  );
  ctx = {
    elements: model.elements,
    meshes: new Map(model.meshes.map((m) => [m.expressID, m as TriangleMesh])),
    cs: model.coordinates,
    storeyLevels: model.storeyLevels,
    points: [],
    runs: [],
    spaces: model.spaces,
    drafts: [],
    views: [],
    projectDisciplines: [],
  };
});

describe("plantas prontas em segundo plano", () => {
  it("a planta preparada é a mesma que o editor da planta pede depois (sem recortar de novo)", () => {
    clearBaseMemory();
    const storey = model.storeyLevels[0].name;
    const v = floorPlanOf([], "trabalho", "piso", storey);
    expect(prewarmViewBase(v, ctx)).toBe(true);
    expect(prewarmViewBase(v, ctx)).toBe(false);
    const n = baseMemorySize();
    // Mesma entrada que o PlanEditor monta para a vista aberta.
    cachedBuildPlan({
      elements: model.elements,
      meshes: ctx.meshes,
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      storey,
      cutHeight: v.cutHeight ?? 1.2,
      points: [],
      runs: [],
      scale: v.scale,
      disciplines: viewFilter(v, []).show,
      labels: v.labels!,
      beams: beamOptions(v),
      range: planRangeOf(v, model.elements, model.storeyLevels),
      spaces: model.spaces,
      doors: undefined,
      roomLabels: false,
    });
    expect(baseMemorySize()).toBe(n);
  });

  it("a folha (vista de documentação) usa a planta preparada", () => {
    clearBaseMemory();
    const v = docPlanOf([], model.storeyLevels[0].name, "piso");
    expect(prewarmViewBase(v, ctx)).toBe(true);
    const n = baseMemorySize();
    expect(viewDrawing(v, ctx)?.prims.length).toBeGreaterThan(0);
    expect(baseMemorySize()).toBe(n);
  });

  it("vistas sem modelo cortado não são preparadas", () => {
    expect(
      prewarmViewBase(
        { id: "x", name: "3D", kind: "3d", section: "trabalho", scale: 100 },
        ctx,
      ),
    ).toBe(false);
  });
});
