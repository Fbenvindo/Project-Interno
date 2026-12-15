import { describe, expect, it } from "vitest";
import { mirrorArch, newArch, type Opening, type Wall } from "../src/core/arch";
import {
  mirrorDraft,
  newDraftId,
  reflectPoint,
  type DraftEntity,
} from "../src/core/draft";
import {
  mirrorItems,
  splitSelection,
  type EditState,
} from "../src/core/editOps";
import type { PlacedPoint } from "../src/core/points";
import { segmentElementId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import type { P2 } from "../src/core/plan/section";

// Planta (x, y) ↔ cena (x, h, −y), como o CoordinateSystem identidade.
const toPlan = (v: Vec3): P2 => [v[0], -v[2]];
const planToWorld = (p: P2, y: number): Vec3 => [p[0], y, -p[1]];
/** Eixo vertical x = 0. */
const AXIS: [P2, P2] = [
  [0, 0],
  [0, 1],
];

const point = (id: number, position: Vec3, rotation: number): PlacedPoint => ({
  id,
  guid: `g${id}`,
  componentId: "tomada-baixa",
  tag: "T1",
  position,
  rotation,
  height: 300,
  refLevel: 0,
  storey: "Térreo",
  system: "Tomadas",
  params: {},
});

const run = (id: number): Run => ({
  id,
  guid: `r${id}`,
  typeId: "eletroduto-pvc",
  tag: "ELD-1",
  size: { label: "Ø25", width: 25, height: 25 } as Run["size"],
  system: "Tomadas",
  slope: 0,
  vertices: [
    [1, 2.8, -1],
    [3, 2.8, -1],
  ],
  params: {},
});

const close = (a: number[], b: number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));

