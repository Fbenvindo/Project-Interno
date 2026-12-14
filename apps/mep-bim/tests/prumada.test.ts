import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, runFittings, type Run } from "../src/core/runs";
import { pullBoxes } from "../src/core/conduits";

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

describe("descida até o ponto", () => {
  it("eletroduto que desce do teto até a caixa da tomada (face/topo da caixa) não leva marca de sobe/desce", () => {
    const tomada = { id: -1, guid: newGuid(), componentId: "tomada-alta", tag: "T2", position: [0.165, 2.3, -4.15] as [number, number, number], rotation: Math.PI / 2, height: 2000, refLevel: 0, storey: "T", system: "", params: {}, assembly: { install: "embutida" as const, box: "4x2" as const, modules: ["tomada-10a" as const] } };
    const eld: Run = { id: newRunId(), guid: newGuid(), typeId: "eletroduto-pvc", tag: "ELD-1", size: { label: "Ø25", width: 25, height: 25 }, system: "", slope: 0, vertices: [[1.5, 2.9, -4.15], [0.11, 2.9, -4.15], [0.11, 2.354, -4.15]], params: {}, install: { mode: "entreforro" } };
    const d = buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: LEVELS, storey: "T", cutHeight: 1.2, points: [tomada], runs: [eld], scale: 50, disciplines: new Set(["eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, mepStyle: "simbolica" });
    expect(d.legend.some((l) => l.key.startsWith("riser"))).toBe(false);
  });
});

describe("simbólica: infraestrutura não entra nos símbolos", () => {
  it("dois eletrodutos pelo mesmo lado da caixa de teto (lado a lado) param na borda; pena 0,4 mm", () => {
    const Y = 2.9;
    const cp = { id: -10, guid: newGuid(), componentId: "caixa-passagem-teto", tag: "CP1", position: [0, Y, 0] as [number, number, number], rotation: 0, height: 0, refLevel: Y, storey: "T", system: "", params: {} };
    const mk = (tag: string, vertices: [number, number, number][]): Run => ({ id: newRunId(), guid: newGuid(), typeId: "eletroduto-pvc", tag, size: { label: "Ø25", width: 25, height: 25 }, system: "", slope: 0, vertices, params: {}, install: { mode: "entreforro" } });
    const runs = [mk("ELD-1", [[0, Y, 0], [0, Y, -2]]), mk("ELD-2", [[0, Y, 0], [0, Y, -2], [1, Y, -2]]), mk("ELD-3", [[0, Y, 0], [2, Y, 0]])];
    const d = buildPlan({ elements: [], meshes: new Map(), cs: new CoordinateSystem(), storeyLevels: LEVELS, storey: "T", cutHeight: 1.2, points: [cp], runs, scale: 50, disciplines: new Set(["eletrica"] as const), labels: { tags: false, circuits: false, power: false, sizes: false }, mepStyle: "simbolica" });
    const sym = d.prims.filter((p) => p.id === cp.id && p.t === "poly").flatMap((p) => (p.t === "poly" ? p.pts : []));
    const [x0, x1] = [Math.min(...sym.map((q) => q[0])), Math.max(...sym.map((q) => q[0]))];
    const [y0, y1] = [Math.min(...sym.map((q) => q[1])), Math.max(...sym.map((q) => q[1]))];
    const lines = d.prims.filter((p) => p.layer === "ELE-TRECHOS" && (p.t === "line" || p.t === "poly"));
    expect(lines.length).toBeGreaterThan(2);
    for (const p of lines) {
      expect(p.t !== "text" && p.weight).toBe(0.4);
      const pts = p.t === "line" ? [p.a, p.b] : p.t === "poly" ? p.pts : [];
      for (const q of pts) expect(q[0] > x0 + 1e-4 && q[0] < x1 - 1e-4 && q[1] > y0 + 1e-4 && q[1] < y1 - 1e-4).toBe(false);
    }
  });
});

describe("prumada com derivação nos pavimentos do meio", () => {
  const mk = (typeId: string, vertices: [number, number, number][]): Run => ({ id: newRunId(), guid: newGuid(), typeId, tag: typeId.slice(0, 3).toUpperCase(), size: { label: "Ø25", width: 25, height: 25 }, system: "", slope: 0, vertices, params: {} });
  it("trecho do P1 que chega na prumada T → P2: tê (tubulação) ou caixa de derivação (eletroduto) automáticos", () => {
    for (const t of ["eletroduto-pvc", "agua-fria"]) {
      const riser = mk(t, [[1, 0.2, 1], [1, 7, 1]]);
      const branch = mk(t, [[5, 5.8, 1], [1, 5.8, 1]]);
      const tees = runFittings([riser, branch]).filter((f) => f.kind === "te");
      expect(tees.length).toBe(1);
      expect(tees[0].position[1]).toBeCloseTo(5.8, 6);
      if (t === "eletroduto-pvc") expect(pullBoxes([riser, branch], []).some((b) => Math.abs(b.position[1] - 5.8) < 1e-6 && Math.abs(b.position[0] - 1) < 1e-6 && Math.abs(b.position[2] - 1) < 1e-6)).toBe(true);
    }
  });
});
