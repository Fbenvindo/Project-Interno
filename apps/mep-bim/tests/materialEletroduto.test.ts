import { describe, expect, it } from "vitest";
import { conduitTypeFor, nearestSize, typeAllowed } from "../src/core/conduits";
import { RUN_TYPE_BY_ID } from "../src/core/runs";

describe("material do eletroduto pela forma de instalação", () => {
  it("rígidos: PVC no entreforro; aço eletrolítico (interno) ou a fogo (externo) aparente", () => {
    expect(conduitTypeFor("entreforro")).toBe("eletroduto-pvc");
    expect(conduitTypeFor("laje-aparente")).toBe("eletroduto-aco-eletrolitico");
    expect(conduitTypeFor("alvenaria-aparente")).toBe("eletroduto-aco-eletrolitico");
    expect(conduitTypeFor("laje-aparente", true)).toBe("eletroduto-aco");
    expect(conduitTypeFor("alvenaria-aparente", true)).toBe("eletroduto-aco");
    expect(RUN_TYPE_BY_ID["eletroduto-aco"].material).toBe("Aço galvanizado a fogo");
    expect(RUN_TYPE_BY_ID["eletroduto-aco-eletrolitico"].material).toBe("Aço galvanizado eletrolítico");
  });

  it("flexíveis: amarelo na parede, laranja reforçado na laje e no piso, PEAD enterrado externo", () => {
    expect(conduitTypeFor("alvenaria")).toBe("eletroduto-flexivel");
    expect(conduitTypeFor("laje")).toBe("eletroduto-flexivel-reforcado");
    expect(conduitTypeFor("piso")).toBe("eletroduto-flexivel-reforcado");
    expect(conduitTypeFor("piso", true)).toBe("eletroduto-pead");
    expect(conduitTypeFor("canaleta")).toBeNull();
    expect(conduitTypeFor("livre")).toBeNull();
  });

  it("cada material escolhido vale para a sua forma", () => {
    for (const mode of ["entreforro", "laje-aparente", "alvenaria-aparente", "alvenaria", "laje", "piso"] as const)
      for (const ext of [false, true]) expect(typeAllowed(RUN_TYPE_BY_ID[conduitTypeFor(mode, ext)!], mode)).toBe(true);
  });

  it("troca de material mantém a bitola mais próxima", () => {
    expect(nearestSize(RUN_TYPE_BY_ID["eletroduto-aco-eletrolitico"], 25).label).toBe('3/4"');
    expect(nearestSize(RUN_TYPE_BY_ID["eletroduto-flexivel-reforcado"], 33.4).label).toBe("Ø32");
  });
});
