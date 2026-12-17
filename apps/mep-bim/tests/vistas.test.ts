import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import type { Prim } from "../src/core/plan/drawing";
import { buildSection } from "../src/core/plan/elevation";
import { renderSheetViews } from "../src/core/plan/sheet";
import { deserializeProject, serializeProject } from "../src/core/project";
import { CoordinateSystem } from "../src/core/math";
import { viewDrawing } from "../src/core/viewDrawing";
import { viewAngle } from "../src/core/plan/orient";
import {
  applyHalftone,
  clipPrims,
  docPlanOf,
  migrateViews,
  nextViewName,
  viewFilter,
  viewMarkers,
  type ViewDef,
} from "../src/core/views";
import { loadIfc, type LoadedModel } from "../src/ifc/loadIfc";

const line = (layer: string, a: [number, number], b: [number, number]): Prim => ({ t: "line", a, b, weight: 0.25, layer, color: "#d35400" });

describe("vistas: trabalho e documentação", () => {
  it("trabalho mostra tudo; documentação só as disciplinas do projeto e as de referência em meio-tom", () => {
    const work = viewFilter(null, ["eletrica"]);
    expect(work.show.has("hidraulica")).toBe(true);
    const doc = docPlanOf([], "Térreo");
    expect(doc.section).toBe("documentacao");
    const f = viewFilter({ ...doc, refDisciplines: ["hidraulica"] }, ["eletrica"]);
    expect([...f.show].sort()).toEqual(["arquitetura", "eletrica", "estrutura", "hidraulica", "outros"]);
    expect(f.show.has("hvac")).toBe(false);
    const out = applyHalftone([line("ELE-TRECHOS", [0, 0], [1, 0]), line("HID-TRECHOS", [0, 0], [1, 0]), line("ARQ-CORTE", [0, 0], [1, 0])], f);
    expect(out.map((p) => p.color)).toEqual(["#d35400", "#9aa0a6", "#8c8c8c"]);
    // Sem disciplinas definidas: todas as de instalações são do projeto.
    expect(viewFilter(doc, []).show.has("hvac")).toBe(true);
  });

  it("recorta linhas e hachuras na área da ampliação", () => {
    const r = { min: [0, 0] as [number, number], max: [2, 2] as [number, number] };
    const out = clipPrims(
      [
        line("ELE-TRECHOS", [-1, 1], [3, 1]),
        line("ELE-TRECHOS", [5, 5], [6, 6]),
        { t: "poly", pts: [[1, 1], [4, 1], [4, 3], [1, 3]], closed: true, fill: "#aaa", weight: 0.35, layer: "ARQ-CORTE", color: "#222" },
      ],
      r,
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ a: [0, 1], b: [2, 1] });
    const poly = out[1] as Extract<Prim, { t: "poly" }>;
    expect(poly.pts.every(([x, y]) => x >= 0 && x <= 2 && y >= 0 && y <= 2)).toBe(true);
  });

  it("marca ampliações na planta delas e cortes em todas as plantas, e numera os cortes", () => {
    const views: ViewDef[] = [
      { id: "a", name: "Ampliação 1 — Térreo", kind: "ampliacao", section: "documentacao", storey: "Térreo", scale: 25, region: { min: [0, 0], max: [2, 2] } },
      { id: "c", name: "Corte A", kind: "corte", section: "documentacao", storey: "Térreo", scale: 50, cut: { a: [0, 0], b: [5, 0], side: 1, depth: 4 } },
      { id: "w", name: "Corte B", kind: "corte", section: "trabalho", storey: "Térreo", scale: 50, cut: { a: [0, 0], b: [5, 0], side: 1, depth: 4 } },
    ];
    const marks = viewMarkers(views, "Térreo", 50);
    const texts = (l: Prim[]) => l.filter((p) => p.t === "text").map((p) => (p as { text: string }).text);
    // Cortes em qualquer planta: também os de trabalho na de documentação.
    expect(texts(marks)).toEqual(["Ampliação 1 — Térreo", "A", "A", "B", "B"]);
    // E em outro pavimento (o corte atravessa o edifício); a ampliação fica só no dela.
    expect(texts(viewMarkers(views, "1º Pavimento", 50, { all: true }))).toEqual(["A", "A", "B", "B"]);
    // Dentro da própria ampliação, a marca dela não aparece (só as das outras vistas).
    expect(texts(viewMarkers(views, "Térreo", 50, { exclude: "a" }))).toEqual(["A", "A", "B", "B"]);
    expect(nextViewName(views, "corte")).toBe("Corte C");
  });

  it("lê vistas 3D de arquivos antigos e grava folhas e disciplinas no projeto", () => {
    expect(migrateViews([{ id: "v1", name: "Vista", eye: [0, 1, 0], target: [1, 1, 0] }])[0]).toMatchObject({ kind: "3d", section: "trabalho" });
    const cs = new CoordinateSystem();
    const file = serializeProject(
      {
        points: [],
        runs: [],
        circuits: [],
        views: [docPlanOf([], "Térreo")],
        sheets: [{ id: "f1", name: "ELE-01", format: "A1", titleBlockId: null, info: { projeto: "", conteudo: "", responsavel: "", data: "", folha: "", revisao: "" }, viewports: [{ viewId: "doc-planta:Térreo" }] }],
        disciplines: ["eletrica"],
        links: [{ id: "l1", name: "arq.ifc", path: null, discipline: "auto", visible: true, translucent: false, align: { mode: "manual", dx: 1, dy: 2, dz: 0, rotDeg: 0 } }],
      },
      cs,
      "m.ifc",
    );
    const back = deserializeProject(JSON.parse(JSON.stringify(file)), cs);
    expect(back.sheets?.[0].viewports[0].viewId).toBe("doc-planta:Térreo");
    expect(back.disciplines).toEqual(["eletrica"]);
    expect(back.views?.[0].section).toBe("documentacao");
    expect(back.links?.[0].align).toMatchObject({ mode: "manual", dx: 1 });
  });

  it("monta folha com várias vistas lado a lado e escala 'indicadas'", () => {
    const d = (scale: number) => ({ prims: [line("ELE-TRECHOS", [0, 0], [4, 2])], bounds: { min: [0, 0] as [number, number], max: [4, 2] as [number, number] }, legend: [], scale, storey: "T", cutHeight: 1.2 });
    const r = renderSheetViews(
      [
        { id: "p", title: "PLANTA", drawing: d(50) },
        { id: "a", title: "AMPLIAÇÃO", drawing: d(25) },
      ],
      "A1",
      { projeto: "P", conteudo: "", responsavel: "", data: "", folha: "", revisao: "" },
    );
    expect(r.viewports).toHaveLength(2);
    expect(r.viewports[1].x).toBeGreaterThan(r.viewports[0].x + r.viewports[0].w);
    expect(r.viewports[1].w).toBeCloseTo(160);
    expect(r.svg).toContain("INDICADAS");
    expect(r.svg).toContain('data-vp="a"');
  });
});

