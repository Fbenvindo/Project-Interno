import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";

const mk = (typeId: string, size: Run["size"]): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId,
  tag: "X-1",
  size,
  system: "",
  slope: 0,
  vertices: [
    [0, 2.6, 0],
    [3, 2.6, 0],
    [3, 2.6, -2],
  ],
  params: {},
  install: { mode: "livre", height: 2.6 } as Run["install"],
});
const plan = (run: Run, d: "hidraulica" | "hvac" | "eletrica") =>
  buildPlan({
    elements: [],
    meshes: new Map(),
    cs: new CoordinateSystem(),
    storeyLevels: [{ name: "T", level: 0 }],
    storey: "T",
    cutHeight: 1.2,
    points: [],
    runs: [run],
    scale: 50,
    disciplines: new Set([d]),
    labels: { tags: false, circuits: false, power: false, sizes: false },
    mepStyle: "simbolica",
  }).prims.filter((p) => p.layer.endsWith("-TRECHOS"));

describe("simbólica: tubulações unifilares", () => {
  it("tubulação hidráulica e linha frigorífica em linha única", () => {
    for (const [t, d, s] of [
      ["agua-fria", "hidraulica", { label: "Ø50", width: 50, height: 50 }],
      [
        "frigorifica-cobre",
        "hvac",
        { label: "15,9/9,5", width: 15.9, height: 9.5 },
      ],
    ] as const) {
      const prims = plan(mk(t, s), d);
      expect(prims.length).toBeGreaterThan(0);
      expect(prims.some((p) => p.t === "poly" && p.closed)).toBe(false);
    }
  });
  it("duto continua com a largura real", () => {
    const prims = plan(
      mk("duto-retangular", { label: "400x300", width: 400, height: 300 }),
      "hvac",
    );
    expect(prims.some((p) => p.t === "poly" && p.closed)).toBe(true);
  });
});
