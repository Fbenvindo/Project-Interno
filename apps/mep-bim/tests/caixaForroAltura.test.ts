import { describe, expect, it } from "vitest";
import { fitToBoxes, pointAnchor, routePoints } from "../src/core/conduits";
import { COMPONENT_BY_ID } from "../src/core/library";
import { defaultAssembly } from "../src/core/devices";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";

const pt = (componentId: string, position: [number, number, number]): PlacedPoint => {
  const def = COMPONENT_BY_ID[componentId];
  return { id: newPointId(), guid: newGuid(), componentId, tag: "P", position, rotation: 0, height: 0, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(def) ?? undefined } as PlacedPoint;
};

describe("caixa no forro: o eletroduto entra pela lateral, na altura da caixa", () => {
  const cx = pt("caixa-passagem-teto", [4, 3.0, 2]);
  const c = pointAnchor(cx);

  it("traçado na laje (3,678 m) chegando à caixa a 3 m: passa a correr a 3 m, sem descer em cima dela", () => {
    const v = fitToBoxes([[0, 1.1, 0], [0, 3.678, 0], [0, 3.678, 2], [c[0], 3.678, c[2]], c], [cx]);
    expect(v).toEqual([[0, 1.1, 0], [0, 3, 0], [0, 3, 2], c]);
  });

  it("saindo da caixa: começa na altura dela", () => {
    const v = fitToBoxes([c, [c[0], 3.678, c[2]], [8, 3.678, 2], [8, 3.678, 5]], [cx]);
    expect(v).toEqual([c, [8, 3, 2], [8, 3, 5]]);
  });

  it("caixas em alturas diferentes: muda de altura na última curva, entra pela lateral da segunda", () => {
    const c2p = pt("caixa-passagem-teto", [8, 2.7, 6]);
    const c2 = pointAnchor(c2p);
    const v = fitToBoxes([c, [c[0], 3.678, c[2]], [8, 3.678, 2], [8, 3.678, 6], c2], [cx, c2p]);
    expect(v).toEqual([c, [8, 3, 2], [8, 2.7, 2], c2]);
  });

  it("sem caixa locada nas pontas: nada muda", () => {
    const v: [number, number, number][] = [[0, 1.1, 0], [0, 3.678, 0], [3, 3.678, 0]];
    expect(fitToBoxes(v, [cx])).toBe(v);
  });

  it("traçado automático até a caixa: também pela lateral", () => {
    const sw = pt("interruptor-simples", [0, 1.1, 0]);
    // O painel de traçado ajusta com todos os pontos do projeto (a caixa de destino inclusive).
    const v = fitToBoxes(routePoints([sw], c, 3.678, "individual")[0].vertices, [sw, cx]);
    expect(v[v.length - 1]).toEqual(c);
    expect(v[v.length - 2][1]).toBeCloseTo(3);
    expect(v.some((q) => Math.abs(q[1] - 3.678) < 1e-6)).toBe(false);
  });
});
