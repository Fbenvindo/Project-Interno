import { describe, expect, it } from "vitest";
import {
  classifyUnits,
  copyPlacement,
  detectLevel,
  fixtureKind,
  plannedCopies,
  poseVec,
  relativePose,
  replicateLevel,
  syncCopies,
  unitsState,
  wallLevels,
  type UnitMesh,
  type UnitPose,
} from "../src/core/unidades";
import { toWorld } from "../src/core/groups";
import type { ElementInfo, Vec3 } from "../src/core/types";

// Caixa (malha triangulada) de x0..x1, y0..y1, z0..z1 na cena.
function box(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): { positions: Float32Array; indices: Uint32Array } {
  const p = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ].flat();
  const f = [
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2,
    6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0,
  ];
  return { positions: new Float32Array(p), indices: new Uint32Array(f) };
}

let nextId = 1;
const elements: ElementInfo[] = [];
const meshes = new Map<number, UnitMesh>();
function add(
  ifcType: string,
  name: string,
  b: [number, number, number, number, number, number],
  geometry = true,
) {
  const id = nextId++;
  elements.push({
    expressID: id,
    globalId: `g${id}`,
    ifcType,
    name,
    objectType: null,
    predefinedType: null,
    storey: "PAV. TIPO",
    systems: [],
    discipline: "arquitetura",
    category: "outros",
    bbox: { min: [b[0], b[1], b[2]], max: [b[3], b[4], b[5]] },
    length: null,
    size: null,
  } as unknown as ElementInfo);
  if (geometry) meshes.set(id, { expressID: id, ...box(...b) });
}
const H = 3;
const T = 0.15;
/** Parede ao longo de x (z0..z0+t) com vãos de porta [a, b] (porta até 2,10 m, verga acima). */
function wallX(
  x0: number,
  x1: number,
  z0: number,
  gaps: [number, number][] = [],
  t = T,
) {
  let x = x0;
  for (const [a, b] of [...gaps].sort((u, v) => u[0] - v[0])) {
    if (a > x) add("IFCWALLSTANDARDCASE", "Parede", [x, 0, z0, a, H, z0 + t]);
    add("IFCWALLSTANDARDCASE", "Parede (verga)", [a, 2.1, z0, b, H, z0 + t]);
    add("IFCDOOR", "Porta", [
      a,
      0,
      z0 + t / 2 - 0.02,
      b,
      2.1,
      z0 + t / 2 + 0.02,
    ]);
    x = b;
  }
  if (x < x1) add("IFCWALLSTANDARDCASE", "Parede", [x, 0, z0, x1, H, z0 + t]);
}
function wallZ(z0: number, z1: number, x0: number, t = T) {
  add("IFCWALLSTANDARDCASE", "Parede", [x0, 0, z0, x0 + t, H, z1]);
}

// Pavimento: circulação (z 0..1,5) e 4 apartamentos de 3 m × 6,5 m; os ímpares espelhados.
// Banheiro (1,35 × 1,85 m) junto da circulação, com bacia e chuveiro; cozinha (geladeira) no fundo.
const W = 3;
const N = 4;
const Z1 = 1.5; // face da circulação
const ZB = Z1 + T + 1.85; // parede do banheiro
const ZF = 8;
wallX(0, N * W + T, -T); // fachada da circulação
wallX(0, N * W + T, ZF); // fachada dos fundos
wallZ(-T, ZF + T, 0);
wallZ(-T, ZF + T, N * W);
const entrances: [number, number][] = [];
for (let i = 0; i < N; i++) {
  const x = i * W;
  const mir = i % 2 === 1;
  // banheiro à esquerda (pares) ou à direita (ímpares)
  const bx0 = mir ? x + W - 1.5 : x + T;
  const bx1 = mir ? x + W : x + 1.5;
  entrances.push(mir ? [x + 0.4, x + 1.2] : [x + 1.8, x + 2.6]);
  if (i > 0) wallZ(Z1, ZF, x);
  // divisória do banheiro (lateral) e parede com a porta do banheiro
  wallZ(Z1 + T, ZB + 0.1, mir ? bx0 - 0.1 : bx1, 0.1);
  wallX(
    mir ? bx0 - 0.1 : bx0,
    mir ? bx1 : bx1 + 0.1,
    ZB,
    [mir ? [bx0 + 0.3, bx0 + 1.0] : [bx0 + 0.2, bx0 + 0.9]],
    0.1,
  );
  const cx = (bx0 + bx1) / 2;
  add(
    "IFCSANITARYTERMINAL",
    "Bacia Sanitária",
    [cx - 0.2, 0, Z1 + T + 0.1, cx + 0.2, 0.4, Z1 + T + 0.7],
    false,
  );
  add(
    "IFCSANITARYTERMINAL",
    "Chuveiro",
    [cx - 0.1, 2, ZB - 0.4, cx + 0.1, 2.2, ZB - 0.2],
    false,
  );
  const gx = mir ? x + 0.6 : x + W - 0.6;
  add(
    "IFCFURNISHINGELEMENT",
    "Geladeira 300L",
    [gx - 0.35, 0, ZF - 0.8, gx + 0.35, 1.8, ZF - 0.1],
    false,
  );
}
wallX(0, N * W + T, Z1, entrances);

