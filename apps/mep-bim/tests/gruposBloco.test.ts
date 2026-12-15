import { describe, expect, it } from "vitest";
import {
  addToGroup,
  createGroup,
  nearestCopy,
  placeCopy,
  setInsertionPoint,
  EMPTY_GROUPS,
  groupBlocks,
  syncGroupTransforms,
  toLocal,
  toWorld,
  type GroupInstance,
} from "../src/core/groups";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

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
const run = (vs: Vec3[]): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId: "eletroduto-flexivel",
  tag: "ELD-1",
  size: { label: "25", width: 25, height: 25 },
  system: "",
  slope: 0,
  vertices: vs,
  params: {},
});

describe("grupo como bloco", () => {
  const a = tomada(0, 0);
  const b = tomada(2, 0);
  const c = tomada(1, 1);
  const r = run([a.position, [0, 2.8, 0], [2, 2.8, 0], b.position]);
  const made = createGroup(EMPTY_GROUPS, "B", [a, b, c], [r], 0)!;
  const inst0 = made.instance;
  // Locais dos membros na cópia original.
  const local = [a, b, c].map((p) => toLocal(inst0, p.position));

  /** Aplica um movimento rígido aos membros e confere que a cópia acompanha. */
  const check = (f: (p: Vec3) => Vec3) => {
    const pts = [a, b, c].map((p) => ({ ...p, position: f(p.position) }));
    const rs = [{ ...r, vertices: r.vertices.map(f) }];
    const g = syncGroupTransforms(made.groups, [a, b, c], [r], pts, rs);
    const inst = g.instances[0] as GroupInstance;
    pts.forEach((p, i) =>
      toWorld(inst, local[i]).forEach((v, k) =>
        expect(v).toBeCloseTo(p.position[k], 6),
      ),
    );
    return inst;
  };

  it("mover: a origem acompanha", () => {
    const inst = check(([x, y, z]) => [x + 3, y + 0.5, z - 1]);
    expect(inst.origin[0]).toBeCloseTo(inst0.origin[0] + 3);
    expect(inst.mirror).toBe(false);
  });

  it("girar: o giro acompanha", () => {
    const t = 0.6;
    const inst = check(([x, y, z]) => [
      5 + x * Math.cos(t) - z * Math.sin(t),
      y,
      1 + x * Math.sin(t) + z * Math.cos(t),
    ]);
    expect(inst.mirror).toBe(false);
  });

  it("espelhar: a cópia fica espelhada", () => {
    const inst = check(([x, y, z]) => [4 - x, y, z]);
    expect(inst.mirror).toBe(true);
  });

  it("mover só um membro (edição) não mexe na cópia", () => {
    const g = syncGroupTransforms(
      made.groups,
      [a, b, c],
      [r],
      [{ ...a, position: [9, 0.3, 9] }, b, c],
      [r],
    );
    expect(g).toBe(made.groups);
  });

  it("selecionar um membro seleciona o bloco inteiro", () => {
    const blocks = groupBlocks(
      made.groups,
      [a, b, c],
      [r],
      (id, i) => -(id * 100 + i),
    );
    const ids = blocks.get(a.id)!;
    expect(ids).toContain(b.id);
    expect(ids).toContain(c.id);
    expect(ids).toContain(-(r.id * 100 + 2));
    expect(blocks.get(-(r.id * 100))).toBe(ids);
  });
});

describe("acrescentar ao grupo e ponto de inserção", () => {
  const levels = [{ name: "Térreo", level: 0 }];
  const a = tomada(0, 0);
  const b = tomada(1, 0);
  const made = createGroup(EMPTY_GROUPS, "B", [a, b], [], 0)!;
  const copy = placeCopy(made.groups, made.type.id, { origin: [10.5, 0, 0], rotation: 0, mirror: false }, [a, b], [], levels)!;
  const part = { points: [a, b, ...copy.points], runs: [] as Run[], groups: copy.groups };

  it("o elemento novo entra no grupo e aparece nas outras cópias", () => {
    const c = tomada(0.5, 1);
    const out = addToGroup({ ...part, points: [...part.points, c] }, made.instance.id, [c.guid], levels);
    const other = out.groups.instances.find((i) => i.id === copy.instance.id)!;
    expect(other.members).toHaveLength(3);
    expect(out.points.some((p) => Math.abs(p.position[0] - 10.5) < 1e-6 && Math.abs(p.position[2] - 1) < 1e-6)).toBe(true);
  });

  it("ponto de inserção: nada sai do lugar e as origens de todas as cópias mudam juntas", () => {
    const g = setInsertionPoint(part.groups, made.instance.id, [0, 0.3, 0]);
    const i0 = g.instances.find((i) => i.id === made.instance.id)!;
    const i1 = g.instances.find((i) => i.id === copy.instance.id)!;
    expect(i0.origin).toEqual([0, 0, 0]);
    expect(i1.origin[0]).toBeCloseTo(10, 6);
    // Os membros continuam batendo com a origem nova.
    const lb = toLocal(i0, b.position);
    toWorld(i1, lb).forEach((v, k) => expect(v).toBeCloseTo(copy.points[1].position[k], 6));
    expect(nearestCopy(g, made.type.id, [9, 0, 0])!.id).toBe(copy.instance.id);
  });
});
