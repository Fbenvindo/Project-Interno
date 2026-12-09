import { describe, expect, it } from "vitest";
import { planRangeOf } from "../src/core/plan/levels";
import type { ViewDef } from "../src/core/views";

const levels = [
  { name: "Térreo", level: 0 },
  { name: "1º", level: 3 },
];
const amp = (p: Partial<ViewDef> = {}): ViewDef => ({ id: "ampliacao-x", name: "Ampliação 1", kind: "ampliacao", section: "trabalho", storey: "Térreo", scale: 25, cutHeight: 1.2, region: { min: [0, 0], max: [3, 3] }, ...p });

describe("ampliação: altura de corte, profundidade e limite superior", () => {
  it("padrão: corte a 1,2 m, vê até 1 m abaixo do piso e instalações até o pavimento de cima", () => {
    const r = planRangeOf(amp(), [], levels)!;
    expect(r.type).toBe("piso");
    expect(r.cut).toBeCloseTo(1.2);
    expect(r.base - r.below).toBeCloseTo(-1);
    expect(r.base + r.above).toBeCloseTo(2.95);
  });
  it("profundidade menor que o corte: a vista para antes do piso", () => {
    const r = planRangeOf(amp({ viewDepth: 0.5 }), [], levels)!;
    expect(r.base - r.below).toBeCloseTo(0.7);
  });
  it("limite superior escolhido", () => {
    const r = planRangeOf(amp({ viewTop: 2.4 }), [], levels)!;
    expect(r.base + r.above).toBeCloseTo(2.4);
  });
  it("tomadas e luminárias do exemplo: luminárias somem com limite abaixo do forro; com profundidade 0, só o corte", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { IfcAPI } = await import("web-ifc");
    const { loadIfc } = await import("../src/ifc/loadIfc");
    const { buildPlan } = await import("../src/core/plan/build");
    const api = new IfcAPI();
    await api.Init();
    const model = loadIfc(api, new Uint8Array(readFileSync(join(__dirname, "..", "samples", "exemplo-mep.ifc"))));
    const meshes = new Map(model.meshes.map((m) => [m.expressID, m]));
    const storey = model.storeys[0];
    const ids = (p: Partial<ViewDef>) => {
      const v = amp({ storey, ...p });
      const d = buildPlan({ elements: model.elements, meshes, cs: model.coordinates, storeyLevels: model.storeyLevels, storey, cutHeight: v.cutHeight!, points: [], runs: [], scale: 25, disciplines: new Set(["arquitetura", "estrutura", "eletrica", "hidraulica", "hvac", "incendio", "telecom", "gas", "outros"] as never), labels: { tags: true, circuits: true, power: true, sizes: true }, range: planRangeOf(v, model.elements, model.storeyLevels) });
      return new Set(d.prims.map((q) => q.id).filter((x): x is number => typeof x === "number"));
    };
    const of = (t: string) => model.elements.filter((e) => e.ifcType === t && e.storey === storey).map((e) => e.expressID);
    const lights = of("IFCLIGHTFIXTURE");
    const outlets = of("IFCOUTLET");
    const all = ids({});
    expect(lights.every((id) => all.has(id))).toBe(true);
    expect(outlets.every((id) => all.has(id))).toBe(true);
    const low = ids({ viewTop: 1.5 });
    expect(lights.some((id) => low.has(id))).toBe(false);
    expect(outlets.every((id) => low.has(id))).toBe(true);
  });
});
