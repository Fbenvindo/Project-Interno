import { describe, expect, it } from "vitest";
import { analyzeFloors, floorGroups, sameFloor, setFloorGroups, storeyBase, principalOf } from "../src/core/floors";
import { storeyAt } from "../src/core/points";
import { floorSubLevels } from "../src/core/plan/levels";

describe("pavimentos agrupados", () => {
  it("tira o sufixo de nível do nome", () => {
    expect(storeyBase("TÉRREO - ACABADO")).toEqual({ base: "TÉRREO", rank: 1 });
    expect(storeyBase("Térreo Osso")).toEqual({ base: "Térreo", rank: 2 });
    expect(storeyBase("TÉRREO (FORRO)")).toEqual({ base: "TÉRREO", rank: 3 });
    expect(storeyBase("01_PAV TIPO_NÍVEL ACABADO")).toEqual({ base: "01_PAV TIPO", rank: 1 });
    expect(storeyBase("Térreo")).toEqual({ base: "Térreo", rank: 0 });
    expect(storeyBase("Piso")).toEqual({ base: "Piso", rank: 0 });
    expect(storeyBase("Cobertura")).toEqual({ base: "Cobertura", rank: 0 });
  });

  it("junta Acabado, Osso e Forro do mesmo andar", () => {
    const levels = [
      { name: "Térreo Osso", level: 0 },
      { name: "Térreo Acabado", level: 0.05 },
      { name: "Térreo forro", level: 2.7 },
      { name: "1º Pavimento Osso", level: 3 },
      { name: "1º Pavimento Acabado", level: 3.05 },
      { name: "Cobertura", level: 6 },
    ];
    const g = floorGroups(levels);
    expect(g.map((x) => x.name)).toEqual(["Térreo", "1º Pavimento", "Cobertura"]);
    expect(g[0].principal).toBe("Térreo Acabado");
    expect(g[0].members).toEqual(["Térreo Acabado", "Térreo Osso", "Térreo forro"]);
    expect(sameFloor(levels, "Térreo forro", "Térreo Osso")).toBe(true);
    expect(sameFloor(levels, "Térreo forro", "1º Pavimento Osso")).toBe(false);
    expect(principalOf(levels, "Térreo forro")).toBe("Térreo Acabado");
    expect(g[2]).toMatchObject({ name: "Cobertura", principal: "Cobertura", members: ["Cobertura"] });
  });

  it("não junta pavimentos de nomes diferentes", () => {
    const levels = [
      { name: "Térreo", level: 0 },
      { name: "Mezanino", level: 0.05 },
    ];
    expect(floorGroups(levels).length).toBe(2);
  });

  it("pontos e níveis vão para o pavimento principal do andar", () => {
    const levels = [
      { name: "TIPO (OSSO)", level: -0.3 },
      { name: "TIPO - ACABADO", level: 0 },
      { name: "TIPO FORRO", level: 2.7 },
      { name: "COBERTURA", level: 3 },
    ];
    expect(storeyAt(0.3, levels)).toBe("TIPO - ACABADO");
    expect(storeyAt(2.8, levels)).toBe("TIPO - ACABADO");
    expect(storeyAt(-0.2, levels)).toBe("TIPO - ACABADO");
    expect(storeyAt(3.1, levels)).toBe("COBERTURA");
    // Planta no piso acabado; osso e forro ficam como níveis extras.
    expect(floorSubLevels([], levels, "TIPO - ACABADO")).toEqual([0, -0.3, 2.7]);
  });

  describe("pelo conteúdo do modelo", () => {
    // Níveis como os de um modelo do Revit: o térreo tem vários níveis auxiliares.
    const levels = [
      { name: "TERRAPLANAGEM", level: -1 },
      { name: "PISO MUNDO (ACABADO)", level: -0.05 },
      { name: "TÉRREO", level: 0 },
      { name: "TÉRREO (ACADEMIA)", level: 0.15 },
      { name: "Nível 37", level: 2 },
      { name: "FORRO (ACADEMIA)", level: 3.2 },
      { name: "PAV. 01", level: 4 },
      { name: "Nível 38", level: 5.5 },
      { name: "PAV. 02", level: 7 },
      { name: "02 LAYOUT PAV. TIPO", level: 7.05 },
    ];
    const wall = (storey: string, y: number, len: number) => ({ storey, ifcType: "IFCWALL", bbox: { min: [0, y, 0], max: [len, y + 2.8, 0.15] } });
    const slab = (storey: string, y: number, a: number) => ({ storey, ifcType: "IFCSLAB", bbox: { min: [0, y - 0.12, 0], max: [a, y, 1] } });
    const elements = [
      ...Array.from({ length: 20 }, () => wall("TÉRREO", 0, 10)),
      slab("TÉRREO", 0, 300),
      ...Array.from({ length: 6 }, () => wall("TÉRREO (ACADEMIA)", 0.15, 8)),
      { storey: "FORRO (ACADEMIA)", ifcType: "IFCCOVERING", bbox: { min: [0, 3.2, 0], max: [10, 3.22, 10] } },
      ...Array.from({ length: 18 }, () => wall("PAV. 01", 4, 10)),
      slab("PAV. 01", 4, 300),
      ...Array.from({ length: 18 }, () => wall("PAV. 02", 7, 10)),
      { storey: "02 LAYOUT PAV. TIPO", ifcType: "IFCFURNITURE", bbox: { min: [0, 7.05, 0], max: [1, 7.8, 1] } },
    ];

    it("forros, níveis de referência e de acabamento entram no pavimento de baixo", () => {
      const g = analyzeFloors(levels, elements);
      expect(g.map((x) => x.name)).toEqual(["TÉRREO", "PAV. 01", "PAV. 02"]);
      expect(g[0].principal).toBe("TÉRREO");
      expect(new Set(g[0].members)).toEqual(new Set(["TÉRREO", "TERRAPLANAGEM", "PISO MUNDO (ACABADO)", "TÉRREO (ACADEMIA)", "Nível 37", "FORRO (ACADEMIA)"]));
      expect(g[1].members).toEqual(["PAV. 01", "Nível 38"]);
      expect(g[2].members).toEqual(["PAV. 02", "02 LAYOUT PAV. TIPO"]);
    });

    it("o usuário pode tirar um nível do pavimento ou mudá-lo de pavimento", () => {
      const g = analyzeFloors(levels, elements, { "Nível 37": "", "Nível 38": "PAV. 02" });
      expect(g.map((x) => x.principal)).toEqual(["TÉRREO", "Nível 37", "PAV. 01", "PAV. 02"]);
      expect(g[3].members).toContain("Nível 38");
      // Vale em todo o app depois de registrado.
      setFloorGroups(levels, g);
      expect(sameFloor(levels, "Nível 38", "PAV. 02")).toBe(true);
      expect(principalOf(levels, "FORRO (ACADEMIA)")).toBe("TÉRREO");
      expect(floorGroups(levels)).toBe(g);
    });
  });
});
