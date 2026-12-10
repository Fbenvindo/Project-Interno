import { describe, expect, it } from "vitest";
import { boxEntries, boxFaceAt, isLightingPoint, LIGHTING_INSTALL_MODE, boxSpec, ceilingBoxKind, maxPerSide, pointAnchor, pullBoxes, routePoints, shiftRunsAtBoxes, type ConduitInstall } from "../src/core/conduits";
import { COMPONENT_BY_ID } from "../src/core/library";
import { defaultAssembly } from "../src/core/devices";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { facePath, newRunId, perpendicularPath, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const ENTRE: ConduitInstall = { mode: "entreforro", layout: "horizontal" };
function conduit(vertices: Vec3[], install: ConduitInstall = ENTRE): Run {
  const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
  const size = t.sizes.find((s) => s.label === "Ø25")!;
  return { id: newRunId(), guid: newGuid(), typeId: t.id, tag: "ELD", size, system: "", slope: 0, vertices, params: {}, install };
}
const Y = 2.8;

describe("caixa 4×4 no teto aparente: até 2 eletrodutos por lado", () => {
  // Principal ao longo de X passando por (0,0); duas derivações chegando por +Z (lado de cima na planta) e uma por −Z.
  const main = conduit([[-5, Y, 0], [5, Y, 0]]);
  const d1 = conduit([[-2, Y, 3], [-0.0, Y, 3], [0, Y, 0]]);
  const d2 = conduit([[2, Y, 4], [0, Y, 4], [0, Y, 0]]);
  const d3 = conduit([[0, Y, -3], [0, Y, 0]]);

  it("conta as entradas por lado", () => {
    const e = boxEntries([0, Y, 0], [1, 0, 0], [main, d1, d2, d3]);
    expect(e).toHaveLength(5);
    expect(maxPerSide(e)).toBe(2);
  });

  it("com até 2 por lado: caixa 4×4\" (100 × 100); com 3 num lado: maior e com aviso", () => {
    const boxes = pullBoxes([main, d1, d2, d3], []);
    const b = boxes.find((x) => Math.hypot(x.position[0], x.position[2]) < 0.01)!;
    expect(b.spec.dims.slice(0, 2)).toEqual([100, 100]);
    expect(b.spec.label).toContain('4×4"');
    const pvc = { size: main.size, type: RUN_TYPE_BY_ID[main.typeId] };
    const big = boxSpec([pvc, pvc, pvc, pvc], ENTRE, 3);
    expect(big.dims[0]).toBeGreaterThan(100);
    expect(big.warning).toMatch(/Mais de 2/);
    // Outras instalações não mudam.
    expect(boxSpec([pvc, pvc], { mode: "laje" }, 1).kind).toBe("octogonal-pvc");
  });

  it("desenho: as duas que chegam pelo mesmo lado entram lado a lado, com o canto deslocado junto", () => {
    const boxes = pullBoxes([main, d1, d2, d3], []);
    const out = shiftRunsAtBoxes([main, d1, d2, d3], boxes, 0.05);
    const [m2, e1, e2, e3] = out;
    expect(m2.vertices).toEqual(main.vertices);
    expect(e3.vertices).toEqual(d3.vertices);
    // d1 vem da esquerda (x < 0): entra em x = −0,05; d2 da direita: x = +0,05.
    expect(e1.vertices[2][0]).toBeCloseTo(-0.05);
    expect(e1.vertices[1][0]).toBeCloseTo(-0.05);
    expect(e1.vertices[0][0]).toBeCloseTo(-2);
    expect(e2.vertices[2][0]).toBeCloseTo(0.05);
    expect(e2.vertices[1][0]).toBeCloseTo(0.05);
  });
});

describe("eletroduto que sai de parede: perpendicular a ela", () => {
  it("caminho: primeiro trecho horizontal na normal da parede", () => {
    // Parede ao longo de X (normal +Z); destino à direita e à frente.
    const p = perpendicularPath([0, 0.3, 0], [4, 2.8, 2], 2.8, [0, 0, 1], null);
    expect(p).toEqual([[0, 0.3, 0], [0, 2.8, 0], [0, 2.8, 2], [4, 2.8, 2]]);
    // Destino na parede: chega perpendicular.
    const q = perpendicularPath([4, 2.8, 2], [0, 0.3, 0], 2.8, null, [0, 0, 1]);
    expect(q).toEqual([[4, 2.8, 2], [0, 2.8, 2], [0, 2.8, 0], [0, 0.3, 0]]);
    // Duas paredes concorrentes: o canto é o encontro das perpendiculares.
    const c = perpendicularPath([0, 2.8, 0], [3, 2.8, 5], 2.8, [0, 0, 1], [-1, 0, 0]);
    expect(c).toEqual([[0, 2.8, 0], [0, 2.8, 5], [3, 2.8, 5]]);
  });

  it("traçado automático: interruptor na parede sai perpendicular, não ao longo da parede", () => {
    const def = COMPONENT_BY_ID["tomada-baixa"];
    const t: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: def.id, tag: "T", position: [1, 0.3, 0], rotation: 0, height: 300, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def)! };
    const v = routePoints([t], [4, 2.9, 3], 2.9, "individual")[0].vertices;
    // Depois de subir, o primeiro trecho horizontal anda em Z (normal da parede), não em X.
    const i = v.findIndex((q, k) => k > 0 && Math.abs(q[1] - 2.9) < 1e-9 && Math.hypot(q[0] - v[k - 1][0], q[2] - v[k - 1][2]) > 1e-6);
    expect(Math.abs(v[i][0] - v[i - 1][0])).toBeLessThan(1e-6);
    expect(v[i][2] - v[i - 1][2]).toBeCloseTo(3 - v[i - 1][2], 6);
  });
});

