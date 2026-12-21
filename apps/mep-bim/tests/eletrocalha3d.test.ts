import { describe, expect, it } from "vitest";
import { isTrayRun, trayModels } from "../src/core/tray3d";
import { newGuid } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, runFittings, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const run = (vertices: Vec3[], typeId: string, size?: string): Run => {
  const t = RUN_TYPE_BY_ID[typeId];
  return { id: newRunId(), guid: newGuid(), typeId, tag: "X", size: t.sizes.find((s) => s.label === (size ?? t.defaultSize))!, system: "", slope: 0, vertices, params: { "Fixação": "nenhuma" } }; // só a chapa (os suportes têm teste próprio)
};
const pts = (m: { positions: ArrayLike<number> }, at: Vec3) => {
  const out: Vec3[] = [];
  for (let i = 0; i < m.positions.length; i += 3) out.push([m.positions[i] / 1000 + at[0], m.positions[i + 1] / 1000 + at[1], m.positions[i + 2] / 1000 + at[2]]);
  return out;
};

describe("eletrocalha e perfilado no 3D", () => {
  it("perfilado existe como bandeja 38×38", () => {
    const t = RUN_TYPE_BY_ID["perfilado"];
    expect(t.defaultSize).toBe("38x38");
    expect(isTrayRun({ typeId: "perfilado" })).toBe(true);
    expect(isTrayRun({ typeId: "eletrocalha" })).toBe(true);
    expect(isTrayRun({ typeId: "eletroduto-pvc" })).toBe(false);
  });

  it("eletrocalha em L: retas + curva com raio no índice da conexão", () => {
    const r = run([[0, 3, 0], [4, 3, 0], [4, 3, 3]], "eletrocalha");
    const m = trayModels([r]);
    const ps = m.pieces.get(r.id)!;
    expect(ps.map((p) => p.kind)).toEqual(["reta", "curva", "reta", "te", "te"]); // + terminais nas pontas
    expect(runFittings([r])[0].index).toBe(0);
    expect(m.handled.has(`${r.id}:0`)).toBe(true);
    // Raio interno de 100 mm: o primeiro trecho para antes do vértice (w/2 + 100 = 200 mm).
    const xs = pts(ps[0].mesh, ps[0].position).map((p) => p[0]);
    expect(Math.max(...xs)).toBeLessThan(3.851); // corte em 3,80 + meia tala (50 mm)
    // Fundo para baixo nos horizontais: a chapa fica entre y-0,05 e y+0,05 (200x100).
    const ys = pts(ps[2].mesh, ps[2].position).map((p) => p[1]);
    expect(Math.min(...ys)).toBeGreaterThan(3 - 0.06);
    expect(Math.max(...ys)).toBeLessThan(3 + 0.06);
  });

  it("tê com raio: parede da principal aberta e ramal recuado", () => {
    const host = run([[0, 3, 0], [6, 3, 0]], "eletrocalha");
    const br = run([[3, 3, 0], [3, 3, 3]], "eletrocalha", "100x50");
    const m = trayModels([host, br]);
    const f = runFittings([host, br]).find((x) => x.kind === "te")!;
    expect(m.handled.has(`${br.id}:${f.index}`)).toBe(true);
    expect(m.pieces.get(br.id)!.some((p) => p.kind === "te")).toBe(true);
    // Sem chapa na parede z = +0,1 entre x 2,85 e 3,15 (abertura 100 + 2×100 mm).
    const hp = m.pieces.get(host.id)![0];
    const wall = pts(hp.mesh, hp.position).filter((p) => p[2] > 0.09 && p[0] > 2.86 && p[0] < 3.14);
    expect(wall).toHaveLength(0);
    // O ramal começa depois da parede + raio do tê horizontal do catálogo para a principal de 200 mm
    // (0,1 + 0,18 m).
    const bp = m.pieces.get(br.id)!.find((p) => p.kind === "reta")!;
    expect(bp.position[2]).toBeCloseTo(0.28, 3);
  });

  it("eletroduto chegando de lado termina na parede da eletrocalha, com saída", () => {
    const tray = run([[0, 3, 0], [6, 3, 0]], "eletrocalha");
    const c = run([[2, 3, -2], [2, 3, 0]], "eletroduto-pvc");
    const m = trayModels([tray, c]);
    const cut = m.conduits.get(c.id)!;
    expect(cut.vertices[1][2]).toBeCloseTo(-0.1, 4);
    expect(m.pieces.get(c.id)!.map((p) => p.kind)).toEqual(["te"]);
  });

  it("perfilado: junção em meia-esquadria, sem raio", () => {
    const r = run([[0, 3, 0], [2, 3, 0], [2, 3, 2]], "perfilado");
    const m = trayModels([r]);
    const ps = m.pieces.get(r.id)!;
    expect(ps.map((p) => p.kind)).toEqual(["reta", "curva", "reta", "te", "te"]); // + terminais nas pontas
    // A junção chega ao canto externo (x = 2 + 0,019).
    const xs = pts(ps[1].mesh, ps[1].position).map((p) => p[0]);
    expect(Math.max(...xs)).toBeCloseTo(2.019, 2);
  });
});
