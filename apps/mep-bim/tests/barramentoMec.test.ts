import { describe, expect, it } from "vitest";
import { buswayModels, buswayPacks } from "../src/core/busway3d";
import { COMPONENT_BY_ID } from "../src/core/library";
import {
  COFRE_ID,
  MEC,
  mecCommRoutes,
  mecFeedRoute,
  mecMesh,
  mecProblems,
  mecUnits,
  nearestCofre,
} from "../src/core/mec";
import { newGuid } from "../src/core/points";
import {
  buswayCurrent,
  newRunId,
  RUN_TYPE_BY_ID,
  runFittings,
  type Run,
} from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const bus = (
  vertices: Vec3[],
  typeId = "barramento-cobre",
  size = "800 A",
): Run => {
  const t = RUN_TYPE_BY_ID[typeId];
  return {
    id: newRunId(),
    guid: newGuid(),
    typeId,
    tag: "BW",
    size: t.sizes.find((s) => s.label === size)!,
    system: "",
    slope: 0,
    vertices,
    params: {},
  };
};
const bounds = (p: ArrayLike<number>, axis: number) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = axis; i < p.length; i += 3) {
    lo = Math.min(lo, p[i]);
    hi = Math.max(hi, p[i]);
  }
  return [lo, hi];
};

describe("barramento blindado", () => {
  it("tipos de cobre e alumínio com corrente nominal no tamanho", () => {
    const cu = RUN_TYPE_BY_ID["barramento-cobre"];
    const al = RUN_TYPE_BY_ID["barramento-aluminio"];
    expect(cu.segmentType).toBe("IFCCABLESEGMENT");
    expect(buswayCurrent(cu.sizes.find((s) => s.label === "800 A")!)).toBe(800);
    // Alumínio mais alto que cobre na mesma corrente; dois pacotes nas correntes altas.
    expect(al.sizes.find((s) => s.label === "800 A")!.height).toBeGreaterThan(
      cu.sizes.find((s) => s.label === "800 A")!.height,
    );
    expect(buswayPacks(cu.sizes.find((s) => s.label === "3200 A")!.width)).toBe(
      2,
    );
  });

  it("horizontal + prumada: retos, cotovelo em bloco e recuo até a face", () => {
    const r = bus([
      [0, 3, 0],
      [7, 3, 0],
      [7, 9, 0],
    ]);
    const m = buswayModels([r]);
    const pcs = m.pieces.get(r.id)!;
    expect(pcs.filter((p) => p.kind === "reta")).toHaveLength(2);
    expect(pcs.filter((p) => p.kind === "curva")).toHaveLength(1);
    expect(m.handled.has(`${r.id}:0`)).toBe(true);
    expect(runFittings([r])).toHaveLength(1);
    const h = pcs.find((p) => p.kind === "reta" && p.index === 0)!;
    const [, xmax] = bounds(h.mesh.positions, 0);
    // Termina antes do bloco (meia-altura 105/2 + folga), em mm relativos ao início.
    expect(xmax).toBeLessThan(7000 - 50);
    expect(xmax).toBeGreaterThan(6800);
  });

  it("tê entre barramentos fica a cargo do modelo do barramento", () => {
    const main = bus([
      [0, 3, 0],
      [8, 3, 0],
    ]);
    const branch = bus([
      [4, 3, 0],
      [4, 3, 3],
    ]);
    const m = buswayModels([main, branch]);
    const te = runFittings([main, branch]).find((f) => f.kind === "te")!;
    expect(m.handled.has(`${branch.id}:${te.index}`)).toBe(true);
    const st = m.pieces.get(branch.id)!.find((p) => p.kind === "reta")!;
    expect(st.position[2]).toBeGreaterThan(0.06);
  });
});

