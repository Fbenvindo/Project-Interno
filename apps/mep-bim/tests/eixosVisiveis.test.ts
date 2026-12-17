import { describe, expect, it } from "vitest";
import { gridTags, visibleGrids, type GridAxis } from "../src/core/grids";

const levels = [
  { name: "Térreo", level: 0 },
  { name: "Pav 1", level: 3 },
  { name: "Pav 2", level: 6 },
];
const ax = (
  grid: string,
  tag: string,
  storey: string | null,
  a: [number, number],
  b: [number, number],
): GridAxis => ({ key: `${grid}|${tag}`, tag, a, b, storey });

describe("eixos visíveis", () => {
  const axes = [
    ax("g0", "A", "Térreo", [0, 0], [10, 0]),
    ax("g0", "1", "Térreo", [0, 0], [0, 10]),
    ax("g1", "A", "Pav 1", [0, 0], [10, 0]),
    ax("g1", "1", "Pav 1", [0, 10], [0, 0]),
    // Eixo fora do lugar, só no IfcGrid do Pav 1.
    ax("g1", "B105", "Pav 1", [-60, 5], [55, 5]),
  ];

  it("planta: só os eixos do IfcGrid do pavimento", () => {
    expect(
      visibleGrids(axes, { storey: "Térreo", levels }).map((g) => g.tag),
    ).toEqual(["A", "1"]);
    expect(
      visibleGrids(axes, { storey: "Pav 1", levels }).map((g) => g.tag),
    ).toEqual(["A", "1", "B105"]);
  });

  it("pavimento sem IfcGrid: os do pavimento abaixo mais próximo", () => {
    expect(
      visibleGrids(axes, { storey: "Pav 2", levels }).map((g) => g.tag),
    ).toEqual(["A", "1", "B105"]);
  });

  it("sem pavimento (cortes): todos, sem repetir o mesmo eixo, e sem os ocultos pelo nome", () => {
    expect(visibleGrids(axes).map((g) => g.tag)).toEqual(["A", "1", "B105"]);
    expect(
      visibleGrids(axes, { hidden: [undefined, ["B105"]] }).map((g) => g.tag),
    ).toEqual(["A", "1"]);
    expect(
      visibleGrids(axes, { storey: "Pav 1", levels, hidden: [["B105"]] }).map(
        (g) => g.tag,
      ),
    ).toEqual(["A", "1"]);
  });

  it("nomes para o editor de visibilidade", () => {
    expect(gridTags(axes)).toEqual(["1", "A", "B105"]);
  });
});
