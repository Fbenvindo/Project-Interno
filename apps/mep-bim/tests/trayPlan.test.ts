import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import type { Prim } from "../src/core/plan/drawing";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const cs = new CoordinateSystem();
const P = (v: Vec3): [number, number] => {
  const p = cs.worldToIfc(v);
  return [p[0], p[1]];
};
const tray = (
  typeId: "eletrocalha" | "perfilado",
  vertices: Vec3[],
  w = 200,
): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId,
  tag: typeId === "perfilado" ? "PFL" : "ELC",
  size: { label: `${w}x50`, width: w, height: 50 },
  system: "",
  slope: 0,
  vertices,
  params: {},
});
const draw = (runs: Run[], mepStyle: "simbolica" | "real") =>
  buildPlan({
    elements: [],
    meshes: new Map(),
    cs,
    storeyLevels: [{ name: "T", level: 0 }],
    storey: "T",
    cutHeight: 1.2,
    points: [],
    runs,
    scale: 50,
    disciplines: new Set(["eletrica"] as const),
    labels: { tags: false, circuits: false, power: false, sizes: false },
    mepStyle,
  }).prims;
const H = 2.8;
const outline = (prims: Prim[]) =>
  prims.filter(
    (p) => p.layer === "ELE-TRECHOS" && p.t === "poly" && p.weight === 0.4,
  ) as Extract<Prim, { t: "poly" }>[];
/** Pontos ao longo do contorno (vértices e meios das arestas). */
const samples = (ps: Extract<Prim, { t: "poly" }>[]) =>
  ps.flatMap((p) =>
    p.pts.flatMap((a, i) => {
      const b = p.pts[(i + 1) % p.pts.length];
      return i + 1 < p.pts.length || p.closed
        ? [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number]]
        : [a];
    }),
  );
const inside = (q: [number, number], c: [number, number], h: number) =>
  Math.abs(q[0] - c[0]) < h && Math.abs(q[1] - c[1]) < h;

describe("eletrocalhas e perfilados em planta", () => {
  for (const style of ["simbolica", "real"] as const)
    for (const type of ["eletrocalha", "perfilado"] as const) {
      it(`${style} / ${type}: tê, cruzeta e curva sem linhas por dentro do encontro`, () => {
        const w = type === "perfilado" ? 38 : 200;
        const half = w / 2000 - 0.003;
        // Tê em (2, 0), cruzeta em (6, 0) e curva em (10, 0).
        const main = tray(
          type,
          [
            [0, H, 0],
            [10, H, 0],
            [10, H, 3],
          ],
          w,
        );
        const te = tray(
          type,
          [
            [2, H, 0],
            [2, H, 3],
          ],
          w,
        );
        const cruz = tray(
          type,
          [
            [6, H, -3],
            [6, H, 3],
          ],
          w,
        );
        const prims = draw([main, te, cruz], style);
        const pts = samples(outline(prims));
        expect(pts.length).toBeGreaterThan(10);
        for (const x of type === "perfilado" ? [2, 6, 10] : [2, 6]) {
          const c = P([x, H, 0]);
          expect(pts.filter((q) => inside(q, c, half))).toEqual([]);
        }
        // Sem o símbolo de tê: o encontro sai do contorno.
        expect(
          prims.some((p) => p.t === "circle" && p.layer === "ELE-TRECHOS"),
        ).toBe(false);
        // Linha de centro só na simbólica; cor da disciplina na simbólica, do material na real.
        const eixos = prims.filter((p) => p.layer === "ELE-EIXOS");
        expect(eixos.length > 0).toBe(style === "simbolica");
        const colors = new Set(outline(prims).map((p) => p.color));
        if (style === "real")
          expect([...colors]).toEqual([
            type === "perfilado" ? "#c6cbcf" : "#b5bbc0",
          ]);
        else expect(colors.has("#b5bbc0") || colors.has("#c6cbcf")).toBe(false);
      });
    }

  it("eletrocalha: canto interno do tê arredondado (raio da peça)", () => {
    const main = tray("eletrocalha", [
      [0, H, 0],
      [4, H, 0],
    ]);
    const te = tray("eletrocalha", [
      [2, H, 0],
      [2, H, 3],
    ]);
    const pts = samples(outline(draw([main, te], "simbolica")));
    const c = P([2, H, 0]);
    const s = Math.sign(P([2, H, 1])[1] - c[1]);
    // Pontos do arco: fora das duas faixas retas (entre a borda do tronco e a da derivação).
    const arc = pts.filter(
      (q) =>
        Math.abs(q[0] - c[0]) > 0.105 &&
        Math.abs(q[0] - c[0]) < 0.19 &&
        s * (q[1] - c[1]) > 0.105 &&
        s * (q[1] - c[1]) < 0.19,
    );
    expect(arc.length).toBeGreaterThan(0);
  });

  it("eletroduto que sai da lateral da bandeja: para na parede, com a marca da saída", () => {
    const main = tray(
      "perfilado",
      [
        [0, H, 0],
        [4, H, 0],
      ],
      38,
    );
    const eld: Run = {
      id: newRunId(),
      guid: newGuid(),
      typeId: "eletroduto-pvc",
      tag: "ELD",
      size: { label: "Ø20", width: 20, height: 20 },
      system: "",
      slope: 0,
      vertices: [
        [2, H, 0],
        [2, H, 2],
      ],
      params: {},
      install: { mode: "entreforro" },
    };
    const prims = draw([main, eld], "simbolica");
    const c = P([2, H, 0]);
    const lines = prims.filter(
      (p) =>
        (p.layer === "ELE-TRECHOS" && p.id != null && p.t !== "poly") ||
        (p.t === "poly" &&
          !p.closed &&
          p.weight === 0.4 &&
          p.id != null &&
          p.pts.length === 2),
    );
    const eldPts = prims.flatMap((p) =>
      p.t === "line" && p.weight === 0.4 ? [p.a, p.b] : [],
    );
    expect(eldPts.length).toBeGreaterThan(0);
    expect(eldPts.filter((q) => inside(q, c, 0.017))).toEqual([]);
    expect(lines.length).toBeGreaterThan(0);
    // Marca da saída lateral (retângulo pequeno na parede).
    expect(
      prims.some(
        (p) =>
          p.t === "poly" &&
          p.closed &&
          p.weight === 0.25 &&
          p.layer === "ELE-TRECHOS",
      ),
    ).toBe(true);
  });
});
