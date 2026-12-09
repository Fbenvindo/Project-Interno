import { describe, expect, it } from "vitest";
import { buildSection } from "../src/core/plan/elevation";
import { CoordinateSystem } from "../src/core/math";
import type { ElementInfo } from "../src/core/types";

/** Caixa (cena: Y para cima) como malha fechada. */
function box(min: [number, number, number], max: [number, number, number]) {
  const v: number[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) v.push(x, y, z);
  // Índice = 4·ix + 2·iy + iz
  const f = [
    [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
  ];
  const idx = f.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  return { positions: new Float32Array(v), indices: new Uint32Array(idx) };
}

const el = (id: number, ifcType: string, min: [number, number, number], max: [number, number, number]) =>
  ({ expressID: id, ifcType, discipline: "arquitetura", name: "", bbox: { min, max } }) as unknown as ElementInfo;

describe("corte: lajes, pisos e forros maiores que a linha de corte", () => {
  it("são cortados no trecho mesmo sem vértice dentro dele", () => {
    const slab = el(1, "IFCSLAB", [-20, 2.8, -20], [20, 3, 20]);
    const forro = el(2, "IFCCOVERING", [-20, 2.5, -20], [20, 2.52, 20]);
    const d = buildSection({
      elements: [slab, forro],
      meshes: new Map([
        [1, box([-20, 2.8, -20], [20, 3, 20])],
        [2, box([-20, 2.5, -20], [20, 2.52, 20])],
      ]),
      cs: new CoordinateSystem(),
      storeyLevels: [],
      points: [],
      runs: [],
      disciplines: new Set(["arquitetura"]),
      cut: { a: [-1, 0], b: [1, 0], side: 1, depth: 5 },
      scale: 50,
      name: "Corte",
    });
    const cut = (id: number) => d.prims.filter((p) => p.id === id && p.layer === "ARQ-CORTE" && p.t === "poly");
    expect(cut(1)).toHaveLength(1);
    expect(cut(2)).toHaveLength(1);
    for (const p of [...cut(1), ...cut(2)]) for (const q of p.t === "poly" ? p.pts : []) expect(q[0]).toBeGreaterThanOrEqual(-1e-6), expect(q[0]).toBeLessThanOrEqual(2 + 1e-6);
    // A laje fica hachurada; o forro, só contorno.
    const s0 = cut(1)[0];
    expect(s0.t === "poly" && s0.fill).toBeTruthy();
  });

  it("um nível por pavimento e rótulos próximos sem sobreposição", () => {
    const d = buildSection({
      elements: [],
      meshes: new Map(),
      cs: new CoordinateSystem(),
      storeyLevels: [
        { name: "TÉRREO - ACABADO", level: 0.3 },
        { name: "TÉRREO FORRO", level: 3 },
        { name: "PISO MUNDO", level: 0.15 },
        { name: "TERRAPLANAGEM", level: 0 },
      ],
      points: [],
      runs: [],
      disciplines: new Set(["arquitetura"]),
      cut: { a: [0, 0], b: [10, 0], side: 1, depth: 5 },
      scale: 50,
      name: "Corte",
    });
    const texts = d.prims.filter((p) => p.layer === "ANOT-NIVEIS" && p.t === "text");
    expect(texts.map((t) => (t.t === "text" ? t.text.split("  ")[0] : "")).sort()).toEqual(["PISO MUNDO", "TERRAPLANAGEM", "TÉRREO"]);
    // Rótulos a 0,15 m de distância (texto de 0,10 m em 1:50) não ficam no mesmo lugar.
    const pos = texts.map((t) => (t.t === "text" ? t.p : [0, 0]));
    for (let i = 0; i < pos.length; i++)
      for (let j = i + 1; j < pos.length; j++) {
        const close = Math.abs(pos[i][1] - pos[j][1]) < 0.16;
        if (close) expect(Math.abs(pos[i][0] - pos[j][0])).toBeGreaterThan(1);
      }
  });
});
