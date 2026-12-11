import { describe, expect, it } from "vitest";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";
import { buildPlan } from "../src/core/plan/build";
import { polygonArea } from "../src/core/plan/section";
import { newGuid, newPointId, pointSize, type PlacedPoint } from "../src/core/points";
import { annotationShown } from "../src/core/visibility";

const defaults = (id: string) => Object.fromEntries(COMPONENT_BY_ID[id].params.map((p) => [p.name, p.default]));
const pt = (componentId: string, over: Partial<PlacedPoint> = {}): PlacedPoint => ({
  id: newPointId(), guid: newGuid(), componentId, tag: "Q", position: [0, 0, 0], rotation: 0, height: 0, refLevel: 0, storey: "T", system: "", params: defaults(componentId), ...over,
});
const plan = (points: PlacedPoint[], clearance?: boolean) =>
  buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: [{ name: "T", level: 0 }], storey: "T", cutHeight: 1.2, points, runs: [], scale: 50, disciplines: new Set(["eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, clearance });
const area = (pts: unknown) => Math.abs(polygonArea(pts as [number, number][]));

describe("área livre dos quadros", () => {
  it("QGBT: 1,5 m na frente e 0,8 m nas laterais e no fundo", () => {
    const q = pt("qgbt");
    const [w, d] = pointSize(q, COMPONENT_BY_ID.qgbt).map((v) => v / 1000);
    const fill = plan([q], true).prims.filter((p) => p.layer === "ELE-AREA-LIVRE" && p.t === "poly" && p.fill);
    expect(fill).toHaveLength(1);
    expect(area((fill[0] as { pts: unknown }).pts)).toBeCloseTo((w + 1.6) * (d + 1.5 + 0.8), 4);
  });
  it("quadro de parede: sem faixa atrás (parede)", () => {
    const q = pt("quadro-distribuicao", { height: 1.5 });
    const [w, d] = pointSize(q, COMPONENT_BY_ID["quadro-distribuicao"]).map((v) => v / 1000);
    const fill = plan([q], true).prims.filter((p) => p.layer === "ELE-AREA-LIVRE" && p.t === "poly" && p.fill);
    expect(area((fill[0] as { pts: unknown }).pts)).toBeCloseTo((w + 1.6) * (d + 1.5), 4);
  });
  it("controlada pela Visibilidade da vista", () => {
    expect(plan([pt("qgbt")]).prims.some((p) => p.layer === "ELE-AREA-LIVRE")).toBe(false);
    expect(annotationShown("area-livre", { annotations: ["area-livre"] })).toBe(false);
    expect(annotationShown("area-livre", {})).toBe(true);
  });
});
