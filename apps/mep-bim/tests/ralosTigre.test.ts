import { describe, expect, it } from "vitest";
import {
  cachedHidrMesh,
  HIDR_PARAM,
  migrarParamsHidr,
  TIGRE_PARAM,
} from "../src/core/hidr/catalogo";
import { COMPONENT_BY_ID } from "../src/core/library";

const ID = "caixa-sifonada-tigre";
const opcoes = (nome: string) =>
  COMPONENT_BY_ID[ID].params.find((p) => p.name === nome)?.options ?? [];

describe("ralos e caixas sifonadas Tigre: linha completa", () => {
  it("todos os corpos e grelhas/tampas do site", () => {
    const corpos = opcoes(HIDR_PARAM.modelo);
    expect(corpos).toHaveLength(15);
    expect(corpos.some((c) => String(c).includes("250×172×50"))).toBe(true);
    expect(corpos.some((c) => String(c).includes("Girafácil DN 150"))).toBe(
      true,
    );
    expect(opcoes(TIGRE_PARAM.fechamento)).toHaveLength(17);
    for (const c of corpos)
      for (const f of opcoes(TIGRE_PARAM.fechamento)) {
        const m = cachedHidrMesh(ID, {
          [HIDR_PARAM.modelo]: c,
          [TIGRE_PARAM.fechamento]: f,
        });
        expect(m!.positions.length).toBeGreaterThan(0);
      }
  });

  it("DN 250 usa tampa cega mesmo pedindo grelha", () => {
    const c = opcoes(HIDR_PARAM.modelo).find((x) =>
      String(x).includes("250×172×50"),
    )!;
    const grelha = cachedHidrMesh(ID, {
      [HIDR_PARAM.modelo]: c,
      [TIGRE_PARAM.fechamento]: "Grelha quadrada inox",
    });
    const tampa = cachedHidrMesh(ID, {
      [HIDR_PARAM.modelo]: c,
      [TIGRE_PARAM.fechamento]: "Tampa cega redonda branca",
    });
    expect(grelha!.positions).toEqual(tampa!.positions);
  });

  it("projetos antigos migram para corpo + grelha", () => {
    const p = migrarParamsHidr(ID, {
      [HIDR_PARAM.modelo]: "Caixa sifonada 150×150×50 (grelha quadrada inox)",
    });
    expect(opcoes(HIDR_PARAM.modelo)).toContain(p[HIDR_PARAM.modelo]);
    expect(p[TIGRE_PARAM.fechamento]).toBe("Grelha quadrada inox");
  });

  it("prolongamento de 200 mm aumenta a altura", () => {
    const c = opcoes(HIDR_PARAM.modelo)[0];
    const ext = (pr: string) => {
      const pos = cachedHidrMesh(ID, {
        [HIDR_PARAM.modelo]: c,
        [TIGRE_PARAM.prolongamento]: pr,
      })!.positions;
      return [0, 1, 2].map((k) => {
        let lo = Infinity,
          hi = -Infinity;
        for (let i = k; i < pos.length; i += 3) {
          lo = Math.min(lo, pos[i]);
          hi = Math.max(hi, pos[i]);
        }
        return hi - lo;
      });
    };
    const sem = ext("Sem"),
      com = ext("200 mm");
    expect(Math.max(...com.map((v, k) => v - sem[k]))).toBeGreaterThanOrEqual(
      150,
    );
  });
  it("só o corpo: sem porta-grelha nem grelha (mais baixo)", () => {
    const c = opcoes(HIDR_PARAM.modelo)[0];
    const alt = (f?: string) => {
      const pos = cachedHidrMesh(ID, {
        [HIDR_PARAM.modelo]: c,
        ...(f ? { [TIGRE_PARAM.fechamento]: f } : {}),
      })!.positions;
      let lo = Infinity,
        hi = -Infinity;
      for (let i = 1; i < pos.length; i += 3) {
        lo = Math.min(lo, pos[i]);
        hi = Math.max(hi, pos[i]);
      }
      return hi - lo;
    };
    expect(alt() - alt("Sem grelha (só o corpo)")).toBeGreaterThan(25);
  });
});
