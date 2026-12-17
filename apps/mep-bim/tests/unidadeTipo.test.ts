import { describe, expect, it } from "vitest";
import {
  insertCopies,
  splitSelection,
  toClipboard,
  type EditState,
} from "../src/core/editOps";
import {
  addToGroup,
  cloneGroupCopies,
  createGroup,
  finishEdit,
  isVirtualCopy,
  placeCopy,
  readGroups,
  releaseCopy,
  toGroupType,
  toUnitType,
  unitMultiplier,
  writeGroups,
  EMPTY_GROUPS,
  type ProjectPart,
} from "../src/core/groups";
import {
  newGuid,
  newPointId,
  type PlacedPoint,
  type StoreyLevel,
} from "../src/core/points";
import { newRunId, segmentElementId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import {
  collapseUnits,
  expandUnits,
  setUnitLevels,
} from "../src/core/unidadeVirtual";
import { syncGroupTransforms } from "../src/core/groups";

const levels: StoreyLevel[] = [
  { name: "Térreo", level: 0 },
  { name: "1º Pavimento", level: 3 },
  { name: "2º Pavimento", level: 6 },
];

const tomada = (x: number, z: number, circuito: string): PlacedPoint => ({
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
  params: { Circuito: circuito },
  circuit: circuito,
});

const eletroduto = (a: Vec3, b: Vec3): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId: "eletroduto-flexivel",
  tag: "ELD-1",
  size: { label: "25", width: 25, height: 25 },
  system: "",
  slope: 0,
  vertices: [a, b],
  params: {},
});

/** Apartamento de referência no térreo e duas cópias (1º e 2º pavimentos), como grupo comum. */
function building(): ProjectPart {
  const pts = [tomada(0, 0, "c1"), tomada(2, 0, "c2")];
  const run = eletroduto([0, 2.8, 0], [2, 2.8, 0]);
  const made = createGroup(EMPTY_GROUPS, "Apto tipo", pts, [run], 0)!;
  let part: ProjectPart = { points: pts, runs: [run], groups: made.groups };
  for (const y of [3, 6]) {
    const c = placeCopy(
      part.groups,
      made.type.id,
      {
        origin: [made.instance.origin[0], y, made.instance.origin[2]],
        rotation: 0,
        mirror: false,
      },
      part.points,
      part.runs,
      levels,
    )!;
    part = {
      points: [...part.points, ...c.points],
      runs: [...part.runs, ...c.runs],
      groups: c.groups,
    };
  }
  return part;
}

