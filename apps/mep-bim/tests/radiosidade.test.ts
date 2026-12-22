// Radiosidade: conservação de energia numa sala fechada (esfera integradora), equivalência com a
// luz direta sem reflexão, sombra de obstáculos e ambientes côncavos (em L).
import { describe, expect, it } from "vitest";
import {
  calcularAmbiente,
  LUMINOTECNICA_PADRAO,
  type FonteLuz,
  type Luminotecnica,
} from "../src/core/luz/calculo";
import { lerIes } from "../src/core/luz/fotometria";
import {
  calcularRadiosidade,
  obstaculosDoModelo,
  patchesDoAmbiente,
} from "../src/core/luz/radiosidade";
import { CoordinateSystem } from "../src/core/math";
import type { P2 } from "../src/core/plan/section";
import type { Space } from "../src/core/spaces";
import type { ElementInfo } from "../src/core/types";

const G = Array.from({ length: 37 }, (_, i) => i * 5);
/** Downlight lambertiano, I0 = 1000 cd (fluxo π·1000 lm). */
const fot = lerIes(
  [
    "IESNA:LM-63-2002",
    "TILT=NONE",
    `1 -1 1 ${G.length} 1 1 2 0.2 0.2 0.05`,
    "1.0 1.0 30",
    G.join(" "),
    "0",
    G.map((g) =>
      (g < 90 ? 1000 * Math.cos((g * Math.PI) / 180) : 0).toFixed(3),
    ).join(" "),
  ].join("\n"),
  "dl.ies",
);

const sala = (poly: P2[], alto = 3): Space => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += (p[0] * q[1] - q[0] * p[1]) / 2;
  }
  return {
    expressID: 1,
    globalId: "s1",
    number: "1",
    name: "Escritório",
    storey: null,
    polygon: poly,
    floorY: 0,
    topY: alto,
    area: Math.abs(a),
  };
};
const ret = (w: number, d: number): P2[] => [
  [0, 0],
  [w, 0],
  [w, d],
  [0, d],
];
const fonte = (x: number, y: number, z: number): FonteLuz => ({
  id: -1,
  p: [x, y, z],
  eixo: [1, 0],
  fot,
  storey: null,
});
const cfg = (rho: number, fm = 1): Luminotecnica => ({
  ...LUMINOTECNICA_PADRAO,
  fm,
  refl: { teto: rho, paredes: rho, piso: rho },
});

