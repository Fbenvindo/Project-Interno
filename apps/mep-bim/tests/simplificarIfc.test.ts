import { describe, expect, it } from "vitest";
import { keepsFullGeometry, simplifyMesh } from "../src/ifc/simplify";

/** Esfera bem detalhada (como uma peça de família), raio r, centro c. */
function sphere(r: number, c: [number, number, number], seg = 120) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++)
    for (let j = 0; j <= seg; j++) {
      const th = (i / seg) * Math.PI;
      const ph = (j / seg) * 2 * Math.PI;
      pos.push(
        c[0] + r * Math.sin(th) * Math.cos(ph),
        c[1] + r * Math.cos(th),
        c[2] + r * Math.sin(th) * Math.sin(ph),
      );
    }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      idx.push(a, a + seg + 1, a + 1, a + 1, a + seg + 1, a + seg + 2);
    }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}

describe("versão leve das peças detalhadas", () => {
  it("reduz os triângulos e mantém as dimensões (desvio até a célula)", () => {
    const { pos, idx } = sphere(0.3, [5, 1, -2]);
    const s = simplifyMesh(pos, idx)!;
    expect(s).not.toBeNull();
    expect(s.indices.length / 3).toBeLessThan(idx.length / 3 / 4);
    const ext = (p: ArrayLike<number>, k: number) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = k; i < p.length; i += 3) {
        lo = Math.min(lo, p[i]);
        hi = Math.max(hi, p[i]);
      }
      return [lo, hi];
    };
    for (const k of [0, 1, 2]) {
      const [a0, a1] = ext(pos, k);
      const [b0, b1] = ext(s.positions, k);
      expect(Math.abs(a0 - b0)).toBeLessThan(0.021);
      expect(Math.abs(a1 - b1)).toBeLessThan(0.021);
    }
    // Índices válidos e normais unitárias.
    expect(Math.max(...s.indices)).toBeLessThan(s.positions.length / 3);
    expect(Math.hypot(s.normals[0], s.normals[1], s.normals[2])).toBeCloseTo(
      1,
      4,
    );
  });

  it("peça leve fica como está", () => {
    const { pos, idx } = sphere(0.3, [0, 0, 0], 10);
    expect(simplifyMesh(pos, idx)).toBeNull();
  });

  it("chapa fina não vira um plano só (célula limitada pela espessura)", () => {
    // Placa 1 m × 1 m × 4 cm com muitos triângulos numa face.
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 200;
    for (const z of [0, 0.04])
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) pos.push(i / n, j / n, z);
    const off = (n + 1) * (n + 1);
    for (const base of [0, off])
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const a = base + i * (n + 1) + j;
          idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
        }
    const s = simplifyMesh(Float32Array.from(pos), Uint32Array.from(idx))!;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 2; i < s.positions.length; i += 3) {
      lo = Math.min(lo, s.positions[i]);
      hi = Math.max(hi, s.positions[i]);
    }
    expect(hi - lo).toBeGreaterThan(0.03);
  });

  it("elementos construtivos ficam sempre completos", () => {
    expect(keepsFullGeometry("IFCWALLSTANDARDCASE")).toBe(true);
    expect(keepsFullGeometry("IfcSlab")).toBe(true);
    expect(keepsFullGeometry("IFCDOOR")).toBe(false);
    expect(keepsFullGeometry("IFCFURNISHINGELEMENT")).toBe(false);
  });
});
