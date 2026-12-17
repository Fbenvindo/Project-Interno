import { describe, expect, it } from "vitest";
import {
  insertCopies,
  splitSelection,
  toClipboard,
  type EditState,
} from "../src/core/editOps";
import type { PlacedPoint } from "../src/core/points";
import {
  nearestRun,
  runLocator,
  segmentElementId,
  type Run,
} from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

// Gerador determinístico (sem Math.random, para o teste ser reprodutível).
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

const mkRun = (id: number, vertices: Vec3[]): Run => ({
  id,
  guid: `r${id}`,
  typeId: "eletroduto-pvc",
  tag: `ELD-${id}`,
  size: { label: "Ø25", width: 25, height: 25 } as Run["size"],
  system: "Tomadas",
  slope: 0,
  vertices,
  params: {},
});

function randomRuns(n: number): Run[] {
  const r = rng(42);
  const runs: Run[] = [];
  for (let i = 0; i < n; i++) {
    const a: Vec3 = [
      Math.round(r() * 30 * 4) / 4,
      Math.round(r() * 3 * 4) / 4,
      Math.round(r() * 30 * 4) / 4,
    ];
    const b: Vec3 = [
      a[0] + Math.round((r() - 0.5) * 8),
      a[1],
      a[2] + Math.round((r() - 0.5) * 8),
    ];
    runs.push(mkRun(i + 1, r() < 0.3 ? [a, [b[0], a[1], a[2]], b] : [a, b]));
  }
  // Um trecho muito longo (vai para a lista de trechos grandes do índice).
  runs.push(
    mkRun(n + 1, [
      [-500, 1, -500],
      [500, 1, 500],
    ]),
  );
  return runs;
}

describe("índice espacial dos trechos", () => {
  it("dá o mesmo resultado da busca completa", () => {
    const runs = randomRuns(300);
    const loc = runLocator(runs);
    const r = rng(7);
    const probes: Vec3[] = [];
    for (const run of runs.slice(0, 120))
      probes.push(run.vertices[0], run.vertices[run.vertices.length - 1]);
    for (let i = 0; i < 200; i++)
      probes.push([r() * 34 - 2, Math.round(r() * 3 * 4) / 4, r() * 34 - 2]);
    for (const p of probes) {
      for (const tol of [0.005, 0.3, 1.5]) {
        expect(loc.nearest(p, tol)).toEqual(nearestRun(p, runs, tol));
        expect(loc.nearest(p, tol, 5)).toEqual(nearestRun(p, runs, tol, 5));
        const within = runs.filter((x) => nearestRun(p, [x], tol));
        expect(loc.within(p, tol).map((x) => x.id)).toEqual(
          within.map((x) => x.id),
        );
        const ends = runs.filter((x) =>
          [x.vertices[0], x.vertices[x.vertices.length - 1]].some(
            (v) => Math.hypot(v[0] - p[0], v[1] - p[1], v[2] - p[2]) < tol,
          ),
        );
        expect(new Set(loc.endsAt(p, tol).map((x) => x.id))).toEqual(
          new Set(ends.map((x) => x.id)),
        );
      }
    }
  });

  it("copiar muitos elementos numera as etiquetas em sequência, sem repetir", () => {
    const point = (id: number, tag: string): PlacedPoint =>
      ({
        id,
        guid: `g${id}`,
        componentId: "tomada-baixa",
        tag,
        position: [id, 0.3, 0],
        rotation: 0,
        height: 300,
        refLevel: 0,
        storey: "Térreo",
        system: "Tomadas",
        params: {},
        circuit: null,
      }) as PlacedPoint;
    const pts = Array.from({ length: 50 }, (_, i) =>
      point(-1000 - i, `T${i + 1}`),
    );
    const runs = Array.from({ length: 50 }, (_, i) =>
      mkRun(i + 1, [
        [i, 2.8, 0],
        [i, 2.8, 1],
      ]),
    );
    const st: EditState = { points: pts, runs, drafts: [] };
    const sel = splitSelection(
      [...pts.map((p) => p.id), ...runs.map((x) => segmentElementId(x.id, 0))],
      st,
    );
    const res = insertCopies(
      st,
      toClipboard(st, sel, [0, 0], "Térreo", 0),
      { d: [100, 0], storey: "Térreo", dy: 0 },
      (d) => [d[0], 0, -d[1]],
    );
    expect(res.state.points.slice(50).map((p) => p.tag)).toEqual(
      Array.from({ length: 50 }, (_, i) => `T${51 + i}`),
    );
    expect(res.state.runs.slice(50).map((x) => x.tag)).toEqual(
      Array.from({ length: 50 }, (_, i) => `ELD-${51 + i}`),
    );
  });
});
