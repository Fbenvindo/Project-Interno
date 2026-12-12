import { describe, expect, it } from "vitest";
import {
  autoPanelOf,
  pointCircuitType,
  proposeCircuits,
  zoneFromName,
} from "../src/core/autoCircuits";
import { COMPONENT_BY_ID } from "../src/core/library";
import {
  defaultParams,
  newGuid,
  newPointId,
  type PlacedPoint,
} from "../src/core/points";
import type { P2 } from "../src/core/plan/section";
import type { Space } from "../src/core/spaces";
import type { Vec3 } from "../src/core/types";

function pt(
  componentId: string,
  position: Vec3,
  params: Record<string, string | number> = {},
): PlacedPoint {
  const def = COMPONENT_BY_ID[componentId];
  return {
    id: newPointId(),
    guid: newGuid(),
    componentId,
    tag: "X",
    position,
    rotation: 0,
    height: def.defaultHeight,
    refLevel: 0,
    storey: "Térreo",
    system: def.system,
    params: { ...defaultParams(def), ...params },
  };
}
const room = (name: string, x0: number, x1: number): Space => ({
  expressID: Math.round(x0 * 10),
  globalId: name,
  number: "",
  name,
  storey: "Térreo",
  polygon: [
    [x0, 0],
    [x1, 0],
    [x1, 4],
    [x0, 4],
  ],
  floorY: 0,
  topY: 3,
  area: (x1 - x0) * 4,
});
// Cena (x, y, z) → planta (x, -z): pontos com z ∈ (-4, 0).
const toPlan = (v: Vec3): P2 => [v[0], -v[2]];
const spaces = [
  room("Sala", 0, 5),
  room("Quarto 1", 5, 9),
  room("Cozinha", 9, 12),
  room("Banheiro", 12, 14),
  room("Varanda", 14, 18),
];
const qd = pt("quadro-distribuicao", [0.1, 1.5, -2], { Sistema: "3F-127/220" });
const panel = autoPanelOf(qd);

describe("zonas pelo nome do ambiente", () => {
  it("seca, molhada e externa", () => {
    expect(zoneFromName("Sala de estar")).toBe("seca");
    expect(zoneFromName("Área de Serviço")).toBe("molhada");
    expect(zoneFromName("WC Social")).toBe("molhada");
    expect(zoneFromName("Vestiário masc.")).toBe("molhada");
    expect(zoneFromName("Varanda gourmet")).toBe("externa");
    expect(zoneFromName("Terraço")).toBe("externa");
  });
  it("tipo do ponto", () => {
    expect(pointCircuitType(pt("tomada-baixa", [0, 0, 0]))).toBe("tug");
    expect(pointCircuitType(pt("interruptor-simples", [0, 0, 0]))).toBe(
      "iluminacao",
    );
    expect(pointCircuitType(pt("lum-embutir-6060", [0, 0, 0]))).toBe(
      "iluminacao",
    );
    expect(pointCircuitType(pt("ponto-forca", [0, 0, 0]))).toBe("tue");
  });
});

