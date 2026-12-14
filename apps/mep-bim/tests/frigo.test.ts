import { describe, expect, it } from "vitest";
import { aplicarFrigo, dimensionarFrigo, FRIGO_RUN_TYPE, indiceDeBtu, parDe, parLabel, parPrincipal, parSize, refnetColetor, refnetJunta, refnetPrimeira } from "../src/core/frigo";
import { hvacPortWorld } from "../src/core/hvac";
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

// Condensadora de 10 HP e três hi-walls (12, 18 e 24 mil BTU/h → índices 31,25, 50 e 62,5).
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
    expect([12000, 18000, 24000].map(indiceDeBtu)).toEqual([31.25, 50, 62.5]);
    // Daikin VRV 6 (RXYQ-BRYM): juntas KHRP26A, primeira junta pela condensadora, coletores KHRP26M.
    expect([199, 200, 289, 290, 639, 640].map(refnetJunta)).toEqual(["KHRP26A22T", "KHRP26A33T", "KHRP26A33T", "KHRP26A72T", "KHRP26A72T", "KHRP26A73T"]);
    expect([8, 10, 12, 22, 24].map(refnetPrimeira)).toEqual(["KHRP26A33T", "KHRP26A33T", "KHRP26A72T", "KHRP26A72T", "KHRP26A73T"]);
    expect([refnetColetor(150, 4), refnetColetor(150, 6), refnetColetor(300, 8), refnetColetor(700, 8)]).toEqual(["KHRP26M22H", "KHRP26M33H", "KHRP26M72H", "KHRP26M73H + KHRP26M73HP"]);
    // Linha principal (líquido × gás, mm) por HP.
    expect([8, 10, 12, 18, 24, 26, 36, 74].map((hp) => [parPrincipal(hp).liq, parPrincipal(hp).gas])).toEqual([
      [9.5, 19.1],
      [9.5, 22.2],
      [12.7, 28.6],
      [15.9, 28.6],
      [15.9, 34.9],
      [19.1, 34.9],
      [19.1, 41.3],
      [22.2, 41.3],
    ]);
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
    expect(s.indiceInstalado).toBe(143.75);
    expect(s.razao).toBeCloseTo(143.75 / 250);
    expect(s.maiorReal).toBeCloseTo(22.3);
    // Duas juntas refnet no caminho até EV-3: + 2 × 0,5 m.
    expect(s.maiorEquivalente).toBeCloseTo(23.3);
    expect(s.aposPrimeiroRefnet).toBeCloseTo(10.3);
    expect(s.desnivelAbaixo).toBeCloseTo(1.7);
    expect(s.refnets.map((r) => [r.modelo, r.indice])).toEqual([
      ["KHRP26A33T", 143.75],
      ["KHRP26A22T", 112.5],
    ]);
    const by = new Map(res.trechos.map((t) => [t.tag, t]));
    expect(by.get("FR-1")).toMatchObject({ funcao: "principal", indice: 143.75, par: { liq: 9.5, gas: 22.2 } });
    expect(by.get("FR-2")).toMatchObject({ funcao: "evaporadora", indice: 31.25, par: { liq: 6.4, gas: 12.7 }, refnet: "KHRP26A33T" });
    expect(by.get("FR-3")).toMatchObject({ funcao: "evaporadora", indice: 50, refnet: "KHRP26A22T" });
    // FR-1 atravessa dois refnets: pede divisão para reduzir a bitola a jusante.
    expect(s.avisos.some((a) => a.startsWith("FR-1"))).toBe(true);
  });

  it("aplica bitolas e mostra o refnet no tê", () => {
    const ch = aplicarFrigo(dimensionarFrigo(runs, points));
    const next = runs.map((r) => ({ ...r, ...ch.get(r.id)!, params: { ...r.params, ...ch.get(r.id)!.params } }));
    expect(next[1].size.label).toBe('1/4" × 1/2"');
    const tes = runFittings(next).filter((f) => f.kind === "te");
    expect(tes.map((f) => f.label).sort()).toEqual(["Refnet KHRP26A22T", "Refnet KHRP26A33T"]);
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

  it("conexões dos equipamentos conforme o catálogo e caixa de ligação do split", () => {
    // Hi-wall FXAQ (929 × 298 × 258): furo da parede 70 mm da lateral direita e 49 mm acima da base.
    const ev = pt(-9, "evaporadora-hiwall", "EV-9", [5, 2.2, 1], {});
    const pe = hvacPortWorld(ev)!;
    expect(pe.point[0]).toBeCloseTo(5 + 0.929 / 2 - 0.07);
    expect(pe.point[1]).toBeCloseTo(2.2 - 0.298 / 2 + 0.049);
    expect(pe.point[2]).toBeCloseTo(1 - 0.258 / 2);
    // Girado 90°: a lateral direita vira −z.
    const rot = hvacPortWorld({ ...ev, rotation: Math.PI / 2 })!;
    expect(rot.point[2]).toBeCloseTo(1 - (0.929 / 2 - 0.07));
    expect(rot.n[0]).toBeCloseTo(-1);
    // RXYQ 8–12 HP (930 × 1660 × 765): abertura frontal inferior esquerda.
    const cd = hvacPortWorld(points[0])!;
    expect(cd.point[0]).toBeCloseTo(-0.465 + 0.229);
    expect(cd.point[2]).toBeCloseTo(0.765 / 2);
    // Trecho que chega na conexão (fora da caixa do ponto) e caixa de ligação junto à hi-wall.
    const cx = pt(-5, "caixa-split", "CS-1", [20.4, 1.9, -0.13], {});
    const ligRuns = [
      run(1, "FR-1", [cd.point, [cd.point[0], 2.8, cd.point[2]], [20.4, 2.8, cd.point[2]], [20.4, 2.8, -0.2], [20.4, 1.9, -0.2]]),
      run(2, "FR-2", [[10, 2.8, cd.point[2]], [10, 2.5, cd.point[2]], [10, 2.5, 0]]),
    ];
    const res = dimensionarFrigo(ligRuns, [points[0], points[1], points[3], cx]);
    expect(res.avisos).toEqual([]);
    const s = res.sistemas[0];
    expect(s.evaporadoras).toBe(2);
    expect(s.indiceInstalado).toBe(31.25 + 62.5);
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
    for (const id of ["refnet-coletor", "caixa-split"]) {
      const h = hvacMesh(id, {})!;
      expect(h.indices.length).toBeGreaterThan(0);
    }
  });
});
