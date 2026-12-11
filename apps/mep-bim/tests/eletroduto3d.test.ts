import { describe, expect, it } from "vitest";
import { conduitPieces, hasConduitModel, BEND_RADIUS } from "../src/core/conduit3d";
import { newGuid } from "../src/core/points";
import { newRunId, runFittings, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

function conduit(vertices: Vec3[], typeId = "eletroduto-pvc"): Run {
  const t = RUN_TYPE_BY_ID[typeId];
  const size = t.sizes.find((s) => s.label === t.defaultSize)!;
  return { id: newRunId(), guid: newGuid(), typeId, tag: "ELD-1", size, system: "", slope: 0, vertices, params: {} };
}
const extent = (pos: Float32Array, axis: number) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = axis; i < pos.length; i += 3) {
    lo = Math.min(lo, pos[i]);
    hi = Math.max(hi, pos[i]);
  }
  return [lo, hi];
};

describe("eletroduto no 3D", () => {
  it("rígido em L: dois retos recuados pelo raio e uma curva com o índice da conexão", () => {
    const r = conduit([[0, 3, 0], [2, 3, 0], [2, 3, 2]]);
    const pcs = conduitPieces(r);
    expect(pcs.map((p) => p.kind)).toEqual(["reta", "curva", "reta"]);
    const curvas = runFittings([r]).filter((f) => f.kind === "curva");
    expect(pcs.find((p) => p.kind === "curva")!.index).toBe(curvas[0].index);
    // Raio 4 × D (Ø25 → 100 mm): o primeiro reto termina 100 mm antes do vértice.
    const R = BEND_RADIUS.rigido * r.size.width;
    const [, hiX] = extent(pcs[0].mesh.positions, 0);
    expect(pcs[0].position[0] * 1000 + hiX).toBeGreaterThan(2000 - R - 0.6 * r.size.width);
    expect(pcs[0].position[0] * 1000 + hiX).toBeLessThan(2000 - R + 0.8 * r.size.width);
    // A curva vai do fim do primeiro reto ao início do segundo.
    expect(pcs[1].position[0]).toBeCloseTo(2 - R / 1000, 6);
    expect(pcs[2].position[2]).toBeCloseTo(R / 1000, 6);
  });

  it("luvas a cada barra de 3 m no rígido", () => {
    const curto = conduitPieces(conduit([[0, 3, 0], [2, 3, 0]]))[0].mesh.indices.length;
    const longo = conduitPieces(conduit([[0, 3, 0], [7, 3, 0]]))[0].mesh.indices.length;
    expect(longo).toBeGreaterThan(curto); // duas luvas (3 m e 6 m)
  });

  it("flexível: curva livre na horizontal vai junto do trecho; corrugado (muitos anéis)", () => {
    const r = conduit([[0, 0.3, 0], [2, 0.3, 0], [2, 0.3, 2]], "eletroduto-flexivel");
    const pcs = conduitPieces(r);
    expect(pcs.every((p) => p.kind === "reta")).toBe(true);
    expect(pcs[0].mesh.indices.length / 3).toBeGreaterThan(500);
  });

  it("só eletrodutos circulares têm o modelo", () => {
    expect(hasConduitModel({ typeId: "eletroduto-pvc" })).toBe(true);
    expect(hasConduitModel({ typeId: "eletrocalha" })).toBe(false);
  });
});
