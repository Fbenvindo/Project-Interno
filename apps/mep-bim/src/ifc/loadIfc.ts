// Leitura de modelos IFC com web-ifc: geometria (em metros, Y para cima),
// metadados MEP, pavimentos, sistemas e propriedades. Não depende de UI,
// então roda tanto no renderer quanto em Node (testes).
import {
  IFCBUILDINGSTOREY,
  IFCELEMENTQUANTITY,
  IFCPROPERTYSET,
  IFCRELAGGREGATES,
  IFCRELASSIGNSTOGROUP,
  IFCRELCONTAINEDINSPATIALSTRUCTURE,
  IFCRELDEFINESBYPROPERTIES,
  IFCRELDEFINESBYTYPE,
  IFCRELNESTS,
  IFCSPACE,
  IFCGRID,
  IFCUNITASSIGNMENT,
  IFCMAPCONVERSION,
  IFCSITE,
  IFCGEOMETRICREPRESENTATIONCONTEXT,
  IFCRELASSOCIATESMATERIAL,
  type FlatMesh,
  type IfcAPI,
} from "web-ifc";
import { classifyDiscipline, getCategory, isGenericMepType, isKnownIfcType } from "../core/disciplines";
import { CoordinateSystem } from "../core/math";
import type { StoreyLevel } from "../core/points";
import { deriveLength, deriveSize, systemsFromProps } from "../core/quantities";
import { chainSegments, cutMesh, type P2 } from "../core/plan/section";
import { ccw, polygonArea, type Space } from "../core/spaces";
import type { GridAxis } from "../core/grids";
import type { BBox, ElementInfo, PropertyGroup, PropertyValue, Vec3 } from "../core/types";
import { compoundToDegrees, EMPTY_GEOREF, type Georef } from "../core/georef";
import { MeshChunkBuilder, meshesOfChunks, type MeshChunk, type MeshPart } from "./meshChunks";
import { keepsFullGeometry, simplifyMesh, SIMPLIFY_DEFAULT, type SimplifyOptions } from "./simplify";

export interface ElementMesh {
  expressID: number;
  /** Posições em metros, coordenadas de mundo (Y para cima). */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** RGBA 0..1 definido no IFC. */
  color: [number, number, number, number];
}

export interface LoadedModel {
  modelID: number;
  schema: string;
  /** Fator da unidade de comprimento do projeto para metros. */
  unitToMeters: number;
  elements: ElementInfo[];
  meshes: ElementMesh[];
  /** Pavimentos ordenados por elevação. */
  storeys: string[];
  /** Cota de cada pavimento na cena (Y, metros). */
  storeyLevels: StoreyLevel[];
  /** Ambientes (IfcSpace) com contorno em planta. */
  spaces: Space[];
  /** Eixos do projeto (IfcGrid). */
  grids: GridAxis[];
  /** Conversão entre coordenadas da cena e do IFC. */
  coordinates: CoordinateSystem;
  /** Ponto base (IfcSite), survey point (IfcMapConversion), sistema de referência e norte verdadeiro. */
  georef: Georef;
  systems: string[];
  /**
   * Chave do modelo no cache: com ela o modo detalhado (Renderizar) lê a geometria completa das
   * peças que entraram simplificadas. Sem cache, null.
   */
  detailKey?: string | null;
  getProperties(expressID: number): PropertyGroup[];
  close(): void;
}

export type ProgressFn = (stage: string, fraction: number) => void;

/**
 * Tudo o que o app usa de um IFC, em dados puros (sem a API do web-ifc): pode ir de um
 * Web Worker para a interface e ser guardado no cache sem reprocessar o arquivo.
 */
export interface IfcData {
  schema: string;
  unitToMeters: number;
  elements: ElementInfo[];
  /** Malhas de todos os elementos em blocos de tamanho limitado (rápidos de transferir e guardar). */
  geometry: MeshChunk[];
  /**
   * Geometria completa das peças que entraram simplificadas em `geometry` (famílias muito
   * detalhadas). Não vai para a interface: fica no cache para o modo detalhado (Renderizar).
   */
  detail?: MeshChunk[];
  storeys: string[];
  storeyLevels: StoreyLevel[];
  spaces: Space[];
  grids?: GridAxis[];
  /** Matriz de coordenação do web-ifc (cena ⇄ IFC). */
  coordination: number[];
  georef: Georef;
  systems: string[];
  /** Conjuntos de propriedades (sem repetição) e quais pertencem a cada elemento. */
  propertyGroups: PropertyGroup[];
  propertiesOf: [number, number[]][];
}

export { IFC_DATA_VERSION } from "./ifcDataVersion";

/** Modelo pronto para o app a partir dos dados extraídos (do worker ou do cache). */
export function modelFromData(d: IfcData): LoadedModel {
  const byElement = new Map(d.propertiesOf);
  // Só as propriedades ficam presas ao modelo (não o IfcData inteiro com os blocos de geometria).
  const groups = d.propertyGroups;
  return {
    modelID: -1,
    schema: d.schema,
    unitToMeters: d.unitToMeters,
    elements: d.elements,
    meshes: meshesOfChunks(d.geometry),
    storeys: d.storeys,
    storeyLevels: d.storeyLevels,
    spaces: d.spaces,
    grids: d.grids ?? [],
    coordinates: new CoordinateSystem(d.coordination),
    georef: d.georef,
    systems: d.systems,
    getProperties: (id) => (byElement.get(id) ?? []).map((i) => groups[i]),
    close: () => {},
  };
}

