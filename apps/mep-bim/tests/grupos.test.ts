import { describe, expect, it } from "vitest";
import { createGroup, deleteCopy, EMPTY_GROUPS, finishEdit, placeCopy, readGroups, toLocal, toWorld, ungroup, writeGroups, type GroupData } from "../src/core/groups";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const levels = [
  { name: "Térreo", level: 0 },
  { name: "1º", level: 3 },
];
const tomada = (x: number, z: number, rotation = 0, tag = "T1", circuit: string | null = null): PlacedPoint => ({
  id: newPointId(),
  guid: newGuid(),
  componentId: "tomada-baixa",
  tag,
  position: [x, 0.3, z],
  rotation,
  height: 300,
  refLevel: 0,
  storey: "Térreo",
  system: "Força",
  params: circuit ? { Circuito: circuit } : {},
  circuit,
});
const run = (vs: Vec3[], tag = "ELD-1"): Run => ({ id: newRunId(), guid: newGuid(), typeId: "eletroduto-flexivel", tag, size: { label: "25", width: 25, height: 25 }, system: "", slope: 0, vertices: vs, params: {} });
const close = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("transformação das cópias", () => {
  it("toLocal desfaz toWorld (com giro e espelhamento)", () => {
    for (const inst of [
      { origin: [2, 0, 3] as Vec3, rotation: 0.7, mirror: false },
      { origin: [-1, 3, 5] as Vec3, rotation: Math.PI / 2, mirror: true },
    ]) {
      const p: Vec3 = [1.2, 0.4, -0.8];
      close(toLocal(inst, toWorld(inst, p)), p);
    }
  });
});

describe("grupos de instalações", () => {
  const a = tomada(0, 0, 0, "T1", "c1");
  const b = tomada(1, 0, 0, "T2", "c1");
  const r = run([a.position, b.position]);
  const made = createGroup(EMPTY_GROUPS, "Banheiro", [a, b], [r], 0)!;

  it("cria o grupo com a seleção como primeira cópia", () => {
    expect(made.type.name).toBe("Banheiro");
    expect(made.instance.members).toEqual([a.guid, b.guid, r.guid]);
    close(made.instance.origin, [0.5, 0, 0]);
  });

  it("cópia em outro pavimento, girada 90°: posição, giro, pavimento, etiqueta nova e sem circuito", () => {
    const c = placeCopy(made.groups, made.type.id, { origin: [10.5, 3, 0], rotation: Math.PI / 2, mirror: false }, [a, b], [r], levels)!;
    expect(c.points).toHaveLength(2);
    expect(c.runs).toHaveLength(1);
    const [ca, cb] = c.points;
    // a estava 0,5 m à esquerda da origem; girado 90°: fica em z +0,5.
    close(ca.position, [10.5, 3.3, 0.5]);
    expect(ca.rotation).toBeCloseTo(Math.PI / 2);
    expect(ca.storey).toBe("1º");
    expect(ca.refLevel).toBe(3);
    expect(new Set([ca.tag, cb.tag, "T1", "T2"]).size).toBe(4);
    expect(ca.circuit).toBe("c1"); // nova cópia herda o circuito da referência
    close(c.runs[0].vertices[0], ca.position);
    expect(c.groups.instances).toHaveLength(2);
  });

  it("espelhada: inverte o lado e o sentido dos pontos", () => {
    const p = tomada(0, 0, Math.PI / 2);
    const g = createGroup(EMPTY_GROUPS, "X", [p, tomada(1, 0)], [], 0)!;
    const c = placeCopy(g.groups, g.type.id, { origin: [5.5, 0, 0], rotation: 0, mirror: true }, [p], [], levels)!;
    close(c.points[0].position, [6, 0.3, 0]);
    expect(Math.sin(c.points[0].rotation)).toBeCloseTo(-1);
  });

  it("editar uma cópia e concluir atualiza as outras, mantendo etiqueta e circuito de cada uma", () => {
    const c = placeCopy(made.groups, made.type.id, { origin: [10.5, 0, 0], rotation: 0, mirror: false }, [a, b], [r], levels)!;
    const copyA = { ...c.points[0], circuit: "c2", params: { Circuito: "C2" }, tag: "T9" };
    let points = [a, b, copyA, c.points[1]];
    let runs = [r, ...c.runs];
    // Na cópia 2: move a primeira tomada 20 cm, apaga a segunda e acrescenta uma terceira.
    points = points.map((p) => (p.guid === copyA.guid ? { ...p, position: [p.position[0] + 0.2, p.position[1], p.position[2]] as Vec3 } : p)).filter((p) => p.guid !== c.points[1].guid);
    const nova = tomada(12, 0, 0, "T10");
    points.push(nova);
    const out = finishEdit({ points, runs, groups: c.groups }, c.instance.id, [nova.guid], levels);
    // Grupo: a cópia 2 virou a referência; membros: A, trecho e a nova.
    const type = out.groups.types[0];
    expect(type.source).toBe(c.instance.id);
    const first = out.groups.instances.find((i) => i.id === made.instance.id)!;
    expect(first.members).toHaveLength(3);
    const fa = out.points.find((p) => p.guid === a.guid)!;
    close(fa.position, [0.2, 0.3, 0]); // moveu junto
    expect(fa.tag).toBe("T1"); // etiqueta e circuito da própria cópia
    expect(fa.circuit).toBe("c1");
    expect(out.points.some((p) => p.guid === b.guid)).toBe(false); // apagada
    const added = out.points.find((p) => first.members.includes(p.guid) && p.guid !== a.guid)!;
    close(added.position, [2, 0.3, 0]); // 1,5 m da origem da cópia 2 → 1,5 m da origem da primeira
    expect(out.runs.some((x) => x.guid === r.guid)).toBe(true);
    runs = out.runs;
    expect(runs).toHaveLength(2);
  });

  it("desagrupar e excluir cópia", () => {
    const c = placeCopy(made.groups, made.type.id, { origin: [10.5, 0, 0], rotation: 0, mirror: false }, [a, b], [r], levels)!;
    const g2 = ungroup(c.groups, made.instance.id);
    expect(g2.instances).toHaveLength(1);
    expect(g2.types[0].source).toBe(c.instance.id);
    const del = deleteCopy({ points: [a, b, ...c.points], runs: [r, ...c.runs], groups: c.groups }, c.instance.id);
    expect(del.points).toHaveLength(2);
    expect(del.groups.instances).toHaveLength(1);
    expect(ungroup(g2, c.instance.id)).toEqual({ types: [], instances: [] });
  });

  it("grava e lê no arquivo", () => {
    const id = (v: Vec3) => v;
    const g: GroupData = readGroups(JSON.parse(JSON.stringify(writeGroups(made.groups, id))), id);
    expect(g).toEqual(made.groups);
    expect(readGroups(undefined, id)).toEqual(EMPTY_GROUPS);
  });
});
