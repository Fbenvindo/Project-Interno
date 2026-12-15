import { describe, expect, it } from "vitest";
import {
  assemblyProblem,
  assemblySize,
  boxLabel,
  capacity,
  componentForAssembly,
  defaultAssembly,
  deviceMaterials,
  modulesText,
  normalizeAssembly,
  slotsUsed,
  supportsAssembly,
  switchCode,
  type DeviceAssembly,
} from "../src/core/devices";
import { COMPONENT_BY_ID } from "../src/core/library";
import { assemblySymbol, SYMBOL_SIZE as K } from "../src/core/plan/symbols";
import { CoordinateSystem } from "../src/core/math";
import { deserializePoints, newGuid, pointBBox, pointProperties, pointToElement, serializePoints, type PlacedPoint } from "../src/core/points";

const A = (install: DeviceAssembly["install"], box: DeviceAssembly["box"], ...modules: DeviceAssembly["modules"]): DeviceAssembly => ({ install, box, modules });

describe("caixas e módulos", () => {
  it("4×2/condulete simples até 3 módulos; 4×4/condulete duplo até 6; bipolar ocupa 2", () => {
    expect(capacity("4x2")).toBe(3);
    expect(capacity("4x4")).toBe(6);
    expect(slotsUsed(["int-bipolar", "tomada-10a"])).toBe(3);
    expect(assemblyProblem(A("embutida", "4x2", "int-bipolar", "tomada-10a"))).toBeNull();
    expect(assemblyProblem(A("embutida", "4x2", "int-bipolar", "tomada-10a", "tomada-20a"))).toMatch(/não cabem/);
    // ao passar de 3 módulos, vai para 4×4; acima de 6, corta
    expect(normalizeAssembly(A("aparente", "4x2", "tomada-10a", "tomada-10a", "tomada-10a", "int-simples")).box).toBe("4x4");
    expect(slotsUsed(normalizeAssembly(A("embutida", "4x4", ...Array(8).fill("tomada-10a"))).modules)).toBe(6);
  });

  it("nomes das caixas e dimensões (aparente sai da parede)", () => {
    expect(boxLabel(A("embutida", "4x2"))).toBe("Caixa 4×2 embutida");
    expect(boxLabel(A("embutida", "4x4"))).toBe("Caixa 4×4 embutida");
    expect(boxLabel(A("aparente", "4x2"))).toBe("Condulete simples aparente");
    expect(boxLabel(A("aparente", "4x4"))).toBe("Condulete duplo aparente");
    expect(assemblySize(A("aparente", "4x2"))[1]).toBeGreaterThan(assemblySize(A("embutida", "4x2"))[1]);
  });

  it("letras dos interruptores (S, P, I, B, C) e texto dos módulos", () => {
    expect(switchCode(["int-simples"])).toBe("S");
    expect(switchCode(["int-simples", "int-simples"])).toBe("S2");
    expect(switchCode(["int-paralelo"])).toBe("P");
    expect(switchCode(["int-intermediario"])).toBe("I");
    expect(switchCode(["int-bipolar"])).toBe("B");
    expect(switchCode(["int-campainha"])).toBe("C");
    expect(switchCode(["int-simples", "int-paralelo", "tomada-10a"])).toBe("S+P");
    expect(modulesText(["tomada-10a", "tomada-10a", "int-paralelo"])).toBe("2× Tomada 2P+T 10 A + Interruptor paralelo (three-way)");
  });

  it("montagem padrão para tomadas, interruptores, força, dados e TV de parede", () => {
    expect(defaultAssembly(COMPONENT_BY_ID["tomada-baixa"])).toEqual(A("embutida", "4x2", "tomada-10a"));
    expect(defaultAssembly(COMPONENT_BY_ID["interruptor-bipolar"])!.modules).toEqual(["int-bipolar"]);
    expect(defaultAssembly(COMPONENT_BY_ID["ponto-dados"])!.modules).toEqual(["dados"]);
    expect(defaultAssembly(COMPONENT_BY_ID["ponto-forca"])!.modules).toEqual(["forca"]);
    expect(supportsAssembly(COMPONENT_BY_ID["tomada-piso"])).toBe(false);
  });

  it("telecom e TV dividem caixa; com módulos elétricos, não", () => {
    expect(assemblyProblem(A("embutida", "4x2", "dados", "tv"))).toBeNull();
    expect(assemblyProblem(A("embutida", "4x2", "dados", "tomada-10a"))).toMatch(/separadas/);
  });

  it("componente da caixa: tomada pela altura, depois força, interruptor, dados e TV", () => {
    expect(componentForAssembly(A("embutida", "4x2", "int-simples", "tomada-10a"), 300)).toBe("tomada-baixa");
    expect(componentForAssembly(A("embutida", "4x2", "tomada-20a"), 1100)).toBe("tomada-media");
    expect(componentForAssembly(A("embutida", "4x2", "tomada-10a"), 2000)).toBe("tomada-alta");
    expect(componentForAssembly(A("embutida", "4x2", "forca"), 300)).toBe("ponto-forca");
    expect(componentForAssembly(A("embutida", "4x2", "int-paralelo"), 1100)).toBe("interruptor-paralelo");
    expect(componentForAssembly(A("embutida", "4x2", "tv", "dados"), 300)).toBe("ponto-dados");
    expect(componentForAssembly(A("embutida", "4x2", "tv"), 300)).toBe("ponto-tv");
  });

  it("quantitativo de caixas, placas e módulos", () => {
    const rows = deviceMaterials([A("embutida", "4x2", "tomada-10a", "int-simples"), A("aparente", "4x4", "tomada-20a", "tomada-20a"), A("embutida", "4x2", "tomada-10a")]);
    const q = (d: string) => rows.find((r) => r.description === d)?.quantity;
    expect(q("Caixa 4×2 embutida")).toBe(2);
    expect(q("Condulete duplo aparente")).toBe(1);
    expect(q("Módulo: Tomada 2P+T 10 A")).toBe(2);
    expect(q("Módulo: Tomada 2P+T 20 A")).toBe(2);
    expect(q("Módulo: Interruptor simples")).toBe(1);
  });
});

