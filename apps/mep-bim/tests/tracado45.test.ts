import { describe, expect, it } from "vitest";
import { spreadRunsAtPoints } from "../src/core/conduits";
import { COMPONENT_BY_ID } from "../src/core/library";
import { defaultParams, type PlacedPoint } from "../src/core/points";
import { diagonalPath, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const dirs = (v: Vec3[]) =>
  v.slice(1).map((q, i) => {
    const dx = q[0] - v[i][0];
    const dz = q[2] - v[i][2];
    return Math.abs(q[1] - v[i][1]) > 1e-9 && Math.hypot(dx, dz) < 1e-9
      ? "v"
      : Math.abs(dx) < 1e-9 || Math.abs(dz) < 1e-9
        ? "reto"
        : Math.abs(Math.abs(dx) - Math.abs(dz)) < 1e-9
          ? "45"
          : "?";
  });

describe("traçado com curvas de 45°", () => {
  it("faz um trecho reto e chega a 45° no destino", () => {
    const v = diagonalPath([0, 0.3, 0], [1, 1.5, -3], 2.8, null);
    expect(dirs(v)).toEqual(["v", "reto", "45", "v"]);
    expect(v[2]).toEqual([0, 2.8, -2]);
  });

  it("não corre ao longo da parede de onde sai: sai a 45°", () => {
    // Ponto numa parede de normal +Z; o destino está mais longe em X: o reto seria ao longo da parede.
    const v = diagonalPath([0, 0.3, 0], [3, 2.8, 1], 2.8, [0, 0, 1]);
    expect(dirs(v)).toEqual(["v", "45", "reto"]);
    expect(v[2]).toEqual([1, 2.8, 1]);
  });

  it("destino atrás da parede de origem: volta ao ortogonal", () => {
    const v = diagonalPath([0, 0.3, 0], [3, 2.8, -1], 2.8, [0, 0, 1]);
    expect(dirs(v).every((d) => d === "v" || d === "reto")).toBe(true);
  });
});

describe("eletrodutos lado a lado na chegada a um ponto de parede", () => {
  const def = COMPONENT_BY_ID["quadro-distribuicao"];
  const qd: PlacedPoint = {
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

  it("separa os que descem do forro até o quadro, sem cruzar", () => {
    // Ambos chegam por cima ao mesmo ponto do quadro (parede de normal +Z, tangente X).
    const a = run(1, [
      [-2, 2.8, 2],
      [0, 2.8, 2],
      [0, 2.8, 0],
      [0, 1.5, 0],
    ]);
    const b = run(2, [
      [2, 2.8, 3],
      [0, 2.8, 3],
      [0, 2.8, 0],
      [0, 1.5, 0],
    ]);
    const [ra, rb] = spreadRunsAtPoints([a, b], [qd]);
    const ea = ra.vertices[ra.vertices.length - 1];
    const eb = rb.vertices[rb.vertices.length - 1];
    const gap =
      t.sizes.find((s) => s.label === t.defaultSize)!.width / 1000 + 0.015;
    expect(eb[0] - ea[0]).toBeCloseTo(gap, 6); // o que vem da esquerda fica à esquerda
    expect(ea[2]).toBeCloseTo(0, 9);
    // O trecho reto até a curva acompanha; a curva absorve o deslocamento
    expect(ra.vertices[2][0]).toBeCloseTo(ea[0], 9);
    expect(ra.vertices[1][0]).toBeCloseTo(ea[0], 9);
    expect(ra.vertices[0]).toEqual([-2, 2.8, 2]);
  });

  it("um por cima e outro por baixo não são afastados", () => {
    const a = run(1, [
      [0, 2.8, 2],
      [0, 2.8, 0],
      [0, 1.5, 0],
    ]);
    const b = run(2, [
      [0, 0.1, 2],
      [0, 0.1, 0],
      [0, 1.5, 0],
    ]);
    const out = spreadRunsAtPoints([a, b], [qd]);
    expect(out[0].vertices).toEqual(a.vertices);
    expect(out[1].vertices).toEqual(b.vertices);
  });

  it("os dois saem por cima para o mesmo lado: o que vira antes fica por fora, sem cruzar", () => {
    // A sobe até o forro e segue para a direita; B (flexível) vira para a direita logo acima do quadro.
    const a = run(1, [
      [0, 1.5, 0],
      [0, 2.8, 0],
      [3, 2.8, 0],
    ]);
    const b = run(2, [
      [0, 1.5, 0],
      [0, 2.0, 0],
      [2, 2.0, 0],
    ]);
    const [ra, rb] = spreadRunsAtPoints([a, b], [qd]);
    expect(rb.vertices[0][0]).toBeGreaterThan(ra.vertices[0][0]);
    // Na ordem inversa da lista, o mesmo resultado.
    const [rb2, ra2] = spreadRunsAtPoints([b, a], [qd]);
    expect(rb2.vertices[0][0]).toBeGreaterThan(ra2.vertices[0][0]);
  });
});
