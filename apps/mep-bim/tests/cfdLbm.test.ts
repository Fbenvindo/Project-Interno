import { describe, expect, it } from "vitest";
import { dominioLbm, LbmCfd } from "../src/core/cfd/lbm";
import { montarCaso } from "../src/core/cfd/openfoam";
import { corte, indicadores } from "../src/core/cfd/resultado";
import { entradaExemplo } from "./cfdExemplo";

describe("pré-cálculo LBM", () => {
  it("voxeliza o ambiente e dá faces a todas as entradas e saídas", () => {
    const { caso } = montarCaso(entradaExemplo());
    const d = dominioLbm(caso, 0.2);
    expect(d.avisos).toEqual([]);
    // Sala 6 × 5 × 2,8 m menos a mesa e o gabinete do hi-wall.
    const vol = d.N * 0.2 ** 3;
    expect(vol).toBeGreaterThan(75);
    expect(vol).toBeLessThan(86);
    const por = new Map(d.contornos.map((k) => [k.patch.nome, k]));
    for (const nome of [
      "insuflamento_1a",
      "insuflamento_1d",
      "retorno_2",
      "insuflamento_3",
      "retorno_3",
    ])
      expect(por.get(nome)!.faces).toBeGreaterThan(0);
    expect(por.get("janela_1_S")!.faces * 0.04).toBeGreaterThan(2);
    expect(por.get("piso_solo")!.faces * 0.04).toBeCloseTo(30, -1);
  });

  it("simula jatos frios saindo do difusor e do hi-wall, estável", () => {
    const { caso } = montarCaso(entradaExemplo(), { pessoas: 2 });
    const s = new LbmCfd(caso, { h: 0.25, tempo: 12 });
    while (s.avancar(200));
    const c = s.campo();
    expect(c.fonte).toBe("lbm");
    const ind = indicadores(c);
    expect(Number.isFinite(ind.vMedia)).toBe(true);
    expect(ind.vMax).toBeGreaterThan(0.3);
    expect(ind.vMax).toBeLessThan(4);
    // Ar mais frio que o inicial perto dos insuflamentos, e nada abaixo do insuflamento.
    expect(ind.tMin).toBeLessThan(23.5);
    const h = corte(c, "z", 2.6, "temp");
    expect(Math.min(...h.celulas.map((k) => k.v))).toBeGreaterThanOrEqual(13.9);
    expect(s.progresso().t).toBeCloseTo(12, 0);
  });
});
