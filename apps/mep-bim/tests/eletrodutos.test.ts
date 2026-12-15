import { describe, expect, it } from "vitest";
import {
  boxSitesForRun,
  boxSpec,
  conduitElevation,
  curveEquivalent,
  longestStretch,
  maxLengthFor,
  nominalInches,
  pullBoxes,
  rowLength,
  typeAllowed,
  DEFAULT_INSTALL_SETTINGS,
  normalizeInstall,
  wallOffset,
  withInstallDefaults,
  type ConduitInstall,
} from "../src/core/conduits";
import { newGuid } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, runFittings, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";

function conduit(vertices: Vec3[], typeId = "eletroduto-pvc", sizeLabel?: string, install?: ConduitInstall): Run {
  const t = RUN_TYPE_BY_ID[typeId];
  const size = t.sizes.find((s) => s.label === (sizeLabel ?? t.defaultSize))!;
  return { id: newRunId(), guid: newGuid(), typeId, tag: "ELD-1", size, system: "", slope: 0, vertices, params: {}, install };
}
const size = (typeId: string, label: string) => RUN_TYPE_BY_ID[typeId].sizes.find((s) => s.label === label)!;
const T = (id: string) => RUN_TYPE_BY_ID[id];

describe("limites entre caixas de passagem", () => {
  it("15 m reto, 12 m com 1 curva, 9 m com 2", () => {
    expect([0, 1, 2].map(maxLengthFor)).toEqual([15, 12, 9]);
    expect(curveEquivalent(90)).toBe(1);
    expect(curveEquivalent(45)).toBe(0.5);
  });

  it("trecho reto de 40 m: caixas a cada 15 m", () => {
    const r = conduit([[0, 3, 0], [40, 3, 0]]);
    const sites = boxSitesForRun(r);
    expect(sites.map((s) => s.position[0])).toEqual([15, 30]);
    expect(longestStretch(r, sites).length).toBeCloseTo(15);
  });

  it("com uma curva o limite cai para 12 m", () => {
    // 5 m, curva, 10 m: total 15 m > 12 m com 1 curva → caixa na curva
    const r = conduit([[0, 3, 0], [5, 3, 0], [5, 3, 10]]);
    const sites = boxSitesForRun(r);
    expect(sites).toHaveLength(1);
    expect(sites[0].position).toEqual([5, 3, 0]);
    // 4 m, curva, 7 m = 11 m ≤ 12 m: não precisa
    expect(boxSitesForRun(conduit([[0, 3, 0], [4, 3, 0], [4, 3, 7]]))).toHaveLength(0);
  });

  it("no máximo 2 curvas: a 3ª curva leva caixa", () => {
    const r = conduit([[0, 3, 0], [1, 3, 0], [1, 3, 1], [2, 3, 1], [2, 3, 2]]); // 3 curvas em 4 m
    const sites = boxSitesForRun(r);
    expect(sites).toHaveLength(1);
    expect(sites[0].position).toEqual([2, 3, 1]);
  });

  it("subida da tomada até o teto conta como curva", () => {
    // sobe 2,5 m, curva, anda 10 m: 12,5 m > 12 m → caixa no teto, junto ao canto da subida, no
    // trecho horizontal (a 20 cm), para o eletroduto entrar e sair pelas laterais da caixa
    const r = conduit([[0, 0.3, 0], [0, 2.8, 0], [10, 2.8, 0]]);
    const sites = boxSitesForRun(r);
    expect(sites).toHaveLength(1);
    expect(sites[0].position.map((x) => +x.toFixed(6))).toEqual([0.2, 2.8, 0]);
    // sobe 2,5 m e anda 9 m = 11,5 m com 1 curva: sem caixa
    expect(boxSitesForRun(conduit([[0, 0.3, 0], [0, 2.8, 0], [9, 2.8, 0]]))).toHaveLength(0);
  });
});

