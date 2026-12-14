import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { DISCIPLINES } from "../src/core/disciplines";
import {
  buildPlan,
  mergePlanLayers,
  type PlanInput,
} from "../src/core/plan/build";
import {
  cachedBuildPlan,
  clearBaseMemory,
  elementsHash,
  planBaseKey,
  primeBases,
  setBaseBackend,
  setBaseGroup,
} from "../src/core/plan/baseCache";
import type { PlanDrawing } from "../src/core/plan/drawing";
import type { TriangleMesh } from "../src/core/obb";
import { loadIfc, type LoadedModel } from "../src/ifc/loadIfc";

let model: LoadedModel;
let meshes: Map<number, TriangleMesh>;
beforeAll(async () => {
  const api = new IfcAPI();
  await api.Init();
  model = loadIfc(
    api,
    new Uint8Array(
      readFileSync(join(__dirname, "..", "samples", "exemplo-mep.ifc")),
    ),
  );
  meshes = new Map(model.meshes.map((m) => [m.expressID, m]));
});

const LABELS = { tags: true, circuits: true, power: true, sizes: true };

function baseInput(over: Partial<PlanInput> = {}): PlanInput {
  return {
    elements: model.elements,
    meshes,
    cs: model.coordinates,
    storeyLevels: model.storeyLevels,
    storey: model.storeyLevels[0].name,
    cutHeight: 1.2,
    points: [],
    runs: [],
    scale: 50,
    disciplines: new Set(DISCIPLINES.map((d) => d.id)),
    labels: LABELS,
    spaces: model.spaces,
    roomLabels: false,
    ...over,
  };
}

describe("plantas do modelo guardadas", () => {
  it("a segunda abertura da mesma planta não recorta o modelo de novo", () => {
    clearBaseMemory();
    const a = cachedBuildPlan(baseInput());
    const b = cachedBuildPlan(baseInput());
    expect(b).toBe(a);
    expect(a.prims.length).toBeGreaterThan(0);
  });

  it("a chave muda com a vista (corte, escala, disciplinas, portas)", () => {
    const k = planBaseKey(baseInput());
    expect(planBaseKey(baseInput())).toBe(k);
    expect(planBaseKey(baseInput({ cutHeight: 1.5 }))).not.toBe(k);
    expect(planBaseKey(baseInput({ scale: 100 }))).not.toBe(k);
    expect(
      planBaseKey(baseInput({ disciplines: new Set(["arquitetura"]) })),
    ).not.toBe(k);
    expect(
      planBaseKey(baseInput({ doors: { x: { flipSide: true } } })),
    ).not.toBe(k);
  });

  it("IFC atualizado (peça movida ou removida): a chave muda e a planta é refeita", () => {
    const k = planBaseKey(baseInput());
    const [first, ...rest] = model.meshes;
    const moved = {
      ...first,
      positions: first.positions.map((v, i) => (i % 3 === 0 ? v + 0.1 : v)),
    };
    const changed = new Map(meshes);
    changed.set(first.expressID, moved);
    expect(planBaseKey(baseInput({ meshes: changed }))).not.toBe(k);
    expect(
      planBaseKey(baseInput({ elements: model.elements.slice(1) })),
    ).not.toBe(k);
    // Mesmo conteúdo em objetos novos (IFC reaberto): mesma chave.
    const copy = new Map(
      rest
        .concat(first)
        .map((m) => [
          m.expressID,
          { ...m, positions: m.positions.slice(), indices: m.indices.slice() },
        ]),
    );
    expect(planBaseKey(baseInput({ meshes: copy }))).toBe(k);
    expect(elementsHash(model.elements, copy)).toBe(
      elementsHash(model.elements, meshes),
    );
  });

  it("grava no disco e reaproveita o que veio do disco", () => {
    clearBaseMemory();
    const saved: [string, string, PlanDrawing][] = [];
    setBaseBackend({ save: (g, k, d) => saved.push([g, k, d]) });
    setBaseGroup("teste");
    const d = cachedBuildPlan(baseInput({ cutHeight: 1.1 }));
    expect(saved).toHaveLength(1);
    expect(saved[0][0]).toBe("teste");
    // Nova sessão: memória vazia, plantas lidas do disco.
    clearBaseMemory();
    const fromDisk = structuredClone(d);
    primeBases([[saved[0][1], fromDisk]]);
    expect(cachedBuildPlan(baseInput({ cutHeight: 1.1 }))).toBe(fromDisk);
    expect(saved).toHaveLength(1);
    setBaseBackend(null);
  });

  it("instalações não entram no cache", () => {
    clearBaseMemory();
    const input = baseInput({ roomLabels: true });
    expect(cachedBuildPlan(input)).not.toBe(cachedBuildPlan(input));
  });

  it("modelo + instalações em camadas = mesma planta de uma vez só", () => {
    const all = buildPlan(baseInput({ roomLabels: true }));
    const base = buildPlan(baseInput());
    const mep = buildPlan(
      baseInput({
        elements: [],
        meshes: new Map(),
        roomLabels: true,
        avoid: base.prims,
      }),
    );
    const merged = mergePlanLayers(base, mep);
    const norm = (d: PlanDrawing) =>
      d.prims.map((p) => JSON.stringify(p)).sort();
    expect(norm(merged)).toEqual(norm(all));
    expect(merged.legend.map((l) => l.key)).toEqual(
      all.legend.map((l) => l.key),
    );
  });
});
