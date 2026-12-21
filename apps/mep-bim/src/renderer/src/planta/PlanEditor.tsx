// Editor em planta 2D: mostra o pavimento cortado (IFC + pontos + trechos) e
// alimenta o mesmo modo de edição usado na vista 3D (locação e traçado), com
// encaixe em faces de parede e cota real de teto/piso obtida por raio no modelo.
import { getPrefs, usePrefs } from "../shell/prefs";
import { registerMouseView } from "../shell/useMouseCombos";
import { buttonOf, comboOf, dragOnElement, modsOf, navButtons, pickModeOf, sameMods, type PickMode } from "../../../core/mouseBindings";
import { parseLength } from "../../../core/lengthFormat";
import { moveText, withTextOffsets } from "../../../core/plan/textOffsets";
import { sameFloor } from "../../../core/floors";
import { findSnap, indexSnapGeometry, orthoPoint, orthoSnap, snapGeometry, snapNear, stepSnap, trackSnap, SNAP_LABEL, type SnapGeometry, type SnapIndex, type SnapMode } from "../../../core/osnap";
import { activeSnaps, useDrawAids } from "../desenho/drawAids";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { pullBoxes } from "../../../core/conduits";
import { setCursor } from "../coords/cursor";
import { DISCIPLINES } from "../../../core/disciplines";
import type { SurfaceHit } from "../../../core/placement";
import { buildPlan, boundsOf, type BeamOptions } from "../../../core/plan/build";
import { cachedBuildPlan } from "../../../core/plan/baseCache";
import { applyGhost, type Prim } from "../../../core/plan/drawing";
import type { P2 } from "../../../core/plan/section";
import { snapToWall, wallEdges, type WallSnap } from "../../../core/plan/snap";
import { underlayHidesModel, underlayPrims } from "../../../core/dxf/underlay";
import { baseMarker } from "../../../core/dxf/basePoint";
import { closestOnSegment, distance, freeEnds, runIdOfElement, runSegments, stretchRunEnd, type RunEnd } from "../../../core/runs";
import { spaceAt } from "../../../core/spaces";
import type { ElementInfo, Vec3 } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PlanRange } from "../../../core/plan/levels";
import { Icon } from "../shell/icons";
import type { DoorOverride } from "../../../core/plan/build";
import { segmentElementId } from "../../../core/runs";
import type { PointsStore } from "../locacao/usePointsStore";
import type { PointerContext, PreviewItem, Viewer } from "../viewer/Viewer";
import { displayTransform, transformPrims, transformSnapGeometry, turnsAngle, viewAngle } from "../../../core/plan/orient";
import { draftDistance, isDraftId, type DimRef, type DraftEntity } from "../../../core/draft";
import type { PlanTool } from "./planTool";
import { applyHalftone, viewFilter, viewMarkers, withCrop, type ViewDef } from "../../../core/views";
import { annotationShown, type AnnotationKind } from "../../../core/visibility";
import { dashPatternOf, dashPieces } from "../../../core/plan/dash";
import { sectionGrids } from "../../../core/viewDrawing";
import { visibleGrids } from "../../../core/grids";
import { buildIsometric } from "../../../core/plan/isometric";
import { buildSection, sectionFrame, toSection } from "../../../core/plan/elevation";
import { cropPrims, normalizeCrop } from "../../../core/plan/crop";
import { draftPrims, isDimensionDraft } from "../../../core/draft";
import type { Discipline } from "../../../core/types";

interface Props {
  viewer: Viewer;
  model: LoadedModel;
  store: PointsStore;
  storey: string;
  cutHeight: number;
  /** Faixa de visualização (plantas de pavimento). */
  range?: PlanRange;
  /** Ids ocultos nesta vista (visibilidade da vista e geral). */
  hidden?: Set<number>;
  /** Instalações em símbolos ou nas dimensões reais. */
  mepStyle?: "simbolica" | "real";
  realSymbols?: boolean;
  /** Elementos transparentes nesta vista. */
  ghost?: Set<number>;
  /** Ajustes das portas do projeto. */
  doors?: Record<string, DoorOverride>;
  selection: number[];
  elementById: Map<number, ElementInfo>;
  onPick: (id: number | null, mode: PickMode) => void;
  /** Clique com o botão direito sem arrastar (menu de contexto): elemento sob o cursor ou null. */
  onContext?: (id: number | null, clientX: number, clientY: number) => void;
  /** Janela de seleção: ids encontrados; additive = somar à seleção atual (Ctrl/Shift). */
  onPickMany?: (ids: number[], mode: PickMode) => void;
  /** Fundo preto: a planta é desenhada invertida (traço claro). */
  dark?: boolean;
  /** Muda a cada pedido de enquadramento vindo de fora (faixa de ferramentas). */
  fitSignal?: number;
  /** Ferramenta de desenho/modificação/vista ativa (substitui a seleção comum). */
  planTool?: PlanTool | null;
  /** Só o modelo IFC, sem o fundo DWG do pavimento (ao indicar o ponto base no modelo). */
  forceModel?: boolean;
  /** Vista aberta (null = planta de trabalho do pavimento). */
  viewDef?: ViewDef | null;
  /** Disciplinas do projeto (filtro das vistas de documentação). */
  projectDisciplines?: Discipline[];
  /** Vigas em projeção (piso/teto) e seus textos. */
  beams?: BeamOptions;
  /** Arrastar com o botão direito sobre um elemento: mover a seleção (deslocamento em planta, m). */
  onMoveBy?: (d: P2, copy?: boolean) => void;
  /** Botão direito na alça da ponta livre de um trecho: continuar o traçado a partir dela. */
  onContinueRun?: (runId: number, which: RunEnd) => void;
}

type ViewBox = { x: number; y: number; w: number; h: number };

const ALL = new Set(DISCIPLINES.map((d) => d.id));
const LABELS = { tags: true, circuits: true, power: true, sizes: true };
const CEILING_TYPES = new Set(["IFCSLAB", "IFCCOVERING", "IFCROOF", "IFCBEAM", "IFCPLATE"]);
const FLOOR_TYPES = new Set(["IFCSLAB", "IFCCOVERING", "IFCRAMP", "IFCSTAIRFLIGHT"]);
const SNAP_PX = 22;

/** Marcador do encaixe (formas como no CAD) com o nome, e linha de alinhamento no ortogonal. */
function snapMarkerSvg(kind: SnapMode, p: P2, ref: P2 | undefined, px: number): string {
  const [x, y0] = p;
  const y = -y0;
  const k = 6 * px;
  const st = `fill="none" stroke="#f59e0b" stroke-width="2" vector-effect="non-scaling-stroke"`;
  const n = (v: number) => v.toFixed(4);
  let m = "";
  switch (kind) {
    case "fim":
      m = `<rect x="${n(x - k)}" y="${n(y - k)}" width="${n(2 * k)}" height="${n(2 * k)}" ${st}/>`;
      break;
    case "meio":
      m = `<polygon points="${n(x - k)},${n(y + k)} ${n(x + k)},${n(y + k)} ${n(x)},${n(y - k)}" ${st}/>`;
      break;
    case "centro":
      m = `<circle cx="${n(x)}" cy="${n(y)}" r="${n(k)}" ${st}/>`;
      break;
    case "quadrante":
      m = `<polygon points="${n(x)},${n(y - k)} ${n(x + k)},${n(y)} ${n(x)},${n(y + k)} ${n(x - k)},${n(y)}" ${st}/>`;
      break;
    case "intersecao":
      m = `<path d="M${n(x - k)} ${n(y - k)} L${n(x + k)} ${n(y + k)} M${n(x - k)} ${n(y + k)} L${n(x + k)} ${n(y - k)}" ${st}/>`;
      break;
    case "perpendicular":
      m = `<path d="M${n(x - k)} ${n(y - k)} V${n(y + k)} H${n(x + k)} M${n(x - k)} ${n(y)} H${n(x)} V${n(y + k)}" ${st}/>`;
      break;
    case "tangente":
      m = `<circle cx="${n(x)}" cy="${n(y)}" r="${n(k * 0.8)}" ${st}/><path d="M${n(x - k * 1.3)} ${n(y - k * 0.8)} H${n(x + k * 1.3)}" ${st}/>`;
      break;
    case "proximo":
      m = `<path d="M${n(x - k)} ${n(y - k)} H${n(x + k)} L${n(x - k)} ${n(y + k)} H${n(x + k)} Z" ${st}/>`;
      break;
    case "insercao":
      m = `<rect x="${n(x - k)}" y="${n(y - k)}" width="${n(2 * k)}" height="${n(2 * k)}" ${st}/><path d="M${n(x - k)} ${n(y)} H${n(x + k)} M${n(x)} ${n(y - k)} V${n(y + k)}" ${st}/>`;
      break;
  }
  if (ref) {
    m += `<line x1="${n(ref[0])}" y1="${n(-ref[1])}" x2="${n(x)}" y2="${n(y)}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`;
    m += `<circle cx="${n(ref[0])}" cy="${n(-ref[1])}" r="${n(k * 0.5)}" ${st}/>`;
  }
  const fs = 11 * px;
  m += `<text x="${n(x + k * 1.6)}" y="${n(y + k * 2.6)}" font-size="${n(fs)}" font-family="Arial, sans-serif" fill="#b45309" stroke="#fff" stroke-width="3" paint-order="stroke" vector-effect="non-scaling-stroke">${SNAP_LABEL[kind]}${ref ? " (alinhado)" : ""}</text>`;
  return m;
}
const f3 = (v: number) => (Math.round(v * 1000) / 1000).toString();

/**
 * Primitivas em coordenadas de modelo (Y invertido para o SVG); traços em px. Linhas e contornos
 * sem preenchimento seguidos da mesma peça e do mesmo estilo saem num só <path> (plantas com
 * layout têm dezenas de milhares deles: o navegador desenha muito mais rápido assim).
 */
function primsToSvg(prims: Prim[], scale = 50): string {
  // Tracejados: padrão em mm de papel levado ao modelo pela escala da vista (m por mm).
  const mm = scale / 1000;
  const P = ([x, y]: P2) => `${f3(x)},${f3(-y)}`;
  const px = (w: number) => Math.max(0.6, w * 4).toFixed(2);
  const out: string[] = [];
  let runKey = "";
  let runD: string[] = [];
  const flush = () => {
    if (runD.length) out.push(`<path d="${runD.join("")}" fill="none" ${runKey}/>`);
    runD = [];
    runKey = "";
  };
  for (const p of prims) {
    const id = (p.id != null ? ` data-id="${p.id}"` : "") + (p.opacity != null ? ` opacity="${p.opacity}"` : "");
    const dash = "";
    // Tracejado e traço-ponto: pedaços cheios, começando e terminando em traço (padrão ajustado ao comprimento).
    const pattern = (p.t === "line" || p.t === "poly") && !(p.t === "poly" && p.weight <= 0) ? dashPatternOf(p) : null;
    // Pedaço de preenchimento recortado (sem contorno): traço da cor do preenchimento esconde as emendas.
    const stroke = p.t === "poly" && p.weight <= 0 && p.fill ? `stroke="${p.fill}" vector-effect="non-scaling-stroke"` : `stroke="${p.color}" vector-effect="non-scaling-stroke"`;
    if (pattern && p.t === "poly" && p.fill) {
      flush();
      out.push(`<polygon points="${p.pts.map(P).join(" ")}" fill="${p.fill}" stroke="none"${id}/>`);
    }
    const d =
      pattern && (p.t === "line" || p.t === "poly")
        ? dashPieces(
            p.t === "line" ? [p.a, p.b] : p.pts,
            p.t === "poly" && p.closed,
            pattern.map((v) => v * mm),
          )
            .map((q) => `M${q.map(P).join("L")}`)
            .join("")
        : p.t === "line"
          ? `M${P(p.a)}L${P(p.b)}`
          : p.t === "poly" && !p.fill && p.pts.length > 1
            ? `M${p.pts.map(P).join("L")}${p.closed ? "Z" : ""}`
            : null;
    if (d) {
      const key = `${stroke} stroke-width="${px((p as { weight?: number }).weight ?? 0)}"${dash}${id}`;
      if (key !== runKey) {
        flush();
        runKey = key;
      }
      runD.push(d);
      continue;
    }
    flush();
    if (p.t === "line") continue;
    if (p.t === "poly") {
      out.push(`<${p.closed ? "polygon" : "polyline"} points="${p.pts.map(P).join(" ")}" fill="${p.fill ?? "none"}" ${stroke} stroke-width="${px(p.weight)}"${dash}${id}/>`);
      continue;
    }
    if (p.t === "circle") {
      out.push(`<circle cx="${f3(p.c[0])}" cy="${f3(-p.c[1])}" r="${f3(p.r)}" fill="${p.fill ?? "none"}" ${stroke} stroke-width="${px(p.weight)}"${id}/>`);
      continue;
    }
    const rot = p.angle ? ` transform="rotate(${f3((-p.angle * 180) / Math.PI)} ${f3(p.p[0])} ${f3(-p.p[1])})"` : "";
    const t = p.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const tk = p.tk ? ` data-tk="${p.tk.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"` : "";
    out.push(`<text x="${f3(p.p[0])}" y="${f3(-p.p[1])}" font-size="${f3(p.height)}" text-anchor="${p.anchor}" dominant-baseline="central" fill="${p.color}" font-family="Arial, sans-serif"${rot}${id}${tk}>${t}</text>`);
  }
  flush();
  return out.join("");
}