describe("dimensão das caixas", () => {
  it("afastamento de metade da maior bitola, arredondado a 10 mm; meia bitola nas pontas", () => {
    // 50 + 75: 25 + 50 + 40 + 75 + 37,5 = 227,5
    expect(rowLength([50, 75])).toBeCloseTo(227.5);
    expect(rowLength([25])).toBe(50);
  });

  it("laje: octogonal 4×4 quando cabe; senão caixa maior", () => {
    const one = boxSpec([{ size: size("eletroduto-flexivel", "Ø25"), type: T("eletroduto-flexivel") }], { mode: "laje" });
    expect(one.kind).toBe("octogonal-pvc");
    const two = boxSpec(
      [
        { size: size("eletroduto-pvc", "Ø50"), type: T("eletroduto-pvc") },
        { size: size("eletroduto-pvc", "Ø75"), type: T("eletroduto-pvc") },
      ],
      { mode: "laje" },
    );
    expect(two.kind).toBe("pvc-embutir");
    expect(two.dims[0]).toBe(250);
  });

  it("piso interno: ferro fundido 4×4 até 1\"; acima, alvenaria (mín. 30×30×40)", () => {
    expect(boxSpec([{ size: size("eletroduto-pvc", "Ø32"), type: T("eletroduto-pvc") }], { mode: "piso" }).kind).toBe("ferro-fundido");
    const big = boxSpec([{ size: size("eletroduto-pvc", "Ø40"), type: T("eletroduto-pvc") }], { mode: "piso" });
    expect(big.kind).toBe("alvenaria");
    expect(big.dims).toEqual([300, 300, 400]);
    expect(boxSpec([{ size: size("eletroduto-pvc", "Ø40"), type: T("eletroduto-pvc") }], { mode: "piso", floorLarge: "parede" }).kind).toBe("parede");
  });

  it("externa em alvenaria: em fileira ou em 2 camadas (caixas de 180 cm)", () => {
    const tubos = Array.from({ length: 6 }, () => ({ size: size("eletroduto-pead", "Ø110"), type: T("eletroduto-pead") }));
    const linha = boxSpec(tubos, { mode: "piso", external: true });
    const matriz = boxSpec(tubos, { mode: "piso", external: true, matrix: { cols: 3, rows: 2 } });
    expect(linha.dims).toEqual([1200, 1200, 1400]);
    expect(linha.layers).toBe(1);
    expect(matriz.dims).toEqual([1000, 1000, 1800]);
    expect(matriz.layers).toBe(2);
  });

  it("aparente: PVC de sobrepor; aço até 1\" condulete, até 2\" caixa metálica", () => {
    const ap: ConduitInstall = { mode: "laje-aparente" };
    expect(boxSpec([{ size: size("eletroduto-pvc", "Ø25"), type: T("eletroduto-pvc") }], ap).kind).toBe("pvc-sobrepor");
    const c = boxSpec([{ size: size("eletroduto-aco", '1"'), type: T("eletroduto-aco") }, { size: size("eletroduto-aco", '3/4"'), type: T("eletroduto-aco") }], ap);
    expect(c.kind).toBe("condulete");
    expect(c.count).toBe(2);
    expect(boxSpec([{ size: size("eletroduto-aco", '2"'), type: T("eletroduto-aco") }], ap).kind).toBe("metalica");
  });

  it("caixa de teto com tubos na vertical troca largura e altura", () => {
    const tubos = [
      { size: size("eletroduto-pvc", "Ø50"), type: T("eletroduto-pvc") },
      { size: size("eletroduto-pvc", "Ø75"), type: T("eletroduto-pvc") },
    ];
    const h = boxSpec(tubos, { mode: "laje-aparente", layout: "horizontal" });
    const v = boxSpec(tubos, { mode: "laje-aparente", layout: "vertical" });
    expect(h.required).toEqual([v.required[1], v.required[0]]);
  });

  it("polegadas nominais", () => {
    expect(nominalInches(size("eletroduto-aco", '1.1/2"'))).toBe(1.5);
    expect(nominalInches(size("eletroduto-aco", '3/4"'))).toBe(0.75);
    expect(nominalInches(size("eletroduto-pvc", "Ø32"))).toBe(1);
  });
});

