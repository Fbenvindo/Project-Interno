// Vínculo de projeto SmartEasyBIM (.seb): os pontos, trechos (eletrodutos, tubulações,
// eletrocalhas...) e caixas de passagem de outro projeto, montados com as peças da biblioteca
// e sobrepostos ao modelo principal como um vínculo somente leitura (igual a um IFC vinculado).
// O IFC de arquitetura do outro projeto não entra: ele já está (ou não) no principal.
import {
  DEFAULT_INSTALL_SETTINGS,
  boxElements,
  pullBoxes,
} from "../core/conduits";
import { effectiveGeoref, EMPTY_GEOREF } from "../core/georef";
import type { CoordinateSystem } from "../core/math";
import {
  pointVisuals,
  runVisuals,
  visualMesh,
  type PointVisual,
} from "../core/mepScene";
import { pointToElement, type StoreyLevel } from "../core/points";
import { deserializeProject } from "../core/project";
import { runElements } from "../core/runs";
import type { ElementInfo, PropertyGroup, PropertyValue } from "../core/types";
import type { ElementMesh, LoadedModel } from "./loadIfc";

/** Arquivo de projeto (.seb ou .json) em vez de IFC. */
export const isSebFile = (name: string) => /\.(seb|json)$/i.test(name);

function hexRgba(hex: string): [number, number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(
    h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6),
    16,
  );
  if (!Number.isFinite(n)) return [0.6, 0.6, 0.6, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
}

/** Normais por vértice (média das faces). */
function vertexNormals(pos: Float32Array, idx: Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      n[k] += nx;
      n[k + 1] += ny;
      n[k + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/**
 * Modelo (como o de um IFC lido) com as instalações de um projeto .seb. `cs` é o sistema de
 * coordenadas do principal: o .seb guarda coordenadas do projeto (IFC), e o vínculo é
 * posicionado depois por `prepareLink`, com o mesmo alinhamento dos vínculos IFC.
 */
export function sebLinkModel(
  json: unknown,
  cs: CoordinateSystem,
  levels: StoreyLevel[],
): LoadedModel {
  if (
    !json ||
    typeof json !== "object" ||
    !Array.isArray((json as { pontos?: unknown }).pontos)
  )
    throw new Error("Arquivo de projeto SmartEasyBIM inválido.");
  const data = deserializeProject(json, cs);
  const S = data.installSettings ?? DEFAULT_INSTALL_SETTINGS;
  const { points, runs } = data;
  const boxes = pullBoxes(runs, points, undefined, S);
  const sourceElements: ElementInfo[] = [
    ...points.map(pointToElement),
    ...runElements(runs, levels),
    ...boxElements(boxes, runs, levels),
  ];
  const visuals: PointVisual[] = [
    ...pointVisuals(points, runs),
    ...runVisuals(runs, points, boxes, S),
  ];

  // Ids próprios do vínculo: positivos e sequenciais (os do projeto de origem são negativos).
  const ids = new Map<number, number>();
  const idOf = (src: number) => {
    let id = ids.get(src);
    if (id === undefined) ids.set(src, (id = ids.size + 1));
    return id;
  };
  const extra = new Map<number, PropertyGroup[]>();
  const pointById = new Map(points.map((p) => [p.id, p]));
  const elements = sourceElements.map((e): ElementInfo => {
    const id = idOf(e.expressID);
    const p = pointById.get(e.expressID);
    if (p && Object.keys(p.params).length)
      extra.set(id, [
        {
          name: "Parâmetros",
          kind: "propriedades",
          values: Object.entries(p.params).map(([name, value]) => ({
            name,
            value: value as PropertyValue,
          })),
        },
      ]);
    return { ...e, expressID: id, origin: "ifc", obb: e.obb };
  });
  const meshes: ElementMesh[] = [];
  for (const v of visuals) {
    const m = visualMesh(v);
    if (!m.indices.length) continue;
    meshes.push({
      expressID: idOf(v.id),
      positions: m.positions,
      normals: vertexNormals(m.positions, m.indices),
      indices: m.indices,
      color: hexRgba(v.color),
    });
  }
  const byId = new Map(elements.map((e) => [e.expressID, e]));
  const g = data.georef;
  const georef = g
    ? effectiveGeoref(EMPTY_GEOREF, { ...g, source: "manual" })
    : EMPTY_GEOREF;
  return {
    modelID: -1,
    schema: "SEB",
    unitToMeters: 1,
    elements,
    meshes,
    storeys: levels.map((l) => l.name),
    storeyLevels: levels,
    spaces: [],
    grids: [],
    coordinates: cs,
    georef,
    systems: [...new Set(elements.flatMap((e) => e.systems))].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    ),
    getProperties(id) {
      const e = byId.get(id);
      if (!e) return [];
      const vals: { name: string; value: PropertyValue }[] = [
        { name: "Nome", value: e.name },
        { name: "Tipo", value: e.objectType },
        { name: "Classe IFC", value: e.ifcType },
        { name: "Pavimento", value: e.storey },
        { name: "Sistema", value: e.systems.join(", ") || null },
        { name: "Dimensão", value: e.size },
        {
          name: "Comprimento (m)",
          value: e.length != null ? Math.round(e.length * 100) / 100 : null,
        },
      ];
      return [
        {
          name: "Projeto vinculado",
          kind: "propriedades",
          values: vals.filter((v) => v.value != null && v.value !== ""),
        },
        ...(extra.get(id) ?? []),
      ];
    },
    close: () => {},
  };
}