describe("corte vertical no modelo de exemplo", () => {
  let model: LoadedModel;
  beforeAll(async () => {
    const api = new IfcAPI();
    await api.Init();
    model = loadIfc(api, new Uint8Array(readFileSync(join(__dirname, "..", "samples", "exemplo-apartamento.ifc"))));
  });

  it("corta paredes e lajes (hachura) e mostra os níveis", () => {
    const bb = model.elements.filter((e) => e.bbox).reduce(
      (acc, e) => {
        const a = model.coordinates.worldToIfc(e.bbox!.min);
        const b = model.coordinates.worldToIfc(e.bbox!.max);
        return { minX: Math.min(acc.minX, a[0], b[0]), maxX: Math.max(acc.maxX, a[0], b[0]), minY: Math.min(acc.minY, a[1], b[1]), maxY: Math.max(acc.maxY, a[1], b[1]) };
      },
      { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
    );
    const y = (bb.minY + bb.maxY) / 2;
    const meshes = new Map(model.meshes.map((m) => [m.expressID, m]));
    const d = buildSection({
      elements: model.elements,
      meshes,
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      points: [],
      runs: [],
      disciplines: new Set(["arquitetura", "estrutura", "outros"]),
      cut: { a: [bb.minX - 1, y], b: [bb.maxX + 1, y], side: 1, depth: 10 },
      scale: 50,
      name: "Corte A",
    });
    const cut = d.prims.filter((p) => p.layer.endsWith("-CORTE") && p.t === "poly" && p.fill);
    expect(cut.length).toBeGreaterThan(2);
    expect(d.prims.some((p) => p.layer.endsWith("-VISTA"))).toBe(true);
    const levels = d.prims.filter((p) => p.layer === "ANOT-NIVEIS" && p.t === "text");
    expect(levels).toHaveLength(model.storeyLevels.length);
    // Cotas verticais em metros do IFC: tudo entre o piso e alguns metros acima.
    expect(d.bounds!.max[1] - d.bounds!.min[1]).toBeLessThan(15);

    const view: ViewDef = { id: "c1", name: "Corte A", kind: "corte", section: "documentacao", scale: 50, cut: { a: [bb.minX - 1, y], b: [bb.maxX + 1, y], side: 1, depth: 10 } };
    const vd = viewDrawing(view, {
      elements: model.elements,
      meshes,
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      points: [],
      runs: [],
      drafts: [{ id: -800_500, storey: "", view: "c1", kind: "texto", p: [1, 1], text: "NOTA", size: 2.5, rot: 0 }],
      views: [view],
      projectDisciplines: ["eletrica"],
    });
    expect(vd!.prims.some((p) => p.t === "text" && p.text === "NOTA")).toBe(true);
    // Documentação: fundo em meio-tom.
    expect(vd!.prims.filter((p) => p.layer === "ARQ-CORTE").every((p) => p.color === "#8c8c8c")).toBe(true);
  });

  it("ampliação gira na folha como na tela: o giro automático vem do pavimento inteiro, não do recorte", () => {
    const meshes = new Map(model.meshes.map((m) => [m.expressID, m]));
    const ctx = { elements: model.elements, meshes, cs: model.coordinates, storeyLevels: model.storeyLevels, points: [], runs: [], drafts: [], views: [], projectDisciplines: ["eletrica" as const] };
    const storey = model.storeyLevels.find((l) => /tipo/i.test(l.name))?.name ?? model.storeyLevels[0].name;
    const planta: ViewDef = { id: "p", name: "Planta", kind: "planta", section: "documentacao", storey, scale: 50, cutHeight: 1.2 };
    const full = viewDrawing(planta, ctx)!;
    const b = full.bounds!;
    const [w, h] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
    // Uma faixa alta e estreita e uma larga e baixa: as duas giram igual à planta do pavimento.
    const tall: ViewDef = { id: "a1", name: "Amp alta", kind: "ampliacao", section: "documentacao", storey, scale: 25, cutHeight: 1.2, region: { min: [b.min[0], b.min[1]], max: [b.min[0] + w * 0.3, b.max[1]] } };
    const wide: ViewDef = { ...tall, id: "a2", name: "Amp larga", region: { min: [b.min[0], b.min[1]], max: [b.max[0], b.min[1] + h * 0.3] } };
    for (const v of [tall, wide, { ...tall, id: "a3", crop: [tall.region!.min, [tall.region!.max[0], tall.region!.min[1]], tall.region!.max, [tall.region!.min[0], tall.region!.max[1]]] as [number, number][] }]) {
      const d = viewDrawing(v, ctx)!;
      expect(d.autoAngle).toBeCloseTo(full.autoAngle!, 6);
    }
    // Pelo pedaço recortado, a faixa alta giraria 90° (era o que a folha fazia).
    expect(Math.abs(viewAngle("auto", viewDrawing(tall, ctx)!.prims) - full.autoAngle!)).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe("corte: arestas sem emendas de triangulação", () => {
  it("face com junção em T (triangulação com aberturas) mostra só o contorno", () => {
    // Quadrado 2×2 numa face a 1 m além do plano, triangulado com uma junção em T na diagonal.
    const P = (x: number, y: number) => [x, y, -1];
    const verts = [P(0, 0), P(2, 0), P(2, 2), P(0, 2), P(1, 1)].flat();
    const mesh = { positions: new Float32Array(verts), indices: new Uint32Array([0, 1, 2, 0, 4, 3, 4, 2, 3]) };
    const el = { expressID: 7, ifcType: "IFCWALL", discipline: "arquitetura", bbox: { min: [0, 0, -1], max: [2, 2, -1] } } as unknown as import("../src/core/types").ElementInfo;
    const d = buildSection({
      elements: [el],
      meshes: new Map([[7, mesh]]),
      cs: new CoordinateSystem(),
      storeyLevels: [],
      points: [],
      runs: [],
      disciplines: new Set(["arquitetura"]),
      cut: { a: [0, 0], b: [3, 0], side: 1, depth: 3 },
      scale: 50,
      name: "C",
    });
    const lines = d.prims.filter((p) => p.t === "line" && p.layer === "ARQ-VISTA") as Extract<Prim, { t: "line" }>[];
    const diag = lines.filter((l) => Math.abs(l.a[0] - l.b[0]) > 1e-6 && Math.abs(l.a[1] - l.b[1]) > 1e-6);
    expect(diag).toHaveLength(0);
    expect(lines).toHaveLength(4);
  });
});

describe("planta: vigas, pilares e layout", () => {
  it("vigas da laje de baixo na planta de piso (texto LxA) e as de cima na de teto; pilar mais escuro; louça em cinza", async () => {
    const { obbMesh } = await import("../src/core/obb");
    const { buildPlan } = await import("../src/core/plan/build");
    const I: [[number, number, number], [number, number, number], [number, number, number]] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const mk = (id: number, ifcType: string, discipline: string, center: [number, number, number], half: [number, number, number]) => ({
      el: { expressID: id, ifcType, discipline, storey: "T", systems: [], bbox: { min: center.map((c, i) => c - half[i]), max: center.map((c, i) => c + half[i]) } } as unknown as import("../src/core/types").ElementInfo,
      mesh: obbMesh({ center, axes: I, half }),
    });
    const parts = [
      mk(1, "IFCBEAM", "estrutura", [2, -0.25, 0], [2, 0.25, 0.075]), // viga 15×50 da laje do térreo
      mk(2, "IFCBEAM", "estrutura", [2, 2.75, 0], [2, 0.25, 0.1]), // viga 20×50 do pavimento de cima
      mk(3, "IFCCOLUMN", "estrutura", [5, 1.5, 0], [0.1, 1.5, 0.1]),
      mk(4, "IFCWALL", "arquitetura", [5, 1.5, 2], [0.07, 1.5, 1]),
      mk(5, "IFCSANITARYTERMINAL", "hidraulica", [1, 0.4, 2], [0.2, 0.4, 0.3]),
    ];
    const base = {
      elements: parts.map((p) => p.el),
      meshes: new Map(parts.map((p) => [p.el.expressID, p.mesh])),
      cs: new CoordinateSystem(),
      storeyLevels: [{ name: "T", level: 0 }, { name: "S", level: 3 }],
      storey: "T",
      cutHeight: 1.2,
      points: [],
      runs: [],
      scale: 50,
      disciplines: new Set(["arquitetura", "estrutura", "hidraulica"] as const),
      labels: { tags: true, circuits: true, power: true, sizes: true },
    };
    const piso = buildPlan({ ...base, beams: { mode: "piso", show: true, text: true } });
    const beams = piso.prims.filter((p) => p.layer === "EST-VIGAS");
    expect(beams).toHaveLength(1);
    expect(beams[0]).toMatchObject({ dashed: true, opacity: 0.5 });
    expect(piso.prims.find((p) => p.layer === "EST-VIGAS-TEXTOS")).toMatchObject({ text: "15x50", opacity: 0.5 });
    const teto = buildPlan({ ...base, beams: { mode: "teto", show: true, text: false } });
    expect(teto.prims.filter((p) => p.layer === "EST-VIGAS")).toHaveLength(1);
    expect(teto.prims.some((p) => p.layer === "EST-VIGAS-TEXTOS")).toBe(false);
    expect(buildPlan({ ...base, beams: { mode: "piso", show: false, text: true } }).prims.some((p) => p.layer.startsWith("EST-VIGAS"))).toBe(false);
    const fills = (id: number) => piso.prims.filter((p) => p.id === id && p.t === "poly").map((p) => (p as { fill?: string | null }).fill);
    expect(fills(3)[0]).toBe("#5a5a5a");
    expect(fills(4)[0]).toBe("#a6a6a6");
    expect(piso.prims.filter((p) => p.id === 5).every((p) => p.color === "#8c8c8c" && p.layer === "ARQ-LAYOUT")).toBe(true);
  });
});

describe("plantas de piso e de teto de cada pavimento", () => {
  it("ids por seção, tipo, pavimento e nível de laje; faixa padrão", async () => {
    const { docPlanOf, floorPlanOf, floorPlanOfId, isDocPlanId, isFloorPlanId, parseFloorPlanId, RANGE_AUTO, rangeOf } = await import("../src/core/views");
    const { floorKey, parseFloorKey } = await import("../src/renderer/src/shell/VistasBrowser");
    const piso = docPlanOf([], "Térreo");
    const teto = docPlanOf([], "Térreo", "teto");
    expect(piso.id).toBe("doc-planta:Térreo");
    expect(teto.id).toBe("doc-teto:Térreo");
    expect(teto.name).toBe("Planta de teto — Térreo");
    expect(isDocPlanId(teto.id) && isDocPlanId(piso.id)).toBe(true);
    const trab = floorPlanOf([], "trabalho", "teto", "Pavimento #12", 1, "+0,45");
    expect(trab.id).toBe("trab-teto:Pavimento #12::1");
    expect(trab.name).toBe("Planta de teto — Pavimento #12 (+0,45)");
    expect(isFloorPlanId(trab.id) && !isDocPlanId(trab.id)).toBe(true);
    expect(parseFloorPlanId(trab.id)).toEqual({ section: "trabalho", type: "teto", storey: "Pavimento #12", sub: 1 });
    expect(floorPlanOfId([], "doc-teto:1º Pavimento")?.planType).toBe("teto");
    // Piso: da face inferior da laje de piso (automático) a 2,3 m; teto: de 20 cm acima do piso (automático) até a laje.
    expect(rangeOf(piso, "piso")).toEqual({ below: RANGE_AUTO, above: 2.3 });
    expect(rangeOf(teto, "teto")).toEqual({ below: RANGE_AUTO, above: 0 });
    expect(rangeOf(floorPlanOf([], "trabalho", "geral", "Térreo"), "geral")).toEqual({ below: 0, above: 0 });
    expect(parseFloorKey(floorKey("TÉRREO", 2))).toEqual({ storey: "TÉRREO", sub: 2 });
  });
});
