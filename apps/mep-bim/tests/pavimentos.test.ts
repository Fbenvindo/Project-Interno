import { describe, expect, it } from "vitest";
import { floorGroups, sameFloor, storeyBase, principalOf } from "../src/core/floors";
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
});
