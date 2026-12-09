import { describe, expect, it } from "vitest";
import { syncDims, type DraftEntity } from "../src/core/draft";

type V = [number, number, number];
const plan = (v: V): [number, number] => [v[0], -v[2]];
const cota = (refs?: Extract<DraftEntity, { kind: "cota" }>["refs"]): DraftEntity => ({ id: -800_001, storey: "T", kind: "cota", mode: "horizontal", a: [0.95, 2], b: [3, 2], at: [2, 3], refs });

describe("cotas presas a pontos", () => {
  it("a ponta acompanha a caixa movida; a outra fica", () => {
    const before = [{ id: 1, position: [1, 0, -2] as V }];
    const after = [{ id: 1, position: [1.5, 0, -2] as V }];
    const [d] = syncDims([cota([{ point: 1, off: [-0.05, 0] }, null])], before, after, plan);
    expect(d.kind === "cota" && d.a).toEqual([1.45, 2]);
    expect(d.kind === "cota" && d.b).toEqual([3, 2]);
    // Linha de cota anda a metade (média das pontas).
    expect(d.kind === "cota" && d.at[0]).toBeCloseTo(2.25);
  });

  it("sem movimento ou sem referência, nada muda (mesma lista)", () => {
    const pts = [{ id: 1, position: [1, 0, -2] as V }];
    const list = [cota()];
    expect(syncDims(list, pts, [...pts], plan)).toBe(list);
  });

  it("ponto apagado: a ponta solta e fica onde estava", () => {
    const [d] = syncDims([cota([{ point: 1, off: [0, 0] }, null])], [{ id: 1, position: [1, 0, -2] as V }], [], plan);
    expect(d.kind === "cota" && d.refs).toBeUndefined();
    expect(d.kind === "cota" && d.a).toEqual([0.95, 2]);
  });
});
