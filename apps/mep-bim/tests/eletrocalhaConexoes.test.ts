import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/core/plan/build";
import { PEN } from "../src/core/plan/drawing";
import { CoordinateSystem } from "../src/core/math";
import { newGuid } from "../src/core/points";
import { newRunId, runFittings, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import {
  TRAY_PARAM,
  trayNeck,
  trayPieceRadius,
  trayReducerLength,
} from "../src/core/bandejamento";
import { ductLayout } from "../src/core/ductLayout";
import { trayModels } from "../src/core/tray3d";

const mk = (
  w: number,
  pts: [number, number][],
  params: Record<string, string> = {},
  y = 2.6,
): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId: "eletrocalha",
  tag: "E",
  size: { label: `${w}x100`, width: w, height: 100 },
  system: "",
  slope: 0,
  vertices: pts.map(([x, z]): Vec3 => [x, y, -z]),
  params,
});
const plan = (runs: Run[]) =>
  buildPlan({
    elements: [],
    meshes: new Map(),
    cs: new CoordinateSystem(),
    storeyLevels: [{ name: "T", level: 0 }],
    storey: "T",
    cutHeight: 1.2,
    points: [],
    runs,
    scale: 50,
    disciplines: new Set(["eletrica"] as const),
    labels: { tags: false, circuits: false, power: false, sizes: false },
    mepStyle: "simbolica",
  });
/** Juntas (traço do símbolo atravessando a peça), como [x, y] do meio. */
const joints = (runs: Run[]) =>
  plan(runs)
    .prims.filter(
      (p) =>
        p.t === "line" &&
        p.layer.endsWith("-TRECHOS") &&
        p.weight === PEN.simbolo,
    )
    .map((p) =>
      p.t === "line" ? [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2] : [0, 0],
    );

