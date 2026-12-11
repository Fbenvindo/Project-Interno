import { describe, expect, it } from "vitest";
import { COMPONENT_BY_ID } from "../src/core/library";
import { pointSize } from "../src/core/points";
import {
  formatDefinidos,
  larguraAberto,
  modulos,
  PARAM,
  parseDefinidos,
  QGBT_H,
  QGBT_ID,
  qgbtLayout,
  qgbtSaidas,
} from "../src/core/qgbt";
import { qgbtMesh } from "../src/core/qgbt3d";

const DEF = COMPONENT_BY_ID[QGBT_ID];
const defaults = Object.fromEntries(DEF.params.map((p) => [p.name, p.default]));
const P = (o: Record<string, string | number> = {}) => ({ ...defaults, ...o });

describe("QGBT modular", () => {
  it("tabelas de módulos e larguras (Siemens S8)", () => {
    expect([modulos(160, "4P"), modulos(250, "4P"), modulos(630, "4P")]).toEqual([4, 5, 6]);
    expect([modulos(160, "3P"), modulos(400, "3P")]).toEqual([3, 5]);
    expect(larguraAberto(2000, "4P")).toBe(600);
    expect(larguraAberto(3200, "4P")).toBe(800);
    expect(larguraAberto(4000, "3P")).toBe(800);
  });

  it("lista de disjuntores definidos", () => {
    expect(parseDefinidos("630; 2x400; 250 A")).toEqual([630, 400, 400, 250]);
    expect(formatDefinidos([250, 400, 400, 630])).toBe("630; 2x400; 250");
  });

  it("definidos substituem os estimados da mesma faixa; reserva sobre o total", () => {
    const s = qgbtSaidas(P({ [PARAM.s400]: 4, [PARAM.definidos]: "400; 400; 500" }));
    const n = (a: number, e: string) => s.pequenas.filter((x) => x.a === a && x.estado === e).length;
    expect(n(400, "definida")).toBe(2);
    expect(n(400, "estimada")).toBe(2);
    // 500 A cai na faixa de 630: uma das 2 estimadas de 630 é substituída.
    expect(n(630, "estimada")).toBe(1);
    const total = s.pequenas.filter((x) => x.estado !== "reserva").length;
    expect(s.pequenas.filter((x) => x.estado === "reserva").length).toBe(Math.ceil(total * 0.25));
  });

  it("estimado padrão (2000 A, forma 4b): 1 coluna de entrada + colunas de saídas de 1000 mm", () => {
    const l = qgbtLayout(P());
    expect(l.colunas[0]).toMatchObject({ tipo: "aberto", largura: 600 });
    const saidas = l.colunas.filter((c) => c.tipo === "saidas");
    expect(saidas.every((c) => c.largura === 1000 && c.ocupados! <= 36)).toBe(true);
    expect(l.largura).toBe(600 + 1000 * saidas.length);
    expect(l.contagem.estimadas).toBe(20);
    expect(l.problemas).toEqual([]);
  });

  it("ao definir os disjuntores e encerrar a estimativa o quadro diminui", () => {
    const est = qgbtLayout(P());
    const fim = qgbtLayout(
      P({ [PARAM.s160]: 0, [PARAM.s250]: 0, [PARAM.s400]: 0, [PARAM.s630]: 0, [PARAM.definidos]: "2x630; 3x400; 5x250; 6x160", [PARAM.reserva]: 15 }),
    );
    expect(fim.contagem.estimadas).toBe(0);
    expect(fim.largura).toBeLessThan(est.largura);
  });

  it("perfis de fabricante: forma não oferecida e corrente acima do máximo", () => {
    const w = qgbtLayout(P({ [PARAM.linha]: "WEG TTW01", [PARAM.forma]: "4b" }));
    expect(w.problemas.some((p) => p.includes("forma 4b"))).toBe(true);
    expect(w.colunas.some((c) => c.tipo === "cabos" && c.largura === 300)).toBe(true);
    const s = qgbtLayout(P({ [PARAM.linha]: "Schneider PrismaSeT P", [PARAM.entrada]: 5000 }));
    expect(s.problemas.some((p) => p.includes("máximo"))).toBe(true);
    expect(s.profundidade).toBe(600);
  });

  it("tamanho do ponto e malha seguem os parâmetros", () => {
    const p = { assembly: undefined, params: P({ [PARAM.gerador]: 1250 }) };
    const [w, d, h] = pointSize(p, DEF);
    expect(w).toBe(qgbtLayout(p.params).largura);
    expect(d).toBe(800);
    expect(h).toBe(QGBT_H);
    const m = qgbtMesh(p.params);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      lo = Math.min(lo, m.positions[i]);
      hi = Math.max(hi, m.positions[i]);
    }
    expect(hi - lo).toBeGreaterThanOrEqual(w);
    expect(hi - lo).toBeLessThan(w + 20);
  });
});