describe("instalação", () => {
  it("flexível só embutido; aparente exige rígido", () => {
    expect(typeAllowed(T("eletroduto-flexivel"), "laje-aparente")).toBe(false);
    expect(typeAllowed(T("eletroduto-flexivel"), "alvenaria-aparente")).toBe(false);
    expect(typeAllowed(T("eletroduto-flexivel"), "alvenaria")).toBe(true);
    expect(typeAllowed(T("eletroduto-pead"), "piso")).toBe(true);
    expect(typeAllowed(T("eletroduto-aco"), "entreforro")).toBe(true);
  });

  it("cota do eixo por instalação, com as medidas do empreendimento", () => {
    const s = DEFAULT_INSTALL_SETTINGS;
    // Térreo: face superior a 20 cm do piso acabado dentro da edificação e a 60 cm fora dela.
    expect(conduitElevation({ mode: "piso" }, 0, 2.9, 25, s)).toBeCloseTo(-0.2125);
    expect(conduitElevation({ mode: "piso", external: true }, 0, 2.9, 25, s)).toBeCloseTo(-0.6125);
    // Pavimento com nível abaixo: embutido na laje de piso (face inferior 30 mm acima da face inferior da laje).
    expect(conduitElevation({ mode: "piso" }, 3, 5.9, 25, s, 2.85)).toBeCloseTo(2.85 + 0.0425);
    // Arquivo antigo com a profundidade única de 600 mm: passa a 200 mm dentro e 600 mm fora.
    expect(withInstallDefaults({ piso: { profundidade: 600 } }).piso).toEqual({ profundidade: 200, externa: 600 });
    expect(conduitElevation({ mode: "canaleta" }, 0, 2.9, 25, s)).toBeCloseTo(-0.04);
    expect(conduitElevation({ mode: "canaleta" }, 0, 2.9, 25, { ...s, canaleta: { ...s.canaleta, local: "parede" } })).toBeCloseTo(0.3);
    expect(conduitElevation({ mode: "alvenaria" }, 0, 2.9, 25, { ...s, alvenaria: { altura: 2200, profundidade: 30 } })).toBeCloseTo(2.2);
    expect(conduitElevation({ mode: "alvenaria-aparente" }, 0, 2.9, 25, s)).toBeCloseTo(0.3);
    expect(conduitElevation({ mode: "entreforro" }, 0, 2.9, 40, s)).toBeCloseTo(2.75);
    expect(conduitElevation({ mode: "entreforro" }, 0, 2.9, 40, { ...s, entreforro: { referencia: "forro", distancia: 100, forroAltura: 2600 } })).toBeCloseTo(2.7);
    // Aparente no teto: face superior a 10 cm da laje; embutido na laje: face inferior 3 cm acima da face inferior.
    expect(conduitElevation({ mode: "laje-aparente" }, 0, 2.9, 40, s)).toBeCloseTo(2.78);
    expect(conduitElevation({ mode: "laje" }, 0, 2.9, 25, s)).toBeCloseTo(2.9425);
    expect(conduitElevation({ mode: "livre", height: 1.7 }, 0, 2.9, 25, s)).toBeCloseTo(1.7);
  });

  it("parede: embutido fica dentro da parede; aparente e canaleta perimetral, fora", () => {
    const s = DEFAULT_INSTALL_SETTINGS;
    expect(wallOffset({ mode: "alvenaria" }, 25, s)).toBeCloseTo(-0.03);
    expect(wallOffset({ mode: "alvenaria-aparente" }, 25, s)).toBeCloseTo(0.0175);
    expect(wallOffset({ mode: "laje" }, 25, s)).toBeNull();
  });

  it("lê instalações de arquivos antigos", () => {
    expect(normalizeInstall({ mode: "aparente", apparentRef: "entreforro" })?.mode).toBe("entreforro");
    expect(normalizeInstall({ mode: "aparente" })?.mode).toBe("laje-aparente");
    expect(normalizeInstall({ mode: "piso", external: true })).toEqual({ mode: "piso", external: true });
    expect(withInstallDefaults({ piso: { profundidade: 80 } }).piso.profundidade).toBe(80);
    expect(withInstallDefaults({}).laje.profundidade).toBe(30);
    expect(withInstallDefaults({}).redes.terraEsgoto).toBe(600);
  });

  it("caixa embutida na alvenaria: PVC de embutir", () => {
    expect(boxSpec([{ size: size("eletroduto-pvc", "Ø25"), type: T("eletroduto-pvc") }], { mode: "alvenaria" }).kind).toBe("pvc-embutir");
  });

  it("flexível não leva curva em mudança de direção na horizontal, só na subida", () => {
    const r = conduit([[0, 0.3, 0], [0, 2.9, 0], [3, 2.9, 1], [6, 2.9, 0]], "eletroduto-flexivel");
    const curvas = runFittings([r]).filter((f) => f.kind === "curva");
    expect(curvas).toHaveLength(1);
    expect(curvas[0].position).toEqual([0, 2.9, 0]);
  });
});

describe("caixas do projeto", () => {
  it("une eletrodutos paralelos na mesma caixa e cria caixa na derivação", () => {
    // Caixa aos 15 m indicada pelo usuário no eletroduto A; o B, paralelo, passa por ela.
    const a = { ...conduit([[0, 3, 0], [20, 3, 0]], "eletroduto-pvc", "Ø25", { mode: "laje-aparente" }), boxesAt: [15] };
    const b = conduit([[0, 3, 0.1], [20, 3, 0.1]], "eletroduto-pvc", "Ø32", { mode: "laje-aparente" });
    const ramal = conduit([[5, 3, 4], [5, 3, 0]], "eletroduto-pvc", "Ø25", { mode: "laje-aparente" });
    const boxes = pullBoxes([a, b, ramal], []);
    const at15 = boxes.find((x) => Math.abs(x.position[0] - 15) < 0.01)!;
    expect(at15.runIds.sort()).toEqual([a.id, b.id].sort());
    expect(boxes.some((x) => x.reasons.includes("derivacao") && Math.abs(x.position[0] - 5) < 0.01)).toBe(true);
    // A ponta livre do ramal (sem ponto locado) também leva caixa.
    expect(boxes.some((x) => x.reasons.includes("extremidade"))).toBe(true);
  });
});

