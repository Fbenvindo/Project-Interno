// Pontos locados pelo usuário: representação, conversão para ElementInfo
// (para quantitativos, filtros e interferências) e arquivo de projeto.
import { principalOf } from "./floors";
import { getCategory } from "./disciplines";
import { COMPONENT_BY_ID, type ComponentDef } from "./library";
import type { CoordinateSystem } from "./math";
import { CEILING_REF_LABEL, type CeilingMount, type CeilingRef } from "./placement";
import { assemblyCircuitLabels, assemblySize, hasModuleWiring, boxLabel, DEFAULT_WALL_FINISH, embeddedBoxSize, capacity, MODULES, modulesText, slotsUsed, type DeviceAssembly, type ModuleKind } from "./devices";
import type { OBB } from "./obb";
import { QGBT_ID, qgbtSize } from "./qgbt";
import { hvacSize } from "./hvac";
import { hidrSize, migrarParamsHidr } from "./hidr/catalogo";
import { QD_ID, qdLayout, qdSaliencia, qdSize } from "./qdTerminal";
import type { BBox, ElementInfo, PropertyGroup, Vec3 } from "./types";

export interface PlacedPoint {
  /** Identificador negativo e único na sessão; usado como expressID na cena. */
  id: number;
  /** GlobalId IFC estável entre sessões. */
  guid: string;
  componentId: string;
  tag: string;
  /** Centro do componente (cena). */
  position: Vec3;
  /** Rotação em torno do eixo vertical (rad). */
  rotation: number;
  /** Altura de montagem (mm), com o significado da fixação do componente. */
  height: number;
  /** Y da superfície de referência (piso ou teto). */
  refLevel: number;
  storey: string | null;
  system: string;
  params: Record<string, string | number>;
  /** Circuito (uid) ao qual o ponto pertence. */
  circuit?: string | null;
  /** Itens de teto: alinhados ao forro, no entreforro ou na laje. */
  ceiling?: CeilingMount;
  /** Tomadas e interruptores: caixa/condulete e módulos. */
  assembly?: DeviceAssembly;
}

/** Tamanho real do ponto (mm): o do QGBT (pelos parâmetros), o da montagem (caixa/condulete), senão o do componente. */
export function pointSize(p: Pick<PlacedPoint, "assembly"> & { params?: PlacedPoint["params"] }, def: ComponentDef): [number, number, number] {
  if (def.id === QGBT_ID && p.params) return qgbtSize(p.params);
  if (def.id === QD_ID && p.params) return qdSize(p.params);
  const hv = hvacSize(def.id, p.params) ?? hidrSize(def.id, p.params);
  if (hv) return hv;
  return p.assembly ? assemblySize(p.assembly) : def.size;
}

/** Definição com o tamanho real do ponto (para cálculos de cota que leem `def.size`). */
export function sizedDef(p: Pick<PlacedPoint, "assembly"> & { params?: PlacedPoint["params"] }, def: ComponentDef): ComponentDef {
  const size = pointSize(p, def);
  return size === def.size ? def : { ...def, size };
}

/**
 * Nova posição quando o tamanho do ponto muda (ex.: outro modelo de equipamento): o item continua
 * apoiado na mesma face (parede, teto ou piso).
 */
export function resizedPosition(p: Pick<PlacedPoint, "position" | "rotation">, def: ComponentDef, before: [number, number, number], after: [number, number, number]): Vec3 {
  if (def.mounting === "parede") {
    const s = (after[1] - before[1]) / 2000;
    return [p.position[0] + Math.sin(p.rotation) * s, p.position[1], p.position[2] + Math.cos(p.rotation) * s];
  }
  const dy = (after[2] - before[2]) / 2000;
  return [p.position[0], p.position[1] + (def.mounting === "teto" ? -dy : dy), p.position[2]];
}

/**
 * Caixa embutida de um ponto de parede (tomada, interruptor…): face externa na alvenaria sem
 * acabamento, atrás da placa (que fica na face acabada). Null se o ponto não tem caixa embutida.
 * `n`: normal da parede para o ambiente; `r`: ao longo da parede; `size`: largura, altura e
 * profundidade (m).
 */
