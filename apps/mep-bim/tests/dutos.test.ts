import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { PEN } from "../src/core/plan/drawing";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, runFittings, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import {
  DUCT_PARAM,
  ductBendRadius,
  ductReducerLength,
  ductSheet,
  girotuboGauge,
  tdcGauge,
} from "../src/core/dutos";
import { ductModels } from "../src/core/duct3d";
import { pipeJoint } from "../src/core/juntas";

const mk = (
  typeId: string,
  w: number,
  h: number,
  pts: [number, number][],
  y = 2.6,
  params: Record<string, string> = {},
): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId,
  tag: "X",
  size: { label: `${w}x${h}`, width: w, height: h },
  system: "",
  slope: 0,
  vertices: pts.map(([x, z]): Vec3 => [x, y, -z]),
  params,
});
const plan = (runs: Run[], mepStyle: "simbolica" | "real" = "simbolica") =>
  buildPlan({
    elements: [],
    meshes: new Map(),
    cs: new CoordinateSystem(),
    storeyLevels: [{ name: "T", level: 0 }],
    storey: "T",
    cutHeight: 1.2,
    points: [],
    runs,
    scale: 50,
    disciplines: new Set(["hidraulica", "hvac"] as const),
    labels: { tags: false, circuits: false, power: false, sizes: false },
    mepStyle,
  });
const joints = (d: ReturnType<typeof plan>) =>
  d.prims.filter(
    (p) =>
      p.t === "line" &&
      p.layer.endsWith("-TRECHOS") &&
      p.weight === PEN.simbolo,
  );

