import { describe, expect, it } from "vitest";
import { assemblyMesh, industrialMesh, industrialPins, industrialCurrent } from "../src/core/deviceModels";
import { applyPowerBox, assemblySize, boxLabel, pointCurrent, powerBoxFor, type DeviceAssembly } from "../src/core/devices";
import { RUN_MATERIAL_COLOR } from "../src/core/conduit3d";

const bounds = (p: Float32Array) => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], p[i + k]);
    max[k] = Math.max(max[k], p[i + k]);
  }
  return { min, max };
};

describe("ponto de força: caixa pela corrente", () => {
  it("até 25 A 4×2, até 50 A 4×4, acima 20×20×12 cm", () => {
    expect(powerBoxFor(16)).toBe("4x2");
    expect(powerBoxFor(25)).toBe("4x2");
    expect(powerBoxFor(40)).toBe("4x4");
    expect(powerBoxFor(63)).toBe("20x20");
    expect(pointCurrent({ Potência: 11000, Tensão: 220 })).toBeCloseTo(50);
  });

  it("só muda a caixa do ponto de força sozinho; aparente vira condulete simples/duplo", () => {
    const pf: DeviceAssembly = { install: "aparente", box: "4x2", modules: ["forca"] };
    expect(applyPowerBox(pf, 40).box).toBe("4x4");
    expect(boxLabel(applyPowerBox(pf, 40))).toBe("Condulete duplo aparente");
    expect(boxLabel(applyPowerBox(pf, 80))).toBe("Caixa 20×20×12 cm aparente");
    const misto: DeviceAssembly = { install: "embutida", box: "4x2", modules: ["forca", "tomada-10a"] };
    expect(applyPowerBox(misto, 80)).toBe(misto);
  });
});

describe("modelos 3D dos pontos", () => {
  it("placa 4×2 com tomada: cabe no tamanho do ponto e tem furos (cor própria)", () => {
    const a: DeviceAssembly = { install: "embutida", box: "4x2", modules: ["tomada-20a", "int-simples"] };
    const m = assemblyMesh(a);
    const { min, max } = bounds(m.positions);
    const [w, , h] = assemblySize(a);
    expect(max[0] - min[0]).toBeLessThanOrEqual(w + 4 + 1e-6);
    expect(max[1] - min[1]).toBeLessThanOrEqual(h + 1e-6);
    const colors = new Set<string>();
    for (let i = 0; i < m.triColors!.length; i += 3) colors.add(m.triColors!.slice(i, i + 3).join());
    expect(colors.has("32,32,32")).toBe(true);
  });

  it("tomada industrial: pinos e cores pela nomenclatura; corpo maior com a corrente", () => {
    expect(industrialPins("2P+T")).toBe(3);
    expect(industrialPins("4P+T")).toBe(4);
    expect(industrialPins("5P+T")).toBe(5);
    expect(industrialPins("3P+N+T")).toBe(5);
    expect(industrialCurrent(40)).toBe(63);
    const small = bounds(industrialMesh(3, 16).positions);
    const big = bounds(industrialMesh(5, 125).positions);
    expect(big.max[0] - big.min[0]).toBeGreaterThan(small.max[0] - small.min[0]);
    expect(industrialMesh(3, 32).triColors![0]).toBe(31); // azul
    expect(industrialMesh(5, 32).triColors![0]).toBe(200); // vermelha
  });

  it("cores dos eletrodutos por material", () => {
    expect(RUN_MATERIAL_COLOR["eletroduto-flexivel"]).toBe("#f4c20d");
    expect(RUN_MATERIAL_COLOR["eletroduto-flexivel-reforcado"]).toBe("#ef7a12");
  });
});