export function embeddedBox(
  p: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId"> & { params?: PlacedPoint["params"] },
): { center: Vec3; n: Vec3; r: Vec3; size: [number, number, number] } | null {
  const def = COMPONENT_BY_ID[p.componentId];
  if (def?.id === QD_ID && p.params) {
    // Quadro de embutir: caixa na alvenaria atrás do espelho (o eletroduto chega nela).
    const l = qdLayout(p.params);
    const t = l.tamanho;
    if (l.instalacao !== "Embutir" || !t.caixa) return null;
    const n: Vec3 = [Math.sin(p.rotation), 0, Math.cos(p.rotation)];
    const r: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
    const c = t.caixa / 1000;
    const k = -(qdSaliencia(t) / 2000 + c / 2);
    return { center: [p.position[0] + n[0] * k, p.position[1], p.position[2] + n[2] * k], n, r, size: [(t.w - 20) / 1000, (t.h - 20) / 1000, c] };
  }
  if (!def || def.mounting !== "parede" || !p.assembly || p.assembly.install !== "embutida") return null;
  const n: Vec3 = [Math.sin(p.rotation), 0, Math.cos(p.rotation)];
  const r: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
  const [w, h, d] = embeddedBoxSize(p.assembly.box).map((x) => x / 1000) as [number, number, number];
  const finish = (p.assembly.finish ?? DEFAULT_WALL_FINISH) / 1000;
  const k = -(pointSize(p as PlacedPoint, def)[1] / 2000 + finish + d / 2);
  return { center: [p.position[0] + n[0] * k, p.position[1], p.position[2] + n[2] * k], n, r, size: [w, h, d] };
}

/**
 * Saída do eletroduto na caixa embutida, na face voltada para `toward`: base ou topo (subida e
 * descida), lateral (ao longo da parede) ou fundo (atravessando a parede).
 */
export function boxExit(box: NonNullable<ReturnType<typeof embeddedBox>>, toward: Vec3): Vec3 {
  const c = box.center;
  const d: Vec3 = [toward[0] - c[0], toward[1] - c[1], toward[2] - c[2]];
  const along = d[0] * box.r[0] + d[2] * box.r[2];
  const across = d[0] * box.n[0] + d[2] * box.n[2];
  const [w, h, dep] = box.size;
  if (Math.abs(d[1]) >= Math.abs(along) && Math.abs(d[1]) >= Math.abs(across)) return [c[0], c[1] + Math.sign(d[1]) * (h / 2), c[2]];
  if (Math.abs(along) >= Math.abs(across)) {
    const k = Math.sign(along) * (w / 2);
    return [c[0] + box.r[0] * k, c[1], c[2] + box.r[2] * k];
  }
  const k = Math.sign(across) * (dep / 2);
  return [c[0] + box.n[0] * k, c[1], c[2] + box.n[2] * k];
}

/**
 * Pontas do eletroduto no centro de uma caixa embutida passam para a face da caixa (o tubo entra
 * pela base, pelo topo ou pela lateral, nunca pelo meio da caixa).
 */
export function trimAtBoxes(vertices: Vec3[], points: PlacedPoint[]): Vec3[] {
  if (vertices.length < 2) return vertices;
  const fix = (end: Vec3, next: Vec3): Vec3 => {
    for (const p of points) {
      const b = embeddedBox(p);
      if (!b) continue;
      if (Math.hypot(end[0] - b.center[0], end[1] - b.center[1], end[2] - b.center[2]) > 0.002) continue;
      return boxExit(b, next);
    }
    return end;
  };
  const v = [...vertices];
  v[0] = fix(v[0], v[1]);
  v[v.length - 1] = fix(v[v.length - 1], v[v.length - 2]);
  return v;
}

export interface StoreyLevel {
  name: string;
  /** Cota do pavimento na cena (Y). */
  level: number;
}

let nextId = -1;
/** Novo identificador de sessão para um ponto (sempre negativo). */
export function newPointId(): number {
  return nextId--;
}

