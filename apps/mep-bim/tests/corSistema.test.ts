import { describe, expect, it } from "vitest";
import { runColor, runSystemColor } from "../src/core/plan/systemColor";
import { PRINT_COLOR } from "../src/core/plan/drawing";

describe("cor dos trechos por sistema", () => {
  it("elétrica: alimentadores numa cor, iluminação e tomadas em outra", () => {
    const feeder = runColor({
      typeId: "eletroduto-pvc",
      system: "Alimentador QGBT",
    });
    const tug = runColor({ typeId: "eletroduto-pvc", system: "Tomadas" });
    const lum = runColor({ typeId: "eletroduto-pvc", system: "Iluminação" });
    expect(feeder).not.toBe(tug);
    expect(tug).toBe(lum);
    expect(tug).toBe(PRINT_COLOR.eletrica);
    // Sem sistema no trecho: o do tipo (eletrocalha = distribuição).
    expect(runSystemColor({ typeId: "eletrocalha", system: "" })?.label).toBe(
      "Alimentadores",
    );
  });

  it("hidráulica: água fria, água quente, esgoto, pluvial e ventilação em cores diferentes", () => {
    const cores = [
      "agua-fria",
      "agua-quente",
      "esgoto",
      "pluvial",
      "ventilacao",
    ].map((typeId) => runColor({ typeId, system: "" }));
    expect(new Set(cores).size).toBe(5);
    expect(runColor({ typeId: "agua-fria-pex", system: "" })).toBe(
      runColor({ typeId: "agua-fria", system: "" }),
    );
  });

  it("sistema desconhecido: cor da disciplina", () => {
    expect(runColor({ typeId: "gas-cobre", system: "Gás" })).toBe(
      PRINT_COLOR.gas,
    );
  });
});
