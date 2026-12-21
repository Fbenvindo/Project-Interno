// Monta a planta de um pavimento: corte do modelo IFC na altura de corte,
// símbolos dos pontos locados, trechos, etiquetas e legenda.
import { sameFloor } from "../floors";
import { DISCIPLINES, MEP_DISCIPLINES } from "../disciplines";
import { COMPONENT_BY_ID } from "../library";
import type { CoordinateSystem } from "../math";
import type { TriangleMesh } from "../obb";
import type { PlacedPoint, StoreyLevel } from "../points";
import { runFittings, runIdOfElement, runSegments, RUN_TYPE_BY_ID, segmentElementId, storeyProbeY, type Run } from "../runs";
import { boxVisualId, pointVisuals, runVisuals, visualMesh, type SceneMesh } from "../mepScene";
import type { Discipline, ElementInfo, Vec3 } from "../types";
import { LAYER_PREFIX, PEN, PRINT_COLOR, type LegendItem, type PlanDrawing, type Prim, type SymbolPrim } from "./drawing";
import { chainSegments, cutMesh, type P2 } from "./section";
import { visibleTopEdges, visibleTopEdgesExact } from "./projection";
import { cropPrims } from "./crop";
import { centroid, pointInPolygon, type Space } from "../spaces";
import { gridPlanPrims, type GridAxis } from "../grids";
import { runSystemColor } from "./systemColor";
import { pontosAtivos } from "../hidr/catalogo";
import type { PontoPeca } from "../hidr/pecas";
import { assemblySymbol, pontosSymbol, LEGEND_LINE, RISER_DOWN, RISER_PASS, RISER_UP, symbolFor } from "./symbols";
import { assemblyCircuitLabels, assemblyKey, boxCircuitLabels, hasModuleWiring } from "../devices";
import { draftPrims, type DraftEntity } from "../draft";
import { embeddedBox, IDENT_PARAM, pointSize } from "../points";
import { BEAM_COLOR, BEAM_OPACITY, COLUMN_FILL, COLUMN_TYPES, isLayoutElement, LAYOUT_GRAY, minAreaRect, WALL_FILL } from "./style";
import type { PlanRange } from "./levels";
import { conduitAxis, hasConduitModel, RUN_MATERIAL_COLOR } from "../conduit3d";
import { isBandRun, isTray, TRAY_FILL_OPACITY, trayPlan } from "./trayPlan";
import { isDuctRun } from "../dutos";
import { ductLayout } from "../ductLayout";
import { isPipeRun, pipeJoint } from "../juntas";
import { BOX_LABEL, ceilingBoxKind, CEILING_BOX_LABEL, INSTALL_LABEL, INSTALL_ZONE, isApparent, layRuns, modeLabel, realRuns, type BoxKind, type InstallSettings, type PullBox } from "../conduits";
/** Afastamento (mm de papel) entre o centro do lado da caixa e cada uma das duas entradas. */
const PORT_OFFSET_MM = 0.9;

export interface PlanLabels {
  tags: boolean;
  circuits: boolean;
  power: boolean;
  sizes: boolean;
}

export interface PlanInput {
  elements: ElementInfo[];
  meshes: Map<number, TriangleMesh>;
  cs: CoordinateSystem;
  storeyLevels: StoreyLevel[];
  storey: string;
  /** Altura de corte acima do nível do pavimento (m). */
  cutHeight: number;
  points: PlacedPoint[];
  runs: Run[];
  /** Denominador da escala (50 = 1:50). */
  scale: number;
  /** Disciplinas exibidas (arquitetura/estrutura controlam o corte do IFC). */
  disciplines: Set<Discipline>;
  labels: PlanLabels;
  /** Ambientes (IfcSpace): nome e área no centro, quando a arquitetura está visível. */
  spaces?: Space[];
  /** Caixas de passagem dos eletrodutos. */
  boxes?: PullBox[];
  /** Desenho 2D (anotações) do pavimento. */
  drafts?: DraftEntity[];
  /** Vista cujas anotações entram (null = as da planta de trabalho). */
  draftView?: string | null;
  /**
   * Vigas em projeção (tracejadas): na planta de piso, as da laje de baixo; na planta de teto,
   * as do pavimento de cima. `text` = largura × altura (cm) em cada viga.
   */
  beams?: BeamOptions;
  /**
   * Faixa de visualização (plantas de pavimento). Piso: corte em base + acima; abaixo da base só
   * instalações. Teto: corte em base − abaixo; acima da base só instalações. Sem faixa, vale o
   * corte em `cutHeight` com o pavimento inteiro.
   */
  range?: PlanRange;
  /** Ajustes de portas feitos no projeto (por GlobalId). */
  doors?: Record<string, DoorOverride>;
  /** Escrever nome e área dos ambientes (padrão: sim; a camada do modelo não escreve). */
  roomLabels?: boolean;
  /** Área (e número) sob o nome do ambiente (padrão: sim). */
  roomAreas?: boolean;
  /**
   * Projeto de arquitetura: nome 2,5 mm e área 2 mm. Instalações (o modelo de arquitetura é só
   * referência): nome e área com 1,8 mm e traço de 0,2 mm, para não competir com as instalações.
   */
  roomStyle?: "arquitetura" | "instalacoes";
  /** Eixos do projeto (IfcGrid) a desenhar. */
  grids?: GridAxis[];
  /**
   * Representação das instalações: simbólica (símbolos e linhas, padrão) ou real (tubulações,
   * equipamentos e caixas nas dimensões reais, preenchidos na cor da rede com transparência).
   */
  mepStyle?: MepStyle;
  /** Real: também os símbolos dos pontos (tomadas, interruptores…) junto da peça em tamanho real. */
  realSymbols?: boolean;
  /** Área livre mínima em volta dos quadros (1,5 m na frente; 0,8 m nas laterais e no fundo). */
  clearance?: boolean;
  /** Ajustes de instalação (cobrimento das caixas de piso no modelo real). */
  installSettings?: InstallSettings;
  /** Desenho do modelo feito à parte (camada base): os nomes dos ambientes também desviam dele. */
  avoid?: Prim[];
}

export type MepStyle = "simbolica" | "real";

/** Ajuste de uma porta: inverter o lado da abertura, inverter a dobradiça ou não desenhar o arco. */
export interface DoorOverride {
  flipSide?: boolean;
  flipHand?: boolean;
  none?: boolean;
  /** Desenhar o arco mesmo onde o app não desenharia (nome de veneziana, peitoril). */
  force?: boolean;
}

export interface BeamOptions {
  mode: "piso" | "teto";
  show: boolean;
  text: boolean;
}

/** Textos dos ambientes (mm de papel): altura do nome e da área e espessura do traço. */
export const ROOM_TEXT = {
  arquitetura: { nome: 2.5, area: 2, traco: 0 },
  instalacoes: { nome: 1.8, area: 1.8, traco: 0.2 },
};

/** Quadros com área livre de operação e manutenção indicada na planta. */
const CLEARANCE_PANELS = new Set(["qgbt", "quadro-distribuicao"]);
/** Área livre mínima (m): frente, laterais e fundo. */
export const CLEARANCE = { frente: 1.5, lateral: 0.8, fundo: 0.8 };
const CLEARANCE_COLOR = "#2f8f5b";

/**
 * Área livre mínima em volta do quadro: contorno tracejado com fundo claro e as distâncias. Quadro
 * de parede: o fundo é a parede, então só frente e laterais.
 */
function pushClearance(prims: Prim[], c: P2, r: P2, f: P2, size: [number, number, number], wall: boolean, m: number, id: number) {
  const [w, d] = [size[0] / 1000, size[1] / 1000];
  const { frente, lateral } = CLEARANCE;
  const fundo = wall ? 0 : CLEARANCE.fundo;
  const at = (u: number, v: number): P2 => [c[0] + r[0] * u + f[0] * v, c[1] + r[1] * u + f[1] * v];
  const [u0, u1, v0, v1] = [-w / 2 - lateral, w / 2 + lateral, -d / 2 - fundo, d / 2 + frente];
  const outer = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
  const base = { layer: "ELE-AREA-LIVRE", color: CLEARANCE_COLOR, id };
  prims.push({ t: "poly", pts: outer, closed: true, weight: 0.01, fill: CLEARANCE_COLOR, opacity: 0.08, ...base });
  prims.push({ t: "poly", pts: outer, closed: true, weight: PEN.fino, dashed: true, ...base });
  // Linha da frente do quadro até o limite e as distâncias.
  const h = 1.6 * m;
  let ang = Math.atan2(r[1], r[0]);
  if (ang > Math.PI / 2 + 1e-6) ang -= Math.PI;
  if (ang <= -Math.PI / 2 + 1e-6) ang += Math.PI;
  const txt = (p: P2, text: string, a = ang) => prims.push({ t: "text", p, text, height: h, anchor: "middle", angle: a, ...base });
  const fmt = (v: number) => v.toFixed(2).replace(".", ",");
  txt(at(0, d / 2 + frente / 2), `ÁREA LIVRE ${fmt(frente)} m`);
  const side = ang + Math.PI / 2 > Math.PI / 2 + 1e-6 ? ang - Math.PI / 2 : ang + Math.PI / 2;
  txt(at(-w / 2 - lateral / 2, 0), fmt(lateral), side);
  txt(at(w / 2 + lateral / 2, 0), fmt(lateral), side);
  if (fundo) txt(at(0, -d / 2 - fundo / 2), fmt(fundo));
}

/** Símbolo ampliado/reduzido em torno da origem. */
const scalePrim = (q: SymbolPrim, k: number): SymbolPrim => {
  const sc = (p: P2): P2 => [p[0] * k, p[1] * k];
  if (q.t === "line") return { ...q, a: sc(q.a), b: sc(q.b) };
  if (q.t === "poly") return { ...q, pts: q.pts.map(sc) };
  if (q.t === "circle") return { ...q, c: sc(q.c), r: q.r * k };
  return { ...q, p: sc(q.p), height: q.height * k };
};
/** Símbolos das caixas de passagem (mm de papel). */
const sq = (h: number): SymbolPrim => ({ t: "poly", pts: [[-h, -h], [h, -h], [h, h], [-h, h]], closed: true });
const oct = (r: number): SymbolPrim => ({
  t: "poly",
  pts: Array.from({ length: 8 }, (_, i): P2 => [r * Math.cos(((i + 0.5) * Math.PI) / 4), r * Math.sin(((i + 0.5) * Math.PI) / 4)]),
  closed: true,
});
/**
 * Distância (unidades do símbolo) do centro até a linha externa do símbolo na direção `u`
 * (unitária): maior saída do raio pelos círculos e polígonos fechados; 0 se não houver contorno.
 */
export function outlineExit(prims: SymbolPrim[], u: P2): number {
  let best = 0;
  for (const s of prims) {
    if (s.t === "circle") {
      // |t·u − c| = r  →  t² − 2t(u·c) + |c|² − r² = 0
      const uc = u[0] * s.c[0] + u[1] * s.c[1];
      const disc = uc * uc - (s.c[0] ** 2 + s.c[1] ** 2 - s.r * s.r);
      if (disc >= 0) best = Math.max(best, uc + Math.sqrt(disc));
    } else if (s.t === "poly" && s.closed) {
      for (let i = 0; i < s.pts.length; i++) {
        const p = s.pts[i];
        const q = s.pts[(i + 1) % s.pts.length];
        const e: P2 = [q[0] - p[0], q[1] - p[1]];
        const den = u[0] * e[1] - u[1] * e[0];
        if (Math.abs(den) < 1e-12) continue;
        const t = (p[0] * e[1] - p[1] * e[0]) / den;
        const v = (p[0] * u[1] - p[1] * u[0]) / den;
        if (t > 0 && v >= -1e-9 && v <= 1 + 1e-9) best = Math.max(best, t);
      }
    }
  }
  return best;
}

