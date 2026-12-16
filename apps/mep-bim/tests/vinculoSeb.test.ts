import { describe, expect, it } from "vitest";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import { serializeProject } from "../src/core/project";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import type { Vec3 } from "../src/core/types";
import { federate, LINK_ID_BASE, prepareLink } from "../src/ifc/federate";
import type { LoadedModel } from "../src/ifc/loadIfc";
import { isSebFile, sebLinkModel } from "../src/ifc/sebLink";

const defaults = (id: string) =>
  Object.fromEntries(
    COMPONENT_BY_ID[id].params.map((p) => [p.name, p.default]),
  );
const levels = [{ name: "Térreo", level: 0 }];
// Cena do projeto de origem deslocada em relação à do principal (origens diferentes).
const srcCs = new CoordinateSystem([
  1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 5, 2, -3, 1,
]);
const hostCs = new CoordinateSystem([
  1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, -7, 0, 4, 1,
]);
const host = {
  coordinates: hostCs,
  storeyLevels: levels,
  georef: { map: null, crs: null, site: null, trueNorthDeg: null },
  elements: [],
  meshes: [],
  spaces: [],
  grids: [],
  systems: [],
  getProperties: () => [],
} as unknown as LoadedModel;

const point = (): PlacedPoint => ({
  id: newPointId(),
  guid: newGuid(),
  componentId: "tomada-baixa",
  tag: "T1",
  position: [1, 0.3, 1],
  rotation: 0,
  height: 300,
  refLevel: 0,
  storey: "Térreo",
  system: "Tomadas",
  params: defaults("tomada-baixa"),
});
const conduit = (): Run => {
  const t = RUN_TYPE_BY_ID["eletroduto-pvc"];
  return {
    id: newRunId(),
    guid: newGuid(),
    typeId: t.id,
    tag: "ELD-1",
    size: t.sizes.find((s) => s.label === t.defaultSize)!,
    system: "",
    slope: 0,
    vertices: [
      [1, 2.8, 1],
      [6, 2.8, 1],
      [6, 2.8, 4],
    ],
    params: {},
    install: { mode: "laje-aparente" },
  };
};

const project = () => {
  const p = point();
  const r = conduit();
  const json = JSON.parse(
    JSON.stringify(
      serializeProject(
        { points: [p], runs: [r], circuits: [] },
        srcCs,
        "arq.ifc",
      ),
    ),
  );
  return { p, r, json };
};

describe("vínculo de projeto .seb", () => {
  it("reconhece o arquivo de projeto", () => {
    expect(isSebFile("ELE-r02.seb")).toBe(true);
    expect(isSebFile("arq.ifc")).toBe(false);
  });

  it("monta pontos, trechos e caixas com ids positivos, malhas e propriedades", () => {
    const { json } = project();
    const m = sebLinkModel(json, hostCs, levels);
    expect(m.elements.length).toBeGreaterThan(2);
    expect(
      m.elements.every((e) => e.expressID > 0 && e.expressID < LINK_ID_BASE),
    ).toBe(true);
    expect(
      m.elements.some(
        (e) => e.ifcType === "IFCCONDUITSEGMENT" || e.category === "segmento",
      ),
    ).toBe(true);
    expect(m.meshes.length).toBeGreaterThan(0);
    for (const mesh of m.meshes) {
      expect(mesh.normals.length).toBe(mesh.positions.length);
      expect(mesh.expressID).toBeGreaterThan(0);
    }
    const tomada = m.elements.find((e) => e.name.startsWith("T1"))!;
    const props = m.getProperties(tomada.expressID);
    expect(props[0].values.find((v) => v.name === "Sistema")?.value).toBe(
      "Tomadas",
    );
  });

  it("posiciona pelas coordenadas do projeto, mesmo com outra origem de cena", () => {
    const { p, json } = project();
    const raw = sebLinkModel(json, hostCs, levels);
    const link = prepareLink("s1", 1, raw, host);
    const fed = federate(host, [
      {
        data: link,
        meta: {
          id: "s1",
          name: "ELE.seb",
          path: null,
          discipline: "auto",
          visible: true,
          translucent: false,
        },
      },
    ]);
    const el = link.elements.find((e) => e.name.startsWith("T1"))!;
    const c = el.bbox!.min.map((v, i) => (v + el.bbox!.max[i]) / 2) as Vec3;
    // Mesmo ponto em coordenadas do projeto (IFC) no arquivo de origem e no principal.
    const want = srcCs.worldToIfc(p.position);
    const got = hostCs.worldToIfc(c);
    want.forEach((v, k) => expect(got[k]).toBeCloseTo(v, 2));
    expect(fed.getProperties(el.expressID)[0].values[0].value).toBe("ELE.seb");
  });

  it("rejeita arquivo que não é projeto", () => {
    expect(() => sebLinkModel({ foo: 1 }, hostCs, levels)).toThrow();
  });
});
