// Desenho de uma vista (planta, ampliação ou corte) para a folha e o DXF, aplicando as regras
// da seção: em Documentação, só as disciplinas do projeto e, em meio-tom, as de referência.
import { withTextOffsets } from "./plan/textOffsets";
import { sameFloor } from "./floors";
import { flowPrims } from "./flow";
import type { PullBox } from "./conduits";
import type { DraftEntity } from "./draft";
import { draftPrims, isDimensionDraft } from "./draft";
import type { CoordinateSystem } from "./math";
import type { P2 } from "./plan/section";
import type { TriangleMesh } from "./obb";
import { boundsOf, buildPlan, mergePlanLayers, type DoorOverride, type PlanInput } from "./plan/build";
import { cachedBuildPlan, hasBase } from "./plan/baseCache";
import { applyGhost, type PlanDrawing } from "./plan/drawing";
import { cropBounds, cropPrims, normalizeCrop } from "./plan/crop";
import { buildSection } from "./plan/elevation";
import { viewAngle } from "./plan/orient";
import { buildIsometric, ISO_DIR_LABEL } from "./plan/isometric";
import type { SheetInfo, SheetFormat } from "./plan/sheet";
import type { PlacedPoint, StoreyLevel } from "./points";
import { segmentElementId, type Run } from "./runs";
import type { Space } from "./spaces";
import { gridSectionPrims, visibleGrids, type GridAxis } from "./grids";
import { annotationShown, type AnnotationKind, type HideRules } from "./visibility";
import type { Discipline, ElementInfo } from "./types";
import { applyHalftone, beamOptions, clipPrims, DEFAULT_LABELS, filterLegend, viewFilter, viewMarkers, type ViewDef } from "./views";
import { planRangeOf } from "./plan/levels";
import { underlayHidesModel, underlayPrims, type Underlay } from "./dxf/underlay";
import { baseMarker, type BasePoint } from "./dxf/basePoint";

export interface ModelContext {
  elements: ElementInfo[];
  meshes: Map<number, TriangleMesh>;
  cs: CoordinateSystem;
  storeyLevels: StoreyLevel[];
  points: PlacedPoint[];
  runs: Run[];
  spaces?: Space[];
  boxes?: PullBox[];
  /** Ajustes de instalação (modelo real das caixas de piso). */
  installSettings?: import("./conduits").InstallSettings;
  drafts: DraftEntity[];
  views: ViewDef[];
  /** Disciplinas do projeto (vazio = todas as de instalações). */
  projectDisciplines: Discipline[];
  /** Ids ocultos na vista (visibilidade da vista e geral). */
  hidden?: (view: ViewDef) => Set<number>;
  /** Ids transparentes na vista (visibilidade da vista e geral). */
  ghost?: (view: ViewDef) => Set<number>;
  /** Ajustes das portas (lado, dobradiça, sem arco). */
  doors?: Record<string, DoorOverride>;
  /** Fundos DWG/DXF por pavimento. */
  underlays?: Underlay[];
  /** Ponto base do projeto (desenhado quando ligado na visibilidade). */
  basePoint?: BasePoint | null;
  /** Eixos do projeto (IfcGrid). */
  grids?: GridAxis[];
  /** Visibilidade geral do projeto (indicações: eixos, cortes, ambientes). */
  visibility?: HideRules;
}

/** Contexto sem os elementos, pontos e trechos ocultos na vista. */
function visibleContext(view: ViewDef, ctx: ModelContext): ModelContext {
  const h = ctx.hidden?.(view);
  if (!h?.size) return ctx;
  return {
    ...ctx,
    elements: ctx.elements.filter((e) => !h.has(e.expressID)),
    points: ctx.points.filter((p) => !h.has(p.id)),
    runs: ctx.runs.filter((r) => !h.has(segmentElementId(r.id, 0))),
  };
}

/** Recorte da vista (retângulo ou poligonal): só o interior entra na folha, no PDF e no DXF. */
function applyCrop(view: ViewDef, d: PlanDrawing | null): PlanDrawing | null {
  const crop = view.crop && normalizeCrop(view.crop);
  if (!d || !crop) return d;
  const prims = cropPrims(d.prims, crop);
  const cb = cropBounds(crop);
  const b = d.bounds;
  // Ampliação: a caixa é a interseção da região com o recorte.
  const bounds = b ? { min: [Math.max(b.min[0], cb.min[0]), Math.max(b.min[1], cb.min[1])] as P2, max: [Math.min(b.max[0], cb.max[0]), Math.min(b.max[1], cb.max[1])] as P2 } : cb;
  return { ...d, prims, bounds: bounds.min[0] < bounds.max[0] && bounds.min[1] < bounds.max[1] ? bounds : cb, autoAngle: d.autoAngle ?? viewAngle("auto", d.prims) };
}

