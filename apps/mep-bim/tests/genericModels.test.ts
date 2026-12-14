import { describe, expect, it } from "vitest";
import { GENERIC_MODEL_IDS, genericMesh } from "../src/core/genericModels";
import { COMPONENTS, COMPONENT_BY_ID } from "../src/core/library";
import { pointVisuals } from "../src/core/mepScene";
import type { PlacedPoint } from "../src/core/points";

const at = (componentId: string): PlacedPoint => ({
  id: 1,
  guid: "g",
  componentId,
  tag: "",
  position: [0, 0, 0],
  rotation: 0,
  height: 0,
  refLevel: 0,
  storey: "T",
  system: "",
  params: {},
});

describe("modelos 3D das peças genéricas", () => {
  it("cada modelo cabe no tamanho do componente (centrado)", () => {
    for (const id of GENERIC_MODEL_IDS) {
      const def = COMPONENT_BY_ID[id];
      const m = genericMesh(def)!;
      expect(m.triColors!.length).toBe(m.indices.length);
      const [w, d, h] = def.size;
      const lim = [w / 2, h / 2, d / 2];
      for (let i = 0; i < m.positions.length; i++)
        expect(
          Math.abs(m.positions[i]),
          `${id} eixo ${i % 3}`,
        ).toBeLessThanOrEqual(lim[i % 3] + 1);
    }
  });
  it("nenhuma peça da biblioteca fica sem modelo no 3D (nem caixa simples)", () => {
    const sem = COMPONENTS.filter(
      (d) =>
        !(
          "mesh" in pointVisuals([at(d.id)], [])[0] &&
          (pointVisuals([at(d.id)], [])[0] as { mesh?: unknown }).mesh
        ),
    ).map((d) => d.id);
    expect(sem).toEqual([]);
  });
});
