import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { applyGhost, type Prim } from "../src/core/plan/drawing";
import { planRangeOf } from "../src/core/plan/levels";
import { CoordinateSystem } from "../src/core/math";
import { sameWallLink } from "../src/core/conduits";
import { floorPlanOf, parseFloorPlanId } from "../src/core/views";
import type { PlacedPoint } from "../src/core/points";
import { ghostIds, hiddenIds, isLocked, lockedIds } from "../src/core/visibility";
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
    // Padrão: inferior no piso e superior colado na laje de teto.
    expect(r.below).toBe(0);
    expect(r.base + r.above).toBeCloseTo(2.88);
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

describe("caixas embutidas na mesma parede: L e desvio pelo fundo", () => {
  let id = 0;
  // Tomadas reais (com caixa 4×2 embutida) na parede z = 0, normal +z.
  const box = (x: number, y: number): PlacedPoint =>
    ({ id: ++id, guid: `g${id}`, componentId: "tomada-media", tag: `T${id}`, position: [x, y, 0.025], rotation: 0, height: y * 1000, refLevel: 0, storey: "Térreo", system: "Tomadas", params: {}, assembly: { install: "embutida", box: "4x2", modules: ["tomada-10a"] } }) as PlacedPoint;
  const D: [number, number] = [0.05, 0.05];

  it("alturas diferentes: sem a opção, não liga; com ela, em L pela lateral ou por cima/baixo", () => {
    const a = box(0, 0.3);
    const b = box(1.2, 1.1);
    expect(sameWallLink(a, b, D)).toBeNull();
    const lat = sameWallLink(a, b, D, { heights: true, path: "lateral" })!;
    expect(lat.vertices).toHaveLength(3);
    // Sai da lateral de A na altura de A, curva sob B e entra pela base de B.
    expect(lat.vertices[0][1]).toBeCloseTo(0.3);
    expect(lat.vertices[0][0]).toBeGreaterThan(0);
    expect(lat.vertices[1][0]).toBeCloseTo(1.2);
    expect(lat.vertices[1][1]).toBeCloseTo(0.3);
    expect(lat.vertices[2][0]).toBeCloseTo(1.2);
    expect(lat.vertices[2][1]).toBeLessThan(1.1);
    const ver = sameWallLink(a, b, D, { heights: true, path: "vertical" })!;
    // Sai do topo de A, sobe até a altura de B e entra pela lateral de B.
    expect(ver.vertices[0][0]).toBeCloseTo(0);
    expect(ver.vertices[0][1]).toBeGreaterThan(0.3);
    expect(ver.vertices[1][0]).toBeCloseTo(0);
    expect(ver.vertices[1][1]).toBeCloseTo(1.1);
    expect(ver.vertices[2][1]).toBeCloseTo(1.1);
    expect(ver.vertices[2][0]).toBeLessThan(1.2);
    for (const l of [lat, ver]) for (const v of l.vertices) expect(v[2]).toBeLessThan(0);
  });

  it("pelo piso/teto: só verticais na parede, horizontal no piso ou na laje", () => {
    const levels = { piso: -0.05, teto: 2.9 };
    // Tomada baixa e tomada média: desce das duas e corre no piso.
    const baixo = sameWallLink(box(0, 0.3), box(2, 1.3), D, { heights: true, path: "piso-teto", levels })!;
    expect(baixo.mode).toBe("piso");
    expect(baixo.vertices).toHaveLength(4);
    const [a0, a1, b1, b0] = baixo.vertices;
    expect(a0[0]).toBeCloseTo(0);
    expect(a0[1]).toBeLessThan(0.3);
    expect(a1[1]).toBeCloseTo(-0.05);
    expect(b1[1]).toBeCloseTo(-0.05);
    expect(b1[0]).toBeCloseTo(2);
    expect(b0[0]).toBeCloseTo(2);
    expect(b0[1]).toBeLessThan(1.3);
    // Pontos altos: sobe das duas e corre na laje do teto.
    const alto = sameWallLink(box(0, 2.2), box(1, 2.0), D, { heights: true, path: "piso-teto", levels })!;
    expect(alto.mode).toBe("laje");
    expect(alto.vertices[1][1]).toBeCloseTo(2.9);
    expect(alto.vertices[0][1]).toBeGreaterThan(2.2);
  });

  it("mesma altura sem caixa no meio: reto entre as laterais", () => {
    const a = box(0, 0.3);
    const b = box(1.2, 0.3);
    const far = box(3, 0.3);
    const link = sameWallLink(a, b, D, { others: [a, b, far] })!;
    expect(link.vertices).toHaveLength(2);
    expect(link.vertices[0][0]).toBeGreaterThan(0);
    expect(link.vertices[1][0]).toBeLessThan(1.2);
  });

  it("mesma altura com caixa no caminho: sai pelo fundo e passa por trás dela (duas curvas de 90°)", () => {
    const a = box(0, 0.3);
    const b = box(1.2, 0.3);
    const mid = box(0.6, 0.3);
    const link = sameWallLink(a, b, D, { others: [a, mid, b], dia: 0.025 })!;
    expect(link.vertices).toHaveLength(4);
    const [fa, ka, kb, fb] = link.vertices;
    expect(fa[0]).toBeCloseTo(0);
    expect(fb[0]).toBeCloseTo(1.2);
    expect(ka[0]).toBeCloseTo(0);
    expect(kb[0]).toBeCloseTo(1.2);
    expect(ka[2]).toBeCloseTo(kb[2]);
    expect(ka[2]).toBeLessThan(fa[2]);
    // O eixo passa atrás do fundo da caixa do meio, com folga para o eletroduto.
    const backMid = mid.position[2] + (fa[2] - a.position[2]);
    expect(ka[2] + 0.0125).toBeLessThan(backMid);
    for (const v of link.vertices) expect(v[1]).toBeCloseTo(0.3);
  });

  it("caixa no caminho: desvio por cima ou por baixo dela, na parede", () => {
    const a = box(0, 0.3);
    const b = box(1.2, 0.3);
    const mid = box(0.6, 0.3);
    const top = 0.3 + 0.102 / 2; // topo da caixa 4×2 do meio
    const cima = sameWallLink(a, b, D, { others: [a, mid, b], dia: 0.025, detour: "cima" })!;
    expect(cima.vertices).toHaveLength(4);
    const [ea, ka, kb, eb] = cima.vertices;
    expect(ea[1]).toBeGreaterThan(0.3); // sai pelo topo
    expect(ka[1] - 0.0125).toBeGreaterThan(top);
    expect(kb[1]).toBeCloseTo(ka[1]);
    expect(ka[0]).toBeCloseTo(0);
    expect(kb[0]).toBeCloseTo(1.2);
    expect(eb[1]).toBeGreaterThan(0.3);
    expect(ka[2]).toBeCloseTo(ea[2]); // na parede, sem ir para trás
    const baixo = sameWallLink(a, b, D, { others: [a, mid, b], dia: 0.025, detour: "baixo" })!;
    expect(baixo.vertices[0][1]).toBeLessThan(0.3);
    expect(baixo.vertices[1][1] + 0.0125).toBeLessThan(0.3 - 0.102 / 2);
  });
});