const GUID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** GlobalId IFC aleatório (22 caracteres; o primeiro entre 0 e 3). */
export function newGuid(): string {
  const bytes = new Uint8Array(22);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b, i) => GUID_CHARS[i === 0 ? b % 4 : b % 64]).join("");
}

/**
 * Pavimento de uma cota: o mais alto cujo nível está abaixo (tolerância de 5 cm). Os níveis do
 * mesmo andar (osso, acabado, forro) dão o pavimento principal do andar.
 */
export function storeyAt(y: number, levels: StoreyLevel[]): string | null {
  if (!levels.length) return null;
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  let found = sorted[0];
  for (const s of sorted) if (s.level <= y + 0.05) found = s;
  return principalOf(levels, found.name);
}

/**
 * Pavimento de um componente pela superfície onde ele é fixado: itens de
 * parede e piso pertencem ao pavimento do piso; itens de teto, ao pavimento
 * do ambiente abaixo do teto (e não ao pavimento de cima da laje).
 */
export function storeyForMounting(mounting: ComponentDef["mounting"], refLevel: number, levels: StoreyLevel[]): string | null {
  return storeyAt(mounting === "teto" ? refLevel - 0.1 : refLevel, levels);
}

/** Próxima etiqueta livre para o prefixo (ex.: L1, L2… ou T7). */
export function nextTag(points: PlacedPoint[], prefix: string): string {
  const re = new RegExp(`^${prefix.replace(/[^A-Za-z0-9]/g, "")}(\\d+)$`);
  let max = 0;
  for (const p of points) {
    const m = p.tag.match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

/** Texto livre e opcional de identificação do ponto, desenhado na planta junto à etiqueta. */
export const IDENT_PARAM = "Identificação";

/** Parâmetros que o usuário informa e que valem para qualquer componente (mantidos ao trocar o componente). */
export function carryParams(prev: Record<string, string | number>, def: ComponentDef): Record<string, string | number> {
  const out = defaultParams(def);
  if (prev.Circuito && "Circuito" in out) out.Circuito = prev.Circuito;
  if (prev[IDENT_PARAM]) out[IDENT_PARAM] = prev[IDENT_PARAM];
  return out;
}

export function defaultParams(def: ComponentDef): Record<string, string | number> {
  return Object.fromEntries(def.params.map((p) => [p.name, p.default]));
}

export function pointBBox(p: PlacedPoint, def: ComponentDef): BBox {
  const [w, d, h] = pointSize(p, def).map((v) => v / 2000);
  const c = Math.abs(Math.cos(p.rotation));
  const s = Math.abs(Math.sin(p.rotation));
  const ex = c * w + s * d;
  const ez = s * w + c * d;
  const [x, y, z] = p.position;
  return { min: [x - ex, y - h, z - ez], max: [x + ex, y + h, z + ez] };
}

/** Caixa orientada do componente (cilindros aproximados pela caixa circunscrita). */
/**
 * Ponta de eletroduto dentro do ponto: no volume do componente ou, nos pontos de parede, na
 * caixa embutida atrás dele (até 8 cm para dentro da parede).
 */
export function endInPoint(e: Vec3, pt: PlacedPoint, def: ComponentDef | undefined): boolean {
  if (!def) return Math.hypot(e[0] - pt.position[0], e[1] - pt.position[1], e[2] - pt.position[2]) < 0.05;
  const o = pointOBB(pt, def);
  const inside = (p: Vec3) =>
    o.axes.every((ax, i) => Math.abs((p[0] - o.center[0]) * ax[0] + (p[1] - o.center[1]) * ax[1] + (p[2] - o.center[2]) * ax[2]) <= o.half[i] + 0.002);
  if (inside(e)) return true;
  if (def.mounting !== "parede") return false;
  const b = embeddedBox(pt);
  if (b) {
    const q: Vec3 = [e[0] - b.center[0], e[1] - b.center[1], e[2] - b.center[2]];
    const tol = 0.005;
    if (
      Math.abs(q[0] * b.r[0] + q[2] * b.r[2]) <= b.size[0] / 2 + tol &&
      Math.abs(q[1]) <= b.size[1] / 2 + tol &&
      Math.abs(q[0] * b.n[0] + q[2] * b.n[2]) <= b.size[2] / 2 + tol
    )
      return true;
  }
  const n: Vec3 = [Math.sin(pt.rotation), 0, Math.cos(pt.rotation)];
  // Atrás do ponto, dentro da parede: centro da caixa embutida (metade da placa + 2,5 cm) e até 8 cm.
  const box = pointSize(pt, def)[1] / 2000 + 0.025;
  return [0.08, 0.04, box].some((k) => inside([e[0] + n[0] * k, e[1], e[2] + n[2] * k]));
}

export function pointOBB(p: PlacedPoint, def: ComponentDef): OBB {
  const c = Math.cos(p.rotation);
  const s = Math.sin(p.rotation);
  return {
    center: p.position,
    axes: [[c, 0, -s], [0, 1, 0], [s, 0, c]],
    half: [pointSize(p, def)[0] / 2000, pointSize(p, def)[2] / 2000, pointSize(p, def)[1] / 2000],
  };
}

export function pointToElement(p: PlacedPoint): ElementInfo {
  const def = COMPONENT_BY_ID[p.componentId];
  return {
    expressID: p.id,
    globalId: p.guid,
    ifcType: def.ifcType,
    name: `${p.tag} - ${def.label}${p.assembly ? ` (${modulesText(p.assembly.modules)})` : ""}`,
    objectType: def.label,
    predefinedType: def.predefinedType,
    storey: p.storey,
    systems: p.system ? [p.system] : [],
    discipline: def.discipline,
    category: getCategory(def.ifcType),
    bbox: pointBBox(p, def),
    length: null,
    size: p.assembly ? boxLabel(p.assembly) : null,
    origin: "locacao",
    obb: pointOBB(p, def),
  };
}

export function pointProperties(p: PlacedPoint): PropertyGroup[] {
  const def = COMPONENT_BY_ID[p.componentId];
  const unitOf = new Map(def.params.map((x) => [x.name, x.unit]));
  return [
    {
      name: "Locação",
      kind: "propriedades",
      values: [
        { name: "Etiqueta", value: p.tag },
        { name: "Componente", value: def.label },
        { name: "Fixação", value: def.mounting },
        ...(p.ceiling ? [{ name: "Referência no teto", value: CEILING_REF_LABEL[p.ceiling.ref] }] : []),
        ...(p.ceiling && p.ceiling.ref !== "laje"
          ? [{ name: p.ceiling.ref === "forro" ? "Altura do forro (sem forro no modelo)" : "Altura do fundo (piso)", value: `${Math.round(p.ceiling.level)} mm` }]
          : []),
        { name: heightLabel(def), value: `${Math.round(p.height)} mm` },
        ...(p.assembly
          ? [
              { name: "Instalação", value: p.assembly.install === "embutida" ? "Embutida na parede" : "Aparente (sobre a parede)" },
              ...(p.assembly.weatherproof ? [{ name: "Proteção", value: "À prova de tempo IP55 (tampa articulada)" }] : []),
              { name: "Caixa", value: boxLabel(p.assembly) },
              { name: "Módulos", value: `${modulesText(p.assembly.modules)} (${slotsUsed(p.assembly.modules)}/${capacity(p.assembly.box)})` },
              ...(hasModuleWiring(p.assembly) ? [{ name: "Circuitos dos módulos", value: assemblyCircuitLabels(p.assembly, String(p.params.Circuito ?? "")).join(", ") }] : []),
              ...(p.assembly.extra ?? []).map((e, i) => ({
                name: `Caixa ${i + 2}`,
                value: `${boxLabel({ install: p.assembly!.install, box: e.box })} a ${Math.round(e.height)} mm: ${modulesText(e.modules)} (${slotsUsed(e.modules)}/${capacity(e.box)})${e.conduit === false ? " — sem eletroduto entre as caixas" : " — com eletroduto entre as caixas"}`,
              })),
            ]
          : []),
        { name: "Dimensões (L×P×A)", value: `${pointSize(p, def).join("×")} mm` },
        ...Object.entries(p.params).map(([name, value]) => ({
          name: unitOf.get(name) ? `${name} (${unitOf.get(name)})` : name,
          value,
        })),
      ],
    },
  ];
}

export function heightLabel(def: ComponentDef): string {
  if (def.mounting === "parede") return "Altura do centro (piso)";
  if (def.mounting === "teto") return "Afastamento do teto";
  return "Altura acima do piso";
}

// ---- Arquivo de locação (.mepbim.json) -------------------------------------

export const LOCACAO_FORMAT = "mep-bim/locacao";

interface StoredPoint {
  guid: string;
  componente: string;
  etiqueta: string;
  /** Centro em coordenadas IFC (metros, Z para cima). */
  posicao: Vec3;
  /** Cota IFC (m) da superfície de referência. */
  nivelReferencia: number;
  rotacao: number;
  altura: number;
  pavimento: string | null;
  sistema: string;
  parametros: Record<string, string | number>;
  circuito?: string | null;
  /** Itens de teto: referência e altura (mm acima do piso). */
  teto?: { referencia: CeilingRef; alturaMm: number };
  /** Tomadas e interruptores: instalação, caixa e módulos. */
  montagem?: { instalacao: DeviceAssembly["install"]; caixa: DeviceAssembly["box"]; modulos: ModuleKind[]; acabamentoMm?: number; provaDeTempo?: boolean; circuitos?: (StoredWiring | null)[]; outrasCaixas?: { caixa: DeviceAssembly["box"]; modulos: ModuleKind[]; alturaMm: number; semTubulacao?: boolean; circuitos?: (StoredWiring | null)[] }[] };
}

/** Circuito de um módulo no arquivo: circuito, comando (letra) e ordem (paralelos/intermediários). */
interface StoredWiring {
  circuito?: string;
  comando?: string;
  ordem?: number;
}

function storeWiring(w: DeviceAssembly["wiring"]): { circuitos?: (StoredWiring | null)[] } {
  if (!w?.some((x) => x && (x.circuit || x.command || x.order))) return {};
  return { circuitos: w.map((x) => (x && (x.circuit || x.command || x.order) ? { ...(x.circuit ? { circuito: x.circuit } : {}), ...(x.command ? { comando: x.command } : {}), ...(x.order ? { ordem: x.order } : {}) } : null)) };
}

/** Módulos conhecidos e o circuito de cada um (a mesma posição, mesmo quando algum módulo sai). */
function readModules(mods: unknown, wiring: unknown): { modules: ModuleKind[]; wiring?: DeviceAssembly["wiring"] } {
  const ms = Array.isArray(mods) ? (mods as ModuleKind[]) : [];
  const ws = Array.isArray(wiring) ? (wiring as (StoredWiring | null)[]) : [];
  const keep = ms.map((m, i) => [m, ws[i] ?? null] as const).filter(([m]) => m in MODULES);
  const out = keep.map(([, w]) => (w ? { ...(w.circuito ? { circuit: String(w.circuito) } : {}), ...(w.comando ? { command: String(w.comando) } : {}), ...(Number(w.ordem) > 0 ? { order: Math.floor(Number(w.ordem)) } : {}) } : null));
  return { modules: keep.map(([m]) => m), ...(out.some((x) => x) ? { wiring: out } : {}) };
}

export interface LocacaoFile {
  formato: typeof LOCACAO_FORMAT;
  versao: 1 | 2 | 3 | 4;
  modeloIfc: string | null;
  salvoEm: string;
  pontos: StoredPoint[];
}

export function serializePoints(points: PlacedPoint[], cs: CoordinateSystem, modelName: string | null): LocacaoFile {
  return {
    formato: LOCACAO_FORMAT,
    versao: 1,
    modeloIfc: modelName,
    salvoEm: new Date().toISOString(),
    pontos: points.map((p) => ({
      guid: p.guid,
      componente: p.componentId,
      etiqueta: p.tag,
      posicao: cs.worldToIfc(p.position).map(round6) as Vec3,
      nivelReferencia: round6(cs.worldToIfc([p.position[0], p.refLevel, p.position[2]])[2]),
      rotacao: round6(p.rotation),
      altura: p.height,
      pavimento: p.storey,
      sistema: p.system,
      parametros: p.params,
      ...(p.circuit ? { circuito: p.circuit } : {}),
      ...(p.ceiling ? { teto: { referencia: p.ceiling.ref, alturaMm: p.ceiling.level } } : {}),
      ...(p.assembly ? { montagem: {
              instalacao: p.assembly.install,
              caixa: p.assembly.box,
              modulos: p.assembly.modules,
              ...(p.assembly.finish != null ? { acabamentoMm: p.assembly.finish } : {}),
              ...(p.assembly.weatherproof ? { provaDeTempo: true } : {}),
              ...storeWiring(p.assembly.wiring),
              ...(p.assembly.extra?.length ? { outrasCaixas: p.assembly.extra.map((e) => ({ caixa: e.box, modulos: e.modules, alturaMm: e.height, ...(e.conduit === false ? { semTubulacao: true } : {}), ...storeWiring(e.wiring) })) } : {}),
            },
          } : {}),
    })),
  };
}

export function deserializePoints(json: unknown, cs: CoordinateSystem): PlacedPoint[] {
  const file = json as LocacaoFile;
  if (!file || file.formato !== LOCACAO_FORMAT || !Array.isArray(file.pontos)) {
    throw new Error("Arquivo de locação inválido.");
  }
  const missing = [...new Set(file.pontos.map((s) => s.componente).filter((c) => !COMPONENT_BY_ID[c]))];
  if (missing.length)
    throw new Error(
      `o projeto usa ${missing.length} elemento(s) que não estão na biblioteca deste computador (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}). ` +
        "Importe a biblioteca de origem (Arquivo › Importar biblioteca) ou abra o projeto salvo numa versão que leva a biblioteca junto.",
    );
  return file.pontos.map((s) => {
    const [x, y] = s.posicao;
    return {
      id: newPointId(),
      guid: s.guid,
      componentId: s.componente,
      tag: s.etiqueta,
      position: cs.ifcToWorld(s.posicao),
      rotation: s.rotacao,
      height: s.altura,
      refLevel: cs.ifcToWorld([x, y, s.nivelReferencia])[1],
      storey: s.pavimento,
      system: s.sistema,
      params: migrarParamsHidr(s.componente, s.parametros ?? {}),
      circuit: s.circuito ?? null,
      ...(s.teto && s.teto.referencia in CEILING_REF_LABEL ? { ceiling: { ref: s.teto.referencia, level: Number(s.teto.alturaMm) || 0 } } : {}),
      ...(s.montagem
        ? {
            assembly: {
              install: s.montagem.instalacao === "aparente" ? ("aparente" as const) : ("embutida" as const),
              box: s.montagem.caixa === "4x4" ? ("4x4" as const) : s.montagem.caixa === "20x20" ? ("20x20" as const) : ("4x2" as const),
              ...readModules(s.montagem.modulos, s.montagem.circuitos),
              ...(Number.isFinite(Number(s.montagem.acabamentoMm)) && s.montagem.acabamentoMm != null ? { finish: Number(s.montagem.acabamentoMm) } : {}),
              ...(s.montagem.provaDeTempo ? { weatherproof: true } : {}),
              ...(Array.isArray(s.montagem.outrasCaixas) && s.montagem.outrasCaixas.length
                ? {
                    extra: s.montagem.outrasCaixas.map((e) => ({
                      box: e.caixa === "4x4" ? ("4x4" as const) : e.caixa === "20x20" ? ("20x20" as const) : ("4x2" as const),
                      ...readModules(e.modulos, e.circuitos),
                      height: Number(e.alturaMm) || 0,
                      ...(e.semTubulacao ? { conduit: false } : {}),
                    })),
                  }
                : {}),
            },
          }
        : {}),
    };
  });
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
