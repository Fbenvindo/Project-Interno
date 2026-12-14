import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";

const LEVELS = [
  { name: "T", level: 0 },
  { name: "P1", level: 3 },
  { name: "P2", level: 6 },
  { name: "C", level: 9 },
];
// Prumada do térreo (0,20 m) ao P2 (1,00 m acima do piso).
const run: Run = {
  id: newRunId(),
  guid: newGuid(),
  typeId: "agua-fria",
  tag: "AF-1",
  size: { label: "Ø50", width: 50, height: 50 },
  system: "",
  slope: 0,
  vertices: [
    [1, 0.2, 1],
    [1, 7, 1],
  ],
  params: { Prumada: "T → P2" },
};
const plan = (storey: string, mepStyle: "simbolica" | "real") =>
  buildPlan({
    elements: [],
    meshes: new Map(),
    cs: new CoordinateSystem(),
    storeyLevels: LEVELS,
    storey,
    cutHeight: 1.2,
    points: [],
    runs: [run],
    scale: 50,
    disciplines: new Set(["hidraulica"] as const),
    labels: { tags: true, circuits: false, power: false, sizes: false },
    mepStyle,
  });

describe("prumada entre pavimentos", () => {
  it("aparece em todos os pavimentos por onde passa, com sobe / passa / desce", () => {
    const legend = (st: string) =>
      plan(st, "simbolica").legend.map((l) => l.key);
    expect(legend("T")).toContain("riser-up");
    expect(legend("P1")).toContain("riser-pass");
    expect(legend("P2")).toContain("riser-down");
    expect(
      plan("C", "simbolica").prims.some((p) => p.layer === "HID-TRECHOS"),
    ).toBe(false);
  });
  it("com a identificação do trecho", () => {
    for (const st of ["T", "P1", "P2"])
      expect(
        plan(st, "simbolica").prims.some(
          (p) => p.t === "text" && p.text.includes("AF-1"),
        ),
      ).toBe(true);
  });
  it("planta real: o tubo visto de cima nos pavimentos atravessados", () => {
    for (const st of ["T", "P1", "P2"])
      expect(
        plan(st, "real").prims.some((p) => p.layer === "HID-TRECHOS"),
      ).toBe(true);
    expect(plan("C", "real").prims.some((p) => p.layer === "HID-TRECHOS")).toBe(
      false,
    );
  });
});
