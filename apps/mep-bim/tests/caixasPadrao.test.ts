import { describe, expect, it } from "vitest";
import { boxSpec, FLOOR_BOXES, STEEL_BOXES, WALL_BOXES, type BoxConduit } from "../src/core/conduits";
import { RUN_TYPE_BY_ID } from "../src/core/runs";

const c = (typeId: string, label: string, n = 1): BoxConduit[] => {
  const type = RUN_TYPE_BY_ID[typeId];
  const size = type.sizes.find((s) => s.label === label)!;
  return Array.from({ length: n }, () => ({ size, type }));
};

describe("caixas de passagem padronizadas", () => {
  it("aço aparente: tabela 20×20×10 a 100×100×20 cm, acabamento como o eletroduto", () => {
    const interna = boxSpec(c("eletroduto-aco-eletrolitico", '2"', 2), { mode: "alvenaria-aparente" });
    expect(interna.kind).toBe("metalica");
    expect(STEEL_BOXES.map((b) => b.join())).toContain(interna.dims.join());
    expect(interna.finish).toBe("eletrolitico");
    expect(interna.label).toContain("eletrolítica");
    const externa = boxSpec(c("eletroduto-aco", '2"', 2), { mode: "laje-aparente", external: true });
    expect(externa.finish).toBe("fogo");
    const muitos = boxSpec(c("eletroduto-aco", '4"', 12), { mode: "alvenaria-aparente" });
    expect(muitos.warning).toMatch(/caixa especial/);
  });

  it("piso: menor caixa da tabela que cabe os tubos e chega abaixo deles; tampa por jardim ou rua", () => {
    const jardim = boxSpec(c("eletroduto-pead", "Ø63", 2), { mode: "piso", external: true });
    expect(FLOOR_BOXES.some((b) => b.side === jardim.dims[0] && b.depth === jardim.dims[2])).toBe(true);
    // recobrimento externo 600 + 2 × Ø63: 80×80×80
    expect(jardim.dims).toEqual([800, 800, 800]);
    expect(jardim.lid).toBe("concreto");
    const rua = boxSpec(c("eletroduto-pead", "Ø63", 2), { mode: "piso", external: true, lid: "rua" });
    expect(rua.lid).toBe("ferro-fundido");
    expect(rua.label).toContain("ferro fundido Ø80 cm");
    // Até 60 cm o tampão de Ø80 não cabe: concreto mesmo em rua.
    expect(boxSpec(c("eletroduto-pvc", "Ø40", 1), { mode: "piso", lid: "rua" }).lid).toBe("concreto");
  });

  it("embutida na parede: 4×4\" de PVC; acima, chapa de aço da tabela (60×60 só com 10 e 12 cm)", () => {
    expect(boxSpec(c("eletroduto-flexivel", "Ø25", 1), { mode: "alvenaria" }).kind).toBe("pvc-embutir");
    const b = boxSpec(c("eletroduto-flexivel", "Ø32", 4), { mode: "alvenaria" });
    expect(b.kind).toBe("embutir-parede");
    expect(WALL_BOXES.map((w) => w.join())).toContain([b.dims[0], b.dims[2]].join());
    expect(WALL_BOXES.filter(([s]) => s === 600).map(([, d]) => d)).toEqual([100, 120]);
  });
});