describe("caixas MEC (Enel)", () => {
  const mec = (
    componentId: string,
    params: Record<string, string | number> = {},
    position: Vec3 = [0, 1.21, 0],
    rotation = 0,
  ) => ({
    componentId,
    position,
    rotation,
    params: {
      ...Object.fromEntries(
        COMPONENT_BY_ID[componentId].params.map((p) => [p.name, p.default]),
      ),
      ...params,
    },
  });

  it("componentes com tamanho e altura da base da norma", () => {
    for (const [id, m] of [
      ["mec-vi", MEC.VI],
      ["mec-ii", MEC.II],
      ["mec-xii", MEC.XII],
    ] as const) {
      const d = COMPONENT_BY_ID[id];
      expect(d.size).toEqual([m.W, 250, m.H]);
      const base = d.defaultHeight - m.H / 2;
      expect(base).toBeGreaterThanOrEqual(m.base[0]);
      expect(base).toBeLessThanOrEqual(m.base[1]);
    }
    expect(COMPONENT_BY_ID[COFRE_ID]).toBeTruthy();
  });

  it("medidores configuráveis por fase e conferência de capacidade", () => {
    const p = mec("mec-vi", {
      "Medidores monofásicos": 3,
      "Medidores bifásicos": 0,
      "Medidores trifásicos": 2,
    }).params;
    expect(mecUnits(p)).toEqual([1, 1, 1, 3, 3]);
    expect(mecProblems("VI", p)).toEqual([]);
    expect(mecProblems("VI", { ...p, "Medidores trifásicos": 4 })[0]).toMatch(
      /até 6/,
    );
    expect(
      mecProblems("II", { ...p, "Disjuntor geral": 250 }).some((x) =>
        /200 A/.test(x),
      ),
    ).toBe(true);
    const closed = mecMesh("VI", [1, 1, 1, 3, 3], false);
    const open = mecMesh("VI", [1, 1, 1, 3, 3], true);
    expect(open.indices.length).toBeGreaterThan(closed.indices.length);
    // Fechada: cabe na caixa (500 × 1620), só ferragens para fora.
    const [x0, x1] = bounds(closed.positions, 0);
    expect(x1 - x0).toBeLessThan(500 + 30);
  });

  it("comunicação: dois Ø32 ao lado da caixa, entrando pela lateral junto ao disjuntor", () => {
    const p = mec("mec-vi");
    const [up, down] = mecCommRoutes(p, 0, 3)!;
    expect(up[0][1]).toBeCloseTo(3, 6);
    expect(down[0][1]).toBeCloseTo(-0.15, 6);
    // Termina na face lateral direita (x = +250 mm), acima do meio da caixa.
    expect(up[2][0]).toBeCloseTo(0.25, 6);
    expect(up[2][1]).toBeGreaterThan(1.21);
    expect(up[1][0]).toBeCloseTo(0.4, 6);
    const left = mecCommRoutes(
      mec("mec-vi", { Comunicação: "Esquerda" }),
      0,
      3,
    )!;
    expect(left[0][2][0]).toBeCloseTo(-0.25, 6);
  });

  it("alimentador: sai do fundo do cofre e entra na lateral inferior, do lado oposto à comunicação", () => {
    const box = mec(
      "mec-vi",
      { Alimentação: "Cofre de derivação" },
      [0.6, 1.21, 0],
    );
    const cofre = {
      componentId: COFRE_ID,
      position: [0, 1.09, 0.1] as Vec3,
      rotation: 0,
      params: {},
    };
    expect(nearestCofre(box, [cofre])).toBe(cofre);
    const v = mecFeedRoute(box, cofre)!;
    expect(v[0][1]).toBeCloseTo(1.09 - 0.23 - 0.014, 6);
    expect(v[0][0]).toBeCloseTo(0, 6);
    const end = v[v.length - 1];
    expect(end[0]).toBeCloseTo(0.6 - 0.25, 6);
    expect(end[1]).toBeCloseTo(0.4 + 0.12, 6);
    expect(end[2]).toBeCloseTo(0, 6);
    // Cofre de cima: desvia do cofre de baixo antes de descer até a entrada.
    const high = { ...cofre, position: [0, 1.95, 0.1] as Vec3 };
    const w = mecFeedRoute(box, high)!;
    expect(w).toHaveLength(5);
    expect(w[2][0]).toBeCloseTo(0.6 - 0.25 - 0.34, 6);
    expect(w[3][1]).toBeCloseTo(0.52, 6);
  });
});
