import { describe, expect, it } from "vitest";
import {
  FRIGO_RUN_TYPE,
  refnetFlow,
  refnetTee,
} from "../src/core/frigoCatalog";
import { isRiser, riserEnd, setRiserEnd } from "../src/core/prumada";
import type { Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const run = (id: number, vertices: Vec3[], extra: Partial<Run> = {}): Run => ({
  id,
  guid: `g${id}`,
  typeId: FRIGO_RUN_TYPE,
  tag: `RF-${id}`,
  size: { label: "x", width: 20, height: 20 },
  system: "",
  slope: 0,
  vertices,
  params: {},
  ...extra,
});

describe("orientação do refnet", () => {
  const vertical = run(1, [
    [0, 0, 0],
    [0, 6, 0],
  ]);
  const horizontal = run(2, [
    [0, 2.8, 0],
    [10, 2.8, 0],
  ]);

  it("detecta a derivação no meio de um trecho existente", () => {
    const ramal = run(3, [
      [0, 3, 0],
      [3, 3, 0],
    ]);
    expect(refnetTee(ramal, [vertical, ramal])).toEqual({
      hostId: 1,
      hostTag: "RF-1",
      vertical: true,
    });
    const ramalH = run(4, [
      [5, 2.8, 0],
      [5, 2.8, 3],
    ]);
    expect(refnetTee(ramalH, [horizontal])).toMatchObject({
      hostId: 2,
      vertical: false,
    });
    // Ponta com ponta não é derivação.
    expect(
      refnetTee(
        run(5, [
          [10, 2.8, 0],
          [12, 2.8, 0],
        ]),
        [horizontal],
      ),
    ).toBeNull();
  });

  it("vira o sentido do escoamento conforme a entrada escolhida", () => {
    const up: [number, number, number] = [0, 1, 0];
    expect(refnetFlow(up, "por cima")).toEqual([-0, -1, -0]);
    expect(refnetFlow(up, "por baixo")).toEqual(up);
    expect(refnetFlow([0, -1, 0], "por baixo")).toEqual([-0, 1, -0]);
    expect(refnetFlow([1, 0, 0], "pelo fim")).toEqual([-1, -0, -0]);
    expect(refnetFlow([1, 0, 0], "pelo início")).toEqual([1, 0, 0]);
    expect(refnetFlow(up, undefined)).toEqual(up);
  });
});

describe("prumada: início e término", () => {
  const levels = [
    { name: "Térreo", level: 0 },
    { name: "1º", level: 3 },
    { name: "2º", level: 6 },
  ];
  const p = run(
    10,
    [
      [1, 0.3, 1],
      [1, 6.2, 1],
    ],
    { params: { Prumada: "Térreo → 2º" } },
  );

  it("informa pavimento e cota das pontas", () => {
    expect(isRiser(p)).toBe(true);
    expect(riserEnd(p, "inicio", levels)).toEqual({
      y: 0.3,
      storey: "Térreo",
      offset: 0.3,
    });
    expect(riserEnd(p, "fim", levels)).toMatchObject({
      storey: "2º",
      offset: 0.2,
    });
    expect(
      isRiser(
        run(11, [
          [0, 0, 0],
          [3, 0, 0],
        ]),
      ),
    ).toBe(false);
  });

  it("muda a ponta e atualiza o texto da prumada", () => {
    const q = setRiserEnd(p, "fim", 3.2, levels);
    expect(q.vertices[1][1]).toBe(3.2);
    expect(q.params.Prumada).toBe("Térreo → 1º");
  });

  it("a perna horizontal na ponta acompanha", () => {
    const r = run(12, [
      [0, 0, 0],
      [0, 3, 0],
      [2, 3, 0],
    ]);
    const q = setRiserEnd(r, "fim", 3.5, levels);
    expect(q.vertices.map((v) => v[1])).toEqual([0, 3.5, 3.5]);
  });
});

import { frigoModels } from "../src/core/frigo3d";
describe("refnet no 3D", () => {
  it("a junta muda com a entrada escolhida", () => {
    const host = run(
      1,
      [
        [0, 0, 0],
        [0, 6, 0],
      ],
      { size: { label: "28,6/12,7", width: 28.6, height: 12.7 } },
    );
    const mk = (e?: string) => {
      const ramal = run(
        3,
        [
          [0, 3, 0],
          [3, 3, 0],
        ],
        { params: e ? { "Entrada do refnet": e } : {} },
      );
      const m = frigoModels([host, ramal]);
      return JSON.stringify([...m.pieces.entries()], (_k, v) =>
        ArrayBuffer.isView(v)
          ? Array.from(v as Float32Array).map((x) => Math.round(x * 1000))
          : v,
      );
    };
    expect(mk().length).toBeGreaterThan(1000);
    expect(mk("por baixo")).toBe(mk());
    expect(mk("por cima")).not.toBe(mk("por baixo"));
  });
});
