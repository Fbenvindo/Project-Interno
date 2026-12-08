import { describe, expect, it } from "vitest";
import { buildIsometric, isoSystemsIn, type IsoDef } from "../src/core/plan/isometric";
import { CoordinateSystem } from "../src/core/math";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { newRunId, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import { viewDrawing } from "../src/core/viewDrawing";
import type { ViewDef } from "../src/core/views";

const cs = new CoordinateSystem();
/** Ponto em coordenadas do projeto (x, y na planta; z cota) levado para a cena. */
const W = (x: number, y: number, z: number): Vec3 => cs.ifcToWorld([x, y, z]);
const levels = [{ name: "T", level: 0 }];
const run = (typeId: string, system: string, size: number, pts: Vec3[], slope = 0): Run => ({ id: newRunId(), guid: newGuid(), typeId, tag: "X", size: { label: `Ø${size}`, width: size, height: size }, system, slope, vertices: pts, params: {} });

// Banheiro: água fria descendo do teto, correndo a 0,60 m e subindo ao chuveiro; esgoto no piso.
const af = run("agua-fria", "Água Fria", 25, [W(0, 0, 2.6), W(0, 0, 0.6), W(2, 0, 0.6), W(2, 0, 2.1)]);
const aq = run("agua-quente", "Água Quente", 22, [W(1, -0.5, 1.0), W(1, 0.5, 1.0)]);
const es = run("esgoto", "Esgoto", 100, [W(0.5, 1, -0.2), W(2, 1, -0.23)], 2);
const fora = run("agua-fria", "Água Fria", 25, [W(10, 10, 0.6), W(12, 10, 0.6)]);
const chuveiro: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: "ponto-agua-fria", tag: "AF1", position: W(2, 0, 2.1), rotation: 0, height: 2100, refLevel: 0, storey: "T", system: "Água Fria", params: {} };
const registro: PlacedPoint = { id: newPointId(), guid: newGuid(), componentId: "registro-gaveta", tag: "RG1", position: W(0, 0, 1.8), rotation: 0, height: 1800, refLevel: 0, storey: "T", system: "Água Fria", params: {} };
const region: IsoDef["region"] = { min: [-0.5, -1], max: [3, 2] };
const iso = (systems: string[], dir: IsoDef["dir"] = 0) =>
  buildIsometric({ cs, storeyLevels: levels, storey: "T", points: [chuveiro, registro], runs: [af, aq, es, fora], iso: { region, systems, dir }, scale: 25, name: "ISO", labels: { tags: true, sizes: true } });

describe("isométrico hidráulico", () => {
  it("sistemas presentes na região", () => {
    expect(isoSystemsIn({ cs, storeyLevels: levels, storey: "T", points: [], runs: [af, aq, es, fora], region })).toEqual(["Água Fria", "Água Quente", "Esgoto"]);
  });

  it("projeção isométrica em verdadeira grandeza: vertical de 2 m vira 2 m na tela", () => {
    const d = iso(["Água Fria"]);
    const lines = d.prims.filter((p) => p.t === "line" && p.layer === "HID-ISO") as Extract<(typeof d.prims)[number], { t: "line" }>[];
    const total = lines.reduce((s, l) => s + Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]), 0);
    // 2 + 2 + 1,5 m de tubo (sem cruzamentos: nada interrompido); a rede fora da região não entra.
    expect(total).toBeCloseTo(5.5, 3);
    const vert = lines.find((l) => Math.abs(l.a[0] - l.b[0]) < 1e-9 && Math.abs(Math.abs(l.a[1] - l.b[1]) - 2) < 1e-6);
    expect(vert).toBeTruthy();
    // Horizontal ao longo de X: 30° acima da horizontal.
    const hx = lines.find((l) => Math.abs(Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) - 2) < 1e-6 && Math.abs(l.b[1] - l.a[1]) > 0.1 && Math.abs(l.b[0] - l.a[0]) > 0.1)!;
    expect(Math.abs(Math.atan2(hx.b[1] - hx.a[1], hx.b[0] - hx.a[0]) * 180) / Math.PI).toBeCloseTo(30, 3);
  });

  it("diâmetros, declividade do esgoto, ponto com nome e altura, registro", () => {
    const d = iso(["Água Fria", "Esgoto"]);
    const texts = d.prims.filter((p) => p.t === "text").map((p) => (p as { text: string }).text);
    expect(texts).toContain("Ø25");
    expect(texts).toContain("Ø100 i=2%");
    expect(texts).toContain("Ponto de água fria");
    expect(texts).toContain("h=2,10 m");
    expect(texts).toContain("Registro de gaveta RG1");
    expect(texts).toContain("h=1,80 m");
    expect(d.legend.map((l) => l.label)).toEqual(expect.arrayContaining(["Água Fria", "Esgoto", "Registro"]));
  });

  it("cruzamento: a tubulação de trás é interrompida", () => {
    // A AQ (de y = −0,5 a 0,5) cruza na tela o trecho horizontal da AF.
    const d = iso(["Água Fria", "Água Quente"]);
    const aqLines = d.prims.filter((p) => p.t === "line" && p.id != null && p.color === "#c0392b");
    const afLines = d.prims.filter((p) => p.t === "line" && p.color === "#1f5fbf");
    // Um dos dois foi partido em dois pedaços.
    expect(aqLines.length + afLines.length).toBe(1 + 3 + 1);
  });

  it("girar a vista muda o desenho, mas não o comprimento", () => {
    const len = (dir: IsoDef["dir"]) =>
      iso(["Água Fria"], dir)
        .prims.filter((p) => p.t === "line" && p.layer === "HID-ISO")
        .reduce((s, l) => s + Math.hypot((l as { b: number[] }).b[0] - (l as { a: number[] }).a[0], (l as { b: number[] }).b[1] - (l as { a: number[] }).a[1]), 0);
    expect(len(1)).toBeCloseTo(len(0), 6);
    expect(len(2)).toBeCloseTo(len(0), 6);
  });

  it("vista do tipo isométrico vai para a folha", () => {
    const v: ViewDef = { id: "isometrico-1", name: "Isométrico 1", kind: "isometrico", section: "documentacao", storey: "T", scale: 25, iso: { region, systems: ["Água Fria"], dir: 0 } };
    const d = viewDrawing(v, { elements: [], meshes: new Map(), cs, storeyLevels: levels, points: [chuveiro], runs: [af], drafts: [], views: [v], projectDisciplines: [] });
    expect(d?.prims.length).toBeGreaterThan(3);
  });
});
