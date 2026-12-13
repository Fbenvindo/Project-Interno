import { describe, expect, it } from "vitest";
import { cachedHidrMesh, hidrSize } from "../src/core/hidr/catalogo";
import { BOMBA_FAMILIES, BOMBA_PARAM, vaBomba } from "../src/core/hidr/bombasCatalogo";
import { isCircuitable, pointPowerVA } from "../src/core/circuits";
import { COMPONENT_BY_ID, withLinked } from "../src/core/library";
import { defaultParams, type PlacedPoint } from "../src/core/points";

const ids = BOMBA_FAMILIES.map((f) => f.id);

describe("bombas na biblioteca", () => {
  it("todas as famílias viram componentes IFCPUMP circuitáveis", () => {
    for (const id of ids) {
      const d = COMPONENT_BY_ID[id];
      expect(d, id).toBeDefined();
      expect(d.ifcType).toBe("IFCPUMP");
      expect(d.symbolOf).toBe("bomba");
      expect(d.params.some((p) => p.name === "Circuito")).toBe(true);
    }
    expect(COMPONENT_BY_ID["bomba-incendio-conjunto"].discipline).toBe("incendio");
    expect(COMPONENT_BY_ID["bomba-cr-grundfos"].discipline).toBe("hidraulica");
  });

  it("cada modelo gera malha finita e tamanho positivo", () => {
    for (const f of BOMBA_FAMILIES) {
      const modelos = f.params.find((p) => p.name === BOMBA_PARAM.modelo)!.options!;
      for (const mo of modelos) {
        const p = { [BOMBA_PARAM.modelo]: mo };
        const m = cachedHidrMesh(f.id, p)!;
        expect(m.positions.length, `${f.id} ${mo}`).toBeGreaterThan(0);
        expect([...m.positions].every(Number.isFinite), `${f.id} ${mo}`).toBe(true);
        expect(hidrSize(f.id, p)!.every((x) => x > 0)).toBe(true);
      }
    }
  });

  it("a profundidade muda o desenho do poço, mas a caixa do ponto começa no piso", () => {
    const a = cachedHidrMesh("bomba-sp-grundfos", { [BOMBA_PARAM.profundidade]: "6 m" })!;
    const b = cachedHidrMesh("bomba-sp-grundfos", { [BOMBA_PARAM.profundidade]: "20 m" })!;
    const minY = (m: typeof a) => Math.min(...[...m.positions].filter((_, i) => i % 3 === 1));
    expect(minY(b)).toBeLessThan(minY(a) - 10000);
  });

  it("trocar o modelo atualiza potência, tensão, motor e corrente", () => {
    const d = COMPONENT_BY_ID["bomba-sp-grundfos"];
    const p = withLinked(d, defaultParams(d), BOMBA_PARAM.modelo, "SP 17-10 — 5.5 kW");
    expect(p[BOMBA_PARAM.motor]).toBe(5.5);
    expect(p[BOMBA_PARAM.corrente]).toBe(13);
    expect(p[BOMBA_PARAM.tensao]).toBe(380);
    expect(p[BOMBA_PARAM.potencia]).toBe(Math.round((Math.sqrt(3) * 400 * 13) / 10) * 10);
    // Opção sem vínculo: só o próprio parâmetro muda.
    const q = withLinked(d, p, BOMBA_PARAM.profundidade, "40 m");
    expect(q[BOMBA_PARAM.motor]).toBe(5.5);
  });

  it("os padrões do componente batem com o primeiro modelo", () => {
    for (const f of BOMBA_FAMILIES) {
      const d = COMPONENT_BY_ID[f.id];
      const p = defaultParams(d);
      const v = d.linked![BOMBA_PARAM.modelo][String(p[BOMBA_PARAM.modelo])];
      expect(p[BOMBA_PARAM.potencia], f.id).toBe(v[BOMBA_PARAM.potencia]);
    }
  });

  it("potência aparente: corrente do catálogo, ou kW / 0,72; sem dado = 0", () => {
    expect(vaBomba({ kw: 1.1, I: 2.5, V: 400, fases: 3, n: 4 })).toBe(Math.round((Math.sqrt(3) * 400 * 2.5 * 4) / 10) * 10);
    expect(vaBomba({ kw: 0.98, I: 4.4, V: 230, fases: 1 })).toBe(1010);
    expect(vaBomba({ kw: 1.5, V: 380, fases: 3 })).toBe(2080);
    expect(vaBomba({ kw: 0, V: 400, fases: 3, semDado: true })).toBe(0);
  });

  it("o ponto da bomba entra no circuito com a potência do modelo", () => {
    const d = COMPONENT_BY_ID["bomba-unilift-grundfos"];
    const params = withLinked(d, defaultParams(d), BOMBA_PARAM.modelo, "Unilift AP50.50.11 — 1.77 kW (P1)");
    const pt = { componentId: d.id, params } as unknown as PlacedPoint;
    expect(isCircuitable(pt)).toBe(true);
    expect(pointPowerVA(pt, 0.92)).toBe(Math.round((230 * 8.4) / 10) * 10);
  });
});
