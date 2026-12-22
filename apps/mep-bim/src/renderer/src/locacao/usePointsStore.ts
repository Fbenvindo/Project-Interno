import type { ProjectStamp } from "../../../core/plan/titleLayout";
import type { SpaceZone } from "../../../core/autoCircuits";
import { PECAS_ARQ_VAZIO, type PecasArquitetura } from "../../../core/hidr/substituicao";
import { useCallback, useMemo, useState } from "react";
import { dimProjector, syncDims, syncRiserTags } from "../../../core/draft";
import { trimAtBoxes, type PlacedPoint } from "../../../core/points";
import type { Run } from "../../../core/runs";
import type { Circuit } from "../../../core/circuits";
import { syncQdCounts } from "../../../core/qdTerminal";
import { EMPTY_PROGRAM, type ProgramState } from "../../../core/program";
import type { LinkMeta } from "../../../ifc/federate";
import type { GeorefSettings } from "../../../core/georef";
import type { DraftEntity } from "../../../core/draft";
import type { ViewDef } from "../../../core/views";
import type { BuildingProfile } from "../../../core/building";
import type { SheetDef } from "../../../core/viewDrawing";
import type { Discipline } from "../../../core/types";
import { EMPTY_CHOICES, type ProjectChoices } from "../../../core/alternatives";
import { DEFAULT_INSTALL_SETTINGS, type InstallSettings } from "../../../core/conduits";
import type { HideRules } from "../../../core/visibility";
import type { DoorOverride } from "../../../core/plan/build";
import type { ArchElement } from "../../../core/arch";
import { EMPTY_CDE, type CdeData } from "../../../core/cde";
import type { DwgBase, Underlay } from "../../../core/dxf/underlay";
import { realignAll, type BasePoint } from "../../../core/dxf/basePoint";
import { ELETRICA_EXTERNA_VAZIA, type EletricaExterna } from "../../../core/eletricaExterna";
import { LUMINOTECNICA_PADRAO, type Luminotecnica } from "../../../core/luz/calculo";
import { EMPTY_GROUPS, syncGroupTransforms, type GroupData } from "../../../core/groups";
import { collapseUnits, expandUnits } from "../../../core/unidadeVirtual";

interface ProjectState {
  points: PlacedPoint[];
  runs: Run[];
  circuits: Circuit[];
  program: ProgramState;
  links: LinkMeta[];
  georef: GeorefSettings | null;
  drafts: DraftEntity[];
  views: ViewDef[];
  sheets: SheetDef[];
  /** Disciplinas do projeto: as que o IFC deste projeto entrega (vazio = todas as de instalações). */
  disciplines: Discipline[];
  /** Marca de referência por grupo e elemento escolhido entre alternativas equivalentes. */
  choices: ProjectChoices;
  /** Medidas das formas de instalação da infraestrutura no empreendimento. */
  installSettings: InstallSettings;
  /** Perfil do empreendimento: torres, pavimentos, alturas. */
  profile: BuildingProfile | null;
  /** Visibilidade geral (todas as vistas, folhas e o 3D). */
  visibility: HideRules;
  /** Ajustes das portas do IFC (lado da abertura, dobradiça, sem arco), por GlobalId. */
  doors: Record<string, DoorOverride>;
  /** Arquitetura e estrutura modeladas no app (paredes, portas, janelas, lajes, pilares, vigas). */
  arch: ArchElement[];
  /** Gestão da informação (ISO 19650): codificação, modelos e emissões. */
  cde: CdeData;
  /** Fundos em DWG/DXF por pavimento. */
  underlays: Underlay[];
  /** Projeto sem IFC: pavimentos do modelo base gerado (null = o modelo base é um IFC). */
  base: DwgBase | null;
  /** Ponto base do projeto: posiciona os fundos DWG de todos os pavimentos. */
  basePoint?: BasePoint | null;
  /** Grupos de instalações repetidas (banheiros, apartamentos, pavimentos). */
  groups: GroupData;
  /** Ajustes dos pavimentos: nível do modelo → pavimento cujo andar ele integra ("" = andar próprio). */
  floorMap?: Record<string, string>;
  /** Carimbo padronizado: campos globais do projeto e logo do cliente. */
  stamp?: ProjectStamp;
  /** Zona do ambiente escolhida pelo usuário (seca, molhada, externa), por GlobalId do IfcSpace. */
  spaceZones?: Record<string, SpaceZone>;
  /** Peças hidráulicas da arquitetura substituídas (correspondência e vínculos). */
  archFixtures?: PecasArquitetura;
  /** Pontos elétricos de arquivos externos: grupos (elemento do app) e vínculos. */
  eletricaExterna?: EletricaExterna;
  luminotecnica?: Luminotecnica;
}

