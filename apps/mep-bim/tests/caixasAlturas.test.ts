import { describe, expect, it } from "vitest";
import {
  assemblyBoxes,
  assemblyKey,
  assemblyProblem,
  deviceMaterials,
  newExtraBox,
  type DeviceAssembly,
} from "../src/core/devices";
import { assemblySymbol, BOX_SYMBOL, SYMBOL_SIZE } from "../src/core/plan/symbols";
import { assemblyMesh, stackedAssemblyMesh } from "../src/core/deviceModels";
import { CoordinateSystem } from "../src/core/math";
import {
  deserializePoints,
  serializePoints,
  type PlacedPoint,
} from "../src/core/points";

const baixa42: DeviceAssembly = {
  install: "embutida",
  box: "4x2",
  modules: ["tomada-10a"],
};
const withExtra = (
  a: DeviceAssembly,
  box: "4x2" | "4x4",
  height: number,
  n = 1,
): DeviceAssembly => ({
  ...a,
  extra: [
    ...(a.extra ?? []),
    { box, modules: Array(n).fill("tomada-10a"), height },
  ],
});
const tris = (s: ReturnType<typeof assemblySymbol>) =>
  s.prims.filter((p) => p.t === "poly" && p.pts.length === 3 && !p.fill);
const xs = (s: ReturnType<typeof assemblySymbol>) =>
  tris(s).map((p) => (p.t === "poly" ? p.pts[2][0] : 0));
const ys = (s: ReturnType<typeof assemblySymbol>) =>
  tris(s).map((p) =>
    p.t === "poly" ? Math.min(...p.pts.map((q) => q[1])) : 0,
  );