describe("radiosidade", () => {
  it("divide piso, teto e paredes cobrindo toda a área", () => {
    const p = patchesDoAmbiente(ret(4, 3), 0, 2.8, cfg(0.5).refl, 400);
    const soma = (t: string) =>
      p.filter((x) => x.tipo === t).reduce((s, x) => s + x.area, 0);
    expect(soma("piso")).toBeCloseTo(12, 1);
    expect(soma("teto")).toBeCloseTo(12, 1);
    expect(soma("parede")).toBeCloseTo(14 * 2.8, 1);
    expect(p.length).toBeLessThanOrEqual(520);
  });

  it("sem reflexão, o plano de trabalho é só a luz direta (igual ao cálculo rápido)", () => {
    const s = sala(ret(4, 4));
    const f = [fonte(2, 2, 2.95)];
    const r = calcularRadiosidade(s, f, cfg(0), 0, [], { maxPatches: 200 });
    const q = calcularAmbiente(s, f, cfg(0));
    expect(r.metodo).toBe("radiosidade");
    expect(r.eRefletida).toBe(0);
    r.e.forEach((v, i) => expect(v).toBeCloseTo(q.e[i], 6));
  });

  it("sala fechada conserva a energia (esfera integradora)", () => {
    // Média em todas as superfícies = Φ / (A·(1−ρ)).
    const rho = 0.5;
    const s = sala(ret(4, 4), 3);
    const r = calcularRadiosidade(s, [fonte(2, 2, 2.9)], cfg(rho), 0, [], {
      maxPatches: 500,
    });
    const area = r.patches!.reduce((t, p) => t + areaQuad(p.cantos), 0);
    const media =
      r.patches!.reduce((t, p) => t + p.e * areaQuad(p.cantos), 0) / area;
    const esperado = fot.fluxo / (area * (1 - rho));
    expect(Math.abs(media / esperado - 1)).toBeLessThan(0.03);
    // Com reflexão, o plano de trabalho recebe mais que só a direta.
    const d = calcularRadiosidade(s, [fonte(2, 2, 2.9)], cfg(0), 0, [], {
      maxPatches: 200,
    });
    expect(r.eMed).toBeGreaterThan(d.eMed * 1.2);
    // O teto, sem luz direta (downlight), só recebe reflexão.
    const teto = r.patches!.filter((p) => p.tipo === "teto");
    expect(Math.min(...teto.map((p) => p.e))).toBeGreaterThan(0);
  });

  it("obstáculo faz sombra no plano de trabalho", () => {
    const s = sala(ret(4, 4));
    const f = [fonte(2, 2, 2.9)];
    // Viga baixa logo abaixo da luminária.
    const viga = { min: [1.5, 1.5, 2.2], max: [2.5, 2.5, 2.4] } as {
      min: [number, number, number];
      max: [number, number, number];
    };
    const livre = calcularRadiosidade(s, f, cfg(0.5), 0, [], {
      maxPatches: 200,
    });
    const sombra = calcularRadiosidade(s, f, cfg(0.5), 0, [viga], {
      maxPatches: 200,
    });
    const meio = livre.malha.findIndex(
      ([x, y]) => Math.hypot(x - 2, y - 2) < 0.4,
    );
    expect(meio).toBeGreaterThanOrEqual(0);
    expect(sombra.e[meio]).toBeLessThan(livre.e[meio] * 0.6);
    // Obstáculo fora do ambiente não muda nada.
    const fora = calcularRadiosidade(
      s,
      f,
      cfg(0.5),
      0,
      [{ min: [10, 10, 0], max: [11, 11, 3] }],
      {
        maxPatches: 200,
      },
    );
    expect(fora.eMed).toBeCloseTo(livre.eMed, 6);
  });

  it("ambiente em L: a luz não atravessa a quina", () => {
    const L: P2[] = [
      [0, 0],
      [6, 0],
      [6, 2],
      [2, 2],
      [2, 6],
      [0, 6],
    ];
    const s = sala(L);
    const r = calcularRadiosidade(s, [fonte(5, 1, 2.9)], cfg(0), 0, [], {
      maxPatches: 300,
    });
    // Ponto no fim do outro braço: a reta até a luminária sai do ambiente.
    const i = r.malha.findIndex(([x, y]) => x < 1.6 && y > 4.5);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(r.e[i]).toBe(0);
    const q = calcularAmbiente(s, [fonte(5, 1, 2.9)], cfg(0));
    expect(q.e[i]).toBeGreaterThan(0);
  });

  it("obstáculos do modelo: pilares, vigas e móveis; paredes e lajes não", () => {
    const cs = new CoordinateSystem();
    const el = (id: number, ifcType: string, min: number[], max: number[]) =>
      ({
        expressID: id,
        ifcType,
        bbox: { min, max },
      }) as unknown as ElementInfo;
    const o = obstaculosDoModelo(
      [
        el(1, "IFCCOLUMN", [0, 0, 0], [0.3, 3, -0.3]),
        el(2, "IFCWALLSTANDARDCASE", [0, 0, 0], [5, 3, -0.2]),
        el(3, "IFCFURNITURE", [1, 0, -1], [2, 0.75, -2]),
        el(4, "IFCSLAB", [0, 0, 0], [5, 0.2, -5]),
      ],
      cs,
    );
    expect(o.map((k) => k.id)).toEqual([1, 3]);
    // Cena (x, y, z) → planta (x, −z, y).
    expect(o[1].min).toEqual([1, 1, 0]);
    expect(o[1].max).toEqual([2, 2, 0.75]);
  });
});

function areaQuad(c: number[][]): number {
  const u = [c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]];
  const v = [c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2]];
  return Math.hypot(
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  );
}
