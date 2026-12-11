import { describe, expect, it } from "vitest";
import { layRuns, realRuns, snapRunsToPlacedBoxes, type ConduitInstall } from "../src/core/conduits";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

const ENTRE: ConduitInstall = { mode: "entreforro" };
const Y = 2.8;
function conduit(vertices: Vec3[]): Run {
  const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
  return { id: newRunId(), guid: newGuid(), typeId: t.id, tag: "ELD", size: t.sizes.find((s) => s.label === "Ø25")!, system: "", slope: 0, vertices, params: {}, install: ENTRE };
}
const box = (position: Vec3, tag: string): PlacedPoint =>
  ({ id: newPointId(), guid: newGuid(), componentId: "caixa-passagem-teto", tag, position, rotation: 0, height: 0, refLevel: 0, storey: "T", system: "", params: {} }) as PlacedPoint;

describe("caixas de teto locadas: eletrodutos entram pela face, no centro e lado a lado", () => {
  const cp5 = box([0, Y, 0], "CP5");
  const cp2 = box([0, Y, 5], "CP2");

  it("dois eletrodutos saindo pela mesma face da CP5 ficam lado a lado (como as caixas calculadas)", () => {
    const eld7 = conduit([[0, Y, 0], [0, Y, 3], [-2, Y, 3]]);
    const eld13 = conduit([[0, Y, 0], [0, Y, 5]]);
    const [a, b] = realRuns([eld7, eld13], [], [cp5, cp2]);
    expect(Math.abs(a.vertices[0][0] - b.vertices[0][0])).toBeCloseTo(0.05, 3); // ±25 mm na 4×4
    expect(a.vertices[0][0]).toBeLessThan(b.vertices[0][0]); // o ELD-7 vira para −x: fica do lado −x (não cruzam)
  });

  it("ponta parada ao lado da caixa chega ao centro dela", () => {
    const eld13 = conduit([[0.04, Y, 0], [0.04, Y, 4.95]]);
    const [s] = snapRunsToPlacedBoxes([eld13], [cp5, cp2]);
    expect(s.vertices[0]).toEqual([0, Y, 0]);
    expect(s.vertices[s.vertices.length - 1]).toEqual([0, Y, 5]);
    // Pela face: o último trecho segue reto até o eixo da caixa e entra nela.
    expect(s.vertices[s.vertices.length - 2][2]).toBeCloseTo(5, 6);
  });

  it("CP3: chegando por faces diferentes, cada um entra pelo centro da sua face", () => {
    const cp3 = box([3, Y, 3], "CP3");
    const eld16 = conduit([[3, Y, 0], [3, Y, 2.95]]);
    const eld18 = conduit([[0, Y, 3], [2.95, Y, 3]]);
    const laid = layRuns([eld16, eld18], [], [cp3], 0.025);
    expect(laid[0].vertices.at(-1)).toEqual([3, Y, 3]);
    expect(laid[1].vertices.at(-1)).toEqual([3, Y, 3]);
  });
});