describe("3D/IFC: eletrodutos que saem da caixa pelo mesmo lado não colidem", () => {
  it("existente entre as caixas e novo saindo da mesma caixa no mesmo sentido: afastados lado a lado", async () => {
    const { realRuns } = await import("../src/core/conduits");
    const { closestOnSegment, runSegments } = await import("../src/core/runs");
    // ELD-7: CP2 (0,0,−3) → CP1 (0,0,0). Novo: sai de CP1 no mesmo sentido (−Z) e vira para +X.
    const eld7 = conduit([[0, Y, -3], [0, Y, 0]]);
    const novo = conduit([[0, Y, 0], [0, Y, -1.4], [3, Y, -1.4]]);
    const runs = [eld7, novo];
    const laid = realRuns(runs, pullBoxes(runs, []));
    // Distância mínima entre os eixos no trecho paralelo (amostrado).
    let min = Infinity;
    for (const s of runSegments(laid[1]))
      for (let k = 0; k <= 20; k++) {
        const p: Vec3 = [s.start[0] + ((s.end[0] - s.start[0]) * k) / 20, Y, s.start[2] + ((s.end[2] - s.start[2]) * k) / 20];
        if (Math.hypot(p[0] - laid[1].vertices[0][0], p[2] - laid[1].vertices[0][2]) < 0.06) continue; // dentro da caixa
        for (const t of runSegments(laid[0])) min = Math.min(min, Math.hypot(...(closestOnSegment(p, t.start, t.end).point.map((v, i) => v - p[i]) as [number, number, number])));
      }
    // Ø25: os eixos ficam a 50 mm (25 mm livres entre os tubos).
    expect(min).toBeGreaterThan(0.045);
  });
});

describe("caixa por curvas junto a subida/descida: fica no trecho horizontal", () => {
  it("desvio: a caixa não fica na curva com o vertical (o tubo entra e sai pelas laterais)", async () => {
    const { boxSitesForRun } = await import("../src/core/conduits");
    // Sobe da parede, vira e faz um desvio para baixo: as caixas por curvas ficam nos trechos horizontais.
    const r = conduit([[0, 0.3, 0], [0, Y, 0], [4, Y, 0], [4, Y, 3], [8, Y, 3], [8, Y - 0.3, 3], [9, Y - 0.3, 3], [9, Y, 3], [12, Y, 3]]);
    const sites = boxSitesForRun(r);
    expect(sites.length).toBeGreaterThan(0);
    for (const s of sites) {
      // Nenhuma caixa num vértice que liga trecho vertical.
      const i = r.vertices.findIndex((v) => Math.hypot(v[0] - s.position[0], v[1] - s.position[1], v[2] - s.position[2]) < 1e-6);
      if (i > 0 && i < r.vertices.length - 1) {
        const vert = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-3;
        expect(vert(r.vertices[i - 1], r.vertices[i]) || vert(r.vertices[i], r.vertices[i + 1])).toBe(false);
      }
    }
    // No desvio: 20 cm depois da descida, no trecho horizontal de baixo.
    const d = sites[sites.length - 1].position;
    expect(d[0]).toBeCloseTo(8.2);
    expect(d[1]).toBeCloseTo(Y - 0.3);
  });
});

