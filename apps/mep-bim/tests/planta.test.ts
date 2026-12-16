import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { DISCIPLINES } from "../src/core/disciplines";
import { COMPONENT_BY_ID } from "../src/core/library";
import { obbMesh } from "../src/core/obb";
import { BOX_SYMBOL, buildPlan, outlineExit, type PlanInput } from "../src/core/plan/build";
import { pullBoxes } from "../src/core/conduits";
import type { Prim } from "../src/core/plan/drawing";
import { exportDxf } from "../src/core/plan/dxf";
import { chainSegments, cutMesh, polygonArea, type P2 } from "../src/core/plan/section";
import { renderSheet } from "../src/core/plan/sheet";
import { computePlacement, type SurfaceHit } from "../src/core/placement";
import { defaultParams, newGuid, newPointId, storeyForMounting, type PlacedPoint } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import { loadIfc, type LoadedModel } from "../src/ifc/loadIfc";

describe("corte de malhas", () => {
  it("corta uma caixa e fecha o contorno", () => {
    const box = obbMesh({ center: [0, 1, 0], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [2, 1, 0.5] });
    const segs = cutMesh(box.positions, box.indices, 1.2);
    const chains = chainSegments(segs.map(({ a, b }): [P2, P2] => [[a[0], a[2]], [b[0], b[2]]]));
    expect(chains).toHaveLength(1);
    expect(chains[0].closed).toBe(true);
    expect(chains[0].points).toHaveLength(4); // vértices colineares removidos
    expect(Math.abs(polygonArea(chains[0].points))).toBeCloseTo(4 * 1);
    expect(cutMesh(box.positions, box.indices, 5)).toHaveLength(0);
  });

  it("cadeias abertas quando a malha não é fechada", () => {
    const chains = chainSegments([
      [[0, 0], [1, 0]],
      [[1, 0], [1, 1]],
    ]);
    expect(chains).toEqual([{ points: [[0, 0], [1, 0], [1, 1]], closed: false }]);
  });
});

let model: LoadedModel;
beforeAll(async () => {
  const api = new IfcAPI();
  await api.Init();
  model = loadIfc(api, new Uint8Array(readFileSync(join(__dirname, "..", "samples", "exemplo-mep.ifc"))));
});

function point(componentId: string, ifc: Vec3, ifcNormal: Vec3, tag: string, params: Record<string, string | number> = {}): PlacedPoint {
  const cs = model.coordinates;
  const o = cs.ifcToWorld([0, 0, 0]);
  const hit: SurfaceHit = { point: cs.ifcToWorld(ifc), normal: cs.ifcToWorld(ifcNormal).map((v, i) => v - o[i]) as Vec3 };
  const def = COMPONENT_BY_ID[componentId];
  const pl = computePlacement(def, hit, { height: def.defaultHeight, rotation: 0, snap: 0, floorLevel: model.storeyLevels[0].level });
  return {
    id: newPointId(), guid: newGuid(), componentId, tag, position: pl.position, rotation: pl.rotation, height: def.defaultHeight,
    refLevel: pl.refLevel, storey: storeyForMounting(def.mounting, pl.refLevel, model.storeyLevels), system: def.system,
    params: { ...defaultParams(def), ...params },
  };
}

function run(typeId: string, ifcVertices: Vec3[], tag: string, params: Record<string, string | number> = {}): Run {
  const t = RUN_TYPE_BY_ID[typeId];
  return {
    id: newRunId(), guid: newGuid(), typeId, tag, size: t.sizes.find((s) => s.label === t.defaultSize)!, system: t.system, slope: 0,
    vertices: ifcVertices.map((v) => model.coordinates.ifcToWorld(v)), params,
  };
}

function input(extra: Partial<PlanInput> = {}): PlanInput {
  return {
    elements: model.elements,
    meshes: new Map(model.meshes.map((m) => [m.expressID, m])),
    cs: model.coordinates,
    storeyLevels: model.storeyLevels,
    storey: "Térreo",
    cutHeight: 1.2,
    points: [],
    runs: [],
    scale: 50,
    disciplines: new Set(DISCIPLINES.map((d) => d.id)),
    labels: { tags: true, circuits: true, power: true, sizes: true },
    ...extra,
  };
}

const byLayer = (prims: Prim[], layer: string) => prims.filter((p) => p.layer === layer);

