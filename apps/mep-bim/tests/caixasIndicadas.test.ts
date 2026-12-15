import { describe, expect, it } from "vitest";
import { pendingPullBoxes, pullBoxes } from "../src/core/conduits";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { deserializeProject, serializeProject } from "../src/core/project";
import {
  distanceAlongRun,
  newRunId,
  pointAlongRun,
  RUN_TYPE_BY_ID,
  type Run,
} from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const conduit = (vertices: Vec3[], boxesAt?: number[]): Run => {
  const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
  return {
    id: newRunId(),
    guid: newGuid(),
    typeId: t.id,
    tag: "ELD-1",
    size: t.sizes.find((s) => s.label === t.defaultSize)!,
    system: "",
    slope: 0,
    vertices,
    params: {},
    install: { mode: "laje-aparente" },
    ...(boxesAt ? { boxesAt } : {}),
  };
};

describe("caixas de passagem indicadas pelo usuário", () => {
  it("passou de 15 m: não cria a caixa sozinha, pede o local", () => {
    const r = conduit([
      [0, 3, 0],
      [20, 3, 0],
    ]);
    const boxes = pullBoxes([r], []);
    expect(
      boxes.every(
        (b) =>
          !b.reasons.includes("comprimento") && !b.reasons.includes("curvas"),
      ),
    ).toBe(true);
    const pend = pendingPullBoxes([r], []);
    expect(pend).toHaveLength(1);
    expect(pend[0].reason).toBe("comprimento");
    expect(pend[0].position[0]).toBeCloseTo(15, 6);
  });

  it("a caixa no local indicado entra no cálculo e zera a contagem", () => {
    const r = conduit(
      [
        [0, 3, 0],
        [20, 3, 0],
      ],
      [10],
    );
    const boxes = pullBoxes([r], []);
    const ind = boxes.find((b) => b.reasons.includes("indicada"))!;
    expect(ind.position[0]).toBeCloseTo(10, 6);
    expect(pendingPullBoxes([r], [])).toEqual([]);
  });

  it("mais de 2 curvas: pede a caixa; indicada no vértice, absorve a curva", () => {
    const v: Vec3[] = [
      [0, 3, 0],
      [2, 3, 0],
      [2, 3, 2],
      [4, 3, 2],
      [4, 3, 4],
    ];
    expect(pendingPullBoxes([conduit(v)], [])[0].reason).toBe("curvas");
    const d = distanceAlongRun({ vertices: v }, [2, 3, 2]);
    expect(d).toBeCloseTo(4, 9);
    expect(pendingPullBoxes([conduit(v, [d])], [])).toEqual([]);
  });

  it("ponto ao longo do trecho e de volta", () => {
    const v: Vec3[] = [
      [0, 3, 0],
      [3, 3, 0],
      [3, 3, 4],
    ];
    const { point, dir } = pointAlongRun({ vertices: v }, 5);
    expect(point).toEqual([3, 3, 2]);
    expect(dir).toEqual([0, 0, 1]);
    expect(distanceAlongRun({ vertices: v }, [3.2, 3, 2])).toBeCloseTo(5, 9);
  });

  it("grava e lê os locais indicados no arquivo do projeto", () => {
    const cs = new CoordinateSystem();
    const r = conduit(
      [
        [0, 3, 0],
        [20, 3, 0],
      ],
      [7.5, 15],
    );
    const json = JSON.parse(
      JSON.stringify(
        serializeProject(
          { points: [], runs: [r], circuits: [] } as never,
          cs,
          "m.ifc",
        ),
      ),
    );
    expect(deserializeProject(json, cs).runs[0].boxesAt).toEqual([7.5, 15]);
  });
});