describe("exportação IFC das caixas", () => {
  it("gera IfcJunctionBox que reabre no web-ifc", async () => {
    const { IfcAPI } = await import("web-ifc");
    const { exportPointsIfc } = await import("../src/core/ifcExport");
    const { loadIfc } = await import("../src/ifc/loadIfc");
    const { CoordinateSystem } = await import("../src/core/math");
    const api = new IfcAPI();
    await api.Init();
    const cs = new CoordinateSystem([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const r = { ...conduit([[0, 2.9, 0], [20, 2.9, 0]], "eletroduto-pvc", "Ø25", { mode: "laje-aparente" }), boxesAt: [15] };
    const text = exportPointsIfc([], { modelName: "t.ifc", storeys: [{ name: "Térreo", level: 0 }], cs, runs: [r] });
    expect(text).toContain("IFCJUNCTIONBOX(");
    const m = loadIfc(api, new TextEncoder().encode(text));
    const boxes = m.elements.filter((e) => e.ifcType === "IFCJUNCTIONBOX");
    expect(boxes.length).toBe(3); // 2 pontas livres + 1 aos 15 m
    expect(m.elements.some((e) => e.ifcType === "IFCCABLECARRIERSEGMENT")).toBe(true);
    m.close();
  });
});

describe("arquivo do projeto", async () => {
  const { serializeProject, deserializeProject } = await import("../src/core/project");
  const { CoordinateSystem } = await import("../src/core/math");
  it("grava a instalação de cada eletroduto e as medidas do empreendimento", () => {
    const cs = new CoordinateSystem();
    const r = conduit([[0, 0.3, 0], [3, 0.3, 0]], "eletroduto-pvc", "Ø25", { mode: "alvenaria" });
    const settings = { ...DEFAULT_INSTALL_SETTINGS, alvenaria: { altura: 2200, profundidade: 40 } };
    const file = JSON.parse(JSON.stringify(serializeProject({ points: [], runs: [r], circuits: [], installSettings: settings }, cs, "m.ifc")));
    const back = deserializeProject(file, cs);
    expect(back.runs[0].install?.mode).toBe("alvenaria");
    expect(back.installSettings?.alvenaria).toEqual({ altura: 2200, profundidade: 40 });
    // Arquivo antigo: "aparente" no entreforro vira a nova forma.
    file.trechos[0].instalacao = { mode: "aparente", apparentRef: "entreforro" };
    expect(deserializeProject(file, cs).runs[0].install?.mode).toBe("entreforro");
  });
});

describe("arco por 3 pontos (eletroduto flexível)", () => {
  it("quarto de círculo: passa pelos 3 pontos, fica no raio e vira 1 curva de 90°", async () => {
    const { arcThrough } = await import("../src/core/runs");
    const s = Math.SQRT1_2;
    const v = arcThrough([2, 3, 0], [2 * s, 3, 2 * s], [0, 3, 2]);
    expect(v[0]).toEqual([2, 3, 0]);
    expect(v[v.length - 1]).toEqual([0, 3, 2]);
    for (const p of v) {
      expect(Math.hypot(p[0], p[2])).toBeCloseTo(2);
      expect(p[1]).toBe(3);
    }
    expect(v.length - 1).toBe(12); // 90° em passos de 7,5°
    const r = conduit(v, "eletroduto-flexivel");
    // As cordas somam 82,5° de deflexão (a meia-corda das pontas fica fora): ~1 curva de 90°.
    expect(longestStretch(r, []).curves).toBeCloseTo(82.5 / 90);
    expect(runFittings([r])).toHaveLength(0); // flexível: sem conexões no arco
  });
  it("segue o lado do ponto do meio (arco maior que 180°)", async () => {
    const { arcThrough } = await import("../src/core/runs");
    const v = arcThrough([1, 0, 0], [0, 0, -1], [0, 0, 1]); // 270° passando por baixo
    expect(v.length - 1).toBe(36);
    expect(v.some((p) => p[0] < -0.9)).toBe(true);
  });
  it("pontos alinhados: segmento reto", async () => {
    const { arcThrough } = await import("../src/core/runs");
    expect(arcThrough([0, 0, 0], [1, 0, 0], [2, 0, 0])).toEqual([[0, 0, 0], [2, 0, 0]]);
  });
});
