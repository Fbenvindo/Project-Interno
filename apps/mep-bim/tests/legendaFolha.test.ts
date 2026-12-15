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

describe("legenda de eletrocalha e perfilado", () => {
  it("entram na infraestrutura com contorno, linha de centro e as dimensões usadas", async () => {
    const { buildPlan } = await import("../src/core/plan/build");
    const { CoordinateSystem } = await import("../src/core/math");
    const { DISCIPLINES } = await import("../src/core/disciplines");
    const { RUN_TYPE_BY_ID } = await import("../src/core/runs");
    const run = (id: number, typeId: string, size: string, z: number) => ({
      id,
      guid: "r" + id,
      typeId,
      tag: "E" + id,
      size: RUN_TYPE_BY_ID[typeId].sizes.find((s) => s.label === size)!,
      system: RUN_TYPE_BY_ID[typeId].system,
      slope: 0,
      params: {},
      vertices: [
        [0, 2.8, z],
        [3, 2.8, z],
      ] as [number, number, number][],
    });
    const d = buildPlan({
      elements: [],
      meshes: new Map(),
      cs: new CoordinateSystem(),
      storeyLevels: [{ name: "T", level: 0 }],
      storey: "T",
      cutHeight: 1.2,
      points: [],
      runs: [
        run(1, "eletrocalha", "200x100", 1),
        run(2, "eletrocalha", "100x50", 2),
        run(3, "perfilado", "38x38", 3),
      ],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: true, circuits: true, power: true, sizes: true },
    });
    const calha = d.legend.find((l) => l.label.startsWith("Eletrocalha"))!;
    const perf = d.legend.find((l) => l.label.startsWith("Perfilado"))!;
    expect(calha.group).toBe("infra");
    expect(calha.label).toBe("Eletrocalha perfurada 100x50, 200x100 mm — Alimentadores");
    expect(perf.label).toContain("38x38 mm");
    expect(calha.prims.length).toBeGreaterThan(1); // contorno + linha de centro
    // Eletrocalha com fundo a 50% (planta e legenda); perfilado só o contorno.
    expect(calha.prims.some((p) => p.t === "poly" && p.opacity === 0.5)).toBe(
      true,
    );
    expect(perf.prims.some((p) => p.t === "poly" && p.opacity != null)).toBe(
      false,
    );
    const fills = d.prims.filter(
      (p) => p.t === "poly" && p.fill && p.opacity === 0.5,
    );
    expect(fills.length).toBe(2); // as duas eletrocalhas (separadas), nenhum perfilado
    const { exportDxf } = await import("../src/core/plan/dxf");
    const dxf = exportDxf(d);
    expect(
      (typeof dxf === "string"
        ? dxf
        : new TextDecoder().decode(dxf as Uint8Array)
      ).includes("\nSOLID\n"),
    ).toBe(false);
  });
});