describe("dutos: catálogo do fabricante", () => {
  it("chapa do TDC pela tabela Refrin (maior lado × pressão)", () => {
    expect(tdcGauge(600, 250).bitola).toBe("#26");
    expect(tdcGauge(1000, 250)).toEqual({
      bitola: "#24",
      reforco: "ou #26 + TR / 1 Z",
    });
    expect(tdcGauge(1000, 500).bitola).toBe("#22");
    expect(tdcGauge(1600, 125).bitola).toBe("#22");
    expect(girotuboGauge(400)).toBe(0.55);
    expect(
      ductSheet({
        typeId: "duto-retangular",
        params: {},
        size: { label: "", width: 800, height: 400 },
      }),
    ).toMatch(/^#26/);
  });
  it("raio da curva: retangular R = largura, espiralado 1,5 D, veios = cotovelo reto", () => {
    expect(ductBendRadius({ typeId: "duto-retangular", params: {} }, 500)).toBe(
      500,
    );
    expect(ductBendRadius({ typeId: "duto-circular", params: {} }, 400)).toBe(
      600,
    );
    expect(
      ductBendRadius(
        {
          typeId: "duto-circular",
          params: { [DUCT_PARAM.curva]: "raio-curto" },
        },
        400,
      ),
    ).toBe(400);
    expect(
      ductBendRadius(
        { typeId: "duto-retangular", params: { [DUCT_PARAM.curva]: "veios" } },
        500,
      ),
    ).toBe(0);
  });
  it("redução com inclinação de 30° (mínimo 150 mm)", () => {
    expect(ductReducerLength(500, 300, 300, 200)).toBeCloseTo(
      100 / Math.tan(Math.PI / 6),
      3,
    );
    expect(ductReducerLength(400, 300, 350, 300)).toBe(150);
  });
  it("junta da tubulação: soldável → soldada; roscável e aço → rosca", () => {
    expect(pipeJoint({ typeId: "agua-fria", params: {} })).toBe("soldada");
    expect(pipeJoint({ typeId: "agua-fria-roscavel", params: {} })).toBe(
      "rosca",
    );
    expect(pipeJoint({ typeId: "incendio-aco", params: {} })).toBe("rosca");
  });
});

describe("conexões: redução em dutos e tubulações", () => {
  it("duto maior → menor e tubo maior → menor levam redução no menor", () => {
    const a = mk("duto-retangular", 500, 300, [
      [0, 0],
      [2, 0],
    ]);
    const b = mk("duto-retangular", 300, 200, [
      [2, 0],
      [4, 0],
    ]);
    const p = mk(
      "agua-fria",
      50,
      50,
      [
        [0, 3],
        [2, 3],
      ],
      0.5,
    );
    const q = mk(
      "agua-fria",
      32,
      32,
      [
        [2, 3],
        [4, 3],
      ],
      0.5,
    );
    const f = runFittings([a, b, p, q]).filter((x) => x.kind === "reducao");
    expect(f.map((x) => x.runId).sort()).toEqual([b.id, q.id].sort());
    expect(f.find((x) => x.runId === b.id)!.hostId).toBe(a.id);
  });
});

describe("planta: curvas, reduções e derivações com linhas de junta", () => {
  it("curva do duto com o raio do fabricante e junta nas duas tangentes", () => {
    const d = plan([
      mk("duto-retangular", 500, 300, [
        [0, 0],
        [2.5, 0],
        [2.5, 2.5],
      ]),
    ]);
    const js = joints(d);
    expect(js).toHaveLength(2);
    // R = 0,5 m no eixo: tangentes a 0,5 m do vértice (2,5; 0).
    const mids = js.map((p) =>
      p.t === "line" ? [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2] : [0, 0],
    );
    expect(
      mids.some(([x, y]) => Math.abs(x - 2) < 1e-6 && Math.abs(y) < 1e-6),
    ).toBe(true);
    expect(
      mids.some(
        ([x, y]) => Math.abs(x - 2.5) < 1e-6 && Math.abs(y - 0.5) < 1e-6,
      ),
    ).toBe(true);
    // Contorno com o arco (muitos pontos), não o retângulo de cada segmento.
    const outline = d.prims.filter(
      (p) => p.t === "poly" && p.layer.endsWith("-TRECHOS"),
    );
    expect(outline.some((p) => p.t === "poly" && p.pts.length > 10)).toBe(true);
  });
  it("redução: cone e juntas nas duas pontas", () => {
    const d = plan([
      mk("duto-retangular", 500, 300, [
        [0, 0],
        [2, 0],
      ]),
      mk("duto-retangular", 300, 200, [
        [2, 0],
        [4, 0],
      ]),
    ]);
    const js = joints(d)
      .map((p) =>
        p.t === "line" ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) : 0,
      )
      .sort();
    expect(js[0]).toBeCloseTo(0.3, 6);
    expect(js[1]).toBeCloseTo(0.5, 6);
  });
  it("boca de lobo: chanfro só no lado de montante, principal sem junta", () => {
    const host = mk("duto-retangular", 500, 300, [
      [0, 0],
      [4, 0],
    ]);
    const br = mk("duto-retangular", 300, 200, [
      [2, 0],
      [2, 2],
    ]);
    const d = plan([host, br]);
    const js = joints(d);
    expect(js.every((p) => p.id !== undefined)).toBe(true);
    // A junta do ramal e a da boca no principal (pela borda dele, do início do chanfro à outra parede do ramal).
    expect(js).toHaveLength(2);
    const mouth = js.find((p) => p.t === "line" && Math.abs(p.a[1] - 0.25) < 1e-6 && Math.abs(p.b[1] - 0.25) < 1e-6);
    expect(mouth && mouth.t === "line" ? [Math.min(mouth.a[0], mouth.b[0]), Math.max(mouth.a[0], mouth.b[0])] : null).toEqual([expect.closeTo(1.7, 6), expect.closeTo(2.15, 6)]);
    const pts = d.prims
      .filter((p) => p.t === "poly" && p.layer.endsWith("-TRECHOS"))
      .flatMap((p) => (p.t === "poly" ? p.pts : []));
    // Chanfro a montante (x < 1,85), nada a jusante além da borda do ramal (x > 2,15) entre y 0,25 e 0,4.
    expect(
      pts.some(([x, y]) => x < 1.85 - 1e-3 && y > 0.25 + 1e-3 && y < 0.4),
    ).toBe(false);
    const diag = pts.some(
      ([x, y]) => x > 1.7 && x < 1.85 && Math.abs(y - 0.25) < 1e-3,
    );
    expect(diag).toBe(true);
  });
  it("tubulação unifilar: ponto na soldada e traço na roscada, nas pontas da curva", () => {
    const s = plan([
      mk(
        "agua-fria",
        32,
        32,
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
        0.5,
      ),
    ]);
    expect(s.prims.filter((p) => p.t === "circle" && p.fill)).toHaveLength(2);
    expect(s.legend.some((l) => l.key === "junta-soldada")).toBe(true);
    const r = plan([
      mk(
        "agua-fria-roscavel",
        33,
        33,
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
        0.5,
      ),
    ]);
    expect(r.prims.filter((p) => p.t === "circle" && p.fill)).toHaveLength(0);
    expect(r.legend.some((l) => l.key === "junta-rosca")).toBe(true);
  });
});

describe("3D dos dutos", () => {
  it("curva, redução e tê são peças próprias (sem bloco genérico)", () => {
    const a = mk("duto-retangular", 500, 300, [
      [0, 0],
      [2, 0],
      [2, 2],
    ]);
    const b = mk("duto-retangular", 300, 200, [
      [0, 0],
      [-2, 0],
    ]);
    const c = mk("duto-circular", 300, 300, [
      [1, 0],
      [1, -2],
    ]);
    const runs = [a, b, c];
    const m = ductModels(runs);
    const fits = runFittings(runs).filter((f) =>
      [a.id, b.id, c.id].includes(f.runId),
    );
    expect(fits.length).toBeGreaterThanOrEqual(2);
    for (const f of fits)
      if (f.kind === "curva" || f.kind === "reducao")
        expect(m.handled.has(`${f.runId}:${f.index}`)).toBe(true);
    expect(m.pieces.get(a.id)!.some((p) => p.kind === "curva")).toBe(true);
  });
});