describe("unidade tipo", () => {
  it("grupo → unidade tipo: só a referência fica com elementos; volta a grupo refazendo as cópias", () => {
    const part = building();
    expect(part.points).toHaveLength(6);
    const typeId = part.groups.types[0].id;
    const unit = toUnitType(part, typeId);
    expect(unit.points).toHaveLength(2);
    expect(unit.runs).toHaveLength(1);
    expect(unit.groups.types[0].unit).toBe(true);
    expect(unit.groups.instances).toHaveLength(3);
    expect(
      unit.groups.instances.filter((i) => isVirtualCopy(unit.groups, i)),
    ).toHaveLength(2);
    // Cada membro da referência conta 3 vezes.
    const mult = unitMultiplier(unit.groups);
    expect([...unit.points, ...unit.runs].map((e) => mult.get(e.guid))).toEqual(
      [3, 3, 3],
    );

    const back = toGroupType(unit, typeId, levels);
    expect(back.groups.types[0].unit).toBeUndefined();
    expect(back.points).toHaveLength(6);
    expect(back.runs).toHaveLength(3);
    const ys = back.points.map((p) => p.position[1]).sort((a, b) => a - b);
    expect(ys).toEqual([0.3, 0.3, 3.3, 3.3, 6.3, 6.3]);
    expect(new Set(back.points.map((p) => p.storey))).toEqual(
      new Set(["Térreo", "1º Pavimento", "2º Pavimento"]),
    );
  });

  it("nova cópia de unidade tipo não cria elementos", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const t = unit.groups.types[0];
    const c = placeCopy(
      unit.groups,
      t.id,
      { origin: [10, 0, 0], rotation: 0, mirror: false },
      unit.points,
      unit.runs,
      levels,
    )!;
    expect(c.points).toHaveLength(0);
    expect(c.runs).toHaveLength(0);
    expect(c.instance.members).toEqual([]);
    expect(unitMultiplier(c.groups).get(unit.points[0].guid)).toBe(4);
  });

  it("editar a referência vale para todas; cópias virtuais não são editáveis", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const t = unit.groups.types[0];
    const extra = tomada(1, 1, "c3");
    const edited = finishEdit(
      { ...unit, points: [...unit.points, extra] },
      t.source,
      [extra.guid],
      levels,
    );
    expect(edited.points).toHaveLength(3);
    expect(unitMultiplier(edited.groups).get(extra.guid)).toBe(3);
    const virt = unit.groups.instances.find((i) => i.id !== t.source)!;
    expect(finishEdit(unit, virt.id, [], levels)).toBe(unit);
  });

  it("acrescentar junto a uma cópia leva o elemento para a referência, na posição equivalente", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const t = unit.groups.types[0];
    const virt = unit.groups.instances.find((i) => i.origin[1] === 6)!;
    const extra = {
      ...tomada(1, 1, "c3"),
      position: [1, 6.3, 1] as Vec3,
      refLevel: 6,
      storey: "2º Pavimento",
    };
    const res = addToGroup(
      { ...unit, points: [...unit.points, extra] },
      virt.id,
      [extra.guid],
      levels,
    );
    const moved = res.points.find((p) => p.guid === extra.guid)!;
    moved.position.forEach((v, k) => expect(v).toBeCloseTo([1, 0.3, 1][k]));
    expect(moved.storey).toBe("Térreo");
    expect(
      res.groups.instances.find((i) => i.id === t.source)!.members,
    ).toContain(extra.guid);
  });

  it("tornar diferente: a cópia sai do tipo com os seus elementos; excluir a referência passa a referência adiante", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const t = unit.groups.types[0];
    const virt = unit.groups.instances.find((i) => i.id !== t.source)!;
    const diff = releaseCopy(unit, virt.id, "desagrupar", levels);
    expect(diff.points).toHaveLength(4);
    expect(diff.groups.instances).toHaveLength(2);

    const del = releaseCopy(unit, t.source, "excluir", levels);
    expect(del.points).toHaveLength(2);
    expect(del.groups.instances).toHaveLength(2);
    const nt = del.groups.types[0];
    expect(nt.source).not.toBe(t.source);
    const src = del.groups.instances.find((i) => i.id === nt.source)!;
    expect(src.members).toHaveLength(3);
    expect(del.points.every((p) => p.position[1] > 3)).toBe(true);
  });

  it("copiar a referência inteira cria uma cópia virtual (sem duplicar elementos)", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const st: EditState = { points: unit.points, runs: unit.runs, drafts: [] };
    const sel = splitSelection(
      [...unit.points.map((p) => p.id), segmentElementId(unit.runs[0].id, 0)],
      st,
    );
    const res = insertCopies(
      st,
      toClipboard(st, sel, [0, 0], "Térreo", 0),
      { d: [20, 0], storey: "Térreo", dy: 0 },
      (d) => [d[0], 0, -d[1]],
    );
    const out = cloneGroupCopies(
      { points: res.state.points, runs: res.state.runs, groups: unit.groups },
      [res.guids],
    );
    expect(out.points).toHaveLength(2);
    expect(out.runs).toHaveLength(1);
    expect(out.groups.instances).toHaveLength(4);
    const added = out.groups.instances[3];
    expect(added.members).toEqual([]);
    expect(added.origin[0]).toBeCloseTo(
      unit.groups.instances[0].origin[0] + 20,
    );
  });

  it("salva e lê a marca de unidade tipo e o nome das unidades", () => {
    const part = building();
    const unit = toUnitType(part, part.groups.types[0].id);
    const named = {
      ...unit.groups,
      instances: unit.groups.instances.map((i, k) => ({
        ...i,
        name: `Apto ${k + 1}01`,
      })),
    };
    const id = (v: Vec3) => v;
    const back = readGroups(
      JSON.parse(JSON.stringify(writeGroups(named, id))),
      id,
    );
    expect(back.types[0].unit).toBe(true);
    expect(back.instances.map((i) => i.name)).toEqual([
      "Apto 101",
      "Apto 201",
      "Apto 301",
    ]);
    expect(back.instances.filter((i) => !i.members.length)).toHaveLength(2);
  });
});

/** Como o store: alteração no projeto expandido, transformação dos blocos e volta à forma guardada. */
function commit(
  stored: ProjectPart,
  fn: (x: ProjectPart) => ProjectPart,
): ProjectPart {
  const x = expandUnits(stored);
  let next = fn(x);
  const groups = syncGroupTransforms(
    next.groups,
    x.points,
    x.runs,
    next.points,
    next.runs,
  );
  if (groups !== next.groups) next = { ...next, groups };
  return collapseUnits(next, x);
}