const storeys = [{ name: "PAV. TIPO", level: 0 }];

describe("Unidades (apartamentos) a partir do IFC", () => {
  it("reconhece louças pelo nome", () => {
    expect(
      fixtureKind({
        ifcType: "IFCDISTRIBUTIONELEMENT",
        name: "Deca_Bacia Sanitaria Convencional",
        objectType: null,
        predefinedType: null,
      }),
    ).toBe("bacia");
    expect(
      fixtureKind({
        ifcType: "IFCFURNISHINGELEMENT",
        name: "geladeira 240L46",
        objectType: null,
        predefinedType: null,
      }),
    ).toBe("geladeira");
    expect(
      fixtureKind({
        ifcType: "IFCWALL",
        name: "Bacia",
        objectType: null,
        predefinedType: null,
      }),
    ).toBeNull();
  });

  it("acha o nível pelas bases das paredes", () => {
    const lv = wallLevels(elements, storeys);
    expect(lv).toHaveLength(1);
    expect(lv[0].name).toBe("PAV. TIPO");
  });

  const level = detectLevel({ y: 0, name: "PAV. TIPO" }, elements, meshes);

  it("separa os apartamentos pela circulação e pelas portas", () => {
    expect(level.halls).toBe(1);
    expect(level.units).toHaveLength(N);
    for (const u of level.units) {
      expect(u.rooms).toHaveLength(2);
      expect(u.fixtures.map((f) => f.kind).sort()).toEqual([
        "bacia",
        "chuveiro",
        "geladeira",
      ]);
      // 2,85 m × 6,35 m, menos a divisória do banheiro
      expect(u.area).toBeGreaterThan(16.5);
      expect(u.area).toBeLessThan(18.2);
    }
  });

  it("junta os iguais num tipo, com os espelhados", () => {
    const types = classifyUnits(level.units);
    expect(types).toHaveLength(1);
    expect(types[0].name).toBe("Tipo A");
    expect(types[0].members.filter((m) => m.pose.mirror)).toHaveLength(2);
  });

  it("pose relativa compõe as poses dos dois apartamentos", () => {
    const poses: UnitPose[] = [false, true].flatMap((mirror) =>
      ([0, 1, 2, 3] as const).map((quarter) => ({ quarter, mirror })),
    );
    for (const a of poses)
      for (const b of poses) {
        const r = relativePose(a, b);
        for (const v of [
          [1, 0],
          [0.3, 2],
        ] as [number, number][]) {
          const got = poseVec(r, poseVec(a, v));
          const want = poseVec(b, v);
          expect(got[0]).toBeCloseTo(want[0], 9);
          expect(got[1]).toBeCloseTo(want[1], 9);
        }
      }
  });

  it("cópia do grupo cai no mesmo lugar relativo de cada apartamento (espelhada quando é o caso)", () => {
    const types = classifyUnits(level.units);
    const state = unitsState([level], types);
    const u0 = state.units.find((u) => u.id === "PAV. TIPO#1")!;
    // Grupo desenhado no apartamento 1: origem perto da bacia, com giro de 30°.
    const bacia0 = u0.fixtures.find((f) => f.kind === "bacia")!.at;
    const src = {
      origin: [bacia0[0] + 0.1, 0, bacia0[1] + 0.2] as Vec3,
      rotation: Math.PI / 6,
      mirror: false,
    };
    const plan = plannedCopies(state, types[0].id, src);
    if ("error" in plan) throw new Error(plan.error);
    expect(plan).toHaveLength(N - 1);
    // Um ponto do grupo junto da bacia (em coordenadas locais) vai parar junto da bacia de cada cópia.
    const toLocal = (p: Vec3): Vec3 => {
      const dx = p[0] - src.origin[0];
      const dz = p[2] - src.origin[2];
      const c = Math.cos(src.rotation);
      const s = Math.sin(src.rotation);
      return [dx * c - dz * s, p[1], dx * s + dz * c];
    };
    const atBacia = toLocal([bacia0[0], 0, bacia0[1]]);
    for (const p of plan) {
      const w = toWorld(p.at, atBacia);
      const b = p.unit.fixtures.find((f) => f.kind === "bacia")!.at;
      expect(Math.hypot(w[0] - b[0], w[2] - b[1])).toBeLessThan(0.1);
      expect(p.at.mirror).toBe(p.unit.pose.mirror !== u0.pose.mirror);
    }
  });

  it("repete as unidades em outro pavimento e liga cópias existentes", () => {
    const types = classifyUnits(level.units);
    let state = unitsState([level], types);
    state = replicateLevel(state, 0, [{ y: 3, name: "PAV. 2" }]);
    expect(state.units.filter((u) => u.level === "PAV. 2")).toHaveLength(N);
    expect(state.levels.find((l) => l.name === "PAV. 2")?.units).toBe(N);
    const u = state.units.find((x) => x.level === "PAV. 2")!;
    // Cópia de outro grupo na unidade (ex.: banheiro copiado à mão) não conta.
    const other = syncCopies(state, [
      { id: "copia-0", typeId: "outro", origin: [u.center[0], 3, u.center[1]] },
    ]);
    expect(other.units.find((x) => x.id === u.id)?.copy).toBeUndefined();
    state = { ...state, types: state.types.map((t) => ({ ...t, group: "g" })) };
    expect(
      syncCopies(state, [
        {
          id: "copia-0",
          typeId: "outro",
          origin: [u.center[0], 3, u.center[1]],
        },
      ]).units.find((x) => x.id === u.id)?.copy,
    ).toBeUndefined();
    const synced = syncCopies(state, [
      { id: "copia-1", typeId: "g", origin: [u.center[0], 3, u.center[1]] },
    ]);
    expect(synced.units.find((x) => x.id === u.id)?.copy).toBe("copia-1");
    // A cópia excluída é esquecida.
    expect(
      syncCopies(synced, []).units.find((x) => x.id === u.id)?.copy,
    ).toBeUndefined();
  });

  it("transformação: espelhar duas vezes volta ao original", () => {
    const src = { origin: [1, 0, 2] as Vec3, rotation: 0.4, mirror: true };
    const a = {
      center: [0, 0] as [number, number],
      levelY: 0,
      pose: { quarter: 0, mirror: false } as UnitPose,
    };
    const b = {
      center: [10, 0] as [number, number],
      levelY: 0,
      pose: { quarter: 0, mirror: true } as UnitPose,
    };
    const at = copyPlacement(src, a, b);
    expect(at.mirror).toBe(false);
    const p: Vec3 = [0.5, 0, 0.7];
    const w0 = toWorld(src, p);
    const w1 = toWorld(at, p);
    expect(w1[0] - 10).toBeCloseTo(-w0[0], 9);
    expect(w1[2]).toBeCloseTo(w0[2], 9);
  });
});