export const BOX_SYMBOL: Record<BoxKind, SymbolPrim[]> = {
  "octogonal-pvc": [oct(1.8)],
  "pvc-embutir": [sq(1.8), { t: "line", a: [-1.8, -1.8], b: [1.8, 1.8] }],
  "ferro-fundido": [sq(1.8), sq(1.1)],
  alvenaria: [sq(2.2), sq(1.6), { t: "text", p: [0, 0], text: "A", height: 1.6 }],
  "pvc-sobrepor": [sq(1.8), { t: "text", p: [0, 0], text: "P", height: 1.6 }],
  condulete: [{ t: "circle", c: [0, 0], r: 1.5 }, { t: "text", p: [0, 0], text: "C", height: 1.6 }],
  metalica: [sq(1.8), { t: "line", a: [-1.8, -1.8], b: [1.8, 1.8] }, { t: "line", a: [-1.8, 1.8], b: [1.8, -1.8] }],
  parede: [{ t: "poly", pts: [[-1.8, 0], [1.8, 0], [1.8, 1.4], [-1.8, 1.4]], closed: true, fill: true }],
  "embutir-parede": [sq(1.8), { t: "text", p: [0, 0], text: "E", height: 1.6 }],
};

/** Forro (planta geral): cinza-claro com transparência. */
export const CEILING_FILL = "#c8c8c8";
export const CEILING_OPACITY = 0.45;
export const isCeilingCovering = (e: ElementInfo) => e.ifcType === "IFCCOVERING" && /CEILING/i.test(e.predefinedType ?? "");

/** Tipos cortados com hachura cheia (poché). */
const POCHE_TYPES = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCCOLUMN", "IFCCURTAINWALL", "IFCMEMBER", "IFCPILE"]);
const OPENING_TYPES = new Set(["IFCDOOR", "IFCWINDOW"]);
/** Cortados (não projetados) mesmo atravessando o plano de corte. */
const NO_PROJECTION = new Set(["IFCBEAM", "IFCSLAB", "IFCROOF", "IFCCOVERING", "IFCPLATE", "IFCFOOTING", "IFCSTAIR", "IFCSTAIRFLIGHT", "IFCRAMP", "IFCRAMPFLIGHT"]);

