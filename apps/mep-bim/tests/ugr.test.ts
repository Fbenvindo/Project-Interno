// UGR (CIE 117): índice de posição de Guth contra a tabela, área luminosa do IES e do LDT e
// comportamento do UGR (mais intensidade ou menos área = mais ofuscamento; luminária atrás não conta).
import { describe, expect, it } from "vitest";
import {
  LUMINOTECNICA_PADRAO,
  prepararAmbiente,
  type FonteLuz,
} from "../src/core/luz/calculo";
import { areaProjetada, lerIes } from "../src/core/luz/fotometria";
import { calcularRadiosidade } from "../src/core/luz/radiosidade";
import { calcularUgr, indicePosicao, observadores } from "../src/core/luz/ugr";
import type { Space } from "../src/core/spaces";

const G = Array.from({ length: 37 }, (_, i) => i * 5);
const ies = (i0: number, larg: number, comp: number, unidade = 2) =>
  lerIes(
    [
      "TILT=NONE",
      `1 -1 1 ${G.length} 1 1 ${unidade} ${larg} ${comp} 0.05`,
      "1.0 1.0 30",
      G.join(" "),
      "0",
      G.map((g) =>
        (g < 90 ? i0 * Math.cos((g * Math.PI) / 180) : 0).toFixed(3),
      ).join(" "),
    ].join("\n"),
  );

const sala: Space = {
  expressID: 1,
  globalId: "s",
  number: "1",
  name: "Escritório",
  storey: null,
  polygon: [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ],
  floorY: 0,
  topY: 2.8,
  area: 48,
};
const grade = (fot: ReturnType<typeof ies>): FonteLuz[] => {
  const out: FonteLuz[] = [];
  for (const x of [1, 3, 5, 7])
    for (const y of [1.5, 4.5])
      out.push({ id: -1, p: [x, y, 2.75], eixo: [1, 0], fot, storey: null });
  return out;
};
const ugrDe = (fot: ReturnType<typeof ies>) => {
  const f = grade(fot);
  const r = calcularRadiosidade(sala, f, LUMINOTECNICA_PADRAO, 0, [], {
    maxPatches: 300,
  });
  return calcularUgr(
    r,
    prepararAmbiente(sala, f, LUMINOTECNICA_PADRAO).dentro,
    LUMINOTECNICA_PADRAO,
  );
};

describe("UGR", () => {
  it("índice de posição de Guth bate com a tabela da CIE", () => {
    expect(indicePosicao(0, 0)).toBeCloseTo(1, 6);
    // T/R = 0: H/R = 0,5 → 2,86; H/R = 1,0 → 7,00.
    expect(indicePosicao(0, (Math.atan(0.5) * 180) / Math.PI)).toBeCloseTo(
      2.86,
      0,
    );
    expect(Math.abs(indicePosicao(0, 45) - 7)).toBeLessThan(0.3);
    // H/R = 0, T/R = 0,5 (fonte ao lado, na altura do olho) → 1,43.
    expect(
      Math.abs(indicePosicao(90, (Math.atan(0.5) * 180) / Math.PI) - 1.43),
    ).toBeLessThan(0.1);
  });

  it("área luminosa: IES em pés e circular, área projetada", () => {
    const pes = ies(1000, 2, 4, 1);
    expect(pes.area!.largura).toBeCloseTo(0.6096, 4);
    expect(pes.area!.comprimento).toBeCloseTo(1.2192, 4);
    const circ = ies(1000, -0.2, -0.2);
    expect(circ.area).toEqual({ comprimento: 0.2, largura: 0, altura: 0.05 });
    const ret = ies(1000, 0.6, 0.6);
    expect(areaProjetada(ret, 0, 0)).toBeCloseTo(0.36, 6);
    // A 60°: base · cos + lateral.
    expect(areaProjetada(ret, 0, 60)).toBeCloseTo(
      0.36 * 0.5 + 0.6 * 0.05 * Math.sin(Math.PI / 3),
      6,
    );
  });

  it("observadores junto às paredes e no centro, a 1,20 m", () => {
    const o = observadores(sala.polygon, 0);
    expect(o).toHaveLength(8);
    expect(o.every((x) => x.p[2] === 1.2)).toBe(true);
    // Parede de baixo (y = 0): olhando para +y.
    expect(o[0].d).toEqual([0, 1, 0]);
  });

  it("mais intensidade ou menos área luminosa = mais ofuscamento", () => {
    const painel = ugrDe(ies(1500, 0.6, 0.6));
    const pequena = ugrDe(ies(1500, -0.1, -0.1));
    const forte = ugrDe(ies(4000, 0.6, 0.6));
    expect(painel.max).toBeGreaterThan(5);
    expect(painel.max).toBeLessThan(30);
    expect(pequena.max!).toBeGreaterThan(painel.max! + 3);
    expect(forte.max!).toBeGreaterThan(painel.max!);
    expect(painel.estimado).toBe(false);
  });

  it("luminária atrás do observador não ofusca", () => {
    const fot = ies(3000, 0.6, 0.6);
    const f: FonteLuz[] = [
      { id: -1, p: [4, 0.2, 2.75], eixo: [1, 0], fot, storey: null },
    ];
    const r = calcularRadiosidade(sala, f, LUMINOTECNICA_PADRAO, 0, [], {
      maxPatches: 200,
    });
    const u = calcularUgr(r, f, LUMINOTECNICA_PADRAO);
    // O observador da parede de baixo olha para +y e a luminária está atrás dele.
    const baixo = u.observadores.find((o) => o.d[1] === 1 && o.p[1] < 1);
    expect(baixo).toBeUndefined();
  });
});
