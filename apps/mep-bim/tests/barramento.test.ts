import { describe, expect, it } from "vitest";
import {
  calcularBarramento,
  fatorK,
  fatorKCabo,
  trechosDaPrumada,
} from "../src/core/calc/barramento";

describe("barramento blindado (Enel, item 7.22.15)", () => {
  it("exemplo 1: residencial aéreo, 220 V, cabos + barramento = 1,22%", () => {
    const trechos = trechosDaPrumada({
      ramal: { comprimento: 25, corrente: 700, k: 0.0025, circuitos: 3 },
      kBarramento: 0.01615,
      correnteNominal: 500,
      comprimentoInicial: 26,
      peDireito: 3,
      demandas: [500, 400, 300, 200],
    });
    const r = calcularBarramento({ tensao: 220, uso: "residencial", trechos });
    // A norma arredonda k ÷ 3 para 0,00083: 0,00083 × 17500 + 0,01615 × 15700 = 268,08 (÷ 100).
    expect(r.quedaVolts).toBeCloseTo((0.0025 / 3) * 175 + 0.01615 * 157, 6);
    expect(r.quedaVolts).toBeCloseTo(2.6808, 2);
    expect(r.quedaPercentual).toBeCloseTo(1.22, 2);
    expect(r.limitePercentual).toBe(2);
    expect(r.atende).toBe(true);
    expect(r.correnteMaximaBarramento).toBe(500);
    expect(r.correnteNominalSugerida).toBe(500);
    expect(r.trechos.every((t) => t.nominalAtende !== false)).toBe(true);
    expect(r.trechos.at(-1)!.quedaAcumuladaVolts).toBeCloseTo(r.quedaVolts, 9);
  });

  it("exemplo 2: comercial subterrâneo, 208 V, só barramento = 0,95%", () => {
    const trechos = trechosDaPrumada({
      kBarramento: 0.01615,
      comprimentoInicial: 26,
      peDireito: 3,
      demandas: [400, 300, 200, 100],
    });
    const r = calcularBarramento({ tensao: 208, uso: "comercial", trechos });
    expect(r.quedaVolts).toBeCloseTo(1.9703, 4);
    expect(r.quedaPercentual).toBeCloseTo(0.95, 2);
    expect(r.limitePercentual).toBe(1);
    expect(r.atende).toBe(true);
    // k máximo para fechar exatamente em 1%
    expect(r.kMaximoBarramento! * 122).toBeCloseTo(2.08, 6);
  });

  it("acusa queda acima do limite e corrente nominal insuficiente", () => {
    const trechos = trechosDaPrumada({
      kBarramento: 0.03,
      correnteNominal: 400,
      comprimentoInicial: 40,
      peDireito: 3,
      demandas: [500, 400],
    });
    const r = calcularBarramento({ tensao: 220, uso: "comercial", trechos });
    expect(r.atende).toBe(false);
    expect(r.trechos[0].nominalAtende).toBe(false);
    expect(r.avisos.length).toBeGreaterThanOrEqual(2);
  });

  it("k = √3/10 · (R cosφ + X senφ)", () => {
    expect(fatorK(0.1, 0, 1)).toBeCloseTo(Math.sqrt(3) / 100, 9);
    // 185 mm² de cobre a 70 °C, X = 0,10 Ω/km, cosφ 0,92 → k ≈ 0,025 V/100 m·A
    expect(fatorKCabo(185)).toBeCloseTo(0.0249, 3);
  });
});
