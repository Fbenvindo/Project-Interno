import { describe, expect, it } from "vitest";
import { perpendicularGuide, snap45 } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const at = (deg: number, l = 2): Vec3 => [
  Math.cos((deg * Math.PI) / 180) * l,
  1,
  Math.sin((deg * Math.PI) / 180) * l,
];
const dirOf = (p: Vec3) => Math.round((Math.atan2(p[2], p[0]) * 180) / Math.PI);

describe("trechos rígidos: 90° e 45° (±15° da diagonal)", () => {
  it("perto da diagonal segue inclinado; fora, em X ou Y", () => {
    const o: Vec3 = [0, 1, 0];
    expect(dirOf(snap45(o, at(45)))).toBe(45);
    expect(dirOf(snap45(o, at(32)))).toBe(45);
    expect(dirOf(snap45(o, at(58)))).toBe(45);
    expect(dirOf(snap45(o, at(28)))).toBe(0);
    expect(dirOf(snap45(o, at(62)))).toBe(90);
    expect(dirOf(snap45(o, at(140)))).toBe(135);
    expect(dirOf(snap45(o, at(-130)))).toBe(-135);
    expect(dirOf(snap45(o, at(-50)))).toBe(-45);
    expect(dirOf(snap45(o, at(178)))).toBe(180);
    expect(snap45(o, at(40))[1]).toBe(1);
  });
});

describe("guia perpendicular", () => {
  const anchors = [{ p: [3, 0.5, 4] as Vec3, label: "CX1" }];
  it("encaixa no ponto do trecho em que o elemento fica na perpendicular", () => {
    const g = perpendicularGuide([0, 1, 0], [3.1, 1, 0], anchors, 0.2);
    expect(g?.point[0]).toBeCloseTo(3);
    expect(g?.point[2]).toBeCloseTo(0);
    expect(g?.point[1]).toBe(1);
    expect(g?.label).toBe("CX1");
  });
  it("longe do cursor, atrás do início ou sobre a linha: nada", () => {
    expect(perpendicularGuide([0, 1, 0], [3.5, 1, 0], anchors, 0.2)).toBeNull();
    expect(perpendicularGuide([5, 1, 0], [6, 1, 0], anchors, 0.2)).toBeNull();
    expect(
      perpendicularGuide(
        [0, 1, 0],
        [3, 1, 0],
        [{ p: [3, 1, 0], label: "x" }],
        0.2,
      ),
    ).toBeNull();
  });
});
