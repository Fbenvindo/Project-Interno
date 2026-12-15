import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import { DISCIPLINES } from "../src/core/disciplines";
import { RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import { runElevation, type InstallMode } from "../src/core/conduits";

const pipe = (
  id: number,
  typeId: string,
  mode: InstallMode,
  y: number,
): Run => {
  const t = RUN_TYPE_BY_ID[typeId];
  return {
    id,
    guid: "p" + id,
    typeId,
    tag: "P" + id,
    size: t.sizes.find((s) => s.label === t.defaultSize)!,
    system: t.system,
    slope: 0,
    params: {},
    install: { mode },
    vertices: [
      [0, y, id],
      [3, y, id],
    ],
  };
};

describe("tubulações no piso e no teto (como a elétrica)", () => {
  it("piso tracejado, teto aparente traço-ponto, legenda pela instalação; ar condicionado sem estilo", () => {
    const d = buildPlan({
      elements: [],
      meshes: new Map(),
      cs: new CoordinateSystem(),
      storeyLevels: [{ name: "T", level: 0 }],
      storey: "T",
      cutHeight: 1.2,
      points: [],
      runs: [
        pipe(1, "agua-fria", "piso", -0.3),
        pipe(2, "agua-fria", "laje-aparente", 2.7),
        pipe(3, "esgoto", "piso", -0.6),
        pipe(4, "dreno-condensado", "laje-aparente", 2.7),
      ],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: false, circuits: false, power: false, sizes: false },
    } as never);
    const af = d.legend.filter((l) => l.label.startsWith("Água fria"));
    expect(af).toHaveLength(2);
    const piso = af.find((l) => l.label.includes("piso"))!;
    const teto = af.find((l) => l.label.includes("teto"))!;
    expect(piso.dashed).toBe(true);
    expect(teto.dashed).toBeFalsy();
    expect(teto.dashdot).toBeFalsy(); // hidráulica: teto contínuo
    expect(d.legend.find((l) => l.label.startsWith("Esgoto"))!.dashed).toBe(
      true,
    );
    const dreno = d.legend.find((l) => l.label.startsWith("Dreno"))!;
    expect(dreno.dashed || dreno.dashdot).toBeFalsy();
  });

  it("no piso: na terra no térreo, no enchimento quando há pavimento abaixo", () => {
    const t = RUN_TYPE_BY_ID["agua-fria"];
    const size = t.sizes.find((s) => s.label === "Ø25")!;
    const terra = runElevation(t, { mode: "piso" }, 3, 5.8, size);
    const enchimento = runElevation(
      t,
      { mode: "piso" },
      3,
      5.8,
      size,
      undefined,
      2.8,
    );
    expect(terra).toBeCloseTo(3 - 0.3125, 4);
    expect(enchimento).toBeGreaterThan(terra);
    expect(enchimento).toBeLessThan(3);
  });
});
