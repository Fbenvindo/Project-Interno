import { describe, expect, it } from "vitest";
import {
  cachedHidrMesh,
  hidrSize,
  pontosAtivos,
  PARAM_AQ,
} from "../src/core/hidr/catalogo";
import { COMPONENT_BY_ID } from "../src/core/library";
import { RIBBON } from "../src/renderer/src/shell/ribbonConfig";

const tipos = (id: string, aq?: string) =>
  pontosAtivos(id, aq ? { [PARAM_AQ]: aq } : {})!
    .map((q) => q.tipo)
    .sort();

describe("menu Pontos da hidráulica: só os pontos, sem a peça", () => {
  it("cada peça tem a família só com os pontos", () => {
    const g = RIBBON.hidraulica.find((x) => x.label === "Pontos")!;
    const ids = g.buttons.map(
      (b) => (b.tool as { componentId?: string } | undefined)?.componentId,
    );
    expect(ids).toContain("pontos-lavatorio-suspenso");
    expect(ids).not.toContain("lavatorio"); // a louça genérica saiu do menu
    for (const id of ids) expect(COMPONENT_BY_ID[id!]).toBeTruthy();
  });

  it("água quente só onde se aplica, e opcional", () => {
    expect(tipos("pontos-lavatorio-suspenso")).toEqual(["AF", "AQ", "ES"]);
    expect(tipos("pontos-lavatorio-suspenso", "Não")).toEqual(["AF", "ES"]);
    expect(tipos("pontos-pia-cozinha-bancada")).toEqual(["AF", "ES"]);
    expect(tipos("pontos-pia-cozinha-bancada", "Sim")).toEqual([
      "AF",
      "AQ",
      "ES",
    ]);
    expect(tipos("pontos-bacia-caixa-acoplada", "Sim")).toEqual(["AF", "ES"]); // bacia: sem AQ
    expect(
      COMPONENT_BY_ID["pontos-bacia-caixa-acoplada"].params.some(
        (p) => p.name === PARAM_AQ,
      ),
    ).toBe(false);
  });

  it("o 3D tem só os tocos (bem menor que a peça) e a caixa não muda ao tirar a água quente", () => {
    const so = cachedHidrMesh("pontos-lavatorio-suspenso")!;
    const peca = cachedHidrMesh("peca-lavatorio-suspenso")!;
    expect(so.positions.length).toBeLessThan(peca.positions.length / 3);
    expect(
      hidrSize("pontos-pia-cozinha-bancada", { [PARAM_AQ]: "Não" }),
    ).toEqual(hidrSize("pontos-pia-cozinha-bancada", { [PARAM_AQ]: "Sim" }));
  });
});
