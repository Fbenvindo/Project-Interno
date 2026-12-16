import { describe, expect, it } from "vitest";
import {
  draftPrims,
  refsFromFile,
  refsToFile,
  syncRiserTags,
  type DraftEntity,
} from "../src/core/draft";
import { newGuid } from "../src/core/points";
import type { P2 } from "../src/core/plan/section";
import {
  riserAt,
  riserDirection,
  riserTagGeometry,
  riserTagRadiusMm,
} from "../src/core/riserTag";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const plan = (v: Vec3): P2 => [v[0], -v[2]];
const pipe = (vertices: Vec3[], tag = "AF1"): Run => {
  const t = RUN_TYPE_BY_ID["agua-fria"];
  return {
    id: newRunId(),
    guid: newGuid(),
    typeId: t.id,
    tag,
    size: { label: "50", width: 50, height: 50 },
    system: "",
    slope: 0,
    vertices,
    params: {},
  };
};
const band: [number, number] = [3, 6]; // pavimento entre as cotas 3 e 6 da cena

describe("TAG de prumada", () => {
  it("sentido: passa, desce, sobe (e pelo trecho horizontal dentro do pavimento)", () => {
    const pass = pipe([
      [1, 0, 1],
      [1, 9, 1],
    ]);
    const down = pipe([
      [1, 0, 1],
      [1, 4, 1],
      [3, 4, 1],
    ]);
    const up = pipe([
      [3, 4, 1],
      [1, 4, 1],
      [1, 9, 1],
    ]);
    const local = pipe([
      [3, 3.2, 1],
      [1, 3.2, 1],
      [1, 5.5, 1],
    ]);
    expect(riserDirection(pass, 0, band)).toBe("passagem");
    expect(riserDirection(down, 0, band)).toBe("descida");
    expect(riserDirection(up, 1, band)).toBe("subida");
    expect(riserDirection(local, 1, band)).toBe("subida");
    // Clique perto da prumada encontra o segmento vertical.
    expect(riserAt([up], [1.1, -1], band, plan)).toMatchObject({
      run: up.id,
      index: 1,
    });
    expect(riserAt([up], [2.5, -1], band, plan)).toBeNull();
  });

  it("círculo com nome em cima e diâmetro embaixo, cabendo 4 caracteres", () => {
    const e = {
      p: [0, 0] as P2,
      at: [1, 1] as P2,
      name: "AF12",
      diam: "Ø100",
      dir: "subida" as const,
    };
    const g = riserTagGeometry(e, 50);
    const m = 0.05;
    expect(g.r).toBeCloseTo(riserTagRadiusMm("AF12", "Ø100") * m, 9);
    // Texto de 4 caracteres cabe na corda do círculo na altura do topo do texto.
    const w = 4 * 2.5 * 0.66 * m;
    const top = (0.6 + 2.5) * m;
    expect(Math.hypot(w / 2, top)).toBeLessThan(g.r);
    expect(g.nameAt[1]).toBeGreaterThan(1);
    expect(g.diamAt[1]).toBeLessThan(1);
    expect(g.mid[0][1]).toBe(1);
  });

  it("setas: subida chega ao círculo; descida na prumada; passagem nas duas pontas", () => {
    const base = {
      p: [0, 0] as P2,
      at: [1, 1] as P2,
      name: "AF1",
      diam: "Ø50",
    };
    const tip = (dir: "subida" | "descida" | "passagem") =>
      riserTagGeometry({ ...base, dir }, 50).arrows.map((a) => a[0]);
    const g = riserTagGeometry({ ...base, dir: "subida" }, 50);
    expect(tip("subida")).toEqual([g.leader[0]]);
    expect(tip("descida")).toEqual([riserTagGeometry({ ...base, dir: "descida" }, 50).leader[1]]);
    // A chamada para na borda do símbolo da prumada (1,1 mm de papel), não no centro.
    const end = g.leader[1];
    expect(Math.hypot(end[0], end[1])).toBeCloseTo(1.1 * 0.05, 9);
    // Tubo maior que o símbolo: para na borda do tubo.
    const big = riserTagGeometry({ ...base, dir: "subida", pr: 0.1 }, 50).leader[1];
    expect(Math.hypot(big[0], big[1])).toBeCloseTo(0.1, 9);
    expect(tip("passagem")).toHaveLength(2);
    const prims = draftPrims(
      {
        id: -800002,
        storey: "T",
        kind: "tag-prumada",
        ...base,
        dir: "passagem",
        band,
      },
      50,
    );
    expect(
      prims
        .filter((p) => p.t === "text")
        .map((p) => (p as { text: string }).text),
    ).toEqual(["AF1", "Ø50"]);
    expect(prims.filter((p) => p.t === "poly" && p.fill)).toHaveLength(2);
  });

  it("acompanha o trecho (posição, nome, diâmetro, sentido) e sobrevive a salvar/reabrir", () => {
    const r = pipe([
      [1, 0, 1],
      [1, 4, 1],
      [3, 4, 1],
    ]);
    const tag: DraftEntity = {
      id: -800003,
      storey: "T",
      kind: "tag-prumada",
      p: [1, -1],
      at: [2, 0],
      name: "AF1",
      diam: "Ø50",
      dir: "descida",
      band,
      ref: { run: r.id, index: 0 },
    };
    const r2 = {
      ...r,
      tag: "AF2",
      size: { label: "75", width: 75, height: 75 },
      vertices: [
        [2, 0, 1],
        [2, 9, 1],
      ] as Vec3[],
    };
    const [t2] = syncRiserTags([tag], [r2], plan) as Extract<
      DraftEntity,
      { kind: "tag-prumada" }
    >[];
    expect(t2).toMatchObject({
      p: [2, -1],
      name: "AF2",
      diam: "Ø75",
      dir: "passagem",
      at: [2, 0],
    });
    const saved = refsToFile([t2], [], [r2]);
    const opened = refsFromFile(
      saved,
      [],
      [{ id: -77, guid: r2.guid }],
    ) as Extract<DraftEntity, { kind: "tag-prumada" }>[];
    expect(opened[0].ref?.run).toBe(-77);
    const [loose] = syncRiserTags([t2], [], plan) as Extract<
      DraftEntity,
      { kind: "tag-prumada" }
    >[];
    expect(loose.ref).toBeUndefined();
  });
});
