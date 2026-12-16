import { describe, expect, it } from "vitest";
import {
  draftPrims,
  refsFromFile,
  refsToFile,
  syncDims,
  tagLayout,
  translateDraft,
  type DraftEntity,
} from "../src/core/draft";
import type { P2 } from "../src/core/plan/section";

const tag = (
  over: Partial<Extract<DraftEntity, { kind: "tag" }>> = {},
): Extract<DraftEntity, { kind: "tag" }> => ({
  id: -800001,
  storey: "T",
  kind: "tag",
  p: [0, 0],
  at: [2, 1],
  label: "QD-1",
  ref: { point: -5, off: [0.2, 0] },
  ...over,
});
const plan = (v: [number, number, number]): P2 => [v[0], -v[2]];

describe("TAG de equipamento", () => {
  it("texto de 2,5 mm sublinhado e chamada da ponta do lado do equipamento", () => {
    const prims = draftPrims(tag(), 50);
    const txt = prims.find((p) => p.t === "text") as {
      height: number;
      text: string;
    };
    expect(txt.text).toBe("QD-1");
    expect(txt.height).toBeCloseTo(2.5 * 0.05, 9);
    const lines = prims.filter((p) => p.t === "line") as {
      a: P2;
      b: P2;
      weight: number;
    }[];
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.weight === 0.25)).toBe(true);
    const [under, leader] = lines;
    expect(under.a[1]).toBe(under.b[1]);
    // Equipamento à esquerda do texto: a chamada sai da ponta esquerda do sublinhado.
    expect(leader.a).toEqual(under.a);
    expect(leader.b).toEqual([0, 0]);
    // Texto à esquerda do equipamento: sai da ponta direita.
    const L = tagLayout(tag({ at: [-3, 1] }), 50);
    expect(L.from).toEqual(L.underline[1]);
  });

  it("acompanha o equipamento movido e a etiqueta renomeada; equipamento apagado solta a TAG", () => {
    const before = [
      { id: -5, position: [0, 0, 0] as [number, number, number], tag: "QD-1" },
    ];
    const after = [
      {
        id: -5,
        position: [1, 0, -2] as [number, number, number],
        tag: "QDL-2",
      },
    ];
    const [moved] = syncDims([tag()], before, after, plan) as Extract<
      DraftEntity,
      { kind: "tag" }
    >[];
    expect(moved.p).toEqual([1.2, 2]);
    expect(moved.label).toBe("QDL-2");
    expect(moved.at).toEqual([2, 1]);
    const [loose] = syncDims([tag()], before, [], plan) as Extract<
      DraftEntity,
      { kind: "tag" }
    >[];
    expect(loose.ref).toBeUndefined();
  });

  it("mover a TAG presa move só o texto", () => {
    const t = translateDraft(tag(), [1, 1]) as Extract<
      DraftEntity,
      { kind: "tag" }
    >;
    expect(t.p).toEqual([0, 0]);
    expect(t.at).toEqual([3, 2]);
  });

  it("o vínculo com o equipamento sobrevive a salvar e reabrir (pelo GlobalId)", () => {
    const saved = refsToFile([tag()], [{ id: -5, guid: "G1" }]);
    const opened = refsFromFile(saved, [{ id: -42, guid: "G1" }]) as Extract<
      DraftEntity,
      { kind: "tag" }
    >[];
    expect(opened[0].ref?.point).toBe(-42);
    const orphan = refsFromFile(saved, [{ id: -42, guid: "OUTRO" }]) as Extract<
      DraftEntity,
      { kind: "tag" }
    >[];
    expect(orphan[0].ref).toBeUndefined();
  });
});