export type ProjectSnapshot = ProjectState;

interface History {
  past: ProjectState[];
  present: ProjectState;
  future: ProjectState[];
  saved: ProjectState;
  /** Chave da última edição, para agrupar alterações seguidas do mesmo campo. */
  lastKey: string | null;
}

const LIMIT = 200;
const NO_MAP: Record<string, string> = {};
const NO_STAMP: ProjectStamp = {};
const NO_ZONES: Record<string, SpaceZone> = {};
const EMPTY: ProjectState = { points: [], runs: [], circuits: [], program: EMPTY_PROGRAM, links: [], georef: null, drafts: [], views: [], sheets: [], disciplines: [], choices: EMPTY_CHOICES, installSettings: DEFAULT_INSTALL_SETTINGS, profile: null, visibility: {}, doors: {}, arch: [], cde: EMPTY_CDE, underlays: [], base: null, groups: EMPTY_GROUPS };

type Patch<T> = (item: T) => Partial<T>;

function patchList<T extends { id: number }>(list: T[], ids: number[], patch: Patch<T>): T[] {
  const set = new Set(ids);
  return list.some((x) => set.has(x.id)) ? list.map((x) => (set.has(x.id) ? { ...x, ...patch(x) } : x)) : list;
}

function removeFrom<T extends { id: number }>(list: T[], ids: number[]): T[] {
  const set = new Set(ids);
  const next = list.filter((x) => !set.has(x.id));
  return next.length === list.length ? list : next;
}

/**
 * Estado do projeto do app (pontos locados e trechos), com um único
 * histórico de desfazer/refazer e controle de alterações não salvas.
 */