describe("caixa de passagem locada no teto", () => {
  const pt = (position: Vec3): PlacedPoint => {
    const def = COMPONENT_BY_ID["caixa-passagem-teto"];
    return { id: newPointId(), guid: newGuid(), componentId: def.id, tag: "CP1", position, rotation: 0, height: 0, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def) ?? undefined } as PlacedPoint;
  };

  it("é quadrada 4×4 (não octogonal)", () => {
    const def = COMPONENT_BY_ID["caixa-passagem-teto"];
    expect(def.shape).toBe("caixa");
    expect(def.size.slice(0, 2)).toEqual([100, 100]);
  });

  it("não ganha uma caixa automática em cima dela", () => {
    const main = conduit([[0, Y, -5], [0, Y, 5]], { mode: "laje-aparente", layout: "horizontal" });
    const tap = conduit([[4, Y, 0], [0, Y, 0]], { mode: "laje-aparente", layout: "horizontal" });
    expect(pullBoxes([main, tap], []).some((b) => Math.hypot(b.position[0], b.position[2]) < 0.01)).toBe(true);
    const boxes = pullBoxes([main, tap], [pt([0, Y, 0])]);
    expect(boxes.some((b) => Math.hypot(b.position[0], b.position[2]) < 0.3)).toBe(false);
    expect(boxes.every((b) => b.spec.kind === "pvc-sobrepor")).toBe(true);
  });
});

describe("caixa do teto: tipo pela instalação e face de chegada", () => {
  const box = (position: Vec3, rotation = 0): PlacedPoint =>
    ({ id: newPointId(), guid: newGuid(), componentId: "caixa-passagem-teto", tag: "CP", position, rotation, height: 0, refLevel: 0, storey: "T", system: "", params: {} }) as PlacedPoint;

  it("4×4 no entreforro, condulete aparente sem forro, octogonal na laje", () => {
    const b = box([0, Y, 0]);
    const to = (mode: ConduitInstall["mode"]) => [conduit([[5, Y, 0], [0, Y, 0]], { mode, layout: "horizontal" })];
    expect(ceilingBoxKind(b, to("entreforro"))).toBe("caixa-4x4");
    expect(ceilingBoxKind(b, to("laje-aparente"))).toBe("condulete");
    expect(ceilingBoxKind(b, to("laje"))).toBe("octogonal");
    expect(ceilingBoxKind(b, [])).toBe("caixa-4x4");
  });

  it("face pelo cursor (eixos da caixa); no centro, nenhuma", () => {
    const b = box([0, Y, 0]);
    expect(boxFaceAt(b, [0.04, Y, 0.01])).toEqual([1, 0, 0]);
    expect(boxFaceAt(b, [0.01, Y, -0.04])).toEqual([0, 0, -1]);
    expect(boxFaceAt(b, [0.005, Y, 0])).toBeNull();
  });

  it("CP1 → CP6: pela face voltada para cima ou pela da direita, caminhos diferentes", () => {
    const cp1: Vec3 = [4, Y, 0];
    const cp6 = pointAnchor(box([0, Y, 6]));
    // Face de cima (para −z, lado de CP1): corre em x e desce em z até a caixa.
    expect(facePath(cp1, cp6, Y, null, [0, 0, -1])).toEqual([cp1, [0, Y, 0], cp6]);
    // Face da direita (+x): desce em z e corre em x até a caixa.
    expect(facePath(cp1, cp6, Y, null, [1, 0, 0])).toEqual([cp1, [4, Y, 6], cp6]);
    // Face de trás (+z, oposta a CP1): contorna e entra por ela.
    const back = facePath(cp1, cp6, Y, null, [0, 0, 1]);
    expect(back[back.length - 2]).toEqual([0, Y, 6.3]);
    expect(back[back.length - 1]).toEqual(cp6);
  });
});

describe("iluminação: entreforro por padrão", () => {
  it("luminárias e caixa do teto são de iluminação; a octogonal da laje não", () => {
    expect(LIGHTING_INSTALL_MODE).toBe("entreforro");
    expect(isLightingPoint({ componentId: "caixa-passagem-teto" })).toBe(true);
    expect(isLightingPoint({ componentId: "lum-embutir-6060" })).toBe(true);
    expect(isLightingPoint({ componentId: "caixa-octogonal-laje" })).toBe(false);
    expect(isLightingPoint({ componentId: "tomada-baixa" })).toBe(false);
  });
});
