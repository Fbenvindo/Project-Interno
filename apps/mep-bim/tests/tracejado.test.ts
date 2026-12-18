import { describe, expect, it } from "vitest";
import {
  DASHDOT_PATTERN,
  DASH_PATTERN,
  dashPieces,
} from "../src/core/plan/dash";
import type { P2 } from "../src/core/plan/section";

const len = (q: P2[]) =>
  q
    .slice(1)
    .reduce((s, p, i) => s + Math.hypot(p[0] - q[i][0], p[1] - q[i][1]), 0);

describe("tracejado com traço cheio nas pontas", () => {
  it("começa e termina exatamente nas pontas, com traço cheio", () => {
    for (const L of [5, 7.3, 13.9, 40.2]) {
      const pieces = dashPieces(
        [
          [0, 0],
          [L, 0],
        ],
        false,
        DASHDOT_PATTERN,
      );
      expect(pieces[0][0]).toEqual([0, 0]);
      expect(pieces.at(-1)!.at(-1)![0]).toBeCloseTo(L);
      // Primeiro e último são traços (não o ponto): comprimento parecido com o traço do padrão.
      expect(len(pieces[0])).toBeGreaterThan(3);
      expect(len(pieces.at(-1)!)).toBeGreaterThan(3);
      expect(len(pieces.at(-1)!)).toBeCloseTo(len(pieces[0]), 6);
    }
  });

  it("segue contínuo pelo canto (o traço dobra a esquina)", () => {
    const pts: P2[] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    const pieces = dashPieces(pts, false, DASH_PATTERN);
    const total = pieces.reduce((s, q) => s + len(q), 0);
    expect(total).toBeGreaterThan(12);
    expect(pieces.some((q) => q.some((p) => p[0] === 10 && p[1] === 0))).toBe(
      true,
    );
    expect(pieces.at(-1)!.at(-1)).toEqual([10, 10]);
  });

  it("linha curta sai cheia", () => {
    expect(
      dashPieces(
        [
          [0, 0],
          [3, 0],
        ],
        false,
        DASHDOT_PATTERN,
      ),
    ).toEqual([
      [
        [0, 0],
        [3, 0],
      ],
    ]);
  });
});
