import { describe, expect, it } from "vitest";
import { COMPONENTS } from "../src/core/library";
import {
  brandedParam,
  brandOf,
  brandsAmong,
  chooseAlternative,
  EMPTY_CHOICES,
  itemsOfBrand,
  optionBrand,
} from "../src/core/alternatives";
import type { ComponentDef } from "../src/core/library";

describe("fabricante do elemento", () => {
  it("reconhece o fabricante no nome da opção; genéricas ficam como Padrão", () => {
    expect(optionBrand("Daikin FTKP 9000")).toBe("Daikin");
    expect(optionBrand("Genérica 12000 BTU/h")).toBeNull();
    expect(brandOf({ brand: undefined })).toBe("Padrão");
    expect(brandOf({ brand: " Tigre " })).toBe("Tigre");
  });

  it("evaporadoras: filtra os modelos pelo fabricante", () => {
    const evap = COMPONENTS.filter((c) =>
      brandedParam(c)?.options.some((o) => optionBrand(o) === "Daikin"),
    );
    expect(evap.length).toBeGreaterThan(0);
    const c = evap[0];
    const brands = brandsAmong([c]);
    expect(brands).toContain("Daikin");
    const [daikin] = itemsOfBrand([c], "Daikin");
    expect(daikin.options!.every((o) => optionBrand(o) === "Daikin")).toBe(
      true,
    );
  });

  it("marca Padrão escolhe o elemento sem fabricante", () => {
    const a = {
      id: "a",
      group: "G",
      discipline: "eletrica",
      funcao: "x",
      brand: "Tigre",
      params: [],
    } as unknown as ComponentDef;
    const b = {
      id: "b",
      group: "G",
      discipline: "eletrica",
      funcao: "x",
      params: [],
    } as unknown as ComponentDef;
    expect(brandsAmong([a, b])).toEqual(["Padrão", "Tigre"]);
    expect(
      chooseAlternative([a, b], { ...EMPTY_CHOICES, brands: { G: "Padrão" } })
        .def.id,
    ).toBe("b");
    expect(itemsOfBrand([a, b], "Tigre").map((i) => i.def.id)).toEqual(["a"]);
  });
});
