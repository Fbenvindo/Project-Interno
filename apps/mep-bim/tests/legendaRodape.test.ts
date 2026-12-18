import { describe, expect, it } from "vitest";
import { renderSheetViews } from "../src/core/plan/sheet";
import type { LegendItem, PlanDrawing } from "../src/core/plan/drawing";

const items: LegendItem[] = Array.from({ length: 12 }, (_, i) => ({
  key: `k${i}`,
  label: `Item de legenda ${i}`,
  color: "#c2410c",
  prims: [{ t: "circle", c: [0, 0], r: 1.5 }],
}));
const drawing: PlanDrawing = {
  prims: [],
  bounds: { min: [0, 0], max: [5, 5] },
  legend: items,
  scale: 50,
  storey: "Térreo",
  cutHeight: 1.2,
};
const info = { projeto: "P", conteudo: "C", folha: "01" } as never;
const render = (o: {
  legendCols?: number;
  legendAlign?: "esquerda" | "direita";
}) =>
  renderSheetViews([{ id: "v", title: "V", drawing }], "A1", info, null, null, {
    legend: "rodape",
    ...o,
  }).svg;
/** Posições x dos textos dos itens (uma por coluna). */
const columnsX = (svg: string) =>
  [
    ...new Set(
      [...svg.matchAll(/<text x="([\d.]+)"[^>]*>Item de legenda/g)].map((m) =>
        Math.round(Number(m[1])),
      ),
    ),
  ].sort((a, b) => a - b);

describe("legenda na faixa do rodapé", () => {
  it("número de colunas escolhido, com os itens repartidos e o texto no mesmo tamanho", () => {
    const one = render({ legendCols: 1 });
    const two = render({ legendCols: 2 });
    expect(columnsX(two)).toHaveLength(2);
    expect(columnsX(two)[0]).toBe(columnsX(one)[0]);
    const size = (svg: string) =>
      [...svg.matchAll(/font-size="([\d.]+)"[^>]*>Item de legenda/g)].map(
        (m) => m[1],
      );
    expect(new Set(size(two))).toEqual(new Set(size(one)));
    expect((two.match(/Item de legenda/g) ?? []).length).toBe(12);
  });

  it("alinhada à direita, junto ao carimbo", () => {
    const left = columnsX(render({ legendCols: 2 }));
    const right = columnsX(render({ legendCols: 2, legendAlign: "direita" }));
    expect(right[0]).toBeGreaterThan(left[0] + 200);
    expect(right[1] - right[0]).toBe(left[1] - left[0]);
  });
});
