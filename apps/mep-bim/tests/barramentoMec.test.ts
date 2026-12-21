import { describe, expect, it } from "vitest";
import { buswayModels, buswaySpec } from "../src/core/busway3d";
import { atendeEnel, BUSWAY_LINES, BUSWAY_LINE_BY_ID, findRating, ratingK } from "../src/core/buswayCatalog";
import { fatorK } from "../src/core/calc/barramento";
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
  runProperties,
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
  it("tipos genéricos de cobre e alumínio com corrente nominal no tamanho", () => {
    const cu = RUN_TYPE_BY_ID["barramento-cobre"];
    const al = RUN_TYPE_BY_ID["barramento-aluminio"];
    expect(cu.segmentType).toBe("IFCCABLESEGMENT");
    expect(buswayCurrent(cu.sizes.find((s) => s.label === "800 A")!)).toBe(800);
    expect(al.sizes.find((s) => s.label === "800 A")!.height).toBeGreaterThan(
      cu.sizes.find((s) => s.label === "800 A")!.height,
    );
    // Carcaça única: a largura não cresce em pacotes lado a lado.
    expect(Math.max(...cu.sizes.map((s) => s.width))).toBeLessThanOrEqual(140);
  });

  it("linhas de catálogo viram tipos de trecho com as dimensões do fabricante", () => {
    const gimi = RUN_TYPE_BY_ID["barramento-gimi-bxe-cu"];
    const s5000 = gimi.sizes.find((s) => s.label === "5000 A")!;
    expect([s5000.width, s5000.height]).toEqual([137, 376]);
    expect(findRating(BUSWAY_LINE_BY_ID["gimi-bxe-al"], 5000)!.dutos).toBe(3);
    const kta = RUN_TYPE_BY_ID["barramento-schneider-kta"].sizes.find((s) => s.label === "5000 A")!;
    expect([kta.width, kta.height]).toEqual([140, 618]);
    expect(RUN_TYPE_BY_ID["barramento-bbtec-espacada"].sizes.find((s) => s.label === "5000 A")!.width).toBe(470);
    // Novemp MBM sem largura no catálogo: só no cálculo, sem tipo de trecho.
    expect(BUSWAY_LINE_BY_ID["novemp-mbm"].runTypeId).toBeUndefined();
    for (const l of BUSWAY_LINES.filter((x) => x.runTypeId))
      expect(RUN_TYPE_BY_ID[l.runTypeId!].group).toBe("Barramento blindado");
  });

  it("k do catálogo: de R e X ou o publicado em cosφ 0,92", () => {
    const mbm = findRating(BUSWAY_LINE_BY_ID["novemp-mbm"], 225)!;
    // Novemp publica k = 0,0464 em cosφ 0,92 para o MBM 225.
    expect(ratingK(mbm)!).toBeCloseTo(0.0464, 3);
    const kta = findRating(BUSWAY_LINE_BY_ID["schneider-kta"], 1600)!;
    expect(ratingK(kta, 0.8)).toBeCloseTo(fatorK(0.042, 0.013, 0.8), 9);
    const bb = findRating(BUSWAY_LINE_BY_ID["bbtec-espacada"], 630)!;
    expect(ratingK(bb)).toBe(0.0194);
    expect(ratingK(bb, 0.8)).toBeNull();
    expect(atendeEnel(BUSWAY_LINE_BY_ID["novemp-mbi"])).toBe(false);
    expect(atendeEnel(BUSWAY_LINE_BY_ID["gimi-bxe-cu"])).toBe(true);
  });

  it("propriedades do trecho trazem fabricante, IP e conferência Enel", () => {
    const r = bus([[0, 0, 0], [0, 6, 0]], "barramento-novemp-mbi", "2000 A");
    const g = runProperties(r).find((p) => p.name === "Barramento blindado")!;
    const v = Object.fromEntries(g.values.map((x) => [x.name, x.value]));
    expect(v["Fabricante"]).toBe("Novemp");
    expect(v["Grau de proteção"]).toBe("IP31");
    expect(String(v["Enel — entrada coletiva"])).toMatch(/não atende/);
    expect(v["Peso do trecho (kg)"]).toBeCloseTo(42.9 * 6, 1);
  });

  it("geometria por construção: carcaça única, perfil I empilhado e espaçada ventilada", () => {
    const width = (typeId: string, size: string) => {
      const r = bus([[0, 3, 0], [3, 3, 0]], typeId, size);
      const p = buswayModels([r]).pieces.get(r.id)![0].mesh.positions;
      const [lo, hi] = bounds(p, 2);
      return { w: hi - lo, tris: p.length / 9 };
    };
    // Gimi 5000 A Al (3 dutos): carcaça de 137 mm, junção/suporte podem exceder um pouco.
    const g = width("barramento-gimi-bxe-al", "5000 A");
    expect(g.w).toBeLessThan(137 + 2 * 120);
    expect(buswaySpec({ typeId: "barramento-gimi-bxe-al", size: { label: "5000 A", width: 137, height: 567 } }).rating!.dutos).toBe(3);
    // Ventilado tem as perfurações: muito mais triângulos que o fechado do mesmo porte.
    const vent = width("barramento-novemp-mbi", "2000 A");
    const fech = width("barramento-bbtec-espacada", "2000 A");
    expect(vent.tris).toBeGreaterThan(fech.tris * 2);
    const kta = width("barramento-schneider-kta", "5000 A");
    expect(kta.tris).toBeGreaterThan(0);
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
    // Termina na junção da perna do cotovelo (meia seção + 250 mm do vértice), em mm relativos ao início.
    expect(xmax).toBeLessThan(7000 - 250);
    expect(xmax).toBeGreaterThan(6600);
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

describe("barramento blindado: conexões", () => {
  it("nomes do catálogo: cotovelos, tê e cruzeta (uma peça)", () => {
    const L = bus([
      [0, 3, 0],
      [3, 3, 0],
      [3, 3, 3],
      [3, 6, 3],
    ]);
    expect(runFittings([L]).map((f) => f.label)).toEqual([
      "Cotovelo horizontal 90°",
      "Cotovelo vertical 90°",
    ]);
    const main = bus([
      [0, 3, 0],
      [8, 3, 0],
    ]);
    const b1 = bus([
      [4, 3, 0],
      [4, 3, 3],
    ]);
    const b2 = bus([
      [4, 3, 0],
      [4, 3, -3],
    ]);
    expect(runFittings([main, b1]).find((f) => f.kind === "te")!.label).toBe("Tê horizontal");
    const tes = runFittings([main, b1, b2]).filter((f) => f.kind === "te");
    expect(tes.map((f) => f.label)).toEqual(["Cruzeta horizontal", "Cruzeta horizontal"]);
    expect(tes.filter((f) => !f.secondary)).toHaveLength(1);
  });

  it("cotovelo: pernas até a junção, iguais à planta (meia seção + 250 mm)", () => {
    const r = bus([
      [0, 3, 0],
      [4, 3, 0],
      [4, 3, 4],
    ]);
    const el = buswayModels([r]).pieces.get(r.id)!.find((p) => p.kind === "curva")!;
    const [xmin] = bounds(el.mesh.positions, 0);
    // Perna de 250 mm além da meia seção do bloco (o lado de W/2 = 65 + folga de 6 mm).
    expect(-xmin).toBeGreaterThan(r.size.width / 2 + 240);
    expect(-xmin).toBeLessThan(r.size.width / 2 + 330);
  });
});