describe("planta do pavimento", () => {
  it("corta as paredes com hachura nas coordenadas do projeto", () => {
    const d = buildPlan(input());
    const walls = byLayer(d.prims, "ARQ-CORTE").filter((p): p is Extract<Prim, { t: "poly" }> => p.t === "poly");
    expect(walls).toHaveLength(3);
    expect(walls.every((w) => w.closed && w.fill)).toBe(true);
    const areas = walls.map((w) => Math.abs(polygonArea(w.pts))).sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(0.15 * 5.85, 3); // parede interna
    expect(areas[2]).toBeCloseTo(10 * 0.15, 3);
    // Parede sul: y entre −0,075 e 0,075 m no projeto
    const south = walls.find((w) => Math.abs(Math.abs(polygonArea(w.pts)) - 1.5) < 1e-3 && w.pts.every((p) => Math.abs(p[1]) < 0.08));
    expect(south).toBeDefined();
    // Laje do 1º pavimento (estrutura) não cruza o corte do térreo
    expect(byLayer(d.prims, "EST-CORTE")).toHaveLength(0);
  });

  it("mostra MEP do IFC do pavimento cortado na meia altura", () => {
    const d = buildPlan(input());
    const hid = byLayer(d.prims, "HID-IFC");
    expect(hid.length).toBeGreaterThan(0);
    const pav1 = buildPlan(input({ storey: "1º Pavimento" }));
    expect(byLayer(pav1.prims, "HID-IFC").length).toBeGreaterThan(0);
    expect(byLayer(pav1.prims, "HVAC-IFC")).toHaveLength(0); // duto só no térreo
  });

  it("símbolos e etiquetas dos pontos locados", () => {
    const t1 = point("tomada-alta", [6.925, 2, 1], [-1, 0, 0], "T1", { Circuito: "C3", Potência: 600 });
    const l1 = point("lum-embutir-6060", [3, 3, 3.0], [0, 0, -1], "L1", { Circuito: "C1" });
    const d = buildPlan(input({ points: [t1, l1] }));
    const pts = byLayer(d.prims, "ELE-PONTOS");
    // Tomada alta: triângulo cheio apoiado na face da parede (x = 6,925), voltado para −X
    const triangle = pts.find((p) => p.t === "poly" && p.id === t1.id && p.pts.length === 3 && p.fill) as Extract<Prim, { t: "poly" }>;
    expect(triangle).toBeDefined();
    const xs = triangle.pts.map((p) => p[0]).sort((a, b) => a - b);
    expect(xs[2]).toBeCloseTo(6.925, 3); // base na face
    expect(xs[0]).toBeLessThan(6.925 - 0.1); // vértice para dentro do ambiente (3,6 mm × 50 ≈ 0,156 m)
    // Luminária: contorno real 600 × 600 mm
    const fp = pts.find((p) => p.t === "poly" && p.id === l1.id && p.pts.length === 4) as Extract<Prim, { t: "poly" }>;
    expect(Math.abs(polygonArea(fp.pts))).toBeCloseTo(0.36, 4);
    const texts = byLayer(d.prims, "ELE-TEXTOS").map((p) => (p.t === "text" ? p.text : ""));
    expect(texts).toContain("T1 · 600VA · C3");
    expect(texts).toContain("L1 · 40W · C1");
    expect(d.legend.map((l) => l.key)).toEqual(expect.arrayContaining(["tomada-alta", "lum-embutir-6060"]));
    expect(d.legend.find((l) => l.key === "tomada-alta")!.label).toBe("Tomada alta 2P+T (h = 2000 mm)");
    // Identificação opcional: linha própria, 1,8 mm de papel, abaixo da etiqueta
    const t2 = point("tomada-alta", [6.925, 4, 1], [-1, 0, 0], "T2", { Circuito: "C4", Potência: 600, Identificação: "Geladeira" });
    const d2 = buildPlan(input({ points: [t2] }));
    const tx = byLayer(d2.prims, "ELE-TEXTOS").filter((p) => p.t === "text") as Extract<Prim, { t: "text" }>[];
    expect(tx.map((t) => t.text)).toEqual(["T2 · 600VA · C4", "Geladeira"]);
    expect(tx[1].height).toBeCloseTo(1.8 * 0.05);
    expect(Math.hypot(tx[1].p[0] - tx[0].p[0], tx[1].p[1] - tx[0].p[1])).toBeCloseTo(1.5 * 1.8 * 0.05);
    // Outro pavimento não mostra os pontos do térreo
    expect(byLayer(buildPlan(input({ storey: "1º Pavimento", points: [t1] })).prims, "ELE-PONTOS")).toHaveLength(0);
  });

  it("trechos: tracejado no piso, contínuo no teto, eletrocalha com largura, subidas e descidas", () => {
    const teto = run("eletroduto-pvc", [[1, 2, 0.3], [1, 2, 2.8], [5, 2, 2.8]], "ELD-1", { Circuito: "C2" });
    const piso = run("eletroduto-pvc", [[1, 4, 0.1], [5, 4, 0.1]], "ELD-2");
    const calha = run("eletrocalha", [[0.5, 5, 2.6], [6, 5, 2.6]], "ELC-1");
    const d = buildPlan(input({ runs: [teto, piso, calha] }));
    const lines = byLayer(d.prims, "ELE-TRECHOS");
    const tetoLine = lines.find((p) => p.t === "line" && Math.abs(p.a[1] - 2) < 1e-6) as Extract<Prim, { t: "line" }>;
    const pisoLine = lines.find((p) => p.t === "line" && Math.abs(p.a[1] - 4) < 1e-6) as Extract<Prim, { t: "line" }>;
    expect(tetoLine.dashed).toBeFalsy();
    expect(pisoLine.dashed).toBe(true);
    const calhaPoly = lines.find((p) => p.t === "poly" && p.closed) as Extract<Prim, { t: "poly" }>;
    expect(Math.abs(polygonArea(calhaPoly.pts))).toBeCloseTo(5.5 * 0.2, 4);
    // Subida do ponto (0,3 m) até o teto: no início do trecho horizontal o eletroduto desce até a tomada
    const marks = lines.filter((p) => p.t === "circle");
    expect(marks.length).toBeGreaterThan(0);
    expect(d.legend.map((l) => l.key)).toEqual(expect.arrayContaining(["eletroduto-pvc-teto-Iluminação e tomadas", "eletroduto-pvc-piso-Iluminação e tomadas", "eletrocalha-teto-Alimentadores", "riser-down"]));
    const texts = byLayer(d.prims, "ELE-TEXTOS").map((p) => (p.t === "text" ? p.text : ""));
    expect(texts).toContain("ELD-1 Ø25 C2");
  });

  it("real com símbolos: a tomada leva o símbolo além da peça em tamanho real", () => {
    const t1 = point("tomada-baixa", [6.925, 4, 0.3], [-1, 0, 0], "T1");
    const count = (extra: Partial<PlanInput>) => byLayer(buildPlan(input({ points: [t1], ...extra })).prims, "ELE-PONTOS").length;
    const sim = count({});
    const real = count({ mepStyle: "real" });
    const both = count({ mepStyle: "real", realSymbols: true });
    expect(both).toBe(real + sim);
  });

  it("curva do eletroduto na planta igual à do 3D (recuo e raio de 1,5 × D), simbólica e real", () => {
    const r1 = run("eletroduto-pvc", [[1, 2, 2.8], [4, 2, 2.8], [4, 5, 2.8]], "ELD-9");
    const D = r1.size.width / 1000;
    const R = 1.5 * D;
    const lines = byLayer(buildPlan(input({ runs: [r1] })).prims, "ELE-TRECHOS");
    const straight = lines.filter((p) => p.t === "line") as Extract<Prim, { t: "line" }>[];
    const first = straight.find((l) => Math.abs(l.a[1] - 2) < 1e-6 && Math.abs(l.b[1] - 2) < 1e-6)!;
    expect(Math.max(first.a[0], first.b[0])).toBeCloseTo(4 - R, 4);
    const arc = lines.find((p) => p.t === "poly" && !p.closed) as Extract<Prim, { t: "poly" }>;
    expect(arc.pts.length).toBeGreaterThan(4);
    // Todos os pontos do arco a R do centro da curva.
    const c = arc.pts[0][1] > arc.pts[arc.pts.length - 1][1] ? [4 - R, 2 - R] : [4 - R, 2 + R];
    for (const p of arc.pts) expect(Math.hypot(p[0] - c[0], p[1] - c[1])).toBeCloseTo(R, 4);
    // Real: a faixa passa pela curva (mais de 4 pontos no eixo).
    const real = buildPlan(input({ runs: [r1], mepStyle: "real" }));
    const eixo = byLayer(real.prims, "ELE-EIXOS").find((p) => p.t === "poly") as Extract<Prim, { t: "poly" }>;
    expect(eixo.pts.length).toBeGreaterThan(6);
  });

  it("eletroduto para na linha externa da caixa de passagem e do ponto de teto, sem invadir o símbolo", () => {
    const r1 = run("eletroduto-pvc", [[1, 2, 2.8], [5, 2, 2.8]], "ELD-1");
    r1.install = { mode: "laje" } as Run["install"];
    const boxes = pullBoxes([r1], []);
    expect(boxes.length).toBe(2);
    const d = buildPlan(input({ runs: [r1], boxes }));
    const line = byLayer(d.prims, "ELE-TRECHOS").find((p) => p.t === "line") as Extract<Prim, { t: "line" }>;
    const cut = outlineExit(BOX_SYMBOL[boxes[0].spec.kind], [1, 0]) * 0.05; // mm de papel × 1:50
    expect(cut).toBeGreaterThan(0.05);
    expect(Math.min(line.a[0], line.b[0])).toBeCloseTo(1 + cut, 4);
    expect(Math.max(line.a[0], line.b[0])).toBeCloseTo(5 - cut, 4);

    // Caixa de passagem locada no teto (quadrado com X): o trecho para no lado do quadrado.
    const cp = point("caixa-passagem-teto", [3, 6, 3], [0, 0, -1], "CP-9");
    const c = model.coordinates.worldToIfc(cp.position);
    const r2 = run("eletroduto-pvc", [[1, c[1], 2.8], [c[0], c[1], 2.8]], "ELD-2"); // logo acima da caixa
    r2.install = { mode: "entreforro", layout: "horizontal" }; // entreforro: caixa 4×4 (quadrado com X)
    const d2 = buildPlan(input({ runs: [r2], points: [cp] }));
    const l2 = byLayer(d2.prims, "ELE-TRECHOS").find((p) => p.t === "line") as Extract<Prim, { t: "line" }>;
    const sq = byLayer(d2.prims, "ELE-PONTOS").find((p) => p.t === "poly") as Extract<Prim, { t: "poly" }>;
    const xs = sq.pts.map((q) => q[0]);
    const end = l2.a[0] > l2.b[0] ? l2.a : l2.b;
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2.6 * 0.05, 6);
    expect(end[0]).toBeCloseTo(Math.min(...xs), 6);
  });

  it("caixa octogonal na laje: octógono de 100 mm em tamanho real; o eletroduto para na face", () => {
    const co = point("caixa-octogonal-laje", [3, 6, 3], [0, 0, -1], "CO1");
    const c = model.coordinates.worldToIfc(co.position);
    const r = run("eletroduto-pvc", [[1, c[1], 2.8], [c[0], c[1], 2.8]], "ELD-3");
    const d = buildPlan(input({ runs: [r], points: [co] }));
    const oct = byLayer(d.prims, "ELE-PONTOS").find((p) => p.t === "poly" && p.id === co.id) as Extract<Prim, { t: "poly" }>;
    expect(oct.pts).toHaveLength(9);
    const xs = oct.pts.map((q) => q[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.1, 3); // 100 mm entre faces
    const l = byLayer(d.prims, "ELE-TRECHOS").find((p) => p.t === "line") as Extract<Prim, { t: "line" }>;
    expect(Math.max(l.a[0], l.b[0])).toBeCloseTo(c[0] - 0.05, 3);
  });

  it("nome e área dos ambientes no centro", () => {
    const d = buildPlan(input({ spaces: model.spaces }));
    const texts = byLayer(d.prims, "ARQ-AMBIENTES").map((p) => (p.t === "text" ? p.text : ""));
    expect(texts).toEqual(expect.arrayContaining(["SALA TÉCNICA", "101 · 40,07 m²", "DEPÓSITO", "102 · 17,11 m²"]));
    expect(byLayer(buildPlan(input({ spaces: model.spaces, storey: "1º Pavimento" })).prims, "ARQ-AMBIENTES")).toHaveLength(0);
  });

  it("ambientes: 1,8 mm e traço 0,2 nas instalações; 2,5 mm na arquitetura; área pode ser ocultada", () => {
    const texts = (extra: object) => byLayer(buildPlan(input({ spaces: model.spaces, ...extra })).prims, "ARQ-AMBIENTES") as Extract<Prim, { t: "text" }>[];
    const m = 50 / 1000;
    const mep = texts({ roomStyle: "instalacoes" });
    expect(mep.every((t) => Math.abs(t.height - 1.8 * m) < 1e-9 && t.weight === 0.2)).toBe(true);
    const arq = texts({ roomStyle: "arquitetura" });
    expect(arq.find((t) => t.text === "SALA TÉCNICA")!.height).toBeCloseTo(2.5 * m, 9);
    expect(arq.every((t) => t.weight === undefined)).toBe(true);
    const semArea = texts({ roomStyle: "instalacoes", roomAreas: false }).map((t) => t.text);
    expect(semArea).toEqual(expect.arrayContaining(["SALA TÉCNICA", "DEPÓSITO"]));
    expect(semArea.some((t) => t.includes("m²"))).toBe(false);
  });

  it("respeita as disciplinas desligadas", () => {
    const d = buildPlan(input({ disciplines: new Set(["eletrica"]) }));
    expect(d.prims.every((p) => p.layer.startsWith("ELE"))).toBe(true);
  });
});