describe("eletrocalha: conexões pelo catálogo", () => {
  it("raio de cada peça pela largura, raio fixo, construção reta e ponta reta", () => {
    const r = mk(300, [
      [0, 0],
      [1, 0],
    ]);
    expect(trayPieceRadius(r, "curva-h", 300)).toBe(195);
    expect(trayPieceRadius(r, "te-h", 300)).toBe(185);
    expect(trayPieceRadius(r, "cruzeta", 300)).toBe(185);
    expect(trayPieceRadius(r, "curva-v-int", 300)).toBe(205);
    expect(trayPieceRadius(r, "curva-v-ext", 150)).toBe(125);
    expect(trayPieceRadius(r, "te-h", 150)).toBe(110);
    expect(trayPieceRadius(r, "cruzeta", 100)).toBe(112);
    expect(trayNeck(r)).toBe(0);
    expect(trayReducerLength(r, 300, 200)).toBe(100);
    const fixed = mk(
      300,
      [
        [0, 0],
        [1, 0],
      ],
      { [TRAY_PARAM.radius]: "200" },
    );
    expect(trayPieceRadius(fixed, "te-h", 300)).toBe(200);
    expect(trayNeck(fixed)).toBe(150);
    expect(trayReducerLength(fixed, 300, 200)).toBe(440);
    const reta = mk(
      300,
      [
        [0, 0],
        [1, 0],
      ],
      { [TRAY_PARAM.build]: "reta" },
    );
    expect(trayPieceRadius(reta, "curva-h", 300)).toBeNull();
  });

  it("nomes: cotovelo, tê e cruzeta retos; redução à direita; desvio e junção 45°", () => {
    const reta = { [TRAY_PARAM.build]: "reta" };
    const l = mk(
      200,
      [
        [0, 0],
        [2, 0],
        [2, 2],
      ],
      reta,
    );
    expect(runFittings([l]).find((f) => f.kind === "curva")!.label).toMatch(
      /^Cotovelo reto/,
    );
    const host = mk(
      300,
      [
        [0, 0],
        [4, 0],
      ],
      reta,
    );
    const b1 = mk(
      200,
      [
        [2, 0],
        [2, 2],
      ],
      reta,
    );
    const b2 = mk(
      200,
      [
        [2, 0],
        [2, -2],
      ],
      reta,
    );
    expect(runFittings([host, b1]).find((f) => f.kind === "te")!.label).toMatch(
      /^Tê reto/,
    );
    expect(
      runFittings([host, b1, b2]).find((f) => f.kind === "te")!.label,
    ).toMatch(/^Cruzeta reta/);
    const big = mk(300, [
      [0, 0],
      [2, 0],
    ]);
    const small = mk(
      200,
      [
        [2, 0],
        [4, 0],
      ],
      { [TRAY_PARAM.reducer]: "direita" },
    );
    expect(
      runFittings([big, small]).find((f) => f.kind === "reducao")!.label,
    ).toMatch(/^Redução à direita/);
    // Desvio: 45° para a esquerda e volta, com 0,4 m entre as curvas: uma peça (a 2ª é a outra metade).
    const s = 0.4 / Math.SQRT2;
    const dv = mk(200, [
      [0, 0],
      [2, 0],
      [2 + s, s],
      [4 + s, s],
    ]);
    const cs = runFittings([dv]).filter((f) => f.kind === "curva");
    expect(cs.map((f) => f.label)).toEqual([
      "Desvio à esquerda 45° perfurado",
      "Desvio à esquerda 45° perfurado",
    ]);
    expect(cs.map((f) => !!f.secondary)).toEqual([false, true]);
    // Junção: ramal a 45° do principal, saindo para a direita do sentido dele.
    const h2 = mk(300, [
      [0, 0],
      [6, 0],
    ]);
    const j = mk(200, [
      [3, 0],
      [5, -2],
    ]);
    expect(runFittings([h2, j]).find((f) => f.kind === "te")!.label).toBe(
      "Junção à direita 45° perfurada",
    );
  });

  it("planta: curva 90° com juntas nas tangentes; raio fixo com ponta reta de 150", () => {
    // 300 de largura: raio no eixo 195 + 150 = 345 mm do vértice.
    const js = joints([
      mk(300, [
        [0, 0],
        [3, 0],
        [3, 3],
      ]),
    ]);
    expect(
      js.some(
        ([x, y]) => Math.abs(x - (3 - 0.345)) < 2e-3 && Math.abs(y) < 2e-3,
      ),
    ).toBe(true);
    // R 200 fixo: eixo 350 + ponta reta 150 = 500 mm.
    const jf = joints([
      mk(
        300,
        [
          [0, 0],
          [3, 0],
          [3, 3],
        ],
        { [TRAY_PARAM.radius]: "200" },
      ),
    ]);
    expect(
      jf.some(([x, y]) => Math.abs(x - 2.5) < 2e-3 && Math.abs(y) < 2e-3),
    ).toBe(true);
  });

  it("planta: tê com o raio do tê (185 para 300) e desvio sem juntas no meio", () => {
    const host = mk(300, [
      [0, 0],
      [6, 0],
    ]);
    const br = mk(200, [
      [3, 0],
      [3, 3],
    ]);
    const js = joints([host, br]);
    // Juntas na principal a ± (100 + 185) mm do eixo do ramal.
    for (const x of [3 - 0.285, 3 + 0.285])
      expect(
        js.some(([a, b]) => Math.abs(a - x) < 2e-3 && Math.abs(b) < 2e-3),
      ).toBe(true);
    // E no ramal, a 150 + 185 mm do eixo da principal.
    expect(
      js.some(([a, b]) => Math.abs(a - 3) < 2e-3 && Math.abs(b - 0.335) < 2e-3),
    ).toBe(true);
    const s = 0.4 / Math.SQRT2;
    const dv = joints([
      mk(200, [
        [0, 0],
        [2, 0],
        [2 + s, s],
        [4 + s, s],
      ]),
    ]);
    expect(dv).toHaveLength(2);
  });

  it("redução à direita: o menor desloca para alinhar a parede direita (planta e 3D)", () => {
    const big = mk(300, [
      [0, 0],
      [2, 0],
    ]);
    const small = mk(
      200,
      [
        [2, 0],
        [4, 0],
      ],
      { [TRAY_PARAM.reducer]: "direita" },
    );
    const runs = [big, small];
    expect(ductLayout(runs).offset.get(small.id)).toEqual({ u: -0.05, v: 0 });
    const m = trayModels(runs);
    expect(m.handled.size).toBeGreaterThan(0);
    // Reta do menor: parede direita (z = +0,15 na cena, planta y = −0,15) alinhada com a do maior.
    const p = m.pieces.get(small.id)!.find((q) => q.kind === "reta")!;
    const zs: number[] = [];
    const pos = p.mesh.positions;
    for (let i = 2; i < pos.length; i += 3)
      zs.push(pos[i] / 1000 + p.position[2]);
    expect(Math.max(...zs)).toBeCloseTo(0.15, 2);
  });

  it("3D: junção 45°, desvio e construção segmentada/reta montam sem erro", () => {
    const h = mk(300, [
      [0, 0],
      [6, 0],
    ]);
    const j = mk(200, [
      [3, 0],
      [5, -2],
    ]);
    const m = trayModels([h, j]);
    const f = runFittings([h, j]).find((x) => x.kind === "te")!;
    expect(m.handled.has(`${j.id}:${f.index}`)).toBe(true);
    const s = 0.4 / Math.SQRT2;
    for (const build of ["segmentada", "reta", "curvilinea"]) {
      const r = mk(
        200,
        [
          [0, 0],
          [2, 0],
          [2 + s, s],
          [4 + s, s],
          [4 + s, 3],
        ],
        { [TRAY_PARAM.build]: build },
      );
      const mm = trayModels([r]);
      const fs = runFittings([r]).filter((x) => x.kind === "curva");
      for (const x of fs)
        expect(mm.handled.has(`${r.id}:${x.index}`)).toBe(true);
    }
  });
});
