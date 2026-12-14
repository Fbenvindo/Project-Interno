import { describe, expect, it } from "vitest";
import type { LegendItem, PlanDrawing } from "../src/core/plan/drawing";
import { renderSheet, wrapLegendLabel } from "../src/core/plan/sheet";

/** Montagem alta (3 caixas empilhadas, ~12 mm) como as da elétrica. */
const tall = (i: number): LegendItem => ({
  key: "k" + i,
  label: `2× Tomada 2P+T 10 A (h = 300 mm) — Caixa 4×2 embutida + Interruptor paralelo (three-way) (h = 1100 mm) — Caixa 4×2 embutida ${i}`,
  color: "#c05000",
  prims: [
    { t: "circle", c: [0, 5], r: 1.2 },
    {
      t: "poly",
      pts: [
        [-1.4, -6],
        [1.4, -6],
        [0, 3],
      ],
      closed: true,
    },
  ],
});

describe("legenda da folha", () => {
  it("quebra a descrição longa em linhas que cabem na coluna", () => {
    const lines = wrapLegendLabel(tall(1).label, 68);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= Math.floor(68 / (2.6 * 0.56)))).toBe(
      true,
    );
    expect(lines.join(" ")).toBe(tall(1).label);
    expect(wrapLegendLabel("Tomada de piso", 68)).toEqual(["Tomada de piso"]);
  });

  it("itens altos não se sobrepõem", () => {
    const drawing: PlanDrawing = {
      prims: [],
      bounds: null,
      legend: [1, 2, 3, 4, 5, 6].map(tall),
      scale: 50,
      storey: "Térreo",
      cutHeight: 1.2,
    };
    const svg = renderSheet(drawing, "A1", {
      project: "",
      drawing: "",
      date: "",
      author: "",
    } as never).svg;
    // Cada símbolo vai num grupo transladado para o centro da sua linha.
    const ys = [
      ...svg.matchAll(
        /<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/g,
      ),
    ].map((m) => [Number(m[2]), Number(m[3])]);
    expect(ys).toHaveLength(6);
    for (let i = 1; i < ys.length; i++)
      expect(ys[i][0] - ys[i - 1][0]).toBeGreaterThanOrEqual(
        12 * ys[i][1] + 1.5 - 1e-6,
      );
  });
});

describe("legenda em seções", () => {
  it("separa pontos e infraestrutura, com título quando há as duas", () => {
    const infra: LegendItem = {
      key: "eld",
      group: "infra",
      label: "Eletroduto PVC rígido — embutido na laje",
      color: "#c05000",
      prims: [{ t: "line", a: [-4, 0], b: [4, 0] }],
    };
    const d: PlanDrawing = {
      prims: [],
      bounds: null,
      legend: [infra, tall(1)],
      scale: 50,
      storey: "Térreo",
      cutHeight: 1.2,
    };
    const svg = renderSheet(d, "A1", {
      project: "",
      drawing: "",
      date: "",
      author: "",
    } as never).svg;
    expect(svg.indexOf(">PONTOS<")).toBeGreaterThan(0);
    expect(svg.indexOf(">INFRAESTRUTURA<")).toBeGreaterThan(
      svg.indexOf(">PONTOS<"),
    );
    expect(svg.indexOf("Eletroduto PVC")).toBeGreaterThan(
      svg.indexOf(">INFRAESTRUTURA<"),
    );
    // Só pontos: sem títulos de seção
    expect(
      renderSheet({ ...d, legend: [tall(1)] }, "A1", {
        project: "",
        drawing: "",
        date: "",
        author: "",
      } as never).svg,
    ).not.toContain(">PONTOS<");
  });
});
