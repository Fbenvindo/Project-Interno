import { describe, expect, it } from "vitest";
import {
  aplicarPerda,
  atritoDuto,
  coefCurva,
  fatorAtrito,
  PARAM_RESULTADO,
  perdaDeCarga,
  perdaRamal,
  perdaReducao,
} from "../src/core/calc/perdaCarga";
import type { PlacedPoint } from "../src/core/points";
import { RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const pt = (
  id: number,
  componentId: string,
  tag: string,
  position: Vec3,
  params: Record<string, string | number> = {},
): PlacedPoint => ({
  id,
  guid: `g${id}`,
  componentId,
  tag,
  position,
  rotation: 0,
  height: 0,
  refLevel: 0,
  storey: null,
  system: "",
  params,
});
const tam = (typeId: string, label: string) =>
  RUN_TYPE_BY_ID[typeId].sizes.find((s) => s.label === label)!;
const duto = (
  id: number,
  tag: string,
  vertices: Vec3[],
  size = "400x300",
  typeId = "duto-retangular",
): Run => ({
  id,
  guid: `r${id}`,
  typeId,
  tag,
  size: tam(typeId, size),
  system: "Climatização - Insuflamento",
  slope: 0,
  vertices,
  params: {},
});

// Evaporadora dutada no forro; insuflamento com dois ramais e um difusor no fim; retorno por uma grelha.
const pontos = [
  pt(-1, "evaporadora-dutada", "EV-1", [0, 2.9, 0], {
    "Pressão estática disponível": 80,
  }),
  pt(-2, "difusor-6060", "DI-1", [3, 2.6, 3], { Vazão: 400 }),
  pt(-3, "difusor-6060", "DI-2", [6, 2.6, -3], { Vazão: 400 }),
  pt(-4, "difusor-6060", "DI-3", [8, 2.6, 5], { Vazão: 400 }),
  pt(-5, "grelha-retorno", "GR-1", [-4, 2.6, 0], { Vazão: 1200 }),
];
const dutos = [
  duto(1, "DT-1", [
    [0.3, 2.9, 0],
    [8, 2.9, 0],
    [8, 2.9, 5],
  ]),
  duto(
    2,
    "DT-2",
    [
      [3, 2.9, 0],
      [3, 2.9, 3],
    ],
    "250x200",
  ),
  duto(
    3,
    "DT-3",
    [
      [6, 2.9, 0],
      [6, 2.9, -3],
    ],
    "250x200",
  ),
  duto(
    4,
    "DT-4",
    [
      [-0.3, 2.9, 0],
      [-4, 2.9, 0],
    ],
    "500x300",
  ),
];

describe("perda de carga em dutos", () => {
  it("atrito: Colebrook e Darcy–Weisbach batem com o ábaco da ASHRAE", () => {
    // Liso, Re 1e5: f ≈ 0,018; laminar: 64/Re.
    expect(fatorAtrito(1e5, 0)).toBeCloseTo(0.018, 3);
    expect(fatorAtrito(1000, 0.001)).toBeCloseTo(0.064, 6);
    // Ø300 espiralado, 1000 m³/h: 3,9 m/s e ~0,6 Pa/m no ábaco.
    const a = atritoDuto(duto(9, "x", [], "Ø300", "duto-circular"), 1000);
    expect(a.v).toBeCloseTo(3.93, 2);
    expect(a.paM).toBeGreaterThan(0.5);
    expect(a.paM).toBeLessThan(0.75);
  });

  it("coeficientes das conexões", () => {
    const d = duto(9, "x", [], "400x300");
    expect(coefCurva(d, 90, false)).toBeCloseTo(0.28, 2);
    expect(coefCurva(d, 45, false)).toBeCloseTo(0.168, 3);
    expect(
      coefCurva({ ...d, params: { Curva: "veios" } }, 90, false),
    ).toBeCloseTo(0.25, 2);
    expect(
      coefCurva(duto(9, "x", [], "Ø300", "duto-circular"), 90, false),
    ).toBeCloseTo(0.24, 2);
    // Ramal mais lento que o tronco perde mais; contração perde pouco e expansão mais.
    expect(perdaRamal("boca-de-lobo", 4, 2)).toBeGreaterThan(
      perdaRamal("boca-de-lobo", 4, 4) * 0.5,
    );
    expect(perdaRamal("divisao", 4, 4)).toBeLessThan(
      perdaRamal("boca-de-lobo", 4, 4),
    );
    expect(perdaReducao(3, 5)).toBeCloseTo(0.05 * 0.6 * 25, 6);
    expect(perdaReducao(5, 3)).toBeCloseTo(0.7 * 0.6 * 4, 6);
  });

  it("monta a rede, acha o caminho crítico e o equilíbrio", () => {
    const res = perdaDeCarga(dutos, pontos);
    expect(res.avisos).toEqual([]);
    expect(res.redes).toHaveLength(2);
    const ins = res.redes.find((r) => r.sistema === "insuflamento")!;
    const ret = res.redes.find((r) => r.sistema === "retorno")!;
    expect(ins.origem).toBe("EV-1");
    expect(ins.vazao).toBe(1200);
    expect(ins.terminais.map((t) => t.tag).sort()).toEqual([
      "DI-1",
      "DI-2",
      "DI-3",
    ]);
    // O ramal DI-1 (boca de lobo, ar desacelerando) perde mais que o fim do tronco.
    expect(ins.critico).toBe("DI-1");
    expect(ins.terminais.find((t) => t.tag === "DI-1")!.excesso).toBe(0);
    expect(
      ins.terminais.find((t) => t.tag === "DI-3")!.excesso,
    ).toBeGreaterThan(1);
    for (const t of ins.terminais) expect(t.excesso).toBeGreaterThanOrEqual(0);
    // Difusor (25 Pa) + atrito + curva + passagens: algumas dezenas de pascais.
    expect(ins.perda).toBeGreaterThan(27);
    expect(ins.perda).toBeLessThan(80);
    expect(ins.disponivel).toBe(80);
    expect(ret.vazao).toBe(1200);
    expect(ret.critico).toBe("GR-1");
    const t1 = res.trechos.find((t) => t.tag === "DT-1")!;
    expect(t1.vazao).toBe(1200);
    expect(t1.velocidade).toBeCloseTo(1200 / 3600 / 0.12, 3);
    expect(t1.critico).toBe(true);
    expect(t1.comprimento).toBeCloseTo(7.7 + 5, 3);
    expect(t1.conexoes.some((c) => c.tipo === "curva")).toBe(true);
    expect(t1.conexoes.filter((c) => c.tipo === "passagem")).toHaveLength(2);
    const t2 = res.trechos.find((t) => t.tag === "DT-2")!;
    expect(t2.critico).toBe(true);
    expect(res.trechos.find((t) => t.tag === "DT-3")!.critico).toBe(false);
    expect(t2.vazao).toBe(400);
    expect(t2.conexoes.map((c) => c.tipo)).toEqual(["derivacao", "terminal"]);
  });

  it("sugere bitolas e grava os resultados nos trechos", () => {
    const res = perdaDeCarga(dutos, pontos, {
      atritoAlvo: 1,
      vPrincipal: 6,
      vRamal: 4,
    });
    const t2 = res.trechos.find((t) => t.tag === "DT-2")!;
    // 400 m³/h em 250x200: 2,2 m/s; cabe num duto menor.
    expect(t2.sugerida).not.toBeNull();
    const ch = aplicarPerda(res, dutos, true);
    const c2 = ch.get(2)!;
    expect(c2.size!.label).toBe(t2.sugerida);
    expect(c2.params[PARAM_RESULTADO.vazao]).toBe(400);
    expect(Number(c2.params[PARAM_RESULTADO.velocidade])).toBeLessThanOrEqual(
      4,
    );
    expect(Number(c2.params[PARAM_RESULTADO.atrito])).toBeLessThanOrEqual(1);
    expect(aplicarPerda(res, dutos, false).get(2)!.size).toBeUndefined();
  });
});
