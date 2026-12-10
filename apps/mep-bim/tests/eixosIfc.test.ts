import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { DISCIPLINES } from "../src/core/disciplines";
import { gridCrossing, gridSectionPrims } from "../src/core/grids";
import { buildPlan } from "../src/core/plan/build";
import { annotationShown, toggleRule } from "../src/core/visibility";
import { viewDrawing, type ModelContext } from "../src/core/viewDrawing";
import type { ViewDef } from "../src/core/views";
import { loadIfc } from "../src/ifc/loadIfc";

/** Exemplo com um IfcGrid: eixo "A" (polilinha, vertical em x = 1 m) e eixo "1" (IfcLine, horizontal em y = 0). */
function withGrid(): Uint8Array {
  const src = readFileSync(join(__dirname, "..", "samples", "exemplo-apartamento.ifc"), "utf8");
  const extra = [
    "#91001=IFCCARTESIANPOINT((1000.,0.,0.));",
    "#91002=IFCAXIS2PLACEMENT3D(#91001,$,$);",
    "#91003=IFCLOCALPLACEMENT(#27,#91002);",
    "#91004=IFCCARTESIANPOINT((0.,-1000.));",
    "#91005=IFCCARTESIANPOINT((0.,6000.));",
    "#91006=IFCPOLYLINE((#91004,#91005));",
    "#91007=IFCGRIDAXIS('A',#91006,.T.);",
    "#91008=IFCCARTESIANPOINT((-2000.,0.));",
    "#91009=IFCDIRECTION((1.,0.));",
    "#91010=IFCVECTOR(#91009,9000.);",
    "#91011=IFCLINE(#91008,#91010);",
    "#91012=IFCGRIDAXIS('1',#91011,.T.);",
    "#91013=IFCGRID('3APTGRID00000000000001',$,'Eixos',$,$,#91003,$,(#91007),(#91012),$,$);",
    "#91014=IFCRELCONTAINEDINSPATIALSTRUCTURE('3APTGRID00000000000002',$,$,$,(#91013),#28);",
  ].join("\n");
  const i = src.lastIndexOf("ENDSEC;");
  return new TextEncoder().encode(`${src.slice(0, i)}${extra}\n${src.slice(i)}`);
}

describe("eixos do IFC (IfcGrid)", () => {
  it("lê os eixos com nome e posição, e desenha na planta, no corte e respeita a visibilidade", async () => {
    const api = new IfcAPI();
    await api.Init();
    const model = loadIfc(api, withGrid());
    const byTag = Object.fromEntries(model.grids.map((g) => [g.tag, g]));
    expect(Object.keys(byTag).sort()).toEqual(["1", "A"]);
    const r = (p: number[]) => p.map((v) => +v.toFixed(3));
    expect([r(byTag.A.a), r(byTag.A.b)]).toEqual([[1, -1], [1, 6]]);
    expect([r(byTag["1"].a), r(byTag["1"].b)]).toEqual([[-1, 0], [8, 0]]);
    expect(byTag.A.storey).toBe("Pavimento tipo");

    const plan = buildPlan({
      elements: model.elements,
      meshes: new Map(model.meshes.map((m) => [m.expressID, m])),
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      storey: "Pavimento tipo",
      cutHeight: 1.2,
      points: [],
      runs: [],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: false, circuits: false, power: false, sizes: false },
      spaces: model.spaces,
      grids: model.grids,
    });
    const eixos = plan.prims.filter((p) => p.layer === "ANOT-EIXOS");
    expect(eixos.filter((p) => p.t === "line" && p.dashdot)).toHaveLength(2);
    expect(eixos.filter((p) => p.t === "text").map((p) => (p.t === "text" ? p.text : "")).sort()).toEqual(["1", "1", "A", "A"]);
    // Ambientes com o nome do IFC (LongName).
    expect(plan.prims.some((p) => p.t === "text" && p.layer === "ARQ-AMBIENTES" && p.text === "SALA")).toBe(true);

    // Corte ao longo de y = 2: cruza o eixo A em x = 1 (u = 2 a partir de x = −1); o eixo 1 é paralelo.
    expect(gridCrossing(byTag.A, [-1, 2], [5, 2])).toBeCloseTo(2 / 6);
    expect(gridCrossing(byTag["1"], [-1, 2], [5, 2])).toBeNull();
    const sec = gridSectionPrims(model.grids, [-1, 2], [5, 2], 6, 0, 3, 50);
    const vline = sec.find((p) => p.t === "line");
    expect(vline && vline.t === "line" ? [vline.a[0], vline.b[0]] : null).toEqual([2, 2]);

    // Visibilidade: ocultar na vista some com eixos, ambientes e marcas de corte.
    const rules = toggleRule(toggleRule(toggleRule({}, "annotations", "eixos", true), "annotations", "ambientes", true), "annotations", "cortes", true);
    expect(annotationShown("eixos", null, rules)).toBe(false);
    expect(annotationShown("eixos", {}, {})).toBe(true);
    const view: ViewDef = { id: "v1", kind: "planta", section: "documentacao", name: "Planta", storey: "Pavimento tipo", scale: 50, cutHeight: 1.2 } as ViewDef;
    const corte: ViewDef = { id: "c1", kind: "corte", section: "documentacao", name: "Corte A", scale: 50, storey: "Pavimento tipo", cut: { a: [-1, 2], b: [5, 2], side: 1, depth: 3 } } as ViewDef;
    const ctx: ModelContext = {
      elements: model.elements,
      meshes: new Map(model.meshes.map((m) => [m.expressID, m])),
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      points: [],
      runs: [],
      spaces: model.spaces,
      drafts: [],
      views: [view, corte],
      projectDisciplines: [],
      grids: model.grids,
    };
    const has = (v: ViewDef, c: ModelContext) => {
      const d = viewDrawing(v, c)!;
      return {
        eixos: d.prims.some((p) => p.layer === "ANOT-EIXOS"),
        ambientes: d.prims.some((p) => p.layer === "ARQ-AMBIENTES"),
        cortes: d.prims.some((p) => p.layer === "ANOT-VISTAS"),
      };
    };
    expect(has(view, ctx)).toEqual({ eixos: true, ambientes: true, cortes: true });
    expect(has({ ...view, hidden: rules }, ctx)).toEqual({ eixos: false, ambientes: false, cortes: false });
    // Regra geral do projeto também vale.
    expect(has(view, { ...ctx, visibility: { annotations: ["eixos"] } }).eixos).toBe(false);
    // No corte, o eixo A aparece como linha vertical.
    expect(viewDrawing(corte, ctx)!.prims.some((p) => p.layer === "ANOT-EIXOS" && p.t === "text" && p.text === "A")).toBe(true);
    expect(viewDrawing({ ...corte, hidden: rules }, ctx)!.prims.some((p) => p.layer === "ANOT-EIXOS")).toBe(false);
  });
});
