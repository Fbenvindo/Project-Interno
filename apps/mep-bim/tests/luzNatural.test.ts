// Luz natural: céu encoberto CIE pelas janelas, reflexões por radiosidade, FLD e NBR 15575.
import { describe, expect, it } from "vitest";
import { LUMINOTECNICA_PADRAO, NATURAL_PADRAO } from "../src/core/luz/calculo";
import {
  aplica15575,
  calcularLuzNatural,
  iluminanciaExterna,
  janelasDoAmbiente,
  type Caixa,
} from "../src/core/luz/radiosidade";
import type { Space } from "../src/core/spaces";

const sala = (nome = "Sala de estar"): Space => ({
  expressID: 1,
  globalId: "S",
  number: "1",
  name: nome,
  storey: null,
  polygon: [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ],
  floorY: 0,
  topY: 2.8,
  area: 24,
});
// Janela 2,0 × 1,2 m (peitoril 1,0 m) na parede y = 0, dentro da espessura da parede.
const janela: Caixa = { min: [2, -0.15, 1], max: [4, -0.05, 2.2], id: 9 };

describe("luz natural", () => {
  it("acha a janela na parede certa, com a normal para dentro", () => {
    const js = janelasDoAmbiente(sala().polygon, 0, 2.8, [janela]);
    expect(js).toHaveLength(1);
    expect(js[0].n[0]).toBeCloseTo(0);
    expect(js[0].n[1]).toBeCloseTo(1);
    expect(Math.abs(js[0].b[0] - js[0].a[0])).toBeCloseTo(2);
    expect(js[0].z0).toBe(1);
    // Janela de outro ambiente (longe das paredes) não entra.
    expect(
      janelasDoAmbiente(sala().polygon, 0, 2.8, [
        { min: [2, 7, 1], max: [4, 7.1, 2] },
      ]),
    ).toHaveLength(0);
  });

  it("FLD médio perto da fórmula da BRE e caindo com a profundidade", () => {
    const r = calcularLuzNatural(
      sala(),
      LUMINOTECNICA_PADRAO,
      [janela],
      0,
      [],
      { maxPatches: 400 },
    );
    // BRE: FLD = T·Aw·θ / (A·(1 − R²)) ≈ 1,36 % (média no ambiente todo).
    const t =
      NATURAL_PADRAO.tau * NATURAL_PADRAO.vidro * NATURAL_PADRAO.sujeira;
    const A = 2 * 24 + 2 * (6 + 4) * 2.8;
    const R = (24 * 0.7 + 24 * 0.2 + 56 * 0.5) / A;
    const bre = (t * 2.4 * 90) / (A * (1 - R * R));
    expect(r.fldMed).toBeGreaterThan(bre * 0.6);
    expect(r.fldMed).toBeLessThan(bre * 1.5);
    // Perto da janela bem mais que no fundo.
    const perto = r.fld.filter((_, i) => r.malha[i][1] < 1.5);
    const fundo = r.fld.filter((_, i) => r.malha[i][1] > 2.5);
    const med = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    expect(med(perto)).toBeGreaterThan(2 * med(fundo));
    expect(r.fldCentro).not.toBeNull();
    expect(r.nivel).not.toBeNull();
    expect(r.areaJanelas).toBeCloseTo(2.4);
  });

  it("proporcional à transmissão do vidro e zero sem janela", () => {
    const a = calcularLuzNatural(
      sala(),
      LUMINOTECNICA_PADRAO,
      [janela],
      0,
      [],
      { maxPatches: 200 },
    );
    const b = calcularLuzNatural(
      sala(),
      { ...LUMINOTECNICA_PADRAO, natural: { ...NATURAL_PADRAO, tau: 0.35 } },
      [janela],
      0,
      [],
      {
        maxPatches: 200,
      },
    );
    expect(b.fldMed / a.fldMed).toBeCloseTo(0.5, 2);
    const c = calcularLuzNatural(sala(), LUMINOTECNICA_PADRAO, [], 0, [], {
      maxPatches: 200,
    });
    expect(c.fldMax).toBe(0);
    expect(c.nivel).toBe("-");
  });

  it("obstáculo diante da janela reduz a luz", () => {
    const a = calcularLuzNatural(
      sala(),
      LUMINOTECNICA_PADRAO,
      [janela],
      0,
      [],
      { maxPatches: 200 },
    );
    const arm: Caixa = { min: [1.8, 0.3, 0], max: [4.2, 0.9, 2.4] };
    const b = calcularLuzNatural(
      sala(),
      LUMINOTECNICA_PADRAO,
      [janela],
      0,
      [arm],
      { maxPatches: 200 },
    );
    expect(b.fldMed).toBeLessThan(a.fldMed * 0.8);
  });

  it("NBR 15575 só para permanência prolongada; iluminância externa", () => {
    expect(aplica15575("Dormitório 1")).toBe(true);
    expect(aplica15575("Cozinha")).toBe(true);
    expect(aplica15575("Banheiro")).toBe(false);
    expect(
      calcularLuzNatural(sala("Depósito"), LUMINOTECNICA_PADRAO, [janela])
        .nivel,
    ).toBeNull();
    // Equinócio ao meio-dia no equador: sol a pino.
    expect(iluminanciaExterna(0, 80, 12)).toBeCloseTo(21300, -2);
    expect(iluminanciaExterna(-23.5, 172, 0)).toBe(0);
  });
});

describe("NBR 15575: ambientes", () => {
  it("só os de permanência prolongada da habitação", () => {
    expect(aplica15575("Sala")).toBe(true);
    expect(aplica15575("Sala de TV")).toBe(true);
    expect(aplica15575("Área de serviço")).toBe(true);
    expect(aplica15575("Sala técnica")).toBe(false);
    expect(aplica15575("Sala de reunião")).toBe(false);
    expect(aplica15575("Escritório")).toBe(false);
  });
});