describe("cópias de unidade tipo na sessão", () => {
  setUnitLevels(levels);
  const unitBuilding = () => {
    const part = building();
    return toUnitType(part, part.groups.types[0].id);
  };

  it("monta as cópias a partir da referência, sem circuito, nos pavimentos certos e com ids estáveis", () => {
    const u = unitBuilding();
    const x = expandUnits(u);
    expect(x.points).toHaveLength(6);
    expect(x.runs).toHaveLength(3);
    const virt = x.points.slice(2);
    expect(virt.map((p) => p.storey)).toEqual([
      "1º Pavimento",
      "1º Pavimento",
      "2º Pavimento",
      "2º Pavimento",
    ]);
    expect(virt.every((p) => p.circuit === null && p.params.Circuito)).toBe(
      true,
    );
    expect(virt.every((p) => p.guid.length === 22)).toBe(true);
    // Mesma referência → mesmos objetos (os caches das malhas continuam valendo).
    const again = expandUnits({ ...u, points: [...u.points] });
    expect(again.points[3]).toBe(x.points[3]);
    expect(again.runs[2]).toBe(x.runs[2]);
    // Nada mudou: volta igual.
    const back = commit(u, (p) => p);
    expect(back.points).toHaveLength(2);
    expect(back.groups.instances).toHaveLength(3);
  });

  it("mover uma cópia inteira muda só a transformação dela", () => {
    const u = unitBuilding();
    const x = expandUnits(u);
    const virt = x.groups.instances.find((i) => i.origin[1] === 3)!;
    const own = new Set(virt.members);
    const back = commit(u, (p) => ({
      ...p,
      points: p.points.map((q) =>
        own.has(q.guid)
          ? {
              ...q,
              position: [
                q.position[0] + 5,
                q.position[1],
                q.position[2],
              ] as Vec3,
            }
          : q,
      ),
      runs: p.runs.map((r) =>
        own.has(r.guid)
          ? {
              ...r,
              vertices: r.vertices.map((v) => [v[0] + 5, v[1], v[2]] as Vec3),
            }
          : r,
      ),
    }));
    expect(back.points).toEqual(u.points);
    const moved = back.groups.instances.find((i) => i.id === virt.id)!;
    expect(moved.origin[0]).toBeCloseTo(virt.origin[0] + 5);
    expect(moved.members).toEqual([]);
  });

  it("alterar um elemento numa cópia altera a referência (todas as unidades)", () => {
    const u = unitBuilding();
    const x = expandUnits(u);
    const virt = x.groups.instances.find((i) => i.origin[1] === 6)!;
    const g = virt.members[0];
    const back = commit(u, (p) => ({
      ...p,
      points: p.points.map((q) =>
        q.guid === g
          ? {
              ...q,
              position: [
                q.position[0],
                q.position[1] + 1,
                q.position[2] + 0.5,
              ] as Vec3,
              height: 1300,
            }
          : q,
      ),
    }));
    expect(back.points).toHaveLength(2);
    const ref = back.points[0];
    expect(ref.guid).toBe(u.points[0].guid);
    expect(ref.position[1]).toBeCloseTo(1.3);
    expect(ref.position[2]).toBeCloseTo(u.points[0].position[2] + 0.5);
    expect(ref.height).toBe(1300);
    expect(ref.circuit).toBe("c1");
    expect(ref.params.Circuito).toBe("c1");
    expect(ref.storey).toBe("Térreo");
  });

  it("apagar a cópia inteira tira a unidade; apagar só parte não vale", () => {
    const u = unitBuilding();
    const x = expandUnits(u);
    const virt = x.groups.instances.find((i) => i.origin[1] === 3)!;
    const own = new Set(virt.members);
    const all = commit(u, (p) => ({
      ...p,
      points: p.points.filter((q) => !own.has(q.guid)),
      runs: p.runs.filter((r) => !own.has(r.guid)),
    }));
    expect(all.groups.instances).toHaveLength(2);
    expect(all.points).toHaveLength(2);
    const part = commit(u, (p) => ({
      ...p,
      points: p.points.filter((q) => q.guid !== virt.members[0]),
    }));
    expect(part.groups.instances).toHaveLength(3);
    expect(expandUnits(part).points).toHaveLength(6);
  });

  it("apagar a referência inteira: a próxima cópia vira a referência, com os circuitos", () => {
    const u = unitBuilding();
    const ref = new Set(
      u.groups.instances.find((i) => i.id === u.groups.types[0].source)!
        .members,
    );
    const back = commit(u, (p) => ({
      ...p,
      points: p.points.filter((q) => !ref.has(q.guid)),
      runs: p.runs.filter((r) => !ref.has(r.guid)),
    }));
    expect(back.groups.instances).toHaveLength(2);
    expect(back.points).toHaveLength(2);
    expect(back.points.map((p) => p.circuit)).toEqual(["c1", "c2"]);
    expect(back.points.every((p) => p.position[1] > 3)).toBe(true);
    const src = back.groups.instances.find(
      (i) => i.id === back.groups.types[0].source,
    )!;
    expect(src.members).toHaveLength(3);
    expect(expandUnits(back).points).toHaveLength(4);
  });

  it("elementos novos desenhados no projeto expandido continuam soltos", () => {
    const u = unitBuilding();
    const extra = tomada(30, 30, "c9");
    const back = commit(u, (p) => ({ ...p, points: [...p.points, extra] }));
    expect(back.points).toHaveLength(3);
    expect(back.points[2]).toBe(extra);
  });
});

describe("quantitativo das unidades tipo", () => {
  it("por unidade × número de unidades", async () => {
    const { unitTypeQuantities } = await import("../src/core/quantities");
    const { pointToElement } = await import("../src/core/points");
    const pts = [tomada(0, 0, "c1"), tomada(1, 0, "c1"), tomada(2, 0, "c2")];
    const els = pts.map(pointToElement);
    const q = unitTypeQuantities(
      [{ name: "Apto tipo", units: 12, ids: pts.map((p) => p.id) }],
      els,
    );
    expect(q).toHaveLength(1);
    expect(q[0].rows).toHaveLength(1);
    expect(q[0].rows[0].quantity).toBe(3);
    expect(q[0].rows[0].total).toBe(36);
  });
});