/** Entrada do desenho-base (modelo cortado) de uma planta ou ampliação: a mesma do editor da planta. */
function baseInput(view: ViewDef, ctx: ModelContext): PlanInput {
  const noModel = underlayHidesModel(ctx.underlays, view.storey!);
  return {
    cs: ctx.cs,
    storeyLevels: ctx.storeyLevels,
    storey: view.storey!,
    cutHeight: view.cutHeight ?? 1.2,
    scale: view.scale,
    disciplines: viewFilter(view, ctx.projectDisciplines).show,
    labels: view.labels ?? DEFAULT_LABELS,
    spaces: noModel ? [] : ctx.spaces,
    range: planRangeOf(view, ctx.elements, ctx.storeyLevels),
    elements: noModel ? [] : ctx.elements,
    meshes: ctx.meshes,
    points: [],
    runs: [],
    beams: beamOptions(view),
    doors: ctx.doors,
    roomLabels: false,
  };
}

/**
 * Deixa pronto (na memória e no disco) o modelo cortado de uma planta ou ampliação, para que a
 * primeira abertura da vista ou da folha seja imediata. Devolve false se já estava pronto ou se a
 * vista não tem modelo cortado.
 */
export function prewarmViewBase(view: ViewDef, full: ModelContext): boolean {
  if ((view.kind !== "planta" && view.kind !== "ampliacao") || !view.storey) return false;
  const input = baseInput(view, visibleContext(view, full));
  if (!input.elements.length || hasBase(input)) return false;
  cachedBuildPlan(input);
  return true;
}

export function viewDrawing(view: ViewDef, full: ModelContext): PlanDrawing | null {
  const d = rawViewDrawing(view, full);
  return applyCrop(view, d && { ...d, prims: withTextOffsets(d.prims, view.textOffsets) });
}

function rawViewDrawing(view: ViewDef, full: ModelContext): PlanDrawing | null {
  const ctx = visibleContext(view, full);
  if (view.kind === "fluxograma") {
    if (!view.flow) return null;
    const prims = flowPrims(view.flow, { legend: true });
    return { prims, bounds: boundsOf(prims), legend: [], scale: view.scale, storey: "", cutHeight: 0 };
  }
  const f = viewFilter(view, ctx.projectDisciplines);
  const show = (k: AnnotationKind) => annotationShown(k, ctx.visibility, view.hidden);
  const drafts = show("cotas") ? ctx.drafts : ctx.drafts.filter((x) => !isDimensionDraft(x));
  if (view.kind === "corte" && view.cut) {
    const d = buildSection({
      elements: ctx.elements,
      meshes: ctx.meshes,
      cs: ctx.cs,
      storeyLevels: ctx.storeyLevels,
      points: ctx.points,
      runs: ctx.runs,
      disciplines: f.show,
      cut: view.cut,
      scale: view.scale,
      name: view.name,
      labels: view.labels ?? DEFAULT_LABELS,
    });
    const notes = drafts.filter((x) => x.view === view.id).flatMap((x) => draftPrims(x, view.scale));
    let prims = [...applyGhost(applyHalftone(d.prims, f), ctx.ghost?.(view)), ...notes];
    if (show("eixos")) prims = [...prims, ...sectionGrids(visibleGrids(ctx.grids, { hidden: [ctx.visibility?.grids, view.hidden?.grids] }), view, prims)];
    return { ...d, prims, bounds: boundsOf(prims) };
  }
  if (view.kind === "isometrico" && view.iso && view.storey) {
    const d = buildIsometric({ cs: ctx.cs, storeyLevels: ctx.storeyLevels, storey: view.storey, points: ctx.points, runs: ctx.runs, iso: view.iso, scale: view.scale, name: view.name, labels: view.labels ?? DEFAULT_LABELS });
    const notes = drafts.filter((x) => x.view === view.id).flatMap((x) => draftPrims(x, view.scale));
    const prims = [...applyGhost(d.prims, ctx.ghost?.(view)), ...notes];
    return { ...d, prims, bounds: boundsOf(prims) };
  }
  if ((view.kind === "planta" || view.kind === "ampliacao") && view.storey) {
    // Fundo DWG no pavimento: ele é a referência e o modelo IFC não entra na planta.
    const noModel = underlayHidesModel(ctx.underlays, view.storey);
    const common = {
      cs: ctx.cs,
      storeyLevels: ctx.storeyLevels,
      storey: view.storey,
      cutHeight: view.cutHeight ?? 1.2,
      scale: view.scale,
      disciplines: f.show,
      labels: view.labels ?? DEFAULT_LABELS,
      spaces: noModel ? [] : ctx.spaces,
      range: planRangeOf(view, ctx.elements, ctx.storeyLevels),
    };
    // Modelo cortado (guardado enquanto o IFC não muda) e instalações, como no editor da planta.
    const base = cachedBuildPlan(baseInput(view, ctx));
    const mep = buildPlan({
      ...common,
      elements: [],
      meshes: new Map(),
      points: ctx.points,
      runs: ctx.runs,
      boxes: ctx.boxes,
      installSettings: ctx.installSettings,
      drafts,
      draftView: view.section === "trabalho" && view.kind === "planta" ? null : view.id,
      mepStyle: view.mepStyle,
      realSymbols: view.realSymbols,
      roomLabels: show("ambientes"),
      roomAreas: show("area-ambientes"),
      roomStyle: ctx.projectDisciplines.includes("arquitetura") ? "arquitetura" : "instalacoes",
      grids: show("eixos") ? visibleGrids(ctx.grids, { storey: view.storey, levels: ctx.storeyLevels, hidden: [ctx.visibility?.grids, view.hidden?.grids] }) : undefined,
      clearance: show("area-livre"),
      avoid: base.prims,
    });
    const d = mergePlanLayers(base, mep);
    let prims = applyGhost(applyHalftone(d.prims, f), ctx.ghost?.(view));
    if (ctx.underlays?.length) prims = [...underlayPrims(ctx.underlays, view.storey, view.scale), ...prims];
    if (ctx.basePoint && show("ponto-base")) prims = [...prims, ...baseMarker(ctx.basePoint, view.scale)];
    if (view.section === "documentacao" && view.workNotes)
      prims = [...prims, ...drafts.filter((x) => !x.view && sameFloor(ctx.storeyLevels, x.storey, view.storey)).flatMap((x) => draftPrims(x, view.scale))];
    if ((view.kind === "planta" || view.kind === "ampliacao") && show("cortes")) prims = [...prims, ...viewMarkers(ctx.views, view.storey, view.scale, { all: view.section !== "documentacao", same: (x, y) => sameFloor(ctx.storeyLevels, x, y), exclude: view.id })];
    if (view.kind === "ampliacao" && view.region) prims = clipPrims(prims, view.region);
    const bounds = view.kind === "ampliacao" && view.region ? { min: view.region.min, max: view.region.max } : boundsOf(prims);
    // Giro automático (maior eixo): calculado como no editor, sobre o modelo cortado do pavimento inteiro
    // (com o fundo DWG), não sobre o pedaço recortado; senão a ampliação na folha pode girar 90° a mais.
    const autoAngle = viewAngle("auto", [...underlayPrims(ctx.underlays ?? [], view.storey, view.scale), ...base.prims]);
    return { ...d, prims, bounds, legend: filterLegend(d.legend, f), autoAngle };
  }
  return null;
}

