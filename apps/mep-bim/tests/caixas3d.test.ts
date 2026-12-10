import { describe, expect, it } from "vitest";
import { boxMesh, boxZone } from "../src/core/boxModels";
import { boxSpec, type BoxConduit } from "../src/core/conduits";
import { RUN_TYPE_BY_ID } from "../src/core/runs";

const c = (typeId: string, label: string, n = 1): BoxConduit[] => {
  const type = RUN_TYPE_BY_ID[typeId];
  return Array.from({ length: n }, () => ({ size: type.sizes.find((s) => s.label === label)!, type }));
};
const bounds = (p: Float32Array) => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], p[i + k]);
    max[k] = Math.max(max[k], p[i + k]);
  }
  return { min, max };
};

describe("modelos 3D das caixas", () => {
  it("cor por triângulo e caixa de teto centrada no eixo, com a tampa para baixo", () => {
    const spec = boxSpec(c("eletroduto-aco-eletrolitico", '2"', 2), { mode: "laje-aparente" });
    const m = boxMesh(spec, "laje-aparente");
    expect(m.triColors!.length).toBe(m.indices.length);
    const { min, max } = bounds(m.positions);
    expect(boxZone(spec, "laje-aparente")).toBe("teto");
    // corpo de profundidade d centrado no eixo; tampa 3 mm abaixo
    expect(max[1]).toBeCloseTo(spec.dims[2] / 2, 0);
    expect(min[1]).toBeLessThan(-spec.dims[2] / 2);
  });

  it("caixa de piso em alvenaria: paredes de 10 cm e topo no nível do piso", () => {
    const spec = boxSpec(c("eletroduto-pead", "Ø63", 2), { mode: "piso", external: true });
    const m = boxMesh(spec, "piso", 630);
    const { min, max } = bounds(m.positions);
    expect(max[0] - min[0]).toBeCloseTo(spec.dims[0] + 200, 0);
    expect(max[1]).toBeGreaterThanOrEqual(630);
    expect(min[1]).toBeLessThanOrEqual(630 - spec.dims[2] - 100);
  });

  it("embutida na parede: face na frente (+z)", () => {
    const spec = boxSpec(c("eletroduto-flexivel", "Ø32", 4), { mode: "alvenaria" });
    const { min, max } = bounds(boxMesh(spec, "alvenaria").positions);
    expect(max[2]).toBeGreaterThan(spec.dims[2] / 2);
    expect(min[2]).toBeCloseTo(-spec.dims[2] / 2, 0);
  });
});