/**
 * Desenhos-base recentes (modelo cortado), entre aberturas do editor: voltar a uma planta já
 * vista não recorta o IFC de novo. As dependências comparam por identidade, como no useMemo.
 */
const MESH_MAPS = new WeakMap<LoadedModel, Map<number, LoadedModel["meshes"][number]>>();
/** Malhas por id, uma vez por modelo (o editor é remontado ao trocar de vista). */
function meshMapOf(model: LoadedModel) {
  let m = MESH_MAPS.get(model);
  if (!m) MESH_MAPS.set(model, (m = new Map(model.meshes.map((x) => [x.expressID, x]))));
  return m;
}
type BaseDrawing = ReturnType<typeof buildPlan>;
const BASE_CACHE: { deps: unknown[]; value: BaseDrawing }[] = [];
const BASE_CACHE_SIZE = 12;
function useMemoCache(cache: { deps: unknown[]; value: BaseDrawing }[], fn: () => BaseDrawing, deps: unknown[]): BaseDrawing {
  return useMemo(() => {
    const i = cache.findIndex((c) => c.deps.length === deps.length && c.deps.every((d, k) => Object.is(d, deps[k])));
    if (i >= 0) {
      const [hit] = cache.splice(i, 1);
      cache.unshift(hit);
      return hit.value;
    }
    const value = fn();
    cache.unshift({ deps, value });
    if (cache.length > BASE_CACHE_SIZE) cache.length = BASE_CACHE_SIZE;
    return value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function PlanEditor({ viewer, model, store, storey, cutHeight, selection, elementById, onPick, onPickMany, dark, fitSignal, planTool, forceModel = false, viewDef = null, projectDisciplines = [], beams, range, hidden, mepStyle, realSymbols, ghost, doors, onMoveBy, onContinueRun, onContext }: Props) {
  const rightDown = useRef<{ x: number; y: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const cs = model.coordinates;
  const level = model.storeyLevels.find((s) => s.name === storey)?.level ?? 0;
  const meshes = useMemo(() => meshMapOf(model), [model]);
  // Visibilidade: elementos, pontos e trechos ocultos nesta vista ficam de fora do desenho.
  const H = hidden && hidden.size ? hidden : null;
  const elements = useMemo(() => (H ? model.elements.filter((e) => !H.has(e.expressID)) : model.elements), [model, H]);
  const points = useMemo(() => (H ? store.points.filter((p) => !H.has(p.id)) : store.points), [store.points, H]);
  const runs = useMemo(() => (H ? store.runs.filter((r) => !H.has(segmentElementId(r.id, 0))) : store.runs), [store.runs, H]);

  // Vista: trabalho (tudo) ou documentação (disciplinas do projeto + referências em meio-tom).
  const filter = useMemo(() => viewFilter(viewDef, projectDisciplines), [viewDef, projectDisciplines]);
  const isIso = viewDef?.kind === "isometrico" && !!viewDef.iso;
  // Cortes e isométricos: desenho fora da planta (sem locação nem ambientes).
  const isSection = (viewDef?.kind === "corte" && !!viewDef.cut) || isIso;
  const SCALE = viewDef?.scale ?? 50;
  const draftView = viewDef && !(viewDef.kind === "planta" && viewDef.section === "trabalho") ? viewDef.id : null;
  const labels = viewDef?.labels ?? LABELS;
  const disciplines = viewDef ? filter.show : ALL;

  // Base (modelo cortado) e instalações, em camadas separadas para não recortar o IFC a cada ponto.
  const baseFull = useMemoCache(BASE_CACHE, () => {
    if (isIso)
      return buildIsometric({ cs, storeyLevels: model.storeyLevels, storey: viewDef!.storey ?? storey, points, runs, iso: viewDef!.iso!, scale: SCALE, name: viewDef!.name, labels });
    if (isSection)
      return buildSection({
        elements,
        meshes,
        cs,
        storeyLevels: model.storeyLevels,
        points,
        runs,
        disciplines,
        cut: viewDef!.cut!,
        scale: SCALE,
        name: viewDef!.name,
        labels,
      });
    // Ambientes entram para o lado de abertura das portas (o texto dos ambientes é da outra camada).
    // Fundo DWG no pavimento: ele é a referência e o modelo IFC não entra na planta.
    const noModel = !forceModel && underlayHidesModel(store.underlays, storey);
    const d = cachedBuildPlan({ elements: noModel ? [] : elements, meshes, cs, storeyLevels: model.storeyLevels, storey, cutHeight, points: [], runs: [], scale: SCALE, disciplines, labels, beams, range, spaces: noModel ? [] : model.spaces, doors, roomLabels: false });
    // Fundo DWG/DXF do pavimento, por baixo do modelo (vale para o encaixe e as faces de parede).
    // Ao indicar o ponto base no modelo, só o modelo (o DWG pode estar longe e encolher a vista).
    const under = forceModel ? [] : underlayPrims(store.underlays, storey, SCALE);
    // Ponto base do projeto: só quando ligado na visibilidade (geral ou da vista).
    if (store.basePoint && !isSection && annotationShown("ponto-base", store.visibility, viewDef?.hidden)) under.push(...baseMarker(store.basePoint, SCALE));
    return under.length ? { ...d, prims: [...under, ...d.prims], bounds: boundsOf([...under, ...d.prims]) } : d;
  }, [isIso, viewDef?.storey, isIso ? viewDef?.name : null, model, elements, meshes, cs, storey, cutHeight, range?.type, range?.base, range?.below, range?.above, range?.cut, doors, isSection, isSection ? points : null, isSection ? runs : null, viewDef?.cut, viewDef?.iso, viewDef?.labels, SCALE, [...disciplines].sort().join(), beams?.mode, beams?.show, beams?.text, store.underlays, forceModel, store.basePoint, store.visibility, viewDef?.hidden]);
  // Indicações (eixos, cortes, nomes dos ambientes): visibilidade geral e da vista.
  const shows = (k: AnnotationKind) => annotationShown(k, store.visibility, viewDef?.hidden);
  const showGrids = shows("eixos");
  const showCuts = shows("cortes");
  const showRooms = shows("ambientes");
  const showRoomAreas = shows("area-ambientes");
  const showClearance = shows("area-livre");
  const showDims = shows("cotas");
  // Unidade de desenho (Configurações): o texto das cotas muda, então a lista é refeita.
  const prefs = usePrefs();
  const lengthUnit = prefs.unit;
  const drafts = useMemo(() => (showDims ? store.drafts.slice() : store.drafts.filter((d) => !isDimensionDraft(d))), [store.drafts, showDims, prefs.unit, prefs.dimDecimals]); // eslint-disable-line react-hooks/exhaustive-deps
  // Caixas de passagem: só mudam com os trechos e pontos (a troca de vista não as refaz).
  const boxes = useMemo(() => pullBoxes(runs, points, undefined, store.installSettings), [runs, points, store.installSettings]);
  const mepFull = useMemo(() => {
    if (isSection) {
      let prims = drafts.filter((d) => d.view === viewDef!.id).flatMap((d) => draftPrims(d, SCALE));
      if (showGrids) prims = [...prims, ...sectionGrids(visibleGrids(model.grids, { hidden: [store.visibility?.grids, viewDef?.hidden?.grids] }), { cut: viewDef!.cut, scale: SCALE }, baseFull.prims)];
      return { prims, bounds: null, legend: [], scale: SCALE, storey, cutHeight };
    }
    const d = buildPlan({
        elements: [],
        meshes: new Map(),
        cs,
        storeyLevels: model.storeyLevels,
        storey,
        cutHeight,
        points,
        runs,
        scale: SCALE,
        disciplines,
        labels,
        spaces: !forceModel && underlayHidesModel(store.underlays, storey) ? [] : model.spaces,
        boxes,
        installSettings: store.installSettings,
        drafts: drafts,
        draftView,
        range,
        mepStyle,
        realSymbols,
        roomLabels: showRooms,
        roomAreas: showRoomAreas,
        roomStyle: store.disciplines.includes("arquitetura") ? "arquitetura" : "instalacoes",
        avoid: baseFull.prims,
        grids: showGrids && !isIso ? visibleGrids(model.grids, { storey, levels: model.storeyLevels, hidden: [store.visibility?.grids, viewDef?.hidden?.grids] }) : undefined,
        clearance: showClearance,
      });
    let prims = d.prims;
    // Marcas de cortes e ampliações do pavimento (na de trabalho, todas; na de documentação, as de documentação).
    if (showCuts && (!viewDef || viewDef.kind === "planta" || viewDef.kind === "ampliacao"))
      prims = [...prims, ...viewMarkers(store.views, storey, SCALE, { all: viewDef?.section !== "documentacao", same: (x, y) => sameFloor(model.storeyLevels, x, y), exclude: viewDef?.id })];
    if (viewDef?.section === "documentacao" && viewDef.workNotes)
      prims = [...prims, ...drafts.filter((x) => !x.view && sameFloor(model.storeyLevels, x.storey, storey)).flatMap((x) => draftPrims(x, SCALE).map((q) => ({ ...q, id: undefined })))];
    return { ...d, prims };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxes, cs, model, storey, cutHeight, range?.type, range?.base, range?.below, range?.above, range?.cut, points, runs, drafts, store.views, isSection, viewDef, SCALE, disciplines, draftView, mepStyle, realSymbols, store.underlays, forceModel, showGrids, store.visibility, showCuts, showRooms, showRoomAreas, store.disciplines, showClearance, baseFull]);
  // Recorte da vista (retângulo ou poligonal): o editor mostra só o interior, como a folha.
  // Ampliação sem recorte editado: a região dela é o recorte (o editor mostra só o interior, como a folha).
  const crop = useMemo(() => {
    if (viewDef?.crop) return normalizeCrop(viewDef.crop);
    const r = viewDef?.kind === "ampliacao" ? viewDef.region : undefined;
    return r ? normalizeCrop([r.min, [r.max[0], r.min[1]], r.max, [r.min[0], r.max[1]]]) : null;
  }, [viewDef?.crop, viewDef?.kind, viewDef?.region]);
  // Textos arrastados nesta vista (mesma chave da folha).
  const textOffsets = viewDef?.textOffsets;
  const base = useMemo(() => {
    const prims = withTextOffsets(baseFull.prims, textOffsets);
    return { ...baseFull, prims: crop ? cropPrims(prims, crop) : prims };
  }, [baseFull, crop, textOffsets]);
  const mep = useMemo(() => {
    const prims = withTextOffsets(mepFull.prims, textOffsets);
    return { ...mepFull, prims: crop ? cropPrims(prims, crop) : prims };
  }, [mepFull, crop, textOffsets]);
  const layersRef = useRef({ base: base.prims, mep: mep.prims, ready: false });
  layersRef.current = { base: base.prims, mep: mep.prims, ready: base.prims.length + mep.prims.length > 0 };
  const shownRef = useRef({ base: [] as typeof base.prims, mep: [] as typeof base.prims, T: displayTransform([0, 0], 0) });
  const edges = useMemo(() => wallEdges(base.prims), [base]);
  // Exibição: desenho relativo a uma origem local (coordenadas de mapa, na casa dos milhões de
  // metros, perdem precisão no SVG) e girado conforme a vista. O modelo fica nas coordenadas do projeto.
  const T = useMemo(() => {
    const b = boundsOf(base.prims) ?? boundsOf(mep.prims);
    const o: P2 = b ? [Math.round((b.min[0] + b.max[0]) / 200) * 100, Math.round((b.min[1] + b.max[1]) / 200) * 100] : [0, 0];
    return displayTransform(o, isSection ? 0 : viewAngle(viewDef?.rotation, baseFull.prims) + turnsAngle(viewDef?.rotationTurns));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, isSection, viewDef?.rotation, viewDef?.rotationTurns]);
  const baseShown = useMemo(() => transformPrims(base.prims, T), [base, T]);
  const mepShown = useMemo(() => transformPrims(mep.prims, T), [mep, T]);
  const baseSvg = useMemo(() => primsToSvg(applyGhost(applyHalftone(baseShown, filter), ghost), SCALE), [baseShown, filter, ghost, SCALE]);
  const mepSvg = useMemo(() => primsToSvg(applyGhost(applyHalftone(mepShown, filter), ghost), SCALE), [mepShown, filter, ghost, SCALE]);
  shownRef.current = { base: baseShown, mep: mepShown, T };

  // ---- Vista (zoom e deslocamento) -----------------------------------------------------
  const [vb, setVb] = useState<ViewBox>({ x: 0, y: -10, w: 20, h: 10 });
  const fit = useCallback(() => {
    const el = host.current;
    const L = layersRef.current;
    const S = shownRef.current;
    const r = viewDef?.kind === "ampliacao" ? viewDef.region : undefined;
    const c = viewDef?.crop ? normalizeCrop(viewDef.crop) : null;
    const b = c
      ? boundsOf([{ t: "poly", pts: c.map((q) => S.T.to(q)), closed: true, weight: 0, layer: "", color: "" }])
      : r
      ? boundsOf([{ t: "poly", pts: [r.min, [r.max[0], r.min[1]], r.max, [r.min[0], r.max[1]]].map((q) => S.T.to(q as P2)), closed: true, weight: 0, layer: "", color: "" }])
      : boundsOf(S.base.length + S.mep.length ? [...S.base, ...S.mep] : transformPrims([...L.base, ...L.mep], S.T));
    if (!el || !b) return;
    const aspect = el.clientWidth / Math.max(el.clientHeight, 1);
    let w = (b.max[0] - b.min[0]) * 1.1 + 1;
    let h = (b.max[1] - b.min[1]) * 1.1 + 1;
    if (w / h < aspect) w = h * aspect;
    else h = w / aspect;
    const cx = (b.min[0] + b.max[0]) / 2;
    const cy = -(b.min[1] + b.max[1]) / 2;
    setVb({ x: cx - w / 2, y: cy - h / 2, w, h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewDef?.id, viewDef?.region, viewDef?.crop, storey, isSection, model, cutHeight, layersRef.current.ready, T.angle, T.origin[0], T.origin[1]]);
  /** Recorte editado com as alças: mantém o zoom (não reenquadra). */
  const keepViewRef = useRef(false);
  useEffect(() => {
    if (keepViewRef.current) {
      keepViewRef.current = false;
      return;
    }
    fit();
  }, [fit]);
  useEffect(() => {
    if (fitSignal) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  // O SVG encaixa o viewBox centralizado (preserveAspectRatio "meet"): quando a área muda de
  // tamanho (um painel abre), sobram faixas e a escala é a menor das duas.
  const pxScale = (r: { width: number; height: number }) => Math.min(r.width / vb.w, r.height / vb.h) || 1;
  /** Cursor em coordenadas da exibição (as do SVG, com Y para cima). */
  const toDisplay = (clientX: number, clientY: number): P2 => {
    const r = host.current!.getBoundingClientRect();
    const k = pxScale(r);
    const x = vb.x + vb.w / 2 + (clientX - r.left - r.width / 2) / k;
    const y = vb.y + vb.h / 2 + (clientY - r.top - r.height / 2) / k;
    return [x, -y];
  };
  /** Cursor em coordenadas do projeto. */
  const toModel = (clientX: number, clientY: number): P2 => T.from(toDisplay(clientX, clientY));
  const metersPerPx = () => 1 / pxScale(host.current?.getBoundingClientRect() ?? { width: 1, height: 1 });

  // ---- Conversões planta ⇄ cena ------------------------------------------------------------
  const planToWorld = useCallback((p: P2, y: number): Vec3 => cs.ifcToWorld([p[0], p[1], cs.worldToIfc([0, y, 0])[2]]), [cs]);
  const planDirToWorld = useCallback(
    (d: P2): Vec3 => {
      const a = planToWorld([0, 0], 0);
      const b = planToWorld(d, 0);
      return [b[0] - a[0], 0, b[2] - a[2]];
    },
    [planToWorld],
  );
  const toPlan = useCallback((v: Vec3): P2 => {
    const p = cs.worldToIfc(v);
    return [p[0], p[1]];
  }, [cs]);

  // ---- Corte: desenho no plano da vista ------------------------------------------------------
  /** Referencial do corte (u ao longo do corte, w para dentro da vista, v = cota). */
  const secFrame = useMemo(() => (viewDef?.kind === "corte" && viewDef.cut ? sectionFrame(cs, viewDef.cut) : null), [cs, viewDef?.kind, viewDef?.cut]);
  /** Profundidade (w) em que se desenha no corte: a do último objeto apontado (0 = plano de corte). */
  const secDepth = useRef(0);
  useEffect(() => {
    secDepth.current = 0;
  }, [secFrame]);
  /** Ponto da cena no desenho desta vista (planta ou corte). */
  const proj = useCallback(
    (v: Vec3): P2 => {
      if (!secFrame) return toPlan(v);
      const s = toSection(secFrame, v);
      return [s.u, s.v];
    },
    [secFrame, toPlan],
  );

  // ---- Modo de edição (o mesmo da vista 3D) --------------------------------------------------
  const [, force] = useState(0);
  useEffect(() => viewer.onPlacementChange(() => force((n) => n + 1)), [viewer]);
  const handler = viewer.getPlacementHandler();
  const [hover, setHover] = useState<{ previews: PreviewItem[]; snap: WallSnap | null } | null>(null);
  /** Zoom janela: primeiro canto (e o cursor) em coordenadas da planta; null = desligado. */
  const [zoomWin, setZoomWin] = useState<{ p0: P2 | null; cur: P2 | null } | null>(null);
  useEffect(() => {
    if (!zoomWin) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setZoomWin(null));
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [!!zoomWin]);
  const lastPointer = useRef<{ x: number; y: number; shift: boolean } | null>(null);

  /**
   * Corte: o cursor (u, cota) vira um ponto da cena na profundidade de desenho; pontos e trechos
   * sob o cursor fixam essa profundidade. Parede: a face visível no corte; teto/piso: a laje acima
   * ou abaixo do cursor, como na planta.
   */
  const probeSection = (p: P2, clientX: number, clientY: number, shift: boolean, surface: "parede" | "teto" | "piso"): { hit: SurfaceHit | null; ctx: PointerContext; snap: WallSnap | null } => {
    const f = secFrame!;
    const depth = viewDef?.cut?.depth ?? 10;
    const at = (u: number, v: number, w: number): Vec3 => [f.o[0] + f.U[0] * u + f.W[0] * w, v - f.zOffset, f.o[2] + f.U[2] * u + f.W[2] * w];
    const el = document.elementFromPoint(clientX, clientY)?.closest("[data-id]");
    const rawId = el ? Number(el.getAttribute("data-id")) : NaN;
    let objectId = Number.isFinite(rawId) && rawId < 0 ? rawId : null;
    const inView = (v: Vec3) => {
      const s = toSection(f, v);
      return s.w > -0.5 && s.w < depth && s.u > -0.5 && s.u < f.length + 0.5;
    };
    if (objectId == null) {
      const tol = SNAP_PX * 0.6 * metersPerPx();
      let best: { id: number; d: number } | null = null;
      for (const pt of store.points) {
        if (!inView(pt.position)) continue;
        const q = proj(pt.position);
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d <= tol && (!best || d < best.d)) best = { id: pt.id, d };
      }
      if (best) objectId = best.id;
    }
    let objectPoint: Vec3 | null = null;
    if (objectId != null) {
      const pt = store.points.find((x) => x.id === objectId);
      const runId = runIdOfElement(objectId);
      const run = runId != null ? store.runs.find((r) => r.id === runId) : undefined;
      if (pt) objectPoint = pt.position;
      else if (run) {
        let best: { d: number; v: Vec3 } | null = null;
        for (const sg of runSegments(run)) {
          const a = proj(sg.start);
          const b = proj(sg.end);
          const { t } = closestOnSegment([p[0], p[1], 0], [a[0], a[1], 0], [b[0], b[1], 0]);
          const v: Vec3 = sg.start.map((c, i) => c + (sg.end[i] - c) * t) as Vec3;
          const d = distance([p[0], p[1], 0], [...proj(v), 0]);
          if (!best || d < best.d) best = { d, v };
        }
        objectPoint = best?.v ?? null;
      }
    }
    if (objectPoint) secDepth.current = toSection(f, objectPoint).w;
    const w = secDepth.current;
    const cursor = at(p[0], p[1], w);
    const levels = model.storeyLevels.map((x) => x.level).sort((a, b) => a - b);
    const floorY = levels.filter((y) => y <= cursor[1] + 0.05).pop() ?? levels[0] ?? 0;
    const front = at(p[0], p[1], w - 50);
    const back = (n: Vec3) => n[0] * f.W[0] + n[2] * f.W[2] < -0.5;
    let hit: SurfaceHit | null = null;
    if (surface === "parede") hit = viewer.castRay(front, f.W, 50 + depth, (n) => back(n) && Math.abs(n[1]) < 0.3, true);
    else if (surface === "teto") {
      hit = viewer.castRay(cursor, [0, 1, 0], 15, (n, id) => n[1] < -0.7 && CEILING_TYPES.has(elementById.get(id)?.ifcType ?? ""), true);
      if (!hit) {
        const above = levels.find((y) => y > floorY + 0.5);
        hit = { point: [cursor[0], above ?? floorY + 3, cursor[2]], normal: [0, -1, 0] };
      }
    } else {
      hit = viewer.castRay(cursor, [0, -1, 0], 3, (n, id) => n[1] > 0.7 && FLOOR_TYPES.has(elementById.get(id)?.ifcType ?? ""), true) ?? { point: [cursor[0], floorY, cursor[2]], normal: [0, 1, 0] };
    }
    hit ??= { point: cursor, normal: [-f.W[0], 0, -f.W[2]] };
    hit = { ...hit, floorLevel: floorY };
    return { hit, snap: null, ctx: { ray: { origin: front, direction: f.W }, shift, objectId, objectPoint, cursor, pxSize: metersPerPx() } };
  };

  /** Traduz o cursor na planta para a superfície e o contexto esperados pelo modo de edição. */
  const probe = useCallback(
    (clientX: number, clientY: number, shift: boolean): { hit: SurfaceHit | null; ctx: PointerContext; snap: WallSnap | null } => {
      const p = toModel(clientX, clientY);
      const h = viewer.getPlacementHandler();
      const surface = h?.surface?.() ?? "teto";
      if (secFrame) return probeSection(p, clientX, clientY, shift, surface);
      const el = document.elementFromPoint(clientX, clientY)?.closest("[data-id]");
      const rawId = el ? Number(el.getAttribute("data-id")) : NaN;
      let objectId = Number.isFinite(rawId) && rawId < 0 ? rawId : null;
      if (objectId == null) {
        // Tolerância: ponto locado do pavimento mais próximo, a poucos pixels do cursor.
        const tol = SNAP_PX * 0.6 * metersPerPx();
        let best: { id: number; d: number } | null = null;
        for (const pt of store.points) {
          if (!sameFloor(model.storeyLevels, pt.storey, storey)) continue;
          const q = toPlan(pt.position);
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (d <= tol && (!best || d < best.d)) best = { id: pt.id, d };
        }
        if (best) objectId = best.id;
      }
      let objectPoint: Vec3 | null = null;
      let cursor: Vec3 | null = null;
      if (objectId != null) {
        const pt = store.points.find((x) => x.id === objectId);
        const runId = runIdOfElement(objectId);
        const run = runId != null ? store.runs.find((r) => r.id === runId) : undefined;
        if (pt) {
          objectPoint = pt.position;
          cursor = planToWorld(p, pt.position[1]);
        }
        else if (run) {
          // Ponto do trecho mais próximo do cursor (na projeção em planta).
          let best: { d: number; v: Vec3 } | null = null;
          for (const sg of runSegments(run)) {
            const a = toPlan(sg.start);
            const b = toPlan(sg.end);
            const { t } = closestOnSegment([p[0], p[1], 0], [a[0], a[1], 0], [b[0], b[1], 0]);
            const v: Vec3 = sg.start.map((c, i) => c + (sg.end[i] - c) * t) as Vec3;
            const d = distance([p[0], p[1], 0], [...toPlan(v), 0]);
            if (!best || d < best.d) best = { d, v };
          }
          objectPoint = best?.v ?? null;
        }
      }
      const origin = planToWorld(p, level + 1);
      let hit: SurfaceHit | null = null;
      let snap: WallSnap | null = null;
      if (surface === "parede") {
        snap = snapToWall(p, edges, SNAP_PX * metersPerPx());
        if (snap) hit = { point: planToWorld(snap.point, level + 1), normal: planDirToWorld(snap.normal) };
      } else if (surface === "teto") {
        hit = viewer.castRay(origin, [0, 1, 0], 15, (n, id) => n[1] < -0.7 && CEILING_TYPES.has(elementById.get(id)?.ifcType ?? ""), true);
        if (!hit) {
          const room = spaceAt(model.spaces, toPlan, [origin[0], level + 0.5, origin[2]], 1);
          // Sem laje nem ambiente (projeto sobre DWG): o teto é o piso do pavimento de cima.
          const above = model.storeyLevels.map((x) => x.level).filter((y) => y > level + 0.5).sort((x, y) => x - y)[0];
          hit = { point: planToWorld(p, room ? room.topY : (above ?? level + 3)), normal: [0, -1, 0] };
        }
      } else {
        hit = viewer.castRay(origin, [0, -1, 0], 3, (n, id) => n[1] > 0.7 && FLOOR_TYPES.has(elementById.get(id)?.ifcType ?? ""), true) ?? {
          point: planToWorld(p, level),
          normal: [0, 1, 0],
        };
      }
      // A planta é de um pavimento: o ponto entra nele (o teto achado pode estar no nível do pavimento de cima).
      if (hit) hit = { ...hit, floorLevel: level };
      const top = planToWorld(p, level + 100);
      return { hit, snap, ctx: { ray: { origin: top, direction: [0, -1, 0] }, shift, objectId, objectPoint, cursor, pxSize: metersPerPx() } };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewer, store.points, store.runs, edges, level, vb, elementById, model.spaces, planToWorld, planDirToWorld, toPlan, storey, secFrame, proj],
  );

  const updateHover = useCallback(() => {
    const h = viewer.getPlacementHandler();
    const lp = lastPointer.current;
    if (!h || !lp) {
      setHover(null);
      return;
    }
    const { hit, ctx, snap } = probe(lp.x, lp.y, lp.shift);
    setHover({ previews: h.hover(hit, ctx), snap });
  }, [viewer, probe]);

  // Mudanças de configuração no painel (altura, componente…) atualizam a pré-visualização.
  useEffect(() => {
    updateHover();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handler, store.points, store.runs]);
  useEffect(() => viewer.onPlacementChange(() => requestAnimationFrame(updateHover)), [viewer, updateHover]);

  // ---- Ferramentas de desenho: encaixe, seleção e pré-visualização ---------------------------------
  const toolRef = useRef(planTool);
  toolRef.current = planTool;
  const storeRef = useRef(store);
  storeRef.current = store;
  const storeyDrafts = useMemo(
    () => drafts.filter((d) => (d.view ?? null) === draftView && (isSection || sameFloor(model.storeyLevels, d.storey, storey))),
    [drafts, storey, draftView, isSection],
  );
  /** Extensão em planta de cada elemento (para a seleção por janela). */
  const idBounds = useMemo(() => {
    const m = new Map<number, [number, number, number, number]>();
    const grow = (id: number, x: number, y: number) => {
      const b = m.get(id);
      if (!b) m.set(id, [x, y, x, y]);
      else {
        b[0] = Math.min(b[0], x);
        b[1] = Math.min(b[1], y);
        b[2] = Math.max(b[2], x);
        b[3] = Math.max(b[3], y);
      }
    };
    for (const p of [...baseShown, ...mepShown]) {
      if (p.id == null) continue;
      if (p.t === "line") (grow(p.id, ...p.a), grow(p.id, ...p.b));
      else if (p.t === "poly") p.pts.forEach((q) => grow(p.id!, ...q));
      else if (p.t === "circle") (grow(p.id, p.c[0] - p.r, p.c[1] - p.r), grow(p.id, p.c[0] + p.r, p.c[1] + p.r));
      else (grow(p.id, p.p[0] - p.height, p.p[1] - p.height / 2), grow(p.id, p.p[0] + p.height, p.p[1] + p.height / 2));
    }
    return m;
  }, [baseShown, mepShown]);

  /** `guides`: guias de rastreamento (na tela: origem → ponto); `tip`: distância e ângulo. */
  type Resolved = { p: P2; snapped: boolean; kind?: SnapMode; ref?: P2; guides?: [P2, P2][]; tip?: string };
  const [toolCursor, setToolCursor] = useState<Resolved | null>(null);
  /** Distância digitada (m) a partir do ponto anterior do comando; a direção vem do cursor. */
  const [lenInput, setLenInput] = useState<string | null>(null);
  const lenInputRef = useRef(lenInput);
  lenInputRef.current = lenInput;
  /** Ponto final pela distância digitada: do ponto anterior na direção do cursor (encaixe e ortogonal valem). */
  const typedPoint = (txt: string | null): P2 | null => {
    const anchor = planTool?.anchor;
    const d = txt != null ? parseLength(txt) : NaN; // na unidade de desenho (Configurações)
    if (!anchor || !toolCursor || !(d > 0)) return null;
    const v: P2 = [toolCursor.p[0] - anchor[0], toolCursor.p[1] - anchor[1]];
    const n = Math.hypot(v[0], v[1]);
    const u: P2 = n > 1e-9 ? [v[0] / n, v[1] / n] : [1, 0];
    return [anchor[0] + u[0] * d, anchor[1] + u[1] * d];
  };
  const [boxRect, setBoxRect] = useState<{ a: P2; b: P2 } | null>(null);

  // ---- Encaixe a objetos e ortogonal (barra de status: ORTO / Encaixe) -----------------------
  const aids = useDrawAids();
  const aidsRef = useRef(aids);
  aidsRef.current = aids;
  const snapGeom = useMemo(
    () =>
      snapGeometry(
        [...base.prims, ...mep.prims],
        storeyDrafts,
        isSection ? [] : store.points.filter((pt) => sameFloor(model.storeyLevels, pt.storey, storey)).map((pt) => toPlan(pt.position)),
        // Os desenhos entram pela entidade (arcos e círculos exatos), não pelas linhas geradas.
        (q) => q.id != null && isDraftId(q.id),
      ),
    [base, mep, storeyDrafts, store.points, storey, toPlan, isSection],
  );
  const snapShown = useMemo(() => transformSnapGeometry(snapGeom, T), [snapGeom, T]);
  // Índice espacial do encaixe: montado na primeira consulta (e de novo quando a geometria muda).
  const snapIndexRef = useRef<{ g: SnapGeometry; idx: SnapIndex } | null>(null);
  const snapAround = (at: P2[], tol: number): SnapGeometry => {
    if (snapIndexRef.current?.g !== snapShown) snapIndexRef.current = { g: snapShown, idx: indexSnapGeometry(snapShown, 1) };
    return snapNear(snapIndexRef.current.idx, at, tol * 1.01);
  };
  // Rastreamento de objeto: pontos adquiridos parando o cursor sobre um encaixe (coordenadas do projeto).
  const [tracked, setTracked] = useState<P2[]>([]);
  const trackedRef = useRef(tracked);
  trackedRef.current = tracked;
  const hoverSnap = useRef<{ p: P2; timer: number } | null>(null);
  const watchAcquire = (r: Resolved) => {
    const h = hoverSnap.current;
    const same = h && r.snapped && r.kind !== "proximo" && Math.hypot(h.p[0] - r.p[0], h.p[1] - r.p[1]) < 1e-9;
    if (same) return;
    if (h) window.clearTimeout(h.timer);
    hoverSnap.current = null;
    if (!aidsRef.current.track || !r.snapped || r.kind === "proximo") return;
    const p = r.p;
    hoverSnap.current = {
      p,
      timer: window.setTimeout(() => {
        // Parar ~0,5 s sobre o ponto adquire (ou solta, se já estava adquirido); no máximo 7.
        setTracked((ts) => {
          const i = ts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9);
          return i >= 0 ? ts.filter((_, k) => k !== i) : [...ts, p].slice(-7);
        });
      }, 500),
    };
  };
  useEffect(() => {
    if (!planTool) setTracked([]);
  }, [planTool]);
  /** Ponto com encaixe, ortogonal, rastreamento e passo; `anchor` é o ponto anterior do comando. */
  const resolveWith = (clientX: number, clientY: number, anchorModel: P2 | null | undefined, shift: boolean): Resolved => {
    // Encaixe e ortogonal nos eixos da tela (a planta pode estar girada); o resultado volta ao projeto.
    const p = toDisplay(clientX, clientY);
    const anchor = anchorModel ? T.to(anchorModel) : anchorModel;
    const a = aidsRef.current;
    const modes = activeSnaps(a);
    const tol = SNAP_PX * 0.6 * metersPerPx();
    const step = a.stepOn ? a.step / 1000 : 0;
    const tipOf = (q: P2) => {
      if (!anchor) return undefined;
      const d = Math.hypot(q[0] - anchor[0], q[1] - anchor[1]);
      if (d < 1e-9) return undefined;
      const ang = ((Math.atan2(q[1] - anchor[1], q[0] - anchor[0]) * 180) / Math.PI + 360) % 360;
      return `${(d * 1000).toFixed(d * 1000 < 100 ? 1 : 0).replace(".", ",")} mm < ${(Math.round(ang * 10) / 10).toString().replace(".", ",")}°`;
    };
    // Shift inverte o ortogonal enquanto está pressionado.
    if (anchor && a.ortho !== shift) {
      const r = orthoSnap(p, anchor, snapAround([p, orthoPoint(p, anchor).p], tol), modes, tol);
      if (!r.snap && step) {
        const v: P2 = [r.p[0] - anchor[0], r.p[1] - anchor[1]];
        const n = Math.hypot(v[0], v[1]);
        const q = n > 1e-12 ? stepSnap(r.p, anchor, step, [v[0] / n, v[1] / n]) : r.p;
        return { p: T.from(q), snapped: false, tip: tipOf(q) };
      }
      return { p: T.from(r.p), snapped: !!r.snap, kind: r.snap?.kind, ref: r.snap && (r.snap.p[0] !== r.p[0] || r.snap.p[1] !== r.p[1]) ? T.from(r.snap.p) : undefined, tip: tipOf(r.p) };
    }
    // O encaixe a objetos tem prioridade (menos o "ao longo", que fica atrás das guias).
    const sn = findSnap(p, snapAround([p], tol), modes, tol, anchor ?? undefined);
    if (sn && sn.kind !== "proximo") return { p: T.from(sn.p), snapped: true, kind: sn.kind, tip: tipOf(sn.p) };
    const pts = a.track ? trackedRef.current.map((q) => T.to(q)) : [];
    if ((a.polar && anchor) || pts.length) {
      const tr = trackSnap(p, { anchor, polarDeg: a.polar ? a.polarAngle : null, points: pts, tol, step });
      if (tr) return { p: T.from(tr.p), snapped: false, guides: tr.lines.map((l) => [l.o, tr.p] as [P2, P2]), tip: tipOf(tr.p) };
    }
    if (sn) return { p: T.from(sn.p), snapped: true, kind: sn.kind, tip: tipOf(sn.p) };
    if (anchor && step) {
      const q = stepSnap(p, anchor, step);
      return { p: T.from(q), snapped: false, tip: tipOf(q) };
    }
    return { p: T.from(p), snapped: false, tip: a.stepOn || a.polar ? tipOf(p) : undefined };
  };
  const resolvePoint = (clientX: number, clientY: number, shift: boolean): Resolved => {
    const t = toolRef.current;
    if (!t?.snap) return { p: toModel(clientX, clientY), snapped: false };
    const r = resolveWith(clientX, clientY, t.anchor, shift);
    watchAcquire(r);
    return r;
  };

  /** Ponto do cursor com encaixe (para o arraste de mover, fora dos comandos). */
  const resolvePointSelect = (clientX: number, clientY: number, anchor?: P2, shift = false): P2 => resolveWith(clientX, clientY, anchor, shift).p;

  const hitAt = (clientX: number, clientY: number, p: P2): number | null => {
    const el = document.elementFromPoint(clientX, clientY)?.closest("[data-id]");
    const raw = el ? Number(el.getAttribute("data-id")) : NaN;
    if (Number.isFinite(raw)) return raw;
    const tol = SNAP_PX * 0.4 * metersPerPx();
    let best: { id: number; d: number } | null = null;
    for (const d of storeyDrafts) {
      const k = draftDistance(d, p, SCALE);
      if (k <= tol && (!best || k < best.d)) best = { id: d.id, d: k };
    }
    for (const pt of store.points) {
      if (!sameFloor(model.storeyLevels, pt.storey, storey) || isSection) continue;
      const q = toPlan(pt.position);
      const k = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (k <= tol * 1.5 && (!best || k < best.d)) best = { id: pt.id, d: k };
    }
    // Trechos (linhas finas): tolerância em volta do eixo, para não exigir o pixel exato.
    const segD = (a: P2, b: P2) => {
      const { t } = closestOnSegment([p[0], p[1], 0], [a[0], a[1], 0], [b[0], b[1], 0]);
      return Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]);
    };
    for (const q of mep.prims) {
      if (q.id == null || q.id > -1000000) continue;
      let k = Infinity;
      if (q.t === "line") k = segD(q.a, q.b);
      else if (q.t === "poly") for (let i = 0; i + 1 < q.pts.length; i++) k = Math.min(k, segD(q.pts[i], q.pts[i + 1]));
      if (k <= tol && (!best || k < best.d)) best = { id: q.id, d: k };
    }
    return best?.id ?? null;
  };
  /** Todos os elementos sob o cursor, de cima para baixo (Tab alterna entre eles). */
  const hitsAt = (clientX: number, clientY: number): number[] => {
    const out: number[] = [];
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      const raw = Number(el.closest("[data-id]")?.getAttribute("data-id"));
      if (Number.isFinite(raw) && !out.includes(raw)) out.push(raw);
    }
    const near = hitAt(clientX, clientY, toModel(clientX, clientY));
    if (near != null && !out.includes(near)) out.push(near);
    return out;
  };
  // Mouse + teclado (Configurações › Mouse): o que há sob o cursor e enquadrar.
  const mouseViewRef = useRef({ hitAt, hitsAt, toModel, fit });
  mouseViewRef.current = { hitAt, hitsAt, toModel, fit };
  useEffect(() => {
    if (!host.current) return;
    const r = mouseViewRef;
    return registerMouseView(host.current, {
      pickAt: (x, y) => r.current.hitAt(x, y, r.current.toModel(x, y)),
      pickAll: (x, y) => r.current.hitsAt(x, y),
      fit: () => r.current.fit(),
    });
  }, []);

  const edgeAt = (p: P2): [P2, P2] | null => {
    const tol = SNAP_PX * 0.5 * metersPerPx();
    let best: { e: [P2, P2]; d: number } | null = null;
    for (const e of edges) {
      const { t } = closestOnSegment([p[0], p[1], 0], [e.a[0], e.a[1], 0], [e.b[0], e.b[1], 0]);
      const q: P2 = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d <= tol && (!best || d < best.d)) best = { e: [e.a, e.b], d };
    }
    return best?.e ?? null;
  };

  /** Segmento desenhado (geometria de encaixe) mais próximo do clique. */
  const segAt = (p: P2): [P2, P2] | null => {
    const tol = SNAP_PX * 0.5 * metersPerPx();
    let best: { e: [P2, P2]; d: number } | null = null;
    for (const e of snapGeom.segs) {
      const { t } = closestOnSegment([p[0], p[1], 0], [e[0][0], e[0][1], 0], [e[1][0], e[1][1], 0]);
      const d = Math.hypot(e[0][0] + (e[1][0] - e[0][0]) * t - p[0], e[0][1] + (e[1][1] - e[0][1]) * t - p[1]);
      if (d <= tol && (!best || d < best.d)) best = { e, d };
    }
    return best?.e ?? null;
  };

  const idsInBox = (a: P2, b: P2, crossing: boolean): number[] => {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    const out: number[] = [];
    for (const [id, bb] of idBounds) {
      const inside = bb[0] >= x0 && bb[2] <= x1 && bb[1] >= y0 && bb[3] <= y1;
      const touches = bb[0] <= x1 && bb[2] >= x0 && bb[1] <= y1 && bb[3] >= y0;
      if (crossing ? touches : inside) out.push(id);
    }
    return out;
  };

  // Enter conclui, Esc cancela (fora de campos de texto).
  useEffect(() => {
    if (!planTool) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") return (e.preventDefault(), e.shiftKey ? storeRef.current.redo() : storeRef.current.undo());
      if (mod && e.key.toLowerCase() === "y") return (e.preventDefault(), storeRef.current.redo());
      // Número com um ponto anterior no comando: abre o campo de distância (a direção vem do cursor).
      if (!mod && !e.altKey && lenInputRef.current == null && toolRef.current?.anchor && !toolRef.current.textInput && /^[0-9.,]$/.test(e.key)) {
        e.preventDefault();
        return setLenInput(e.key);
      }
      // Esc é tratado pelo app (encerra o comando e volta a Selecionar).
      if (e.key === "Enter") (e.preventDefault(), toolRef.current?.finish());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [!!planTool]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // ---- Ponteiro ---------------------------------------------------------------------------------
  const drag = useRef<{ x: number; y: number; vb: ViewBox; moved: boolean; box: boolean; start: P2 } | null>(null);
  const raf = useRef(0);
  const textDragRef = useRef<{ tk: string; el: SVGTextElement; orig: string; x: number; y: number; a: P2; moved: boolean } | null>(null);
  // Selecionar (sem comando): clique seleciona, arrastar desenha a janela de seleção.
  // Botão do meio (ou, durante comandos de desenho/locação, o esquerdo) arrasta a vista.
  const selectMode = !planTool && !handler;
  // Botão direito sobre um elemento (em Selecionar): arrasta a seleção para movê-la.
  const [moveDrag, setMoveDrag] = useState<{ a: P2; b: P2 } | null>(null);
  const moveDragRef = useRef<{ a: P2; copy: boolean; mask: number } | null>(null);
  // Botão esquerdo sobre um elemento: pressionar e arrastar move (depois de alguns pixels); soltar sem
  // arrastar é o clique de seleção.
  const pressRef = useRef<{ id: number; x: number; y: number; a: P2; mode: PickMode; copy: boolean } | null>(null);
  // O ortogonal, o passo (PASSO/F9) e o polar já vêm do encaixe; aqui só arredonda a 0,1 mm.
  const moveDelta = (a: P2, b: P2): P2 => [Math.round((b[0] - a[0]) * 1e4) / 1e4, Math.round((b[1] - a[1]) * 1e4) / 1e4];
  // ---- Alças de cotas e linhas selecionadas (arrastar a ponta ou a linha de cota) ------------------
  type GripKey = "a" | "b" | "at";
  const gripDraft = useMemo(() => {
    if (selection.length !== 1) return null;
    const d = storeyDrafts.find((x) => x.id === selection[0]);
    return d && (d.kind === "cota" || d.kind === "linha" || d.kind === "tag" || d.kind === "tag-prumada") ? d : null;
  }, [selection, storeyDrafts]);
  const grips = useMemo((): { key: GripKey; p: P2 }[] => {
    if (!gripDraft) return [];
    if (gripDraft.kind === "linha") return [{ key: "a", p: gripDraft.a }, { key: "b", p: gripDraft.b }];
    if (gripDraft.kind === "cota") return [{ key: "a", p: gripDraft.a }, { key: "b", p: gripDraft.b }, { key: "at", p: gripDraft.at }];
    // TAG: a alça move o texto; a chamada se refaz pela nova posição.
    if (gripDraft.kind === "tag" || gripDraft.kind === "tag-prumada") return [{ key: "at", p: gripDraft.at }];
    return [];
  }, [gripDraft]);
  const gripRef = useRef<{ key: GripKey } | null>(null);
  const [gripDrag, setGripDrag] = useState<{ key: GripKey; p: P2 } | null>(null);
  const gripAt = (clientX: number, clientY: number): GripKey | null => {
    const q = toDisplay(clientX, clientY);
    const tol = 8 * metersPerPx();
    for (const g of grips) {
      const s = T.to(g.p);
      if (Math.hypot(s[0] - q[0], s[1] - q[1]) <= tol) return g.key;
    }
    return null;
  };
  /** Cota/linha com a alça `key` levada a `p` (pontas de cota prendem-se ao ponto locado debaixo). */
  const withGrip = (d: NonNullable<typeof gripDraft>, key: GripKey, p: P2): DraftEntity => {
    if (d.kind === "linha") return key === "a" ? { ...d, a: p } : { ...d, b: p };
    if (d.kind === "tag" || d.kind === "tag-prumada") return { ...d, at: p };
    if (key === "at") return { ...d, at: p };
    let ref: DimRef | null = null;
    if (!isSection) {
      let best = 0.3;
      for (const pt of store.points) {
        if (!sameFloor(model.storeyLevels, pt.storey, storey)) continue;
        const c = toPlan(pt.position);
        const k = Math.hypot(c[0] - p[0], c[1] - p[1]);
        if (k < best) (best = k), (ref = { point: pt.id, off: [p[0] - c[0], p[1] - c[1]] });
      }
    }
    const refs: [DimRef | null, DimRef | null] = [...(d.refs ?? [null, null])] as [DimRef | null, DimRef | null];
    refs[key === "a" ? 0 : 1] = ref;
    return { ...d, [key]: p, refs: refs[0] || refs[1] ? refs : undefined };
  };

  // ---- Pontas livres do trecho selecionado: arrastar estica/encurta; botão direito continua ----
  const gripRun = useMemo(() => {
    if (!selection.length || gripDraft || isSection) return null;
    const ids = selection.map(runIdOfElement);
    if (ids.some((x) => x == null) || new Set(ids).size !== 1) return null;
    return store.runs.find((r) => r.id === ids[0]) ?? null;
  }, [selection, gripDraft, isSection, store.runs]);
  const runGrips = useMemo((): { which: RunEnd; p: P2; prev: P2 }[] => {
    if (!gripRun) return [];
    const vs = gripRun.vertices;
    return freeEnds(gripRun, store.runs, store.points)
      .map((which) => {
        const e = which === "start" ? vs[0] : vs[vs.length - 1];
        const prev = which === "start" ? vs[1] : vs[vs.length - 2];
        return { which, p: toPlan(e), prev: toPlan(prev) };
      })
      // Ponta de segmento vertical não tem como esticar em planta.
      .filter((g) => Math.hypot(g.p[0] - g.prev[0], g.p[1] - g.prev[1]) > 1e-3);
  }, [gripRun, store.runs, store.points, toPlan]);
  const runGripRef = useRef<{ which: RunEnd } | null>(null);
  const [runGripDrag, setRunGripDrag] = useState<{ which: RunEnd; frac: number } | null>(null);
  const runGripAt = (clientX: number, clientY: number): RunEnd | null => {
    const q = toDisplay(clientX, clientY);
    const tol = 8 * metersPerPx();
    for (const g of runGrips) {
      const s = T.to(g.p);
      if (Math.hypot(s[0] - q[0], s[1] - q[1]) <= tol) return g.which;
    }
    return null;
  };
  /** Fração do comprimento do último segmento até a projeção de `p` na direção dele. */
  const gripFrac = (which: RunEnd, p: P2): number => {
    const g = runGrips.find((x) => x.which === which)!;
    const u: P2 = [g.p[0] - g.prev[0], g.p[1] - g.prev[1]];
    return ((p[0] - g.prev[0]) * u[0] + (p[1] - g.prev[1]) * u[1]) / (u[0] * u[0] + u[1] * u[1]);
  };
  const skipContext = useRef(false);

  // ---- Recorte da vista: clicar na linha abre os vértices (arrastar muda a área) ---------------
  const [cropEdit, setCropEdit] = useState(false);
  useEffect(() => setCropEdit(false), [viewDef?.id]);
  useEffect(() => {
    if (!cropEdit) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setCropEdit(false));
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [cropEdit]);
  /** Vértice (v) ou meio de aresta (e) sendo arrastado; `start`: ponto do clique (modelo). */
  const cropRef = useRef<{ kind: "v" | "e"; i: number; start: P2 } | null>(null);
  const [cropDrag, setCropDrag] = useState<P2[] | null>(null);
  const cropShown = cropDrag ?? crop;
  const cropMid = (c: P2[], i: number): P2 => {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const cropGripAt = (clientX: number, clientY: number): { kind: "v" | "e"; i: number } | null => {
    if (!crop) return null;
    const q = toDisplay(clientX, clientY);
    const tol = 8 * metersPerPx();
    const near = (p: P2) => {
      const s = T.to(p);
      return Math.hypot(s[0] - q[0], s[1] - q[1]) <= tol;
    };
    for (let i = 0; i < crop.length; i++) if (near(crop[i])) return { kind: "v", i };
    for (let i = 0; i < crop.length; i++) if (near(cropMid(crop, i))) return { kind: "e", i };
    return null;
  };
  const nearCropEdge = (clientX: number, clientY: number): boolean => {
    if (!crop) return false;
    const q = toDisplay(clientX, clientY);
    const tol = 6 * metersPerPx();
    return crop.some((p, i) => {
      const a = T.to(p);
      const b = T.to(crop[(i + 1) % crop.length]);
      const d: P2 = [b[0] - a[0], b[1] - a[1]];
      const L2 = d[0] * d[0] + d[1] * d[1] || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / L2));
      return Math.hypot(a[0] + d[0] * t - q[0], a[1] + d[1] * t - q[1]) <= tol;
    });
  };
  /** Recorte com o vértice levado a `p`, ou com a aresta deslocada (na perpendicular) até `p`. */
  const movedCrop = (ref: { kind: "v" | "e"; i: number; start: P2 }, p: P2, free = false): P2[] => {
    const c = crop!.map((v): P2 => [v[0], v[1]]);
    if (ref.kind === "v") {
      // Recorte retangular: o canto oposto fica e o retângulo se mantém (Ctrl: vértice livre).
      const unit = (a: P2, b: P2): P2 => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      };
      const rect = c.length === 4 && c.every((v, k) => {
        const u1 = unit(v, c[(k + 1) % 4]);
        const u2 = unit(v, c[(k + 3) % 4]);
        return Math.abs(u1[0] * u2[0] + u1[1] * u2[1]) < 1e-3;
      });
      if (rect && !free) {
        const i = ref.i;
        const O = c[(i + 2) % 4];
        const ex = unit(c[(i + 1) % 4], O);
        const ey = unit(c[(i + 3) % 4], O);
        // c[i+1] fica na reta de O paralela a (i → i+3); c[i+3], na paralela a (i → i+1).
        const d: P2 = [p[0] - O[0], p[1] - O[1]];
        const a = d[0] * ey[0] + d[1] * ey[1];
        const b = d[0] * ex[0] + d[1] * ex[1];
        c[i] = p;
        c[(i + 1) % 4] = [O[0] + ey[0] * a, O[1] + ey[1] * a];
        c[(i + 3) % 4] = [O[0] + ex[0] * b, O[1] + ex[1] * b];
        return c;
      }
      c[ref.i] = p;
      return c;
    }
    const j = (ref.i + 1) % c.length;
    const ex = c[j][0] - c[ref.i][0];
    const ey = c[j][1] - c[ref.i][1];
    const L = Math.hypot(ex, ey) || 1;
    const n: P2 = [-ey / L, ex / L];
    const k = (p[0] - ref.start[0]) * n[0] + (p[1] - ref.start[1]) * n[1];
    for (const idx of [ref.i, j]) c[idx] = [c[idx][0] + n[0] * k, c[idx][1] + n[1] * k];
    return c;
  };

  const onPointerDown = (e: PointerEvent) => {
    rightDown.current = e.button === 2 ? { x: e.clientX, y: e.clientY } : null;
    if (edit) return;
    if (e.button === 0 && selectMode && crop && !zoomWin) {
      const g = cropEdit ? cropGripAt(e.clientX, e.clientY) : null;
      if (g) {
        cropRef.current = { ...g, start: g.kind === "v" ? crop[g.i] : cropMid(crop, g.i) };
        setCropDrag(crop);
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
      if (nearCropEdge(e.clientX, e.clientY)) {
        setCropEdit(true);
        return;
      }
      if (cropEdit) setCropEdit(false);
    }
    if (selectMode && runGrips.length && (e.button === 0 || e.button === 2)) {
      const which = runGripAt(e.clientX, e.clientY);
      if (which && gripRun) {
        if (e.button === 2) {
          skipContext.current = true;
          onContinueRun?.(gripRun.id, which);
          return;
        }
        runGripRef.current = { which };
        setRunGripDrag({ which, frac: 1 });
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    if (e.button === 0 && selectMode && grips.length) {
      const key = gripAt(e.clientX, e.clientY);
      if (key) {
        gripRef.current = { key };
        setGripDrag({ key, p: grips.find((g) => g.key === key)!.p });
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    // Arrastar um texto (Selecionar): só vira movimento depois de alguns pixels; senão, é clique.
    if (e.button === 0 && selectMode && viewDef && !zoomWin) {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("text[data-tk]") as SVGTextElement | null;
      if (el) {
        textDragRef.current = { tk: el.getAttribute("data-tk")!, el, orig: el.getAttribute("transform") ?? "", x: e.clientX, y: e.clientY, a: toDisplay(e.clientX, e.clientY), moved: false };
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    // Zoom janela: dois cliques definem a área a ampliar.
    if (zoomWin && e.button === 0) {
      e.stopPropagation();
      const p = toDisplay(e.clientX, e.clientY);
      if (!zoomWin.p0) return setZoomWin({ p0: p, cur: p });
      const a = zoomWin.p0;
      setZoomWin(null);
      const w = Math.abs(p[0] - a[0]);
      const h = Math.abs(p[1] - a[1]);
      const el = host.current;
      if (!el || w < 1e-3 || h < 1e-3) return;
      const aspect = el.clientWidth / Math.max(el.clientHeight, 1);
      let W = w;
      let Hh = h;
      if (W / Hh < aspect) W = Hh * aspect;
      else Hh = W / aspect;
      const cx = (a[0] + p[0]) / 2;
      const cy = -(a[1] + p[1]) / 2;
      setVb({ x: cx - W / 2, y: cy - Hh / 2, w: W, h: Hh });
      return;
    }
    // Pressionar sobre um elemento (Selecionar): arrastar move o elemento (e a seleção de que faz parte).
    if (e.button === 0 && selectMode && onMoveBy && !isSection && !zoomWin && !viewer.getPlacementHandler()) {
      const pm = toModel(e.clientX, e.clientY);
      const id = hitAt(e.clientX, e.clientY, pm);
      if (id != null) {
        // Arrastar com o esquerdo sobre um elemento move; com a combinação de copiar, copia.
        const mb = getPrefs().mouse.bindings;
        pressRef.current = { id, x: e.clientX, y: e.clientY, a: resolvePointSelect(e.clientX, e.clientY), mode: pickModeOf(mb, modsOf(e)), copy: dragOnElement(mb, "esquerdo", modsOf(e)) === "copiar" };
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    // Mover/copiar arrastando com outro botão (padrão: direito move), conforme Configurações › Mouse.
    const dragKind = e.button !== 0 && buttonOf(e.button) ? dragOnElement(getPrefs().mouse.bindings, buttonOf(e.button)!, modsOf(e)) : null;
    if (dragKind && selectMode && onMoveBy && !isSection) {
      const pm = toModel(e.clientX, e.clientY);
      const id = hitAt(e.clientX, e.clientY, pm);
      if (id != null) {
        if (!selection.includes(id)) onPick(id, "substituir");
        moveDragRef.current = { a: resolvePointSelect(e.clientX, e.clientY), copy: dragKind === "copiar", mask: e.button === 1 ? 4 : 2 };
        host.current?.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    if (e.button === 1) e.preventDefault();
    const box = e.button === 0 && (planTool ? planTool.selecting : selectMode);
    drag.current = { x: e.clientX, y: e.clientY, vb, moved: false, box, start: toDisplay(e.clientX, e.clientY) };
    // O soltar do botão volta para cá mesmo sobre botões e sobreposições.
    host.current?.setPointerCapture?.(e.pointerId);
  };
  // Arraste de mover: um cálculo (encaixe + prévia) por quadro, com a última posição do cursor.
  const moveRaf = useRef(0);
  /** Um cálculo por quadro (arrastes de alça, recorte e mover): só a última posição do cursor conta. */
  const onFrame = (fn: () => void) => {
    cancelAnimationFrame(moveRaf.current);
    moveRaf.current = requestAnimationFrame(fn);
  };
  const scheduleMoveDrag = (a: P2, clientX: number, clientY: number, shift: boolean) => {
    onFrame(() => {
      if (!moveDragRef.current) return;
      const dd = moveDelta(a, resolvePointSelect(clientX, clientY, a, shift));
      setMoveDrag({ a, b: [a[0] + dd[0], a[1] + dd[1]] });
    });
  };
  const onPointerMove = (e: PointerEvent) => {
    if (zoomWin?.p0) setZoomWin({ ...zoomWin, cur: toDisplay(e.clientX, e.clientY) });
    // Coordenadas do projeto do cursor (para a barra de status), na cota do piso do pavimento.
    const pm = toModel(e.clientX, e.clientY);
    setCursor(isSection ? null : [pm[0], pm[1], cs.worldToIfc([0, level, 0])[2]]);
    const td = textDragRef.current;
    if (td && e.buttons & 1) {
      if (!td.moved && Math.hypot(e.clientX - td.x, e.clientY - td.y) > 4) td.moved = true;
      if (td.moved) {
        const b = toDisplay(e.clientX, e.clientY);
        td.el.setAttribute("transform", `translate(${b[0] - td.a[0]} ${-(b[1] - td.a[1])}) ${td.orig}`.trim());
      }
      return;
    }
    if (cropRef.current && e.buttons & 1) {
      const ref = cropRef.current;
      const { clientX, clientY, shiftKey, ctrlKey, metaKey } = e;
      onFrame(() => cropRef.current === ref && setCropDrag(movedCrop(ref, ref.kind === "v" ? resolvePointSelect(clientX, clientY, undefined, shiftKey) : toModel(clientX, clientY), ctrlKey || metaKey)));
      return;
    }
    if (runGripRef.current) {
      const ref = runGripRef.current;
      const g = runGrips.find((x) => x.which === ref.which);
      const { clientX, clientY, shiftKey } = e;
      onFrame(() => runGripRef.current === ref && setRunGripDrag({ which: ref.which, frac: gripFrac(ref.which, resolvePointSelect(clientX, clientY, g?.prev, shiftKey)) }));
      return;
    }
    if (gripRef.current && gripDraft) {
      const ref = gripRef.current;
      const g = grips.find((x) => x.key === ref.key);
      const { clientX, clientY, shiftKey } = e;
      // Linha de cota: só se afasta das pontas; pontas: encaixe livre.
      onFrame(() => gripRef.current === ref && setGripDrag({ key: ref.key, p: resolvePointSelect(clientX, clientY, ref.key === "at" ? undefined : g?.p, shiftKey) }));
      return;
    }
    const pr = pressRef.current;
    if (pr && e.buttons & 1) {
      if (!moveDragRef.current) {
        if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) <= 4) return;
        // Começou a arrastar: o elemento entra na seleção (sozinho, se não fazia parte dela).
        if (!selection.includes(pr.id)) onPick(pr.id, pr.mode === "remover" ? "substituir" : pr.mode);
        moveDragRef.current = { a: pr.a, copy: pr.copy, mask: 1 };
      }
      scheduleMoveDrag(pr.a, e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (moveDragRef.current && e.buttons & moveDragRef.current.mask) {
      scheduleMoveDrag(moveDragRef.current.a, e.clientX, e.clientY, e.shiftKey);
      return;
    }
    const d = drag.current;
    // Deslocar: arrastar com o esquerdo no vazio (fora da janela de seleção) ou com o botão de
    // deslocar (Configurações › Mouse; padrão: o do meio).
    const panBtn = navButtons(getPrefs().mouse.bindings).pan;
    const panMask = panBtn === "meio" ? 4 : panBtn === "direito" ? 2 : 0;
    if (d && (e.buttons & 1 || e.buttons & panMask)) {
      const r = host.current!.getBoundingClientRect();
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (Math.hypot(dx, dy) > 4) d.moved = true;
      if (d.moved && d.box) {
        if (e.buttons & 1) setBoxRect({ a: d.start, b: toDisplay(e.clientX, e.clientY) });
        return;
      }
      else if (d.moved) {
        const k = Math.min(r.width / d.vb.w, r.height / d.vb.h) || 1;
        setVb({ ...d.vb, x: d.vb.x - dx / k, y: d.vb.y - dy / k });
      }
      return;
    }
    if (planTool) {
      const { clientX, clientY, shiftKey } = e;
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => host.current && setToolCursor(resolvePoint(clientX, clientY, shiftKey)));
      return;
    }
    lastPointer.current = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(updateHover);
  };
  const onPointerUp = (e: PointerEvent) => {
    const rd = rightDown.current;
    rightDown.current = null;
    const menu = comboOf(getPrefs().mouse.bindings, "menu-contexto");
    const isMenuBtn = !!menu && buttonOf(e.button) === menu.button && sameMods(menu.mods, modsOf(e));
    const isContext = !!onContext && isMenuBtn && !!rd && !planTool && !skipContext.current && Math.hypot(e.clientX - rd.x, e.clientY - rd.y) < 4;
    if (e.button === 2) skipContext.current = false;
    onPointerUpInner(e);
    if (isContext) onContext!(hitAt(e.clientX, e.clientY, toModel(e.clientX, e.clientY)), e.clientX, e.clientY);
  };
  const onPointerUpInner = (e: PointerEvent) => {
    cancelAnimationFrame(moveRaf.current);
    if (cropRef.current) {
      cropRef.current = null;
      const next = cropDrag ? normalizeCrop(cropDrag) : null;
      setCropDrag(null);
      if (next && viewDef && crop && next.some((p, i) => !crop[i] || Math.hypot(p[0] - crop[i][0], p[1] - crop[i][1]) > 1e-6)) {
        const def = viewDef;
        keepViewRef.current = true;
        store.setViews((l) => (l.some((v) => v.id === def.id) ? l.map((v) => (v.id === def.id ? withCrop(v, next) : v)) : [...l, withCrop(def, next)]));
      }
      return;
    }
    const td = textDragRef.current;
    if (td) {
      textDragRef.current = null;
      if (td.moved && viewDef) {
        const b = toDisplay(e.clientX, e.clientY);
        const [p, q] = [T.from(td.a), T.from(b)];
        const d: P2 = [q[0] - p[0], q[1] - p[1]];
        const def = viewDef;
        // Planta de pavimento ainda não gravada: entra na lista com o texto movido.
        store.setViews((l) =>
          l.some((v) => v.id === def.id) ? l.map((v) => (v.id === def.id ? { ...v, textOffsets: moveText(v.textOffsets, td.tk, d) } : v)) : [...l, { ...def, textOffsets: moveText(def.textOffsets, td.tk, d) }],
        );
        return;
      }
      td.el.setAttribute("transform", td.orig);
      if (!td.orig) td.el.removeAttribute("transform");
      if (e.button === 0) onPick(hitAt(e.clientX, e.clientY, toModel(e.clientX, e.clientY)), pickModeOf(getPrefs().mouse.bindings, modsOf(e)));
      return;
    }
    if (runGripRef.current) {
      const ref = runGripRef.current;
      runGripRef.current = null;
      const cur = runGripDrag;
      setRunGripDrag(null);
      if (gripRun && cur && Math.abs(cur.frac - 1) > 1e-4) store.updateRuns([gripRun.id], (r) => ({ vertices: stretchRunEnd(r, ref.which, cur.frac).vertices }));
      return;
    }
    if (gripRef.current) {
      const key = gripRef.current.key;
      gripRef.current = null;
      const cur = gripDrag;
      setGripDrag(null);
      if (gripDraft && cur && Math.hypot(cur.p[0] - grips.find((g) => g.key === key)!.p[0], cur.p[1] - grips.find((g) => g.key === key)!.p[1]) > 1e-6) {
        const next = withGrip(gripDraft, key, cur.p);
        store.setDrafts((ds) => ds.map((x) => (x.id === next.id ? next : x)));
      }
      return;
    }
    const pr = pressRef.current;
    if (pr) {
      pressRef.current = null;
      if (!moveDragRef.current) {
        // Não arrastou: clique de seleção.
        onPick(pr.id, pr.mode);
        return;
      }
    }
    if (moveDragRef.current) {
      cancelAnimationFrame(moveRaf.current);
      const { a, copy } = moveDragRef.current;
      moveDragRef.current = null;
      setMoveDrag(null);
      const dd = moveDelta(a, resolvePointSelect(e.clientX, e.clientY, a, e.shiftKey));
      if (Math.hypot(dd[0], dd[1]) >= 1e-4) onMoveBy?.(dd, copy);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (planTool) {
      if (d?.box && d.moved) {
        const b = toDisplay(e.clientX, e.clientY);
        setBoxRect(null);
        planTool.box?.(idsInBox(d.start, b, b[0] < d.start[0]), { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
        return;
      }
      if (!d || d.moved) return;
      if (e.button === 2) return planTool.finish();
      if (e.button !== 0) return;
      const r = resolvePoint(e.clientX, e.clientY, e.shiftKey);
      const raw = toModel(e.clientX, e.clientY);
      planTool.click(r.p, { id: hitAt(e.clientX, e.clientY, raw), edge: edgeAt(raw), seg: segAt(raw), shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
      return;
    }
    if (d?.box && d.moved) {
      const b = toDisplay(e.clientX, e.clientY);
      setBoxRect(null);
      onPickMany?.(idsInBox(d.start, b, b[0] < d.start[0]), pickModeOf(getPrefs().mouse.bindings, modsOf(e)));
      return;
    }
    if (!d || d.moved || e.button !== 0) return;
    const h = isIso ? null : viewer.getPlacementHandler();
    if (h) {
      const { hit, ctx } = probe(e.clientX, e.clientY, e.shiftKey);
      // Caixas empilhadas (mesma posição em planta, alturas diferentes): pergunta qual usar.
      const stack = h.stacked?.(ctx) ?? [];
      if (stack.length > 1) {
        setStackMenu({ x: e.clientX, y: e.clientY, items: stack, hit, ctx });
        return;
      }
      h.click(hit, ctx);
      lastPointer.current = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
      requestAnimationFrame(updateHover);
      return;
    }
    const id = hitAt(e.clientX, e.clientY, toModel(e.clientX, e.clientY));
    onPick(id, pickModeOf(getPrefs().mouse.bindings, modsOf(e)));
  };

  /** Escolha entre caixas empilhadas sob o clique (ver PlacementHandler.stacked). */
  const [stackMenu, setStackMenu] = useState<{
    x: number;
    y: number;
    items: { id: number; label: string; point: Vec3 }[];
    hit: SurfaceHit | null;
    ctx: PointerContext;
  } | null>(null);
  useEffect(() => {
    if (!stackMenu) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setStackMenu(null));
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [!!stackMenu]);
  const chooseStacked = (it: { id: number; point: Vec3 }) => {
    const m = stackMenu;
    setStackMenu(null);
    const h = viewer.getPlacementHandler();
    if (!m || !h) return;
    const c = m.ctx.cursor;
    h.click(m.hit, { ...m.ctx, objectId: it.id, objectPoint: it.point, cursor: c ? [c[0], it.point[1], c[2]] : it.point });
    requestAnimationFrame(updateHover);
  };

  // ---- Edição de texto no local (duplo clique num texto, ou comando Texto) -----------------------
  const [edit, setEdit] = useState<{ id: number; at: P2; value: string } | null>(null);
  const textEdit = planTool?.textInput ?? null;
  const editDraftText = (clientX: number, clientY: number): boolean => {
    const id = hitAt(clientX, clientY, toModel(clientX, clientY));
    const d = id != null ? store.drafts.find((x) => x.id === id) : undefined;
    if (!d || d.kind !== "texto") return false;
    setEdit({ id: d.id, at: d.p, value: d.text });
    return true;
  };
  const toScreen = (p: P2) => {
    const el = host.current;
    if (!el) return { left: 0, top: 0 };
    const W = el.clientWidth;
    const H = el.clientHeight;
    const k = pxScale({ width: W, height: H });
    const q = T.to(p);
    return { left: W / 2 + (q[0] - vb.x - vb.w / 2) * k, top: H / 2 + (-q[1] - vb.y - vb.h / 2) * k };
  };
  const onWheel = (e: WheelEvent) => {
    const [mx, my] = toDisplay(e.clientX, e.clientY);
    const p = { x: mx, y: -my };
    // Configurações › Mouse: direção e velocidade da rolagem.
    const mp = getPrefs().mouse;
    const k = Math.exp(e.deltaY * 0.0015 * (mp.invertWheel ? -1 : 1) * Math.max(0.1, mp.zoomSpeed));
    const w = Math.min(Math.max(vb.w * k, 0.5), 2000);
    const s = w / vb.w;
    setVb({ x: p.x - (p.x - vb.x) * s, y: p.y - (p.y - vb.y) * s, w, h: vb.h * s });
  };

  // ---- Sobreposições: pré-visualização, ambientes destacados, encaixe --------------------------
  /** Ponto da cena na exibição. */
  const dp = (v: Vec3): P2 => T.to(proj(v));
  const previewSvg = (items: PreviewItem[]) =>
    items
      .map((it) => {
        if (it.kind === "guia") {
          const a = dp(it.start);
          const b = dp(it.end);
          return `<line x1="${f3(a[0])}" y1="${f3(-a[1])}" x2="${f3(b[0])}" y2="${f3(-b[1])}" stroke="#00a3c4" stroke-width="1.2" stroke-dasharray="8 5" vector-effect="non-scaling-stroke"/>`;
        }
        const color = it.ok ? "#2fbf71" : "#ef5350";
        const common = `fill="${color}" fill-opacity="0.35" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"`;
        if (it.kind === "segmento") {
          const a = dp(it.start);
          const b = dp(it.end);
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3) return `<circle cx="${f3(a[0])}" cy="${f3(-a[1])}" r="${f3(Math.max(it.width, 0.06))}" ${common}/>`;
          return `<line x1="${f3(a[0])}" y1="${f3(-a[1])}" x2="${f3(b[0])}" y2="${f3(-b[1])}" stroke="${color}" stroke-opacity="0.8" stroke-width="${f3(Math.max(it.width, 0.03))}" stroke-linecap="round"/>`;
        }
        if (it.kind === "no") {
          const c = dp(it.position);
          return `<circle cx="${f3(c[0])}" cy="${f3(-c[1])}" r="${f3(Math.max(it.width * 0.7, 0.03))}" ${common}/>`;
        }
        const c = dp(it.position);
        const [w, d] = it.size;
        if (it.shape === "cilindro") return `<circle cx="${f3(c[0])}" cy="${f3(-c[1])}" r="${f3(w / 2)}" ${common}/>`;
        const ax = dp([it.position[0] + Math.cos(it.rotation), it.position[1], it.position[2] - Math.sin(it.rotation)]);
        const u: P2 = [ax[0] - c[0], ax[1] - c[1]];
        const v: P2 = [-u[1], u[0]];
        const corner = (su: number, sv: number): string => `${f3(c[0] + (u[0] * su * w + v[0] * sv * d) / 2)},${f3(-(c[1] + (u[1] * su * w + v[1] * sv * d) / 2))}`;
        return `<polygon points="${[corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].join(" ")}" ${common}/>`;
      })
      .join("");

  const outlines = isSection
    ? ""
    : viewer
    .getSpaceOutlines()
    .map(({ points, selected }) => {
      const pts = points.map((v) => dp(v)).map(([x, y]) => `${f3(x)},${f3(-y)}`).join(" ");
      return `<polygon points="${pts}" fill="${selected ? "#00b8d4" : "none"}" fill-opacity="0.12" stroke="${selected ? "#00a3c4" : "#9aa4b2"}" stroke-width="${selected ? 2 : 1}" stroke-dasharray="${selected ? "" : "4 3"}" vector-effect="non-scaling-stroke" pointer-events="none"/>`;
    })
    .join("");

  const snapMarker = hover?.snap
    ? (() => {
        const s0 = hover.snap;
        const s = { point: T.to(s0.point), normal: T.dir(s0.normal) };
        const L = 18 * metersPerPx();
        return `<line x1="${f3(s.point[0])}" y1="${f3(-s.point[1])}" x2="${f3(s.point[0] + s.normal[0] * L)}" y2="${f3(-(s.point[1] + s.normal[1] * L))}" stroke="#00a3c4" stroke-width="2" vector-effect="non-scaling-stroke"/><circle cx="${f3(s.point[0])}" cy="${f3(-s.point[1])}" r="${f3(4 * metersPerPx())}" fill="#00a3c4"/>`;
      })()
    : "";

  const highlight = selection.length
    ? `${selection.map((id) => `#editor-planta [data-id="${id}"]`).join(",")}{stroke:#00a3c4 !important}` +
      `${selection.map((id) => `#editor-planta text[data-id="${id}"]`).join(",")}{fill:#00a3c4 !important;stroke:none !important}`
    : "";
  // Arrastando para mover: a seleção acompanha o cursor (prévia; o modelo muda ao soltar). O
  // deslocamento vai direto nos elementos selecionados: trocar uma regra de estilo a cada quadro
  // obrigava o navegador a recalcular o estilo da planta inteira (lento com o IFC completo).
  const ghostEls = useRef<SVGElement[] | null>(null);
  useLayoutEffect(() => {
    if (!moveDrag || !selection.length) {
      for (const el of ghostEls.current ?? []) (el.style.translate = ""), (el.style.opacity = "");
      ghostEls.current = null;
      return;
    }
    if (!ghostEls.current) {
      const sel = selection.map((id) => `[data-id="${id}"]`).join(",");
      ghostEls.current = [...(host.current?.querySelectorAll<SVGElement>(`#editor-planta :is(${sel})`) ?? [])];
    }
    const [a, b] = [T.to(moveDrag.a), T.to(moveDrag.b)];
    for (const el of ghostEls.current) {
      el.style.translate = `${f3(b[0] - a[0])}px ${f3(-(b[1] - a[1]))}px`;
      el.style.opacity = ".8";
    }
  }, [moveDrag, selection, T]);

  const toolSvg = planTool
    ? (() => {
        const px = metersPerPx();
        let out = primsToSvg(transformPrims(planTool.preview(typedPoint(lenInput) ?? toolCursor?.p ?? null), T), SCALE);
        for (const [o, q] of toolCursor?.guides ?? [])
          out += `<line x1="${f3(o[0])}" y1="${f3(-o[1])}" x2="${f3(q[0])}" y2="${f3(-q[1])}" stroke="#16a34a" stroke-width="1" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`;
        if (aids.track)
          for (const t of tracked) {
            const [x, y] = T.to(t);
            const k = 5 * px;
            out += `<path d="M${f3(x - k)} ${f3(-y)}H${f3(x + k)}M${f3(x)} ${f3(-y - k)}V${f3(-y + k)}" stroke="#16a34a" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
          }
        if (toolCursor?.snapped && toolCursor.kind) out += snapMarkerSvg(toolCursor.kind, T.to(toolCursor.p), toolCursor.ref && T.to(toolCursor.ref), px);
        if (toolCursor && planTool.snap) {
          const [x, y] = T.to(toolCursor.p);
          const k = 14 * px;
          out += `<line x1="${f3(x - k)}" y1="${f3(-y)}" x2="${f3(x + k)}" y2="${f3(-y)}" stroke="#0ea5e9" stroke-width="1" vector-effect="non-scaling-stroke"/><line x1="${f3(x)}" y1="${f3(-y - k)}" x2="${f3(x)}" y2="${f3(-y + k)}" stroke="#0ea5e9" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
        }
        return out;
      })()
    : "";

  return (
    <div
      ref={host}
      className={`plan-editor ${handler || planTool ? "editing" : ""} ${planTool?.selecting || selectMode ? "selecting" : ""} ${dark ? "dark" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => ((lastPointer.current = null), setHover(null), setCursor(null), setToolCursor(null))}
      onWheel={onWheel}
      onContextMenu={(e) => (planTool || selectMode || onContext) && e.preventDefault()}
      onDoubleClick={(e) => {
        if (planTool) return planTool.finish();
        if (handler) return handler.doubleClick?.();
        if (!editDraftText(e.clientX, e.clientY)) fit();
      }}
    >
      <style>{highlight + (moveDrag ? "#editor-planta{cursor:move}" : "") + (selectMode && viewDef ? "#editor-planta text[data-tk]{cursor:move}" : "")}</style>
      <svg id="editor-planta" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} width="100%" height="100%">
        <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="#ffffff" />
        <g dangerouslySetInnerHTML={{ __html: baseSvg }} />
        <g dangerouslySetInnerHTML={{ __html: outlines }} />
        <g dangerouslySetInnerHTML={{ __html: mepSvg }} />
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: previewSvg(viewer.getStaticPreview()) + previewSvg(hover?.previews ?? []) + snapMarker }} />
        {cropShown && (
          <polygon
            pointerEvents="none"
            points={cropShown.map((q) => T.to(q)).map((q) => `${q[0]},${-q[1]}`).join(" ")}
            fill="none"
            stroke="#2563eb"
            strokeWidth={cropEdit ? 2.2 : 1.5}
            strokeDasharray="8 5"
            vectorEffect="non-scaling-stroke"
          >
            <title>Recorte da vista (não sai na folha): clique na linha para mover os vértices (Ctrl: vértice livre) ou as arestas</title>
          </polygon>
        )}
        {cropEdit &&
          cropShown &&
          cropShown.map((p, i) => {
            const r = 4.5 * metersPerPx();
            const v = T.to(p);
            const m = T.to(cropMid(cropShown, i));
            return (
              <g key={`crop-${i}`} pointerEvents="none">
                <rect x={v[0] - r} y={-v[1] - r} width={2 * r} height={2 * r} fill="#2563eb" stroke="#ffffff" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <circle cx={m[0]} cy={-m[1]} r={r * 0.9} fill="#ffffff" stroke="#2563eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              </g>
            );
          })}
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: toolSvg }} />
        {gripDraft && gripDrag && (
          <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: primsToSvg(transformPrims(draftPrims(withGrip(gripDraft, gripDrag.key, gripDrag.p), SCALE).map((q) => ({ ...q, color: "#2563eb" })), T), SCALE) }} />
        )}
        {runGrips.map((g) => {
          const live = runGripDrag?.which === g.which ? runGripDrag : null;
          const frac = live ? Math.max(live.frac, 0) : 1;
          const at: P2 = [g.prev[0] + (g.p[0] - g.prev[0]) * frac, g.prev[1] + (g.p[1] - g.prev[1]) * frac];
          const s0 = T.to(g.prev);
          const s = T.to(at);
          const r = 4.5 * metersPerPx();
          const len = live && gripRun ? distance(gripRun.vertices[g.which === "start" ? 1 : gripRun.vertices.length - 2], stretchRunEnd(gripRun, g.which, live.frac).vertices[g.which === "start" ? 0 : gripRun.vertices.length - 1]) : 0;
          return (
            <g key={`rg-${g.which}`} pointerEvents="none">
              {live && <line x1={s0[0]} y1={-s0[1]} x2={s[0]} y2={-s[1]} stroke="#2563eb" strokeWidth={3} strokeOpacity={0.6} vectorEffect="non-scaling-stroke" />}
              <rect x={s[0] - r} y={-s[1] - r} width={2 * r} height={2 * r} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke">
                <title>Ponta livre: arraste para esticar ou encurtar; botão direito continua o traçado daqui</title>
              </rect>
              {live && (
                <text x={s[0] + 8 * metersPerPx()} y={-s[1] - 8 * metersPerPx()} fontSize={13 * metersPerPx()} fill="#1d4ed8" fontFamily="Arial">
                  {`${len.toFixed(2).replace(".", ",")} m`}
                </text>
              )}
            </g>
          );
        })}
        {grips.map((g) => {
          const s = T.to(gripDrag?.key === g.key ? gripDrag.p : g.p);
          const r = 4.5 * metersPerPx();
          return <rect key={g.key} pointerEvents="none" x={s[0] - r} y={-s[1] - r} width={2 * r} height={2 * r} fill={g.key === "at" ? "#ffffff" : "#2563eb"} stroke="#2563eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />;
        })}
        {moveDrag && (
          <g pointerEvents="none">
            <line x1={T.to(moveDrag.a)[0]} y1={-T.to(moveDrag.a)[1]} x2={T.to(moveDrag.b)[0]} y2={-T.to(moveDrag.b)[1]} stroke="#7c3aed" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
            <circle cx={T.to(moveDrag.b)[0]} cy={-T.to(moveDrag.b)[1]} r={5 * metersPerPx()} fill="#7c3aed" />
            <text x={T.to(moveDrag.b)[0] + 8 * metersPerPx()} y={-T.to(moveDrag.b)[1] - 8 * metersPerPx()} fontSize={13 * metersPerPx()} fill="#5b21b6" fontFamily="Arial">
              {`Δx ${(moveDrag.b[0] - moveDrag.a[0]).toFixed(2).replace(".", ",")} · Δy ${(moveDrag.b[1] - moveDrag.a[1]).toFixed(2).replace(".", ",")} m`}
            </text>
          </g>
        )}
        {boxRect &&
          (() => {
            const crossing = boxRect.b[0] < boxRect.a[0];
            const color = crossing ? "#16a34a" : "#2563eb";
            return (
              <rect
                pointerEvents="none"
                x={Math.min(boxRect.a[0], boxRect.b[0])}
                y={-Math.max(boxRect.a[1], boxRect.b[1])}
                width={Math.abs(boxRect.b[0] - boxRect.a[0])}
                height={Math.abs(boxRect.b[1] - boxRect.a[1])}
                fill={color}
                fillOpacity={0.08}
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray={crossing ? "6 4" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            );
          })()}
        {zoomWin?.p0 && zoomWin.cur && (
          <rect
            x={Math.min(zoomWin.p0[0], zoomWin.cur[0])}
            y={-Math.max(zoomWin.p0[1], zoomWin.cur[1])}
            width={Math.abs(zoomWin.cur[0] - zoomWin.p0[0])}
            height={Math.abs(zoomWin.cur[1] - zoomWin.p0[1])}
            fill="rgba(14,165,233,0.08)"
            stroke="#0ea5e9"
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {stackMenu && (
        <div
          className="aid-menu stack-menu"
          style={{ left: Math.min(stackMenu.x + 8, window.innerWidth - 270), top: Math.min(stackMenu.y + 8, window.innerHeight - 40 - stackMenu.items.length * 26) }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="aid-menu-head">Caixas no mesmo alinhamento: qual ligar?</div>
          {stackMenu.items.map((it) => (
            <button key={it.id} className="stack-item" onClick={() => chooseStacked(it)}>
              {it.label}
            </button>
          ))}
          <p className="muted small">Esc cancela</p>
        </div>
      )}
      {(edit || textEdit) &&
        (() => {
          const at = edit ? edit.at : textEdit!.at;
          const pos = toScreen(at);
          const commit = (v: string) => {
            if (edit) {
              if (v.trim() && v !== edit.value) store.setDrafts((l) => l.map((x) => (x.id === edit.id && x.kind === "texto" ? { ...x, text: v } : x)));
              setEdit(null);
            } else textEdit!.onCommit(v);
          };
          const cancel = () => (edit ? setEdit(null) : textEdit!.onCancel());
          return (
            <input
              key={edit ? `e${edit.id}` : `t${at[0]},${at[1]}`}
              className="inline-text"
              style={{ left: pos.left, top: pos.top }}
              autoFocus
              defaultValue={edit ? edit.value : textEdit!.value}
              placeholder="Digite o texto e tecle Enter"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
                else if (e.key === "Escape") cancel();
              }}
              onBlur={(e) => (edit ? commit(e.target.value) : undefined)}
            />
          );
        })()}
      {lenInput == null && planTool?.snap && toolCursor?.tip && (aids.stepOn || aids.polar || toolCursor.guides) && (
        <div className="track-tip" style={{ left: toScreen(toolCursor.p).left + 16, top: toScreen(toolCursor.p).top + 16 }}>
          {toolCursor.tip}
        </div>
      )}
      {lenInput != null && planTool?.anchor && toolCursor && (
        <label className="len-input" style={{ left: toScreen(toolCursor.p).left + 14, top: toScreen(toolCursor.p).top + 14 }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          distância
          <input
            autoFocus
            value={lenInput}
            inputMode="decimal"
            onChange={(e) => setLenInput(e.target.value.replace(/[^0-9.,]/g, ""))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                const q = typedPoint(lenInput);
                setLenInput(null);
                if (q) planTool.click(q, { id: null, edge: null, seg: null, shift: false, ctrl: false });
              } else if (e.key === "Escape") setLenInput(null);
            }}
            onBlur={() => setLenInput(null)}
          />
          {lengthUnit}
        </label>
      )}
      {viewDef && (
        <div className={`view-badge ${viewDef.section}`}>
          {viewDef.section === "documentacao" ? "Documentação" : "Trabalho"} · {viewDef.name} · 1:{viewDef.scale}
        </div>
      )}
      {planTool && (
        <div className="plan-prompt" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <span>{planTool.prompt}</span>
        </div>
      )}
      {planTool?.question && (
        <div className="plan-question" role="dialog" aria-label="Confirmação" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <p>{planTool.question.text}</p>
          <div className="btn-row">
            {planTool.question.options.map((o) => (
              <button key={o.label} className={`btn ${o.primary ? "primary" : ""}`} onClick={o.run}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn plan-fit" onClick={fit} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        Enquadrar
      </button>
      <div className="plan-zoom-tools" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        <button
          className={`icon-btn ${zoomWin ? "on" : ""}`}
          title="Zoom janela: clique em dois cantos da área a ampliar (Esc cancela)"
          onClick={() => setZoomWin(zoomWin ? null : { p0: null, cur: null })}
        >
          <Icon name="zoomJanela" size={18} />
        </button>
        <button className="icon-btn" title="Enquadrar tudo (zoom extensão)" onClick={fit}>
          <Icon name="enquadrar" size={18} />
        </button>
      </div>
    </div>
  );
}
