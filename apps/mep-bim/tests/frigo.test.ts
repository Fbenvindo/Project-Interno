import { describe, expect, it } from "vitest";
import { aplicarFrigo, dimensionarFrigo, FRIGO_RUN_TYPE, indiceDeBtu, parDe, parLabel, parSize, refnetJunta } from "../src/core/frigo";
import { frigoModels } from "../src/core/frigo3d";
import { hvacMesh } from "../src/core/hvac3d";
import type { PlacedPoint } from "../src/core/points";
import { RUN_TYPE_BY_ID, runFittings, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const pt = (id: number, componentId: string, tag: string, position: Vec3, params: Record<string, string | number>): PlacedPoint => ({
  id,
  guid: `g${id}`,
  componentId,
  tag,
  position,
  rotation: 0,
  height: 0,
  refLevel: 0,
  storey: null,
  system: "",
  params,
});
const run = (id: number, tag: string, vertices: Vec3[]): Run => ({
  id,
  guid: `r${id}`,
  typeId: FRIGO_RUN_TYPE,
  tag,
  size: parSize({ liq: 9.5, gas: 15.9 }),
  system: "Refrigerante",
  slope: 0,
  vertices,
  params: {},
});

// Condensadora de 10 HP e três hi-walls (12, 18 e 24 mil BTU/h → índices 32, 50 e 63).
const points = [
  pt(-1, "condensadora-vrf", "CD-1", [0, 0.8, 0], { Capacidade: 10 }),
  pt(-2, "evaporadora-hiwall", "EV-1", [10, 2.5, 0], { Capacidade: 12000 }),
  pt(-3, "evaporadora-hiwall", "EV-2", [15, 2.5, 0], { Capacidade: 18000 }),
  pt(-4, "evaporadora-hiwall", "EV-3", [20, 2.5, 0], { Capacidade: 24000 }),
];
const runs = [
  run(1, "FR-1", [[0, 0.8, 0], [0, 2.8, 0], [20, 2.8, 0], [20, 2.5, 0]]),
  run(2, "FR-2", [[10, 2.8, 0], [10, 2.5, 0]]),
  run(3, "FR-3", [[15, 2.8, 0], [15, 2.5, 0]]),
];

describe("rede frigorífica VRF", () => {
  it("catálogo: par, índice e refnet", () => {
    expect(parLabel({ liq: 9.5, gas: 15.9 })).toBe('3/8" × 5/8"');
    expect(parDe(parSize({ liq: 6.4, gas: 12.7 }))).toEqual({ liq: 6.4, gas: 12.7 });
    expect([12000, 18000, 24000].map(indiceDeBtu)).toEqual([32, 50, 63]);
    expect([199, 200, 289, 290, 639, 640].map(refnetJunta)).toEqual(["KHRQ22M20T", "KHRQ22M29T9", "KHRQ22M29T9", "KHRQ22M64T", "KHRQ22M64T", "KHRQ22M75T"]);
    const t = RUN_TYPE_BY_ID[FRIGO_RUN_TYPE];
    expect(t.sizes.map((s) => s.label)).toContain(t.defaultSize);
    expect(t.systemType).toBe("REFRIGERATION");
  });

  it("dimensiona pela topologia: principal, refnets e ramais", () => {
    const res = dimensionarFrigo(runs, points);
    expect(res.avisos).toEqual([]);
    expect(res.sistemas).toHaveLength(1);
    const s = res.sistemas[0];
    expect(s.evaporadoras).toBe(3);
    expect(s.indiceInstalado).toBe(145);
    expect(s.razao).toBeCloseTo(145 / 250);
    expect(s.maiorReal).toBeCloseTo(22.3);
    expect(s.aposPrimeiroRefnet).toBeCloseTo(10.3);
    expect(s.desnivelAbaixo).toBeCloseTo(1.7);
    expect(s.refnets.map((r) => [r.modelo, r.indice])).toEqual([
      ["KHRQ22M29T9", 145],
      ["KHRQ22M20T", 113],
    ]);
    const by = new Map(res.trechos.map((t) => [t.tag, t]));
    expect(by.get("FR-1")).toMatchObject({ funcao: "principal", indice: 145, par: { liq: 9.5, gas: 22.2 } });
    expect(by.get("FR-2")).toMatchObject({ funcao: "evaporadora", indice: 32, par: { liq: 6.4, gas: 12.7 }, refnet: "KHRQ22M29T9" });
    expect(by.get("FR-3")).toMatchObject({ funcao: "evaporadora", indice: 50, refnet: "KHRQ22M20T" });
    // FR-1 atravessa dois refnets: pede divisão para reduzir a bitola a jusante.
    expect(s.avisos.some((a) => a.startsWith("FR-1"))).toBe(true);
  });

  it("aplica bitolas e mostra o refnet no tê", () => {
    const ch = aplicarFrigo(dimensionarFrigo(runs, points));
    const next = runs.map((r) => ({ ...r, ...ch.get(r.id)!, params: { ...r.params, ...ch.get(r.id)!.params } }));
    expect(next[1].size.label).toBe('1/4" × 1/2"');
    const tes = runFittings(next).filter((f) => f.kind === "te");
    expect(tes.map((f) => f.label).sort()).toEqual(["Refnet KHRQ22M20T", "Refnet KHRQ22M29T9"]);
  });

  it("avisa limites e trechos soltos", () => {
    const far = [...points.slice(0, 3), pt(-4, "evaporadora-hiwall", "EV-3", [200, 2.5, 0], { Capacidade: 24000 })];
    const longRuns = [run(1, "FR-1", [[0, 0.8, 0], [0, 2.8, 0], [200, 2.8, 0], [200, 2.5, 0]]), runs[1], runs[2], run(9, "FR-9", [[50, 5, 5], [52, 5, 5]])];
    const res = dimensionarFrigo(longRuns, far);
    const av = res.sistemas[0].avisos.join("\n");
    expect(av).toMatch(/Maior comprimento real/);
    expect(av).toMatch(/após o primeiro refnet/);
    expect(res.avisos.join()).toMatch(/FR-9/);
  });

  it("modelo 3D: tubos, curvas e refnets com geometria finita", () => {
    const m = frigoModels(runs);
    const all = [...m.pieces.values()].flat();
    expect(all.filter((p) => p.kind === "te")).toHaveLength(2);
    expect(all.filter((p) => p.kind === "curva")).toHaveLength(2);
    for (const p of all) {
      expect(p.mesh.indices.length).toBeGreaterThan(0);
      expect([...p.mesh.positions].every(Number.isFinite)).toBe(true);
    }
    const h = hvacMesh("refnet-coletor", {})!;
    expect(h.indices.length).toBeGreaterThan(0);
  });
});