describe("visibilidade por disciplina e transparência", () => {
  const els = [el(1, "IFCWALL", "arquitetura", [0, 0, 0], [1, 3, 1]), el(2, "IFCBEAM", "estrutura", [0, 2.6, 0], [1, 3, 1]), el(3, "IFCFLOWTERMINAL", "eletrica", [0, 0, 0], [1, 1, 1])];
  const modelOf = () => "principal";

  it("trava por modelo, disciplina, tipo ou sistema sem ocultar", () => {
    const withSys = { ...els[2], systems: ["Tomadas"] } as ElementInfo;
    const all = [els[0], els[1], withSys];
    expect([...lockedIds(all, modelOf, { lockDisciplines: ["estrutura"] })]).toEqual([2]);
    expect([...lockedIds(all, modelOf, { lockTypes: ["IFCWALL"] })]).toEqual([1]);
    expect([...lockedIds(all, modelOf, { lockSystems: ["Tomadas"] })]).toEqual([3]);
    expect(lockedIds(all, modelOf, { lockModels: ["principal"] }).size).toBe(3);
    expect(isLocked(els[0], modelOf, null, { lockModels: ["projeto"] })).toBe(false);
    // Travar não oculta.
    expect(hiddenIds(all, modelOf, { lockModels: ["principal"] }).size).toBe(0);
  });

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
