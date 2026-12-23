import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DISCIPLINE_BY_ID, DISCIPLINES, getTypeLabel } from "../../core/disciplines";
import { COMPONENT_BY_ID } from "../../core/library";
import { DEFAULT_CEILING } from "../../core/placement";
import { pointProperties, pointToElement, type PlacedPoint } from "../../core/points";
import type { Circuit } from "../../core/circuits";
import type { Discipline, ElementInfo, Vec3 } from "../../core/types";
import type { ElementMesh, LoadedModel } from "../../ifc/loadIfc";
import { meshesOfChunks } from "../../ifc/meshChunks";
import { cancelIfcLoad, loadIfcModel, modelCacheEnabled, warmIfcWorker } from "./ifc/ifcLoader";
import { clearPlanBases, enablePlanBaseStore, loadPlanBases } from "./planta/planBaseStore";
import { idsSubstituidos } from "../../core/hidr/substituicao";
import { ifcSubstituidos } from "../../core/eletricaExterna";
import { ExternosPanel } from "./externos/ExternosPanel";
import { LuminotecnicoPanel } from "./luz/LuminotecnicoPanel";
import { CfdPanel } from "./cfd/CfdPanel";
import type { PlanTool } from "./planta/planTool";
import { PecasArquitetura } from "./locacao/PecasArquitetura";
import { addToRule, annotationOn, setAnnotation, clearHidden, elementKey, ghostIds, hasIsolate, hiddenIds, isolateRule, lockedIds, MODEL_HOST, MODEL_PROJECT, toggleRule, type HideRules } from "../../core/visibility";
import { HideSelectionBar, VisibilityEditor, type VisibilityCatalog } from "./shell/VisibilityEditor";
import { VisibilityMenu, type VisibilityAction } from "./shell/VisibilityMenu";
import { ViewCube } from "./viewer/ViewCube";
import { archIdOf, archProperties, buildArch, moveArch, raiseArch, storeyZ as archStoreyZ, worldMesh } from "../../core/arch";
import { ArqPanel, readArchParams, saveArchParams, useArchTool, type ArchParams } from "./arq/ArqPanel";
import { GestaoPanel } from "./gestao/GestaoPanel";
import { DISCIPLINE_CODE, docCode, hasCoding, levelCode, sheetDocMeta, STATE_LABEL } from "../../core/cde";
import { disciplinesInUse, exportPointsIfc, filterByDisciplines } from "../../core/ifcExport";
import { SHEETS } from "../../core/plan/sheet";
import { cde as cdeApi, loadSession, type ServerDoc } from "./gestao/cdeClient";
import { docFileName, modelDocMeta } from "../../core/cde";
import { archDiscipline } from "../../core/arch";
import { ifcBlockOf, linkSlotOf } from "../../ifc/federate";
import { cacheClear, cacheGetDetail, cacheList } from "./ifc/modelCache";
import { deletedText, deleteSelection } from "./desenho/deleteSelection";
import { desktop, openIfc } from "./platform";
import { Viewer, type ColorMode } from "./viewer/Viewer";
import { QuantitiesPanel } from "./components/QuantitiesPanel";
import { ClashPanel } from "./components/ClashPanel";
import { CalcPanel } from "./components/CalcPanel";
import type { OpenedFile } from "../../shared/ipc";
import { LocacaoPanel } from "./locacao/LocacaoPanel";
import { TracadoPanel } from "./tracado/TracadoPanel";
import { CircuitosPanel } from "./circuitos/CircuitosPanel";
import { PlanView } from "./planta/PlanView";
import { PlanEditor } from "./planta/PlanEditor";
import { NO_SECTION, SectionTools, sectionToPlanes, type SectionState } from "./viewer/SectionTools";
import { FolhaPanel } from "./planta/FolhaPanel";
import { renderSheetViews, type SheetFormat, type SheetViewport } from "../../core/plan/sheet";
import { boundsOf } from "../../core/plan/build";
import { displayTransform, transformPrims, turnsAngle, viewAngle } from "../../core/plan/orient";
import type { PlanDrawing } from "../../core/plan/drawing";
import { BUILTIN_3D_PREFIX, beamOptions, PLAN_TYPE_LABEL, docPlanOf, floorPlanOf, floorPlanOfId, isFloorPlanId, newViewId, nextViewName, parseFloorPlanId, RANGE_AUTO, rangeOf, viewFilter, withCrop, type PlanType, type ViewDef } from "../../core/views";
import { newSheetId, prewarmViewBase, viewDrawing, viewSubtitle, viewTitle, type ModelContext, type SheetDef } from "../../core/viewDrawing";
import { ampliacaoBox, HOST_MODEL_KEY, modelDisplayOf } from "../../core/view3d";
import { sectionFrame } from "../../core/plan/elevation";
import { DEFAULT_PLAN_KEY, floorKey, parseFloorKey, parsePlanKey, PLAN_PREFIX, VistasBrowser, type FloorEntry } from "./shell/VistasBrowser";
import { newDraftId, setDimProjector } from "../../core/draft";
import { analyzeFloors, floorName, principalOf, sameFloor, setFloorGroups } from "../../core/floors";
import { floorSubLevels, planRangeOf } from "../../core/plan/levels";
import { VistaPanel } from "./shell/VistaPanel";
import { connectedPairs, runElements, runIdOfElement, segmentElementId, segmentIndexOf, runProperties } from "../../core/runs";
import { usePointsStore } from "./locacao/usePointsStore";
import { alignKey, DEFAULT_ALIGN, federate, prepareLink, type LinkData, type LinkMeta } from "../../ifc/federate";
import { openIfcMany, openTextFile, readIfcPath, saveFile } from "./platform";
import { moveNetwork, type MoveSelection } from "../../core/runEdit";
import { pointVisuals, runVisuals } from "../../core/mepScene";
import { isSebFile, sebLinkModel } from "../../ifc/sebLink";
import { levelBelow, applyInstall, boxElements, boxIndexOf, boxProperties, DEFAULT_INSTALL, isConduitRun, pullBoxes, runFloorProbeY, type InstallMode } from "../../core/conduits";
import { storeyAt } from "../../core/points";
import { isTrayRun } from "../../core/tray3d";
import { InstalacoesPanel } from "./tracado/InstalacoesPanel";
import { defaultTitleBlockId, titleBlockById, useOfficeLogo, useTitleBlocks } from "./planta/titleBlocks";
import { DEFAULT_TITLE_BLOCK, stampValues } from "../../core/plan/titleLayout";
import { setHostLoader, setProjectFile, useProjectFile, useProjectFiles } from "./locacao/useProjectFiles";
import { EMPTY_FILTERS, Navigator, NO_STOREY, type Filters } from "./shell/Navigator";
import { Ribbon } from "./shell/Ribbon";
import { DrawAidsBar, STEP_EVENT } from "./shell/DrawAidsBar";
import { AtalhosDialog, TypedShortcut } from "./shell/AtalhosDialog";
import { ConfiguracoesDialog, type ConfigSection } from "./shell/ConfiguracoesDialog";
import { getPrefs, usePrefs } from "./shell/prefs";
import { registerMouseView, useMouseCombos } from "./shell/useMouseCombos";
import { applyPick, type PickMode } from "../../core/mouseBindings";
import { fmtLength } from "../../core/lengthFormat";
import { SHORTCUT_BY_ID, type ShortcutCommand } from "./shell/atalhosConfig";
import { useAtalhos } from "./shell/useAtalhos";
import { setDrawAids } from "./desenho/drawAids";
import { getDrawAids, useDrawAids } from "./desenho/drawAids";
import { FlowCanvas, FlowPanel, FlowSidebar, type FlowMode, type FlowSel } from "./fluxo/FlowEditor";
import { applyProfile, blockStorey as blockStoreyOf, checkFlow, flowPrims, flowSystem, newFlow, newFlowId, type FlowContext, type FlowData, type FlowSystem } from "../../core/flow";
import { PerfilPanel } from "./shell/PerfilPanel";
import { exampleTwoTowersBusway, exampleTwoTowersWater } from "../../core/flowExamples";
import { pointPowerVA } from "../../core/circuits";
import { ParamsPanel } from "./shell/ParamsPanel";
import { BibliotecaPanel } from "./library/BibliotecaPanel";
import { ProgramaPanel, ProgramaTiposOnly } from "./programa/ProgramaPanel";
import { VinculosPanel } from "./links/VinculosPanel";
import { CoordenadasPanel } from "./coords/CoordenadasPanel";
import { useCursor } from "./coords/cursor";
import { EMPTY_GEOREF, effectiveGeoref, fmtCoord, toMap, type Georef } from "../../core/georef";
import { exportLibrary, importLibrary, loadFamilyLibrary, newDesignUid, saveDesign } from "./library/familyLibrary";
import { ElementEditor } from "./library/ElementEditor";
import { designComponentId, newDesign, type ElementDesign } from "../../core/elementDesign";
import { useDraftTool, CMD_LABEL, isCreateCmd, isMeasureCmd } from "./desenho/useDraftTool";
import { DesenhoPanel } from "./desenho/DesenhoPanel";
import { CoordinateSystem } from "../../core/math";
import { color3d } from "../../core/plan/style";
import { getLibraryVersion, onLibraryChange } from "../../core/library";
import { makeCeilingResolver, makeSlabProbe } from "./locacao/ceiling";
import { Icon, LogoMark } from "./shell/icons";
import { baseIfc, baseIfcName, underlayFromDxf, type DwgBase, type Underlay } from "../../core/dxf/underlay";
import { NovoProjetoDwg, type DwgFloorInput } from "./fundos/NovoProjetoDwg";
import { FundosPanel } from "./fundos/FundosPanel";
import { useBaseTool, type FundoPick } from "./fundos/useBaseTool";
import { guessUnitToM, readDrawingFile } from "./fundos/readDrawing";
import { openDrawings } from "./platform";
import { GruposPanel, type GroupEdit } from "./grupos/GruposPanel";
import { addToGroup, finishEdit, groupBlocks, instanceOfGuid, isVirtualCopy, placeCopy, renameCopy } from "../../core/groups";
import { setUnitLevels } from "../../core/unidadeVirtual";
import { gridTags } from "../../core/grids";
import { classifyUnits, detectLevel, fixtureKind, plannedCopies, syncCopies, unitOfCopy, unitsState, wallLevels } from "../../core/unidades";
import { EMPTY_PROFILE } from "../../core/building";
import { UnidadesSection } from "./shell/UnidadesSection";
import { deserializeProject, serializeProject } from "../../core/project";
import { DISCIPLINE_TABS, TOP_TABS, WORKSPACES, tabsFor, type ActionId, type DisciplineTab, type Tool, type ToolSpec, type TopTab, type Workspace } from "./shell/ribbonConfig";
import { WorkspacePicker, workspaceColor } from "./shell/WorkspacePicker";
import { DraftInput } from "./components/DraftInput";

type View = "planta" | "3d" | "prancha" | "fluxograma" | "vazio";
type TabView = Exclude<View, "vazio">;
const TABS: TabView[] = ["planta", "3d", "prancha", "fluxograma"];
const TAB_LABEL: Record<TabView, string> = { planta: "Planta", "3d": "Vista 3D", prancha: "Prancha", fluxograma: "Fluxograma" };
const IDENTITY_CS = new CoordinateSystem();
/** Cota em metros com sinal (ex.: "+0,45"). */
const fmtLevel = (z: number) => `${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(2).replace(".", ",")}`;
type Theme = "claro" | "escuro";

const THEME_KEY = "smarteasybim.tema";
const WORKSPACE_KEY = "smarteasybim.disciplina";
function readWorkspace(): Workspace | null {
  try {
    const w = localStorage.getItem(WORKSPACE_KEY);
    return WORKSPACES.some((x) => x.id === w) ? (w as Workspace) : null;
  } catch {
    return null;
  }
}
function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "escuro" ? "escuro" : "claro";
  } catch {
    return "claro";
  }
}

/** Direção de enquadramento para pontos: de frente para a parede ou por baixo do teto. */
function viewDirectionFor(points: PlacedPoint[]): Vec3 | undefined {
  if (!points.length) return undefined;
  const mountings = new Set(points.map((p) => COMPONENT_BY_ID[p.componentId].mounting));
  if (mountings.size !== 1) return undefined;
  const [m] = mountings;
  if (m === "teto") return [0.5, -1, 0.7];
  if (m === "piso") return [0.5, 1.2, 0.7];
  const x = points.reduce((s, p) => s + Math.sin(p.rotation), 0);
  const z = points.reduce((s, p) => s + Math.cos(p.rotation), 0);
  const len = Math.hypot(x, z);
  return len < 1e-6 ? undefined : [x / len, 0.35, z / len];
}

const TOOL_HINT: Record<ToolSpec["kind"], string> = {
  propriedades: "Clique: selecionar (Ctrl soma, Shift tira, Tab alterna; ver Configurações › Mouse) · arrastar →: só o que fica inteiro na janela · arrastar ←: tudo o que ela toca · botão do meio: deslocar a vista · botão direito sobre ponto ou trecho: arrastar para mover (setas também; no 3D, Alt = vertical) · 3D: botão direito no vazio gira · duplo clique em texto: editar · Esc: limpar",
  locacao: "Clique na planta para locar · Esc cancela",
  tracado: "Clique para inserir vértices · duplo clique ou Enter termina · Esc cancela",
  circuitos: "Selecione pontos na vista e atribua ao circuito",
  calc: "Selecione um segmento para aproveitar comprimento e dimensão",
  quantitativos: "Clique em uma linha para localizar os elementos",
  interferencias: "Clique em uma interferência para enquadrá-la",
  pranchas: "Folhas com as vistas de Documentação · roda do mouse: zoom · arrastar: mover · duplo clique: abrir a vista",
  biblioteca: "Importe elementos de IFC (ou famílias do Revit), confira a configuração e loque-os como qualquer item da biblioteca",
  programa: "Defina as instalações por tipo de equipamento e por ambiente e gere os pontos no modelo",
  vinculos: "Modelos de outras disciplinas sobrepostos ao principal, pelas coordenadas do projeto",
  coordenadas: "Ponto base, survey point, sistema de referência e norte do projeto",
  instalacoes: "Medidas de cada forma de instalação dos eletrodutos neste empreendimento",
  perfil: "Torres, pavimentos comuns ou por torre, alturas e cotas do empreendimento",
  visibilidade: "O que fica oculto em todas as vistas, folhas e no 3D: modelos IFC, tipos de elemento, sistemas e elementos",
  grupos: "Conjuntos de pontos e trechos repetidos (banheiro, apartamento ou pavimento tipo): editar uma cópia atualiza as demais",
  desenho: "Siga as instruções sobre a planta · Enter conclui · Esc cancela",
  gestao: "Codificação ISO 19650, revisões, estados e emissões (GRD) das folhas e dos modelos",
  fundos: "Plantas DWG/DXF de fundo por pavimento: camadas visíveis, camadas de parede (encaixe), posição e unidade",
  externos: "Tomadas, interruptores, força e luminárias de IFC e DWG externos trocados pelos elementos do app",
  luminotecnico: "Iluminância por ambiente com os arquivos IES/LDT dos fabricantes",
  cfd: "Caso OpenFOAM do ambiente: escoamento do ar e temperatura com os terminais do projeto",
  arq: "Desenhe na planta (encaixe e ortogonal valem) · Enter ou botão direito termina · Esc volta a Selecionar",
};

/** Plantas desenhadas em segundo plano (cabem na memória de plantas) e a pausa do usuário antes. */
const PREWARM_MAX = 40;
const PREWARM_IDLE_MS = 1500;

