import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IfcAPI } from "web-ifc";
import { DISCIPLINES } from "../src/core/disciplines";
import { buildPlan } from "../src/core/plan/build";
import { loadIfc } from "../src/ifc/loadIfc";

/** Exemplo com a parede #45 (sul, 15 cm) em 3 camadas: reboco 2,5 + bloco 10 + reboco 2,5 cm. */
function withLayers(): Uint8Array {
  const src = readFileSync(join(__dirname, "..", "samples", "exemplo-apartamento.ifc"), "utf8");
  const extra = [
    "#90001=IFCMATERIAL('Reboco',$,$);",
    "#90002=IFCMATERIAL('Bloco cerâmico',$,$);",
    "#90003=IFCMATERIALLAYER(#90001,25.,$,'Reboco interno',$,$,$);",
    "#90004=IFCMATERIALLAYER(#90002,100.,$,'Bloco',$,$,$);",
    "#90005=IFCMATERIALLAYER(#90001,25.,$,'Reboco externo',$,$,$);",
    "#90006=IFCMATERIALLAYERSET((#90003,#90004,#90005),'Parede 15',$);",
    "#90007=IFCMATERIALLAYERSETUSAGE(#90006,.AXIS2.,.POSITIVE.,-75.,$);",
    "#90008=IFCRELASSOCIATESMATERIAL('3APTMAT000000000000001',$,$,$,(#45),#90007);",
  ].join("\n");
  // No Windows o arquivo pode vir com CRLF: insere antes do último ENDSEC (o da seção DATA).
  const i = src.lastIndexOf("ENDSEC;");
  if (i < 0) throw new Error("ENDSEC não encontrado");
  return new TextEncoder().encode(`${src.slice(0, i)}${extra}\n${src.slice(i)}`);
}

describe("paredes com camadas na planta", () => {
  it("lê as camadas do IFC e desenha as divisas dentro do corte da parede", async () => {
    const api = new IfcAPI();
    await api.Init();
    const model = loadIfc(api, withLayers());
    const wall = model.elements.find((e) => e.expressID === 45)!;
    expect(wall.wallLayers?.names).toEqual(["Reboco interno", "Bloco", "Reboco externo"]);
    expect(wall.wallLayers?.divisions.map((d) => +d.toFixed(3))).toEqual([-0.05, 0.05]);
    const storey = wall.storey!;
    const plan = buildPlan({
      elements: model.elements,
      meshes: new Map(model.meshes.map((m) => [m.expressID, m])),
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      storey,
      cutHeight: 1.2,
      points: [],
      runs: [],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: false, circuits: false, power: false, sizes: false },
    });
    const lines = plan.prims.filter((p) => p.id === 45 && p.t === "line");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    // Paralelas à parede (horizontais em planta), a 5 cm do eixo, dentro dos 15 cm.
    const ys = [...new Set(lines.map((l) => (l.t === "line" ? +((l.a[1] + l.b[1]) / 2).toFixed(3) : 0)))].sort((a, b) => a - b);
    const wallCut = plan.prims.find((p) => p.id === 45 && p.t === "poly" && p.closed);
    const yc = wallCut && wallCut.t === "poly" ? (Math.min(...wallCut.pts.map((q) => q[1])) + Math.max(...wallCut.pts.map((q) => q[1]))) / 2 : 0;
    expect(ys.map((y) => +(y - yc).toFixed(3))).toEqual([-0.05, 0.05]);
    // Sem camadas, a parede vizinha não ganha linhas.
    expect(plan.prims.some((p) => p.id === 55 && p.t === "line")).toBe(false);
  });
});
