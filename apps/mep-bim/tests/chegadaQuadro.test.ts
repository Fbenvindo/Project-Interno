import { describe, expect, it } from "vitest";
import {
  panelArrival,
  pointAnchor,
  spreadRunsAtPoints,
} from "../src/core/conduits";
import { COMPONENT_BY_ID } from "../src/core/library";
import { defaultParams, type PlacedPoint } from "../src/core/points";
import { RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const point = (componentId: string): PlacedPoint => {
  const def = COMPONENT_BY_ID[componentId];
  return {
    id: 1,
    guid: "q",
    componentId: def.id,
    tag: "QD1",
    position: [0, 1.5, 0],
    rotation: 0,
    height: def.defaultHeight,
    refLevel: 0,
    storey: "Térreo",
    system: def.system,
    params: defaultParams(def),
  };
};

const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
const run = (id: number, vertices: Vec3[]): Run => ({
  id,
  guid: "r" + id,
  typeId: t.id,
  tag: "E" + id,
  size: t.sizes.find((s) => s.label === t.defaultSize)!,
  system: t.system,
  slope: 0,
  vertices,
  params: {},
});

describe("chegada das infraestruturas no quadro pelo ponto indicado", () => {
  const qd = point("quadro-distribuicao");
  const a = pointAnchor(qd);

  it("desloca a chegada ao longo da largura do quadro até o cursor", () => {
    const p = panelArrival(qd, [0.1, 0, 0.5])!;
    expect(p[0]).toBeCloseTo(0.1, 6);
    expect(p[1]).toBeCloseTo(a[1], 9);
    expect(p[2]).toBeCloseTo(a[2], 9);
  });

  it("limita à borda do quadro e arredonda em passos de 5 mm", () => {
    const far = panelArrival(qd, [5, 0, 0])!;
    expect(far[0]).toBeLessThan(0.5);
    expect(far[0]).toBeGreaterThan(0);
    const p = panelArrival(qd, [0.0712, 0, 0])!;
    expect(p[0]).toBeCloseTo(0.07, 6);
  });

  it("não se aplica a tomadas nem sem cursor", () => {
    expect(panelArrival(point("tomada-baixa"), [0.1, 0, 0])).toBeNull();
    expect(panelArrival(qd, undefined)).toBeNull();
  });

  it("chegadas em pontos distintos do quadro não são reagrupadas", () => {
    const ra = run(1, [
      [-0.1, 2.8, 2],
      [-0.1, 2.8, 0],
      [-0.1, 1.5, 0],
    ]);
    const rb = run(2, [
      [0.1, 2.8, 3],
      [0.1, 2.8, 0],
      [0.1, 1.5, 0],
    ]);
    const [oa, ob] = spreadRunsAtPoints([ra, rb], [qd]);
    expect(oa.vertices).toEqual(ra.vertices);
    expect(ob.vertices).toEqual(rb.vertices);
  });

  it("os que chegam no mesmo ponto continuam lado a lado em torno dele", () => {
    const ra = run(1, [
      [-2, 2.8, 0],
      [0.1, 2.8, 0],
      [0.1, 1.5, 0],
    ]);
    const rb = run(2, [
      [2, 2.8, 0],
      [0.1, 2.8, 0],
      [0.1, 1.5, 0],
    ]);
    const [oa, ob] = spreadRunsAtPoints([ra, rb], [qd]);
    const ea = oa.vertices[oa.vertices.length - 1];
    const eb = ob.vertices[ob.vertices.length - 1];
    expect(eb[0] - ea[0]).toBeGreaterThan(0.015);
    expect((ea[0] + eb[0]) / 2).toBeCloseTo(0.1, 6);
  });
  it("o que desce pela frente e entra no quadro por um toco curto também é afastado", () => {
    const y = a[1];
    const rigido = run(1, [
      [-0.1, 2.8, 0.03],
      [-0.1, 1.8, 0.03],
      [-0.1, 1.8, a[2]],
      [-0.1, y, a[2]],
    ]);
    const flex: Run = {
      ...run(2, [
        [-1, 2, 0.03],
        [-0.4, 2, 0.03],
        [-0.1, 1.7, 0.03],
        [-0.1, y, 0.03],
        [-0.1, y, a[2]],
      ]),
      typeId: "eletroduto-flexivel",
    };
    const [r1, r2] = spreadRunsAtPoints([rigido, flex], [qd]);
    const x1 = r1.vertices[r1.vertices.length - 1][0];
    const x2 = r2.vertices[r2.vertices.length - 1][0];
    expect(Math.abs(x1 - x2)).toBeGreaterThanOrEqual(
      t.sizes.find((s) => s.label === t.defaultSize)!.width / 1000 +
        0.015 -
        1e-9,
    );
    expect(x2).toBeLessThan(x1); // o flexível vem da esquerda: fica à esquerda
  });

  it("três chegando perto: nenhum encosta no vizinho", () => {
    const at = [0.1, 0.1, 0.13];
    const runs = at.map((x, i) =>
      run(i + 1, [
        [x + (i - 1) * 2, 2.8, 2],
        [x, 2.8, 2],
        [x, 2.8, 0],
        [x, 1.5, 0],
      ]),
    );
    const ends = spreadRunsAtPoints(runs, [qd])
      .map((r) => r.vertices[r.vertices.length - 1][0])
      .sort((p, q) => p - q);
    const need =
      t.sizes.find((s) => s.label === t.defaultSize)!.width / 1000 + 0.015;
    expect(ends[1] - ends[0]).toBeGreaterThanOrEqual(need - 1e-9);
    expect(ends[2] - ends[1]).toBeGreaterThanOrEqual(need - 1e-9);
  });
});
