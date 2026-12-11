import { describe, expect, it } from "vitest";
import { COMPONENT_BY_ID } from "../src/core/library";
import { pointSize } from "../src/core/points";
import { CONTAGEM, QD_ID, QD_LINHAS, QP, qdLayout, reservaNbr, syncQdCounts } from "../src/core/qdTerminal";
import { qdMesh } from "../src/core/qdTerminal3d";

const DEF = COMPONENT_BY_ID[QD_ID];
const defaults = Object.fromEntries(DEF.params.map((p) => [p.name, p.default]));
const P = (o: Record<string, string | number> = {}) => ({ ...defaults, ...o });

describe("quadro terminal", () => {
  it("reserva mínima da NBR 5410", () => {
    expect([reservaNbr(4), reservaNbr(10), reservaNbr(20), reservaNbr(40)]).toEqual([2, 3, 4, 6]);
  });

  it("contagem padrão (3F, 12×1P + 2×2P, 2 DR, DPS): 36 módulos do Simbox", () => {
    const l = qdLayout(P());
    // geral 3 + DPS 4 + DR 8 + circuitos 16 + reserva max(4, 20% de 16 = 4) = 35
    expect(l.necessarios).toBe(35);
    expect(l.tamanho).toMatchObject({ modulos: 36, w: 454, h: 436 });
    expect(l.fileiras.flat().reduce((s, i) => s + i.polos, 0)).toBe(35);
    expect(l.problemas).toEqual([]);
  });

  it("WEG QDW sobrepor e quadro monofásico pequeno", () => {
    const l = qdLayout(P({ [QP.linha]: "WEG QDW", [QP.instalacao]: "Sobrepor", Sistema: "1F-127", [QP.c1]: 4, [QP.c2]: 0, [QP.dr]: 1 }));
    // geral 2 + DPS 2 + DR 2 + 4 + reserva 2 = 12
    expect(l.necessarios).toBe(12);
    expect(l.tamanho.ref).toBe("QDW02-12-BS");
  });

  it("acima da maior caixa: problema; metálico comporta", () => {
    const big = { [QP.c1]: 60, [QP.c2]: 10, [QP.dr]: 6 };
    expect(qdLayout(P({ ...big, [QP.linha]: "Siemens SIMBOX XF" })).problemas.length).toBeGreaterThan(0);
    const m = qdLayout(P({ ...big, [QP.linha]: "Padrão SmartEasy — metálico" }));
    expect(m.problemas).toEqual([]);
    expect(m.tamanho.w).toBe(600);
  });

  it("linha sem sobrepor e geral acima do máximo", () => {
    const l = qdLayout(P({ [QP.linha]: "Siemens SIMBOX XF", [QP.instalacao]: "Sobrepor", [QP.geral]: 125 }));
    expect(l.instalacao).toBe("Embutir");
    expect(l.problemas).toHaveLength(2);
  });

  it("todas as linhas têm tamanhos e malha", () => {
    for (const x of QD_LINHAS) {
      const p = P({ [QP.linha]: x.label, [QP.portas]: "Abertas" });
      expect(qdLayout(p).tamanho.modulos).toBeGreaterThan(0);
      expect(qdMesh(p).indices.length).toBeGreaterThan(0);
    }
  });

  it("ponto: embutido mostra só o espelho; quadros antigos (só Sistema) usam a estimativa padrão", () => {
    const [w, d, h] = pointSize({ assembly: undefined, params: { Sistema: "3F-127/220" } }, DEF);
    expect([w, h]).toEqual([454, 436]);
    expect(d).toBe(18);
    expect(pointSize({ assembly: undefined, params: P({ [QP.instalacao]: "Sobrepor", [QP.linha]: "WEG QDW" }) }, DEF)[1]).toBe(97);
  });

  it("contagem pelos circuitos do projeto", () => {
    const q = { componentId: QD_ID, guid: "G", params: P({ [QP.contagem]: CONTAGEM[1] }) as Record<string, string | number> };
    const outro = { componentId: QD_ID, guid: "H", params: P() as Record<string, string | number> };
    const cs = [1, 1, 1, 2, 3].map((poles) => ({ panel: "G", poles }));
    const [a, b] = syncQdCounts([q, outro], cs);
    expect([a.params[QP.c1], a.params[QP.c2], a.params[QP.c3]]).toEqual([3, 1, 1]);
    expect(b).toBe(outro);
    const same = [a, b];
    expect(syncQdCounts(same, cs)).toBe(same);
  });
});
