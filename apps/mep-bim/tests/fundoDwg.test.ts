import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { readDxf, cleanMText } from "../src/core/dxf/readDxf";
import { baseIfc, underlayBounds, underlayFromDxf, underlayPrims } from "../src/core/dxf/underlay";
import { loadIfc } from "../src/ifc/loadIfc";
import { wallEdges } from "../src/core/plan/snap";

/** DXF mínimo (mm): camadas, linha, polilinha com arco, círculo, textos e bloco inserido girado. */
function sampleDxf(): string {
  const g = (...pairs: (string | number)[]) => pairs.map(String).join("\n");
  return [
    g(0, "SECTION", 2, "HEADER", 9, "$INSUNITS", 70, 4, 0, "ENDSEC"),
    g(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER"),
    g(0, "LAYER", 2, "A-WALL", 70, 0, 62, 7),
    g(0, "LAYER", 2, "A-DOOR", 70, 0, 62, 3),
    g(0, "LAYER", 2, "COTAS", 70, 0, 62, 1),
    g(0, "LAYER", 2, "DESLIGADA", 70, 0, 62, -5),
    g(0, "ENDTAB", 0, "ENDSEC"),
    g(0, "SECTION", 2, "BLOCKS"),
    g(0, "BLOCK", 8, "0", 2, "PORTA80", 70, 0, 10, 0, 20, 0),
    g(0, "LINE", 8, "0", 10, 0, 20, 0, 11, 800, 21, 0),
    g(0, "ARC", 8, "0", 10, 0, 20, 0, 40, 800, 50, 0, 51, 90),
    g(0, "ENDBLK", 8, "0"),
    g(0, "ENDSEC"),
    g(0, "SECTION", 2, "ENTITIES"),
    g(0, "LINE", 8, "A-WALL", 10, 0, 20, 0, 11, 5000, 21, 0),
    g(0, "LWPOLYLINE", 8, "A-WALL", 90, 3, 70, 0, 10, 0, 20, 150, 10, 5000, 20, 150, 42, 1, 10, 5000, 20, 2150),
    g(0, "CIRCLE", 8, "A-DOOR", 10, 2500, 20, 1000, 40, 100),
    g(0, "TEXT", 8, "A-DOOR", 10, 1000, 20, 1000, 40, 200, 1, "SALA"),
    g(0, "MTEXT", 8, "A-DOOR", 10, 1000, 20, 800, 40, 150, 71, 5, 1, "{\\fArial|b1;A= 26,20 m²}\\PPiso"),
    g(0, "INSERT", 8, "A-DOOR", 2, "PORTA80", 10, 3000, 20, 0, 41, 1, 42, 1, 50, 90),
    g(0, "LINE", 8, "COTAS", 10, 0, 20, -500, 11, 5000, 21, -500),
    g(0, "LINE", 8, "DESLIGADA", 10, 0, 20, -900, 11, 5000, 21, -900),
    g(0, "LINE", 8, "A-WALL", 67, 1, 10, 0, 20, 0, 11, 99999, 21, 0),
    g(0, "ENDSEC", 0, "EOF"),
  ].join("\n");
}

describe("fundo em DXF", () => {
  const d = readDxf(sampleDxf());

  it("lê unidade, camadas e entidades do espaço do modelo", () => {
    expect(d.unitToM).toBe(0.001);
    expect(d.layers.find((l) => l.name === "DESLIGADA")?.off).toBe(true);
    const walls = d.items.filter((i) => i.layer === "A-WALL");
    expect(walls).toHaveLength(2); // o do espaço do papel fica de fora
    const pl = walls[1];
    expect(pl.k === "pl" && pl.pts.length).toBeGreaterThan(4); // o arco virou segmentos
    const last = pl.k === "pl" ? pl.pts[pl.pts.length - 1] : [0, 0];
    expect(last[0]).toBeCloseTo(5000);
    expect(last[1]).toBeCloseTo(2150);
  });

  it("insere blocos com rotação e camada herdada", () => {
    const door = d.items.filter((i) => i.k === "pl" && i.layer === "A-DOOR" && i.pts.length === 2);
    expect(door).toHaveLength(1);
    const [a, b] = door[0].k === "pl" ? door[0].pts : [];
    expect(a[0]).toBeCloseTo(3000);
    expect(b[0]).toBeCloseTo(3000);
    expect(b[1]).toBeCloseTo(800);
  });

  it("limpa o MTEXT e quebra as linhas", () => {
    const t = d.items.filter((i) => i.k === "tx").map((i) => (i.k === "tx" ? i.text : ""));
    expect(t).toEqual(["SALA", "A= 26,20 m²", "Piso"]);
    expect(cleanMText("%%c25")).toBe("Ø25");
  });

  it("vira fundo em metros, com paredes e camadas desligadas", () => {
    const u = underlayFromDxf(d, { name: "planta.dxf", storey: "Térreo", unitToM: d.unitToM! });
    expect(u.layers.find((l) => l.name === "A-WALL")?.wall).toBe(true);
    expect(u.layers.find((l) => l.name === "COTAS")?.visible).toBe(false);
    expect(u.layers.find((l) => l.name === "DESLIGADA")?.visible).toBe(false);
    const b = underlayBounds(u)!;
    expect(b.max[0]).toBeCloseTo(6); // o arco (semicírculo de raio 1 m) passa de x = 5
    const prims = underlayPrims([{ ...u, offset: [10, 0] }], "Térreo", 50);
    expect(prims.some((p) => p.t === "text" && p.text === "SALA" && Math.abs(p.height - 0.2) < 1e-9)).toBe(true);
    expect(underlayPrims([u], "1º Pavimento", 50)).toHaveLength(0);
    // Paredes do fundo servem de faces para os itens de parede.
    const edges = wallEdges(prims);
    expect(edges.length).toBeGreaterThan(0);
    expect(edges.every((e) => e.a[0] >= 10 - 1e-9)).toBe(true);
  });

  it("lê o DXF de exemplo do carimbo", () => {
    const c = readDxf(new Uint8Array(readFileSync(join(__dirname, "..", "samples", "carimbo-exemplo.dxf"))));
    expect(c.items.length).toBeGreaterThan(10);
  });
});

describe("modelo base de projeto DWG", () => {
  it("abre como IFC com os pavimentos e sem elementos", async () => {
    const api = new IfcAPI();
    await api.Init();
    const text = baseIfc({ tipo: "dwg", nome: "Residencial Á", pavimentos: [{ name: "Térreo", elevation: 0 }, { name: "1º Pavimento", elevation: 3.06 }] });
    const m = loadIfc(api, new TextEncoder().encode(text));
    expect(m.storeys).toEqual(["Térreo", "1º Pavimento"]);
    expect(m.elements).toHaveLength(0);
    const lv = m.storeyLevels.map((s) => s.level);
    expect(lv[1] - lv[0]).toBeCloseTo(3.06);
  });
});