export function buildPlan(input: PlanInput): PlanDrawing {
  const { cs, scale, storey, labels } = input;
  const m = scale / 1000; // metros de modelo por mm de papel
  const levels = [...input.storeyLevels].sort((a, b) => a.level - b.level);
  const idx = levels.findIndex((s) => s.name === storey);
  const level = idx >= 0 ? levels[idx].level : 0;
  const nextLevel = idx >= 0 && idx < levels.length - 1 ? levels[idx + 1].level : Infinity;
  const R = input.range;
  // Piso e geral: arquitetura do piso até o corte; teto: da laje para baixo.
  const floorLike = !!R && R.type !== "teto";
  const cutY = R ? (R.cut ?? (floorLike ? R.base + R.above : R.base - R.below)) : level + input.cutHeight;
  // Faixas: instalações (abaixo e acima) e demais elementos (só acima no piso, só abaixo no teto).
  const mepLo = R ? R.base - R.below : -Infinity;
  const mepHi = R ? R.base + R.above : Infinity;
  // Profundidade menor que a altura de corte (below < 0): a vista para antes do piso.
  const archLo = R ? (floorLike ? Math.max(R.base, R.base - R.below) : R.base - R.below) : -Infinity;
  const archHi = R ? (floorLike ? cutY : R.base) : Infinity;
  const inStorey = R ? (y: number) => y >= mepLo - 0.02 && y <= mepHi + 0.02 : (y: number) => y >= level - 0.05 && y < nextLevel - 0.05;
  /** Faixa vertical [lo, hi] dentro da faixa de instalações. */
  const inMepRange = (lo: number, hi: number) => (R ? hi >= mepLo - 0.02 && lo <= mepHi + 0.02 : inStorey(lo));

  const plan = (v: Vec3): P2 => {
    const p = cs.worldToIfc(v);
    return [p[0], p[1]];
  };
  const planDir = (d: Vec3): P2 => {
    const p = cs.worldDirToIfc(d);
    const l = Math.hypot(p[0], p[1]) || 1;
    return [p[0] / l, p[1] / l];
  };

  const prims: Prim[] = [];
  const legend = new Map<string, LegendItem>();
  /** Dimensões de cada eletrocalha/perfilado na legenda. */
  const traySizes = new Map<string, Set<string>>();
  const real = input.mepStyle === "real";
  /**
   * Real: as mesmas peças do 3D (eletrodutos com curvas e luvas, conexões, caixas, equipamentos),
   * projetadas de cima no fim, com as linhas ocultas removidas entre elas.
   */
  const realMeshes: { id: number; mesh: SceneMesh; layer: string; color: string }[] = [];
  /** Real: contornos das caixas de passagem (a linha de centro dos eletrodutos para na borda). */
  /** Real: contornos (vistos de cima) de caixas, peças e equipamentos onde a linha de centro para. */
  const stopFootprints: P2[][] = [];
  const realRunVis = real ? cachedRunVisuals(input.runs, input.points, input.boxes ?? [], input.installSettings) : [];
  const bo = input.beams;

  // ---- Modelo IFC cortado ---------------------------------------------------------
  /** Elementos em projeção (vistos de cima, com linhas ocultas removidas no fim). */
  const projQueue: { e: ElementInfo; mesh: TriangleMesh }[] = [];
  /** Portas e janelas (venezianas) do pavimento: sempre visíveis, com o vão aberto na parede. */
  const openings: { e: ElementInfo; mesh: TriangleMesh }[] = [];
  const nextFloor = levels.find((l) => l.level > level + 1.8)?.level ?? level + 3.5;
  const pushElement = (e: ElementInfo, raw: { a: Vec3; b: Vec3 }[], projected: boolean) => {
    const segs = raw.map(({ a, b }): [P2, P2] => [plan(a), plan(b)]);
    if (!segs.length) return;
    // Layout e equipamentos da arquitetura (inclusive louças e metais): cinza, sempre.
    const layout = isLayoutElement(e);
    const isMep = MEP_DISCIPLINES.includes(e.discipline) && !layout;
    const prefix = LAYER_PREFIX[e.discipline];
    const color = layout ? LAYOUT_GRAY : PRINT_COLOR[e.discipline];
    const poche = !isMep && !projected && POCHE_TYPES.has(e.ifcType);
    const weight = layout ? PEN.vista : isMep ? PEN.mep : poche ? PEN.corte : OPENING_TYPES.has(e.ifcType) ? PEN.porta : PEN.vista;
    const layer = layout ? "ARQ-LAYOUT" : isMep ? `${prefix}-IFC` : poche ? `${prefix}-CORTE` : `${prefix}-ELEMENTOS`;
    const pocheFill = COLUMN_TYPES.has(e.ifcType) ? COLUMN_FILL : WALL_FILL;
    for (const ch of chainSegments(segs)) {
      prims.push({
        t: "poly",
        pts: ch.points,
        closed: ch.closed,
        weight,
        fill: poche && ch.closed ? pocheFill : null,
        layer,
        color: isMep || layout ? color : projected ? "#666666" : "#222222",
        id: e.expressID,
      });
      // Paredes com camadas (reboco, bloco, acabamento): as divisas dentro do corte, em traço fino.
      if (poche && ch.closed && e.wallLayers && e.frame) {
        const { o, x, y } = e.frame;
        const span = e.bbox ? Math.hypot(e.bbox.max[0] - e.bbox.min[0], e.bbox.max[2] - e.bbox.min[2]) + 1 : 100;
        for (const d of e.wallLayers.divisions) {
          const c: Vec3 = [o[0] + y[0] * d, o[1] + y[1] * d, o[2] + y[2] * d];
          const a = plan([c[0] - x[0] * span, c[1] - x[1] * span, c[2] - x[2] * span]);
          const b = plan([c[0] + x[0] * span, c[1] + x[1] * span, c[2] + x[2] * span]);
          prims.push(...cropPrims([{ t: "line", a, b, weight: PEN.vista, layer, color: "#222222", id: e.expressID }], ch.points));
        }
      }
    }
  };
  for (const e of input.elements) {
    if (!input.disciplines.has(e.discipline) || !e.bbox) continue;
    const mesh = input.meshes.get(e.expressID);
    if (!mesh) continue;
    const isMep = MEP_DISCIPLINES.includes(e.discipline) && !isLayoutElement(e);
    // Famílias do Revit com símbolo de planta (mobiliário, louças, bancadas): o símbolo, como no Revit.
    if (e.planSymbol?.length && !OPENING_TYPES.has(e.ifcType)) {
      const lo0 = e.bbox.min[1];
      const hi0 = e.bbox.max[1];
      const inPlan = R ? floorLike && lo0 < archHi && hi0 > archLo - 0.05 : inStorey(lo0);
      if (inPlan) {
        const layout = isLayoutElement(e);
        for (const line of e.planSymbol) {
          const pts: P2[] = [];
          for (let i = 0; i + 1 < line.length; i += 2) pts.push([line[i], line[i + 1]]);
          if (pts.length >= 2)
            prims.push({ t: "poly", pts, closed: false, weight: PEN.vista, layer: layout ? "ARQ-LAYOUT" : `${LAYER_PREFIX[e.discipline]}-ELEMENTOS`, color: layout ? LAYOUT_GRAY : "#666666", id: e.expressID });
        }
      }
      if (e.planSymbolOnly) continue;
    }
    // Portas e janelas do pavimento (piso ou teto): tratadas à parte, sempre visíveis.
    if (!isMep && OPENING_TYPES.has(e.ifcType)) {
      if (e.bbox.min[1] >= level - 0.2 && e.bbox.min[1] < nextFloor - 0.3) openings.push({ e, mesh });
      continue;
    }
    // Layout (mobiliário, louças, equipamentos da arquitetura): sempre a vista de cima da peça
    // inteira, qualquer que seja a altura do corte; calculada uma vez por peça e guardada.
    if (!isMep && isLayoutElement(e)) {
      // Do piso deste pavimento até o próximo (como portas e janelas: níveis na mesma cota contam juntos).
      const show = (!R || floorLike) && e.bbox.min[1] >= level - 0.2 && e.bbox.min[1] < nextFloor - 0.3;
      if (show) pushElement(e, layoutTopView(mesh), true);
      continue;
    }
    // Elementos MEP do IFC: corte na meia altura do próprio elemento (mostra o percurso).
    let y = cutY;
    let projected = false;
    const lo = e.bbox.min[1];
    const hi = e.bbox.max[1];
    if (isMep) {
      if (R) {
        if (!inMepRange(lo, hi)) continue;
        y = (Math.max(lo, mepLo) + Math.min(hi, mepHi)) / 2;
      } else {
        if (!inStorey(lo)) continue;
        y = (lo + hi) / 2;
      }
    } else if (lo > cutY || hi < cutY) {
      // Com faixa: o que está inteiro dentro dela (sem cruzar o corte) aparece em projeção.
      if (!R || e.ifcType === "IFCBEAM") continue; // vigas: projeção própria (tracejada), abaixo
      const a = Math.max(lo, archLo);
      const b = Math.min(hi, archHi);
      if (b - a < 0.01) continue;
      y = (a + b) / 2;
      projected = true;
    } else if (R && !POCHE_TYPES.has(e.ifcType) && !NO_PROJECTION.has(e.ifcType)) {
      // Cruza o plano de corte (cama com cabeceira, armário, bancada com espelho): a parte abaixo
      // do corte aparece vista de cima, com o contorno no corte, como no Revit.
      projected = true;
    }
    if (projected) {
      projQueue.push({ e, mesh });
      continue;
    }
    pushElement(e, cutMesh(mesh.positions, mesh.indices, y), false);
  }

  // Projeção vista de cima: só o que fica visível (o tampo esconde os pés da mesa, a mesa esconde a cadeira embaixo).
  if (projQueue.length) {
    const vis = visibleTopEdges(
      projQueue.map(({ e, mesh }) => ({ id: e.expressID, positions: mesh.positions, indices: mesh.indices })),
      archHi,
    );
    for (const { e } of projQueue) pushElement(e, vis.get(e.expressID) ?? [], true);
  }

  // Portas e janelas: o vão aparece aberto na parede (sem a parede de cima) e a peça é desenhada
  // mesmo se o plano de corte passar acima ou abaixo dela; arco de abertura nas plantas de piso.
  for (const { e, mesh } of openings) {
    const pts: P2[] = [];
    for (let i = 0; i < mesh.positions.length; i += 3) pts.push(plan([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]));
    const rect = minAreaRect(pts);
    if (rect) prims.push({ t: "poly", pts: rect.corners, closed: true, weight: 0.01, fill: "#ffffff", layer: "ARQ-VAOS", color: "#ffffff", id: e.expressID });
    const lo = e.bbox!.min[1];
    const hi = e.bbox!.max[1];
    const yCut = cutY > lo + 0.05 && cutY < hi - 0.05 ? cutY : (lo + hi) / 2;
    pushElement(e, cutMesh(mesh.positions, mesh.indices, yCut), false);
    // Família do Revit com símbolo de planta: desenhado como no Revit (folha, arco, caixilho).
    if (e.planSymbol?.length) {
      if (R?.type !== "teto" || e.ifcType !== "IFCDOOR")
        for (const line of e.planSymbol) {
          const pts: P2[] = [];
          for (let i = 0; i + 1 < line.length; i += 2) pts.push([line[i], line[i + 1]]);
          if (pts.length >= 2) prims.push({ t: "poly", pts, closed: false, weight: PEN.vista, layer: "ARQ-PORTAS", color: "#333333", id: e.expressID });
        }
      continue;
    }
    if (e.ifcType === "IFCDOOR" && e.frame && R?.type !== "teto") prims.push(...doorSwing(e, mesh.positions, mesh.indices, plan, input.spaces ?? [], input.doors?.[e.globalId], R ? R.base : level));
  }

  // ---- Forro (planta geral): hachura cheia cinza-claro com transparência ----------------------
  if (R?.type === "geral") {
    const top = R.base + R.above;
    for (const e of input.elements) {
      if (!isCeilingCovering(e) || !input.disciplines.has(e.discipline) || !e.bbox) continue;
      const lo = e.bbox.min[1];
      if (lo < R.base + 1.8 || lo > top) continue;
      const mesh = input.meshes.get(e.expressID);
      if (!mesh) continue;
      const y = (lo + e.bbox.max[1]) / 2;
      const segs = cutMesh(mesh.positions, mesh.indices, y).map(({ a, b }): [P2, P2] => [plan(a), plan(b)]);
      for (const ch of chainSegments(segs))
        if (ch.closed) prims.push({ t: "poly", pts: ch.points, closed: true, weight: PEN.vista, fill: CEILING_FILL, opacity: CEILING_OPACITY, layer: "ARQ-FORRO", color: CEILING_FILL, id: e.expressID });
    }
  }

  // ---- Vigas (projeção tracejada, verde com 50% de transparência) ---------------------------
  if (bo?.show && input.disciplines.has("estrutura")) {
    // Piso: vigas da laje deste pavimento (topo junto ao nível). Teto: as do pavimento de cima.
    const ref = bo.mode === "teto" ? (Number.isFinite(nextLevel) ? nextLevel : level + 3) : level;
    for (const e of input.elements) {
      if (e.ifcType !== "IFCBEAM" || !e.bbox) continue;
      const top = e.bbox.max[1];
      if (top < ref - 0.6 || top > ref + 0.1) continue;
      const mesh = input.meshes.get(e.expressID);
      if (!mesh) continue;
      const pts: P2[] = [];
      for (let i = 0; i < mesh.positions.length; i += 3) pts.push(plan([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]));
      const r = minAreaRect(pts);
      if (!r || r.length < 0.05) continue;
      const base = { layer: "EST-VIGAS", color: BEAM_COLOR, opacity: BEAM_OPACITY, id: e.expressID };
      prims.push({ t: "poly", pts: r.corners, closed: true, weight: PEN.vista + 0.05, dashed: true, ...base });
      if (bo.text) {
        const cm = (v: number) => Math.round(v * 100);
        let angle = Math.atan2(r.axis[1], r.axis[0]);
        if (angle > Math.PI / 2 + 1e-6) angle -= Math.PI;
        if (angle <= -Math.PI / 2 + 1e-6) angle += Math.PI;
        const off = r.width / 2 + 1.6 * m;
        const at: P2 = [r.center[0] - Math.sin(angle) * off, r.center[1] + Math.cos(angle) * off];
        prims.push({ t: "text", p: at, text: `${cm(r.width)}x${cm(e.bbox.max[1] - e.bbox.min[1])}`, height: 1.8 * m, anchor: "middle", angle, ...base, layer: "EST-VIGAS-TEXTOS" });
      }
    }
  }

  // ---- Pontos locados ------------------------------------------------------------------
  const textH = 1.8 * m;
  const place = (local: P2, origin: P2, r: P2, f: P2): P2 => [origin[0] + (local[0] * r[0] + local[1] * f[0]) * m, origin[1] + (local[0] * r[1] + local[1] * f[1]) * m];

  const pushSymbol = (sp: SymbolPrim[], origin: P2, r: P2, f: P2, layer: string, color: string, id?: number) => {
    for (const s of sp) {
      if (s.t === "line") prims.push({ t: "line", a: place(s.a, origin, r, f), b: place(s.b, origin, r, f), weight: PEN.simbolo, layer, color, id });
      else if (s.t === "poly") prims.push({ t: "poly", pts: s.pts.map((q) => place(q, origin, r, f)), closed: s.closed, weight: PEN.simbolo, fill: s.fill ? color : null, layer, color, id });
      else if (s.t === "circle") prims.push({ t: "circle", c: place(s.c, origin, r, f), r: s.r * m, weight: PEN.simbolo, fill: s.fill ? color : null, layer, color, id });
      else prims.push({ t: "text", p: place(s.p, origin, r, f), text: s.text, height: s.height * m, anchor: "middle", layer, color, id });
    }
  };

  /**
   * Contornos onde os eletrodutos param na planta (caixas e pontos de teto/piso): o trecho que
   * chega ao centro é cortado na linha externa do símbolo, sem invadi-lo.
   */
  /** `tol`: distância (m) do centro em que a ponta ainda é recuada (caixas: entradas lado a lado). */
  const stops: { c: P2; prims: SymbolPrim[]; r: P2; f: P2; k: number; tol?: number }[] = [];

  for (const p of input.points) {
    // Com faixa: os pontos pela altura (inclusive os do pavimento de baixo, junto à laje);
    // sem faixa: os do pavimento.
    const def = COMPONENT_BY_ID[p.componentId];
    // Na planta de piso, os pontos de parede do pavimento aparecem em qualquer altura (baixa, média, alta).
    const wallOnFloorPlan = floorLike && def.mounting === "parede" && sameFloor(levels, p.storey, storey);
    if (R ? !inStorey(p.position[1]) && !wallOnFloorPlan : !sameFloor(levels, p.storey, storey)) continue;
    if (!input.disciplines.has(def.discipline)) continue;
    // Pontos em caixa: caixa em tamanho real, símbolos ampliados conforme a escala (ver assemblySymbol).
    // Caixa do teto: 4×4, condulete ou octogonal conforme a instalação dos eletrodutos ligados.
    const ceil = ceilingBoxKind(p, input.runs);
    // Só pontos (hidráulica): AF, AQ e esgoto lado a lado, com as alturas na legenda.
    const soPontos = pontosAtivos(def.id, p.params);
    const sym0 = p.assembly ? assemblySymbol(p.assembly, p.height, scale) : soPontos ? pontosSymbol(ordemPontos(soPontos).map((q) => q.tipo), pontosText(def.label, soPontos, p.height - def.defaultHeight)) : symbolFor(def);
    const sym = ceil && ceil !== "caixa-4x4" ? { ...sym0, prims: BOX_SYMBOL[ceil === "octogonal" ? "octogonal-pvc" : "condulete"].map((q) => scalePrim(q, 1.3 / 1.8)), description: CEILING_BOX_LABEL[ceil] } : ceil ? { ...sym0, description: CEILING_BOX_LABEL[ceil] } : sym0;
    const shape = ceil ? (ceil === "octogonal" ? "cilindro" : "caixa") : def.shape;
    const symPrims = sym.prims;
    const labelOffset = sym.labelOffset;
    const size = pointSize(p, def);
    const color = PRINT_COLOR[def.discipline];
    const prefix = LAYER_PREFIX[def.discipline];
    const f = planDir([Math.sin(p.rotation), 0, Math.cos(p.rotation)]);
    const r = planDir([Math.cos(p.rotation), 0, -Math.sin(p.rotation)]);
    const center = plan(p.position);
    const wall = def.mounting === "parede";
    // Itens de parede: símbolo apoiado na face da parede, voltado para o ambiente.
    const origin: P2 = wall ? [center[0] - (f[0] * size[1]) / 2000, center[1] - (f[1] * size[1]) / 2000] : center;

    // Família com símbolo de planta próprio (linhas simbólicas do Revit): desenhado em tamanho real.
    const own = def.planLines?.length ? def.planLines : null;
    if (real && !own) {
      // Real: a peça no tamanho real (caixa da tomada, luminária, louça, equipamento).
      // A peça do 3D (placa, caixa, luminária, equipamento), vista de cima.
      const mesh = visualMesh(pointVisuals([p], input.runs)[0]);
      realMeshes.push({ id: p.id, mesh, layer: `${prefix}-PONTOS`, color });
      const hull = meshFootprint(mesh, plan);
      if (hull) stopFootprints.push(hull);
    } else if (own) {
      const at = ([x, z]: [number, number]): P2 => [center[0] + (r[0] * x + f[0] * z) / 1000, center[1] + (r[1] * x + f[1] * z) / 1000];
      for (const l of own) prims.push({ t: "poly", pts: l.map(at), closed: false, weight: PEN.simbolo, layer: `${prefix}-PONTOS`, color, id: p.id });
    } else if (sym.footprint) {
      const [w, d] = [size[0] / 1000, size[1] / 1000];
      if (shape === "cilindro") {
        prims.push({ t: "circle", c: center, r: w / 2, weight: PEN.simbolo, layer: `${prefix}-PONTOS`, color, id: p.id });
      } else {
        // Quadro de embutir: o símbolo cobre a caixa na alvenaria e o espelho.
        const qbox = wall && (def.id === "quadro-distribuicao" || def.id === "qgbt") ? embeddedBox(p) : null;
        const dd = qbox ? d + qbox.size[2] : d;
        const cc: P2 = qbox ? [center[0] - (f[0] * qbox.size[2]) / 2, center[1] - (f[1] * qbox.size[2]) / 2] : center;
        const corner = (su: number, sv: number): P2 => [cc[0] + (r[0] * su * w + f[0] * sv * dd) / 2, cc[1] + (r[1] * su * w + f[1] * sv * dd) / 2];
        const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
        prims.push({ t: "poly", pts, closed: true, weight: PEN.simbolo, layer: `${prefix}-PONTOS`, color, id: p.id });
        if (def.id === "quadro-distribuicao" || def.id === "qgbt") {
          prims.push({ t: "poly", pts: [pts[0], pts[1], pts[2]], closed: true, weight: PEN.simbolo, fill: color, layer: `${prefix}-PONTOS`, color, id: p.id });
        }
      }
    }
    if (input.clearance && CLEARANCE_PANELS.has(def.id)) pushClearance(prims, center, r, f, size, wall, m, p.id);
    if (own && !wall && !real) {
      // Símbolo próprio em tamanho real (mm): cada polilinha fechada é um contorno.
      const closed = own.filter((l) => l.length > 2 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 1e-6);
      if (closed.length) stops.push({ c: center, prims: closed.map((l): SymbolPrim => ({ t: "poly", pts: l.map(([x, z]): P2 => [x / 1000, z / 1000]), closed: true })), r, f, k: 1 });
    }
    if (!own && !wall && !real) {
      if (sym.footprint) {
        const [w, d] = [size[0] / 2000, size[1] / 2000];
        const outline: SymbolPrim = shape === "cilindro" ? { t: "circle", c: [0, 0], r: w } : { t: "poly", pts: [[-w, -d], [w, -d], [w, d], [-w, d]], closed: true };
        stops.push({ c: center, prims: [outline], r, f, k: 1 });
      } else stops.push({ c: center, prims: symPrims, r, f, k: m });
    }
    // Real com símbolos: tomadas, interruptores e demais pontos sem contorno próprio levam também o símbolo.
    const symToo = real && !!input.realSymbols && !own && !sym.footprint;
    if ((!own && !real) || symToo) pushSymbol(symPrims, sym.footprint ? center : origin, r, f, `${prefix}-PONTOS`, color, p.id);

    const parts: string[] = [];
    if (labels.tags) parts.push(p.tag);
    const pot = p.params["Potência"];
    if (labels.power && pot !== undefined && pot !== "") parts.push(`${pot}${def.params.find((x) => x.name === "Potência")?.unit ?? ""}`);
    // Circuito: por módulo quando a caixa tem circuitos próprios ("3, 1a, 1b1"); luminária com o comando ("1a").
    const circ = String(p.params["Circuito"] ?? "");
    const cmd = String(p.params["Comando"] ?? "").trim();
    // Caixas em alturas diferentes no mesmo ponto: o circuito de cada uma junto ao seu símbolo
    // (na mesma caixa, separados por vírgula), não todos juntos na etiqueta do ponto.
    const perBox =
      labels.circuits && p.assembly && (p.assembly.extra?.length ?? 0) > 0 && !own && !(real && !symToo) && "boxSpans" in sym
        ? boxCircuitLabels(p.assembly, p.height, hasModuleWiring(p.assembly) ? circ : circ ? `${circ}${cmd}` : "")
        : null;
    const circText = p.assembly && hasModuleWiring(p.assembly) ? assemblyCircuitLabels(p.assembly, circ).join(", ") : circ ? `${circ}${cmd}` : "";
    if (perBox) {
      const spans = (sym as unknown as { boxSpans: { mid: number; half: number }[] }).boxSpans;
      const o = sym.footprint ? center : origin;
      // Lado do texto: abaixo do risco (parede na vertical da planta) ou à direita (na horizontal).
      let n: P2 = [f[1], -f[0]];
      const horiz = Math.abs(f[0]) >= Math.abs(f[1]);
      if (horiz ? n[1] > 0 : n[0] < 0) n = [-n[0], -n[1]];
      perBox.forEach((ls, i) => {
        const sp = spans[i];
        if (!sp || !ls.length) return;
        const dist = sp.half * m + (horiz ? textH * 1.1 : 0.6 * m);
        const q: P2 = [o[0] + f[0] * sp.mid * m + n[0] * dist, o[1] + f[1] * sp.mid * m + n[1] * dist - (horiz ? 0 : textH / 3)];
        prims.push({ t: "text", p: q, text: ls.join(", "), height: textH, anchor: horiz ? "middle" : "start", layer: `${prefix}-TEXTOS`, color, id: p.id });
      });
    } else if (labels.circuits && circText) parts.push(circText);
    // Identificação livre (opcional): uma linha a mais, além da etiqueta, com a mesma altura de texto.
    const ident = String(p.params[IDENT_PARAM] ?? "").trim();
    if (parts.length || ident) {
      const [w, d] = [size[0] / 1000, size[1] / 1000];
      let at: P2;
      if (wall) {
        // Além do símbolo e, se houver contorno real, além da profundidade da peça.
        const dist = Math.max(labelOffset * m, sym.footprint ? d + 2 * m : 0);
        at = [origin[0] + f[0] * dist, origin[1] + f[1] * dist];
      } else {
        // No canto superior direito do contorno real (ou do símbolo), fora do eixo
        // por onde os eletrodutos costumam chegar ao centro do ponto.
        const extentX = sym.footprint ? (Math.abs(r[0]) * w + Math.abs(f[0]) * d) / 2 : 2.2 * m;
        const extentY = sym.footprint ? (Math.abs(r[1]) * w + Math.abs(f[1]) * d) / 2 : 2.2 * m;
        at = [center[0] + extentX + 1.2 * m, center[1] + extentY + 0.6 * m];
      }
      // Parede "vertical" na planta: texto alinhado a partir do símbolo; "horizontal": centrado acima/abaixo.
      const anchor = !wall ? "start" : Math.abs(f[0]) > Math.abs(f[1]) ? (f[0] > 0 ? "start" : "end") : "middle";
      if (wall && anchor !== "middle") at = [origin[0] + f[0] * (sym.footprint ? Math.max(d + 1.5 * m, 1.5 * m) : (labelOffset - 1) * m), at[1]];
      // Linhas de texto empilhadas: para fora da parede quando centradas; para baixo nas demais.
      const step = 1.5 * textH;
      const lineDir: P2 = wall && anchor === "middle" ? f : [0, -1];
      const lines = [...(parts.length ? [parts.join(" · ")] : []), ...(ident ? [ident] : [])];
      lines.forEach((text, i) => {
        const q: P2 = [at[0] + lineDir[0] * step * i, at[1] + lineDir[1] * step * i];
        prims.push({ t: "text", p: q, text, height: textH, anchor, layer: `${prefix}-TEXTOS`, color, id: p.id });
      });
    }

    const infraGroup = def.ifcType === "IFCJUNCTIONBOX" ? ({ group: "infra" } as const) : {};
    const legendKey = p.assembly ? `${def.id}|${assemblyKey(p.assembly)}|${sym.description}` : ceil ? `${def.id}|${ceil}` : soPontos ? `${def.id}|${sym.description}` : def.id;
    // Na planta real a legenda também traz o símbolo convencional (o contorno da peça é igual para todos).
    if (!legend.has(legendKey) && own) {
      legend.set(legendKey, { ...infraGroup, key: legendKey, label: def.label, color, prims: fitLegendLines(own) });
    } else if (!legend.has(legendKey)) {
      const lp: SymbolPrim[] = sym.footprint ? [{ t: "poly", pts: [[-3, -2], [3, -2], [3, 2], [-3, 2]], closed: true }, ...sym.prims] : sym.prims.map((s) => shiftSymbol(s, wall ? -1.5 : 0));
      legend.set(legendKey, { ...infraGroup, key: legendKey, label: sym.description, color, prims: lp });
    }
  }

  // ---- Trechos ---------------------------------------------------------------------------
  const fittings = runFittings(input.runs);
  // Pontos do pavimento: um trecho vertical que chega a um deles não leva marca de subida/descida.
  // Vale a caixa inteira do ponto (o eletroduto chega pela face/topo da caixa, não ao centro).
  const deviceBoxes = input.points
    .filter((p) => sameFloor(levels, p.storey, storey) && COMPONENT_BY_ID[p.componentId])
    .map((p) => {
      const [w, d, h] = pointSize(p, COMPONENT_BY_ID[p.componentId]);
      return { c: p.position, r: Math.max(w, d) / 2000 + 0.03, h: h / 2000 + 0.03 };
    });
  const atDevice = (v: Vec3) => deviceBoxes.some(({ c, r, h }) => Math.hypot(c[0] - v[0], c[2] - v[2]) <= Math.max(r, 0.05) && Math.abs(c[1] - v[1]) <= Math.max(h, 0.05));
  // Caixas de passagem também param os trechos (mesmo critério de pavimento do desenho delas, abaixo).
  const boxFrame = (b: PullBox) => {
    const horiz = Math.hypot(b.dir[0], b.dir[2]) > 0.3;
    const r = horiz ? planDir([b.dir[0], 0, b.dir[2]]) : ([1, 0] as P2);
    const f: P2 = [-r[1], r[0]];
    return { r, f };
  };
  if (input.disciplines.has("eletrica")) {
    for (const b of input.boxes ?? []) {
      if (!inStorey(R ? b.position[1] : storeyProbeY(b, b.position[1]))) continue;
      stops.push({ c: plan(b.position), prims: BOX_SYMBOL[b.spec.kind], ...boxFrame(b), k: m, tol: PORT_OFFSET_MM * m * 1.2 });
    }
  }
  /** Ponta do trecho em `a` recuada até o contorno do símbolo que estiver ali (em direção a `b`). */
  const trimAt = (a: P2, b: P2): P2 => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return a;
    const u: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let cut = 0;
    for (const st of stops) {
      if (Math.hypot(st.c[0] - a[0], st.c[1] - a[1]) > (st.tol ?? 0.01)) continue;
      // Direção no referencial do símbolo (r, f ortonormais).
      const ul: P2 = [u[0] * st.r[0] + u[1] * st.r[1], u[0] * st.f[0] + u[1] * st.f[1]];
      cut = Math.max(cut, outlineExit(st.prims, ul) * st.k);
    }
    return cut > 0 ? [a[0] + u[0] * Math.min(cut, len), a[1] + u[1] * Math.min(cut, len)] : a;
  };

  // Dois eletrodutos pelo mesmo lado da caixa: entram lado a lado (como na obra), não no mesmo ponto.
  const drawnRuns = real ? realRuns(input.runs, input.boxes ?? [], input.points) : input.disciplines.has("eletrica") ? layRuns(input.runs, input.boxes ?? [], input.points, PORT_OFFSET_MM * m, 2 * PORT_OFFSET_MM * m) : input.runs;
  /** Eletrocalhas e perfilados: os trechos visíveis (desenhados juntos, com curvas, tês e cruzetas). */
  const trayParts: Run[] = [];
  for (const run of drawnRuns) {
    const t = RUN_TYPE_BY_ID[run.typeId];
    if (!input.disciplines.has(t.discipline)) continue;
    // Bandejas, dutos e (na simbólica) barramentos: linha dupla pelo contorno das peças juntas.
    const tray = isBandRun(run, real);
    let trayVerts: Vec3[] = [];
    let trayLast = -2;
    // Cor pelo sistema (alimentadores, água fria, esgoto…); a legenda separa os sistemas.
    const sys = runSystemColor(run);
    const color = sys?.color ?? PRINT_COLOR[t.discipline];
    const sysKey = sys ? `-${sys.label}` : "";
    // O sistema entra na descrição quando o nome do tipo não o diz ("Água fria — PVC" já diz).
    const sysText = sys && !norm(t.label).includes(norm(sys.label).split(" ").pop()!) ? ` — ${sys.label}` : "";
    const prefix = LAYER_PREFIX[t.discipline];
    const isConduit = t.segmentType === "IFCCABLECARRIERSEGMENT";
    // Simbólica: tubulações de qualquer disciplina em linha única (unifilar, como os eletrodutos);
    // só dutos e barramentos (além das bandejas, desenhadas à parte) ficam com a largura real.
    const outline = t.profile === "retangular" && t.segmentType !== "IFCPIPESEGMENT";
    const segs = runSegments(run);
    let labelSeg: { a: P2; b: P2; len: number } | null = null;
    /** Real: trechos horizontais contínuos (cada um vira uma faixa da largura real). */
    const chains: { pts: P2[]; id: number }[] = [];
    // Eletrodutos: o eixo igual ao do 3D (trechos recuados e as curvas com o raio da peça).
    const axis = hasConduitModel(run) ? conduitAxis(run) : null;
    /** Estilo de linha do eletroduto pela instalação (piso tracejado, laje contínuo, aparente traço-ponto). */
    // Tubulações (hidráulica, incêndio, gás) seguem a elétrica; ar condicionado e bandejas não.
    const styled = isConduit || (t.discipline !== "hvac" && !tray);
    const lineStyle = (meanY: number) => {
      const mode = styled ? (run.install?.mode ?? null) : null;
      // Gás em cobre "na laje" fica no contrapiso: é rede de piso.
      const floorMode = mode && (INSTALL_ZONE[mode] === "piso" || (mode === "laje" && !isConduit));
      const onFloor = styled && (mode ? !!floorMode : meanY < level + 0.5);
      // Hidráulica: aparente no teto também contínuo (só o piso tracejado).
      return { mode, onFloor, dashdot: isApparent(mode ?? undefined) && t.discipline !== "hidraulica", style: styled ? (mode ?? (onFloor ? "piso" : "teto")) : "rede" };
    };

    segs.forEach((s, i) => {
      const lowY = Math.min(s.start[1], s.end[1]);
      const hiY = Math.max(s.start[1], s.end[1]);
      // Prumada: o trecho vertical aparece em todos os pavimentos por onde passa.
      const vertical = Math.hypot(s.end[0] - s.start[0], s.end[2] - s.start[2]) < 0.001;
      const crosses = vertical && hiY > level + 0.05 && lowY < nextLevel - 0.05;
      if (R ? !inMepRange(lowY, hiY) : !inStorey(storeyProbeY(run, lowY)) && !crosses) return;
      if (tray) {
        // Contorno de todas as bandejas juntas, depois do laço (trechos contíguos visíveis).
        if (i !== trayLast + 1) {
          if (trayVerts.length >= 2) trayParts.push({ ...run, vertices: trayVerts });
          trayVerts = [s.start];
        }
        trayVerts.push(s.end);
        trayLast = i;
        const a = plan(s.start);
        const b = plan(s.end);
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!labelSeg || l > labelSeg.len) labelSeg = l < 1e-3 ? { a: [a[0] - 1e-3, a[1]], b: [a[0] + 1e-3, a[1]], len: 0 } : { a, b, len: l };
        if (!isTray(run)) {
          // Dutos e barramentos: contorno com a linha de centro.
          const key = `${t.id}-${real ? "real" : "rede"}${sysKey}`;
          if (!legend.has(key)) legend.set(key, { group: "infra", key, label: `${t.label}${sysText}`, color: real ? (RUN_MATERIAL_COLOR[run.typeId] ?? "#b5bbc0") : color, prims: trayLegend(2.4, real && isDuctRun(run)) });
          return;
        }
        const key = `${t.id}-${real ? "real" : lineStyle((s.start[1] + s.end[1]) / 2).style}${sysKey}`;
        // Eletrocalha/perfilado: contorno com a linha de centro (como na planta) e as dimensões usadas.
        const sizes = (traySizes.get(key) ?? new Set<string>()).add(run.size.label);
        traySizes.set(key, sizes);
        legend.set(key, { group: "infra", key, label: `${t.label} ${[...sizes].sort((x, y) => x.localeCompare(y, "pt-BR", { numeric: true })).join(", ")} mm${sysText}`, color: real ? (RUN_MATERIAL_COLOR[run.typeId] ?? "#b5bbc0") : color, prims: trayLegend(run.typeId === "perfilado" ? 1.2 : 2.4, run.typeId !== "perfilado") });
        return;
      }
      const a0 = plan(axis ? axis[i].a : s.start);
      const b0 = plan(axis ? axis[i].b : s.end);
      const arc = axis ? axis[i].arc.map(plan) : [];
      const len0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
      const id = segmentElementId(run.id, i);
      if (real) {
        if (len0 < 0.001) {
          // Vertical: o tubo aparece pela peça do 3D. Curva da subida/descida para o trecho seguinte: começa a faixa.
          if (arc.length) chains.push({ pts: [b0, ...arc], id });
          if (!labelSeg) labelSeg = { a: [a0[0] - 1e-3, a0[1]], b: [a0[0] + 1e-3, a0[1]], len: 0 };
          return;
        }
        const last = chains[chains.length - 1];
        const tail = last?.pts[last.pts.length - 1];
        if (tail && Math.hypot(tail[0] - a0[0], tail[1] - a0[1]) < 1e-5) last.pts.push(b0, ...arc);
        else chains.push({ pts: [a0, b0, ...arc], id });
        if (!labelSeg || len0 > labelSeg.len) labelSeg = { a: a0, b: b0, len: len0 };
        const key = `${t.id}-real${sysKey}`;
        if (!legend.has(key)) legend.set(key, { group: "infra", key, label: `${t.label}${sysText}`, color, prims: [{ t: "poly", pts: [[-8, -0.9], [8, -0.9], [8, 0.9], [-8, 0.9]], closed: true }] });
        return;
      }
      // Eletroduto flexível: chega ao centro da caixa (não é recortado no contorno do símbolo).
      const a = len0 < 0.001 || t.flexible ? a0 : trimAt(a0, b0);
      const b = len0 < 0.001 || t.flexible ? b0 : trimAt(b0, a0);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len0 >= 0.001 && (len < 1e-4 || (b[0] - a[0]) * (b0[0] - a0[0]) + (b[1] - a[1]) * (b0[1] - a0[1]) <= 0)) return; // todo dentro do símbolo
      // Curva no fim do trecho (vista de cima): arco no plano; na subida/descida, a projeção dela.
      if (arc.length) {
        const next = segs[i + 1];
        const st = lineStyle(len0 < 0.001 && next ? (next.start[1] + next.end[1]) / 2 : (s.start[1] + s.end[1]) / 2);
        prims.push({ t: "poly", pts: [b0, ...arc], closed: false, weight: PEN.infra, dashed: st.onFloor, dashdot: st.dashdot, layer: `${prefix}-TRECHOS`, color, id });
      }
      if (len0 < 0.001) {
        // Trecho vertical: marca de subida/descida em relação ao trecho horizontal vizinho.
        const neighbor = [segs[i - 1], segs[i + 1]].find((n) => n && Math.hypot(n.end[0] - n.start[0], n.end[2] - n.start[2]) > 0.001);
        const shared = neighbor ? (neighbor === segs[i - 1] ? s.start : s.end) : s.start;
        const other = shared === s.start ? s.end : s.start;
        if (atDevice(other) || atDevice(shared)) return;
        // Prumada sem trecho horizontal neste pavimento: sobe, desce ou passa, em relação a ele.
        const lo0 = R ? mepLo : level;
        const hi0 = R ? mepHi : nextLevel;
        const below = !neighbor && lowY < lo0 - 0.05;
        const above = !neighbor && hiY > hi0 - 0.05;
        const kind = below && above ? "pass" : below ? "down" : neighbor ? (other[1] > shared[1] ? "up" : "down") : "up";
        const sym = kind === "pass" ? RISER_PASS : kind === "up" ? RISER_UP : RISER_DOWN;
        pushSymbol(sym, a, [1, 0], [0, 1], `${prefix}-TRECHOS`, color, id);
        if (!neighbor && !labelSeg) labelSeg = { a: [a[0] - 1e-3, a[1]], b: [a[0] + 1e-3, a[1]], len: 0 };
        const key = `riser-${kind}`;
        if (!legend.has(key)) legend.set(key, { group: "infra", key, label: kind === "pass" ? "Prumada que passa" : kind === "up" ? "Trecho que sobe" : "Trecho que desce", color: "#333333", prims: sym });
        return;
      }
      const { mode, onFloor, dashdot, style } = lineStyle((s.start[1] + s.end[1]) / 2);
      if (outline) {
        const w = run.size.width / 1000;
        const n: P2 = [(-(b[1] - a[1]) / len) * (w / 2), ((b[0] - a[0]) / len) * (w / 2)];
        prims.push({ t: "poly", pts: [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], closed: true, weight: PEN.infra, dashed: onFloor, dashdot, layer: `${prefix}-TRECHOS`, color, id });
      } else {
        prims.push({ t: "line", a, b, weight: PEN.infra, dashed: onFloor, dashdot, layer: `${prefix}-TRECHOS`, color, id });
      }
      if (!labelSeg || len > labelSeg.len) labelSeg = { a, b, len };
      const key = `${t.id}-${style}${sysKey}`;
      if (!legend.has(key)) {
        const where = mode ? ` — ${isConduit ? INSTALL_LABEL[mode] : modeLabel(t, mode)}` : style === "piso" ? " embutido no piso" : style === "teto" ? " no teto / parede" : "";
        const lp: SymbolPrim[] =
          outline
            ? [{ t: "poly", pts: [[-8, -0.8], [8, -0.8], [8, 0.8], [-8, 0.8]], closed: true }]
            : LEGEND_LINE;
        legend.set(key, { group: "infra", key, label: `${t.label}${where}${sysText}`, color, prims: lp, dashed: onFloor, dashdot });
      }
    });
    if (tray && trayVerts.length >= 2) trayParts.push({ ...run, vertices: trayVerts });

    for (const ch of chains) {
      // Linha de centro fina, traço-ponto (o tubo vem das peças do 3D).
      prims.push({ t: "poly", pts: ch.pts, closed: false, weight: PEN.fino, dashdot: true, layer: `${prefix}-EIXOS`, color, id: ch.id });
    }

    if (labelSeg && (labels.tags || labels.sizes || labels.circuits)) {
      const { a, b } = labelSeg as { a: P2; b: P2; len: number };
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle <= -Math.PI / 2) angle += Math.PI;
      const off = (Math.max(run.size.width / 2000, 0) + 1.2 * m);
      const mid: P2 = [(a[0] + b[0]) / 2 - Math.sin(angle) * off, (a[1] + b[1]) / 2 + Math.cos(angle) * off];
      const parts: string[] = [];
      if (labels.tags) parts.push(run.tag);
      if (labels.sizes) parts.push(run.size.label);
      if (labels.circuits && run.params.Circuito) parts.push(String(run.params.Circuito));
      if (run.slope) parts.push(`i=${run.slope}%`);
      if (parts.length) prims.push({ t: "text", p: mid, text: parts.join(" "), height: 1.6 * m, anchor: "middle", angle, layer: `${prefix}-TEXTOS`, color, id: segmentElementId(run.id, 0) });
    }
  }
  // Eletrocalhas e perfilados: mesmo desenho na simbólica e na real (contorno da união das peças);
  // a simbólica leva a linha de centro e a cor da disciplina, a real a cor do material.
  const trayDrawn = trayPlan({
    trays: trayParts,
    conduits: drawnRuns.filter((r) => !isBandRun(r, real) && !isDuctRun(r) && RUN_TYPE_BY_ID[r.typeId]?.profile !== "retangular" && input.disciplines.has(RUN_TYPE_BY_ID[r.typeId].discipline)),
    plan,
    real,
    fittings,
    layout: ductLayout(input.runs),
    colorOf: (r) => (real && isBandRun(r, real) ? (RUN_MATERIAL_COLOR[r.typeId] ?? "#b5bbc0") : (runSystemColor(r)?.color ?? PRINT_COLOR[RUN_TYPE_BY_ID[r.typeId].discipline])),
    layerOf: (r) => `${LAYER_PREFIX[RUN_TYPE_BY_ID[r.typeId].discipline]}-TRECHOS`,
    m,
  });
  prims.push(...trayDrawn.prims);
  // Tubulações em linha única (simbólica): as pontas das conexões (curvas, tês, reduções) marcadas
  // pela junta — ponto na soldada, traço na roscada/ranhurada/crimpada.
  if (!real) {
    const runById = new Map(drawnRuns.map((r) => [r.id, r]));
    /** Direções (em planta) das pernas horizontais de um trecho a partir de um ponto dele. */
    const legs = (r: Run, at: Vec3): P2[] => {
      const X = plan(at);
      const vs = r.vertices;
      const k = vs.findIndex((v) => Math.hypot(v[0] - at[0], v[1] - at[1], v[2] - at[2]) < 0.005);
      const nb: Vec3[] = [];
      if (k >= 0) {
        if (k > 0) nb.push(vs[k - 1]);
        if (k < vs.length - 1) nb.push(vs[k + 1]);
      } else {
        for (const sg of runSegments(r)) {
          const e: Vec3 = [sg.end[0] - sg.start[0], sg.end[1] - sg.start[1], sg.end[2] - sg.start[2]];
          const L2 = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
          if (L2 < 1e-9) continue;
          const tt = ((at[0] - sg.start[0]) * e[0] + (at[1] - sg.start[1]) * e[1] + (at[2] - sg.start[2]) * e[2]) / L2;
          if (tt <= 0 || tt >= 1) continue;
          const q: Vec3 = [sg.start[0] + e[0] * tt, sg.start[1] + e[1] * tt, sg.start[2] + e[2] * tt];
          if (Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]) > 0.005) continue;
          nb.push(sg.start, sg.end);
          break;
        }
      }
      return nb
        .map((v) => plan(v))
        .filter((q) => Math.hypot(q[0] - X[0], q[1] - X[1]) > 1e-3)
        .map((q): P2 => {
          const l = Math.hypot(q[0] - X[0], q[1] - X[1]);
          return [(q[0] - X[0]) / l, (q[1] - X[1]) / l];
        });
    };
    const done = new Set<string>();
    for (const fit of fittings) {
      if (fit.kind === "terminal") continue;
      const run = runById.get(fit.runId);
      if (!run || !isPipeRun(run)) continue;
      const t = RUN_TYPE_BY_ID[run.typeId];
      if (!input.disciplines.has(t.discipline)) continue;
      if (!inStorey(storeyProbeY(run, fit.position[1]))) continue;
      const host = fit.hostId != null ? runById.get(fit.hostId) : undefined;
      const dirs = [...legs(run, fit.position), ...(host && fit.kind !== "curva" ? legs(host, fit.position) : [])];
      if (!dirs.length) continue;
      const X = plan(fit.position);
      const joint = pipeJoint(run);
      const color = runSystemColor(run)?.color ?? PRINT_COLOR[t.discipline];
      const layer = `${LAYER_PREFIX[t.discipline]}-TRECHOS`;
      const e = Math.max(2.5 * m, (Math.max(run.size.width, host?.size.width ?? 0) / 1000) * 1.5);
      for (const d of dirs) {
        const p: P2 = [X[0] + d[0] * e, X[1] + d[1] * e];
        const k = `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;
        if (done.has(k)) continue;
        done.add(k);
        const id = segmentElementId(run.id, 0);
        if (joint === "soldada") prims.push({ t: "circle", c: p, r: 0.5 * m, weight: PEN.simbolo, fill: color, layer, color, id });
        else {
          const n: P2 = [-d[1] * 1.1 * m, d[0] * 1.1 * m];
          prims.push({ t: "line", a: [p[0] + n[0], p[1] + n[1]], b: [p[0] - n[0], p[1] - n[1]], weight: PEN.simbolo, layer, color, id });
        }
      }
      const key = `junta-${joint}`;
      if (!legend.has(key))
        legend.set(key, {
          group: "infra",
          key,
          label: joint === "soldada" ? "Conexão soldada (curva, tê, redução)" : "Conexão roscada ou ranhurada (curva, tê, redução)",
          color: "#333333",
          prims: [...LEGEND_LINE, ...(joint === "soldada" ? [-4, 4].map((x): SymbolPrim => ({ t: "circle", c: [x, 0], r: 0.45, fill: true })) : [-4, 4].map((x): SymbolPrim => ({ t: "line", a: [x, -1], b: [x, 1] })))],
        });
    }
  }

  // ---- Caixas de passagem -------------------------------------------------------------------
  if (input.disciplines.has("eletrica")) {
    for (const b of input.boxes ?? []) {
      if (!inStorey(R ? b.position[1] : storeyProbeY(b, b.position[1]))) continue;
      const color = PRINT_COLOR.eletrica;
      const { r, f } = boxFrame(b);
      const at = plan(b.position);
      const id = -(900_000 + b.index);
      if (real) {
        const v = realRunVis.find((x) => x.id === boxVisualId(b));
        if (v) realMeshes.push({ id, mesh: visualMesh(v), layer: "ELE-CAIXAS", color });
        // Contorno da caixa vista de cima: a linha de centro dos eletrodutos para nele.
        const [hw, hd] = [b.spec.dims[0] / 2000, b.spec.dims[1] / 2000];
        stopFootprints.push([-1, 1, 1, -1].map((su, i): P2 => {
          const sv = i < 2 ? -1 : 1;
          return [at[0] + r[0] * su * hw + f[0] * sv * hd, at[1] + r[1] * su * hw + f[1] * sv * hd];
        }));
      }
      else pushSymbol(BOX_SYMBOL[b.spec.kind], at, r, f, "ELE-CAIXAS", color, id);
      if (labels.tags) {
        prims.push({ t: "text", p: [at[0] + f[0] * 3.6 * m, at[1] + f[1] * 3.6 * m], text: b.tag, height: 1.5 * m, anchor: "middle", layer: "ELE-TEXTOS", color, id });
      }
      const key = `caixa-${b.spec.kind}`;
      if (!legend.has(key)) legend.set(key, { group: "infra", key, label: BOX_LABEL[b.spec.kind], color, prims: BOX_SYMBOL[b.spec.kind] });
    }
  }

  // ---- Desenho 2D (linhas, textos, cotas…) ------------------------------------------------------
  const dv = input.draftView ?? null;
  for (const d of input.drafts ?? []) if (sameFloor(levels, d.storey, storey) && (d.view ?? null) === dv) prims.push(...draftPrims(d, scale));

  // ---- Ambientes: número/nome e área (posição livre de instalações, se possível) -------------
  if (input.disciplines.has("arquitetura")) {
    const mepBoxes = (input.avoid?.length ? [...input.avoid, ...prims] : prims)
      .filter((p) => !/^(ARQ|EST|OUT)-/.test(p.layer))
      .map((p) => boundsOf([p]))
      .filter((b): b is NonNullable<typeof b> => b != null);
    const free = (minX: number, minY: number, maxX: number, maxY: number) =>
      !mepBoxes.some((b) => b.min[0] < maxX && b.max[0] > minX && b.min[1] < maxY && b.max[1] > minY);
    const archRooms = input.roomStyle === "arquitetura";
    const showArea = input.roomAreas !== false;
    const h = (archRooms ? ROOM_TEXT.arquitetura.nome : ROOM_TEXT.instalacoes.nome) * m;
    const hArea = (archRooms ? ROOM_TEXT.arquitetura.area : ROOM_TEXT.instalacoes.area) * m;
    const weight = archRooms ? {} : { weight: ROOM_TEXT.instalacoes.traco };
    for (const sp of input.roomLabels === false ? [] : (input.spaces ?? [])) {
      if (!sameFloor(levels, sp.storey, storey)) continue;
      const title = (sp.name || sp.number).toUpperCase();
      const area = `${sp.number ? sp.number + " · " : ""}${sp.area.toFixed(2).replace(".", ",")} m²`;
      const halfW = (Math.max(title.length * 0.62 * h, showArea ? area.length * 0.55 * hArea : 0) / 2) * 1.1;
      const ys = sp.polygon.map((q) => q[1]);
      const H = Math.max(...ys) - Math.min(...ys);
      let c = centroid(sp.polygon);
      if (!pointInPolygon(c, sp.polygon)) c = sp.polygon[0];
      const options = [0, -0.18, 0.18, -0.3, 0.3, -0.4, 0.4].map((k): P2 => [c[0], c[1] + k * H]);
      const half = showArea ? 1.6 * h : 0.8 * h;
      const best = options.find((o) => pointInPolygon(o, sp.polygon) && free(o[0] - halfW, o[1] - half, o[0] + halfW, o[1] + half)) ?? c;
      prims.push({ t: "text", p: [best[0], best[1] + (showArea ? h * 0.7 : 0)], text: title, height: h, anchor: "middle", layer: "ARQ-AMBIENTES", color: "#333333", stack: best, ...weight });
      if (showArea) prims.push({ t: "text", p: [best[0], best[1] - h * 0.7], text: area, height: hArea, anchor: "middle", layer: "ARQ-AMBIENTES", color: "#555555", stack: best, ...weight });
    }
  }

  // Simbólica: a linha da infraestrutura não aparece por dentro dos símbolos (caixas, pontos, subidas).
  // Eletroduto flexível: continua chegando ao centro da caixa.
  // Eletroduto que sai da lateral de uma bandeja: para na parede dela.
  if (!real) hideRunsInSymbols(prims, new Set(input.runs.filter((r) => RUN_TYPE_BY_ID[r.typeId]?.flexible).map((r) => r.id)), trayDrawn.entering);

  // ---- Real: peças dos trechos e projeção de todas as peças -------------------------------------
  if (real) {
    const runById = new Map(input.runs.map((r) => [r.id, r]));
    for (const v of realRunVis) {
      const rid = runIdOfElement(v.id);
      const run = rid != null ? runById.get(rid) : undefined;
      if (!run) continue;
      const t = RUN_TYPE_BY_ID[run.typeId];
      if (!input.disciplines.has(t.discipline)) continue;
      if (isBandRun(run, real)) continue; // bandejas e dutos: contorno próprio (trayPlan), na cor do material
      // Trecho longe do pavimento: nem monta a peça.
      const ry = runYRange(run);
      if (!R && (ry[1] < level - 1 || ry[0] > nextLevel + 1)) continue;
      const mesh = cachedVisualMesh(v);
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 1; i < mesh.positions.length; i += 3) (lo = Math.min(lo, mesh.positions[i])), (hi = Math.max(hi, mesh.positions[i]));
      if (R ? !inMepRange(lo, hi) : !inStorey(storeyProbeY(run, lo)) && !(hi - lo > 0.5 && hi > level + 0.05 && lo < nextLevel - 0.05)) continue;
      realMeshes.push({ id: v.id, mesh, layer: `${LAYER_PREFIX[t.discipline]}-TRECHOS`, color: PRINT_COLOR[t.discipline] });
    }
    prims.push(...projectRealMeshes(realMeshes, plan));
    // Linha de centro do eletroduto que sai da bandeja para na parede dela.
    for (const polys of trayDrawn.entering.values()) stopFootprints.push(...polys);
    if (stopFootprints.length) {
      // Em todas as instalações: a linha de centro para na borda da peça em que o trecho chega
      // (tem um vértice dentro dela); a que só passa por cima/baixo de outra peça segue inteira.
      const clipped: Prim[] = [];
      for (const q of prims) {
        if (!q.layer.endsWith("-EIXOS") || q.t !== "poly") {
          clipped.push(q);
          continue;
        }
        const hit = stopFootprints.filter((f) => q.pts.some((v) => nearPolygon(v, f, 0.01)));
        if (!hit.length) {
          clipped.push(q);
          continue;
        }
        for (const pts of clipOutside(q.pts, hit)) clipped.push({ ...q, pts, closed: false });
      }
      prims.length = 0;
      prims.push(...clipped);
    }
  }

  // ---- Eixos do projeto (IfcGrid) ------------------------------------------------------------
  if (input.grids?.length) prims.push(...gridPlanPrims(input.grids, scale));

  sortByLayer(prims);

  return { prims, bounds: boundsOf(prims), legend: sortLegend([...legend.values()]), scale, storey, cutHeight: input.cutHeight };
}

/** Ordem de desenho: modelo, trechos, símbolos e, por cima, os textos. */
function sortByLayer(prims: Prim[]) {
  const rank = (layer: string) => (layer.endsWith("-TEXTOS") ? 3 : layer.endsWith("-PONTOS") || layer.endsWith("-CAIXAS") ? 2 : layer.endsWith("-TRECHOS") ? 1 : 0);
  prims.sort((a, b) => rank(a.layer) - rank(b.layer));
}

/**
 * Junta a planta do modelo (base) com a das instalações, como se fosse uma só: mesma ordem de
 * desenho e legenda única.
 */
export function mergePlanLayers(base: PlanDrawing, mep: PlanDrawing): PlanDrawing {
  const prims = [...base.prims, ...mep.prims];
  sortByLayer(prims);
  const legend = new Map(base.legend.map((l) => [l.key, l]));
  for (const l of mep.legend) if (!legend.has(l.key)) legend.set(l.key, l);
  return { ...mep, prims, bounds: boundsOf(prims), legend: sortLegend([...legend.values()]) };
}

/**
 * Folha e arco de abertura da porta, pela orientação da porta no IFC (x ao longo da parede, y
 * para o lado em que ela abre) e pelo tipo de abertura (OperationType: à esquerda, à direita,
 * folha dupla; de correr, pivotante e outras ficam sem arco).
 */
/** Elementos exportados como porta que não abrem (venezianas, janelas, grelhas, brises, alçapões). */
/** Portas que não abrem em arco (correr, sanfonada, camarão, de enrolar, basculante). */
export const SLIDING_DOOR = /CORRER|CORREDI[CÇ]|DESLIZ|SLIDING|SLIDE|SANFON|CAMAR[AÃ]O|FOLDING|ENROLAR|ROLL-?UP|BASCULANTE/i;
export const NOT_A_SWING_DOOR = /VENEZIAN|JANELA|WINDOW|GRELHA|GRADE|BRISE|LOUVER|VENTIL|ALÇAP|ALCAP|SHAFT|VISITA|FIXA|FIXED/i;

/** A porta leva arco? (não para venezianas e afins, nem para as que não chegam ao piso). */
export function isSwingDoor(e: ElementInfo, floorY: number | null, ov?: DoorOverride): boolean {
  if (ov?.none) return false;
  if (ov?.force) return true;
  const text = `${e.name} ${e.objectType ?? ""} ${e.typeObjectName ?? ""}`;
  // Porta de correr, sanfonada, de enrolar ou basculante: sem arco (pelo tipo de
  // abertura do IFC ou, quando o Revit não o exporta, pelo nome da família).
  if (/SLIDING|FOLDING|REVOLVING|ROLLINGUP|LIFTING/.test((e.operation ?? "").toUpperCase()) || SLIDING_DOOR.test(text)) return false;
  // "Porta de abrir … venezianas" é porta; "Veneziana" sozinha (fachada) não.
  if (NOT_A_SWING_DOOR.test(text) && !/PORTA|POR_ABRIR|DE ABRIR|DOOR/i.test(text)) return false;
  if (floorY != null && e.bbox && e.bbox.min[1] > floorY + 0.3) return false;
  return true;
}

/**
 * Lado da folha (−1 ou 1, em relação ao meio da espessura) pela geometria: faces grandes
 * paralelas à parede no meio do vão (a folha fechada, encostada no batente do lado para onde a
 * porta abre). null se não der para saber.
 */
export function leafSide(positions: Float32Array, indices: ArrayLike<number>, o: Vec3, X: Vec3, Y: Vec3, x0: number, x1: number, y0: number, y1: number): 1 | -1 | null {
  const loc = (i: number): [number, number] => {
    const d0 = positions[i * 3] - o[0], d1 = positions[i * 3 + 1] - o[1], d2 = positions[i * 3 + 2] - o[2];
    return [d0 * X[0] + d1 * X[1] + d2 * X[2], d0 * Y[0] + d1 * Y[1] + d2 * Y[2]];
  };
  const w = x1 - x0;
  let sum = 0;
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    const ux = positions[b * 3] - positions[a * 3], uy = positions[b * 3 + 1] - positions[a * 3 + 1], uz = positions[b * 3 + 2] - positions[a * 3 + 2];
    const vx = positions[c * 3] - positions[a * 3], vy = positions[c * 3 + 1] - positions[a * 3 + 1], vz = positions[c * 3 + 2] - positions[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!len || Math.abs((nx * Y[0] + ny * Y[1] + nz * Y[2]) / len) < 0.9) continue;
    const [ax, ay] = loc(a), [bx] = loc(b), [cx] = loc(c);
    const mx = (ax + bx + cx) / 3;
    // Só o meio do vão (fora os batentes e alizares).
    if (mx < x0 + w * 0.2 || mx > x1 - w * 0.2) continue;
    sum += ay * len;
    area += len;
  }
  if (!area) return null;
  const leaf = sum / area - (y0 + y1) / 2;
  return Math.abs(leaf) < 0.01 ? null : leaf > 0 ? 1 : -1;
}

function doorSwing(e: ElementInfo, positions: Float32Array, indices: ArrayLike<number>, plan: (v: Vec3) => P2, spaces: Space[], ov: DoorOverride | undefined, levelY: number | null = null): Prim[] {
  if (!isSwingDoor(e, levelY, ov)) return [];
  const f = e.frame!;
  const nx = Math.hypot(...f.x) || 1;
  const ny = Math.hypot(...f.y) || 1;
  const X: Vec3 = [f.x[0] / nx, f.x[1] / nx, f.x[2] / nx];
  const Y: Vec3 = [f.y[0] / ny, f.y[1] / ny, f.y[2] / ny];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const d: Vec3 = [positions[i] - f.o[0], positions[i + 1] - f.o[1], positions[i + 2] - f.o[2]];
    const lx = d[0] * X[0] + d[1] * X[1] + d[2] * X[2];
    const ly = d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2];
    if (lx < x0) x0 = lx;
    if (lx > x1) x1 = lx;
    if (ly > y1) y1 = ly;
    if (ly < y0) y0 = ly;
  }
  const width = x1 - x0;
  const op = (e.operation ?? "").toUpperCase();
  if (!(width > 0.4 && width < 4) || /SLIDING|FOLDING|REVOLVING|ROLLINGUP|SWING_FIXED|LIFTING/.test(op)) return [];
  const at = (lx: number, ly: number): P2 => plan([f.o[0] + X[0] * lx + Y[0] * ly, f.o[1], f.o[2] + X[2] * lx + Y[2] * ly]);
  // Lado da abertura: o da folha (encostada no batente do lado para onde abre, como no Revit).
  // Sem folha reconhecível: para dentro do ambiente (IfcSpace); por fim, o +y do IFC.
  const mid = (x0 + x1) / 2;
  const floorY = e.bbox?.min[1] ?? f.o[1];
  const inRoom = (p: P2) => spaces.some((sp) => Math.abs(sp.floorY - floorY) < 1.5 && pointInPolygon(p, sp.polygon));
  const byLeaf = leafSide(positions, indices, f.o, X, Y, x0, x1, y0, y1);
  const plus = inRoom(at(mid, y1 + 0.6));
  const minus = inRoom(at(mid, y0 - 0.6));
  let sideIn: 1 | -1 = byLeaf ?? (plus || !minus ? 1 : -1);
  if (ov?.flipSide) sideIn = sideIn === 1 ? -1 : 1;
  const other = (s: 1 | -1): 1 | -1 => (s === 1 ? -1 : 1);
  // Folhas: dobradiça à esquerda (x0) ou à direita (x1), invertida pelo ajuste da porta.
  const right = /RIGHT/.test(op) !== !!ov?.flipHand;
  const opposite = /OPPOSITE/.test(op);
  const leaves: { hinge: number; dir: 1 | -1; w: number; side: 1 | -1 }[] = /DOUBLE/.test(op)
    ? [
        { hinge: x0, dir: 1, w: width / 2, side: opposite && right ? other(sideIn) : sideIn },
        { hinge: x1, dir: -1, w: width / 2, side: opposite && !right ? other(sideIn) : sideIn },
      ]
    : [right ? { hinge: x1, dir: -1, w: width, side: sideIn } : { hinge: x0, dir: 1, w: width, side: sideIn }];
  const out: Prim[] = [];
  const base = { layer: "ARQ-PORTAS", color: "#333333", id: e.expressID };
  for (const l of leaves) {
    // Folha aberta (4 cm de espessura, para dentro do vão) e o arco da ponta da folha ao batente.
    const t = 0.04 * l.dir;
    const face = l.side === 1 ? y1 : y0;
    const s = l.side;
    out.push({ t: "poly", pts: [at(l.hinge, face), at(l.hinge, face + s * l.w), at(l.hinge + t, face + s * l.w), at(l.hinge + t, face)], closed: true, weight: PEN.porta, ...base });
    const arc: P2[] = [];
    for (let k = 0; k <= 16; k++) {
      const a = ((Math.PI / 2) * k) / 16;
      arc.push(at(l.hinge + l.dir * l.w * Math.sin(a), face + s * l.w * Math.cos(a)));
    }
    out.push({ t: "poly", pts: arc, closed: false, weight: PEN.vista, ...base });
  }
  return out;
}

/** Linhas da família reduzidas para caber no quadro da legenda (≈ 8 × 6 mm). */
function fitLegendLines(lines: [number, number][][]): SymbolPrim[] {
  const all = lines.flat();
  const [x0, x1] = [Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0]))];
  const [z0, z1] = [Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))];
  const k = Math.min(8 / Math.max(x1 - x0, 1e-6), 6 / Math.max(z1 - z0, 1e-6));
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return lines.map((l) => ({ t: "poly", pts: l.map(([x, z]): P2 => [(x - cx) * k, (z - cz) * k]), closed: false }));
}

function shiftSymbol(s: SymbolPrim, dy: number): SymbolPrim {
  const sh = (p: P2): P2 => [p[0], p[1] + dy];
  if (s.t === "line") return { ...s, a: sh(s.a), b: sh(s.b) };
  if (s.t === "poly") return { ...s, pts: s.pts.map(sh) };
  if (s.t === "circle") return { ...s, c: sh(s.c) };
  return { ...s, p: sh(s.p) };
}

const LEGEND_ORDER = DISCIPLINES.map((d) => PRINT_COLOR[d.id]);
/** Eletrocalha/perfilado na legenda (mm de papel): contorno e linha de centro em traço-ponto; a eletrocalha com fundo a 50%. */
/** Pontos na ordem do símbolo: AF, AQ e esgoto (cada tipo da esquerda para a direita). */
function ordemPontos(ps: PontoPeca[]): PontoPeca[] {
  const o = { AF: 0, AQ: 1, ES: 2 } as const;
  return [...ps].sort((a, b) => o[a.tipo] - o[b.tipo] || a.pos[0] - b.pos[0]);
}
/** "Pontos do lavatório: AF ½", h = 600 mm; AQ ½", h = 600 mm; esgoto DN 40, h = 500 mm." */
function pontosText(label: string, ps: PontoPeca[], dh = 0): string {
  const nome = { AF: "AF", AQ: "AQ", ES: "esgoto" } as const;
  const parte = (q: PontoPeca) => `${nome[q.tipo]} ${q.bitola}, ${q.em === "piso" ? "no piso" : `h = ${Math.round(q.pos[1] + dh)} mm`}`;
  return `${label}: ${ordemPontos(ps).map(parte).join("; ")}.`;
}

/** Texto sem acentos e em minúsculas (para comparar nomes). */
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function trayLegend(half: number, filled: boolean): SymbolPrim[] {
  const centre: SymbolPrim[] = [];
  for (let x = -8; x < 8; x += 3) {
    centre.push({ t: "line", a: [x, 0], b: [Math.min(x + 1.8, 8), 0] });
    if (x + 2.4 < 8) centre.push({ t: "line", a: [x + 2.3, 0], b: [x + 2.5, 0] });
  }
  const rect: P2[] = [[-8, -half], [8, -half], [8, half], [-8, half]];
  return [...(filled ? [{ t: "poly" as const, pts: rect, closed: true, opacity: TRAY_FILL_OPACITY }] : []), { t: "poly", pts: rect, closed: true }, ...centre];
}

function sortLegend(items: LegendItem[]): LegendItem[] {
  // Pontos primeiro, depois a infraestrutura (eletrodutos, eletrocalhas, caixas, prumadas).
  const g = (l: LegendItem) => (l.group === "infra" ? 1 : 0);
  // Na infraestrutura, as marcas (tê, prumadas) depois das redes.
  const mark = (l: LegendItem) => (l.key === "te" || l.key.startsWith("riser-") ? 1 : 0);
  const order = (l: LegendItem) => LEGEND_ORDER.indexOf(l.color) + 1 || 99;
  return items.sort((a, b) => g(a) - g(b) || mark(a) - mark(b) || (g(a) ? 0 : order(a) - order(b)) || a.label.localeCompare(b.label, "pt-BR"));
}

export function boundsOf(prims: Prim[]): PlanDrawing["bounds"] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = ([x, y]: P2, r = 0) => {
    minX = Math.min(minX, x - r);
    minY = Math.min(minY, y - r);
    maxX = Math.max(maxX, x + r);
    maxY = Math.max(maxY, y + r);
  };
  for (const p of prims) {
    if (p.t === "line") (add(p.a), add(p.b));
    else if (p.t === "poly") p.pts.forEach((q) => add(q));
    else if (p.t === "circle") add(p.c, p.r);
    else add(p.p, p.height);
  }
  return Number.isFinite(minX) ? { min: [minX, minY], max: [maxX, maxY] } : null;
}

/**
 * Peças do 3D vistas de cima: arestas visíveis (linhas ocultas removidas entre as peças), em
 * contornos na cor da rede.
 */
function projectRealMeshes(items: { id: number; mesh: SceneMesh; layer: string; color: string }[], plan: (v: Vec3) => P2): Prim[] {
  if (!items.length) return [];
  const vis = visibleTopEdgesExact(items.map((it, i) => ({ id: i, positions: it.mesh.positions, indices: it.mesh.indices })));
  const out: Prim[] = [];
  items.forEach((it, i) => {
    // As bordas de cima e de baixo de um tubo caem no mesmo lugar em planta: uma só.
    const seen = new Set<string>();
    const segs: [P2, P2][] = [];
    const k = (p: P2) => `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)}`;
    for (const { a, b } of vis.get(i) ?? []) {
      const pa = plan(a);
      const pb = plan(b);
      const ka = k(pa);
      const kb = k(pb);
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seen.has(key)) continue;
      seen.add(key);
      segs.push([pa, pb]);
    }
    for (const ch of chainSegments(segs, 5e-4)) {
      out.push({ t: "poly", pts: ch.points, closed: ch.closed, weight: PEN.fino, layer: it.layer, color: it.color, id: it.id });
    }
  });
  return out;
}

/** Partes da polilinha fora de todos os polígonos (convexos), cortadas nas bordas. */
function clipOutside(pts: P2[], polys: P2[][]): P2[][] {
  const inside = (p: P2) => polys.some((poly) => pointInPolygon(p, poly));
  const out: P2[][] = [];
  let cur: P2[] = [];
  const flush = () => {
    if (cur.length >= 2) out.push(cur);
    cur = [];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    // Parâmetros dos cruzamentos com as bordas.
    const ts = [0, 1];
    for (const poly of polys)
      for (let k = 0; k < poly.length; k++) {
        const c = poly[k];
        const d = poly[(k + 1) % poly.length];
        const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
        if (Math.abs(den) < 1e-12) continue;
        const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
        const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
    ts.sort((x, y) => x - y);
    const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let j = 0; j + 1 < ts.length; j++) {
      if (ts[j + 1] - ts[j] < 1e-9) continue;
      const p0 = at(ts[j]);
      const p1 = at(ts[j + 1]);
      if (inside(at((ts[j] + ts[j + 1]) / 2))) {
        flush();
        continue;
      }
      const last = cur[cur.length - 1];
      if (!last || Math.hypot(last[0] - p0[0], last[1] - p0[1]) > 1e-9) {
        flush();
        cur.push(p0);
      }
      cur.push(p1);
    }
  }
  flush();
  return out;
}

/** Contorno convexo, visto de cima, de uma peça do 3D (metros da planta). */
function meshFootprint(mesh: SceneMesh, plan: (v: Vec3) => P2): P2[] | null {
  const pts: P2[] = [];
  const pos = mesh.positions;
  for (let i = 0; i + 2 < pos.length; i += 3) pts.push(plan([pos[i], pos[i + 1], pos[i + 2]]));
  if (pts.length < 3) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P2[]) => {
    const h: P2[] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 1e-12) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  return hull.length >= 3 ? hull : null;
}

/** Ponto dentro do polígono ou a menos de `tol` da borda. */
function nearPolygon(p: P2, poly: P2[], tol: number): boolean {
  if (pointInPolygon(p, poly)) return true;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k];
    const b = poly[(k + 1) % poly.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < tol) return true;
  }
  return false;
}

/**
 * Corta as linhas das infraestruturas (camada -TRECHOS, pena de infraestrutura) onde passam por
 * dentro de um símbolo: contornos fechados e círculos dos pontos, das caixas e das subidas/descidas.
 */
function hideRunsInSymbols(prims: Prim[], keep: Set<number>, perRun: Map<number, P2[][]> = new Map()) {
  const holes: { poly: P2[]; box: [number, number, number, number] }[] = [];
  const boxOf = (poly: P2[]): [number, number, number, number] => {
    const xs = poly.map((q) => q[0]);
    const ys = poly.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const add = (poly: P2[]) => holes.push({ poly, box: boxOf(poly) });
  const own = new Map([...perRun].map(([k, ps]) => [k, ps.map((poly) => ({ poly, box: boxOf(poly) }))]));
  for (const p of prims) {
    const sym = p.layer.endsWith("-PONTOS") || p.layer.endsWith("-CAIXAS") || (p.layer.endsWith("-TRECHOS") && p.t === "circle");
    if (!sym) continue;
    if (p.t === "circle" && p.r > 1e-4) add(Array.from({ length: 32 }, (_, i): P2 => [p.c[0] + p.r * Math.cos((i / 32) * Math.PI * 2), p.c[1] + p.r * Math.sin((i / 32) * Math.PI * 2)]));
    else if (p.t === "poly" && p.closed && p.pts.length >= 3) add(p.pts);
  }
  if (!holes.length && !own.size) return;
  const out: Prim[] = [];
  for (const q of prims) {
    const rid = q.id != null ? runIdOfElement(q.id) : null;
    const isRun = q.layer.endsWith("-TRECHOS") && (q.t === "line" || (q.t === "poly" && !q.closed)) && q.weight === PEN.infra && !(rid != null && keep.has(rid));
    if (!isRun) {
      out.push(q);
      continue;
    }
    const pts: P2[] = q.t === "line" ? [q.a, q.b] : q.t === "poly" ? q.pts : [];
    const xs = pts.map((v) => v[0]);
    const ys = pts.map((v) => v[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const hit = [...holes, ...((rid != null && own.get(rid)) || [])].filter((h) => h.box[0] <= x1 && h.box[2] >= x0 && h.box[1] <= y1 && h.box[3] >= y0).map((h) => h.poly);
    if (!hit.length) {
      out.push(q);
      continue;
    }
    for (const pc of clipOutside(pts, hit)) {
      if (Math.hypot(pc[pc.length - 1][0] - pc[0][0], pc[pc.length - 1][1] - pc[0][1]) < 1e-5 && pc.length < 3) continue;
      out.push(q.t === "line" ? { ...q, a: pc[0], b: pc[pc.length - 1] } : { ...q, pts: pc });
    }
  }
  prims.length = 0;
  prims.push(...out);
}

// ---- Real: peças dos trechos guardadas entre as vistas ---------------------------------------
// As peças 3D dos trechos dependem só dos trechos, pontos, caixas e ajustes de instalação (não do
// pavimento): trocar de pavimento ou de vista reaproveita as já montadas.
const runVisCache = new WeakMap<object, { runs: Run[]; points: PlacedPoint[]; settings: unknown; vis: ReturnType<typeof runVisuals> }>();
const NO_BOXES: PullBox[] = [];
function cachedRunVisuals(runs: Run[], points: PlacedPoint[], boxes: PullBox[], settings: PlanInput["installSettings"]) {
  const key = boxes.length ? boxes : runs;
  const hit = runVisCache.get(key);
  if (hit && hit.runs === runs && hit.points === points && hit.settings === settings) return hit.vis;
  const vis = runVisuals(runs, points, boxes === NO_BOXES ? [] : boxes, settings);
  runVisCache.set(key, { runs, points, settings, vis });
  return vis;
}
const visMeshCache = new WeakMap<object, SceneMesh>();
function cachedVisualMesh(v: ReturnType<typeof runVisuals>[number]): SceneMesh {
  let m = visMeshCache.get(v);
  if (!m) visMeshCache.set(v, (m = visualMesh(v)));
  return m;
}
const runYCache = new WeakMap<Run, [number, number]>();
function runYRange(r: Run): [number, number] {
  let y = runYCache.get(r);
  if (!y) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of r.vertices) (lo = Math.min(lo, v[1])), (hi = Math.max(hi, v[1]));
    runYCache.set(r, (y = [lo, hi]));
  }
  return y;
}

/** Vista de cima de uma peça de layout (só as arestas visíveis dela mesma), uma vez por malha. */
const layoutTopCache = new WeakMap<TriangleMesh, ReturnType<typeof visibleTopEdges> extends Map<number, infer S> ? S : never>();
function layoutTopView(mesh: TriangleMesh) {
  let v = layoutTopCache.get(mesh);
  if (!v) layoutTopCache.set(mesh, (v = visibleTopEdges([{ id: 0, positions: mesh.positions, indices: mesh.indices }]).get(0) ?? []));
  return v;
}