describe("espelhar", () => {
  it("reflete pontos por um eixo qualquer", () => {
    close(reflectPoint(AXIS, [2, 5]), [-2, 5]);
    // Eixo inclinado y = x: (2, 0) → (0, 2).
    close(
      reflectPoint(
        [
          [0, 0],
          [1, 1],
        ],
        [2, 0],
      ),
      [0, 2],
    );
    // Eixo que não passa na origem: x = 1.
    close(
      reflectPoint(
        [
          [1, -3],
          [1, 7],
        ],
        [3, 0],
      ),
      [-1, 0],
    );
  });

  it("desenhos: linhas, arcos (sentido invertido), textos legíveis e cotas", () => {
    const base = { id: newDraftId(), storey: "Térreo" };
    const l = mirrorDraft(
      { ...base, kind: "linha", a: [1, 0], b: [2, 1] },
      AXIS,
    ) as Extract<DraftEntity, { kind: "linha" }>;
    close(l.a, [-1, 0]);
    close(l.b, [-2, 1]);
    const arc = mirrorDraft(
      { ...base, kind: "arco", c: [1, 0], r: 1, a0: 0, a1: Math.PI / 2 },
      AXIS,
    ) as Extract<DraftEntity, { kind: "arco" }>;
    close(arc.c, [-1, 0]);
    // De 0 a 90° vira de 90° a 180° (no sentido anti-horário).
    expect(Math.cos(arc.a0)).toBeCloseTo(0);
    expect(Math.sin(arc.a0)).toBeCloseTo(1);
    expect(Math.cos(arc.a1)).toBeCloseTo(-1);
    const txt = mirrorDraft(
      { ...base, kind: "texto", p: [1, 0], text: "A", size: 2.5, rot: 0 },
      AXIS,
    ) as Extract<DraftEntity, { kind: "texto" }>;
    // Texto horizontal continua horizontal e legível (não de cabeça para baixo).
    expect(Math.cos(txt.rot)).toBeCloseTo(1);
    const dim = mirrorDraft(
      {
        ...base,
        kind: "cota",
        mode: "horizontal",
        a: [1, 0],
        b: [2, 0],
        at: [1.5, 1],
        refs: [{ point: 1, off: [0, 0] }, null],
      },
      AXIS,
    ) as Extract<DraftEntity, { kind: "cota" }>;
    expect(dim.mode).toBe("horizontal");
    expect(dim.refs).toBeUndefined();
    const dim2 = mirrorDraft(
      {
        ...base,
        kind: "cota",
        mode: "horizontal",
        a: [1, 0],
        b: [2, 0],
        at: [1.5, 1],
      },
      [
        [0, 0],
        [1, 1],
      ],
    ) as Extract<DraftEntity, { kind: "cota" }>;
    expect(dim2.mode).toBe("alinhada");
  });

  it("porta espelhada abre para o outro lado, com a dobradiça trocada", () => {
    const d = newArch<Opening>({
      kind: "porta",
      storey: "Térreo",
      name: "P1",
      host: "w",
      offset: 1,
      width: 0.8,
      height: 2.1,
      sill: 0,
    });
    const m = mirrorArch(
      d,
      (p) => reflectPoint(AXIS, p),
      (a) => Math.PI - a,
    ) as Opening;
    expect(m.flip).toBe(true);
    expect(m.right).toBe(true);
  });

  it("pontos e trechos: posição e frente refletidas, altura mantida; copiando, os originais ficam", () => {
    // Tomada em x = 1 olhando para +x (rotação 90°).
    const st: EditState = {
      points: [point(-1000, [1, 0.3, -2], Math.PI / 2)],
      runs: [run(7)],
      drafts: [],
    };
    const sel = splitSelection([-1000, segmentElementId(7, 0)], st);
    const r = mirrorItems(st, sel, AXIS, toPlan, planToWorld, {
      copy: true,
      storey: "Térreo",
    });
    expect(r.state.points).toHaveLength(2);
    expect(r.state.runs).toHaveLength(2);
    const orig = r.state.points.find((p) => p.id === -1000)!;
    close(orig.position, [1, 0.3, -2]);
    const copy = r.state.points.find((p) => p.id !== -1000)!;
    close(copy.position, [-1, 0.3, -2]);
    // Agora olha para −x.
    expect(Math.sin(copy.rotation)).toBeCloseTo(-1);
    const rc = r.state.runs.find((x) => x.id !== 7)!;
    close(rc.vertices[0], [-1, 2.8, -1]);
    close(rc.vertices[1], [-3, 2.8, -1]);
    expect(r.ids).toContain(copy.id);
    expect(r.ids).toContain(segmentElementId(rc.id, 0));
  });

  it("sem copiar: espelha os próprios elementos", () => {
    const st: EditState = {
      points: [point(-1000, [1, 0.3, -2], 0)],
      runs: [],
      drafts: [],
    };
    const r = mirrorItems(
      st,
      splitSelection([-1000], st),
      AXIS,
      toPlan,
      planToWorld,
      { copy: false, storey: "Térreo" },
    );
    expect(r.state.points).toHaveLength(1);
    close(r.state.points[0].position, [-1, 0.3, -2]);
    expect(r.ids).toEqual([-1000]);
  });

  it("parede espelhada leva a porta junto (cópia na parede nova)", () => {
    const wall = newArch<Wall>({
      kind: "parede",
      storey: "Térreo",
      name: "W",
      a: [1, 0],
      b: [4, 0],
      base: 0,
      height: 2.8,
      thickness: 0.15,
    });
    const door = newArch<Opening>({
      kind: "porta",
      storey: "Térreo",
      name: "P1",
      host: wall.guid,
      offset: 1,
      width: 0.8,
      height: 2.1,
      sill: 0,
    });
    const st: EditState = {
      points: [],
      runs: [],
      drafts: [],
      arch: [wall, door],
    };
    const wallSel = splitSelection([-(950_000 + wall.id)], st);
    expect(wallSel.arch).toEqual([wall.id]);
    const r = mirrorItems(st, wallSel, AXIS, toPlan, planToWorld, {
      copy: true,
      storey: "Térreo",
    });
    expect(r.state.arch).toHaveLength(4);
    const newWall = r.state.arch!.find(
      (e) => e.kind === "parede" && e.id !== wall.id,
    ) as Wall;
    close(newWall.a, [-1, 0]);
    close(newWall.b, [-4, 0]);
    const newDoor = r.state.arch!.find(
      (e) => e.kind === "porta" && e.id !== door.id,
    ) as Opening;
    expect(newDoor.host).toBe(newWall.guid);
    expect(newDoor.flip).toBe(true);
    // A original fica como estava.
    expect(
      (r.state.arch!.find((e) => e.id === door.id) as Opening).flip,
    ).toBeFalsy();
  });
});