export function App() {
  const viewerHost = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const openContextRef = useRef<(id: number | null, x: number, y: number) => void>(() => {});
  const modelRef = useRef<LoadedModel | null>(null);
  /** Modelo principal (o IFC aberto). O app trabalha com o federado: principal + vínculos visíveis. */
  const [hostModel, setModel] = useState<LoadedModel | null>(null);
  const [linkData, setLinkData] = useState<Map<string, LinkData>>(() => new Map());
  const [linkStatus, setLinkStatus] = useState<Record<string, string>>({});
  const linkSlot = useRef(1);
  const [fileName, setFileName] = useState<string | null>(null);
  /** Janela "Novo projeto a partir de DWG/DXF". */
  const [dwgDialog, setDwgDialog] = useState(false);
  const [pecasArq, setPecasArq] = useState(false);
  /** Configurações › Atalhos do teclado aberto. */
  const [atalhosOpen, setAtalhosOpen] = useState(false);
  /** Configurações abertas na seção indicada. */
  const [cfgSection, setCfgSection] = useState<ConfigSection | null>(null);
  /** Modo de voo no 3D (W/A/S/D, Q/E; Esc sai). */
  const [flying, setFlying] = useState(false);
  const toggleFlyRef = useRef<() => void>(() => {});
  /** Preferências (unidade de desenho, mouse, impressão). */
  const appPrefs = usePrefs();
  const [progress, setProgress] = useState<string | null>(null);
  const [progressFrac, setProgressFrac] = useState<number | null>(null);
  /** Como o último modelo foi aberto (do cache ou processado, e o tempo). */
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [selection, setSelectionRaw] = useState<number[]>([]);
  /** Travados na vista ativa (Visibilidade nesta vista › cadeado): não entram na seleção. */
  const lockedRef = useRef<{ ids: Set<number>; notify: (n: number) => void }>({ ids: new Set(), notify: () => {} });
  /** Grupos como bloco: id de um membro → todos os ids da sua cópia (null durante a edição do grupo). */
  const blockRef = useRef<Map<number, number[]> | null>(null);
  /** IFC vinculado como bloco: slot do vínculo → todos os ids dos seus elementos. */
  const linkBlockRef = useRef<Map<number, number[]>>(new Map());
  const setSelection = useCallback((next: number[] | ((cur: number[]) => number[])) => {
    setSelectionRaw((cur) => {
      let ids = typeof next === "function" ? next(cur) : next;
      const blocks = blockRef.current;
      if (blocks?.size && ids.some((id) => blocks.has(id))) {
        const all = new Set(ids);
        for (const id of ids) for (const b of blocks.get(id) ?? []) all.add(b);
        if (all.size !== ids.length) ids = [...all];
      }
      const { ids: locked, notify } = lockedRef.current;
      if (!locked.size) return ids;
      const ok = ids.filter((id) => !locked.has(id));
      if (ok.length < ids.length) queueMicrotask(() => notify(ids.length - ok.length));
      return ok.length === ids.length ? ids : ok;
    });
  }, []);
  const [colorMode, setColorMode] = useState<ColorMode>("ifc");

  // Casca: aba superior, ferramenta ativa, vista central, painéis e tema.
  const [top, setTop] = useState<TopTab>("arquivo");
  /** Disciplina de trabalho: escolhida na entrada do aplicativo (a última fica marcada). */
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [lastWorkspace] = useState<Workspace | null>(readWorkspace);
  const [pickingWorkspace, setPickingWorkspace] = useState(true);
  const visibleTabs = useMemo(() => TOP_TABS.filter((t) => tabsFor(workspace ?? "geral").includes(t.id)), [workspace]);
  const toolCounter = useRef(0);
  const [tool, setToolState] = useState<Tool>({ kind: "propriedades", n: 0 });
  /** Disciplina em que a ferramenta foi escolhida (filtra biblioteca e tipos de trecho). */
  const [toolDisc, setToolDisc] = useState<DisciplineTab | null>(null);
  const [view, setView] = useState<View>("3d");
  /** Abas fechadas pelo usuário (reabrem ao abrir uma vista desse tipo, ou pelo "+"). */
  const [closedTabs, setClosedTabs] = useState<TabView[]>([]);
  useEffect(() => {
    if (view !== "vazio") setClosedTabs((c) => (c.includes(view) ? c.filter((x) => x !== view) : c));
  }, [view]);
  const [leftOpen, setLeftOpen] = useState(true);
  /** Coluna esquerda: Propriedades (em cima) e Navegador (embaixo), cada um recolhível. */
  const [propsOpen, setPropsOpen] = useState(true);
  const [browserOpen, setBrowserOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [fitSignal, setFitSignal] = useState(0);

  // Pavimento ativo (planta e prancha), vista 3D isolada e cortes.
  const [storey, setStorey] = useState<string>("");
  /** Nível de laje aberto em cada pavimento (0 = o primeiro). */
  const [subByStorey, setSubByStorey] = useState<Record<string, number>>({});
  const [storeyView, setStoreyView] = useState<string | null>(null);
  /** Edição de um grupo em andamento (cópia sendo editada). */
  const [groupEdit, setGroupEdit] = useState<GroupEdit | null>(null);
  const [editorCut, setEditorCut] = useState(1.2);
  const [section, setSection] = useState<SectionState>(NO_SECTION);
  const [sectionOpen, setSectionOpen] = useState(false);

  // Famílias do Revit importadas: carregadas na abertura; mudanças redesenham o app.
  useEffect(() => void loadFamilyLibrary(), []);
  const libraryVersion = useSyncExternalStore(onLibraryChange, getLibraryVersion, getLibraryVersion);

  const store = usePointsStore();
  const groupBlockMap = useMemo(
    () => (store.groups.instances.length ? groupBlocks(store.groups, store.points, store.runs, segmentElementId) : null),
    [store.groups, store.points, store.runs],
  );
  blockRef.current = groupEdit ? null : groupBlockMap;
  /** Projeto antes de abrir a edição do grupo: "Cancelar" volta a ele (nada da edição fica). */
  const groupSnapRef = useRef<{ points: typeof store.points; runs: typeof store.runs; groups: typeof store.groups } | null>(null);
  const startGroupEdit = useCallback(
    (e: GroupEdit | null) => {
      groupSnapRef.current = e ? { points: store.points, runs: store.runs, groups: store.groups } : null;
      setGroupEdit(e);
    },
    [store.points, store.runs, store.groups],
  );
  /**
   * Edição do grupo em ambiente próprio (como o editor de grupos/famílias do Revit): só os pontos e
   * trechos do grupo (e os criados durante a edição) ficam à vista; as demais instalações saem.
   */
  const groupEditHidden = useMemo(() => {
    if (!groupEdit) return null;
    const inst = store.groups.instances.find((i) => i.id === groupEdit.instanceId);
    const keep = new Set(inst?.members ?? []);
    const out = new Set<number>();
    for (const p of store.points) if (!keep.has(p.guid) && groupEdit.start.has(p.guid)) out.add(p.id);
    for (const r of store.runs) if (!keep.has(r.guid) && groupEdit.start.has(r.guid)) r.vertices.slice(1).forEach((_, i) => out.add(segmentElementId(r.id, i)));
    return out;
  }, [groupEdit, store.groups, store.points, store.runs]);
  /**
   * Seleção com uma cópia de grupo (o bloco inteiro), e os pontos/trechos soltos selecionados junto
   * (que podem ser acrescentados ao grupo).
   */
  const selectedBlock = useMemo(() => {
    if (!groupBlockMap || !selection.length) return null;
    const ids = new Set(selection);
    const guids = new Set<string>();
    for (const p of store.points) if (ids.has(p.id)) guids.add(p.guid);
    const runIds = new Set(selection.map(runIdOfElement).filter((x): x is number => x != null));
    for (const r of store.runs) if (runIds.has(r.id)) guids.add(r.guid);
    const insts = new Set<string>();
    const loose: string[] = [];
    for (const g of guids) {
      const i = instanceOfGuid(store.groups, g);
      if (i) insts.add(i.id);
      else loose.push(g);
    }
    if (insts.size !== 1) return null;
    const inst = store.groups.instances.find((i) => i.id === [...insts][0])!;
    // O bloco inteiro precisa estar na seleção.
    const block = groupBlockMap.get(selection.find((id) => groupBlockMap.has(id))!) ?? [];
    if (!block.every((id) => ids.has(id))) return null;
    return { instanceId: inst.id, name: store.groups.types.find((t) => t.id === inst.typeId)?.name ?? "", loose };
  }, [groupBlockMap, selection, store.points, store.runs, store.groups]);
  const fedLinks = useMemo(
    () => store.links.filter((m) => linkData.has(m.id)).map((meta) => ({ meta, data: linkData.get(meta.id)! })),
    [store.links, linkData],
  );
  const model = useMemo(() => (hostModel ? federate(hostModel, fedLinks) : null), [hostModel, fedLinks]);
  // Pavimento dos pontos das cópias de unidade tipo.
  if (model) setUnitLevels(model.storeyLevels);
  /** Coordenadas efetivas do projeto: as do IFC principal ou as informadas no projeto. */
  const georef = useMemo(() => (hostModel ? effectiveGeoref(hostModel.georef, store.georef) : EMPTY_GEOREF), [hostModel, store.georef]);
  // ---- Vistas: Trabalho / Documentação, vistas 3D e folhas ----------------------------------
  /** Planta aberta: "trab" ou "doc" do pavimento atual, ou "view:<id>" (ampliação, corte, planta extra). */
  const [planKey, setPlanKey] = useState<string>(DEFAULT_PLAN_KEY);
  /** Plantas de trabalho: tipo (piso/teto) e vigas — as de documentação guardam isso na própria vista. */
  const [workDisplay, setWorkDisplay] = useState<Pick<ViewDef, "planType" | "showBeams" | "showBeamText" | "mepStyle" | "realSymbols">>({ planType: "piso", showBeams: true, showBeamText: true, mepStyle: "simbolica" });
  const [view3dId, setView3dId] = useState<string | null>(null);
  // ---- Fluxogramas (vistas do tipo "fluxograma") ----
  const [flowId, setFlowId] = useState<string | null>(null);
  const [flowSel, setFlowSel] = useState<FlowSel>(null);
  const [flowMode, setFlowMode] = useState<FlowMode>({ kind: "sel" });
  const openFlowsRef = useRef<(sys?: FlowSystem) => void>(() => {});
  const newFlowRef = useRef<(sys?: FlowSystem) => void>(() => {});
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [moveMode, setMoveMode] = useState(false);
  const [snapshots, setSnapshots] = useState<Map<string, { href: string; aspect: number; worldWidth?: number }>>(() => new Map());
  /** Vista pelo id (as plantas de documentação existem mesmo sem terem sido alteradas). */
  const resolveView = useCallback(
    (id: string): ViewDef | null => store.views.find((v) => v.id === id) ?? floorPlanOfId(store.views, id),
    [store.views],
  );
  const resolveViewRef = useRef(resolveView);
  resolveViewRef.current = resolveView;
  // Vistas 3D do navegador (geral e de cada pavimento): têm propriedades como as outras; a
  // definição só é gravada no projeto quando alguma propriedade muda.
  const builtin3dId = storeyView ? `${BUILTIN_3D_PREFIX}pav:${storeyView}` : `${BUILTIN_3D_PREFIX}geral`;
  const view3dDef: ViewDef | null = view3dId
    ? (store.views.find((v) => v.id === view3dId) ?? null)
    : (store.views.find((v) => v.id === builtin3dId) ?? { id: builtin3dId, name: storeyView ?? "Geral", kind: "3d", section: "trabalho", storey: storeyView ?? undefined, scale: 100 });
  /** Ações de folhas da faixa (definidas mais abaixo, depois das funções de folha). */
  const sheetActionRef = useRef<((a: "nova" | "plantas") => void) | null>(null);
  const georefRef = useRef(georef);
  georefRef.current = georef;
  const linksRef = useRef(store.links);
  linksRef.current = store.links;
  // Alinhamento do vínculo (ou o survey point do projeto) mudou: reposiciona a partir do arquivo lido.
  useEffect(() => {
    if (!hostModel) return;
    let changed = false;
    const next = new Map(linkData);
    for (const m of store.links) {
      const d = linkData.get(m.id);
      if (!d) continue;
      const align = m.align ?? DEFAULT_ALIGN;
      if (d.alignKey === alignKey(align, georef.map)) continue;
      next.set(m.id, prepareLink(m.id, d.slot, d.raw, hostModel, align, georef.map));
      changed = true;
    }
    if (changed) setLinkData(next);
  }, [hostModel, store.links, linkData, georef]);
  const [hostPath, setHostPath] = useState<string | null>(null);
  const files = useProjectFiles(
    store,
    model,
    fileName,
    (opened) => {
      setSelection([]);
      // Projeto aberto: mostra a planta do pavimento com mais pontos (e não o 3D geral do modelo).
      const count = new Map<string, number>();
      for (const p of opened.points) if (p.storey) count.set(p.storey, (count.get(p.storey) ?? 0) + 1);
      const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (best) {
        setStorey(best);
        setView("planta");
        // Abre na planta geral de trabalho (padrão de todos os pavimentos).
        setPlanKey(DEFAULT_PLAN_KEY);
      }
    },
    hostPath,
  );
  /** Editor de elementos aberto (novo ou edição de um elemento criado no app). */
  const [designing, setDesigning] = useState<ElementDesign | null>(null);
  const pointElements = useMemo(() => store.points.map(pointToElement), [store.points]);
  const runElementList = useMemo(() => (model ? runElements(store.runs, model.storeyLevels) : []), [store.runs, model]);
  const boxes = useMemo(() => pullBoxes(store.runs, store.points, undefined, store.installSettings), [store.runs, store.points, store.installSettings]);
  const boxElementList = useMemo(() => (model ? boxElements(boxes, store.runs, model.storeyLevels) : []), [boxes, store.runs, model]);
  // Arquitetura e estrutura modeladas no app: entram como elementos de modelo (plantas, cortes, 3D).
  const archPieces = useMemo(() => (model ? buildArch(store.arch, model.coordinates) : []), [store.arch, model]);
  const archInfos = useMemo(() => archPieces.map((p) => p.info), [archPieces]);
  const archMeshes = useMemo(() => (model ? archPieces.map((p) => worldMesh(p, model.coordinates)) : []), [archPieces, model]);
  /** Modelo das plantas, cortes e folhas: o IFC (com vínculos) mais a arquitetura/estrutura do app. */
  const planModel = useMemo(
    () => (model && archPieces.length ? { ...model, elements: [...model.elements, ...archInfos], meshes: [...model.meshes, ...archMeshes] } : model),
    [model, archPieces, archInfos, archMeshes],
  );
  const allElements = useMemo(
    () => (model ? [...model.elements, ...archInfos, ...pointElements, ...runElementList, ...boxElementList] : []),
    [model, archInfos, pointElements, runElementList, boxElementList],
  );
  const elementById = useMemo(() => new Map(allElements.map((e) => [e.expressID, e])), [allElements]);
  // ---- Visibilidade (geral e por vista) ------------------------------------------------------
  const slotToLink = useMemo(() => new Map(fedLinks.map((l) => [l.data.slot, l.meta.id])), [fedLinks]);
  const linkBlocks = useMemo(() => {
    // Cada IFC é um bloco: o modelo principal (chave 0) e cada vínculo (chave = slot).
    const m = new Map<number, number[]>();
    for (const e of model?.elements ?? []) {
      const slot = ifcBlockOf(e.expressID);
      if (slot == null) continue;
      const l = m.get(slot);
      if (l) l.push(e.expressID);
      else m.set(slot, [e.expressID]);
    }
    return m;
  }, [model]);
  linkBlockRef.current = linkBlocks;
  /** Seleção atual de um vínculo: o bloco inteiro ou um elemento só (somente leitura). */
  const selectedLink = useMemo(() => {
    const slot = selection.length ? ifcBlockOf(selection[0]) : null;
    if (slot == null || !selection.every((id) => ifcBlockOf(id) === slot)) return null;
    const meta = fedLinks.find((l) => l.data.slot === slot)?.meta;
    const block = linkBlocks.get(slot) ?? [];
    return {
      host: slot === 0,
      name: slot === 0 ? (fileName ?? "modelo principal") : (meta?.name ?? "vínculo"),
      whole: selection.length === block.length && selection.length > 1,
      count: block.length,
    };
  }, [selection, fedLinks, linkBlocks, fileName]);
  /** Modelo de um elemento: principal, vínculo (id) ou instalações do projeto. */
  const modelOf = useCallback((id: number) => (id < 0 ? MODEL_PROJECT : linkSlotOf(id) ? (slotToLink.get(linkSlotOf(id)) ?? "vinculo") : MODEL_HOST), [slotToLink]);
  const visibilityCatalog = useMemo<VisibilityCatalog>(() => {
    const count = new Map<string, number>();
    for (const e of allElements) count.set(modelOf(e.expressID), (count.get(modelOf(e.expressID)) ?? 0) + 1);
    return {
      models: [
        { key: MODEL_HOST, label: `Modelo principal${fileName ? ` (${fileName})` : ""}`, count: count.get(MODEL_HOST) ?? 0 },
        ...fedLinks.map((l) => ({ key: l.meta.id, label: `Vínculo: ${l.meta.name}`, count: count.get(l.meta.id) ?? 0 })),
        { key: MODEL_PROJECT, label: "Criados no app (instalações, arquitetura e estrutura)", count: count.get(MODEL_PROJECT) ?? 0 },
      ],
      elements: allElements,
      grids: gridTags(planModel?.grids ?? model?.grids ?? []),
    };
  }, [allElements, fedLinks, modelOf, fileName, planModel?.grids, model?.grids]);
  /** Ids ocultos numa vista (regras da vista e gerais). */
  const fixtureRule = useMemo<HideRules | null>(() => {
    const ids = [...idsSubstituidos(allElements, store.archFixtures, store.points), ...ifcSubstituidos(allElements, store.eletricaExterna, store.points)];
    return ids.length ? { elements: ids.map(elementKey) } : null;
  }, [allElements, store.archFixtures, store.eletricaExterna, store.points]);
  const hiddenFor = useCallback((v: ViewDef | null) => hiddenIds(allElements, modelOf, store.visibility, v?.hidden, fixtureRule), [allElements, modelOf, store.visibility, fixtureRule]);
  /** Ids transparentes numa vista (regras da vista e gerais). */
  const ghostFor = useCallback((v: ViewDef | null) => ghostIds(allElements, store.visibility, v?.hidden), [allElements, store.visibility]);
  const connected = useMemo(() => connectedPairs(store.runs, store.points), [store.runs, store.points]);
  const meshById = useMemo(() => new Map(planModel?.meshes.map((m) => [m.expressID, m]) ?? []), [planModel]);

  const chooseTool = useCallback(
    (spec: ToolSpec, disc: DisciplineTab | null = null) => {
      setToolState({ ...spec, n: ++toolCounter.current } as Tool);
      setToolDisc(disc);
      if (spec.kind === "pranchas") setView("prancha");
      else if (spec.kind === "locacao" || spec.kind === "tracado" || spec.kind === "arq") setView("planta");
      // Medir funciona na planta, nos cortes e no 3D: fica na vista atual (da folha vai para a planta).
      else if (spec.kind === "desenho" && isMeasureCmd(spec.cmd)) setView((v) => (v === "prancha" || v === "vazio" ? "planta" : v));
      else if (spec.kind === "desenho" && spec.cmd !== "corte-selecao") setView("planta");
      setRightOpen(true);
    },
    [],
  );

  const chooseTop = useCallback(
    (t: TopTab) => {
      setTop(t);
      // Arquivo mantém a ferramenta (salvar no meio da edição); as demais abas começam pela consulta.
      if (t === "pranchas") chooseTool({ kind: "pranchas" });
      else if (t === "programa" && t !== top) chooseTool({ kind: "programa", section: "ambientes" });
      else if (t !== "arquivo" && t !== top) chooseTool({ kind: "propriedades" });
    },
    [chooseTool, top],
  );

  const chooseWorkspace = useCallback(
    (w: Workspace) => {
      setWorkspace(w);
      setPickingWorkspace(false);
      try {
        localStorage.setItem(WORKSPACE_KEY, w);
      } catch {
        /* armazenamento indisponível */
      }
      // Abre no menu da disciplina (Geral: no Arquivo); menu atual fora da disciplina volta ao Arquivo.
      const own = WORKSPACES.find((x) => x.id === w)?.tab;
      if (own) chooseTop(own);
      else if (!tabsFor(w).includes(top)) chooseTop("arquivo");
    },
    [chooseTop, top],
  );

  // ---- Tema ------------------------------------------------------------------
  useEffect(() => {
    document.documentElement.dataset.theme = theme === "escuro" ? "dark" : "light";
    viewerRef.current?.setTheme(theme === "escuro");
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* armazenamento indisponível */
    }
  }, [theme]);

  // ---- Planta 2D e prancha ---------------------------------------------------
  const planAvailable = useMemo(() => DISCIPLINES.map((d) => d.id).filter((d) => allElements.some((e) => e.discipline === d)), [allElements]);
  useEffect(() => {
    if (!model) return;
    // Os níveis do mesmo andar (osso, acabado, forro) abrem o pavimento principal.
    if (model.storeys.includes(storey)) {
      const main = principalOf(model.storeyLevels, storey);
      if (main !== storey) setStorey(main);
      return;
    }
    // Pavimento padrão: o que tem mais pontos e trechos; senão, o que tem mais paredes.
    const score = new Map<string, number>();
    const add = (st: string, n: number) => {
      const k = principalOf(model.storeyLevels, st);
      score.set(k, (score.get(k) ?? 0) + n);
    };
    for (const p of store.points) if (p.storey) add(p.storey, 10);
    for (const e of model.elements) if (e.storey && e.ifcType.startsWith("IFCWALL")) add(e.storey, 1);
    const best = [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? model.storeys[0] ?? "";
    setStorey(best);
  }, [model, storey, store.points]);

  const titleBlocks = useTitleBlocks();
  const officeLogo = useOfficeLogo();
  const activeSheet = store.sheets.find((x) => x.id === sheetId) ?? null;
  /** Andares do modelo: os níveis do mesmo andar (osso, acabado, forro) viram um só pavimento. */
  // Pavimentos pelo conteúdo do modelo (paredes e lajes de piso de cada nível) e pelos ajustes do
  // usuário; o agrupamento passa a valer em todo o app (plantas, pontos, filtros).
  const floors = useMemo(() => {
    if (!model) return [];
    const g = analyzeFloors(model.storeyLevels, model.elements, store.floorMap);
    setFloorGroups(model.storeyLevels, g);
    return g;
  }, [model, store.floorMap]);
  /** Níveis de cada andar (o primeiro é a planta do pavimento; os demais, níveis extras). */
  const floorLevels = useMemo(() => {
    const m = new Map<string, { sub: number; label: string }[]>();
    if (!model) return m;
    for (const f of floors) {
      const subs = floorSubLevels(model.elements, model.storeyLevels, f.principal);
      m.set(f.principal, subs.map((y, i) => ({ sub: i, label: fmtLevel(model.coordinates.worldToIfc([0, y, 0])[2]) })));
    }
    return m;
  }, [model, floors]);
  /** Níveis extras criados pelo usuário: os que têm alguma planta gravada no projeto. */
  const extraSubs = useMemo(() => {
    const set = new Set<string>();
    for (const v of store.views) {
      const p = parseFloorPlanId(v.id);
      if (p && p.sub > 0) set.add(`${p.storey}::${p.sub}`);
    }
    return set;
  }, [store.views]);
  /** Pavimentos do navegador: um por andar e, quando o usuário cria, os níveis extras do andar. */
  const floorEntries = useMemo<FloorEntry[]>(() => {
    const out: FloorEntry[] = [];
    for (const f of floors) {
      const subs = floorLevels.get(f.principal) ?? [];
      for (const { sub, label } of subs)
        if (sub === 0 || extraSubs.has(`${f.principal}::${sub}`) || (f.principal === storey && sub === (subByStorey[storey] ?? 0)))
          out.push({ storey: f.principal, sub, name: f.name, levelLabel: sub > 0 ? label : null });
    }
    return out;
  }, [floors, floorLevels, extraSubs, storey, subByStorey]);
  /** Vistas de documentação que podem ir para as folhas. */
  const docViews = useMemo(
    () => [
      ...floorEntries.flatMap((f) => [docPlanOf(store.views, f.storey, "piso", f.sub, f.levelLabel ?? undefined), docPlanOf(store.views, f.storey, "teto", f.sub, f.levelLabel ?? undefined), docPlanOf(store.views, f.storey, "geral", f.sub, f.levelLabel ?? undefined)]),
      // Qualquer vista pode ir para a folha: ampliações, cortes, isométricos, 3D e plantas à parte (de trabalho ou documentação).
      ...store.views.filter((v) => !isFloorPlanId(v.id) && v.kind !== "fluxograma"),
    ],
    [floorEntries, store.views],
  );
  // ---- Gestão da informação (ISO 19650) ----
  /** Disciplinas com modelo (IFC) no projeto: as marcadas no projeto, as com pontos/trechos e as da arquitetura/estrutura. */
  const modelDisciplines = useMemo(
    () => [...new Set([...store.disciplines, ...disciplinesInUse(store.points, store.runs), ...store.arch.map(archDiscipline)])],
    [store.disciplines, store.points, store.runs, store.arch],
  );
  /** Nível (pelo pavimento da primeira vista) e disciplina padrão do código de uma folha. */
  const sheetDefaults = useCallback(
    (sh: SheetDef) => {
      const v = sh.viewports[0] ? resolveView(sh.viewports[0].viewId) : null;
      const levels = model ? model.storeyLevels.map((l) => ({ name: l.name, level: model.coordinates.worldToIfc([0, l.level, 0])[2] })) : [];
      const nivel = levelCode(v?.storey ?? null, levels);
      const ds = store.disciplines.length ? store.disciplines : modelDisciplines;
      return { nivel, disciplina: ds.length === 1 ? DISCIPLINE_CODE[ds[0]] : "MP" };
    },
    [resolveView, model, store.disciplines, modelDisciplines],
  );
  /** Monta uma folha (qualquer uma: a aberta, ou as enviadas ao CDE). */
  /** Contexto do modelo para desenhar as vistas das folhas (não depende do carimbo nem das folhas). */
  const sheetCtx = useMemo<ModelContext | null>(() => {
    if (!model) return null;
    return {
      elements: planModel?.elements ?? model.elements,
      meshes: meshById,
      cs: model.coordinates,
      storeyLevels: model.storeyLevels,
      points: store.points,
      runs: store.runs,
      spaces: model.spaces,
      boxes,
      installSettings: store.installSettings,
      drafts: store.drafts,
      views: store.views,
      projectDisciplines: store.disciplines,
      hidden: hiddenFor,
      ghost: ghostFor,
      doors: store.doors,
      underlays: store.underlays,
      basePoint: store.basePoint,
      grids: model.grids,
      visibility: store.visibility,
    };
  }, [model, planModel, meshById, store.points, store.runs, boxes, store.installSettings, store.drafts, store.views, store.disciplines, hiddenFor, ghostFor, store.doors, store.underlays, store.basePoint, store.visibility]);
  /** Desenhos das vistas já montados: editar o carimbo ou mover a vista na folha não refaz a planta. */
  const sheetDrawingCache = useRef<{ ctx: ModelContext | null; byView: Map<string, { view: ViewDef; d: PlanDrawing | null; angle: number | null }> }>({ ctx: null, byView: new Map() });
  const renderSheet = useCallback((sheet: SheetDef) => {
    const ctx = sheetCtx;
    if (!model || !ctx) return null;
    const cache = sheetDrawingCache.current;
    if (cache.ctx !== ctx) {
      cache.ctx = ctx;
      cache.byView.clear();
    }
    const drawings = new Map<string, PlanDrawing>();
    const vps: SheetViewport[] = [];
    let sheetAngle: number | null = null;
    for (const vp of sheet.viewports) {
      const v = resolveView(vp.viewId);
      if (!v) continue;
      if (v.kind === "3d") {
        const snap = snapshots.get(v.id);
                // Axonométrica: o tamanho na folha vem da escala da vista (largura da imagem no modelo).
        const widthMm = v.projection === "axonometrica" && snap?.worldWidth ? (snap.worldWidth * 1000) / v.scale : (vp.widthMm ?? 150);
        vps.push({ id: v.id, title: viewTitle(v), subtitle: viewSubtitle(v), image: snap ? { href: snap.href, aspect: snap.aspect, widthMm } : undefined, pos: vp.pos });
        continue;
      }
      let hit = cache.byView.get(v.id);
      if (!hit || hit.view !== v) {
        let d = viewDrawing(v, ctx);
        let angle: number | null = null;
        // Plantas giradas (maior eixo na horizontal ou ângulo escolhido): a folha mostra igual à tela.
        if (d && (v.kind === "planta" || v.kind === "ampliacao")) {
          const a = (d.autoAngle != null && (v.rotation == null || v.rotation === "auto") ? d.autoAngle : viewAngle(v.rotation, d.prims)) + turnsAngle(v.rotationTurns);
          if (a) {
            const prims = transformPrims(d.prims, displayTransform([0, 0], a));
            d = { ...d, prims, bounds: boundsOf(prims) };
          }
          angle = a;
        }
        hit = { view: v, d, angle };
        cache.byView.set(v.id, hit);
      }
      const d = hit.d;
      if (!d) continue;
      if ((v.kind === "planta" || v.kind === "ampliacao") && sheetAngle == null) sheetAngle = hit.angle;
      drawings.set(v.id, d);
      vps.push({ id: v.id, title: viewTitle(v), subtitle: viewSubtitle(v), drawing: d, pos: vp.pos });
    }
    const def = sheetDefaults(sheet);
    const meta = hasCoding(store.cde.coding) ? sheetDocMeta(sheet, store.sheets.indexOf(sheet), def.nivel, def.disciplina) : null;
    const info = {
      ...sheet.info,
      conteudo: sheet.info.conteudo || sheet.name,
      ...(meta ? { codigo: docCode(store.cde.coding, meta), revisao: meta.revisao, estado: STATE_LABEL[meta.estado], finalidade: meta.finalidade } : {}),
    };
    // Carimbo padronizado: globais do projeto + folha; escala pelas vistas (na montagem da folha).
    const revs = sheet.stamp?.revisoes ?? [];
    const stamp = {
      values: (() => {
        // Folhas antigas (campos Projeto/Conteúdo/Folha…): servem de padrão para o carimbo com campos.
        const s0 = sheet.stamp ?? {};
        const v = stampValues(
          { ...store.stamp, empreendimento: store.stamp.empreendimento || sheet.info.projeto || undefined },
          { ...s0, titulo1: s0.titulo1 || info.conteudo, folha: s0.folha || sheet.info.folha || undefined, responsavel: s0.responsavel || sheet.info.responsavel || undefined },
          { escala: "", arquivo: meta ? `${docCode(store.cde.coding, meta)}-${revs[revs.length - 1]?.rev ?? meta.revisao}` : undefined },
        );
        return { ...v, revisao: v.revisao || info.revisao || "" };
      })(),
      revisions: revs,
      logos: { logoCliente: store.stamp.logoCliente, logoEscritorio: officeLogo ?? undefined },
    };
    const result = renderSheetViews(vps, sheet.format, { ...info, stamp }, titleBlocks.find((t) => t.id === sheet.titleBlockId) ?? DEFAULT_TITLE_BLOCK, sheetAngle ? (georef.trueNorthDeg ?? 0) + (sheetAngle * 180) / Math.PI : georef.trueNorthDeg, { folds: sheet.folds, caption: sheet.caption, legend: sheet.legend, legendCols: sheet.legendCols, legendAlign: sheet.legendAlign });
    return { result, drawings };
  }, [model, sheetCtx, resolveView, snapshots, titleBlocks, georef.trueNorthDeg, store.cde, store.sheets, sheetDefaults, store.stamp, officeLogo, appPrefs.unit, appPrefs.dimDecimals]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheetRender = useMemo(() => (view === "prancha" && activeSheet ? renderSheet(activeSheet) : null), [view, activeSheet, renderSheet]);
  // Plantas prontas em segundo plano: depois de abrir o modelo, quando o usuário para de mexer, o
  // modelo cortado de cada planta (pavimentos, vistas das folhas e de documentação) é desenhado uma
  // a uma e guardado (memória e disco); a primeira troca de vista ou folha já abre pronta.
  useEffect(() => {
    const ctx = sheetCtx;
    if (!ctx) return;
    const seen = new Set<string>();
    const queue: ViewDef[] = [];
    const add = (v: ViewDef | null) => {
      if (v && (v.kind === "planta" || v.kind === "ampliacao") && !seen.has(v.id) && queue.length < PREWARM_MAX) {
        seen.add(v.id);
        queue.push(v);
      }
    };
    for (const f of floorEntries) add(floorPlanOf(store.views, "trabalho", "piso", f.storey, f.sub, f.levelLabel ?? undefined));
    for (const sh of store.sheets) for (const vp of sh.viewports) add(resolveView(vp.viewId));
    for (const v of docViews) add(v);
    let lastInput = performance.now();
    const touch = () => (lastInput = performance.now());
    const evs = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    for (const e of evs) window.addEventListener(e, touch, { passive: true });
    let timer = 0;
    let made = 0;
    const step = () => {
      // Só com o usuário parado há um tempo: cada planta pode levar alguns segundos.
      const idle = performance.now() - lastInput;
      if (idle < PREWARM_IDLE_MS) {
        timer = window.setTimeout(step, PREWARM_IDLE_MS - idle + 50);
        return;
      }
      const v = queue.shift();
      if (!v) {
        if (made) console.info(`Plantas prontas em segundo plano: ${made}`);
        return;
      }
      try {
        if (prewarmViewBase(v, ctx)) made++;
      } catch (e) {
        console.warn("Planta em segundo plano:", v.name, e);
      }
      timer = window.setTimeout(step, 30);
    };
    timer = window.setTimeout(step, PREWARM_IDLE_MS);
    return () => {
      window.clearTimeout(timer);
      for (const e of evs) window.removeEventListener(e, touch);
    };
  }, [sheetCtx, floorEntries, docViews, store.views, store.sheets, resolveView]);
  /** Arquivo de um documento para o CDE: folha em PDF (no navegador, SVG) ou o IFC da disciplina. */
  const makeCdeFile = useCallback(
    async (docId: string): Promise<{ name: string; bytes: Uint8Array; contentType: string } | null> => {
      if (!model) return null;
      const coded = hasCoding(store.cde.coding);
      if (docId.startsWith("modelo:")) {
        const d = docId.slice(7) as Discipline;
        const sel = filterByDisciplines(store.points, store.runs, store.circuits, new Set([d]));
        const text = exportPointsIfc(sel.points, {
          modelName: fileName,
          storeys: model.storeyLevels,
          cs: model.coordinates,
          runs: sel.runs,
          circuits: sel.circuits,
          georef,
          title: DISCIPLINE_BY_ID[d].label,
          arch: store.arch,
          archOnly: (e) => archDiscipline(e) === d,
        });
        const name = coded ? docFileName(store.cde.coding, modelDocMeta(store.cde, d), "ifc") : `${(fileName ?? "modelo").replace(/\.(ifc|sebmod)$/i, "")}-${d}.ifc`;
        return { name, bytes: new TextEncoder().encode(text), contentType: "application/x-step" };
      }
      const sheet = store.sheets.find((x) => x.id === docId);
      const r = sheet ? renderSheet(sheet) : null;
      if (!sheet || !r) return null;
      const def = sheetDefaults(sheet);
      const meta = sheetDocMeta(sheet, store.sheets.indexOf(sheet), def.nivel, def.disciplina);
      const base = coded ? `${docCode(store.cde.coding, meta)}_${meta.revisao}` : sheet.name;
      if (desktop?.pdfBytes) {
        const f = SHEETS[sheet.format];
        return { name: `${base}.pdf`, bytes: await desktop.pdfBytes({ defaultName: `${base}.pdf`, svg: r.result.svg, widthMm: f.w, heightMm: f.h }), contentType: "application/pdf" };
      }
      return { name: `${base}.svg`, bytes: new TextEncoder().encode(r.result.svg), contentType: "image/svg+xml" };
    },
    [model, store, fileName, georef, renderSheet, sheetDefaults],
  );

  const allSystems = useMemo(
    () =>
      [...new Set([...(model?.systems ?? []), ...store.points.map((p) => p.system), ...store.runs.map((r) => r.system)].filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [model, store.points, store.runs],
  );
  const getProperties = useCallback(
    (id: number) => {
      const archId = archIdOf(id);
      if (archId != null) {
        const a = store.arch.find((x) => x.id === archId);
        return a ? archProperties(a, store.arch) : [];
      }
      const runId = runIdOfElement(id);
      if (runId != null) {
        const r = store.runs.find((x) => x.id === runId);
        return r ? runProperties(r) : [];
      }
      const boxIndex = boxIndexOf(id);
      if (boxIndex != null) {
        const b = boxes.find((x) => x.index === boxIndex);
        return b ? boxProperties(b, store.runs) : [];
      }
      if (id < 0) {
        const p = store.points.find((x) => x.id === id);
        return p ? pointProperties(p) : [];
      }
      return model?.getProperties(id) ?? [];
    },
    [model, store.points, store.runs, store.arch, boxes],
  );

  // ---- Visualizador --------------------------------------------------------
  useEffect(() => {
    const viewer = new Viewer(viewerHost.current!);
    viewerRef.current = viewer;
    viewer.setTheme(readTheme() === "escuro");
    viewer.setMousePrefs(getPrefs().mouse);
    viewer.onFlyChange = (on) => setFlying(on);
    // Mouse + teclado (Configurações › Mouse): o que há sob o cursor e enquadrar.
    const unreg = registerMouseView(viewerHost.current!, { pickAt: (x, y) => viewer.pick(x, y), pickAll: (x, y) => viewer.pickAll(x, y), fit: () => viewer.fitTo() });
    return () => {
      unreg();
      viewer.dispose();
    };
  }, []);

  // Clique de seleção. O modo vem das teclas seguradas (Configurações › Mouse): substituir,
  // adicionar (Ctrl), remover (Shift), alternar ou só o elemento do IFC vinculado (Alt).
  const pick = useCallback((id: number | null, mode: PickMode) => {
    // IFC vinculado: o clique seleciona o vínculo inteiro (bloco); "vínculo", só o elemento
    // (para ver as propriedades; vínculos são só leitura). Vínculo travado: nada é selecionado.
    const slot = id != null ? ifcBlockOf(id) : null;
    if (id != null && slot != null) {
      if (mode === "vinculo") return setSelection([id]);
      const block = linkBlockRef.current.get(slot) ?? [id];
      return setSelection((cur) => applyPick(cur, block, mode));
    }
    setSelection((cur) => {
      if (id == null) return mode === "substituir" || mode === "vinculo" ? [] : cur;
      // Membro de grupo: remover/alternar tira o bloco inteiro.
      const block = mode === "remover" || mode === "alternar" ? (blockRef.current?.get(id) ?? [id]) : [id];
      return applyPick(cur, block, mode);
    });
  }, []);
  useEffect(() => {
    viewerRef.current!.onPick = pick;
    viewerRef.current!.onContext = (id, x, y) => openContextRef.current(id, x, y);
    viewerRef.current!.onPickMany = (all, mode) => {
      // A seleção por janela não pega elementos de IFC (principal ou vinculado: são blocos, clique neles).
      const ids = all.filter((id) => ifcBlockOf(id) == null);
      setSelection((cur) => applyPick(cur, ids, mode));
    };
  }, [pick]);

  // Selecionar um segmento destaca o trecho inteiro.
  useEffect(() => {
    const runIds = new Set(selection.map(runIdOfElement).filter((x): x is number => x != null));
    if (!runIds.size) {
      viewerRef.current?.setSelection(selection);
      return;
    }
    const extra = runElementList.filter((e) => runIds.has(runIdOfElement(e.expressID)!)).map((e) => e.expressID);
    viewerRef.current?.setSelection([...new Set([...selection, ...extra])]);
  }, [selection, runElementList]);
  useEffect(() => viewerRef.current?.setColorMode(colorMode), [colorMode]);
  // Cotas presas a pontos: a projeção cena → planta do modelo aberto.
  useEffect(() => {
    const cs = model?.coordinates;
    setDimProjector(cs ? (v) => {
      const p = cs.worldToIfc(v);
      return [p[0], p[1]];
    } : null);
  }, [model]);
  // O 3D fica por baixo das outras vistas: só desenha quando está à vista (economiza GPU a cada clique).
  useEffect(() => viewerRef.current?.setPaused(view !== "3d"), [view]);

  // Pontos locados na cena (recriados também após abrir outro modelo).
  useEffect(() => {
    viewerRef.current?.setPoints(pointVisuals(store.points, store.runs));
  }, [store.points, store.runs, model, libraryVersion]);

  // Trechos na cena: segmentos e conexões.
  useEffect(() => {
    viewerRef.current?.setExtras("runs", runVisuals(store.runs, store.points, boxes, store.installSettings));
  }, [store.runs, store.points, model, boxes, store.installSettings]);

  // Arquitetura e estrutura na cena: como malhas de modelo (blocos, seleção, cores, cortes).
  // Só o que mudou sai e entra de novo; abrir outro modelo limpa a cena (e a lista).
  const archInScene = useRef(new Map<number, string>());
  useEffect(() => {
    archInScene.current.clear();
  }, [hostModel]);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !hostModel) return;
    const sig = (m: (typeof archMeshes)[number]) => {
      let h = m.positions.length;
      for (let i = 0; i < m.positions.length; i += 7) h = (h * 31 + Math.round(m.positions[i] * 1000)) | 0;
      return `${h}|${m.color.join(",")}`;
    };
    const want = new Map(archMeshes.map((m) => [m.expressID, sig(m)]));
    const drop = [...archInScene.current].filter(([id, s]) => want.get(id) !== s).map(([id]) => id);
    if (drop.length) viewer.removeModelMeshes(drop);
    for (const id of drop) archInScene.current.delete(id);
    const fresh = archMeshes.filter((m) => !archInScene.current.has(m.expressID));
    if (fresh.length) {
      const infoOf = new Map(archInfos.map((e) => [e.expressID, e]));
      viewer.addModelMeshes(fresh, (id) => {
        const e = infoOf.get(id);
        return e ? color3d(e, DISCIPLINE_BY_ID[e.discipline].color) : "#9ca3af";
      });
      for (const m of fresh) archInScene.current.set(m.expressID, want.get(m.expressID)!);
    }
  }, [archMeshes, archInfos, hostModel]);

  // Ganchos para testes automatizados da interface (somente em desenvolvimento).
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __mep: { viewer: viewerRef.current, model, store } });
  }, [model, store]);

  // Leitor IFC em segundo plano pronto antes do primeiro arquivo.
  useEffect(() => {
    const t = setTimeout(warmIfcWorker, 300);
    return () => clearTimeout(t);
  }, []);

  const dirtyRef = useRef(false);
  dirtyRef.current = store.dirty && !store.isEmpty;

  // ---- Abertura de arquivos ------------------------------------------------
  /** Abre um IFC como modelo base (somente leitura). Devolve o modelo carregado. */
  const openFile = useCallback(async (file: OpenedFile, opts: { skipConfirm?: boolean } = {}): Promise<LoadedModel | null> => {
    if (!opts.skipConfirm && dirtyRef.current && !window.confirm("Há alterações não salvas neste projeto. Continuar e descartá-las?")) return null;
    setError(null);
    setProgress("Inicializando leitor IFC…");
    // Deixa a interface pintar a mensagem antes do processamento pesado.
    await new Promise((r) => setTimeout(r, 30));
    try {
      modelRef.current?.close();
      // Vínculos do modelo anterior são descartados com ele.
      setLinkData((cur) => {
        cur.forEach((l) => l.raw.close());
        return new Map();
      });
      setLinkStatus({});
      setProgressFrac(null);
      // O arquivo vai para o leitor sem cópia (economiza memória em IFCs grandes).
      const { model: loaded, info } = await loadIfcModel(
        file,
        (stage, f) => {
          setProgress(stage);
          setProgressFrac(f);
        },
        {
          transfer: true,
          // Depois de processado, o modelo é guardado no cache para abrir rápido da próxima vez.
          onCache: (c) =>
            setLoadNote((note) => {
              const base = (note ?? "").split(" · ")[0];
              const tail =
                c.state === "saving"
                  ? `guardando no cache ${Math.round(c.fraction * 100)}% (não feche o app)`
                  : c.state === "saved"
                    ? "guardado no cache: a próxima abertura será rápida"
                    : c.state === "too-large"
                      ? "grande demais para o cache deste computador"
                      : "não foi possível guardar no cache (espaço em disco?)";
              return `${base} · ${tail}`;
            }),
        },
      );
      const secs = info.ms < 100 ? "menos de 0,1" : (info.ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
      setLoadNote((note) => {
        const head = info.fromCache ? `Aberto do cache em ${secs} s` : `Processado em ${secs} s`;
        const tail = note?.includes(" · ") && !info.fromCache ? note.slice(note.indexOf(" · ")) : "";
        return head + tail;
      });
      // Plantas já desenhadas deste IFC (guardadas no disco): abrem sem recortar o modelo de novo.
      setProgress("Lendo as plantas guardadas");
      await new Promise((r) => setTimeout(r, 20));
      enablePlanBaseStore(modelCacheEnabled());
      const saved = modelCacheEnabled() ? await loadPlanBases(loaded.elements, loaded.meshes) : 0;
      if (saved) setLoadNote((note) => `${note ?? ""} · ${saved} planta(s) guardada(s)`);
      setProgress("Montando a vista 3D");
      await new Promise((r) => setTimeout(r, 20));
      modelRef.current = loaded;
      const disciplineOf = new Map(loaded.elements.map((e) => [e.expressID, e.discipline]));
      const byId = new Map(loaded.elements.map((e) => [e.expressID, e]));
      viewerRef.current!.load(loaded.meshes, (id) => {
        const e = byId.get(id);
        const c = DISCIPLINE_BY_ID[disciplineOf.get(id) ?? "outros"].color;
        return e ? color3d(e, c) : c;
      });
      store.reset();
      setPlanKey(DEFAULT_PLAN_KEY);
      setView3dId(null);
      setSheetId(null);
      setSnapshots(new Map());
      setModel(loaded);
      setFileName(file.name);
      setFilters(EMPTY_FILTERS);
      setSelection([]);
      setStoreyView(null);
      setSection(NO_SECTION);
      setView("3d");
      setTop((t) => (t === "arquivo" ? "modelo" : t));
      setHostPath(file.path);
      return loaded;
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "Leitura cancelada.") return null;
      setError(
        /allocation failed|out of memory|memory access out of bounds|Cannot enlarge memory|Aborted\(/i.test(msg)
          ? `memória insuficiente para este IFC (${msg}). Feche outros programas (Revit, navegador) e tente de novo; para arquivos muito grandes, exporte o IFC por partes (por pavimento ou disciplina).`
          : msg,
      );
      return null;
    } finally {
      setProgress(null);
      setProgressFrac(null);
    }
  }, []);

  // Abrir projeto: carrega o IFC base indicado no arquivo (pelo caminho salvo ou pedindo para localizar).
  useEffect(() => {
    setHostLoader(async (name, path, base) => {
      // Projeto feito sobre DWG: o modelo base (só os pavimentos) é gerado de novo.
      if (base) return openFile({ name: baseIfcName(base), path: null, data: new TextEncoder().encode(baseIfc(base)) }, { skipConfirm: true });
      let f = await readIfcPath(path);
      if (!f) {
        if (!window.confirm(`Este projeto usa o modelo IFC "${name ?? "?"}"${path ? ` (${path})` : ""}, que não foi encontrado. Localizar o arquivo?`)) return null;
        f = await openIfc();
      }
      return f ? openFile(f, { skipConfirm: true }) : null;
    });
    return () => setHostLoader(null);
  }, [openFile]);
  const projectFile = useProjectFile();
  useEffect(() => {
    document.title = fileName ? `${projectFile.name ?? "Projeto sem nome"}${store.dirty && !store.isEmpty ? " •" : ""} — ${fileName} — SmartEasyBIM` : "SmartEasyBIM";
  }, [fileName, projectFile.name, store.dirty, store.isEmpty]);

  // ---- Vínculos IFC ----------------------------------------------------------------
  /** Lê um IFC como vínculo do modelo principal. */
  const loadLink = useCallback(
    async (id: string, file: { name: string; data: Uint8Array }) => {
      const host = modelRef.current;
      if (!host) return;
      setLinkStatus((s) => ({ ...s, [id]: "carregando" }));
      await new Promise((r) => setTimeout(r, 20));
      try {
        // Projeto SmartEasyBIM (.seb): instalações do outro projeto montadas com a biblioteca.
        const raw = isSebFile(file.name)
          ? sebLinkModel(JSON.parse(new TextDecoder().decode(file.data)), host.coordinates, host.storeyLevels)
          : (await loadIfcModel(file, undefined, { transfer: true })).model;
        const meta = linksRef.current.find((m) => m.id === id);
        const data = prepareLink(id, linkSlot.current++, raw, host, meta?.align ?? DEFAULT_ALIGN, georefRef.current.map);
        setLinkData((cur) => new Map(cur).set(id, data));
        setLinkStatus((s) => {
          const { [id]: _drop, ...rest } = s;
          return rest;
        });
      } catch (e) {
        setLinkStatus((s) => ({ ...s, [id]: `erro: ${e instanceof Error ? e.message : e}` }));
      }
    },
    [],
  );

  const addLinks = useCallback(async () => {
    const files = await openIfcMany();
    for (const f of files) {
      const id = `lk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const meta: LinkMeta = { id, name: f.name, path: f.path, discipline: "auto", visible: true, translucent: false };
      store.setLinks((l) => [...l, meta]);
      await loadLink(id, f);
    }
  }, [store, loadLink]);

  const removeLink = useCallback(
    (id: string) => {
      store.setLinks((l) => l.filter((x) => x.id !== id));
      setLinkData((cur) => {
        const d = cur.get(id);
        if (!d) return cur;
        d.raw.close();
        const next = new Map(cur);
        next.delete(id);
        return next;
      });
    },
    [store],
  );

  /** Vincula (ou atualiza) um modelo de outra disciplina baixado do CDE do servidor. */
  const linkFromCde = useCallback(
    async (doc: ServerDoc) => {
      const session = loadSession();
      if (!session) throw new Error("Entre no CDE primeiro.");
      const f = await cdeApi.download(session, doc.id);
      const existing = linksRef.current.find((l) => l.cde?.docId === doc.id);
      const cdeRef = { docId: doc.id, revisao: doc.revisao, codigo: doc.codigo };
      if (existing) {
        store.setLinks((l) => l.map((x) => (x.id === existing.id ? { ...x, name: f.name, path: null, cde: cdeRef } : x)));
        setLinkData((cur) => {
          const d = cur.get(existing.id);
          if (!d) return cur;
          d.raw.close();
          const next = new Map(cur);
          next.delete(existing.id);
          return next;
        });
        await loadLink(existing.id, f);
        return;
      }
      const id = `lk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      store.setLinks((l) => [...l, { id, name: f.name, path: null, discipline: "auto", visible: true, translucent: false, cde: cdeRef }]);
      await loadLink(id, f);
    },
    [store, loadLink],
  );

  /** Localizar de novo um vínculo (arquivo movido ou projeto aberto no navegador). */
  const relocateLink = useCallback(
    async (id: string) => {
      const [f] = await openIfcMany();
      if (!f) return;
      store.setLinks((l) => l.map((x) => (x.id === id ? { ...x, name: f.name, path: f.path } : x)));
      setLinkData((cur) => {
        const d = cur.get(id);
        if (!d) return cur;
        d.raw.close();
        const next = new Map(cur);
        next.delete(id);
        return next;
      });
      await loadLink(id, f);
    },
    [store, loadLink],
  );

  /** Recarregar um vínculo: lê de novo o arquivo (caminho salvo ou CDE) com as alterações da outra equipe. */
  const reloadLink = useCallback(
    async (id: string) => {
      const m = linksRef.current.find((x) => x.id === id);
      if (!m) return;
      let f: { name: string; data: Uint8Array } | null = null;
      try {
        if (m.cde && !m.path) {
          const session = loadSession();
          if (!session) throw new Error("entre no CDE (Pranchas › Documentos e emissões)");
          f = await cdeApi.download(session, m.cde.docId);
        } else f = await readIfcPath(m.path);
      } catch (e) {
        setLinkStatus((s) => ({ ...s, [id]: `erro: ${e instanceof Error ? e.message : e}` }));
        return;
      }
      if (!f) {
        setLinkStatus((s) => ({ ...s, [id]: "não encontrado" }));
        return;
      }
      setLinkData((cur) => {
        const d = cur.get(id);
        if (!d) return cur;
        d.raw.close();
        const next = new Map(cur);
        next.delete(id);
        return next;
      });
      await loadLink(id, f);
    },
    [loadLink],
  );

  // Projeto aberto com vínculos: tenta reabrir cada um pelo caminho salvo.
  useEffect(() => {
    if (!hostModel) return;
    for (const m of store.links) {
      if (linkData.has(m.id) || linkStatus[m.id]) continue;
      setLinkStatus((s) => ({ ...s, [m.id]: "carregando" }));
      // Vínculo do CDE: baixa a revisão atual do servidor (precisa estar logado no CDE).
      if (m.cde && !m.path) {
        const session = loadSession();
        if (!session) {
          setLinkStatus((s) => ({ ...s, [m.id]: "entre no CDE (Pranchas › Documentos e emissões)" }));
          continue;
        }
        void cdeApi
          .download(session, m.cde.docId)
          .then((f) => loadLink(m.id, f))
          .catch((e) => setLinkStatus((s) => ({ ...s, [m.id]: `CDE: ${e instanceof Error ? e.message : e}` })));
        continue;
      }
      void readIfcPath(m.path).then((f) => {
        if (f) void loadLink(m.id, f);
        else setLinkStatus((s) => ({ ...s, [m.id]: "não encontrado" }));
      });
    }
  }, [hostModel, store.links, linkData, linkStatus, loadLink]);

  // Malhas dos vínculos na cena: entram quando visíveis; mudanças de disciplina/transparência recriam.
  const linkInScene = useRef(new Map<string, { sig: string; ids: number[] }>());
  // Vista 3D aberta: exibição de cada modelo só nela (simplificado/renderizado e transparência).
  // Na folha, a imagem de uma vista 3D é tirada com a exibição dela (snapView) aplicada na cena.
  const [snapView, setSnapView] = useState<ViewDef | null>(null);
  /** Exibição dos modelos já aplicada na cena (inclusive a geometria completa, que chega depois). */
  const [appliedModelsKey, setAppliedModelsKey] = useState("null");
  const viewModelsKey = snapView ? JSON.stringify(snapView.models ?? null) : view === "3d" ? JSON.stringify(view3dDef?.models ?? null) : "null";
  const viewModels = useMemo<Pick<ViewDef, "models">>(() => ({ models: JSON.parse(viewModelsKey) ?? undefined }), [viewModelsKey]);
  const linkOpacity = useCallback((m: LinkMeta) => modelDisplayOf(viewModels, m.id, { detailed: false, opacity: m.translucent ? 0.3 : 1 }).opacity, [viewModels]);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const sigOf = (m: LinkMeta, d: LinkData) => `${d.slot}|${m.discipline}|${linkOpacity(m)}|${d.alignKey}`;
    const want = new Map(fedLinks.filter((l) => l.meta.visible).map((l) => [l.meta.id, sigOf(l.meta, l.data)]));
    for (const [id, cur] of [...linkInScene.current]) {
      if (want.get(id) === cur.sig) continue;
      viewer.removeModelMeshes(cur.ids);
      linkInScene.current.delete(id);
    }
    for (const l of fedLinks) {
      if (!l.meta.visible || linkInScene.current.has(l.meta.id)) continue;
      const byId = new Map(l.data.elements.map((e) => [e.expressID, e.discipline]));
      const typeOf = new Map(l.data.elements.map((e) => [e.expressID, e]));
      const color = (id: number) => {
        const c = DISCIPLINE_BY_ID[l.meta.discipline !== "auto" ? l.meta.discipline : (byId.get(id) ?? "outros")].color;
        const e = typeOf.get(id);
        return e ? color3d(e, c) : c;
      };
      viewer.addModelMeshes(l.data.meshes, color, linkOpacity(l.meta));
      linkInScene.current.set(l.meta.id, { sig: sigOf(l.meta, l.data), ids: l.data.meshes.map((m) => m.expressID) });
    }
  }, [fedLinks, linkOpacity]);

  // ---- Modo detalhado (Renderizar) ------------------------------------------------------------
  // Peças muito detalhadas do IFC (portas, louças, mobiliário…) entram simplificadas; ligado, o
  // 3D troca essas peças pela geometria completa, lida do cache (a planta segue com a leve).
  const [detailed, setDetailed] = useState(false);
  /** Geometria completa lida do cache, por chave do modelo (só enquanto o modo está ligado). */
  const detailCache = useRef(new Map<string, ElementMesh[] | null>());
  /** Peças trocadas na cena: ids e como voltar à versão leve. */
  const detailInScene = useRef<{ ids: number[]; restore: () => void }[]>([]);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !hostModel) {
      detailCache.current.clear();
      return;
    }
    const colorOf = (elements: ElementInfo[], forced?: Discipline) => {
      const byId = new Map(elements.map((e) => [e.expressID, e]));
      return (id: number) => {
        const e = byId.get(id);
        const c = DISCIPLINE_BY_ID[forced ?? e?.discipline ?? "outros"].color;
        return e ? color3d(e, c) : c;
      };
    };
    // Cada modelo: geometria completa (Renderizar, ou o ajuste da vista 3D) e opacidade. Os vínculos
    // já entram na cena com a opacidade da vista; o principal é trocado aqui quando fica transparente.
    const host = modelDisplayOf(viewModels, HOST_MODEL_KEY, { detailed, opacity: 1 });
    const sources = [
      { key: hostModel.detailKey, place: (m: ElementMesh[]) => m, light: hostModel.meshes, color: colorOf(hostModel.elements), ...host, all: host.opacity < 1 },
      ...fedLinks
        .filter((l) => l.meta.visible)
        .map((l) => ({
          key: l.data.raw.detailKey,
          place: l.data.place,
          light: l.data.meshes,
          color: colorOf(l.data.elements, l.meta.discipline !== "auto" ? l.meta.discipline : undefined),
          detailed: modelDisplayOf(viewModels, l.meta.id, { detailed, opacity: 1 }).detailed,
          opacity: linkOpacity(l.meta),
          all: false,
        })),
    ].filter((s) => s.detailed || s.all);
    if (!sources.some((s) => s.detailed)) detailCache.current.clear();
    if (!sources.length) {
      setAppliedModelsKey(viewModelsKey);
      return;
    }
    let cancelled = false;
    const inScene = detailInScene.current;
    void (async () => {
      const anyDetail = sources.some((s) => s.detailed);
      if (anyDetail) setProgress("Carregando a geometria completa");
      let swapped = 0;
      let missing = 0;
      for (const src of sources) {
        let full: ElementMesh[] = [];
        if (src.detailed) {
          if (!src.key) missing++;
          else {
            if (!detailCache.current.has(src.key)) {
              const chunks = await cacheGetDetail(src.key);
              detailCache.current.set(src.key, chunks ? meshesOfChunks(chunks) : null);
            }
            if (cancelled) return;
            const got = detailCache.current.get(src.key);
            if (got === null) missing++;
            else if (got) full = src.place(got);
          }
        }
        if (cancelled) return;
        const fullIds = new Set(full.map((m) => m.expressID));
        // Peças trocadas: as detalhadas e, se o modelo ficou transparente, todas as outras também.
        const placed = src.all ? [...full, ...src.light.filter((m) => !fullIds.has(m.expressID))] : full;
        if (!placed.length) continue;
        const ids = placed.map((m) => m.expressID);
        const idSet = new Set(ids);
        const light = src.light.filter((m) => idSet.has(m.expressID));
        viewer.removeModelMeshes(ids);
        viewer.addModelMeshes(placed, src.color, src.opacity);
        swapped += fullIds.size;
        // Volta à versão leve com a opacidade normal (o principal é opaco; os vínculos são refeitos
        // pelo efeito dos vínculos quando a opacidade deles muda).
        const back = src.all ? 1 : src.opacity;
        inScene.push({
          ids,
          restore: () => {
            viewer.removeModelMeshes(ids);
            viewer.addModelMeshes(light, src.color, back);
          },
        });
      }
      setAppliedModelsKey(viewModelsKey);
      if (!anyDetail) return;
      setProgress(null);
      files.setMessage(
        missing
          ? `Modo detalhado: ${swapped} peça(s) com a geometria completa. ${missing} modelo(s) sem a geometria completa no cache: abra o IFC de novo com o cache ligado para gerá-la.`
          : `Modo detalhado: ${swapped} peça(s) com a geometria completa (mais memória). Desligue em Modelo › Renderizar (ou nas propriedades da vista 3D) para voltar à versão leve.`,
      );
    })();
    return () => {
      cancelled = true;
      // Antes dos vínculos refazerem as malhas deles: volta tudo à versão leve.
      for (const d of inScene) d.restore();
      inScene.length = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailed, hostModel, fedLinks, viewModels, linkOpacity, viewModelsKey]);
  useEffect(() => {
    if (!hostModel) linkInScene.current.clear();
  }, [hostModel]);

  /** Novo projeto: escolhe o modelo IFC base (de terceiros, só leitura) e começa um projeto vazio. */
  const handleOpen = useCallback(async () => {
    if (dirtyRef.current && !window.confirm("Há alterações não salvas neste projeto. Começar um novo e descartá-las?")) return;
    const file = await openIfc();
    if (!file) return;
    const m = await openFile(file, { skipConfirm: true });
    if (m) {
      setProjectFile({ path: null, name: null });
      files.setMessage(`Novo projeto sobre ${file.name}. O modelo é só referência (não é alterado); salve o projeto como arquivo .seb.`);
    }
  }, [openFile, files]);

  /** Novo projeto sobre plantas DWG/DXF: modelo base só com os pavimentos e uma planta de fundo por pavimento. */
  const createDwgProject = useCallback(
    async (name: string, floors: DwgFloorInput[]) => {
      const sorted = [...floors].sort((a, b) => a.elevation - b.elevation);
      const base: DwgBase = { tipo: "dwg", nome: name, pavimentos: sorted.map((f) => ({ name: f.name, elevation: f.elevation })) };
      const m = await openFile({ name: baseIfcName(base), path: null, data: new TextEncoder().encode(baseIfc(base)) }, { skipConfirm: true });
      if (!m) throw new Error("Não foi possível criar o modelo base.");
      const underlays: Underlay[] = sorted.filter((f) => f.drawing && f.file).map((f) => underlayFromDxf(f.drawing!, { name: f.file!.name, storey: f.name, unitToM: f.unitToM }));
      // Perfil do empreendimento pelas cotas (altura piso a piso = diferença até o pavimento de cima).
      const profile = {
        towers: [{ id: "torre-a", name: "Torre A" }],
        baseElevation: sorted[0]?.elevation ?? 0,
        floors: sorted.map((f, i) => ({ id: `pav-${i}`, name: f.name, height: Math.max(0.5, Math.round(((sorted[i + 1]?.elevation ?? f.elevation + 3) - f.elevation) * 1000) / 1000), repeat: 1, common: true, towers: [] })),
      };
      store.reset({ underlays, base, profile });
      setProjectFile({ path: null, name: null });
      setDwgDialog(false);
      const first = sorted.find((f) => f.drawing)?.name ?? sorted[0]?.name;
      if (first) setStorey(first);
      setView("planta");
      files.setMessage(`Projeto ${name} criado com ${sorted.length} pavimento(s) e ${underlays.length} planta(s) de fundo. Ajuste as camadas em Modelo › Fundos DWG e salve o projeto (.seb).`);
    },
    [openFile, store, files],
  );

  /** Lê uma planta DWG/DXF para o pavimento (ou substitui a de um fundo, mantendo posição e camadas). */
  const addUnderlay = useCallback(
    async (storeyName: string, replaceId?: string) => {
      const [f] = await openDrawings();
      if (!f) return "";
      const d = await readDrawingFile(f);
      const old = replaceId ? store.underlays.find((u) => u.id === replaceId) : undefined;
      const u = underlayFromDxf(d, { name: f.name, storey: storeyName, unitToM: old?.unitToM ?? guessUnitToM(d) });
      if (old) {
        const prev = new Map(old.layers.map((l) => [l.name, l]));
        const next: Underlay = { ...u, id: old.id, offset: old.offset, rotation: old.rotation, ...(old.ref ? { ref: old.ref } : {}), colored: old.colored, layers: u.layers.map((l) => (prev.has(l.name) ? { ...l, visible: prev.get(l.name)!.visible, wall: prev.get(l.name)!.wall } : l)) };
        store.setUnderlays((list) => list.map((x) => (x.id === old.id ? next : x)));
        return `${f.name} substituiu ${old.name}.`;
      }
      store.setUnderlays((list) => [...list, u]);
      return `${f.name} no pavimento ${storeyName}: ${u.lines.length.toLocaleString("pt-BR")} linhas, ${u.layers.filter((l) => l.wall).length} camada(s) de parede reconhecida(s).${store.basePoint ? " Alinhe-o ao ponto base." : ""}`;
    },
    [store],
  );

  /** Projeto DWG: acrescenta um pavimento (gera o modelo base de novo e reabre o projeto sobre ele). */
  const addBaseFloor = useCallback(
    async (name: string, elevation: number) => {
      const cur = modelRef.current;
      if (!store.base || !cur) return;
      const base: DwgBase = { ...store.base, pavimentos: [...store.base.pavimentos, { name, elevation }].sort((a, b) => a.elevation - b.elevation) };
      const snapshot = serializeProject({ points: store.stored.points, runs: store.stored.runs, circuits: store.circuits, program: store.program, links: store.links, georef: store.georef, drafts: store.drafts, views: store.views, sheets: store.sheets, disciplines: store.disciplines, choices: store.choices, installSettings: store.installSettings, profile: store.profile, visibility: store.visibility, doors: store.doors, arch: store.arch, cde: store.cde, underlays: store.underlays, base, basePoint: store.basePoint, groups: store.stored.groups, floorMap: store.floorMap, stamp: store.stamp, spaceZones: store.spaceZones, archFixtures: store.archFixtures, eletricaExterna: store.eletricaExterna, luminotecnica: store.luminotecnica }, cur.coordinates, fileName);
      const pf = projectFile;
      const m = await openFile({ name: baseIfcName(base), path: null, data: new TextEncoder().encode(baseIfc(base)) }, { skipConfirm: true });
      if (!m) throw new Error("Não foi possível refazer o modelo base.");
      store.reset(deserializeProject(JSON.parse(JSON.stringify(snapshot)), m.coordinates));
      store.setBase(base); // alteração a salvar
      setProjectFile(pf);
    },
    [store, openFile, fileName, projectFile],
  );

  const handleSample = useCallback(
    async (name = "exemplo-mep.ifc") => {
      const res = await fetch(new URL(`samples/${name}`, document.baseURI));
      const m = await openFile({ name, path: null, data: new Uint8Array(await res.arrayBuffer()) });
      if (m) setProjectFile({ path: null, name: null });
    },
    [openFile],
  );

  useEffect(() => {
    const d = desktop;
    if (!d) return;
    const takePending = () => d.takePendingIfc().then((f) => f && openFile(f));
    takePending();
    const offs = [
      d.on("menu:open", handleOpen),
      d.on("menu:fit", () => viewerRef.current?.fitTo()),
      d.on("ifc:pending-available", takePending),
    ];
    return () => offs.forEach((off) => off());
  }, [handleOpen, openFile]);

  // Arrastar e soltar um .ifc na janela.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (file && /\.(ifc|sebmod)$/i.test(file.name)) {
        await openFile({ name: file.name, path: null, data: new Uint8Array(await file.arrayBuffer()) });
      }
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [openFile]);

  const selectAndFrame = useCallback((ids: number[]) => {
    setSelection(ids);
    viewerRef.current?.fitTo(ids);
  }, []);

  /** Interferência do CDE: seleciona no 3D os elementos (do projeto e dos vínculos) pelos GlobalIds. */
  const goToGlobalIds = useCallback(
    (globalIds: string[]) => {
      const wanted = new Set(globalIds);
      const ids = allElements.filter((e) => e.globalId && wanted.has(e.globalId)).map((e) => e.expressID);
      if (!ids.length) return 0;
      setView("3d");
      setView3dId(null);
      // Espera a vista 3D aparecer para enquadrar.
      setTimeout(() => selectAndFrame(ids), 60);
      return ids.length;
    },
    [allElements, selectAndFrame],
  );

  const pointsRef = useRef(store.points);
  pointsRef.current = store.points;
  const selectPoints = useCallback((ids: number[], frame = false) => {
    setSelection(ids);
    if (frame) viewerRef.current?.fitTo(ids, viewDirectionFor(pointsRef.current.filter((p) => ids.includes(p.id))));
  }, []);

  const focusClash = useCallback((ids: number[]) => {
    viewerRef.current?.setHighlight(ids, true);
    viewerRef.current?.fitTo(ids);
  }, []);
  const clearHighlight = useCallback(() => viewerRef.current?.setHighlight([]), []);

  const isolateDiscipline = useCallback(
    (d: Discipline) => {
      const all = new Set(allElements.map((e) => e.discipline));
      all.delete(d);
      setFilters((f) => ({ ...f, hiddenDisciplines: all }));
    },
    [allElements],
  );

  // Cortes aplicados à vista 3D.
  useEffect(() => {
    if (model) viewerRef.current?.setSection(sectionToPlanes(section, model.coordinates));
  }, [section, model]);

  /** Pavimento escolhido no navegador: planta e prancha passam a ele e o 3D o isola (null = modelo completo em 3D). */
  const chooseStorey = useCallback(
    (name: string | null) => {
      if (!model) return;
      setStoreyView(name);
      setFilters((f) => ({
        ...f,
        hiddenStoreys: name ? new Set([...model.storeys, NO_STOREY].filter((s) => !sameFloor(model.storeyLevels, s, name))) : new Set(),
      }));
      if (name) {
        setStorey(name);
        setPlanKey((k) => (k.startsWith("view:") ? DEFAULT_PLAN_KEY : k));
      } else setView("3d");
      setTimeout(() => viewerRef.current?.fitTo(), 60);
    },
    [model],
  );

  const storeyZ = useMemo(() => {
    if (!model) return null;
    const lvl = model.storeyLevels.find((s) => s.name === (storeyView ?? storey));
    return lvl ? model.coordinates.worldToIfc([0, lvl.level, 0])[2] : null;
  }, [model, storeyView, storey]);

  const showCircuit = useCallback(
    (c: Circuit) => {
      chooseTool({ kind: "circuitos" }, "eletrica");
      setTop("eletrica");
      selectPoints(
        pointsRef.current.filter((p) => p.circuit === c.uid).map((p) => p.id),
        view === "3d",
      );
    },
    [chooseTool, selectPoints, view],
  );

  // ---- Ações da faixa de ferramentas ------------------------------------------
  const sectionActive = section.horizontal.on || section.x.on || section.y.on;
  const onAction = useCallback(
    (a: ActionId) => {
      switch (a) {
        case "abrirIfc":
          return void handleOpen();
        case "novoProjetoDwg":
          if (dirtyRef.current && !window.confirm("Há alterações não salvas neste projeto. Começar um novo e descartá-las?")) return;
          return setDwgDialog(true);
        case "exemplo":
          return void handleSample();
        case "exemploApartamento":
          return void handleSample("exemplo-apartamento.ifc");
        case "fluxogramas":
          return openFlowsRef.current("eletrica");
        case "novoFluxograma":
          return newFlowRef.current("eletrica");
        case "fluxogramasAgua":
          return openFlowsRef.current("agua-fria");
        case "novoFluxogramaAgua":
          return newFlowRef.current("agua-fria");
        case "atalhosTeclado":
          return setAtalhosOpen(true);
        case "modoVoo":
          return toggleFlyRef.current();
        case "cfgUnidades":
          return setCfgSection("unidades");
        case "cfgExibicao":
          return setCfgSection("exibicao");
        case "cfgDesenho":
          return setCfgSection("desenho");
        case "cfgMouse":
          return setCfgSection("mouse");
        case "cfgImpressao":
          return setCfgSection("impressao");
        case "cfgDesempenho":
          return setCfgSection("desempenho");
        case "pecasArquitetura":
          return setPecasArq(true);
        case "novoElemento":
          return setDesigning(newDesign(undefined, newDesignUid()));
        case "exportarBiblioteca":
          return void (async () => {
            const { text, count } = await exportLibrary();
            if (!count) return files.setMessage("A biblioteca deste computador está vazia.");
            const saved = await saveFile({ defaultName: "biblioteca-smarteasybim.seblib", content: text, filters: [{ name: "Biblioteca SmartEasyBIM", extensions: ["seblib"] }] });
            if (saved) files.setMessage(`Biblioteca exportada (${count} elementos): ${saved}`);
          })();
        case "importarBiblioteca":
          return void (async () => {
            const f = await openTextFile([{ name: "Biblioteca SmartEasyBIM", extensions: ["seblib", "json"] }]);
            if (!f) return;
            try {
              const n = await importLibrary(f.content);
              files.setMessage(`Biblioteca ${f.name} importada: ${n} elemento(s) novo(s); os que já existiam foram atualizados.`);
            } catch (e) {
              files.setMessage(`Não foi possível importar: ${e instanceof Error ? e.message : e}`);
            }
          })();
        case "vincularIfc":
          chooseTool({ kind: "vinculos" });
          return void addLinks();
        case "abrirProjeto":
          return void files.open();
        case "salvarProjeto":
          return void files.save();
        case "salvarProjetoComo":
          return void files.saveAs();
        case "exportarIfc":
          return void files.exportIfc(false);
        case "limparCache":
          return void (async () => {
            const list = await cacheList();
            if (!list.length) return window.alert("O cache de modelos está vazio.");
            const mb = list.reduce((t, e) => t + e.bytes, 0) / 1024 ** 2;
            const names = list.map((e) => `• ${e.name}`).join("\n");
            if (!window.confirm(`Cache de modelos: ${list.length} IFC(s), cerca de ${mb.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MB.\n\n${names}\n\nOs IFCs (e as plantas guardadas) voltam a ser processados na próxima abertura. Limpar?`)) return;
            await cacheClear();
            await clearPlanBases();
            window.alert("Cache de modelos limpo.");
          })();
        case "definirPasso":
          return void window.dispatchEvent(new Event(STEP_EVENT));
        case "desfazer":
          return store.undo();
        case "refazer":
          return store.redo();
        case "temaClaro":
          return setTheme("claro");
        case "temaEscuro":
          return setTheme("escuro");
        case "cores":
          return setColorMode((m) => (m === "disciplina" ? "ifc" : "disciplina"));
        case "renderizar":
          setView("3d");
          return setDetailed((d) => !d);
        case "vistaPlanta":
          return setView("planta");
        case "vista3d":
          return setView("3d");
        case "enquadrar":
          if (view === "3d") viewerRef.current?.fitTo();
          else setFitSignal((n) => n + 1);
          return;
        case "corte":
          setView("3d");
          setSectionOpen((o) => !(o && view === "3d"));
          return;
        case "exportarIfcDisciplinas":
          return void files.exportIfc(true);
        case "novaFolha":
          sheetActionRef.current?.("nova");
          return;
        case "folhasPlantas":
          sheetActionRef.current?.("plantas");
          return;
        case "removerCortes":
          viewerRef.current?.setExtraClip(null);
          setExtraClip(false);
          return;
        case "propriedades":
          // Mostra/oculta a paleta de propriedades (abre a coluna esquerda se estiver fechada).
          if (!leftOpen) {
            setLeftOpen(true);
            setPropsOpen(true);
          } else setPropsOpen((o) => !o);
          return;
      }
    },
    [handleOpen, handleSample, files, view, leftOpen, addLinks, chooseTool],
  );

  const pressed: Partial<Record<ActionId, boolean>> = {
    temaClaro: theme === "claro",
    temaEscuro: theme === "escuro",
    cores: colorMode === "disciplina",
    renderizar: detailed,
    vistaPlanta: view === "planta",
    vista3d: view === "3d",
    corte: view === "3d" && (sectionOpen || sectionActive),
    propriedades: leftOpen && propsOpen,
    removerCortes: false,
    modoVoo: flying,
  };

  // Mensagens dos arquivos de projeto somem sozinhas.
  useEffect(() => {
    if (!files.message) return;
    const t = setTimeout(() => files.setMessage(null), 12000);
    return () => clearTimeout(t);
  }, [files.message, files.setMessage]);

  // ---- Menus Criar / Modificar / Geral -------------------------------------------------
  const [extraClip, setExtraClip] = useState(false);
  const storeyLevel = model?.storeyLevels.find((s) => s.name === storey)?.level ?? 0;
  const storeyHeight = useMemo(() => {
    const above = (model?.storeyLevels ?? []).map((s) => s.level).filter((l) => l > storeyLevel + 0.5).sort((a, b) => a - b)[0];
    return above != null ? above - storeyLevel : 3;
  }, [model, storeyLevel]);
  // ---- Abrir vistas ----------------------------------------------------------------------
  // Planta do pavimento aberta: seção (trabalho/documentação) e tipo (piso/teto) pela chave.
  const floorPlan = parsePlanKey(planKey);
  const planTypeOpen: PlanType = floorPlan?.type ?? "piso";
  const subLevel = subByStorey[storey] ?? 0;
  const floorEntry = floorEntries.find((f) => f.storey === storey && f.sub === subLevel) ?? null;
  const activeViewDefRaw: ViewDef | null = floorPlan
    ? floorPlanOf(store.views, floorPlan.section, floorPlan.type, storey, floorEntry?.sub ?? 0, floorEntry?.levelLabel ?? undefined)
    : resolveView(planKey.slice(5));
  // A planta de pavimento ainda não gravada é montada de novo a cada renderização: sem esta
  // âncora (mesmo objeto enquanto o conteúdo não muda), qualquer clique refazia o corte e a
  // projeção do pavimento inteiro.
  const viewAnchor = useRef<{ key: string; v: ViewDef | null }>({ key: "", v: null });
  const viewKey = activeViewDefRaw ? JSON.stringify(activeViewDefRaw) : "";
  if (viewKey !== viewAnchor.current.key) viewAnchor.current = { key: viewKey, v: activeViewDefRaw };
  const activeViewDef = viewAnchor.current.v;
  // Travas da vista aberta: os travados ficam fora da seleção (e, portanto, de qualquer alteração).
  const lockRules = (view === "3d" ? view3dDef : activeViewDef)?.hidden;
  // Travas gerais (Visibilidade geral › cadeado, ex.: bloquear a seleção de um IFC vinculado) valem em todas as vistas.
  const lockedNow = useMemo(() => lockedIds(allElements, modelOf, lockRules, store.visibility), [allElements, modelOf, lockRules, store.visibility]);
  lockedRef.current = {
    ids: lockedNow,
    notify: (n) => files.setMessage(`${n} elemento(s) travado(s): não podem ser selecionados nem alterados (cadeado na Visibilidade geral ou nas Propriedades da vista).`),
  };
  useEffect(() => {
    if (lockedNow.size) setSelectionRaw((cur) => (cur.some((id) => lockedNow.has(id)) ? cur.filter((id) => !lockedNow.has(id)) : cur));
  }, [lockedNow]);
  /** Faixa de visualização da planta de pavimento aberta (nível base, abaixo e acima). */
  const planRange = useMemo(
    () => (planModel && activeViewDef ? planRangeOf(activeViewDef, planModel.elements, planModel.storeyLevels) : undefined),
    [planModel, activeViewDef, floorPlan?.section, floorPlan?.type],
  );
  /** Faixa mostrada nos campos: o valor automático (laje de piso / 20 cm acima do piso) já calculado. */
  const shownRange = useMemo(() => {
    const t = floorPlan?.type ?? activeViewDef?.planType;
    if (!activeViewDef || !t) return null;
    const r = rangeOf(activeViewDef, t);
    return { below: r.below === RANGE_AUTO ? Math.round((planRange?.below ?? 0) * 100) / 100 : r.below, above: r.above, autoBelow: r.below === RANGE_AUTO };
  }, [activeViewDef, floorPlan?.type, planRange]);
  /** Barra da vista: ampliações e plantas à parte também escolhem piso, teto ou geral (com a faixa da planta do pavimento). */
  const barPlanLike = !floorPlan && (activeViewDef?.kind === "planta" || activeViewDef?.kind === "ampliacao");
  const barType: PlanType | null = floorPlan ? floorPlan.type : barPlanLike && activeViewDef?.range ? (activeViewDef.planType ?? "piso") : null;
  // ---- Filtros -------------------------------------------------------------
  const visibleElements = useMemo<ElementInfo[]>(() => {
    if (!model) return [];
    const q = filters.search.trim().toLowerCase();
    // Vista 3D de documentação: só as disciplinas do projeto, as de referência e o fundo.
    const doc3d = view === "3d" && view3dDef?.section === "documentacao" ? viewFilter(view3dDef, store.disciplines) : null;
    const hidden = hiddenFor(view === "3d" ? view3dDef : view === "planta" ? activeViewDef : null);
    return allElements.filter((e) => {
      if (hidden.has(e.expressID)) return false;
      if (groupEditHidden?.has(e.expressID)) return false;
      if (doc3d && !doc3d.show.has(e.discipline)) return false;
      if (filters.hiddenDisciplines.has(e.discipline)) return false;
      if (filters.hiddenStoreys.has(e.storey ?? NO_STOREY)) return false;
      if (filters.systems.size && !e.systems.some((s) => filters.systems.has(s))) return false;
      if (q) {
        const hay = `${e.name} ${e.objectType ?? ""} ${getTypeLabel(e.ifcType)} ${e.ifcType} ${e.size ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [model, allElements, filters, view, view3dDef, store.disciplines, hiddenFor, activeViewDef, groupEditHidden]);

  useEffect(() => {
    if (!model) return;
    const all = visibleElements.length === allElements.length;
    viewerRef.current?.setVisible(all ? null : new Set(visibleElements.map((e) => e.expressID)));
  }, [model, allElements, visibleElements]);

  /** Nome completo da aba (dica ao passar o mouse; as abas encolhem quando falta espaço). */
  const viewTabTitle = (v: string) =>
    v === "planta"
      ? activeViewDef && planKey.startsWith("view:")
        ? activeViewDef.name
        : `${PLAN_TYPE_LABEL[planTypeOpen]} · ${floorEntry?.name ?? storey}${floorEntry?.levelLabel ? ` (${floorEntry.levelLabel})` : ""}`
      : v === "3d"
        ? "Vista 3D"
        : v === "prancha"
          ? "Prancha"
          : "Fluxograma";
  /** Ids ocultos na planta aberta (visibilidade da vista e geral). */
  const planHidden = useMemo(() => {
    const h = hiddenFor(activeViewDef);
    return groupEditHidden?.size ? new Set([...h, ...groupEditHidden]) : h;
  }, [hiddenFor, activeViewDef, groupEditHidden]);
  const planGhost = useMemo(() => ghostFor(activeViewDef), [ghostFor, activeViewDef]);
  // 3D: transparência da vista 3D aberta (e da geral).
  useEffect(() => {
    if (!model) return;
    viewerRef.current?.setTransparent(ghostFor(view === "3d" ? view3dDef : view === "planta" ? activeViewDef : null));
  }, [model, ghostFor, view, view3dDef, activeViewDef, allElements]);
  /** Grava a vista (as plantas de documentação passam a existir no projeto na primeira alteração). */
  const updateView = useCallback(
    (def: ViewDef) => store.setViews((l) => (l.some((x) => x.id === def.id) ? l.map((x) => (x.id === def.id ? def : x)) : [...l, def]), def.id),
    [store],
  );
  // Menu do botão direito (planta, cortes e 3D): ocultar ou isolar elemento, sistema ou disciplina.
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; ids: number[] } | null>(null);
  const openContext = (id: number | null, x: number, y: number) => {
    let ids: number[] = [];
    if (id != null) {
      ids = selection.includes(id) ? selection : [id];
      if (!selection.includes(id)) pick(id, "substituir");
    }
    setCtxMenu({ x, y, ids });
  };
  openContextRef.current = openContext;
  const visTarget = view === "3d" ? view3dDef : view === "planta" ? activeViewDef : null;
  const applyVisibility = (a: VisibilityAction, ids: number[]) => {
    const target = visTarget;
    const edit = (f: (r: HideRules | undefined) => HideRules) => (target ? updateView({ ...target, hidden: f(target.hidden) }) : store.setVisibility((v: HideRules) => f(v)));
    if (a.op === "show-all") return edit((r) => clearHidden(r));
    const els = ids.map((i) => elementById.get(i)).filter((e): e is ElementInfo => !!e);
    const values =
      a.field === "elements" ? [...new Set(ids.map(elementKey))] : a.field === "systems" ? [...new Set(els.flatMap((e) => e.systems))] : [...new Set(els.map((e) => e.discipline))];
    if (!values.length) return;
    edit((r) => (a.op === "hide" ? addToRule(r, a.field, values) : isolateRule(r, a.field, values)));
    if (a.op === "hide") setSelection([]);
    const what = a.field === "elements" ? "Elemento(s)" : a.field === "systems" ? "Sistema(s)" : "Disciplina(s)";
    files.setMessage(`${what} ${a.op === "hide" ? "oculto(s)" : "isolado(s)"} ${target ? "nesta vista" : "em todas as vistas"}. Botão direito › Mostrar tudo desfaz.`);
  };
  const visRules = visTarget ? visTarget.hidden : store.visibility;
  const canShowAll = !!(visRules && (hasIsolate(visRules) || visRules.elements?.length || visRules.systems?.length || visRules.disciplines?.length));
  const open3D = useCallback(
    (v: ViewDef) => {
      setView("3d");
      setView3dId(v.id);
      // Vista 3D de ampliação: o recorte segue a região e o pavimento atuais da ampliação.
      const src = v.fromView && model ? resolveViewRef.current(v.fromView) : null;
      const box = src && model ? ampliacaoBox(model.coordinates, model.storeyLevels, src) : null;
      if (box) v = { ...v, clip: box.clip, frame: box.frame };
      setTimeout(() => {
        const vw = viewerRef.current;
        if (!vw) return;
        vw.setExtraClip(v.clip?.length ? v.clip : null);
        setExtraClip(!!v.clip?.length);
        if (v.eye && v.target) vw.setView(v.eye, v.target);
        else if (v.frame) vw.fitBounds(v.frame.min, v.frame.max);
      }, 60);
    },
    [model],
  );
  const openViewDef = useCallback(
    (v: ViewDef) => {
      if (v.kind === "3d") return open3D(v);
      if (v.kind === "fluxograma") return openFlowRef.current(v);
      if (v.storey && model?.storeys.includes(v.storey)) setStorey(principalOf(model.storeyLevels, v.storey));
      const fp = parseFloorPlanId(v.id);
      if (fp) {
        setSubByStorey((m) => ({ ...m, [fp.storey]: fp.sub }));
        setPlanKey(PLAN_PREFIX[fp.section][fp.type]);
      } else setPlanKey(`view:${v.id}`);
      setView("planta");
    },
    [open3D, model],
  );
  const newSheet = useCallback(
    (viewIds: string[] = [], format: SheetFormat = "A1"): SheetDef => {
      const n = store.sheets.length + 1;
      const s: SheetDef = {
        id: newSheetId(),
        name: `Folha ${String(n).padStart(2, "0")}`,
        format,
        titleBlockId: titleBlockById(defaultTitleBlockId())?.id ?? null,
        info: { projeto: (fileName ?? "").replace(/\.(ifc|sebmod)$/i, ""), conteudo: "", responsavel: "", data: new Date().toLocaleDateString("pt-BR"), revisao: "R00", folha: String(n).padStart(2, "0") },
        viewports: viewIds.map((viewId) => ({ viewId })),
      };
      store.setSheets((l) => [...l, s]);
      return s;
    },
    [store, fileName],
  );
  const openSheet = useCallback(
    (id: string) => {
      setSheetId(id);
      chooseTool({ kind: "pranchas" });
    },
    [chooseTool],
  );
  const openKey = useCallback(
    (key: string) => {
      // Pavimento: abre a planta geral de Trabalho (piso/teto e seção pelos botões da barra).
      const fk = parseFloorKey(key);
      if (fk) {
        setStorey(fk.storey);
        setSubByStorey((m) => ({ ...m, [fk.storey]: fk.sub }));
        setPlanKey(DEFAULT_PLAN_KEY);
        setView("planta");
        return;
      }
      if (key.startsWith("sheet:")) return openSheet(key.slice(6));
      const v = resolveView(key.slice(5));
      if (v) openViewDef(v);
    },
    [resolveView, openViewDef, openSheet],
  );
  /** "+" do navegador: cópia semelhante da vista (com as anotações dela), do pavimento (planta à parte), da vista 3D ou da folha. */
  const duplicateKey = useCallback(
    (key: string) => {
      if (!model) return;
      const names = new Set([...store.views.map((v) => v.name), ...store.sheets.map((s) => s.name)]);
      const copyName = (name: string) => {
        const m = /^(.*?)(\d+)$/.exec(name);
        for (let i = 2; i < 999; i++) {
          const n = m ? `${m[1]}${Number(m[2]) + i - 1}` : `${name} (${i})`;
          if (!names.has(n)) return n;
        }
        return `${name} (cópia)`;
      };
      if (key.startsWith("sheet:")) {
        const src = store.sheets.find((x) => x.id === key.slice(6));
        if (!src) return;
        const s: SheetDef = { ...structuredClone(src), id: newSheetId(), name: copyName(src.name), cde: undefined };
        store.setSheets((l) => [...l, s]);
        return openSheet(s.id);
      }
      if (key === "3d:geral" || key.startsWith("3d:pav:")) {
        const st = key === "3d:geral" ? undefined : key.slice(7);
        const cam = viewerRef.current?.getCamera();
        const v: ViewDef = { id: newViewId("3d"), name: copyName(`Vista 3D${st ? ` — ${floorName(model.storeyLevels, st)}` : ""}`), kind: "3d", section: "trabalho", storey: st, scale: 100, eye: cam?.eye, target: cam?.target };
        store.setViews((l) => [...l, v]);
        return open3D(v);
      }
      const fk = parseFloorKey(key);
      const src = fk ? floorPlanOf(store.views, "trabalho", "piso", fk.storey, fk.sub) : resolveView(key.slice(5));
      if (!src) return;
      const kind = src.kind;
      const name = fk
        ? `${floorName(model.storeyLevels, fk.storey)} — vista ${store.views.filter((v) => v.kind === "planta" && !isFloorPlanId(v.id) && v.storey === fk.storey).length + 2}`
        : kind === "corte"
          ? nextViewName(store.views, "corte")
          : copyName(src.name);
      const v: ViewDef = { ...structuredClone(src), id: newViewId(kind), name };
      store.mutate((cur) => ({
        ...cur,
        views: [...cur.views, v],
        // As anotações da vista vão junto (as plantas de trabalho já compartilham as do pavimento).
        drafts: [...cur.drafts, ...cur.drafts.filter((d) => d.view === src.id).map((d) => ({ ...structuredClone(d), id: newDraftId(), view: v.id }))],
      }));
      openViewDef(v);
    },
    [model, store, openSheet, open3D, resolveView, openViewDef],
  );
  /** Folha: vista 3D nova (geral ou do pavimento, recortada entre os níveis) enquadrando o modelo. */
  const add3dToSheet = useCallback(
    (st: string | null) => {
      if (!model || !activeSheet) return;
      const els = allElements.filter((e) => e.bbox && (!st || (e.storey != null && sameFloor(model.storeyLevels, e.storey, st))));
      const lo: Vec3 = [Infinity, Infinity, Infinity];
      const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (const e of els) for (let k = 0; k < 3; k++) (lo[k] = Math.min(lo[k], e.bbox!.min[k])), (hi[k] = Math.max(hi[k], e.bbox!.max[k]));
      const lvl = st ? model.storeyLevels.find((l) => l.name === st)?.level : undefined;
      const next = lvl != null ? model.storeyLevels.map((l) => l.level).filter((y) => y > lvl + 0.5).sort((a, b) => a - b)[0] : undefined;
      const clip: ViewDef["clip"] = lvl != null ? [{ normal: [0, 1, 0], point: [0, lvl - 0.05, 0] }, ...(next != null ? [{ normal: [0, -1, 0] as Vec3, point: [0, next - 0.05, 0] as Vec3 }] : [])] : undefined;
      const v: ViewDef = {
        id: newViewId("3d"),
        name: `Vista 3D — ${st ? floorName(model.storeyLevels, st) : "Geral"}`,
        kind: "3d",
        section: "documentacao",
        storey: st ?? undefined,
        scale: 100,
        frame: Number.isFinite(lo[0]) ? { min: lo, max: hi } : undefined,
        clip,
      };
      store.mutate((cur) => ({ ...cur, views: [...cur.views, v], sheets: cur.sheets.map((sh) => (sh.id === activeSheet.id ? { ...sh, viewports: [...sh.viewports, { viewId: v.id }] } : sh)) }));
    },
    [model, activeSheet, allElements, store],
  );
  /** Vista 3D de uma ampliação: recortada pela região dela, do piso ao pavimento de cima. */
  const ampliacaoTo3d = useCallback(
    (src: ViewDef) => {
      if (!model) return;
      const box = ampliacaoBox(model.coordinates, model.storeyLevels, src);
      if (!box) return files.setMessage("A ampliação precisa de região e pavimento para virar vista 3D.");
      const v: ViewDef = { id: newViewId("3d"), name: `3D — ${src.name}`, kind: "3d", section: src.section, storey: src.storey, scale: src.scale, frame: box.frame, clip: box.clip, fromView: src.id };
      store.mutate((cur) => ({ ...cur, views: [...cur.views, v] }));
      open3D(v);
      files.setMessage(`Vista 3D criada: ${v.name}. Nas propriedades dela, escolha simplificado/renderizado e a transparência de cada modelo.`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, store, open3D],
  );
  const addToSheet = useCallback(
    (viewId: string, target: string | null) => {
      if (target == null) {
        const s = newSheet([viewId]);
        return openSheet(s.id);
      }
      store.setSheets((l) => l.map((x) => (x.id === target && !x.viewports.some((vp) => vp.viewId === viewId) ? { ...x, viewports: [...x.viewports, { viewId }] } : x)));
      openSheet(target);
    },
    [store, newSheet, openSheet],
  );
  // Folha aberta sem folha escolhida: a primeira, ou uma nova com a planta de documentação do pavimento.
  useEffect(() => {
    if (view !== "prancha" || !model || activeSheet) return;
    if (store.sheets.length) setSheetId(store.sheets[0].id);
    else if (storey) setSheetId(newSheet([docPlanOf(store.views, storey).id]).id);
  }, [view, model, activeSheet, store.sheets, storey, store.views, newSheet]);
  // Vista 3D aberta: perspectiva ou axonométrica.
  const axoOpen = view === "3d" && view3dDef?.projection === "axonometrica";
  useEffect(() => {
    viewerRef.current?.setAxonometric(axoOpen);
  }, [axoOpen]);
  // Imagens das vistas 3D colocadas na folha.
  useEffect(() => {
    if (view !== "prancha" || !activeSheet || !viewerRef.current) return;
    const missing = activeSheet.viewports.map((vp) => resolveView(vp.viewId)).filter((v): v is ViewDef => !!v && v.kind === "3d" && !snapshots.has(v.id));
    if (!missing.length) {
      if (snapView) setSnapView(null);
      return;
    }
    // Uma de cada vez, com a exibição dos modelos da vista (transparência, renderizado) já na cena.
    const v = missing[0];
    const key = JSON.stringify(v.models ?? null);
    if (key !== "null" || appliedModelsKey !== "null" || snapView) {
      if (snapView?.id !== v.id || JSON.stringify(snapView.models ?? null) !== key) return setSnapView(v);
      if (appliedModelsKey !== key) return;
    }
    const t = setTimeout(() => {
      // Vista da ampliação: o recorte segue a ampliação atual.
      const src = v.fromView && model ? resolveView(v.fromView) : null;
      const box = src && model ? ampliacaoBox(model.coordinates, model.storeyLevels, src) : null;
      const vv = box ? { ...v, clip: box.clip, frame: box.frame } : v;
      const f = viewFilter(v, store.disciplines);
      const visible = v.section === "documentacao" ? new Set(allElements.filter((e) => f.show.has(e.discipline)).map((e) => e.expressID)) : null;
      setSnapshots((m) => new Map(m).set(v.id, viewerRef.current!.snapshotView({ ...vv, visible, axonometric: v.projection === "axonometrica" })));
    }, 80);
    return () => clearTimeout(t);
  }, [view, activeSheet, resolveView, snapshots, store.disciplines, allElements, snapView, appliedModelsKey, model]);
  // Arrastar uma vista na folha.
  const moveViewport = useCallback(
    (viewId: string, center: [number, number]) => {
      if (!activeSheet) return;
      store.setSheets((l) => l.map((x) => (x.id === activeSheet.id ? { ...x, viewports: x.viewports.map((vp) => (vp.viewId === viewId ? { ...vp, pos: center } : vp)) } : x)));
    },
    [store, activeSheet],
  );
  const showCutIn3D = useCallback(
    (v: ViewDef) => {
      if (!v.cut || !model) return;
      const f = sectionFrame(model.coordinates, v.cut);
      viewerRef.current?.setExtraClip([{ normal: f.W, point: f.o }]);
      setExtraClip(true);
      setView3dId(null);
      setView("3d");
    },
    [model],
  );

  sheetActionRef.current = (a) => {
    if (!model) return;
    if (a === "nova") return openSheet(newSheet().id);
    // Uma folha por pavimento com a planta de documentação (pula as que já estão em alguma folha).
    const used = new Set(store.sheets.flatMap((sh) => sh.viewports.map((vp) => vp.viewId)));
    const todo = floors.map((f) => f.principal).filter((st) => !used.has(docPlanOf(store.views, st).id));
    if (!todo.length) return files.setMessage("Todas as plantas de documentação já estão em folhas.");
    const created: SheetDef[] = todo.map((st, i) => {
      const n = store.sheets.length + i + 1;
      return {
        id: newSheetId(),
        name: `Planta ${floorName(model.storeyLevels, st)}`,
        format: "A1",
        titleBlockId: titleBlockById(defaultTitleBlockId())?.id ?? null,
        info: { projeto: (fileName ?? "").replace(/\.(ifc|sebmod)$/i, ""), conteudo: `Planta — ${floorName(model.storeyLevels, st)}`, responsavel: "", data: new Date().toLocaleDateString("pt-BR"), revisao: "R00", folha: String(n).padStart(2, "0") },
        viewports: [{ viewId: docPlanOf(store.views, st).id }],
      };
    });
    store.setSheets((l) => [...l, ...created]);
    openSheet(created[0].id);
    files.setMessage(`${created.length} folha(s) criada(s), uma por pavimento.`);
  };

  /** Fecha uma aba: o conteúdo dela volta ao padrão (planta de trabalho, modelo completo sem recortes, sem folha). */
  const closeTab = (t: TabView) => {
    if (t === "planta") setPlanKey(DEFAULT_PLAN_KEY);
    if (t === "3d") {
      setView3dId(null);
      viewerRef.current?.setExtraClip(null);
      setExtraClip(false);
    }
    if (t === "prancha" && tool.kind === "pranchas") chooseTool({ kind: "propriedades" });
    if (t === "fluxograma") setFlowId(null);
    const left = TABS.filter((x) => x !== t && !closedTabs.includes(x) && (x !== "fluxograma" || !!flowDef));
    setClosedTabs((c) => [...new Set([...c, t])]);
    if (view === t) setView(left[0] ?? "vazio");
  };
  const openTab = (t: TabView) => {
    if (t === "prancha") chooseTool({ kind: "pranchas" });
    else if (t === "fluxograma") openFlows();
    else setView(t);
    if (t === "3d") setTimeout(() => viewerRef.current?.fitTo(), 60);
  };

  const draftView = activeViewDef && view === "planta" && !(activeViewDef.kind === "planta" && activeViewDef.section === "trabalho") ? activeViewDef.id : null;
  const draft = useDraftTool({
    cmd: tool.kind === "desenho" ? tool.cmd : "linha",
    n: tool.n,
    store,
    storey,
    level: storeyLevel,
    storeyLevels: model?.storeyLevels,
    storeyHeight,
    cs: (model ?? hostModel)?.coordinates ?? IDENTITY_CS,
    georef,
    selection,
    setSelection,
    boundsOf: (ids) => viewerRef.current?.getBounds(ids) ?? null,
    ceilingAt: (p) => viewerRef.current?.castRay(p, [0, 1, 0], 20, (n, id) => n[1] < -0.7 && ["IFCSLAB", "IFCROOF", "IFCCOVERING"].includes(elementById.get(id)?.ifcType ?? ""), true)?.point[1] ?? null,
    onCreateView: openViewDef,
    draftView,
    cutHeight: activeViewDef?.cutHeight ?? editorCut,
    onDone: () => chooseTool({ kind: "propriedades" }),
    onCrop: activeViewDef && view === "planta" && activeViewDef.kind !== "3d" && activeViewDef.kind !== "fluxograma" ? (pts) => updateView(withCrop(activeViewDef, pts)) : undefined,
    onNotice: (msg) => files.setMessage(msg),
    isSection: activeViewDef?.kind === "corte" || activeViewDef?.kind === "isometrico",
  });
  // Arquitetura e estrutura: desenho na planta do pavimento aberto.
  const [archParams, setArchParamsState] = useState<ArchParams>(readArchParams);
  const setArchParams = useCallback((p: ArchParams) => {
    setArchParamsState(p);
    saveArchParams(p);
  }, []);
  const archStorey = activeViewDef?.storey ?? storey;
  const archLevels = useMemo(() => {
    if (!model) return { baseZ: 0, nextZ: 3 };
    const { z, next } = archStoreyZ(model.storeyLevels, archStorey, model.coordinates);
    const base = planRange && planRange.type !== "teto" ? model.coordinates.worldToIfc([0, planRange.base, 0])[2] : z;
    return { baseZ: base, nextZ: Math.max(next, base + 0.5) };
  }, [model, archStorey, planRange]);
  const archTool = useArchTool({
    kind: tool.kind === "arq" ? tool.elem : "parede",
    structural: tool.kind === "arq" && !!tool.structural,
    params: archParams,
    store,
    storey: archStorey,
    baseZ: archLevels.baseZ,
    nextZ: archLevels.nextZ,
    onNotice: (msg) => files.setMessage(msg),
  });
  // Ponto base do projeto e alinhamento dos fundos DWG (dois cliques na planta).
  const [fundoPick, setFundoPick] = useState<FundoPick | null>(null);
  const [fundoMsg, setFundoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const onFundoDone = useCallback((text: string, ok = true) => {
    setFundoPick(null);
    setFundoMsg(text ? { ok, text } : null);
    setTimeout(() => setFitSignal((n) => n + 1), 120);
  }, []);
  const baseTool = useBaseTool({ pick: tool.kind === "fundos" ? fundoPick : null, store, onDone: onFundoDone });
  /** Limites do modelo IFC na planta (para avisar quando o DWG cai longe dele). Projeto só DWG: nenhum. */
  const modelPlanBounds = useMemo(() => {
    if (tool.kind !== "fundos" || !model || store.base) return null;
    const bb = viewerRef.current?.getModelBounds();
    if (!bb) return null;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) {
      const q = model.coordinates.worldToIfc([x, y, z]);
      xs.push(q[0]);
      ys.push(q[1]);
    }
    return { min: [Math.min(...xs), Math.min(...ys)] as [number, number], max: [Math.max(...xs), Math.max(...ys)] as [number, number] };
  }, [tool.kind, model, store.base]);
  const startFundoPick = useCallback((p: FundoPick, storeyName?: string) => {
    if (storeyName) setStorey(storeyName);
    setPlanKey((k) => (k.startsWith("view:") ? DEFAULT_PLAN_KEY : k));
    setView("planta");
    setFundoMsg(null);
    setFundoPick(p);
    // Enquadra o que se vai indicar: o modelo (ponto base) ou o DWG (alinhamento).
    setTimeout(() => setFitSignal((n) => n + 1), 120);
  }, []);
  const [extTool, setExtTool] = useState<PlanTool | null>(null);
  const planTool = tool.kind === "desenho" ? draft.tool : tool.kind === "arq" ? archTool : tool.kind === "fundos" ? baseTool : tool.kind === "externos" || tool.kind === "luminotecnico" || tool.kind === "cfd" ? extTool : null;

  // Medição no 3D: cliques no modelo (com encaixe), Enter ou duplo clique encerra.
  const measuring3d = tool.kind === "desenho" && isMeasureCmd(tool.cmd) && view === "3d";
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    const vw = viewerRef.current;
    if (!vw) return;
    vw.setMeasureMode(measuring3d ? { onClick: (p) => draftRef.current.click3d(p), onFinish: () => draftRef.current.finish3d() } : null);
    if (!measuring3d) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Enter" && !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT"))) draftRef.current.finish3d();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [measuring3d]);
  useEffect(() => {
    viewerRef.current?.setMeasures(tool.kind === "desenho" && isMeasureCmd(tool.cmd) && view === "3d" ? draft.measures3d : [], measuring3d ? draft.pending3d : null);
  }, [draft.measures3d, draft.pending3d, measuring3d, tool, view]);

  // Esc: encerra o comando em andamento (locar, traçar, desenhar, modificar) e volta a Selecionar;
  // já em Selecionar, limpa a seleção. Em campos de texto, o Esc é do campo.
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => {
    if (tool.kind === "desenho") {
      if (isCreateCmd(tool.cmd)) draft.tool.finish(); // poligonal em andamento é gravada
      return chooseTool({ kind: "propriedades" });
    }
    if (tool.kind === "locacao" || tool.kind === "tracado") return chooseTool({ kind: "propriedades" });
    if (tool.kind === "arq") {
      archTool.finish();
      return chooseTool({ kind: "propriedades" });
    }
    setSelection([]);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      // Deixa os painéis tratarem o Esc antes (ex.: o traçado grava o trecho em andamento).
      setTimeout(() => escRef.current(), 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // ---- Copiar arrastando (Configurações › Mouse: Ctrl + arrastar) ------------------------------
  const copyByRef = useRef<(d: Vec3) => void>(() => {});
  copyByRef.current = (d) => {
    const cs = model?.coordinates;
    if (!cs) return;
    const o = cs.worldToIfc([0, 0, 0]);
    const b = cs.worldToIfc([d[0], 0, d[2]]);
    const n = draft.copyBy([b[0] - o[0], b[1] - o[1]], d[1]);
    files.setMessage(n ? `${n} elemento(s) copiado(s) arrastando (${fmtLength(Math.hypot(d[0], d[1], d[2]))}).` : "Nada copiável na seleção (elementos dos IFCs são só leitura).");
  };
  const copyPlanRef = useRef<(d: [number, number]) => void>(() => {});
  copyPlanRef.current = (d) => {
    const n = draft.copyBy(d);
    files.setMessage(n ? `${n} elemento(s) copiado(s) arrastando (${fmtLength(Math.hypot(d[0], d[1]))}).` : "Nada copiável na seleção (elementos dos IFCs são só leitura).");
  };
  // ---- Mover a seleção junto com o que está ligado a ela (setas do teclado e botão direito) ----------
  const moveKeyBlocked = useRef(true);
  moveKeyBlocked.current = tool.kind !== "propriedades" || !(view === "planta" || view === "3d") || selection.length === 0;
  const moveRef = useRef<(d: Vec3, label: string) => void>(() => {});
  moveRef.current = (d, label) => {
    // Arquitetura e estrutura: deslocamento em planta (e na vertical, no 3D com Alt).
    const archSel = new Set(selection.map(archIdOf).filter((x): x is number => x != null));
    if (archSel.size && model) {
      const [dx, dy, dz] = model.coordinates.worldDirToIfc(d);
      store.setArch((l) => l.map((e) => (archSel.has(e.id) ? raiseArch(moveArch(e, [dx, dy], l), dz) : e)));
      if (selection.every((id) => archIdOf(id) != null)) {
        files.setMessage(`Movido ${label}.`);
        return;
      }
    }
    const pointIds = new Set(store.points.map((p) => p.id));
    const sel: MoveSelection = { points: [], segments: [] };
    const seen = new Set<string>();
    for (const id of selection) {
      if (pointIds.has(id)) sel.points.push(id);
      const runId = runIdOfElement(id);
      const index = segmentIndexOf(id);
      if (runId != null && index != null && !seen.has(`${runId}:${index}`)) {
        seen.add(`${runId}:${index}`);
        sel.segments.push({ runId, index });
      }
    }
    if (!sel.points.length && !sel.segments.length) {
      files.setMessage("Selecione pontos locados ou trechos para mover (os elementos dos IFCs de referência não podem ser movidos).");
      return;
    }
    const res = moveNetwork(store.runs, store.points, sel, d);
    if (!res.ok) {
      files.setMessage(res.reason);
      return;
    }
    store.mutate((cur) => ({
      ...cur,
      points: cur.points.map((p) => {
        const np = res.points.get(p.id);
        if (!np) return p;
        // Altura do ponto acompanha o movimento vertical (teto: afastamento abaixo do teto).
        const dyMm = Math.round(d[1] * 1000);
        const teto = COMPONENT_BY_ID[p.componentId]?.mounting === "teto";
        return { ...p, position: np, ...(dyMm ? { height: p.height + (teto ? -dyMm : dyMm) } : {}) };
      }),
      runs: cur.runs.map((r) => (res.runs.has(r.id) ? { ...r, vertices: res.runs.get(r.id)! } : r)),
    }));
    files.setMessage(`Movido ${label}: ${res.movedPoints} ponto(s) e ${res.movedRuns} trecho(s), com o que está ligado a eles.`);
  };
  /** Deslocamento em planta (coordenadas do projeto) convertido para a cena. */
  const planDeltaToScene = useCallback(
    (dx: number, dy: number): Vec3 => {
      const cs = model?.coordinates;
      if (!cs) return [dx, 0, -dy];
      const o = cs.ifcToWorld([0, 0, 0]);
      const b = cs.ifcToWorld([dx, dy, 0]);
      return [b[0] - o[0], 0, b[2] - o[2]];
    },
    [model],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const keys: Record<string, [number, number, number]> = { ArrowRight: [1, 0, 0], ArrowLeft: [-1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] };
      const k = keys[e.key];
      if (!k || moveKeyBlocked.current) return;
      e.preventDefault();
      // Passo: o do PASSO (F9) quando ligado, senão 50 mm; Shift = 1/5 (fino); Ctrl = 10×.
      const aids = getDrawAids();
      const base = aids.stepOn && aids.step > 0 ? aids.step / 1000 : 0.05;
      const step = e.shiftKey ? base / 5 : e.ctrlKey || e.metaKey ? base * 10 : base;
      const d = planDeltaToScene(k[0] * step, k[1] * step);
      d[1] = k[2] * step;
      const dir = k[2] ? (k[2] > 0 ? "para cima" : "para baixo") : e.key === "ArrowRight" ? "para +X" : e.key === "ArrowLeft" ? "para −X" : e.key === "ArrowUp" ? "para +Y" : "para −Y";
      moveRef.current(d, `${String(Math.round(step * 1e4) / 10).replace(".", ",")} mm ${dir}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [planDeltaToScene]);
  // Atalhos do teclado (Configurações › Atalhos do teclado): letras digitadas (L, MV, VG…),
  // combinações (Ctrl+S, Ctrl+Z…) e teclas F dos auxílios de desenho (F3, F8…).
  const shortcutRef = useRef<(c: ShortcutCommand) => void>(() => {});
  shortcutRef.current = (c) => {
    const t = c.target;
    if ("special" in t) return t.special === "voo" ? toggleFlyRef.current() : setAtalhosOpen(true);
    if ("aid" in t) {
      const k = t.aid;
      return setDrawAids((s) =>
        k === "ortho" ? { ...s, ortho: !s.ortho, polar: s.ortho ? s.polar : false } : k === "polar" ? { ...s, polar: !s.polar, ortho: s.polar ? s.ortho : false } : { ...s, [k]: !s[k] },
      );
    }
    if ("action" in t) return onAction(t.action);
    if (!model) return files.setMessage(`${c.label}: abra um modelo primeiro.`);
    if ("vis" in t) {
      if (t.vis.op !== "show-all" && !selection.length) return files.setMessage(`${c.label}: selecione um elemento primeiro.`);
      return applyVisibility(t.vis, selection);
    }
    chooseTool(t.tool, t.tool.kind === "propriedades" ? null : toolDisc);
  };
  // Modo de voo (3D): liga/desliga; sair do 3D desliga.
  toggleFlyRef.current = () => {
    const vw = viewerRef.current;
    if (!vw || !model) return files.setMessage("Modo de voo: abra um modelo primeiro.");
    const on = !vw.isFlying();
    if (on) setView("3d");
    vw.setFly(on);
    files.setMessage(on ? "Modo de voo: W/A/S/D andam, Q/E descem/sobem, Shift acelera, arraste com o botão esquerdo para olhar em volta. Esc sai." : "Modo de voo desligado.");
  };
  useEffect(() => {
    if (view !== "3d" && flying) viewerRef.current?.setFly(false);
  }, [view, flying]);
  const flyingRef = useRef(flying);
  flyingRef.current = flying;
  const designingRef = useRef(designing);
  designingRef.current = designing;
  const atalhosOpenRef = useRef(atalhosOpen);
  atalhosOpenRef.current = atalhosOpen || !!cfgSection;
  const typedShortcut = useAtalhos({ run: (c) => shortcutRef.current(c), paused: () => !!designingRef.current || atalhosOpenRef.current || flyingRef.current });
  // Combinações do mouse criadas pelo usuário: o elemento sob o cursor entra na seleção antes.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  useMouseCombos({
    run: (id, under) => {
      const c = SHORTCUT_BY_ID[id];
      if (!c) return;
      if (under != null && !selectionRef.current.includes(under)) {
        setSelection([under]);
        // Espera a seleção chegar ao comando (próximo quadro).
        requestAnimationFrame(() => setTimeout(() => shortcutRef.current(c), 0));
      } else shortcutRef.current(c);
    },
    selection: () => selectionRef.current,
    select: (ids) => setSelection(ids),
    message: (t) => files.setMessage(t),
    paused: () => !!designingRef.current || atalhosOpenRef.current,
  });
  // Configurações › Mouse no 3D (botão que gira, rolagem, duplo clique do meio).
  const mousePrefs = appPrefs.mouse;
  useEffect(() => {
    viewerRef.current?.setMousePrefs(mousePrefs);
  }, [mousePrefs, model]);
  const drawAids = useDrawAids();

  // Teclado em todo o app: Ctrl+Z desfaz, Ctrl+Y (ou Ctrl+Shift+Z) refaz e Delete apaga a
  // seleção direto (só os elementos criados no app; os dos IFCs não são apagados).
  const keysRef = useRef({ store, selection, view, designing, files });
  keysRef.current = { store, selection, view, designing, files };
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable);
    const onKey = (e: KeyboardEvent) => {
      const k = keysRef.current;
      if (e.defaultPrevented || typing(e.target) || k.designing) return;
      const mod = e.ctrlKey || e.metaKey;
      // Ctrl+Z / Ctrl+Y são atalhos configuráveis (useAtalhos).
      if (e.key === "Delete" && !mod && k.view !== "fluxograma" && k.selection.length) {
        e.preventDefault();
        const n = deleteSelection(k.store, k.selection);
        if (n) {
          setSelection([]);
          k.files.setMessage(deletedText(n));
        } else k.files.setMessage("Elementos dos modelos IFC não podem ser apagados (são de terceiros, só leitura).");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (viewerRef.current) {
      viewerRef.current.ortho = drawAids.ortho;
      viewerRef.current.moveStep = drawAids.stepOn ? drawAids.step / 1000 : 0;
    }
  }, [drawAids.ortho, drawAids.stepOn, drawAids.step]);
  // 3D: arrastar com o botão direito sobre um ponto ou trecho (em Selecionar) move a seleção.
  const move3dAllowed = useRef(false);
  move3dAllowed.current = tool.kind === "propriedades" && view === "3d";
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.canMove = (id) => move3dAllowed.current && (segmentIndexOf(id) != null || (id < 0 && id > -800000) || archIdOf(id) != null);
    v.onMoveBy = (d, copy) => {
      const fmt = (x: number) => x.toFixed(2).replace(".", ",");
      if (copy) return copyByRef.current(d);
      moveRef.current(d, d[1] ? `${fmt(Math.abs(d[1]))} m ${d[1] > 0 ? "para cima" : "para baixo"}` : `${fmt(Math.hypot(d[0], d[2]))} m`);
    };
  }, []);
  const pickMany = useCallback((all: number[], mode: PickMode) => {
    const ids = all.filter((id) => ifcBlockOf(id) == null);
    setSelection((cur) => applyPick(cur, ids, mode));
  }, []);

  // ---- Unidades (apartamentos) do IFC de arquitetura ------------------------------------------
  const [unitsBusy, setUnitsBusy] = useState(false);
  const detectUnits = () => {
    const m = planModel;
    if (!m) return;
    setUnitsBusy(true);
    // Deixa a tela mostrar "Lendo o IFC…" antes do cálculo (alguns segundos em modelos grandes).
    window.setTimeout(() => {
      try {
        const meshes = new Map(m.meshes.map((x) => [x.expressID, x]));
        const levels = wallLevels(m.elements, m.storeyLevels);
        const wet = m.elements.some((e) => fixtureKind(e) === "bacia" || fixtureKind(e) === "chuveiro");
        const found = levels.map((l, i) => detectLevel(l, m.elements, meshes, { nextY: levels[i + 1]?.y, requireWet: wet }));
        for (const l of found) delete l.preview;
        const types = classifyUnits(found.flatMap((l) => l.units));
        const n = found.reduce((s, l) => s + l.units.length, 0);
        store.setProfile((p) => {
          const base = p ?? EMPTY_PROFILE;
          return { ...base, unidades: syncCopies(unitsState(found, types, base.unidades), store.groups.instances) };
        }, null);
        files.setMessage(
          n
            ? `${n} unidade(s) em ${found.filter((l) => l.units.length).length} nível(is), ${types.length} tipo(s). ${wet ? "" : "O IFC não tem bacias/chuveiros: unidades pelos ambientes fechados."}`
            : "Nenhuma unidade encontrada: o IFC precisa das paredes e portas (e, de preferência, das louças) dos apartamentos.",
        );
      } finally {
        setUnitsBusy(false);
      }
    }, 30);
  };
  const insertUnitCopies = (typeId: string, groupId: string) => {
    const cur = store.profile?.unidades;
    const gtype = store.groups.types.find((t) => t.id === groupId);
    const src = gtype && store.groups.instances.find((i) => i.id === gtype.source);
    if (!cur || !gtype || !src || !model) return;
    let state = syncCopies({ ...cur, types: cur.types.map((t) => (t.id === typeId ? { ...t, group: groupId } : t)) }, store.groups.instances);
    const plan = plannedCopies(state, typeId, src);
    if ("error" in plan) return files.setMessage(`${plan.error} Desenhe a cópia de referência dentro de uma unidade do tipo (ou use "Definir ponto de inserção" em Grupos).`);
    let part = { points: store.points, runs: store.runs, groups: store.groups };
    const copies = new Map<string, string>();
    let k = 0;
    for (const p of plan) {
      const c = placeCopy(part.groups, groupId, p.at, part.points, part.runs, model.storeyLevels);
      if (!c) continue;
      let groups = c.groups;
      if (gtype.unit && p.unit.status !== "diferente") groups = renameCopy(groups, c.instance.id, `${p.unit.level} · ${p.unit.id}`);
      if (p.unit.status === "diferente") {
        // Diferente: a cópia vira um grupo próprio (ajustes só nela).
        const id = `grupo-${Date.now().toString(36)}-u${k++}`;
        groups = { types: [...groups.types, { id, name: `${gtype.name} · ${p.unit.id}`, source: c.instance.id }], instances: groups.instances.map((i) => (i.id === c.instance.id ? { ...i, typeId: id } : i)) };
      }
      part = { points: [...part.points, ...c.points], runs: [...part.runs, ...c.runs], groups };
      copies.set(p.unit.id, c.instance.id);
    }
    const from = unitOfCopy(state, src);
    state = { ...state, units: state.units.map((u) => (copies.has(u.id) ? { ...u, copy: copies.get(u.id) } : u === from ? { ...u, copy: src.id } : u)) };
    const final = part;
    store.mutate((c) => ({ ...c, points: final.points, runs: final.runs, groups: final.groups }));
    store.setProfile((p) => (p ? { ...p, unidades: state } : p), null);
    const perLevel = new Map<string, number>();
    for (const p of plan) if (copies.has(p.unit.id)) perLevel.set(p.unit.level, (perLevel.get(p.unit.level) ?? 0) + 1);
    files.setMessage(
      `${copies.size} cópia(s) de "${gtype.name}" inserida(s) nas unidades do ${state.types.find((t) => t.id === typeId)?.name ?? "tipo"}: ${[...perLevel].map(([l, n]) => `${l} ${n}`).join(", ") || "nenhuma"}.`,
    );
  };

  const disc = toolDisc ? DISCIPLINE_TABS[toolDisc] : null;
  const selectedOne = selection.length === 1 ? (elementById.get(selection[0]) ?? null) : null;
  const viewer = viewerRef.current;
  // Sem ferramenta ativa (seleção), o painel da direita some: as propriedades ficam na coluna esquerda.
  const rightWidth = view === "fluxograma" && tool.kind === "propriedades" ? 380 : tool.kind === "propriedades" ? 0 : tool.kind === "pranchas" ? 400 : tool.kind === "programa" ? 620 : tool.kind === "perfil" ? 640 : 460;
  const resolveCeiling = useMemo(() => (viewer && model ? makeCeilingResolver(viewer, elementById, model.storeyLevels) : null), [viewer, model, elementById]);
  const slabAt = useMemo(() => (viewer && model ? makeSlabProbe(viewer, elementById, model.storeyLevels) : null), [viewer, model, elementById]);
  /** Laje acima de um ponto qualquer (m): procura a partir do pavimento abaixo dele (tirantes do bandejamento). */
  const ceilingAt = useMemo(
    () =>
      slabAt && model
        ? (x: number, z: number, y: number) => {
            const below = model.storeyLevels.filter((s) => s.level <= y + 0.01).map((s) => s.level);
            return slabAt(x, z, below.length ? Math.max(...below) : y);
          }
        : undefined,
    [slabAt, model],
  );
  /** Bandejas com algum trecho visível (lista de materiais do bandejamento). */
  const visibleTrayRuns = useMemo(() => {
    const ids = new Set(visibleElements.map((e) => e.expressID));
    return store.runs.filter((r) => isTrayRun(r) && r.vertices.slice(1).some((_, i) => ids.has(segmentElementId(r.id, i))));
  }, [visibleElements, store.runs]);
  const projectName = (fileName ?? "").replace(/\.(ifc|sebmod)$/i, "");

  // ---- Fluxogramas -------------------------------------------------------------------------
  const flowDef = flowId ? (store.views.find((v) => v.id === flowId && v.kind === "fluxograma" && v.flow) ?? null) : null;
  const activeSystem: FlowSystem = flowDef?.flow ? flowSystem(flowDef.flow) : "eletrica";
  const flowViewsOf = (sys: FlowSystem) => store.views.filter((v) => v.kind === "fluxograma" && v.flow && flowSystem(v.flow) === sys);
  const flowViews = flowViewsOf(activeSystem);
  const updateFlowOf = useCallback(
    (id: string, fn: (f: FlowData) => FlowData, key: string | null = null) =>
      store.setViews((l) => l.map((v) => (v.id === id && v.flow ? { ...v, flow: fn(v.flow) } : v)), key && `fluxo:${id}:${key}`),
    [store],
  );
  const openFlowRef = useRef<(v: ViewDef) => void>(() => {});
  openFlowRef.current = (v) => {
    setFlowId(v.id);
    setFlowSel(null);
    setFlowMode({ kind: "sel" });
    setClosedTabs((c) => c.filter((x) => x !== "fluxograma"));
    setView("fluxograma");
    setRightOpen(true);
  };
  const newFlowView = (sys: FlowSystem = activeSystem) => {
    if (!model) return;
    const n = flowViewsOf(sys).length;
    const water = sys === "agua-fria";
    const v: ViewDef = {
      id: newFlowId("fluxo-"),
      name: n ? `${water ? "Água fria" : "Fluxograma"} ${n + 1}` : water ? "Água fria · distribuição" : "Distribuição geral",
      kind: "fluxograma",
      section: "trabalho",
      scale: 50,
      flow: newFlow(water ? "hidraulica" : "eletrica", model.storeys, store.profile, sys),
    };
    store.setViews((l) => [...l, v]);
    openFlowRef.current(v);
  };
  /** Exemplo: 2 torres com medição nos andares (substitui o perfil do empreendimento, se confirmado). */
  const addFlowExample = () => {
    if (store.profile?.floors.length && !window.confirm("O exemplo substitui o perfil do empreendimento atual. Continuar?")) return;
    const water = activeSystem === "agua-fria";
    const ex = water ? exampleTwoTowersWater() : exampleTwoTowersBusway();
    store.setProfile(() => ex.profile, null);
    const v: ViewDef = {
      id: newFlowId("fluxo-"),
      name: water ? "Exemplo · 2 torres, água fria" : "Exemplo · 2 torres, medição nos andares",
      kind: "fluxograma",
      section: "trabalho",
      scale: 50,
      flow: ex.flow,
    };
    store.setViews((l) => [...l, v]);
    openFlowRef.current(v);
  };
  const openFlows = (sys?: FlowSystem) => {
    if (!sys) return flowDef ? openFlowRef.current(flowDef) : flowViews.length ? openFlowRef.current(flowViews[0]) : newFlowView();
    if (flowDef && activeSystem === sys) return openFlowRef.current(flowDef);
    const list = flowViewsOf(sys);
    return list.length ? openFlowRef.current(list[0]) : newFlowView(sys);
  };
  openFlowsRef.current = openFlows;
  newFlowRef.current = newFlowView;
  /** Quadros locados no modelo, com a carga instalada dos circuitos de cada um. */
  const flowCtx = useMemo((): FlowContext => {
    const boards = store.points
      .filter((p) => COMPONENT_BY_ID[p.componentId]?.ifcType === "IFCELECTRICDISTRIBUTIONBOARD")
      .map((p) => {
        let loadVA = 0;
        for (const c of store.circuits) if (c.panel === p.guid) for (const q of store.points) if (q.circuit === c.uid) loadVA += pointPowerVA(q, c.powerFactor);
        return { guid: p.guid, tag: p.tag, storey: p.storey, loadVA };
      });
    return { boards };
  }, [store.points, store.circuits]);
  const flowIssues = useMemo(() => (flowDef?.flow ? checkFlow(flowDef.flow, flowCtx) : []), [flowDef, flowCtx]);
  /** "Locar no modelo": abre a locação do quadro; o próximo quadro locado fica vinculado ao bloco. */
  const pendingLocate = useRef<{ viewId: string; blockId: string; known: Set<number> } | null>(null);
  const locateBlock = (blockId: string) => {
    if (!flowDef) return;
    pendingLocate.current = { viewId: flowDef.id, blockId, known: new Set(store.points.map((p) => p.id)) };
    const b = flowDef.flow?.blocks.find((x) => x.id === blockId);
    const st = b && flowDef.flow?.layout === "pavimentos" ? flowDef.flow.storeys.find((s) => s === (b ? blockStoreyOf(flowDef.flow!, b) : null)) : null;
    if (st && model?.storeys.includes(st)) setStorey(st);
    setClosedTabs((c) => c.filter((x) => x !== "planta"));
    setView("planta");
    chooseTool({ kind: "locacao", componentId: "quadro-distribuicao" }, "eletrica");
    files.setMessage(`Clique na planta para locar o quadro ${b?.tag ?? ""}: ele fica vinculado ao fluxograma.`);
  };
  useEffect(() => {
    const pend = pendingLocate.current;
    if (!pend) return;
    const fresh = store.points.find((p) => !pend.known.has(p.id) && COMPONENT_BY_ID[p.componentId]?.ifcType === "IFCELECTRICDISTRIBUTIONBOARD");
    if (!fresh) return;
    pendingLocate.current = null;
    const v = store.views.find((x) => x.id === pend.viewId);
    const b = v?.flow?.blocks.find((x) => x.id === pend.blockId);
    if (!b) return;
    updateFlowOf(pend.viewId, (f) => ({ ...f, blocks: f.blocks.map((x) => (x.id === b.id ? { ...x, pointGuid: fresh.guid } : x)) }));
    if (b.tag) store.update([fresh.id], () => ({ tag: b.tag }));
    files.setMessage(`Quadro ${b.tag} locado no ${fresh.storey ?? "modelo"} e vinculado ao fluxograma.`);
  }, [store.points, store.views, updateFlowOf, store, files]);
  const showBoard = (guid: string) => {
    const p = store.points.find((x) => x.guid === guid);
    if (!p) return;
    if (p.storey && model?.storeys.includes(p.storey)) setStorey(p.storey);
    setClosedTabs((c) => c.filter((x) => x !== "planta"));
    setView("planta");
    setSelection([p.id]);
  };
  const placeFlowOnSheet = () => {
    if (!flowDef) return;
    if (flowDef.section !== "documentacao") {
      updateView({ ...flowDef, section: "documentacao" });
      files.setMessage(`"${flowDef.name}" passou para Documentação (só as vistas de documentação vão para as folhas).`);
    }
    // Escala que cabe na folha (área útil aproximada de cada formato, em mm); folha nova vai para A0 se precisar.
    const AREA: Record<SheetFormat, [number, number]> = { A0: [915, 745], A1: [585, 510], A2: [350, 350], A3: [350, 185], A4: [235, 105] };
    const bb = boundsOf(flowPrims(flowDef.flow!, { legend: true }));
    const w = bb ? bb.max[0] - bb.min[0] : 0;
    const h = bb ? bb.max[1] - bb.min[1] : 0;
    const SCALES = [25, 50, 75, 100, 125, 150, 200, 250];
    const fit = (fmt: SheetFormat) => SCALES.find((k) => (w * 1000) / k <= AREA[fmt][0] && (h * 1000) / k <= AREA[fmt][1]) ?? 250;
    const target = sheetId ?? store.sheets[0]?.id ?? null;
    const fmt: SheetFormat = target ? (store.sheets.find((x) => x.id === target)?.format ?? "A1") : "A1";
    let scale = Math.max(flowDef.scale, fit(fmt));
    if (!target && scale > 100 && fit("A0") <= 100) {
      scale = Math.max(flowDef.scale, fit("A0"));
      updateView({ ...flowDef, section: "documentacao", scale });
      const sh = newSheet([flowDef.id], "A0");
      files.setMessage(`"${flowDef.name}" foi para uma folha A0 em 1:${scale}, para caber inteiro.`);
      return openSheet(sh.id);
    }
    if (scale !== flowDef.scale) {
      updateView({ ...flowDef, section: "documentacao", scale });
      files.setMessage(`"${flowDef.name}" em 1:${scale} para caber na folha ${fmt}.`);
    }
    addToSheet(flowDef.id, target);
  };

  const rightPanel = () => {
    if (tool.kind === "visibilidade")
      return (
        <div className="panel-body">
          <VisibilityEditor
            title="Visibilidade geral"
            hint="Desmarque para ocultar em todas as vistas (plantas, cortes, 3D) e nas folhas. O cadeado bloqueia a seleção em todas as vistas (ex.: um IFC vinculado). Para ocultar só numa vista, use as Propriedades da vista (sem nada selecionado)."
            rules={store.visibility}
            onChange={(r) => store.setVisibility(() => r)}
            catalog={visibilityCatalog}
            locks
            lockScope="em todas as vistas"
          />
        </div>
      );
    if (tool.kind === "perfil")
      return (
        <PerfilPanel
          profile={store.profile}
          onChange={store.setProfile}
          modelStoreys={
            model
              ? model.storeyLevels.map((s) => ({ name: s.name, elevation: Math.round(model.coordinates.worldToIfc([0, s.level, 0])[2] * 1000) / 1000 }))
              : []
          }
          flowCount={store.views.filter((v) => v.kind === "fluxograma").length}
          servidor={store.cde.servidor}
          units={
            <UnidadesSection
              state={store.profile?.unidades ?? null}
              groups={store.groups}
              busy={unitsBusy}
              levels={store.profile?.unidades?.levels ?? []}
              onDetect={detectUnits}
              onChange={(fn) => store.setProfile((p) => (p?.unidades ? { ...p, unidades: fn(p.unidades) } : p), "unidades")}
              onInsert={insertUnitCopies}
              onClear={() =>
                store.setProfile((p) => {
                  if (!p) return p;
                  const { unidades: _u, ...rest } = p;
                  return rest;
                })
              }
            />
          }
          onApplyToFlows={() => {
            const p = store.profile;
            if (!p) return;
            store.setViews((l) => l.map((v) => (v.kind === "fluxograma" && v.flow ? { ...v, flow: applyProfile(v.flow, p) } : v)));
            files.setMessage("Perfil do empreendimento aplicado aos fluxogramas.");
          }}
        />
      );
    if (view === "fluxograma" && flowDef?.flow && tool.kind === "propriedades")
      return (
        <FlowPanel
          view={flowDef}
          flow={flowDef.flow}
          update={(fn, key) => updateFlowOf(flowDef.id, fn, key ?? null)}
          onRename={(name) => updateView({ ...flowDef, name })}
          onSection={(section) => updateView({ ...flowDef, section })}
          onScale={(scale) => updateView({ ...flowDef, scale })}
          hasProfile={!!store.profile?.floors.length}
          onApplyProfile={() => store.profile && updateFlowOf(flowDef.id, (f) => applyProfile(f, store.profile!))}
          onEditProfile={() => chooseTool({ kind: "perfil" })}
          sel={flowSel}
          setSel={setFlowSel}
          issues={flowIssues}
          ctx={flowCtx}
          modelStoreys={model?.storeys ?? []}
          onLocate={locateBlock}
          onShowBoard={showBoard}
        />
      );
    if (tool.kind === "calc") return <CalcPanel selected={selectedOne} which={tool.which} store={store} />;
    if (tool.kind === "biblioteca")
      return (
        <BibliotecaPanel
          points={store.points}
          choices={store.choices}
          onChoices={store.setChoices}
          onEditDesign={(d) => setDesigning(d ?? newDesign(undefined, newDesignUid()))}
          onPlace={(componentId) => {
            if (!model) {
              window.alert("Abra um modelo IFC para locar a família.");
              return;
            }
            chooseTool({ kind: "locacao", componentId }, null);
          }}
        />
      );
    if (tool.kind === "programa" && tool.section === "tipos" && !(model && viewer && resolveCeiling))
      return <ProgramaTiposOnly onSection={(section) => chooseTool({ kind: "programa", section })} />;
    if (!model || !viewer) return <div className="empty-side">Abra um modelo IFC em Arquivo › Abrir IFC.</div>;
    switch (tool.kind) {
      case "grupos":
        return (
          <GruposPanel
            store={store}
            viewer={viewer}
            selection={selection}
            onSelect={selectPoints}
            storeyLevels={model.storeyLevels}
            storey={storey}
            editing={groupEdit}
            onEdit={startGroupEdit}
            onMessage={files.setMessage}
          />
        );
      case "externos":
        return (
          <ExternosPanel
            model={model}
            elements={allElements}
            store={store}
            storey={activeViewDef?.storey ?? storey}
            onTool={setExtTool}
            onMessage={files.setMessage}
            onSelectPoints={selectPoints}
            teto={resolveCeiling ? (d, x, z, f) => resolveCeiling(d, DEFAULT_CEILING, x, z, f) : undefined}
          />
        );
      case "cfd":
        return <CfdPanel model={model} store={store} storey={activeViewDef?.storey ?? storey} onTool={setExtTool} elements={allElements} viewer={viewer} onVer3D={() => setView("3d")} />;
      case "luminotecnico":
        return <LuminotecnicoPanel model={model} store={store} storey={activeViewDef?.storey ?? storey} onTool={setExtTool} onSelectPoints={selectPoints} elements={allElements} viewer={viewer} onVer3D={() => setView("3d")} />;
      case "fundos":
        return (
          <FundosPanel
            underlays={store.underlays}
            storeys={model.storeys}
            base={store.base}
            onChange={store.setUnderlays}
            onAdd={addUnderlay}
            onAddFloor={store.base ? addBaseFloor : undefined}
            basePoint={store.basePoint ?? null}
            showBase={annotationOn(store.visibility, "ponto-base")}
            onShowBase={(v) => store.setVisibility((r) => setAnnotation(r, "ponto-base", v))}
            modelBounds={modelPlanBounds}
            picking={fundoPick}
            notice={fundoMsg}
            onPickBase={() => startFundoPick({ mode: "base" })}
            onAlign={(u) => startFundoPick({ mode: "align", id: u.id }, u.storey)}
            onCancelPick={() => onFundoDone("")}
            onClearBase={() => store.setBasePoint(null, (l) => l)}
          />
        );
      case "propriedades":
        return null;
      case "gestao":
        return (
          <GestaoPanel
            store={store}
            modelDisciplines={modelDisciplines}
            sheetDefaults={sheetDefaults}
            onOpenSheet={openSheet}
            makeFile={makeCdeFile}
            onLinkFromCde={linkFromCde}
            links={store.links}
            linkStatus={linkStatus}
            onGoToElements={goToGlobalIds}
          />
        );
      case "arq":
        return (
          <ArqPanel
            kind={tool.elem}
            structural={!!tool.structural}
            params={archParams}
            onChange={setArchParams}
            storey={archStorey}
            storeyHeight={archLevels.nextZ - archLevels.baseZ}
            count={store.arch.filter((e) => e.kind === tool.elem).length}
          />
        );
      case "locacao":
        return (
          <LocacaoPanel
            model={model}
            fileName={fileName}
            store={store}
            viewer={viewer}
            elementById={elementById}
            selection={selection}
            onSelect={selectPoints}
            systems={allSystems}
            groups={disc?.groups}
            preset={{ componentId: tool.componentId, n: tool.n }}
            storey={storey}
            onMounting={(mt) => {
              // Itens de teto aparecem na planta de teto; os de parede e piso, na de piso.
              const want = mt === "teto" ? "teto" : "piso";
              if (view === "planta" && floorPlan && floorPlan.type !== "geral" && floorPlan.type !== want) setPlanKey(PLAN_PREFIX[floorPlan.section][want]);
            }}
          />
        );
      case "tracado":
        return (
          <TracadoPanel
            model={model}
            fileName={fileName}
            store={store}
            viewer={viewer}
            selection={selection}
            onSelect={selectPoints}
            systems={allSystems}
            typeIds={disc?.runs}
            elementById={elementById}
            preset={{ typeId: tool.typeId, n: tool.n, from: tool.from }}
            storey={storey}
            onConfigureInstalls={() => chooseTool({ kind: "instalacoes" }, toolDisc)}
          />
        );
      case "instalacoes": {
        const counts: Partial<Record<InstallMode, number>> = {};
        for (const r of store.runs) if (isConduitRun(r) || r.install) counts[(r.install ?? DEFAULT_INSTALL).mode] = (counts[(r.install ?? DEFAULT_INSTALL).mode] ?? 0) + 1;
        return (
          <InstalacoesPanel
            settings={store.installSettings}
            onChange={store.setInstallSettings}
            counts={counts}
            onApply={() => {
              if (!slabAt) return;
              // Todas as redes com forma de instalação (as de altura livre ficam onde estão).
              const conduits = store.runs.filter((r) => (isConduitRun(r) || r.install) && r.install?.mode !== "livre");
              const changes = new Map(
                conduits.map((r) => {
                  const name = storeyAt(runFloorProbeY(r), model.storeyLevels);
                  const floorY = model.storeyLevels.find((l) => l.name === name)?.level ?? 0;
                  const mid = r.vertices[Math.floor(r.vertices.length / 2)];
                  const below = levelBelow(model.storeyLevels, floorY);
                  const floorSlab = below == null ? null : slabAt(mid[0], mid[2], below);
                  return [r.id, applyInstall(r, r.install ?? DEFAULT_INSTALL, { floorY, slabUnderside: slabAt(mid[0], mid[2], floorY), settings: store.installSettings, points: store.points, floorSlab })];
                }),
              );
              store.updateRuns([...changes.keys()], (r) => changes.get(r.id)!);
              files.setMessage(`${changes.size} trecho(s) levados às cotas das medidas atuais.`);
            }}
          />
        );
      }
      case "circuitos":
        return <CircuitosPanel model={model} fileName={fileName} store={store} selection={selection} onSelect={selectPoints} />;
      case "quantitativos":
        return (
          <QuantitiesPanel
            elements={visibleElements}
            assemblies={(() => {
              const visible = new Set(visibleElements.map((e) => e.expressID));
              return store.points.filter((p) => p.assembly && visible.has(p.id)).map((p) => p.assembly!);
            })()}
            fileName={fileName}
            onSelect={selectAndFrame}
            trayRuns={visibleTrayRuns}
            installSettings={store.installSettings}
            ceilingAt={ceilingAt}
            unitTypes={store.groups.types
              .filter((t) => t.unit)
              .map((t) => {
                const src = store.groups.instances.find((i) => i.id === t.source);
                const ids = src ? [...new Set(groupBlocks({ types: [t], instances: [src] }, store.points, store.runs, segmentElementId).keys())] : [];
                return { name: t.name, units: store.groups.instances.filter((i) => i.typeId === t.id).length, ids };
              })}
          />
        );
      case "interferencias":
        return (
          <ClashPanel
            elements={visibleElements}
            elementById={elementById}
            fileName={fileName}
            meshes={meshById}
            ignorePair={connected}
            onFocus={focusClash}
            onClear={clearHighlight}
          />
        );
      case "desenho":
        return (
          <DesenhoPanel
            cmd={tool.cmd}
            ctl={draft}
            store={store}
            selection={selection}
            setSelection={setSelection}
            hasClip={extraClip}
            onClearClip={() => onAction("removerCortes")}
            elementLabel={(id) => {
              const e = elementById.get(id);
              return e ? `${e.name || e.ifcType}` : `Elemento ${id}`;
            }}
          />
        );
      case "coordenadas":
        return <CoordenadasPanel fromIfc={hostModel!.georef} settings={store.georef} effective={georef} onChange={store.setGeoref} />;
      case "vinculos":
        return (
          <VinculosPanel
            hostName={fileName}
            host={hostModel!}
            links={store.links}
            data={linkData}
            status={linkStatus}
            onAdd={() => void addLinks()}
            onChange={(id, patch) => store.setLinks((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))}
            onRemove={removeLink}
            onRelocate={(id) => void relocateLink(id)}
            onReload={(id) => void reloadLink(id)}
            selectionLocked={(id) => !!store.visibility?.lockModels?.includes(id)}
            onLockSelection={(id, lock) => store.setVisibility((r) => toggleRule(r, "lockModels", id, lock))}
          />
        );
      case "programa":
        if (!resolveCeiling) return null;
        return (
          <ProgramaPanel
            section={tool.section}
            model={model}
            store={store}
            viewer={viewer}
            elementById={elementById}
            resolveCeiling={resolveCeiling}
            onSelect={selectPoints}
            onSection={(section) => chooseTool({ kind: "programa", section })}
          />
        );
      case "pranchas":
        if (!activeSheet || !sheetRender) return <div className="empty-side">Abra a vista Prancha para montar a folha.</div>;
        return (
          <FolhaPanel
            docName={(() => {
              if (!hasCoding(store.cde.coding)) return null;
              const d = sheetDefaults(activeSheet);
              const m = sheetDocMeta(activeSheet, store.sheets.indexOf(activeSheet), d.nivel, d.disciplina);
              return `${docCode(store.cde.coding, m)}_${m.revisao}`;
            })()}
            sheet={activeSheet}
            projectStamp={store.stamp}
            onProjectStamp={store.setStamp}
            onChange={(sh) => store.setSheets((l) => l.map((x) => (x.id === sh.id ? sh : x)), sh.id)}
            docViews={docViews}
            storeys3d={floors.map((f) => ({ storey: f.principal, name: f.name }))}
            onAdd3d={add3dToSheet}
            rendered={sheetRender.result}
            drawings={sheetRender.drawings}
            fileName={fileName}
            georef={georef}
            moveMode={moveMode}
            onMoveMode={setMoveMode}
            onOpenView={(id) => {
              const v = resolveView(id);
              if (v) openViewDef(v);
            }}
            onRotateView={(id, turns) => {
              const v = resolveView(id);
              if (v) updateView({ ...v, rotationTurns: (((v.rotationTurns ?? 0) + turns) % 4 + 4) % 4 || undefined });
            }}
            onRefreshImage={(id) =>
              setSnapshots((m) => {
                const n = new Map(m);
                n.delete(id);
                return n;
              })
            }
          />
        );
    }
  };

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <LogoMark size={28} />
          <span className="wordmark">
            Smart<span>Easy</span>BIM
          </span>
        </div>
        <nav className="top-nav" aria-label="Disciplinas">
          {visibleTabs.map((t) => (
            <button key={t.id} className={`top-tab ${top === t.id ? "active" : ""}`} onClick={() => chooseTop(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        {workspace && (
          <button className="ws-chip" onClick={() => setPickingWorkspace(true)} title="Trocar a disciplina de trabalho">
            <span className="ws-dot" style={{ background: workspaceColor(workspace) }} />
            {WORKSPACES.find((x) => x.id === workspace)?.label}
          </button>
        )}
        <div className="spacer" />
        <div className="project-title" title={fileName ?? ""}>
          {model ? (
            <>
              {projectName}
              {storey && <span className="muted-on-dark"> · {storeyView ?? storey}</span>}
            </>
          ) : (
            <span className="muted-on-dark">Nenhum modelo aberto</span>
          )}
        </div>
        <button
          className="icon-btn on-dark"
          onClick={() => setTheme(theme === "claro" ? "escuro" : "claro")}
          title={theme === "claro" ? "Fundo preto" : "Fundo branco"}
          aria-label="Alternar cor de fundo"
        >
          <Icon name={theme === "claro" ? "lua" : "sol"} size={18} />
        </button>
        <button className="btn save" onClick={files.save} disabled={!model}>
          Salvar{store.dirty && !store.isEmpty ? " •" : ""}
        </button>
      </header>

      <Ribbon
        tab={top}
        tool={tool}
        hasModel={!!model}
        pressed={pressed}
        disabledActions={{ desfazer: !store.canUndo, refazer: !store.canRedo }}
        hints={{ desfazer: "Desfazer (Ctrl+Z)", refazer: "Refazer (Ctrl+Y)" }}
        onTool={(t) => chooseTool(t, top in DISCIPLINE_TABS ? (top as DisciplineTab) : null)} onAction={onAction} />

      <main className="workspace" style={{ gridTemplateColumns: `${leftOpen ? 300 : 0}px minmax(0, 1fr) ${rightOpen ? rightWidth : 0}px` }}>
        <aside className={`sidebar docks ${leftOpen ? "" : "collapsed"}`} aria-hidden={!leftOpen}>
          {model && view === "fluxograma" && (
            <section className="dock open flow-dock">
              <div className="dock-body">
                <FlowSidebar system={activeSystem} flows={flowViews} activeId={flowId} onOpen={(v) => openFlowRef.current(v)} onNew={() => newFlowView()} onExample={addFlowExample} mode={flowMode} setMode={setFlowMode} />
              </div>
            </section>
          )}
          {model && resolveCeiling && slabAt && view !== "fluxograma" && (
            <section className={`dock ${propsOpen ? "open" : ""}`}>
              <button className="dock-head" onClick={() => setPropsOpen(!propsOpen)} aria-expanded={propsOpen}>
                <span className={`caret ${propsOpen ? "open" : ""}`}>▸</span> Propriedades
              </button>
              {propsOpen && selection.length === 0 && (view === "planta" || (view === "3d" && view3dDef)) && (
                <div className="dock-body">
                  <VistaPanel
                    view={view === "3d" ? view3dDef : activeViewDef}
                    shownRange={shownRange}
                    workDisplay={{ ...workDisplay, planType: planTypeOpen }}
                    onWorkDisplay={setWorkDisplay}
                    storey={storey}
                    projectDisciplines={store.disciplines}
                    available={planAvailable}
                    sheets={store.sheets}
                    onChange={(v) => {
                      updateView(v);
                      if (v.kind === "3d") setSnapshots((m) => (m.has(v.id) ? new Map([...m].filter(([k]) => k !== v.id)) : m));
                    }}
                    onAddToSheet={(target) => {
                      const v = view === "3d" ? view3dDef : activeViewDef;
                      if (v) addToSheet(v.id, target);
                    }}
                    onShow3D={() => activeViewDef && showCutIn3D(activeViewDef)}
                    onAmpliacao3D={view === "planta" && activeViewDef?.kind === "ampliacao" ? () => ampliacaoTo3d(activeViewDef) : undefined}
                    models3d={view === "3d" && model ? [{ key: HOST_MODEL_KEY, name: `${fileName ?? "IFC principal"} (principal)` }, ...store.links.map((l) => ({ key: l.id, name: l.name }))] : undefined}
                    underlayCount={view === "planta" ? store.underlays.filter((u) => u.storey === (activeViewDef?.storey ?? storey)).length : 0}
                    onUnderlays={view === "planta" ? () => chooseTool({ kind: "fundos" }) : undefined}
                    onSaveCamera={() => {
                      if (!view3dDef || !viewerRef.current) return;
                      const c = viewerRef.current.getCamera();
                      updateView({ ...view3dDef, eye: c.eye, target: c.target, frame: undefined });
                      setSnapshots((m) => new Map([...m].filter(([k]) => k !== view3dDef.id)));
                    }}
                  />
                  {(view === "3d" ? view3dDef : activeViewDef) && (
                    <VisibilityEditor
                      title="Visibilidade nesta vista"
                      hint="Desmarque para ocultar só nesta vista; o cadeado trava (continua visível, mas não pode ser selecionado nem alterado). O que estiver oculto na Visibilidade geral (Modelo › Visibilidade geral) some em todas."
                      rules={(view === "3d" ? view3dDef : activeViewDef)!.hidden}
                      onChange={(r) => {
                        const v = (view === "3d" ? view3dDef : activeViewDef)!;
                        updateView({ ...v, hidden: r });
                      }}
                      catalog={visibilityCatalog}
                      locks
                    />
                  )}
                </div>
              )}
              {propsOpen && !(selection.length === 0 && (view === "planta" || (view === "3d" && view3dDef))) && (
                <div className="dock-body">
                  {selection.length > 0 && (
                    <HideSelectionBar
                      count={selection.length}
                      hasView={!!(view === "3d" ? view3dDef : view === "planta" ? activeViewDef : null)}
                      onHide={(what, where) => {
                        const els = selection.map((id) => elementById.get(id)).filter((e): e is ElementInfo => !!e);
                        const values =
                          what === "elements" ? [...new Set(selection.map(elementKey))] : what === "types" ? [...new Set(els.map((e) => e.ifcType))] : [...new Set(els.flatMap((e) => e.systems))];
                        if (!values.length) return files.setMessage("Os elementos selecionados não têm sistema.");
                        const target = view === "3d" ? view3dDef : view === "planta" ? activeViewDef : null;
                        if (where === "view" && target) updateView({ ...target, hidden: addToRule(target.hidden, what, values) });
                        else store.setVisibility((v: HideRules) => addToRule(v, what, values));
                        setSelection([]);
                        files.setMessage(`${what === "elements" ? "Elemento(s)" : what === "types" ? "Tipo(s)" : "Sistema(s)"} oculto(s) ${where === "view" && target ? "nesta vista" : "em todas as vistas"}. Para mostrar de novo: ${where === "view" && target ? "Propriedades da vista (sem seleção)" : "Modelo › Visibilidade geral"}.`);
                      }}
                    />
                  )}
                  <ParamsPanel
                    selection={selection}
                    elementById={elementById}
                    store={store}
                    model={model}
                    getProperties={getProperties}
                    resolveCeiling={resolveCeiling}
                    slabAt={slabAt}
                    systems={allSystems}
                    onFrame={selectAndFrame}
                    georef={georef}
                  />
                </div>
              )}
            </section>
          )}
          {model && (
            <section className={`dock ${browserOpen ? "open" : ""}`}>
              <button className="dock-head" onClick={() => setBrowserOpen(!browserOpen)} aria-expanded={browserOpen}>
                <span className={`caret ${browserOpen ? "open" : ""}`}>▸</span> Navegador
              </button>
              {browserOpen && (
                <div className="dock-body">
                  <VistasBrowser
                    floors={floorEntries}
                    views={store.views}
                    sheets={store.sheets}
                    active={
                      view === "planta"
                        ? floorPlan
                          ? floorKey(storey, subLevel)
                          : planKey
                        : view === "3d"
                          ? view3dId
                            ? `view:${view3dId}`
                            : storeyView
                              ? `3d:pav:${storeyView}`
                              : "3d:geral"
                          : view === "prancha" && sheetId
                            ? `sheet:${sheetId}`
                            : null
                    }
                    disciplines={store.disciplines}
                    available={planAvailable}
                    onDisciplines={store.setDisciplines}
                    onOpen={openKey}
                    onRename={(id, name) => {
                      const v = resolveView(id);
                      if (v) updateView({ ...v, name });
                    }}
                    onDelete={(key) => {
                      if (key.startsWith("sheet:")) {
                        const id = key.slice(6);
                        store.setSheets((l) => l.filter((x) => x.id !== id));
                        if (sheetId === id) setSheetId(null);
                        return;
                      }
                      const fk = parseFloorKey(key);
                      if (fk) {
                        // Nível extra do pavimento: apaga as plantas desse nível (trabalho e documentação).
                        const gone = (id: string) => {
                          const p = parseFloorPlanId(id);
                          return !!p && p.storey === fk.storey && p.sub === fk.sub;
                        };
                        store.mutate((cur) => ({
                          ...cur,
                          views: cur.views.filter((v) => !gone(v.id)),
                          drafts: cur.drafts.filter((d) => !d.view || !gone(d.view)),
                          sheets: cur.sheets.map((sh) => ({ ...sh, viewports: sh.viewports.filter((vp) => !gone(vp.viewId)) })),
                        }));
                        if (storey === fk.storey) setSubByStorey((m) => ({ ...m, [fk.storey]: 0 }));
                        return;
                      }
                      const id = key.slice(5);
                      store.mutate((cur) => ({
                        ...cur,
                        views: cur.views.filter((v) => v.id !== id),
                        drafts: cur.drafts.filter((d) => d.view !== id),
                        sheets: cur.sheets.map((sh) => ({ ...sh, viewports: sh.viewports.filter((vp) => vp.viewId !== id) })),
                      }));
                      if (planKey === key) setPlanKey(DEFAULT_PLAN_KEY);
                      if (view3dId === id) setView3dId(null);
                    }}
                    onDuplicate={duplicateKey}
                    onNewSheet={() => openSheet(newSheet().id)}
                    storeys={floors.map((f) => ({ storey: f.principal, name: f.name }))}
                    levelChoices={floors.map((f) => ({
                      storey: f.principal,
                      name: f.name,
                      levels: (floorLevels.get(f.principal) ?? []).filter((l) => l.sub > 0 && !floorEntries.some((e) => e.storey === f.principal && e.sub === l.sub)),
                    }))}
                    onAddLevel={(st, sub) => {
                      const label = floorLevels.get(st)?.find((l) => l.sub === sub)?.label;
                      const v = floorPlanOf(store.views, "trabalho", "piso", st, sub, label);
                      if (!store.views.some((x) => x.id === v.id)) store.setViews((l) => [...l, v]);
                      openKey(floorKey(st, sub));
                    }}
                    modelLevels={[...model.storeyLevels]
                      .sort((a, b) => a.level - b.level)
                      .map((l) => ({ name: l.name, label: fmtLevel(model.coordinates.worldToIfc([0, l.level, 0])[2]), floor: principalOf(model.storeyLevels, l.name) }))}
                    onAssignLevel={(st, target) => store.setFloorMap((m) => ({ ...m, [st]: target }))}
                    onResetFloors={Object.keys(store.floorMap).length ? () => store.setFloorMap(() => ({})) : null}
                    onAddPlanView={(st) => {
                      const name = floorName(model.storeyLevels, st);
                      const n = store.views.filter((v) => v.kind === "planta" && !isFloorPlanId(v.id) && v.storey === st).length + 2;
                      const v: ViewDef = { ...floorPlanOf(store.views, "trabalho", "piso", st), id: newViewId("planta"), name: `${name} — vista ${n}` };
                      store.setViews((l) => [...l, v]);
                      openViewDef(v);
                    }}
                    storey3d={storeyView}
                    onOpen3d={(st) => {
                      setView3dId(null);
                      chooseStorey(st);
                      setView("3d");
                    }}
                  />
                  {view !== "fluxograma" && (
                    <Navigator
                      elements={allElements}
                      systems={allSystems}
                      filters={filters}
                      onChange={setFilters}
                      visibleCount={visibleElements.length}
                      onIsolate={isolateDiscipline}
                      points={store.points}
                      circuits={store.circuits}
                      onCircuit={showCircuit}
                    />
                  )}
                </div>
              )}
            </section>
          )}
          {!model && <div className="empty-side">Abra um modelo IFC para navegar por vistas, pavimentos, disciplinas, sistemas e circuitos.</div>}
        </aside>

        <section className="center">
          <div className="view-tabs">
            <button className="icon-btn" onClick={() => setLeftOpen(!leftOpen)} title={leftOpen ? "Ocultar painel esquerdo" : "Mostrar painel esquerdo"} aria-pressed={leftOpen}>
              <Icon name="painelEsq" size={18} />
            </button>
            {model && (
              <>
                {!closedTabs.includes("planta") && (
                  <span className={`view-tab-wrap ${view === "planta" ? "active" : ""}`}>
                    <button className={`view-tab ${view === "planta" ? "active" : ""}`} title={viewTabTitle("planta")} onClick={() => setView("planta")}>
                      {activeViewDef && planKey.startsWith("view:")
                        ? activeViewDef.name
                        : `${PLAN_TYPE_LABEL[planTypeOpen]} · ${floorEntry?.name ?? storey}${floorEntry?.levelLabel ? ` (${floorEntry.levelLabel})` : ""}`}
                    </button>
                    <button className="tab-close" title="Fechar esta aba" aria-label="Fechar planta" onClick={() => closeTab("planta")}>
                      ×
                    </button>
                  </span>
                )}
                {!closedTabs.includes("3d") && (
                  <span className={`view-tab-wrap ${view === "3d" ? "active" : ""}`}>
                    <button className={`view-tab ${view === "3d" ? "active" : ""}`} title={viewTabTitle("3d")} onClick={() => setView("3d")}>
                      3D · {view3dDef ? view3dDef.name : (storeyView ?? "Modelo completo")}
                    </button>
                    <button className="tab-close" title="Fechar esta aba" aria-label="Fechar vista 3D" onClick={() => closeTab("3d")}>
                      ×
                    </button>
                  </span>
                )}
                {!closedTabs.includes("prancha") && (
                  <span className={`view-tab-wrap ${view === "prancha" ? "active" : ""}`}>
                    <button className={`view-tab ${view === "prancha" ? "active" : ""}`} title={viewTabTitle("prancha")} onClick={() => chooseTool({ kind: "pranchas" })}>
                      Prancha{activeSheet && view === "prancha" ? ` · ${activeSheet.name}` : ""}
                    </button>
                    <button className="tab-close" title="Fechar esta aba" aria-label="Fechar prancha" onClick={() => closeTab("prancha")}>
                      ×
                    </button>
                  </span>
                )}
                {flowDef && !closedTabs.includes("fluxograma") && (
                  <span className={`view-tab-wrap ${view === "fluxograma" ? "active" : ""}`}>
                    <button className={`view-tab ${view === "fluxograma" ? "active" : ""}`} title={viewTabTitle("fluxograma")} onClick={() => setView("fluxograma")}>
                      Fluxograma · {flowDef.name}
                    </button>
                    <button className="tab-close" title="Fechar esta aba" aria-label="Fechar fluxograma" onClick={() => closeTab("fluxograma")}>
                      ×
                    </button>
                  </span>
                )}
                {closedTabs.length > 0 && (
                  <select className="tab-reopen" value="" title="Abrir uma aba fechada" onChange={(e) => e.target.value && openTab(e.target.value as TabView)}>
                    <option value="">+</option>
                    {closedTabs.map((t) => (
                      <option key={t} value={t}>
                        {TAB_LABEL[t]}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
            <div className="spacer" />
            {/* Controles da vista: rolam na horizontal se faltar espaço; o botão do painel fica sempre visível. */}
            <div className="view-tools">
            {model && view === "planta" && (floorPlan || activeViewDef) && (
              <>
                {(floorPlan || barPlanLike) && (
                  <div className="segmented small" role="group" aria-label="Planta de piso, de teto ou geral">
                    {(["piso", "teto", "geral"] as const).map((t) => (
                      <button
                        key={t}
                        className={barType === t ? "on" : ""}
                        onClick={() => {
                          // Piso e teto começam na Documentação; a geral, no Trabalho.
                          if (floorPlan) return setPlanKey(PLAN_PREFIX[floorPlan.type === t ? floorPlan.section : t === "geral" ? "trabalho" : "documentacao"][t]);
                          if (activeViewDef) updateView({ ...activeViewDef, planType: t, range: rangeOf(activeViewDef.planType === t ? activeViewDef : null, t) });
                        }}
                        title={t === "teto" ? "Vigas do pavimento de cima" : t === "geral" ? "Do piso até o teto, com o forro hachurado" : "Vigas da laje de baixo"}
                      >
                        {t === "piso" ? "Piso" : t === "teto" ? "Teto" : "Geral"}
                      </button>
                    ))}
                  </div>
                )}
                <div className="segmented small" role="group" aria-label="Representação das instalações">
                  {(["simbolica", "real"] as const).map((st) => (
                    <button
                      key={st}
                      className={((activeViewDef ?? workDisplay).mepStyle ?? "simbolica") === st ? "on" : ""}
                      onClick={() => (activeViewDef ? updateView({ ...activeViewDef, mepStyle: st }) : setWorkDisplay((w) => ({ ...w, mepStyle: st })))}
                      title={st === "real" ? "Tubulações, equipamentos e caixas nas dimensões reais (preenchidos a 50%, linha de centro traço-ponto)" : "Símbolos e linhas, como nas plantas 2D"}
                    >
                      {st === "real" ? "Real" : "Simbólica"}
                    </button>
                  ))}
                </div>
                {((activeViewDef ?? workDisplay).mepStyle ?? "simbolica") === "real" && (
                  <label className="inline-check small" title="Na visualização real, mostrar também os símbolos de tomadas, interruptores e demais pontos">
                    <input
                      type="checkbox"
                      checked={!!(activeViewDef ?? workDisplay).realSymbols}
                      onChange={(e) => (activeViewDef ? updateView({ ...activeViewDef, realSymbols: e.target.checked }) : setWorkDisplay((w) => ({ ...w, realSymbols: e.target.checked })))}
                    />
                    símbolos
                  </label>
                )}
                <div className="segmented small" role="group" aria-label="Seção da planta">
                  {(["trabalho", "documentacao"] as const).map((sec) => (
                    <button
                      key={sec}
                      className={(floorPlan?.section ?? activeViewDef?.section) === sec ? "on" : ""}
                      onClick={() => {
                        if (floorPlan) return setPlanKey(PLAN_PREFIX[sec][floorPlan.type]);
                        if (activeViewDef) updateView({ ...activeViewDef, section: sec });
                      }}
                      title={sec === "trabalho" ? "Tudo visível" : "Só as disciplinas do projeto (vai para as folhas)"}
                    >
                      {sec === "trabalho" ? "Trabalho" : "Documentação"}
                    </button>
                  ))}
                </div>
              </>
            )}
            {model && view === "planta" && barType && activeViewDef && planRange && (floorPlan || activeViewDef.range) && (
              <div className="range-inputs" title="Faixa de visualização em relação ao nível base">
                <span className="muted small" title={barType === "teto" ? "Face inferior da laje de teto" : "Nível do piso da arquitetura"}>
                  base {fmtLevel(model.coordinates.worldToIfc([0, planRange.base, 0])[2])}
                </span>
                {(["below", "above"] as const).map((k) => (
                  <label
                    key={k}
                    className="cut-input"
                    title={
                      k === "below"
                        ? barType !== "teto"
                          ? "Corte inferior: instalações abaixo do piso até esta altura"
                          : "Corte inferior: todos os elementos abaixo da laje até esta altura"
                        : barType === "geral"
                          ? "Folga acima da face inferior da laje de teto: instalações até esta altura"
                          : barType === "piso"
                          ? "Corte superior: todos os elementos acima do piso até esta altura"
                          : "Corte superior: instalações acima da face inferior da laje até esta altura"
                    }
                  >
                    {k === "below" ? "inferior" : "superior"}
                    {/* Texto com rascunho: aceita vírgula e só grava ao sair do campo (ou Enter). */}
                    <DraftInput
                      inputMode="decimal"
                      value={String(shownRange?.[k] ?? rangeOf(activeViewDef, barType)[k]).replace(".", ",")}
                      title={k === "below" && barType !== "geral" ? (shownRange?.autoBelow ? "Automático: " : "") + (barType === "piso" ? "padrão na face inferior da laje de piso (apague o valor para voltar ao automático)" : "padrão 20 cm acima do piso (apague o valor para voltar ao automático)") : undefined}
                      onCommit={(t) => {
                        if (!t.trim() && k === "below" && barType !== "geral")
                          return updateView({ ...activeViewDef, planType: barType, range: { ...rangeOf(activeViewDef, barType), below: RANGE_AUTO } });
                        const n = Number(t.trim().replace(",", "."));
                        if (!Number.isFinite(n)) return;
                        updateView({ ...activeViewDef, planType: barType, range: { ...rangeOf(activeViewDef, barType), [k]: Math.max(0, n) } });
                      }}
                    />
                    m
                  </label>
                ))}
              </div>
            )}
            {model && view === "planta" && !floorPlan && !activeViewDef?.range && activeViewDef?.kind !== "corte" && activeViewDef?.kind !== "isometrico" && (
              <label className="cut-input" title="Altura do plano de corte acima do piso">
                corte
                <DraftInput
                  inputMode="decimal"
                  value={String(activeViewDef?.cutHeight ?? editorCut).replace(".", ",")}
                  onCommit={(t) => {
                    const n = Number(t.trim().replace(",", "."));
                    if (!Number.isFinite(n)) return;
                    const h = Math.max(0.2, n);
                    if (activeViewDef) updateView({ ...activeViewDef, cutHeight: h });
                    else setEditorCut(h);
                  }}
                />
                m
              </label>
            )}
            </div>
            <button
              className="icon-btn"
              onClick={() =>
                rightWidth === 0
                  ? files.setMessage("Em Selecionar o painel direito fica vazio: as propriedades estão na coluna esquerda. Ele abre com uma ferramenta — para o DWG, use Modelo › Fundos DWG (ou “Inserir DWG…” nas propriedades da planta).")
                  : setRightOpen(!rightOpen)
              }
              style={rightWidth === 0 ? { opacity: 0.45 } : undefined}
              title={rightWidth === 0 ? "Painel direito: aparece com uma ferramenta ativa (ex.: Modelo › Fundos DWG, Elétrica, Desenho). Em Selecionar, as propriedades ficam na coluna esquerda." : rightOpen ? "Ocultar painel direito" : "Mostrar painel direito"}
              aria-pressed={rightOpen && rightWidth > 0}
            >
              <Icon name="painelDir" size={18} />
            </button>
          </div>

          <div className="viewport">
            <div ref={viewerHost} className="viewer-host" />
            {groupEdit && model && (
              <div className="group-edit-bar" role="status">
                <span>
                  Editor do grupo <b>{store.groups.types.find((t) => t.id === store.groups.instances.find((i) => i.id === groupEdit.instanceId)?.typeId)?.name ?? ""}</b>: só o grupo está à vista. Altere os
                  elementos (os criados agora entram no grupo); ao concluir, todas as cópias acompanham.
                </span>
                <button
                  className="btn small primary"
                  onClick={() => {
                    const inst = store.groups.instances.find((i) => i.id === groupEdit.instanceId);
                    const added = [...store.points.map((p) => p.guid), ...store.runs.map((r) => r.guid)].filter((g) => !groupEdit.start.has(g));
                    const others = inst ? store.groups.instances.filter((i) => i.typeId === inst.typeId && i.id !== inst.id).length : 0;
                    // Cópia de unidade tipo: as alterações já foram para a referência; o que foi criado entra nela.
                    store.mutate((cur) => ({ ...cur, ...(inst && isVirtualCopy(cur.groups, inst) ? addToGroup(cur, groupEdit.instanceId, added, model.storeyLevels) : finishEdit(cur, groupEdit.instanceId, added, model.storeyLevels)) }));
                    startGroupEdit(null);
                    setSelection([]);
                    files.setMessage(`Grupo atualizado: ${others} outra(s) cópia(s) acompanharam a edição.`);
                  }}
                >
                  Concluir
                </button>
                <button
                  className="btn small"
                  onClick={() => {
                    const snap = groupSnapRef.current;
                    if (snap) store.mutate((cur) => ({ ...cur, points: snap.points, runs: snap.runs, groups: snap.groups }));
                    startGroupEdit(null);
                    setSelection([]);
                    files.setMessage("Edição do grupo cancelada: nada foi alterado.");
                  }}
                  title="Fecha o editor e descarta as alterações feitas no grupo"
                >
                  Cancelar
                </button>
              </div>
            )}
            {model && selectedLink && (
              <div className="group-edit-bar block-bar" role="status">
                <span>
                  {selectedLink.whole ? (
                    <>
                      {selectedLink.host ? "IFC principal" : isSebFile(selectedLink.name) ? "Projeto vinculado" : "IFC vinculado"} <b>{selectedLink.name}</b> selecionado como bloco ({selectedLink.count} elementos). Shift+clique seleciona só um elemento.
                    </>
                  ) : (
                    <>
                      Elemento do {selectedLink.host ? "IFC principal" : isSebFile(selectedLink.name) ? "projeto vinculado" : "IFC vinculado"} <b>{selectedLink.name}</b>
                      {selectedLink.host ? " (propriedades na coluna à esquerda)." : ": somente leitura (propriedades na coluna à esquerda)."}
                    </>
                  )}
                </span>
              </div>
            )}
            {!groupEdit && model && selectedBlock && (
              <div className="group-edit-bar block-bar" role="status">
                <span>
                  Grupo <b>{selectedBlock.name}</b> selecionado (bloco)
                  {selectedBlock.loose.length ? ` + ${selectedBlock.loose.length} elemento(s) fora do grupo.` : ": mova, gire, espelhe ou copie como uma peça só."}
                </span>
                {selectedBlock.loose.length > 0 && (
                  <button
                    className="btn small primary"
                    onClick={() => {
                      const n = selectedBlock.loose.length;
                      store.mutate((cur) => ({ ...cur, ...addToGroup(cur, selectedBlock.instanceId, selectedBlock.loose, model.storeyLevels) }));
                      setSelection([]);
                      files.setMessage(`${n} elemento(s) acrescentado(s) ao grupo ${selectedBlock.name}; as outras cópias também os receberam.`);
                    }}
                    title="Os elementos selecionados entram no grupo; as outras cópias recebem os equivalentes"
                  >
                    Acrescentar ao grupo
                  </button>
                )}
                <button
                  className="btn small primary"
                  onClick={() => {
                    startGroupEdit({ instanceId: selectedBlock.instanceId, start: new Set([...store.points.map((p) => p.guid), ...store.runs.map((r) => r.guid)]) });
                  }}
                  title="Abre o grupo no editor: só ele fica à vista; ao concluir, todas as cópias acompanham"
                >
                  Editar grupo
                </button>
              </div>
            )}
            {view === "vazio" && model && (
              <div className="empty-view">
                <p>Nenhuma aba aberta.</p>
                <div className="btn-row">
                  {TABS.map((t) => (
                    <button key={t} className="btn" onClick={() => openTab(t)}>
                      Abrir {TAB_LABEL[t].toLowerCase()}
                    </button>
                  ))}
                </div>
                <p className="muted small">Ou escolha uma vista ou folha no navegador “Vistas e folhas”, à esquerda.</p>
              </div>
            )}
            {view === "fluxograma" && model && flowDef?.flow && (
              <FlowCanvas
                view={flowDef}
                flow={flowDef.flow}
                update={(fn, key) => updateFlowOf(flowDef.id, fn, key ?? null)}
                sel={flowSel}
                setSel={setFlowSel}
                mode={flowMode}
                setMode={setFlowMode}
                issues={flowIssues}
                onPlaceOnSheet={placeFlowOnSheet}
              />
            )}
            {view === "planta" && model && viewer && storey && (
              <PlanEditor
                viewer={viewer}
                model={planModel ?? model}
                store={store}
                storey={activeViewDef?.storey ?? storey}
                cutHeight={activeViewDef?.cutHeight ?? editorCut}
                selection={selection}
                elementById={elementById}
                onPick={pick}
                onPickMany={pickMany}
                onContext={(id, x, y) => openContext(id, x, y)}
                dark={theme === "escuro"}
                fitSignal={fitSignal}
                planTool={planTool}
                forceModel={tool.kind === "fundos" && fundoPick?.mode === "base"}
                viewDef={activeViewDef}
                projectDisciplines={store.disciplines}
                beams={beamOptions(activeViewDef ?? { ...workDisplay, planType: planTypeOpen })}
                range={planRange}
                hidden={planHidden}
                mepStyle={(activeViewDef ?? workDisplay).mepStyle ?? "simbolica"}
                realSymbols={!!(activeViewDef ?? workDisplay).realSymbols}
                ghost={planGhost}
                doors={store.doors}
                onMoveBy={(d, copy) => (copy ? copyPlanRef.current(d) : moveRef.current(planDeltaToScene(d[0], d[1]), fmtLength(Math.hypot(d[0], d[1]))))}
                onContinueRun={(runId, which) => {
                  const r = store.runs.find((x) => x.id === runId);
                  if (!r) return;
                  const start = which === "start" ? r.vertices[0] : r.vertices[r.vertices.length - 1];
                  // Disciplina do tipo de trecho (a ativa, se ela tiver o tipo).
                  const disc = toolDisc && DISCIPLINE_TABS[toolDisc].runs.includes(r.typeId) ? toolDisc : ((Object.keys(DISCIPLINE_TABS) as DisciplineTab[]).find((d) => DISCIPLINE_TABS[d].runs.includes(r.typeId)) ?? null);
                  chooseTool({ kind: "tracado", typeId: r.typeId, from: { start: [start[0], start[1], start[2]], size: r.size.label, system: r.system, circuit: r.params.Circuito != null ? String(r.params.Circuito) : null } }, disc);
                  files.setMessage(`Continuando ${r.tag} a partir da ponta ${which === "start" ? "inicial" : "final"}.`);
                }}
              />
            )}
            {view === "3d" && model && viewer && <ViewCube viewer={viewer} />}
            {ctxMenu && (view === "3d" || view === "planta") && (
              <VisibilityMenu
                x={ctxMenu.x}
                y={ctxMenu.y}
                elements={ctxMenu.ids.map((i) => elementById.get(i)).filter((e): e is ElementInfo => !!e)}
                scope={visTarget ? "nesta vista" : "em todas as vistas"}
                canShowAll={canShowAll}
                onAction={(a) => applyVisibility(a, ctxMenu.ids)}
                onClose={() => setCtxMenu(null)}
              />
            )}
            {view === "3d" && model && (
              <SectionTools
                section={section}
                onChange={setSection}
                bounds={viewer?.getModelBounds() ?? null}
                cs={model.coordinates}
                storeyZ={storeyZ}
                open={sectionOpen}
                onOpen={setSectionOpen}
              />
            )}
            {view === "prancha" && sheetRender && (
              <PlanView
                sheet={sheetRender.result}
                selection={selection}
                onSelect={(ids, additive) => setSelection((cur) => (additive ? [...new Set([...cur, ...ids])] : ids))}
                fitSignal={fitSignal}
                moveMode={moveMode}
                viewports={sheetRender.result.viewports}
                onMoveViewport={moveViewport}
                textOf={(id) => {
                  const d = store.drafts.find((x) => x.id === id);
                  return d?.kind === "texto" ? d.text : null;
                }}
                onEditText={(id, text) => store.setDrafts((l) => l.map((x) => (x.id === id && x.kind === "texto" ? { ...x, text } : x)))}
                onOpenViewport={(id) => {
                  const v = resolveView(id);
                  if (v) openViewDef(v);
                }}
              />
            )}
            {!model && !progress && (
              <div className="welcome">
                <LogoMark size={72} light={theme === "escuro"} />
                <h1>
                  Smart<span>Easy</span>BIM
                </h1>
                <p>
                  Projetos de instalações MEP sobre modelos IFC. Comece um <b>novo projeto</b> escolhendo o modelo IFC de referência (Revit, Archicad etc.) ou
                  abra um projeto salvo (.seb). Os IFCs de terceiros só são lidos, nunca alterados.
                </p>
                <div className="welcome-actions">
                  <button className="btn primary" onClick={handleOpen}>
                    Novo projeto…
                  </button>
                  <button className="btn" onClick={() => setDwgDialog(true)}>
                    Novo projeto a partir de DWG/DXF…
                  </button>
                  <button className="btn" onClick={() => void files.open()}>
                    Abrir projeto…
                  </button>
                  <button className="btn" onClick={() => handleSample()}>
                    Abrir modelo de exemplo
                  </button>
                  <button className="btn" onClick={() => handleSample("exemplo-apartamento.ifc")}>
                    Exemplo de apartamento
                  </button>
                </div>
              </div>
            )}
            {cfgSection && !atalhosOpen && (
              <ConfiguracoesDialog
                section={cfgSection}
                onSection={setCfgSection}
                onClose={() => setCfgSection(null)}
                theme={theme}
                onTheme={setTheme}
                colorByDiscipline={colorMode === "disciplina"}
                onColorByDiscipline={(on) => setColorMode(on ? "disciplina" : "ifc")}
                onChangeWorkspace={() => {
                  setCfgSection(null);
                  setPickingWorkspace(true);
                }}
                onClearCache={() => onAction("limparCache")}
                onShortcuts={() => setAtalhosOpen(true)}
              />
            )}
            {atalhosOpen && <AtalhosDialog onClose={() => setAtalhosOpen(false)} />}
            {typedShortcut && <TypedShortcut typed={typedShortcut} />}
            {pecasArq && model && <PecasArquitetura model={model} store={store} onClose={() => setPecasArq(false)} onSelect={selectPoints} onMessage={files.setMessage} />}
            {dwgDialog && <NovoProjetoDwg onCancel={() => setDwgDialog(false)} onCreate={createDwgProject} />}
            {pickingWorkspace && <WorkspacePicker current={workspace ?? lastWorkspace} onChoose={chooseWorkspace} onCancel={workspace ? () => setPickingWorkspace(false) : null} />}
            {progress && (
              <div className="overlay">
                <div className="spinner" />
                <div className="progress-text">
                  {progress}
                  <button className="btn small" onClick={cancelIfcLoad} title="Interromper a leitura do IFC">
                    Cancelar
                  </button>
                  {progressFrac != null && progressFrac > 0 && progressFrac < 1 && (
                    <div className="progress-bar">
                      <div style={{ width: `${Math.round(progressFrac * 100)}%` }} />
                    </div>
                  )}
                </div>
              </div>
            )}
            {error && (
              <div className="error" onClick={() => setError(null)}>
                Erro ao abrir o modelo: {error}
              </div>
            )}
            {files.message && (
              <div className="toast" onClick={() => files.setMessage(null)}>
                {files.message}
              </div>
            )}
          </div>
        </section>

        <aside className={`panel ${rightOpen ? "" : "collapsed"}`} aria-hidden={!rightOpen}>
          {rightPanel()}
        </aside>
      </main>

      <footer className="status-bar">
        <span className={`dot ${progress ? "busy" : model ? "ok" : ""}`} />
        <span title={loadNote ?? undefined}>{progress ?? (model ? `Pronto${loadNote ? ` · ${loadNote}` : ""}` : "Sem modelo")}</span>
        {model && (
          <>
            <span className="sep" />
            <span>
              {fileName} · {model.schema} · {model.elements.length} elementos
            </span>
            <span className="sep" />
            <span>{tool.kind === "desenho" ? `${CMD_LABEL[tool.cmd]} · ${TOOL_HINT.desenho}` : TOOL_HINT[tool.kind]}</span>
          </>
        )}
        {model && <CursorReadout georef={georef} />}
        {model && (
          <>
            <span className="sep" />
            <DrawAidsBar />
          </>
        )}
        <div className="spacer" />
        {model && (
          <span className="num">
            {store.points.length} pontos · {store.runs.length} trechos · {store.circuits.length} circuitos
            {selection.length > 0 && ` · ${selection.length} selecionado${selection.length > 1 ? "s" : ""}`}
          </span>
        )}
        <span className="sep" />
        <span>Fundo {theme === "claro" ? "branco" : "preto"}</span>
      </footer>
      {designing && (
        <ElementEditor
          key={designing.uid}
          initial={designing}
          onCancel={() => setDesigning(null)}
          onSave={(d, place) => {
            void saveDesign(d);
            setDesigning(null);
            const id = designComponentId(d.uid);
            if (place && model) {
              chooseTool({ kind: "locacao", componentId: id }, null);
              files.setMessage(`Elemento "${d.label}" salvo na biblioteca: clique no modelo para locar.`);
            } else files.setMessage(`Elemento "${d.label}" salvo na biblioteca${place ? " (abra um modelo para locar)" : ""}.`);
          }}
        />
      )}
    </div>
  );
}

/** Coordenadas do cursor na planta: do projeto e, se houver survey point, do mapa (UTM). */
function CursorReadout({ georef }: { georef: Georef }) {
  const c = useCursor();
  if (!c) return null;
  const m = georef.map ? toMap(georef.map, c) : null;
  return (
    <>
      <span className="sep" />
      <span className="num" title="Coordenadas do projeto (IFC)">
        X {fmtCoord(c[0], 2)} · Y {fmtCoord(c[1], 2)}
      </span>
      {m && (
        <span className="num" title={georef.crs?.name ? `Coordenadas do mapa (${georef.crs.name})` : "Coordenadas do mapa"}>
          · E {fmtCoord(m[0], 2)} · N {fmtCoord(m[1], 2)}
        </span>
      )}
    </>
  );
}
