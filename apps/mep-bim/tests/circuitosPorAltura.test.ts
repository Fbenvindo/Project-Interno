import { describe, expect, it } from "vitest";
import { boxCircuitLabels, type DeviceAssembly } from "../src/core/devices";
import { DISCIPLINES } from "../src/core/disciplines";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";
import { buildPlan } from "../src/core/plan/build";
import { defaultParams, type PlacedPoint } from "../src/core/points";

/** Tomada baixa (circuito 3 e 4 na mesma caixa) com interruptor a 1,10 m (comando 1a). */
const asm: DeviceAssembly = {
  install: "embutida",
  box: "4x2",
  modules: ["tomada-10a", "tomada-10a"],
  wiring: [{ circuit: "3" }, { circuit: "4" }],
  extra: [
    {
      box: "4x2",
      modules: ["int-simples"],
      height: 1100,
      wiring: [{ circuit: "1", command: "a" }],
    },
  ],
};

describe("circuitos separados por altura na planta", () => {
  it("cada caixa com os seus circuitos (vírgula só na mesma caixa)", () => {
    expect(boxCircuitLabels(asm, 300)).toEqual([["3", "4"], ["1a"]]);
  });

  it("um texto por caixa, junto ao seu símbolo", () => {
    const def = COMPONENT_BY_ID["tomada-baixa"];
    const p: PlacedPoint = {
      id: -77,
      guid: "g",
      componentId: def.id,
      tag: "T1",
      position: [1, 0.3, 1],
      rotation: 0,
      height: 300,
      refLevel: 0,
      storey: "Térreo",
      system: def.system,
      params: defaultParams(def),
      assembly: asm,
    };
    const d = buildPlan({
      elements: [],
      meshes: new Map(),
      cs: new CoordinateSystem(),
      storeyLevels: [{ name: "Térreo", level: 0 }],
      storey: "Térreo",
      cutHeight: 1.2,
      points: [p],
      runs: [],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: false, circuits: true, power: false, sizes: false },
    });
    const texts = d.prims.flatMap((q) =>
      q.t === "text" && q.id === -77 ? [q] : [],
    );
    const t34 = texts.find((t) => t.text === "3, 4");
    const t1a = texts.find((t) => t.text === "1a");
    expect(t34).toBeTruthy();
    expect(t1a).toBeTruthy();
    expect(texts.some((t) => t.text.includes("3, 4, 1a"))).toBe(false);
    // Em posições diferentes ao longo do risco.
    expect(
      Math.hypot(t34!.p[0] - t1a!.p[0], t34!.p[1] - t1a!.p[1]),
    ).toBeGreaterThan(0.05);
  });
});
