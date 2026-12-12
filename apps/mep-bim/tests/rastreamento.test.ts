import { describe, expect, it } from "vitest";
import { stepSnap, trackDirections, trackSnap } from "../src/core/osnap";

const close = (a: number[], b: number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

describe("passo (SNAP)", () => {
  it("arredonda dx e dy ao passo a partir do ponto anterior", () => {
    close(stepSnap([1.0137, 2.0042], [1, 2], 0.005), [1.015, 2.005]);
    close(stepSnap([0.0034, 0], [0, 0], 0.001), [0.003, 0]);
  });
  it("arredonda a distância ao longo da direção", () => {
    const u = [Math.SQRT1_2, Math.SQRT1_2] as [number, number];
    const q = stepSnap([0.36, 0.36], [0, 0], 0.1, u);
    expect(Math.hypot(q[0], q[1])).toBeCloseTo(0.5, 9);
  });
  it("passo zero não altera", () =>
    close(stepSnap([1.23, 4.56], [0, 0], 0), [1.23, 4.56]));
});

describe("rastreamento polar e de objeto", () => {
  it("direções incluem os múltiplos do incremento", () => {
    expect(trackDirections(45)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(trackDirections()).toEqual([0, 90, 180, 270]);
  });
  it("polar: projeta no raio de 30° e aplica o passo", () => {
    const r = Math.PI / 6;
    const p: [number, number] = [
      Math.cos(r) * 1.234 + 0.01,
      Math.sin(r) * 1.234 - 0.005,
    ];
    const t = trackSnap(p, {
      anchor: [0, 0],
      polarDeg: 30,
      tol: 0.05,
      step: 0.01,
    })!;
    expect(t.angle).toBe(30);
    expect(Math.hypot(t.p[0], t.p[1])).toBeCloseTo(1.24, 9);
    expect(Math.atan2(t.p[1], t.p[0])).toBeCloseTo(r, 9);
  });
  it("longe das guias não rastreia", () => {
    expect(
      trackSnap([1, 0.4], { anchor: [0, 0], polarDeg: 90, tol: 0.05 }),
    ).toBeNull();
  });
  it("objeto: interseção da vertical do ponto adquirido com o raio polar", () => {
    const t = trackSnap([2.02, 0.03], {
      anchor: [0, 0],
      polarDeg: 90,
      points: [[2, 5]],
      tol: 0.1,
    })!;
    close(t.p, [2, 0]);
    expect(t.lines).toHaveLength(2);
  });
  it("objeto sem ponto anterior: alinha na horizontal do ponto adquirido", () => {
    const t = trackSnap([3, 1.02], { points: [[1, 1]], tol: 0.05 })!;
    close(t.p, [3, 1]);
  });
});