describe("prancha e DXF", () => {
  const info = { projeto: "Edifício Exemplo", conteudo: "Instalações elétricas — Térreo", responsavel: "Eng. Fulano", data: "01/11/2026", folha: "01/03", revisao: "R00" };

  it("gera SVG em mm com legenda, carimbo e aviso quando não cabe", () => {
    const d = buildPlan(input({ points: [point("tomada-baixa", [6.925, 2, 1], [-1, 0, 0], "T1")] }));
    const a2 = renderSheet(d, "A2", info);
    expect(a2.svg).toMatch(/^<svg [^>]*width="594mm" height="420mm"/);
    expect(a2.fits).toBe(true);
    expect(a2.svg).toContain("LEGENDA");
    expect(a2.svg).toContain("Tomada baixa 2P+T (h = 300 mm)");
    expect(a2.svg).toContain("Edifício Exemplo");
    expect(a2.svg).toContain("1:50");
    expect(a2.svg).toContain(`data-id="${d.prims.find((p) => p.layer === "ELE-PONTOS")!.id}"`);
    expect(renderSheet(d, "A4", info, null, null, "rodape").fits).toBe(false);
    expect(renderSheet({ ...d, scale: 100 }, "A4", info, null, null, "rodape").fits).toBe(true);
  });

  it("DXF R12 válido, em mm, com camadas e textos acentuados escapados", () => {
    const d = buildPlan(input({ points: [point("tomada-alta", [6.925, 2, 1], [-1, 0, 0], "Tomada 1")], runs: [run("eletroduto-pvc", [[1, 4, 0.1], [5, 4, 0.1]], "ELD-2")] }));
    d.prims.push({ t: "text", p: [0, 0], text: "Água", height: 0.1, anchor: "start", layer: "ARQ-TEXTOS", color: "#000" });
    const dxf = exportDxf(d);
    const lines = dxf.trimEnd().split("\r\n");
    expect(lines.length % 2).toBe(0);
    expect(lines.slice(0, 4)).toEqual(["0", "SECTION", "2", "HEADER"]);
    expect(lines.slice(-2)).toEqual(["0", "EOF"]);
    for (let i = 0; i < lines.length; i += 2) expect(Number.isInteger(Number(lines[i].trim()))).toBe(true);
    for (const layer of ["ARQ-CORTE", "ELE-PONTOS", "ELE-TRECHOS"]) expect(dxf).toContain(`\r\n2\r\n${layer}\r\n`);
    expect(dxf).toContain("\\U+00C1gua");
    expect(dxf).toContain("\r\nSOLID\r\n"); // triângulo cheio da tomada alta
    expect(dxf).toContain("\r\n6\r\nDASHED\r\n"); // eletroduto no piso
    // Coordenadas em mm: a parede sul vai de x = 0 a 10000
    expect(dxf).toMatch(/\r\n10\r\n10000\r\n/);
    expect(/[^\x00-\x7F]/.test(dxf)).toBe(false);
  });
});