describe("símbolo e legenda", () => {
  const polys = (sym: ReturnType<typeof assemblySymbol>) => sym.prims.filter((p) => p.t === "poly");
  const lines = (sym: ReturnType<typeof assemblySymbol>) => sym.prims.filter((p) => p.t === "line");
  it("caixa em tamanho real dentro da parede (1:50 → 4×2 1×1 mm, 4×4 2×1 mm); 4×2 com um risco; 4×4 bifurcada", () => {
    const a = assemblySymbol(A("embutida", "4x2", "tomada-10a"), 300);
    const caixa = polys(a)[0];
    expect(caixa.t === "poly" && caixa.pts).toEqual([[-0.5, -1], [0.5, -1], [0.5, 0], [-0.5, 0]]);
    expect(lines(a)).toEqual([{ t: "line", a: [0, 0], b: [0, 3 * K] }]);
    const b = assemblySymbol(A("embutida", "4x4", "tomada-10a", "tomada-10a"), 300);
    const c4 = polys(b)[0];
    expect(c4.t === "poly" && c4.pts[1][0] - c4.pts[0][0]).toBe(2);
    expect(lines(b)).toEqual([
      { t: "line", a: [0, 0], b: [0, 1.5 * K] },
      { t: "line", a: [-2.5 * K, 1.5 * K], b: [2.5 * K, 1.5 * K] },
      { t: "line", a: [-2.5 * K, 1.5 * K], b: [-2.5 * K, 3 * K] },
      { t: "line", a: [2.5 * K, 1.5 * K], b: [2.5 * K, 3 * K] },
    ]);
    // A caixa não muda com a escala: 1:100 → 0,5 mm de papel = 5 cm reais.
    const c100 = polys(assemblySymbol(A("embutida", "4x2", "tomada-10a"), 300, 100))[0];
    expect(c100.t === "poly" && c100.pts[2]).toEqual([0.25, 0]);
  });
  it("tomadas: triângulo a partir da ponta do risco; 20 A com círculo; altura pelo preenchimento", () => {
    const baixa = assemblySymbol(A("embutida", "4x2", "tomada-10a"), 300);
    const tri = polys(baixa)[1];
    expect(tri.t === "poly" && Math.min(...tri.pts.map((p) => p[1]))).toBeCloseTo(3 * K);
    expect(polys(baixa).some((p) => p.t === "poly" && p.fill)).toBe(false);
    const media = assemblySymbol(A("embutida", "4x2", "tomada-10a"), 1100);
    expect(lines(media)).toHaveLength(2); // risco da caixa + risco no meio do triângulo
    const alta = assemblySymbol(A("embutida", "4x2", "tomada-10a"), 2000);
    expect(polys(alta).filter((p) => p.t === "poly" && p.fill)).toHaveLength(1);
    const t20 = assemblySymbol(A("embutida", "4x2", "tomada-20a"), 300);
    expect(t20.prims.filter((p) => p.t === "circle")).toHaveLength(1);
  });
  it("interruptores com a letra, força com X, telecom invertida, TV com círculo no centro, condulete com diagonal", () => {
    const sw = assemblySymbol(A("embutida", "4x4", "int-simples", "int-paralelo", "int-intermediario", "int-bipolar", "int-campainha"), 1100);
    expect(sw.prims.filter((p) => p.t === "text").map((p) => p.t === "text" && p.text)).toEqual(["S", "P", "I", "B", "C"]);
    expect(sw.prims.find((p) => p.t === "text")).toMatchObject({ height: expect.closeTo(1.25) }); // letra de 1,25 mm em 1:50
    const f = assemblySymbol(A("embutida", "4x2", "forca"), 1100);
    expect(polys(f).filter((p) => p.t === "poly" && p.fill)).toHaveLength(2);
    const d = assemblySymbol(A("embutida", "4x2", "dados"), 300);
    const tri = polys(d)[1];
    // ápice embaixo, na ponta do risco
    expect(tri.t === "poly" && tri.pts[2]).toEqual([0, 3 * K]);
    const tv = assemblySymbol(A("embutida", "4x2", "tv"), 300);
    expect(tv.prims.filter((p) => p.t === "circle")).toHaveLength(2);
    const ap = assemblySymbol(A("aparente", "4x2", "tomada-10a"), 300);
    expect(lines(ap)).toContainEqual({ t: "line", a: [-0.5, 0], b: [0.5, 1] });
    // Condulete aparente fica fora da parede (no ambiente); a caixa embutida, dentro dela.
    const apBox = polys(ap)[0];
    expect(apBox.t === "poly" && apBox.pts).toEqual([[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]);
    expect(ap.description).toContain('Cj. 4x2" aparente (condulete) com');
    expect(assemblySymbol(A("embutida", "4x2", "tomada-10a", "tomada-20a", "int-paralelo"), 1100).description).toBe(
      'Cj. 4x2" com 1 tomada 2P+T 10A, 1 tomada 2P+T 20A e 1 interruptor paralelo, h = média.',
    );
    expect(assemblySymbol(A("embutida", "4x2", "tomada-10a", "tomada-10a"), 1100).description).toBe('Cj. 4x2" com 2 tomadas 2P+T 10A, h = média.');
    expect(assemblySymbol(A("embutida", "4x4", "int-simples", "int-simples", "int-paralelo"), 1300).description).toBe(
      'Cj. 4x4" com 2 interruptores simples e 1 interruptor paralelo, h = 1300 mm.',
    );
  });
});

describe("ponto com montagem", () => {
  const p: PlacedPoint = {
    id: -1,
    guid: newGuid(),
    componentId: "tomada-media",
    tag: "T1",
    position: [1, 1.1, 2],
    rotation: 0,
    height: 1100,
    refLevel: 0,
    storey: "Térreo",
    system: "Tomadas",
    params: { Potência: 600 },
    assembly: A("aparente", "4x4", "tomada-10a", "tomada-10a", "int-simples"),
  };
  it("tamanho, propriedades e elemento refletem a caixa", () => {
    const def = COMPONENT_BY_ID["tomada-media"];
    const bb = pointBBox(p, def);
    expect(bb.max[2] - bb.min[2]).toBeCloseTo(0.055);
    const props = Object.fromEntries(pointProperties(p)[0].values.map((v) => [v.name, v.value]));
    expect(props.Caixa).toBe("Condulete duplo aparente");
    expect(props["Módulos"]).toBe("2× Tomada 2P+T 10 A + Interruptor simples (3/6)");
    expect(pointToElement(p).size).toBe("Condulete duplo aparente");
  });
  it("salva e reabre a montagem", () => {
    const cs = new CoordinateSystem([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const json = JSON.parse(JSON.stringify(serializePoints([p], cs, null)));
    expect(json.pontos[0].montagem).toEqual({ instalacao: "aparente", caixa: "4x4", modulos: ["tomada-10a", "tomada-10a", "int-simples"] });
    expect(deserializePoints(json, cs)[0].assembly).toEqual(p.assembly);
  });
});

describe("escala dos símbolos de ponto em caixa", () => {
  it("segue a tabela de ampliação e interpola", async () => {
    const { assemblyScaleFactor, assemblyPaperFactor } = await import("../src/core/plan/symbols");
    expect(assemblyScaleFactor(50)).toBe(1);
    expect(assemblyScaleFactor(100)).toBeCloseTo(2);
    expect(assemblyScaleFactor(500)).toBeCloseTo(8);
    expect(assemblyScaleFactor(150)).toBeCloseTo(2.25 + (0.75 * 25) / 75);
    expect(assemblyPaperFactor(25)).toBe(1);
    expect(assemblyPaperFactor(100)).toBeCloseTo(1);
  });
});
