import { describe, expect, it } from "vitest";
import {
  insertCopies,
  mirrorItems,
  splitSelection,
  toClipboard,
  type EditState,
} from "../src/core/editOps";
import {
  cloneGroupCopies,
  createGroup,
  toLocal,
  toWorld,
  EMPTY_GROUPS,
} from "../src/core/groups";
import type { P2 } from "../src/core/plan/section";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, segmentElementId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const toPlan = (v: Vec3): P2 => [v[0], -v[2]];
const planToWorld = (p: P2, y: number): Vec3 => [p[0], y, -p[1]];
const planDelta = (d: P2): Vec3 => [d[0], 0, -d[1]];

const tomada = (x: number, z: number): PlacedPoint => ({
  id: newPointId(),
  guid: newGuid(),
  componentId: "tomada-baixa",
  tag: "T1",
  position: [x, 0.3, z],
  rotation: 0,
  height: 300,
  refLevel: 0,
  storey: "Térreo",
  system: "Força",
  params: {},
});

describe("copiar e espelhar um grupo mantém o grupo", () => {
  const a = tomada(0, 0);
  const b = tomada(2, 0);
  const c = tomada(1, 1);
  const r: Run = {
    id: newRunId(),
    guid: newGuid(),
    typeId: "eletroduto-flexivel",
    tag: "ELD-1",
    size: { label: "25", width: 25, height: 25 },
    system: "",
    slope: 0,
    vertices: [a.position, [0, 2.8, 0], [2, 2.8, 0], b.position],
    params: {},
  };
  const made = createGroup(EMPTY_GROUPS, "B", [a, b, c], [r], 0)!;
  const st: EditState = { points: [a, b, c], runs: [r], drafts: [] };
  const sel = splitSelection([a.id, b.id, c.id, segmentElementId(r.id, 0)], st);
  const local = [a, b, c].map((p) => toLocal(made.instance, p.position));

  /** A nova cópia é do mesmo grupo e leva cada membro ao lugar da cópia correspondente. */
  const check = (state: EditState, guids: Map<string, string>) => {
    const g = cloneGroupCopies({ groups: made.groups, points: state.points, runs: state.runs }, [guids]).groups;
    expect(g.instances).toHaveLength(2);
    const copy = g.instances[1];
    expect(copy.typeId).toBe(made.instance.typeId);
    expect(copy.members).toEqual(
      made.instance.members.map((m) => guids.get(m)),
    );
    [a, b, c].forEach((p, i) => {
      const q = state.points.find((x) => x.guid === guids.get(p.guid))!;
      toWorld(copy, local[i]).forEach((v, k) =>
        expect(v).toBeCloseTo(q.position[k], 6),
      );
    });
    return copy;
  };

  it("copiar: a cópia vira nova cópia do grupo, deslocada", () => {
    const res = insertCopies(
      st,
      toClipboard(st, sel, [0, 0], "Térreo", 0),
      { d: [5, 3], storey: "Térreo", dy: 0 },
      planDelta,
    );
    const copy = check(res.state, res.guids);
    expect(copy.mirror).toBe(false);
    expect(copy.origin[0]).toBeCloseTo(made.instance.origin[0] + 5, 6);
  });

  it("espelhar com cópia: a cópia é espelhada e continua no grupo", () => {
    const res = mirrorItems(
      st,
      sel,
      [
        [4, 0],
        [4, 1],
      ],
      toPlan,
      planToWorld,
      { copy: true, storey: "Térreo" },
    );
    const copy = check(res.state, res.guids);
    expect(copy.mirror).toBe(true);
  });

  it("copiar só parte do grupo: a cópia fica solta", () => {
    const part = splitSelection([a.id, b.id], st);
    const res = insertCopies(
      st,
      toClipboard(st, part, [0, 0], "Térreo", 0),
      { d: [5, 3], storey: "Térreo", dy: 0 },
      planDelta,
    );
    expect(
      cloneGroupCopies(
        { groups: made.groups, points: res.state.points, runs: res.state.runs },
        [res.guids],
      ).groups,
    ).toBe(made.groups);
  });
});
