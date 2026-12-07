import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { applyGhost, type Prim } from "../src/core/plan/drawing";
import { planRangeOf } from "../src/core/plan/levels";
import { CoordinateSystem } from "../src/core/math";
import { sameWallLink } from "../src/core/conduits";
import { floorPlanOf, parseFloorPlanId } from "../src/core/views";
import { ghostIds, hiddenIds } from "../src/core/visibility";
import type { ElementInfo, Vec3 } from "../src/core/types";
import type { TriangleMesh } from "../src/core/obb";

const el = (id: number, ifcType: string, discipline: string, min: Vec3, max: Vec3, predefinedType: string | null = null): ElementInfo =>
  ({ expressID: id, globalId: "", ifcType, name: ifcType, objectType: null, predefinedType, typeObjectName: null, storey: "Térreo", systems: [], discipline, category: "outro", bbox: { min, max }, length: null, size: null }) as ElementInfo;

/** Caixa (12 triângulos) entre min e max. */
function boxMesh(min: Vec3, max: Vec3): TriangleMesh {
  const p: number[] = [];
  for (let i = 0; i < 8; i++) p.push(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]);
  const f = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
  return { positions: new Float32Array(p), indices: new Uint32Array(f) } as TriangleMesh;
}

const levels = [
  { name: "Térreo", level: 0 },
  { name: "1º", level: 3 },
];

describe("planta geral (do piso ao teto)", () => {
  it("existe para cada pavimento e vai do piso até a laje de teto, com corte a 1,5 m", () => {
    const v = floorPlanOf([], "trabalho", "geral", "Térreo");
    expect(parseFloorPlanId(v.id)).toMatchObject({ type: "geral", storey: "Térreo" });
    const slabs = [el(1, "IFCSLAB", "estrutura", [0, -0.15, 0], [10, 0, 10]), el(2, "IFCSLAB", "estrutura", [0, 2.88, 0], [10, 3, 10])];
    const r = planRangeOf(v, slabs, levels)!;
    expect(r.type).toBe("geral");
    expect(r.base).toBe(0);
    expect(r.cut).toBeCloseTo(1.5);
    expect(r.base + r.above).toBeCloseTo(2.88 + 0.2);
  });

  it("desenha o forro em hachura cinza translúcida só na planta geral", () => {
    const forro = el(10, "IFCCOVERING", "arquitetura", [1, 2.6, 1], [4, 2.62, 4], "CEILING");
    const meshes = new Map([[10, boxMesh(forro.bbox!.min, forro.bbox!.max)]]);
    const base = { elements: [forro], meshes, cs: new CoordinateSystem(), storeyLevels: levels, storey: "Térreo", cutHeight: 1.2, points: [], runs: [], scale: 50, disciplines: new Set(["arquitetura"] as const), labels: { tags: true, circuits: true, power: true, sizes: true } };
    const geral = buildPlan({ ...base, range: { type: "geral", base: 0, below: 1, above: 3.08, cut: 1.5 } } as never);
    const forros = geral.prims.filter((p) => p.layer === "ARQ-FORRO");
    expect(forros.length).toBe(1);
    expect(forros[0]).toMatchObject({ t: "poly", closed: true, fill: "#c8c8c8" });
    expect(forros[0].opacity).toBeLessThan(1);
    const piso = buildPlan({ ...base, range: { type: "piso", base: 0, below: 1, above: 1.5 } } as never);
    expect(piso.prims.some((p) => p.layer === "ARQ-FORRO")).toBe(false);
  });
});

describe("tomadas na mesma parede e na mesma altura", () => {
  // Parede no plano z = 0, normal +z (rotação 0); centro dos pontos 2,5 cm à frente da face.
  const pt = (x: number, y: number, rotation = 0, install: "embutida" | "aparente" = "embutida") =>
    ({ position: [x, y, 0.025] as Vec3, rotation, assembly: { install } as never });

  it("liga reto de caixa a caixa por dentro da parede", () => {
    const link = sameWallLink(pt(0, 0.3), pt(1.2, 0.3), [0.05, 0.05])!;
    expect(link.mode).toBe("alvenaria");
    expect(link.vertices).toHaveLength(2);
    for (const v of link.vertices) {
      expect(v[1]).toBeCloseTo(0.3);
      expect(v[2]).toBeLessThan(0); // dentro da parede
    }
  });

  it("entre conduletes aparentes: na linha dos conduletes", () => {
    const link = sameWallLink(pt(0, 0.3, 0, "aparente"), pt(1, 0.3, 0, "aparente"), [0.05, 0.05])!;
    expect(link.mode).toBe("alvenaria-aparente");
    expect(link.vertices[0][2]).toBeCloseTo(0.025);
  });

  it("alturas diferentes, paredes diferentes ou faces opostas: não liga direto", () => {
    expect(sameWallLink(pt(0, 0.3), pt(1, 1.1), [0.05, 0.05])).toBeNull();
    expect(sameWallLink(pt(0, 0.3), pt(1, 0.3, Math.PI / 2), [0.05, 0.05])).toBeNull();
    expect(sameWallLink(pt(0, 0.3), { ...pt(1, 0.3), position: [1, 0.3, 0.5] }, [0.05, 0.05])).toBeNull();
  });
});

describe("visibilidade por disciplina e transparência", () => {
  const els = [el(1, "IFCWALL", "arquitetura", [0, 0, 0], [1, 3, 1]), el(2, "IFCBEAM", "estrutura", [0, 2.6, 0], [1, 3, 1]), el(3, "IFCFLOWTERMINAL", "eletrica", [0, 0, 0], [1, 1, 1])];
  const modelOf = () => "principal";

  it("oculta uma disciplina inteira", () => {
    expect([...hiddenIds(els, modelOf, { disciplines: ["estrutura"] })]).toEqual([2]);
  });

  it("transparência por disciplina ou tipo, na vista e na geral", () => {
    expect([...ghostIds(els, { ghostDisciplines: ["arquitetura"] })]).toEqual([1]);
    expect([...ghostIds(els, null, { ghostTypes: ["IFCBEAM"] })]).toEqual([2]);
    expect(ghostIds(els, {}, undefined).size).toBe(0);
  });

  it("na planta, os elementos transparentes ficam translúcidos", () => {
    const prims: Prim[] = [
      { t: "line", a: [0, 0], b: [1, 0], weight: 0.3, layer: "A", color: "#000", id: 1 },
      { t: "line", a: [0, 0], b: [1, 0], weight: 0.3, layer: "A", color: "#000", id: 3 },
    ];
    const out = applyGhost(prims, new Set([1]));
    expect(out[0].opacity).toBeLessThan(1);
    expect(out[1].opacity).toBeUndefined();
  });
});
