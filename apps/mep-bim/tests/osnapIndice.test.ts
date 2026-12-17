import { describe, expect, it } from "vitest";
import {
  findSnap,
  indexSnapGeometry,
  orthoPoint,
  orthoSnap,
  snapNear,
  type SnapGeometry,
} from "../src/core/osnap";
import type { P2 } from "../src/core/plan/section";

// Geometria pseudoaleatória (repetível): segmentos curtos, longos, inclinados, círculos e pontos.
function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe("índice espacial do encaixe", () => {
  const r = rng(7);
  const g: SnapGeometry = {
    segs: [],
    circles: [],
    points: [],
    centers: [],
    quads: [],
  };
  for (let i = 0; i < 3000; i++) {
    const a: P2 = [r() * 100, r() * 40];
    const long = r() < 0.05;
    g.segs.push([
      a,
      [
        a[0] + (r() - 0.5) * (long ? 80 : 2),
        a[1] + (r() - 0.5) * (long ? 30 : 2),
      ],
    ]);
  }
  g.segs.push([
    [-500, 10],
    [500, 10],
  ]);
  for (let i = 0; i < 200; i++)
    g.circles.push({ c: [r() * 100, r() * 40], r: r() * 0.5 });
  for (let i = 0; i < 200; i++) g.points.push([r() * 100, r() * 40]);
  const idx = indexSnapGeometry(g, 1);
  const modes = {
    fim: true,
    meio: true,
    intersecao: true,
    perpendicular: true,
    proximo: true,
    centro: true,
    quadrante: true,
    insercao: true,
    tangente: true,
  };

  it("acha o mesmo ponto que a busca em toda a geometria", () => {
    for (let i = 0; i < 400; i++) {
      const p: P2 = [r() * 110 - 5, r() * 50 - 5];
      const tol = 0.05 + r() * 0.6;
      const from: P2 = [r() * 100, r() * 40];
      expect(
        findSnap(p, snapNear(idx, [p], tol * 1.01), modes, tol, from),
      ).toEqual(findSnap(p, g, modes, tol, from));
      expect(
        orthoSnap(
          p,
          from,
          snapNear(idx, [p, orthoPoint(p, from).p], tol * 1.01),
          modes,
          tol,
        ),
      ).toEqual(orthoSnap(p, from, g, modes, tol));
    }
  });

  it("consulta só o que está perto", () => {
    expect(snapNear(idx, [[50, 20]], 0.5).segs.length).toBeLessThan(
      g.segs.length / 10,
    );
  });
});