/** Eixos que cruzam o corte, da base ao topo do desenho. */
export function sectionGrids(grids: GridAxis[] | undefined, view: Pick<ViewDef, "cut" | "scale">, prims: import("./plan/drawing").Prim[]) {
  if (!grids?.length || !view.cut) return [];
  const b = boundsOf(prims);
  if (!b) return [];
  const { a, b: e } = view.cut;
  const L = Math.hypot(e[0] - a[0], e[1] - a[1]);
  const m = view.scale / 1000;
  return gridSectionPrims(grids, a, e, L, b.min[1] - 2 * m, b.max[1] + 4 * m, view.scale);
}

export function viewSubtitle(view: ViewDef): string {
  const s = `ESCALA 1:${view.scale}`;
  // Plantas (de piso, teto, geral) e ampliações: só a escala (sem a altura de corte).
  if (view.kind === "corte" && view.cut) return `${s} · profundidade ${view.cut.depth.toFixed(1).replace(".", ",")} m`;
  if (view.kind === "3d" && view.projection === "axonometrica") return `${s} · AXONOMÉTRICA`;
  if (view.kind === "3d" || view.kind === "fluxograma") return "SEM ESCALA";
  if (view.kind === "isometrico") return `${s} · ISOMÉTRICO · ${view.iso?.systems.join(", ").toUpperCase() ?? ""} · VISTA DE ${ISO_DIR_LABEL[view.iso?.dir ?? 0].toUpperCase()}`;
  return s;
}

export const viewTitle = (view: ViewDef) => view.name.toUpperCase();

// ---- Folhas ------------------------------------------------------------------------------

export interface SheetViewportDef {
  viewId: string;
  /** Centro na folha (mm); ausente = automático. */
  pos?: [number, number];
  /** Vistas 3D: largura da imagem (mm). */
  widthMm?: number;
}

export interface SheetDef {
  id: string;
  /** Número/nome da folha (ex.: "ELE-01"). */
  name: string;
  format: SheetFormat;
  titleBlockId: string | null;
  info: SheetInfo;
  viewports: SheetViewportDef[];
  /** Gestão da informação (ISO 19650): código, revisão, estado e histórico. */
  cde?: import("./cde").DocMeta;
  /** Campos e revisões do carimbo padronizado desta folha. */
  stamp?: import("./plan/titleLayout").SheetStamp;
  /** Marcas de dobra (NBR 16752) nas margens; padrão: sim. */
  folds?: boolean;
  /** Lado do nome e da escala embaixo das vistas; padrão: à esquerda. */
  caption?: import("./plan/sheet").CaptionAlign;
  /** Legenda e carimbo em coluna à direita (padrão) ou faixa no rodapé. */
  legend?: import("./plan/sheet").LegendPlacement;
  /** Faixa no rodapé: número de colunas da legenda (ausente: automático) e alinhamento. */
  legendCols?: number;
  legendAlign?: import("./plan/sheet").LegendAlign;
}

let sheetSeq = 0;
export const newSheetId = () => `folha-${Date.now().toString(36)}-${(sheetSeq++).toString(36)}`;