/** Abre o modelo e extrai tudo o que o app precisa. `api` já deve estar inicializada. */
export function loadIfc(api: IfcAPI, bytes: Uint8Array, onProgress: ProgressFn = () => {}): LoadedModel {
  return modelFromData(extractIfc(api, bytes, onProgress, { keepDetail: false }));
}



const SYSTEM_GROUP_TYPES = new Set(["IFCSYSTEM", "IFCDISTRIBUTIONSYSTEM", "IFCDISTRIBUTIONCIRCUIT", "IFCBUILDINGSYSTEM"]);

/**
 * Lê o IFC e devolve os dados do app; o modelo é fechado no web-ifc ao final. `input` pode
 * ser um objeto { bytes }: depois de o web-ifc ler o arquivo, a referência é solta (num IFC
 * de 1 GB isso libera 1 GB enquanto a geometria é gerada).
 */
export function extractIfc(
  api: IfcAPI,
  input: Uint8Array | { bytes: Uint8Array | null },
  onProgress: ProgressFn = () => {},
  opts: { simplify?: SimplifyOptions | false; keepDetail?: boolean } = {},
): IfcData {
  const simplifyOpts = opts.simplify === false ? null : (opts.simplify ?? SIMPLIFY_DEFAULT);
  const keepDetail = opts.keepDetail ?? true;
  onProgress("Lendo arquivo IFC", 0);
  const holder = input instanceof Uint8Array ? { bytes: input as Uint8Array | null } : input;
  const modelID = api.OpenModel(holder.bytes!, { COORDINATE_TO_ORIGIN: true, CIRCLE_SEGMENTS: 16 });
  holder.bytes = null;
  if (modelID < 0) throw new Error("Não foi possível abrir o arquivo IFC.");

  const typeName = (id: number) => api.GetNameFromTypeCode(api.GetLineType(modelID, id)).toUpperCase();
  const line = (id: number, flatten = false) => api.GetLine(modelID, id, flatten);
  const idsOf = (type: number) => Array.from(api.GetLineIDsWithType(modelID, type));
  const val = (attr: unknown): any => (attr && typeof attr === "object" && "value" in attr ? (attr as any).value : attr);
  const refs = (attr: unknown): number[] => (Array.isArray(attr) ? attr.map((a) => val(a)).filter((v) => typeof v === "number") : []);

  // ---- Geometria -----------------------------------------------------------
  // Cada elemento é escrito direto nos blocos de geometria (sem malhas intermediárias).
  onProgress("Gerando geometria", 0);
  const partsOf = (flat: FlatMesh): { color: number[]; parts: MeshPart[] } => {
    const parts: MeshPart[] = [];
    let color = [0.8, 0.8, 0.8, 1];
    const n = flat.geometries.size();
    for (let i = 0; i < n; i++) {
      const placed = flat.geometries.get(i);
      if (i === 0) color = [placed.color.x, placed.color.y, placed.color.z, placed.color.w];
      const geom = api.GetGeometry(modelID, placed.geometryExpressID);
      const verts = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
      const index = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
      parts.push({ verts, index, matrix: placed.flatTransformation });
      geom.delete();
    }
    return { color, parts };
  };
  const buildMesh = (flat: FlatMesh): ElementMesh => {
    const { color, parts } = partsOf(flat);
    const pieces = parts.map((p) => ({ ...transform(p.verts, Array.from(p.matrix ?? IDENTITY16)), idx: Uint32Array.from(p.index) }));
    return { expressID: flat.expressID, ...merge(pieces), color: color as ElementMesh["color"] };
  };
  const builder = new MeshChunkBuilder();
  // Peças muito detalhadas entram simplificadas; a geometria completa delas fica à parte (detalhe).
  const detail = simplifyOpts && keepDetail ? new MeshChunkBuilder() : null;
  const fullBBox = new Map<number, BBox | null>();
  const t0 = Date.now();
  let lastReport = 0;
  api.StreamAllMeshes(modelID, (flat) => {
    const { color, parts } = partsOf(flat);
    let tris = 0;
    for (const p of parts) tris += p.index.length / 3;
    const simple = simplifyOpts && tris > simplifyOpts.maxTris && !keepsFullGeometry(typeName(flat.expressID)) ? simplifyParts(parts, simplifyOpts) : null;
    if (simple) {
      fullBBox.set(flat.expressID, partsBBox(parts));
      builder.add(flat.expressID, color, [simple]);
      detail?.add(flat.expressID, color, parts);
    } else builder.add(flat.expressID, color, parts);
    const now = Date.now();
    if (now - lastReport > 400) {
      lastReport = now;
      const mb = Math.round(builder.chunks.length * 64 * 3);
      onProgress(`Gerando geometria: ${builder.count.toLocaleString("pt-BR")} elementos · ${Math.round((now - t0) / 1000)} s${mb ? ` · ~${mb.toLocaleString("pt-BR")} MB` : ""}`, 0);
    }
  });
  const geometry = builder.done();
  const detailGeometry = detail?.done();
  const meshes = meshesOfChunks(geometry);

  // ---- Unidades e coordenadas ------------------------------------------------
  const unitToMeters = readLengthUnit();
  // Calculada pelo web-ifc durante a geração da geometria (COORDINATE_TO_ORIGIN).
  const coordinates = new CoordinateSystem(Array.from(api.GetCoordinationMatrix(modelID)));

  // ---- Estrutura espacial --------------------------------------------------
  onProgress("Lendo pavimentos e sistemas", 0.6);
  const parent = new Map<number, number>();
  for (const relType of [IFCRELAGGREGATES, IFCRELNESTS]) {
    for (const rid of idsOf(relType)) {
      const rel = line(rid);
      const owner = val(rel.RelatingObject);
      for (const child of refs(rel.RelatedObjects)) parent.set(child, owner);
    }
  }
  for (const rid of idsOf(IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
    const rel = line(rid);
    const owner = val(rel.RelatingStructure);
    for (const child of refs(rel.RelatedElements)) if (!parent.has(child)) parent.set(child, owner);
  }

  /** Cota (Z do IFC, unidade do projeto) pelo posicionamento: soma as cotas da cadeia de IfcLocalPlacement. */
  const placementZ = (pid: number | null | undefined): number | null => {
    let z = 0;
    let cur = pid;
    let any = false;
    for (let guard = 0; cur != null && guard < 30; guard++) {
      try {
        const lp = line(cur);
        const rel = val(lp.RelativePlacement);
        const loc = rel != null ? val(line(rel).Location) : null;
        const coords = loc != null ? line(loc).Coordinates : null;
        if (Array.isArray(coords) && coords.length > 2) {
          z += Number(val(coords[2])) || 0;
          any = true;
        }
        cur = val(lp.PlacementRelTo);
      } catch {
        break;
      }
    }
    return any ? z : null;
  };
  /** Colocação completa (origem e eixos, coordenadas e unidade do IFC) pela cadeia de IfcLocalPlacement. */
  type Frame = { t: Vec3; x: Vec3; y: Vec3; z: Vec3 };
  const nrm = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nums = (id: unknown, attr: string): Vec3 | null => {
    if (id == null) return null;
    const l = line(id as number)[attr];
    return Array.isArray(l) ? ([0, 1, 2].map((k) => Number(val(l[k])) || 0) as Vec3) : null;
  };
  const placementFrame = (pid: number | null | undefined): Frame | null => {
    const chain: Frame[] = [];
    let cur = pid;
    for (let guard = 0; cur != null && guard < 30; guard++) {
      try {
        const lp = line(cur);
        const rel = val(lp.RelativePlacement);
        const r = rel != null ? line(rel) : null;
        const t = r ? nums(val(r.Location), "Coordinates") ?? [0, 0, 0] : [0, 0, 0];
        const z = nrm((r && nums(val(r.Axis), "DirectionRatios")) ?? [0, 0, 1]);
        let x = (r && nums(val(r.RefDirection), "DirectionRatios")) ?? [1, 0, 0];
        // RefDirection projetado no plano perpendicular a z.
        const dz = x[0] * z[0] + x[1] * z[1] + x[2] * z[2];
        x = nrm([x[0] - dz * z[0], x[1] - dz * z[1], x[2] - dz * z[2]]);
        chain.push({ t: t as Vec3, x, y: cross(z, x), z });
        cur = val(lp.PlacementRelTo);
      } catch {
        break;
      }
    }
    if (!chain.length) return null;
    // Compõe do pai para o filho: mundo = pai ∘ filho.
    let w = chain[chain.length - 1];
    for (let i = chain.length - 2; i >= 0; i--) {
      const c = chain[i];
      const rot = (v: Vec3): Vec3 => [w.x[0] * v[0] + w.y[0] * v[1] + w.z[0] * v[2], w.x[1] * v[0] + w.y[1] * v[1] + w.z[1] * v[2], w.x[2] * v[0] + w.y[2] * v[1] + w.z[2] * v[2]];
      const tt = rot(c.t);
      w = { t: [w.t[0] + tt[0], w.t[1] + tt[1], w.t[2] + tt[2]], x: rot(c.x), y: rot(c.y), z: rot(c.z) };
    }
    return w;
  };
  /** Porta: origem e eixos na cena e o tipo de abertura (da porta ou do seu tipo/estilo). */
  const doorInfo = (id: number, data: any): Pick<ElementInfo, "frame" | "operation"> => {
    try {
      const f = placementFrame(val(data.ObjectPlacement));
      if (!f) return {};
      const k = unitToMeters;
      const o = coordinates.ifcToWorld([f.t[0] * k, f.t[1] * k, f.t[2] * k]);
      const toScene = (d: Vec3): Vec3 => {
        const q = coordinates.ifcToWorld([f.t[0] * k + d[0], f.t[1] * k + d[1], f.t[2] * k + d[2]]);
        return [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
      };
      let operation: string | null = val(data.OperationType) ?? null;
      const tid = typeObjectOf.get(id);
      if (!operation && tid != null) operation = val(line(tid).OperationType) ?? null;
      return { frame: { o, x: toScene(f.x), y: toScene(f.y) }, operation: operation ? String(operation) : null };
    } catch {
      return {};
    }
  };
  /** Camadas das paredes (IfcMaterialLayerSetUsage associado à parede). */
  const layerUsageOf = new Map<number, number>();
  for (const rid of idsOf(IFCRELASSOCIATESMATERIAL)) {
    try {
      const rel = line(rid);
      const mat = val(rel.RelatingMaterial);
      if (mat == null) continue;
      const m = line(mat);
      if (m.ForLayerSet == null) continue; // só IfcMaterialLayerSetUsage
      for (const o of refs(rel.RelatedObjects)) layerUsageOf.set(o, mat);
    } catch {
      /* material ilegível: ignora */
    }
  }
  const wallInfo = (id: number, data: any): Pick<ElementInfo, "frame" | "wallLayers"> => {
    const uid = layerUsageOf.get(id);
    if (uid == null) return {};
    try {
      const u = line(uid);
      const set = line(val(u.ForLayerSet));
      const layers = refs(set.MaterialLayers).map((l) => line(l));
      if (layers.length < 2) return {};
      const k = unitToMeters;
      const sense = String(val(u.DirectionSense) ?? "POSITIVE").includes("NEG") ? -1 : 1;
      let pos = (Number(val(u.OffsetFromReferenceLine)) || 0) * k;
      const divisions: number[] = [];
      layers.forEach((l, i) => {
        pos += sense * (Number(val(l.LayerThickness)) || 0) * k;
        if (i < layers.length - 1) divisions.push(pos);
      });
      const names = layers.map((l) => {
        const mid = val(l.Material);
        let n = val(l.Name) as string | null;
        if (!n && mid != null) n = val(line(mid).Name);
        return String(n ?? "");
      });
      const fr = doorInfo(id, data).frame;
      return fr ? { frame: fr, wallLayers: { divisions, names } } : {};
    } catch {
      return {};
    }
  };
  const storeyInfo = new Map<number, { name: string; elevation: number }>();
  for (const sid of idsOf(IFCBUILDINGSTOREY)) {
    const s = line(sid);
    // A cota que vale é a do posicionamento (a mesma que posiciona a geometria); o atributo
    // Elevation às vezes vem relativo ao edifício ou absoluto, conforme o exportador.
    const z = placementZ(val(s.ObjectPlacement));
    storeyInfo.set(sid, {
      name: val(s.Name) || val(s.LongName) || `Pavimento #${sid}`,
      elevation: z ?? Number(val(s.Elevation) ?? 0),
    });
  }
  const storeyOf = (id: number): string | null => {
    let cur: number | undefined = id;
    for (let guard = 0; cur != null && guard < 50; guard++) {
      const info = storeyInfo.get(cur);
      if (info) return info.name;
      cur = parent.get(cur);
    }
    return null;
  };

  // ---- Sistemas ------------------------------------------------------------
  const systemsByElement = new Map<number, { name: string; predefinedType: string | null }[]>();
  for (const rid of idsOf(IFCRELASSIGNSTOGROUP)) {
    const rel = line(rid);
    const gid = val(rel.RelatingGroup);
    if (gid == null || !SYSTEM_GROUP_TYPES.has(typeName(gid))) continue;
    const g = line(gid);
    const sys = { name: val(g.Name) || val(g.LongName) || `Sistema #${gid}`, predefinedType: val(g.PredefinedType) ?? null };
    for (const el of refs(rel.RelatedObjects)) {
      const list = systemsByElement.get(el) ?? [];
      list.push(sys);
      systemsByElement.set(el, list);
    }
  }

  // ---- Índice de propriedades e tipos ---------------------------------------
  const psetsByElement = new Map<number, { id: number; fromType: boolean }[]>();
  const typeObjectOf = new Map<number, number>();
  const pushPset = (el: number, id: number, fromType: boolean) => {
    const list = psetsByElement.get(el) ?? [];
    list.push({ id, fromType });
    psetsByElement.set(el, list);
  };
  for (const rid of idsOf(IFCRELDEFINESBYPROPERTIES)) {
    const rel = line(rid);
    const def = val(rel.RelatingPropertyDefinition);
    for (const el of refs(rel.RelatedObjects)) pushPset(el, def, false);
  }
  for (const rid of idsOf(IFCRELDEFINESBYTYPE)) {
    const rel = line(rid);
    const tid = val(rel.RelatingType);
    if (tid == null) continue;
    const typeObj = line(tid);
    for (const el of refs(rel.RelatedObjects)) {
      typeObjectOf.set(el, tid);
      for (const pid of refs(typeObj.HasPropertySets)) pushPset(el, pid, true);
    }
  }

  const propCache = new Map<number, PropertyGroup[]>();
  const getProperties = (expressID: number): PropertyGroup[] => {
    const cached = propCache.get(expressID);
    if (cached) return cached;
    const groups: PropertyGroup[] = [];
    for (const { id, fromType } of psetsByElement.get(expressID) ?? []) {
      const g = readPropertyDefinition(id, fromType);
      if (g && g.values.length) groups.push(g);
    }
    propCache.set(expressID, groups);
    return groups;
  };

  function readPropertyDefinition(id: number, fromType: boolean): PropertyGroup | null {
    const t = api.GetLineType(modelID, id);
    if (t !== IFCPROPERTYSET && t !== IFCELEMENTQUANTITY) return null;
    const def = line(id, true);
    const name = (val(def.Name) || "Propriedades") + (fromType ? " (tipo)" : "");
    if (t === IFCELEMENTQUANTITY) {
      const values = (def.Quantities ?? []).map((q: any) => ({
        name: String(val(q.Name) ?? "?"),
        value: num(
          val(q.LengthValue) ?? val(q.AreaValue) ?? val(q.VolumeValue) ?? val(q.CountValue) ?? val(q.WeightValue) ?? val(q.TimeValue),
        ),
      }));
      return { name, kind: "quantidades", values };
    }
    const values = (def.HasProperties ?? []).map((p: any) => ({
      name: String(val(p.Name) ?? "?"),
      value: propertyValue(p),
    }));
    return { name, kind: "propriedades", values };
  }

  // ---- Elementos -----------------------------------------------------------
  onProgress("Classificando elementos", 0.8);
  const elements: ElementInfo[] = [];
  const systemNames = new Set<string>();
  for (const mesh of meshes) {
    const id = mesh.expressID;
    const data = line(id);
    let ifcType = typeName(id);
    if (isGenericMepType(ifcType)) {
      const tid = typeObjectOf.get(id);
      const refined = tid != null ? typeName(tid).replace(/TYPE$/, "") : null;
      if (refined && refined !== ifcType && isKnownIfcType(refined)) ifcType = refined;
    }
    const predefinedType = val(data.PredefinedType) ?? null;
    let systems = systemsByElement.get(id) ?? [];

    const preliminary = classifyDiscipline({ ifcType, predefinedType, systems });
    const isBuildingElement = preliminary === "estrutura" || preliminary === "arquitetura";
    const props = isBuildingElement ? [] : getProperties(id);
    if (!systems.length && props.length) {
      systems = systemsFromProps(props).map((name) => ({ name, predefinedType: null }));
    }
    const discipline = isBuildingElement ? preliminary : classifyDiscipline({ ifcType, predefinedType, systems });
    const category = getCategory(ifcType);
    // Peça simplificada: a caixa é a da geometria completa (a leve pode encolher alguns mm).
    const bbox = fullBBox.get(mesh.expressID) ?? computeBBox(mesh.positions);
    systems.forEach((s) => systemNames.add(s.name));

    elements.push({
      expressID: id,
      globalId: val(data.GlobalId) ?? "",
      ifcType,
      name: val(data.Name) || `#${id}`,
      objectType: val(data.ObjectType) || null,
      predefinedType,
      typeObjectName: typeObjectOf.has(id) ? val(line(typeObjectOf.get(id)!).Name) || null : null,
      storey: storeyOf(id),
      systems: systems.map((s) => s.name),
      discipline,
      category,
      bbox,
      length: category === "segmento" ? deriveLength(props, unitToMeters, bbox) : null,
      size: isBuildingElement ? null : deriveSize(props, unitToMeters),
      ...(ifcType === "IFCDOOR" ? doorInfo(id, data) : {}),
      ...(ifcType === "IFCWALL" || ifcType === "IFCWALLSTANDARDCASE" ? wallInfo(id, data) : {}),
    });
  }

  // ---- Ambientes (IfcSpace): não vêm no StreamAllMeshes; são pedidos à parte ------
  const spaces: Space[] = [];
  const spaceIds = idsOf(IFCSPACE);
  if (spaceIds.length) {
    const spaceMeshes: ElementMesh[] = [];
    api.StreamMeshes(modelID, spaceIds, (flat) => spaceMeshes.push(buildMesh(flat)));
    for (const mesh of spaceMeshes) {
      const bbox = computeBBox(mesh.positions);
      if (!bbox) continue;
      // Contorno: corte horizontal na meia altura do volume do ambiente.
      const midY = (bbox.min[1] + bbox.max[1]) / 2;
      const segs = cutMesh(mesh.positions, mesh.indices, midY).map(({ a, b }): [P2, P2] => {
        const pa = coordinates.worldToIfc(a);
        const pb = coordinates.worldToIfc(b);
        return [[pa[0], pa[1]], [pb[0], pb[1]]];
      });
      const loops = chainSegments(segs).filter((c) => c.closed && c.points.length >= 3);
      if (!loops.length) continue;
      const outer = loops.reduce((best, c) => (Math.abs(polygonArea(c.points)) > Math.abs(polygonArea(best.points)) ? c : best));
      const polygon = ccw(outer.points);
      const data = line(mesh.expressID);
      spaces.push({
        expressID: mesh.expressID,
        globalId: val(data.GlobalId) ?? "",
        number: String(val(data.Name) ?? ""),
        name: String(val(data.LongName) ?? ""),
        storey: storeyOf(mesh.expressID),
        polygon,
        floorY: bbox.min[1],
        topY: bbox.max[1],
        area: Math.abs(polygonArea(polygon)),
      });
    }
    spaces.sort((a, b) => (a.storey ?? "").localeCompare(b.storey ?? "", "pt-BR") || a.number.localeCompare(b.number, "pt-BR", { numeric: true }));
  }

  // ---- Eixos (IfcGrid): cada IfcGridAxis com o nome e a linha em coordenadas do projeto ------
  const grids: GridAxis[] = [];
  for (const gid of idsOf(IFCGRID)) {
    try {
      const g = line(gid);
      const f = placementFrame(val(g.ObjectPlacement));
      const k = unitToMeters;
      const toPlan = (x: number, y: number): P2 => {
        const t = f ?? { t: [0, 0, 0] as Vec3, x: [1, 0, 0] as Vec3, y: [0, 1, 0] as Vec3 };
        return [(t.t[0] + t.x[0] * x + t.y[0] * y) * k, (t.t[1] + t.x[1] * x + t.y[1] * y) * k];
      };
      const guid = String(val(g.GlobalId) ?? gid);
      const storey = storeyOf(gid);
      for (const aid of [...refs(g.UAxes), ...refs(g.VAxes), ...refs(g.WAxes)]) {
        const ax = line(aid);
        const ends = curveEnds(val(ax.AxisCurve));
        if (!ends) continue;
        const sameSense = val(ax.SameSense);
        const [p, q] = sameSense === false ? [ends[1], ends[0]] : ends;
        const tag = String(val(ax.AxisTag) ?? "").trim();
        grids.push({ key: `${guid}|${tag}|${aid}`, tag, a: toPlan(p[0], p[1]), b: toPlan(q[0], q[1]), storey });
      }
    } catch {
      /* eixo ilegível: ignora */
    }
  }

  const sortedStoreys = [...storeyInfo.values()].sort((a, b) => a.elevation - b.elevation);
  const storeys = sortedStoreys.map((s) => s.name);
  // Conferência pela geometria: se a cota do pavimento ficar muito longe da base dos seus
  // elementos (exportação com cotas inconsistentes), vale a base dos elementos.
  const bottoms = new Map<string, number[]>();
  for (const e of elements) {
    if (!e.storey || !e.bbox) continue;
    const l = bottoms.get(e.storey) ?? [];
    l.push(e.bbox.min[1]);
    bottoms.set(e.storey, l);
  }
  const storeyLevels = sortedStoreys.map((s) => {
    const level = coordinates.ifcToWorld([0, 0, s.elevation * unitToMeters])[1];
    const b = (bottoms.get(s.name) ?? []).sort((x, y) => x - y);
    const median = b.length ? b[Math.floor(b.length / 2)] : null;
    return { name: s.name, level: median != null && Math.abs(median - level) > 10 ? median : level };
  });
  // ---- Propriedades: cada conjunto lido uma vez, compartilhado pelos elementos ----------
  onProgress("Lendo propriedades", 0.9);
  const propertyGroups: PropertyGroup[] = [];
  const groupIndex = new Map<string, number>();
  const propertiesOf: [number, number[]][] = [];
  for (const id of [...elements.map((e) => e.expressID), ...spaces.map((s) => s.expressID)]) {
    const list: number[] = [];
    for (const { id: pid, fromType } of psetsByElement.get(id) ?? []) {
      const key = `${pid}${fromType ? "t" : ""}`;
      let k = groupIndex.get(key);
      if (k === undefined) {
        const g = readPropertyDefinition(pid, fromType);
        k = g && g.values.length ? propertyGroups.push(g) - 1 : -1;
        groupIndex.set(key, k);
      }
      if (k >= 0) list.push(k);
    }
    if (list.length) propertiesOf.push([id, list]);
  }
  const georef = safeGeoref();
  const schema = api.GetModelSchema(modelID);
  api.CloseModel(modelID);
  onProgress("Concluído", 1);

  return {
    schema,
    unitToMeters,
    elements,
    geometry,
    ...(detailGeometry?.length ? { detail: detailGeometry } : {}),
    storeys,
    storeyLevels,
    spaces,
    grids,
    coordination: Array.from(coordinates.toJSON()),
    georef,
    systems: [...systemNames].sort((a, b) => a.localeCompare(b, "pt-BR")),
    propertyGroups,
    propertiesOf,
  };

  /** Pontas (x, y no sistema do eixo) de uma curva de eixo: polilinha, linha ou curva aparada. */
  function curveEnds(cid: number | null | undefined): [P2, P2] | null {
    if (cid == null) return null;
    const c = line(cid);
    const pt = (id: unknown): P2 | null => {
      const v = nums(val(id), "Coordinates");
      return v ? [v[0], v[1]] : null;
    };
    if (Array.isArray(c.Points)) {
      const ps = refs(c.Points).map(pt).filter((x): x is P2 => x != null);
      return ps.length >= 2 ? [ps[0], ps[ps.length - 1]] : null;
    }
    if (c.Pnt != null && c.Dir != null) {
      // IfcLine: ponto e vetor (direção × módulo); vale o trecho de 0 a 1.
      const o = pt(c.Pnt);
      const vec = line(val(c.Dir));
      const d = nums(val(vec.Orientation), "DirectionRatios");
      const mag = Number(val(vec.Magnitude)) || 1;
      if (!o || !d) return null;
      const l = Math.hypot(d[0], d[1]) || 1;
      return [o, [o[0] + (d[0] / l) * mag, o[1] + (d[1] / l) * mag]];
    }
    if (c.BasisCurve != null) {
      const base = curveEnds(val(c.BasisCurve));
      if (!base) return null;
      // Aparada por pontos (IfcCartesianPoint) ou por parâmetro na linha de base.
      const trim = (t: unknown): P2 | null => {
        for (const x of Array.isArray(t) ? t : []) {
          const v = val(x);
          if (typeof v === "number" && x && typeof x === "object" && (x as any).type === 5) {
            try {
              const p = pt(v);
              if (p) return p;
            } catch {
              /* não é ponto */
            }
          }
        }
        for (const x of Array.isArray(t) ? t : []) {
          const v = val(x);
          if (typeof v === "number" && !(x && typeof x === "object" && (x as any).type === 5)) {
            const [a, b] = base;
            return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v];
          }
        }
        return null;
      };
      const a = trim(c.Trim1) ?? base[0];
      const b = trim(c.Trim2) ?? base[1];
      return val(c.SenseAgreement) === false ? [b, a] : [a, b];
    }
    return null;
  }

  function safeGeoref(): Georef {
    try {
      return readGeoref();
    } catch (e) {
      console.warn("Georreferenciamento ilegível:", e);
      return EMPTY_GEOREF;
    }
  }

  /** IfcMapConversion + IfcProjectedCRS (IFC4), IfcSite (posição, lat/long) e TrueNorth do contexto. */
  function readGeoref(): Georef {
    const raw = (v: any): unknown => (v && typeof v === "object" ? ("_representationValue" in v ? v._representationValue : "value" in v ? v.value : v) : v);
    const n = (v: unknown) => {
      if (v == null) return null;
      const x = Number(raw(v));
      return Number.isFinite(x) ? x : null;
    };
    let map: Georef["map"] = null;
    let crs: Georef["crs"] = null;
    for (const id of idsOf(IFCMAPCONVERSION)) {
      const mc = line(id, true);
      const target = mc.TargetCRS;
      // Sem MapUnit no sistema do mapa, os valores estão na unidade do projeto.
      const mapUnit = target?.MapUnit;
      const k = mapUnit ? (val(mapUnit.Prefix) === "MILLI" ? 1e-3 : 1) : unitToMeters;
      map = {
        eastings: (n(mc.Eastings) ?? 0) * k,
        northings: (n(mc.Northings) ?? 0) * k,
        orthogonalHeight: (n(mc.OrthogonalHeight) ?? 0) * k,
        xAxisAbscissa: n(mc.XAxisAbscissa) ?? 1,
        xAxisOrdinate: n(mc.XAxisOrdinate) ?? 0,
        scale: n(mc.Scale) ?? 1,
      };
      if (target) {
        crs = {
          name: String(val(target.Name) ?? ""),
          description: val(target.Description) ?? null,
          geodeticDatum: val(target.GeodeticDatum) ?? null,
          mapProjection: val(target.MapProjection) ?? null,
          mapZone: val(target.MapZone) ?? null,
        };
      }
      break;
    }
    let site: Georef["site"] = null;
    for (const id of idsOf(IFCSITE)) {
      const st = line(id, true);
      const rel = st.ObjectPlacement?.RelativePlacement;
      const loc = rel?.Location?.Coordinates?.map((c: unknown) => (Number(val(c)) || 0) * unitToMeters) ?? [0, 0, 0];
      const ref = rel?.RefDirection?.DirectionRatios?.map((c: unknown) => Number(val(c)) || 0);
      const rotationDeg = ref ? (Math.atan2(ref[1] ?? 0, ref[0] ?? 1) * 180) / Math.PI : 0;
      const ang = (a: any) => {
        const list = Array.isArray(a) ? a : Array.isArray(a?.value) ? a.value : null;
        return list ? compoundToDegrees(list.map((x: unknown) => Number(raw(x)))) : null;
      };
      site = {
        latitude: ang(st.RefLatitude),
        longitude: ang(st.RefLongitude),
        elevation: n(st.RefElevation) != null ? n(st.RefElevation)! * unitToMeters : null,
        location: [loc[0] ?? 0, loc[1] ?? 0, loc[2] ?? 0],
        rotationDeg,
      };
      break;
    }
    let trueNorthDeg: number | null = null;
    for (const id of idsOf(IFCGEOMETRICREPRESENTATIONCONTEXT)) {
      const ctx = line(id, true);
      const tn = ctx.TrueNorth?.DirectionRatios?.map((c: unknown) => Number(val(c)) || 0);
      if (tn && (tn[0] || tn[1])) {
        // Norte verdadeiro: direção no plano XY; ângulo a partir de +Y, anti-horário.
        trueNorthDeg = (Math.atan2(-tn[0], tn[1]) * 180) / Math.PI;
        break;
      }
    }
    return { map, crs, site, trueNorthDeg };
  }

  function readLengthUnit(): number {
    const prefixes: Record<string, number> = { MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3 };
    for (const uid of idsOf(IFCUNITASSIGNMENT)) {
      const ua = line(uid, true);
      for (const u of ua.Units ?? []) {
        if (val(u?.UnitType) !== "LENGTHUNIT") continue;
        const prefix = val(u.Prefix);
        if (u.ConversionFactor) {
          const factor = Number(val(u.ConversionFactor.ValueComponent));
          const sub = u.ConversionFactor.UnitComponent;
          const subFactor = sub?.Prefix ? (prefixes[val(sub.Prefix)] ?? 1) : 1;
          if (Number.isFinite(factor) && factor > 0) return factor * subFactor;
          const name = String(val(u.Name) ?? "").toUpperCase();
          if (name.includes("INCH")) return 0.0254;
          if (name.includes("FOOT")) return 0.3048;
        }
        return prefix ? (prefixes[prefix] ?? 1) : 1;
      }
    }
    return 1;
  }
}

function num(v: unknown): PropertyValue {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : String(v);
}

function propertyValue(p: any): PropertyValue {
  const one = (v: any): PropertyValue => {
    if (v == null) return null;
    const raw = typeof v === "object" && "value" in v ? v.value : v;
    const typeHint = typeof v === "object" ? String(v.name ?? v.constructor?.name ?? "").toUpperCase() : "";
    if (typeHint.includes("BOOLEAN") || typeHint.includes("LOGICAL")) {
      if (raw === "T" || raw === true) return true;
      if (raw === "F" || raw === false) return false;
    }
    return typeof raw === "number" || typeof raw === "boolean" ? raw : String(raw);
  };
  if (p.NominalValue !== undefined) return one(p.NominalValue);
  const list = p.EnumerationValues ?? p.ListValues;
  if (Array.isArray(list)) return list.map((v: any) => one(v)).join(", ");
  if (p.UpperBoundValue || p.LowerBoundValue) {
    return `${one(p.LowerBoundValue) ?? "…"} – ${one(p.UpperBoundValue) ?? "…"}`;
  }
  return null;
}

const IDENTITY16 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Aplica a matriz 4x4 (column-major) do web-ifc ao array intercalado [x,y,z,nx,ny,nz]. */
function transform(verts: Float32Array, m: number[]): { pos: Float32Array; nor: Float32Array } {
  const count = verts.length / 6;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = verts[i * 6], y = verts[i * 6 + 1], z = verts[i * 6 + 2];
    const nx = verts[i * 6 + 3], ny = verts[i * 6 + 4], nz = verts[i * 6 + 5];
    pos[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    pos[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    pos[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    const tx = m[0] * nx + m[4] * ny + m[8] * nz;
    const ty = m[1] * nx + m[5] * ny + m[9] * nz;
    const tz = m[2] * nx + m[6] * ny + m[10] * nz;
    const len = Math.hypot(tx, ty, tz) || 1;
    nor[i * 3] = tx / len;
    nor[i * 3 + 1] = ty / len;
    nor[i * 3 + 2] = tz / len;
  }
  return { pos, nor };
}

function merge(parts: { pos: Float32Array; nor: Float32Array; idx: Uint32Array }[]) {
  if (parts.length === 1) return { positions: parts[0].pos, normals: parts[0].nor, indices: parts[0].idx };
  const vtx = parts.reduce((s, p) => s + p.pos.length, 0);
  const idx = parts.reduce((s, p) => s + p.idx.length, 0);
  const positions = new Float32Array(vtx);
  const normals = new Float32Array(vtx);
  const indices = new Uint32Array(idx);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    positions.set(p.pos, vo);
    normals.set(p.nor, vo);
    const base = vo / 3;
    for (let i = 0; i < p.idx.length; i++) indices[io + i] = p.idx[i] + base;
    vo += p.pos.length;
    io += p.idx.length;
  }
  return { positions, normals, indices };
}

function computeBBox(positions: Float32Array): BBox | null {
  if (!positions.length) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/**
 * Partes de uma peça simplificadas uma a uma (cada uma com a célula limitada pela própria
 * espessura: o vidro fino de uma porta não some junto com o batente). Partes pequenas ficam como
 * estão. null se a peça não reduz.
 */
function simplifyParts(parts: MeshPart[], o: SimplifyOptions): MeshPart | null {
  let total = 0;
  for (const p of parts) total += p.index.length / 3;
  const pieces: { pos: Float32Array; nor: Float32Array; idx: Uint32Array }[] = [];
  let reduced = 0;
  for (const p of parts) {
    const t = transform(p.verts, Array.from(p.matrix ?? IDENTITY16));
    const idx = Uint32Array.from(p.index);
    const tris = idx.length / 3;
    // Orçamento da parte proporcional ao seu peso na peça.
    const r = tris > 64 ? simplifyMesh(t.pos, idx, { ...o, maxTris: Math.max(32, Math.round((o.maxTris * tris) / total)) }) : null;
    if (r) {
      reduced += tris - r.indices.length / 3;
      pieces.push({ pos: r.positions, nor: r.normals, idx: r.indices });
    } else pieces.push({ ...t, idx });
  }
  if (!reduced) return null;
  const m = merge(pieces);
  const n = m.positions.length / 3;
  const verts = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    verts[i * 6] = m.positions[i * 3];
    verts[i * 6 + 1] = m.positions[i * 3 + 1];
    verts[i * 6 + 2] = m.positions[i * 3 + 2];
    verts[i * 6 + 3] = m.normals[i * 3];
    verts[i * 6 + 4] = m.normals[i * 3 + 1];
    verts[i * 6 + 5] = m.normals[i * 3 + 2];
  }
  return { verts, index: m.indices };
}

/** Caixa das partes já transformadas para o mundo. */
function partsBBox(parts: MeshPart[]): BBox | null {
  let box: BBox | null = null;
  for (const p of parts) {
    const b = computeBBox(transform(p.verts, Array.from(p.matrix ?? IDENTITY16)).pos);
    if (!b) continue;
    box = box ? { min: [0, 1, 2].map((k) => Math.min(box!.min[k], b.min[k])) as Vec3, max: [0, 1, 2].map((k) => Math.max(box!.max[k], b.max[k])) as Vec3 } : b;
  }
  return box;
}