describe("encaixe em paredes na planta", () => {
  it("face mais próxima, com a normal para o lado do cursor", async () => {
    const { snapToWall, wallEdges } = await import("../src/core/plan/snap");
    const d = buildPlan(input());
    const edges = wallEdges(d.prims);
    // Parede interna: faces em x = 6,925 e 7,075; cursor a oeste dela.
    const west = snapToWall([6.7, 3, 0] as unknown as P2, edges, 0.5)!;
    expect(west.point[0]).toBeCloseTo(6.925, 4);
    expect(west.point[1]).toBeCloseTo(3, 4);
    expect(west.normal[0]).toBeCloseTo(-1);
    const east = snapToWall([7.3, 3], edges, 0.5)!;
    expect(east.point[0]).toBeCloseTo(7.075, 4);
    expect(east.normal[0]).toBeCloseTo(1);
    // Parede sul: face interna em y = 0,075
    const south = snapToWall([3, 0.3], edges, 0.5)!;
    expect(south.point[1]).toBeCloseTo(0.075, 4);
    expect(south.normal[1]).toBeCloseTo(1);
    expect(snapToWall([3, 3], edges, 0.5)).toBeNull();
    // Arestas curtas (topo da parede de 15 cm) não entram
    expect(edges.every((e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) >= 0.25)).toBe(true);
  });
});