describe("circuitação automática", () => {
  it("separa iluminação, TUG, zonas e respeita 8 A em 127 V", () => {
    const pts = [
      ...[1, 2, 3, 4].map((x) => pt("tomada-baixa", [x, 0.3, -1])),
      ...[6, 7, 8].map((x) => pt("tomada-baixa", [x, 0.3, -1])),
      ...[9.5, 10.5, 11, 11.5].map((x) => pt("tomada-baixa", [x, 1.1, -1])),
      pt("tomada-baixa", [13, 1.1, -1]),
      ...[15, 16].map((x) => pt("tomada-baixa", [x, 0.3, -1])),
      ...[2, 7, 10, 13, 16].map((x) =>
        pt("lum-embutir-6060", [x, 2.8, -2], { Potência: 46 }),
      ),
    ];
    const r = proposeCircuits(pts, [panel], spaces, toPlan, undefined);
    expect(r.orphans).toEqual([]);
    for (const c of r.circuits) {
      expect(c.currentA).toBeLessThanOrEqual(8 + 1e-9);
      const types = new Set(
        c.points.map((id) => pointCircuitType(pts.find((p) => p.id === id)!)),
      );
      expect(types.size).toBe(1);
    }
    // Cozinha: 3 × 600 + 100 VA; banheiro: 600 VA (NBR 5410).
    const kitchen = pts.slice(7, 11).map((p) => r.power.get(p.id) ?? 100);
    expect(kitchen).toEqual([600, 600, 600, 100]);
    expect(r.power.get(pts[11].id)).toBe(600);
    // 600 VA em 127 V = 4,7 A: dois não cabem em 8 A → cada tomada de 600 VA em circuito próprio (a de 100 VA vai junto de uma).
    const wetTug = r.circuits.filter(
      (c) => c.type === "tug" && c.zone === "molhada",
    );
    expect(wetTug.length).toBe(4);
    // Sala + quarto (700 VA): um circuito seco de TUG; varanda (externa) à parte.
    const dryTug = r.circuits.filter(
      (c) => c.type === "tug" && c.zone === "seca",
    );
    expect(dryTug).toHaveLength(1);
    expect(dryTug[0].rooms).toEqual(["Sala", "Quarto 1"]);
    expect(
      r.circuits.filter((c) => c.type === "tug" && c.zone === "externa"),
    ).toHaveLength(1);
    // Iluminação: seca, molhada e externa separadas.
    expect(
      r.circuits
        .filter((c) => c.type === "iluminacao")
        .map((c) => c.zone)
        .sort(),
    ).toEqual(["externa", "molhada", "seca"]);
    // Tomadas externas sem tampa à prova de tempo: sugeridas (só as que têm montagem).
    expect(r.weatherproof).toEqual([]);
  });

  it("TUE acima de 8 A fica sozinho e marcado; 220 V em dois polos", () => {
    const ch = pt("ponto-forca", [13, 2.2, -1], {
      Potência: 5500,
      Tensão: 220,
    });
    const r = proposeCircuits([ch], [panel], spaces, toPlan, undefined);
    expect(r.circuits).toHaveLength(1);
    expect(r.circuits[0].poles).toBe(2);
    expect(r.circuits[0].over).toBe(true);
  });

  it("zona trocada pelo usuário vale sobre o nome", () => {
    const pts = [
      pt("tomada-baixa", [16, 0.3, -1]),
      pt("tomada-baixa", [1, 0.3, -1]),
    ];
    const r = proposeCircuits(pts, [panel], spaces, toPlan, {
      Varanda: "seca",
    });
    expect(r.circuits.filter((c) => c.type === "tug")).toHaveLength(1);
  });

  it("todos os quadros: cada ponto no quadro mais próximo do pavimento", () => {
    const qd2 = autoPanelOf(
      pt("quadro-distribuicao", [17.9, 1.5, -2], { Sistema: "3F-127/220" }),
    );
    const pts = [
      pt("tomada-baixa", [1, 0.3, -1]),
      pt("tomada-baixa", [17, 0.3, -1]),
    ];
    const r = proposeCircuits(pts, [panel, qd2], spaces, toPlan, undefined);
    expect(r.circuits.map((c) => c.panel).sort()).toEqual(
      [panel.guid, qd2.guid].sort(),
    );
  });
});

describe("arquivo do projeto", () => {
  it("guarda zonas dos ambientes e a montagem à prova de tempo", async () => {
    const { serializeProject, deserializeProject } = await import("../src/core/project");
    const { CoordinateSystem } = await import("../src/core/math");
    const cs = new CoordinateSystem([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const p = { ...pt("tomada-baixa", [1, 0.3, -1]), assembly: { install: "aparente" as const, box: "4x2" as const, modules: ["tomada-10a" as const], weatherproof: true, finish: 30 } };
    const json = JSON.parse(JSON.stringify(serializeProject({ points: [p], runs: [], circuits: [], spaceZones: { Varanda: "seca" } }, cs, "m.ifc")));
    const back = deserializeProject(json, cs);
    expect(back.spaceZones).toEqual({ Varanda: "seca" });
    expect(back.points[0].assembly).toMatchObject({ install: "aparente", weatherproof: true, finish: 30 });
  });
});