describe("caixas do mesmo ponto em alturas diferentes", () => {
  it("ordem da mais baixa para a mais alta; nova caixa na próxima altura livre", () => {
    const a = withExtra(baixa42, "4x2", 2000);
    expect(assemblyBoxes(a, 300).map((b) => b.height)).toEqual([300, 2000]);
    expect(assemblyBoxes(a, 2200).map((b) => b.main)).toEqual([false, true]);
    expect(newExtraBox(baixa42, 300).height).toBe(1100);
    expect(newExtraBox(withExtra(baixa42, "4x2", 1100), 300).height).toBe(2000);
  });

  it("4×2 baixa + 4×2 alta: no mesmo risco, em sequência (baixa junto à parede)", () => {
    const s = assemblySymbol(withExtra(baixa42, "4x2", 2000), 300);
    expect(xs(s).every((x) => Math.abs(x) < 1e-9)).toBe(true);
    const [y1, y2] = ys(s);
    expect(y2).toBeGreaterThan(y1);
    // A alta tem a metade cheia.
    expect(s.prims.filter((p) => p.t === "poly" && p.fill)).toHaveLength(1);
    expect(s.labelOffset).toBeGreaterThan(
      assemblySymbol(baixa42, 300).labelOffset,
    );
    expect(s.description).toBe('Cj. 4x2" com 1 tomada 2P+T 10A, h = baixa; Cj. 4x2" com 1 tomada 2P+T 10A, h = alta.');
  });

  it("4×2 baixa + 4×4 média: a 4×4 abre em dois depois da 4×2", () => {
    const s = assemblySymbol(withExtra(baixa42, "4x4", 1100, 2), 300);
    const t = tris(s);
    expect(t).toHaveLength(3);
    const first = ys(s)[0];
    expect(Math.abs(xs(s)[0])).toBeLessThan(1e-9);
    expect(
      ys(s)
        .slice(1)
        .every((y) => y > first),
    ).toBe(true);
    expect(
      xs(s)
        .slice(1)
        .sort((a, b) => a - b)[0],
    ).toBeLessThan(0);
  });

  it("4×4 baixa + 4×2 média: o risco segue pelo meio da 4×4 até a 4×2", () => {
    const a: DeviceAssembly = withExtra(
      { ...baixa42, box: "4x4", modules: ["tomada-10a", "tomada-10a"] },
      "4x2",
      1100,
    );
    const s = assemblySymbol(a, 300);
    const last = tris(s).at(-1)!;
    expect(last.t === "poly" && Math.abs(last.pts[2][0])).toBeLessThan(1e-9);
    // Risco central passando entre os dois da 4×4.
    const center = s.prims.filter(
      (p) =>
        p.t === "line" && Math.abs(p.a[0]) < 1e-9 && Math.abs(p.b[0]) < 1e-9,
    );
    expect(center.length).toBeGreaterThanOrEqual(3);
    // Nada no meio entre a barra da 4×4 e a base dos símbolos.
    const yb = (BOX_SYMBOL.haste / 2) * SYMBOL_SIZE;
    const hasteK = BOX_SYMBOL.haste * SYMBOL_SIZE;
    expect(center.some((p) => p.t === "line" && Math.min(p.a[1], p.b[1]) < hasteK - 1e-9 && Math.max(p.a[1], p.b[1]) > yb + 1e-9)).toBe(false);
  });

  it("legenda, quantitativo e problemas consideram as caixas adicionais", () => {
    const a = withExtra(baixa42, "4x2", 2000);
    expect(assemblyKey(a)).not.toBe(assemblyKey(baixa42));
    const mat = Object.fromEntries(
      deviceMaterials([a]).map((r) => [r.description, r.quantity]),
    );
    expect(mat["Caixa 4×2 embutida"]).toBe(2);
    expect(mat["Módulo: Tomada 2P+T 10 A"]).toBe(2);
    expect(assemblyProblem(withExtra(baixa42, "4x2", 2000, 4))).toMatch(
      /^Caixa 2:/,
    );
  });

  it("3D: a caixa extra deslocada na vertical, com o eletroduto entre elas", () => {
    const one = assemblyMesh(baixa42);
    const two = stackedAssemblyMesh(withExtra(baixa42, "4x2", 2000), 300);
    expect(two.indices.length).toBeGreaterThan(2 * one.indices.length);
    let maxY = -Infinity;
    for (let i = 1; i < two.positions.length; i += 3)
      maxY = Math.max(maxY, two.positions[i]);
    expect(maxY).toBeGreaterThan(1700);
    // Sem a tubulação entre as caixas: só as duas caixas.
    const a = withExtra(baixa42, "4x2", 2000);
    const sem = stackedAssemblyMesh(
      { ...a, extra: [{ ...a.extra![0], conduit: false }] },
      300,
    );
    expect(sem.indices.length).toBe(2 * one.indices.length);
    expect(two.indices.length).toBeGreaterThan(sem.indices.length);
  });

  it("salva e abre as caixas adicionais", () => {
    const cs = new CoordinateSystem();
    const p: PlacedPoint = {
      id: -1,
      guid: "g",
      componentId: "tomada-baixa",
      tag: "T1",
      position: [0, 0.3, 0],
      rotation: 0,
      height: 300,
      refLevel: 0,
      storey: "Térreo",
      system: "Tomadas",
      params: {},
      assembly: withExtra(baixa42, "4x4", 1100, 2),
    };
    const back = deserializePoints(
      JSON.parse(JSON.stringify(serializePoints([p], cs, null))),
      cs,
    )[0];
    expect(back.assembly?.extra).toEqual([
      { box: "4x4", modules: ["tomada-10a", "tomada-10a"], height: 1100 },
    ]);
    const sem = {
      ...p,
      assembly: {
        ...p.assembly!,
        extra: [{ ...p.assembly!.extra![0], conduit: false }],
      },
    };
    expect(
      deserializePoints(
        JSON.parse(JSON.stringify(serializePoints([sem], cs, null))),
        cs,
      )[0].assembly?.extra?.[0].conduit,
    ).toBe(false);
  });
});

describe("legenda de caixa sem módulos", () => {
  it("sai como tampa cega, sem 'com ,'", async () => {
    const { assemblyText } = await import("../src/core/devices");
    const t = assemblyText({ install: "embutida", box: "4x2", modules: [] }, 2200);
    expect(t).toContain("com tampa cega");
    expect(t).not.toContain("com ,");
  });
});