export function usePointsStore() {
  const [h, setH] = useState<History>({ past: [], present: EMPTY, future: [], saved: EMPTY, lastKey: null });

  /**
   * Uma alteração (um passo de desfazer). As funções recebem o projeto com as cópias de unidade
   * tipo montadas e o resultado volta à forma guardada; `raw`: recebe a forma guardada (operações
   * na estrutura das unidades tipo).
   */
  const commit = useCallback((fn: (cur: ProjectState) => ProjectState, key: string | null = null, raw = false) => {
    setH((h0) => {
      const s = raw ? h0 : { ...h0, present: expandUnits(h0.present) };
      let next = fn(s.present);
      // Cotas presas a pontos acompanham o ponto na mesma alteração (um só desfazer).
      const proj = dimProjector();
      if (proj && next.points !== s.present.points) {
        const drafts = syncDims(next.drafts, s.present.points, next.points, proj);
        if (drafts !== next.drafts) next = { ...next, drafts };
      }
      // TAGs de prumada acompanham o trecho (posição, nome, diâmetro e sentido).
      if (proj && next.runs !== s.present.runs) {
        const drafts = syncRiserTags(next.drafts, next.runs, proj);
        if (drafts !== next.drafts) next = { ...next, drafts };
      }
      // Cópia de grupo movida/girada/espelhada como bloco: a transformação dela acompanha.
      if (next.groups.instances.length && (next.points !== s.present.points || next.runs !== s.present.runs)) {
        const groups = syncGroupTransforms(next.groups, s.present.points, s.present.runs, next.points, next.runs);
        if (groups !== next.groups) next = { ...next, groups };
      }
      if (!raw) {
        // De volta à forma guardada (só a referência de cada unidade tipo tem elementos).
        if (next.points !== s.present.points || next.runs !== s.present.runs || next.groups !== s.present.groups) next = collapseUnits(next, s.present);
        else next = { ...next, points: h0.present.points, runs: h0.present.runs, groups: h0.present.groups };
      }
      const cur = h0.present;
      if ((Object.keys(next) as (keyof ProjectState)[]).every((k) => next[k] === cur[k])) return h0;
      if (key && key === h0.lastKey) return { ...h0, present: next, future: [] };
      return { ...h0, past: [...h0.past.slice(-LIMIT + 1), cur], present: next, future: [], lastKey: key };
    });
  }, []);

  // ---- Pontos -----------------------------------------------------------------
  const add = useCallback((pts: PlacedPoint[]) => pts.length && commit((cur) => ({ ...cur, points: [...cur.points, ...pts] })), [commit]);
  const update = useCallback(
    (ids: number[], patch: Patch<PlacedPoint>, key: string | null = null) =>
      commit((cur) => ({ ...cur, points: patchList(cur.points, ids, patch) }), key && `p:${key}:${ids.join(",")}`),
    [commit],
  );
  const remove = useCallback((ids: number[]) => commit((cur) => ({ ...cur, points: removeFrom(cur.points, ids) })), [commit]);

  // ---- Trechos ------------------------------------------------------------------
  // Pontas no centro de uma caixa embutida passam para a face da caixa (base, topo ou lateral).
  const addRuns = useCallback(
    (runs: Run[]) => runs.length && commit((cur) => ({ ...cur, runs: [...cur.runs, ...runs.map((r) => ({ ...r, vertices: trimAtBoxes(r.vertices, cur.points) }))] })),
    [commit],
  );
  const updateRuns = useCallback(
    (ids: number[], patch: Patch<Run>, key: string | null = null) =>
      commit((cur) => ({ ...cur, runs: patchList(cur.runs, ids, patch) }), key && `r:${key}:${ids.join(",")}`),
    [commit],
  );
  const removeRuns = useCallback((ids: number[]) => commit((cur) => ({ ...cur, runs: removeFrom(cur.runs, ids) })), [commit]);

  // ---- Circuitos -----------------------------------------------------------------
  /** Mantém o parâmetro "Circuito" (nome exibido e exportado) igual ao nome do circuito. */
  const syncNames = (st: ProjectState): ProjectState => {
    const byUid = new Map(st.circuits.map((c) => [c.uid, c.name]));
    const fix = <T extends { circuit?: string | null; params: Record<string, string | number> }>(list: T[]): T[] => {
      let changed = false;
      const next = list.map((x) => {
        if (!x.circuit) return x;
        const name = byUid.get(x.circuit);
        if (name === undefined) {
          changed = true;
          const { Circuito: _drop, ...params } = x.params;
          return { ...x, circuit: null, params };
        }
        if (x.params.Circuito === name) return x;
        changed = true;
        return { ...x, params: { ...x.params, Circuito: name } };
      });
      return changed ? next : list;
    };
    return { ...st, points: syncQdCounts(fix(st.points), st.circuits), runs: fix(st.runs) };
  };

  const addCircuits = useCallback((cs: Circuit[]) => cs.length && commit((cur) => syncNames({ ...cur, circuits: [...cur.circuits, ...cs] })), [commit]);
  const updateCircuits = useCallback(
    (ids: number[], patch: Patch<Circuit>, key: string | null = null) =>
      commit((cur) => syncNames({ ...cur, circuits: patchList(cur.circuits, ids, patch) }), key && `c:${key}:${ids.join(",")}`),
    [commit],
  );
  const removeCircuits = useCallback((ids: number[]) => commit((cur) => syncNames({ ...cur, circuits: removeFrom(cur.circuits, ids) })), [commit]);
  /** Liga pontos a um circuito (uid) ou os desliga (null). */
  const assignPoints = useCallback(
    (pointIds: number[], circuitUid: string | null) =>
      commit((cur) => {
        const set = new Set(pointIds);
        const points = cur.points.map((p) => {
          if (!set.has(p.id)) return p;
          if (circuitUid) return { ...p, circuit: circuitUid };
          const { Circuito: _drop, ...params } = p.params;
          return { ...p, circuit: null, params };
        });
        return syncNames({ ...cur, points });
      }),
    [commit],
  );
  /** Aplica uma alteração livre ao projeto inteiro (um passo de desfazer). */
  const mutate = useCallback((fn: (cur: ProjectState) => ProjectState) => commit((cur) => syncNames(fn(cur))), [commit]);
  /** Como `mutate`, sobre a forma guardada (sem as cópias de unidade tipo montadas). */
  const mutateStored = useCallback((fn: (cur: ProjectState) => ProjectState) => commit((cur) => syncNames(fn(cur)), null, true), [commit]);

  /** Programa de necessidades (agrupa digitação seguida no mesmo campo). */
  const setProgram = useCallback((fn: (p: ProgramState) => ProgramState, key: string | null = null) => commit((cur) => ({ ...cur, program: fn(cur.program) }), key && `prog:${key}`), [commit]);

  /** Vínculos IFC (lista salva no projeto). */
  const setLinks = useCallback((fn: (l: LinkMeta[]) => LinkMeta[]) => commit((cur) => ({ ...cur, links: fn(cur.links) })), [commit]);

  /** Coordenadas do projeto. */
  const setGeoref = useCallback((g: GeorefSettings | null) => commit((cur) => ({ ...cur, georef: g }), "georef"), [commit]);

  /** Desenho 2D e vistas 3D. */
  const setDrafts = useCallback((fn: (d: DraftEntity[]) => DraftEntity[], key: string | null = null) => commit((cur) => ({ ...cur, drafts: fn(cur.drafts) }), key && `d:${key}`), [commit]);
  const setViews = useCallback((fn: (v: ViewDef[]) => ViewDef[], key: string | null = null) => commit((cur) => ({ ...cur, views: fn(cur.views) }), key && `v:${key}`), [commit]);
  /** Folhas (pranchas) e disciplinas do projeto. */
  const setSheets = useCallback((fn: (v: SheetDef[]) => SheetDef[], key: string | null = null) => commit((cur) => ({ ...cur, sheets: fn(cur.sheets) }), key && `f:${key}`), [commit]);
  const setDisciplines = useCallback((d: Discipline[]) => commit((cur) => ({ ...cur, disciplines: d })), [commit]);
  const setInstallSettings = useCallback((fn: (c: InstallSettings) => InstallSettings) => commit((cur) => ({ ...cur, installSettings: fn(cur.installSettings) }), "instalacoes"), [commit]);
  const setVisibility = useCallback((fn: (v: HideRules) => HideRules, key: string | null = null) => commit((cur) => ({ ...cur, visibility: fn(cur.visibility ?? {}) }), key), [commit]);
  const setDoors = useCallback((fn: (d: Record<string, DoorOverride>) => Record<string, DoorOverride>) => commit((cur) => ({ ...cur, doors: fn(cur.doors ?? {}) })), [commit]);
  const setProfile = useCallback((fn: (p: BuildingProfile | null) => BuildingProfile | null, key: string | null = "perfil") => commit((cur) => ({ ...cur, profile: fn(cur.profile) }), key), [commit]);
  /** Arquitetura e estrutura (agrupa edições seguidas do mesmo campo). */
  const setArch = useCallback((fn: (a: ArchElement[]) => ArchElement[], key: string | null = null) => commit((cur) => ({ ...cur, arch: fn(cur.arch ?? []) }), key && `arq:${key}`), [commit]);
  const setCde = useCallback((fn: (c: CdeData) => CdeData, key: string | null = null) => commit((cur) => ({ ...cur, cde: fn(cur.cde ?? EMPTY_CDE) }), key && `cde:${key}`), [commit]);
  /** Fundos DWG/DXF (camadas, posição) e o modelo base de projeto DWG. */
  const setUnderlays = useCallback((fn: (u: Underlay[]) => Underlay[], key: string | null = null) => commit((cur) => ({ ...cur, underlays: fn(cur.underlays ?? []) }), key && `fd:${key}`), [commit]);
  /** Ponto base (e os fundos reposicionados por ele) numa só alteração. */
  const setBasePoint = useCallback(
    (b: BasePoint | null, fn?: (u: Underlay[]) => Underlay[]) => commit((cur) => ({ ...cur, basePoint: b, underlays: fn ? fn(cur.underlays ?? []) : b ? realignAll(cur.underlays ?? [], b) : (cur.underlays ?? []) })),
    [commit],
  );
  const setBase = useCallback((b: DwgBase | null) => commit((cur) => ({ ...cur, base: b })), [commit]);
  const setSpaceZones = useCallback(
    (fn: (s: Record<string, SpaceZone>) => Record<string, SpaceZone>) => commit((cur) => ({ ...cur, spaceZones: fn(cur.spaceZones ?? {}) })),
    [commit],
  );
  const setStamp = useCallback((fn: (s: ProjectStamp) => ProjectStamp, key: string | null = null) => commit((cur) => ({ ...cur, stamp: fn(cur.stamp ?? {}) }), key && `cb:${key}`), [commit]);
  const setFloorMap = useCallback((fn: (m: Record<string, string>) => Record<string, string>) => commit((cur) => ({ ...cur, floorMap: fn(cur.floorMap ?? {}) })), [commit]);
  const setChoices = useCallback((fn: (c: ProjectChoices) => ProjectChoices) => commit((cur) => ({ ...cur, choices: fn(cur.choices) })), [commit]);

  /** Substitui todo o projeto e zera o histórico (abrir arquivo ou novo modelo). */
  const setEletricaExterna = useCallback(
    (fn: (s: EletricaExterna) => EletricaExterna) => commit((cur) => ({ ...cur, eletricaExterna: fn(cur.eletricaExterna ?? ELETRICA_EXTERNA_VAZIA) })),
    [commit],
  );
  const setLuminotecnica = useCallback(
    (fn: (s: Luminotecnica) => Luminotecnica, key: string | null = null) =>
      commit((cur) => ({ ...cur, luminotecnica: fn(cur.luminotecnica ?? LUMINOTECNICA_PADRAO) }), key && `lt:${key}`),
    [commit],
  );
  const setArchFixtures = useCallback(
    (fn: (s: PecasArquitetura) => PecasArquitetura) => commit((cur) => ({ ...cur, archFixtures: fn(cur.archFixtures ?? PECAS_ARQ_VAZIO) })),
    [commit],
  );
  const reset = useCallback((data: Partial<ProjectState> = {}) => {
    const defined = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null)) as Partial<ProjectState>;
    const state: ProjectState = { ...EMPTY, ...defined, georef: data.georef ?? null };
    setH({ past: [], present: state, future: [], saved: state, lastKey: null });
  }, []);

  const markSaved = useCallback(() => setH((s) => ({ ...s, saved: s.present })), []);

  const undo = useCallback(
    () =>
      setH((s) =>
        s.past.length
          ? { ...s, past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], lastKey: null }
          : s,
      ),
    [],
  );

  const redo = useCallback(
    () =>
      setH((s) =>
        s.future.length ? { ...s, past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), lastKey: null } : s,
      ),
    [],
  );

  const view = useMemo(() => expandUnits(h.present), [h.present]);
  return useMemo(
    () => ({
      points: view.points,
      runs: view.runs,
      /** Forma guardada (arquivo): unidades tipo só com a referência. */
      stored: { points: h.present.points, runs: h.present.runs, groups: h.present.groups ?? EMPTY_GROUPS },
      circuits: h.present.circuits,
      program: h.present.program,
      links: h.present.links,
      georef: h.present.georef,
      drafts: h.present.drafts,
      views: h.present.views,
      sheets: h.present.sheets,
      disciplines: h.present.disciplines,
      choices: h.present.choices,
      installSettings: h.present.installSettings,
      profile: h.present.profile,
      visibility: h.present.visibility ?? {},
      doors: h.present.doors ?? {},
      arch: h.present.arch ?? [],
      cde: h.present.cde ?? EMPTY_CDE,
      underlays: h.present.underlays ?? [],
      base: h.present.base ?? null,
      basePoint: h.present.basePoint ?? null,
      groups: view.groups ?? EMPTY_GROUPS,
      floorMap: h.present.floorMap ?? NO_MAP,
      stamp: h.present.stamp ?? NO_STAMP,
      spaceZones: h.present.spaceZones ?? NO_ZONES,
      archFixtures: h.present.archFixtures ?? PECAS_ARQ_VAZIO,
      eletricaExterna: h.present.eletricaExterna ?? ELETRICA_EXTERNA_VAZIA,
      setEletricaExterna,
      luminotecnica: h.present.luminotecnica ?? LUMINOTECNICA_PADRAO,
      setLuminotecnica,
      canUndo: h.past.length > 0,
      canRedo: h.future.length > 0,
      dirty: h.present !== h.saved,
      isEmpty:
        !h.present.points.length && !h.present.runs.length && !h.present.circuits.length && !Object.keys(h.present.program.rooms).length && !h.present.drafts.length && !(h.present.arch?.length ?? 0) && !(h.present.underlays?.length ?? 0),
      add,
      update,
      remove,
      addRuns,
      updateRuns,
      removeRuns,
      addCircuits,
      updateCircuits,
      removeCircuits,
      assignPoints,
      mutate,
      mutateStored,
      setProgram,
      setLinks,
      setGeoref,
      setDrafts,
      setViews,
      setSheets,
      setDisciplines,
      setChoices,
      setInstallSettings,
      setProfile,
      setVisibility,
      setDoors,
      setArch,
      setCde,
      setUnderlays,
      setBase,
      setBasePoint,
      setFloorMap,
      setStamp,
      setSpaceZones,
      setArchFixtures,
      reset,
      markSaved,
      undo,
      redo,
    }),
    [h, view, add, update, remove, addRuns, updateRuns, removeRuns, addCircuits, updateCircuits, removeCircuits, assignPoints, mutate, mutateStored, setProgram, setLinks, setGeoref, setDrafts, setViews, setSheets, setDisciplines, setChoices, setInstallSettings, setProfile, setVisibility, setDoors, setArch, setCde, setUnderlays, setBase, setBasePoint, setFloorMap, setStamp, setSpaceZones, setArchFixtures, setEletricaExterna, setLuminotecnica, reset, markSaved, undo, redo],
  );
}

export type PointsStore = ReturnType<typeof usePointsStore>;
