import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DISCIPLINE_BY_ID } from "../../../core/disciplines";
import { formatNumber } from "../../../core/format";
import { COMPONENTS, COMPONENT_BY_ID, MOUNTING_LABEL, withLinked, type ComponentDef } from "../../../core/library";
import { alternativeGroups, alternativeLabel, brandedParam, brandOf, brandsAmong, funcaoKey, itemsOfBrand, optionBrandIn } from "../../../core/alternatives";
import {
  CEILING_REF_LABEL,
  computePlacement,
  countForSpacing,
  DEFAULT_CEILING,
  elevationFor,
  gridPoints,
  sizeMeters,
  type CeilingMount,
  type CeilingRef,
  type Placement,
  type SurfaceHit,
} from "../../../core/placement";
import { floorLevelAt, makeCeilingResolver } from "./ceiling";
import { assemblySize, componentForAssembly, defaultAssembly, HEIGHT_PRESETS, nextSwitchOrder, supportsAssembly, type DeviceAssembly } from "../../../core/devices";
import { AssemblyEditor } from "./AssemblyEditor";
import {
  carryParams,
  defaultParams,
  IDENT_PARAM,
  heightLabel,
  newGuid,
  newPointId,
  nextTag,
  storeyAt,
  storeyForMounting,
  type PlacedPoint,
} from "../../../core/points";
import type { CoordinateSystem } from "../../../core/math";
import { sizedDef, type StoreyLevel } from "../../../core/points";
import type { ElementInfo } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PreviewItem, Viewer } from "../viewer/Viewer";
import type { PointsStore } from "./usePointsStore";
import { useProjectFiles } from "./useProjectFiles";
import { AmbientesSection } from "./AmbientesSection";
import { MecTools } from "./MecTools";
import { QdTools } from "./QdTools";
import { QgbtTools } from "./QgbtTools";
import { spaceAt, spaceLabel } from "../../../core/spaces";

interface Props {
  model: LoadedModel;
  fileName: string | null;
  store: PointsStore;
  viewer: Viewer;
  elementById: Map<number, ElementInfo>;
  selection: number[];
  onSelect: (ids: number[], frame?: boolean) => void;
  systems: string[];
  /** Grupos da biblioteca exibidos (disciplina ativa); todos se omitido. */
  groups?: string[];
  /** Componente escolhido na faixa de ferramentas (n muda a cada clique). */
  preset?: { componentId: string; n: number } | null;
  /** Pavimento da vista ativa (mostrado no painel até o cursor apontar o modelo). */
  storey?: string;
  /** Fixação do componente escolhido: a planta passa a ser a de teto (itens de teto) ou a de piso. */
  onMounting?: (mounting: ComponentDef["mounting"]) => void;
}

type Mode = "ponto" | "area" | "ambiente";
type AreaBy = "quantidade" | "espacamento";

const SNAP_OPTIONS = [0, 10, 50, 100, 250];
/** Grupos da biblioteca com o item "Ponto em caixa". */
const CAIXA_TELECOM_GROUP = "Telecom e segurança";
const CAIXA_LABEL: Record<string, string> = {
  "Tomadas e comandos": "Ponto em caixa (tomadas, interruptores, força)",
  [CAIXA_TELECOM_GROUP]: "Ponto em caixa (dados e TV)",
};
const MAX_AREA_POINTS = 400;
const FLOOR_TYPES = new Set(["IFCSLAB", "IFCCOVERING", "IFCROOF", "IFCRAMP", "IFCSTAIRFLIGHT"]);

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);

export function LocacaoPanel({ model, fileName, store, viewer, elementById, selection, onSelect, systems, preset, storey: viewStorey, onMounting }: Props) {
  const [componentId, setComponentId] = useState<string | null>(null);
  const [height, setHeight] = useState(0);
  const [ceiling, setCeiling] = useState<CeilingMount>(DEFAULT_CEILING);
  /** Tomadas e interruptores: caixa/condulete e módulos dos próximos pontos. */
  const [assembly, setAssembly] = useState<DeviceAssembly | null>(null);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [snapMm, setSnapMm] = useState(50);
  const [system, setSystem] = useState("");
  const [params, setParams] = useState<Record<string, string | number>>({});
  const [mode, setMode] = useState<Mode>("ponto");
  const [selectedSpaces, setSelectedSpaces] = useState<number[]>([]);
  const [areaBy, setAreaBy] = useState<AreaBy>("quantidade");
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(3);
  const [spacing, setSpacing] = useState(2.5);
  const [corner, setCorner] = useState<SurfaceHit | null>(null);
  const [moveId, setMoveId] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  /** "Ponto em caixa" escolhido na biblioteca (grupo): o componente segue os módulos e a altura. */
  const [caixa, setCaixa] = useState<string | null>(null);

  const def = componentId ? COMPONENT_BY_ID[componentId] : null;
  /** Pavimento onde o próximo ponto entra (pelo cursor); antes disso, o da vista. */
  const [targetStorey, setTargetStorey] = useState<string | null>(null);
  /** Pavimento escolhido para os próximos pontos; null = automático (o da planta ou da superfície apontada). */
  const [storeyChoice, setStoreyChoice] = useState<string | null>(null);
  const mounting = def?.mounting;
  useEffect(() => {
    if (mounting) onMounting?.(mounting);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounting]);
  const points = store.points;
  const movingPoint = moveId != null ? points.find((p) => p.id === moveId) ?? null : null;
  const selectedPoints = useMemo(() => points.filter((p) => selection.includes(p.id)), [points, selection]);

  const selectComponent = (id: string | null) => {
    setCaixa(null);
    setComponentId(id);
    setCorner(null);
    setMoveId(null);
    if (!id) return;
    const d = COMPONENT_BY_ID[id];
    setHeight(d.defaultHeight);
    setSystem(d.system);
    // Caixa octogonal: embutida na laje (não no forro).
    if (id === "caixa-octogonal-laje") setCeiling((c) => ({ ...c, ref: "laje" }));
    setParams(defaultParams(d));
    setAssembly(defaultAssembly(d));
    setMode("ponto");
  };

  /** Ponto em caixa: um só item na biblioteca; tomadas, interruptores, força, telecom e TV são módulos. */
  const selectCaixa = (group: string | null, start?: { asm: DeviceAssembly; height: number }) => {
    if (!group) return selectComponent(null);
    const telecom = group === CAIXA_TELECOM_GROUP;
    const asm: DeviceAssembly = start?.asm ?? { install: "embutida", box: "4x2", modules: [telecom ? "dados" : "tomada-10a"] };
    const h = start?.height ?? 300;
    const d = COMPONENT_BY_ID[componentForAssembly(asm, h)];
    setCorner(null);
    setMoveId(null);
    setCaixa(group);
    setComponentId(d.id);
    setHeight(h);
    setSystem(d.system);
    setParams(defaultParams(d));
    setAssembly(asm);
    setMode("ponto");
  };

  // Ponto em caixa: o componente (circuito, sistema, etiqueta) acompanha os módulos e a altura.
  useEffect(() => {
    if (!caixa || !assembly) return;
    const id = componentForAssembly(assembly, height);
    if (id === componentId || !COMPONENT_BY_ID[id]) return;
    const d = COMPONENT_BY_ID[id];
    setComponentId(id);
    setSystem(d.system);
    setParams((prev) => carryParams(prev, d));
  }, [caixa, assembly, height, componentId]);

  // ---- Fabricante ---------------------------------------------------------------
  const altGroups = useMemo(() => alternativeGroups(COMPONENTS), []);
  /** Elementos equivalentes ao componente (mesma função), incluindo ele. */
  const altsOf = (d: ComponentDef): ComponentDef[] => {
    const k = funcaoKey(d);
    return (k && altGroups.get(k)) || [d];
  };
  /** Fabricante do elemento com os parâmetros dados (pelo modelo de catálogo, quando o nome o traz). */
  const brandWith = (d: ComponentDef, ps: Record<string, string | number>): string => {
    const bp = brandedParam(d);
    return bp ? optionBrandIn(d, String(ps[bp.name] ?? d.params.find((p) => p.name === bp.name)?.default ?? "")) : brandOf(d);
  };
  /** Elemento e parâmetros do fabricante pedido, partindo do elemento atual (mantém o que já serve). */
  const resolveBrand = (d: ComponentDef, ps: Record<string, string | number>, brand: string) => {
    const items = itemsOfBrand(altsOf(d), brand);
    const item = items.find((i) => i.def.id === d.id) ?? items[0];
    if (!item) return null;
    let next = item.def.id === d.id ? ps : defaultParams(item.def);
    const bp = brandedParam(item.def);
    if (bp && item.options && !item.options.includes(String(next[bp.name] ?? ""))) next = withLinked(item.def, next, bp.name, item.options[0]);
    return { def: item.def, params: next };
  };
  /** Ferramenta da faixa: já no fabricante adotado no projeto para o grupo, quando houver. */
  const startWithBrand = (d: ComponentDef) => {
    const brand = store.choices.brands[d.group];
    const k = funcaoKey(d);
    const explicit = k ? COMPONENT_BY_ID[store.choices.variants[k]] : undefined;
    const base = explicit && altsOf(d).includes(explicit) ? explicit : d;
    const r = brand && brandsAmong(altsOf(base)).includes(brand) ? resolveBrand(base, defaultParams(base), brand) : null;
    selectComponent((r?.def ?? base).id);
    if (r) setParams(r.params);
  };
  /** Troca de fabricante no painel: vale para o grupo no projeto todo. */
  const chooseBrand = (brand: string) => {
    if (!def) return;
    const r = resolveBrand(def, params, brand);
    if (!r) return;
    const k = funcaoKey(r.def);
    store.setChoices((ch) => ({ ...ch, brands: { ...ch.brands, [def.group]: brand }, variants: k ? { ...ch.variants, [k]: r.def.id } : ch.variants }));
    if (r.def.id !== def.id) selectComponent(r.def.id);
    setParams(r.params);
  };

  // Ferramenta escolhida na faixa superior: seleciona o componente e já ativa a locação.
  useEffect(() => {
    if (!preset) return;
    // Tomadas, interruptores, força, dados e TV entram como ponto em caixa, já com o módulo.
    const d = COMPONENT_BY_ID[preset.componentId];
    const asm = d ? defaultAssembly(d) : null;
    if (d && asm && d.group in CAIXA_LABEL) selectCaixa(d.group, { asm, height: d.defaultHeight });
    else if (d) startWithBrand(d);
    else selectComponent(preset.componentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.n]);

  // ---- Cálculo da posição ----------------------------------------------------
  const acceptFloor = useCallback((id: number) => FLOOR_TYPES.has(elementById.get(id)?.ifcType ?? ""), [elementById]);

  const resolveCeiling = useMemo(() => makeCeilingResolver(viewer, elementById, model.storeyLevels), [viewer, elementById, model.storeyLevels]);

  const place = useCallback(
    (d: ComponentDef, hit: SurfaceHit, h: number, rotation: number, snap: number, mount: CeilingMount = DEFAULT_CEILING, asm?: DeviceAssembly | null): Placement => {
      // Tomadas/interruptores: a profundidade é a da caixa embutida ou do condulete aparente.
      const a = asm !== undefined ? asm : live.current.assembly;
      if (a && supportsAssembly(d)) d = { ...d, size: assemblySize(a) };
      // Pavimento escolhido no painel (só para novos pontos): vale no lugar do da planta/superfície.
      const chosen = live.current.movingPoint ? null : live.current.storeyChoice;
      const chosenLevel = chosen ? model.storeyLevels.find((x) => x.name === chosen)?.level : undefined;
      if (chosenLevel != null) {
        if (d.mounting === "teto") hit = { point: hit.point, normal: [0, -1, 0], floorLevel: chosenLevel };
        else if (d.mounting === "piso") hit = { point: [hit.point[0], chosenLevel, hit.point[2]], normal: [0, 1, 0], floorLevel: chosenLevel };
        else hit = { ...hit, floorLevel: chosenLevel };
      }
      let floorLevel = 0;
      if (d.mounting === "parede" && chosenLevel != null) floorLevel = chosenLevel;
      else if (d.mounting === "parede") {
        const floor = viewer.floorBelow(hit.point, hit.normal, acceptFloor);
        const storey = storeyAt(hit.point[1], model.storeyLevels);
        floorLevel = floor ?? model.storeyLevels.find((s) => s.name === storey)?.level ?? 0;
      }
      let storeyFloor = hit.floorLevel;
      if (d.mounting === "teto" && hit.normal[1] < -0.7) {
        // Forro, entreforro ou laje: o plano de referência vem do modelo ou da altura informada.
        // Na planta, o pavimento é o da planta (a laje de cima pode ficar no nível do pavimento seguinte).
        const floorY = hit.floorLevel ?? floorLevelAt(hit.point[1], model.storeyLevels);
        storeyFloor = floorY;
        const y = resolveCeiling(d, mount, hit.point[0], hit.point[2], floorY);
        hit = { point: [hit.point[0], y, hit.point[2]], normal: [0, -1, 0] };
        if (mount.ref === "entreforro") h = 0;
      }
      const pl = computePlacement(d, hit, { height: h, rotation, snap, floorLevel });
      return storeyFloor != null ? { ...pl, storeyFloor } : pl;
    },
    [viewer, acceptFloor, model.storeyLevels, resolveCeiling],
  );

  // Estado mais recente para os callbacks do visualizador (sem reinstalar o modo a cada mudança).
  const live = useRef({ storeyChoice, assembly, ceiling, def, height, rotationDeg, snapMm, system, params, mode, areaBy, rows, cols, spacing, corner, movingPoint, points, selectedSpaces });
  live.current = { storeyChoice, assembly, ceiling, def, height, rotationDeg, snapMm, system, params, mode, areaBy, rows, cols, spacing, corner, movingPoint, points, selectedSpaces };

  const gridFor = useCallback(
    (c: SurfaceHit, hit: SurfaceHit): Placement[] => {
      const L = live.current;
      const d = L.def!;
      const p1 = c.point;
      const p2: typeof p1 = [hit.point[0], p1[1], hit.point[2]];
      const r = L.areaBy === "quantidade" ? L.rows : countForSpacing(p2[2] - p1[2], L.spacing);
      const k = L.areaBy === "quantidade" ? L.cols : countForSpacing(p2[0] - p1[0], L.spacing);
      if (r * k > MAX_AREA_POINTS) return [];
      return gridPoints(p1, p2, r, k).map((gp) => place(d, { point: gp, normal: c.normal, floorLevel: c.floorLevel }, L.height, (L.rotationDeg * Math.PI) / 180, 0, L.ceiling));
    },
    [place],
  );

  const toPlan = (v: [number, number, number]): [number, number] => {
    const p = model.coordinates.worldToIfc(v);
    return [p[0], p[1]];
  };

  /** Pavimento do ponto: o da planta em que se loca, quando conhecido; senão, pela superfície de fixação. */
  const pointStorey = (d: ComponentDef, pl: Placement) =>
    pl.storeyFloor != null ? storeyAt(pl.storeyFloor + 0.01, model.storeyLevels) : storeyForMounting(d.mounting, pl.refLevel, model.storeyLevels);

  const buildPoints = (d: ComponentDef, placements: Placement[]): PlacedPoint[] => {
    const L = live.current;
    const all = [...L.points];
    const out: PlacedPoint[] = [];
    for (const pl of placements) {
      const room = spaceAt(model.spaces, toPlan, pl.position);
      const p: PlacedPoint = {
        id: newPointId(),
        guid: newGuid(),
        componentId: d.id,
        tag: nextTag(all, d.tagPrefix),
        position: pl.position,
        rotation: pl.rotation,
        height: d.mounting === "teto" && L.ceiling.ref === "entreforro" ? 0 : L.height,
        refLevel: pl.refLevel,
        ...(d.mounting === "teto" ? { ceiling: { ...L.ceiling } } : {}),
        ...(L.assembly && supportsAssembly(d) ? { assembly: { ...L.assembly, modules: [...L.assembly.modules] } } : {}),
        storey: pointStorey(d, pl),
        system: L.system.trim(),
        params: { ...withoutEmptyIdent(L.params), ...(room ? { Ambiente: spaceLabel(room) } : {}) },
      };
      all.push(p);
      out.push(p);
    }
    return out;
  };

  const armed = def != null || movingPoint != null;

  useEffect(() => {
    if (!armed) {
      viewer.setPlacementHandler(null);
      setStatus("");
      return;
    }
    const preview = (d: ComponentDef, pl: Placement, asm?: DeviceAssembly | null): PreviewItem => ({
      shape: d.shape,
      size: sizeMeters(asm && supportsAssembly(d) ? { ...d, size: assemblySize(asm) } : d),
      position: pl.position,
      rotation: pl.rotation,
      ok: pl.ok,
      mesh: d.mesh,
    });

    viewer.setPlacementHandler({
      surface() {
        const L = live.current;
        return (L.movingPoint ? COMPONENT_BY_ID[L.movingPoint.componentId] : L.def!).mounting;
      },
      hover(hit) {
        const L = live.current;
        const mp = L.movingPoint;
        const d = mp ? COMPONENT_BY_ID[mp.componentId] : L.def!;
        if (!hit) {
          setStatus(instructions(d, L.mode, L.corner != null, mp != null));
          return [];
        }
        if (!mp && L.mode === "ambiente") {
          const room = spaceAt(model.spaces, toPlan, hit.point);
          setStatus(room ? `${spaceLabel(room)} — clique para ${L.selectedSpaces.includes(room.expressID) ? "desmarcar" : "marcar"}` : "Aponte para um ambiente");
          return [];
        }
        if (!mp && L.mode === "area" && L.corner) {
          const grid = gridFor(L.corner, hit);
          setStatus(grid.length ? `${grid.length} pontos · clique para confirmar a área · Esc cancela` : `Mais de ${MAX_AREA_POINTS} pontos: aumente o espaçamento.`);
          return grid.map((pl) => preview(d, pl, L.assembly));
        }
        const pl = mp
          ? place(d, hit, mp.height, mp.rotation, L.snapMm / 1000, mp.ceiling ?? L.ceiling, mp.assembly ?? null)
          : place(d, hit, L.height, (L.rotationDeg * Math.PI) / 180, L.snapMm / 1000, L.ceiling);
        if (!pl.ok) setStatus(pl.reason ?? "");
        else {
          const storey = pointStorey(d, pl);
          setTargetStorey(storey);
          setStatus(`${mp ? `Mover ${mp.tag}` : d.label} · ${storey ?? "sem pavimento"} · ${instructions(d, L.mode, L.corner != null, mp != null)}`);
        }
        return [preview(d, pl, mp ? (mp.assembly ?? null) : L.assembly)];
      },
      click(hit) {
        if (!hit) return;
        const L = live.current;
        const mp = L.movingPoint;
        if (mp) {
          const d = COMPONENT_BY_ID[mp.componentId];
          const mount = mp.ceiling ?? L.ceiling;
          const pl = place(d, hit, mp.height, mp.rotation, L.snapMm / 1000, mount, mp.assembly ?? null);
          if (!pl.ok) return;
          store.update([mp.id], () => ({
            ...(d.mounting === "teto" ? { ceiling: mount, height: mount.ref === "entreforro" ? 0 : mp.height } : {}),
            position: pl.position,
            rotation: pl.rotation,
            refLevel: pl.refLevel,
            storey: pointStorey(d, pl),
          }));
          setMoveId(null);
          return;
        }
        const d = L.def!;
        if (L.mode === "ambiente") {
          const room = spaceAt(model.spaces, toPlan, hit.point);
          if (room) {
            setSelectedSpaces((cur) => (cur.includes(room.expressID) ? cur.filter((x) => x !== room.expressID) : [...cur, room.expressID]));
          }
          return;
        }
        if (L.mode === "area") {
          if (!L.corner) {
            const pl = place(d, hit, L.height, 0, L.snapMm / 1000, L.ceiling);
            if (!pl.ok) return;
            const snapped: SurfaceHit = { point: [pl.position[0], hit.point[1], pl.position[2]], normal: hit.normal, floorLevel: hit.floorLevel };
            setCorner(snapped);
            return;
          }
          const grid = gridFor(L.corner, hit).filter((pl) => pl.ok);
          if (!grid.length) return;
          store.add(buildPoints(d, grid));
          setCorner(null);
          return;
        }
        const pl = place(d, hit, L.height, (L.rotationDeg * Math.PI) / 180, L.snapMm / 1000, L.ceiling);
        if (pl.ok) store.add(buildPoints(d, [pl]));
      },
    });
    return () => viewer.setPlacementHandler(null);
  }, [armed, viewer, place, gridFor, store.add, store.update, model.storeyLevels]);

  // Qualquer mudança de configuração atualiza a pré-visualização.
  useEffect(() => viewer.refreshPlacement());

  // ---- Arquivos ---------------------------------------------------------------
  const files = useProjectFiles(store, model, fileName, () => onSelect([]));
  const saveLocacao = files.save;

  // ---- Teclado ------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        if (live.current.corner) setCorner(null);
        else if (live.current.movingPoint) setMoveId(null);
        else {
          setComponentId(null);
          setCaixa(null);
        }
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveLocacao();
        return;
      }
      if (isTyping(e.target)) return;
      // Ctrl+Z / Ctrl+Y e Delete são tratados no app inteiro (App.tsx).
      if (!mod && e.key.toLowerCase() === "r") {
        e.preventDefault(); // a letra é da locação, não um atalho
        setRotationDeg((d) => (d + 90) % 360);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, selection, onSelect, saveLocacao]);

  // ---- Resumo -------------------------------------------------------------------
  const summary = useMemo(() => {
    const map = new Map<string, PlacedPoint[]>();
    for (const p of points) map.set(p.componentId, [...(map.get(p.componentId) ?? []), p]);
    return COMPONENTS.filter((c) => map.has(c.id)).map((c) => ({ def: c, items: map.get(c.id)! }));
  }, [points]);

  const alts = def ? altsOf(def) : [];
  const brands = def && !caixa ? brandsAmong(alts) : [];
  const curBrand = def ? brandWith(def, params) : "";
  const branded = def ? brandedParam(def) : null;
  const sameBrand = def && !caixa ? itemsOfBrand(alts, curBrand).map((i) => i.def) : [];

  return (
    <div className="panel-body locacao">
      <div className="panel-head">
        <h2>Locação de pontos</h2>
        <div className="btn-row">
          <button className="btn" onClick={store.undo} disabled={!store.canUndo} title="Desfazer (Ctrl+Z)">
            ↶
          </button>
          <button className="btn" onClick={store.redo} disabled={!store.canRedo} title="Refazer (Ctrl+Y)">
            ↷
          </button>
        </div>
      </div>

      {selectedPoints.length > 0 && (
        <PointEditor
          points={selectedPoints}
          systems={systems}
          store={store}
          coordinates={model.coordinates}
          storeyLevels={model.storeyLevels}
          onMove={(id) => {
            setComponentId(null);
            setMoveId(id);
          }}
          onDelete={(ids) => {
            store.remove(ids);
            onSelect(selection.filter((id) => !ids.includes(id)));
          }}
        />
      )}

      {!def && !movingPoint && selectedPoints.length === 0 && (
        <div className="muted small place-hint">Escolha o elemento a locar na faixa de opções (ou em Biblioteca, para as famílias importadas).</div>
      )}

      {def && (
        <section className="card place-config">
          <h3>
            <span className="swatch" style={{ background: DISCIPLINE_BY_ID[def.discipline].color }} /> {def.label}
          </h3>
          <div className="muted small">
            Fixação em {MOUNTING_LABEL[def.mounting]} · {def.size.join("×")} mm · etiqueta {def.tagPrefix}n
          </div>
          <div className="place-storey">
            Pavimento: <strong>{storeyChoice ?? targetStorey ?? viewStorey ?? "aponte no modelo"}</strong>
            <span className="muted small"> · aparece na planta de {def.mounting === "teto" ? "teto" : "piso"}</span>
          </div>
          {assembly && supportsAssembly(def) && (
            <div className="assembly-config">
              <div className="field-label">Montagem</div>
              <AssemblyEditor
                value={assembly}
                onChange={setAssembly}
                heightMm={height}
                suggestOrder={(c, cmd) => nextSwitchOrder(store.points.flatMap((p) => (p.assembly ? [{ assembly: p.assembly, pointCircuit: String(p.params.Circuito ?? "") }] : [])), c, cmd)}
                mainRow={
                  caixa && (
                    <div className="assembly-row">
                      <span className="assembly-label">Altura</span>
                      <div className="segmented">
                        {HEIGHT_PRESETS.map((h) => (
                          <button key={h.level} className={height === h.mm ? "on" : ""} onClick={() => setHeight(h.mm)} title={`${h.mm} mm (pode ajustar abaixo)`}>
                            {h.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                }
              />
            </div>
          )}
          {def.mounting === "teto" && (
            <div className="ceiling-ref">
              <div className="field-label">Alinhamento no teto</div>
              <div className="segmented">
                {(Object.keys(CEILING_REF_LABEL) as CeilingRef[]).map((r) => (
                  <button
                    key={r}
                    className={ceiling.ref === r ? "on" : ""}
                    onClick={() => setCeiling({ ref: r, level: r === "entreforro" ? (ceiling.ref === "entreforro" ? ceiling.level : 2800) : ceiling.ref === "forro" ? ceiling.level : 2600 })}
                    title={CEILING_REF_LABEL[r]}
                  >
                    {r === "forro" ? "Forro" : r === "entreforro" ? "Entreforro" : "Laje"}
                  </button>
                ))}
              </div>
              <div className="muted small">
                {ceiling.ref === "forro" && "Rente ao forro do modelo (IfcCovering). Onde não houver forro, usa a altura abaixo."}
                {ceiling.ref === "entreforro" && "No espaço entre o forro e a laje: o fundo do item fica na altura informada."}
                {ceiling.ref === "laje" && "Encostado na face inferior da laje superior (IfcSlab)."}
              </div>
            </div>
          )}
          <div className="form-grid">
            {brands.length > 1 && (
              <label title="Fabricante adotado no projeto para este grupo. Elementos sem fabricante: Padrão.">
                Fabricante
                <select value={curBrand} onChange={(e) => chooseBrand(e.target.value)}>
                  {brands.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </label>
            )}
            {sameBrand.length > 1 && (
              <label title="Elementos equivalentes do mesmo fabricante">
                Elemento
                <select
                  value={def.id}
                  onChange={(e) => {
                    const k = funcaoKey(def);
                    if (k) store.setChoices((ch) => ({ ...ch, variants: { ...ch.variants, [k]: e.target.value } }));
                    selectComponent(e.target.value);
                  }}
                >
                  {sameBrand.map((a) => (
                    <option key={a.id} value={a.id}>
                      {alternativeLabel(a, sameBrand)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {def.mounting === "teto" && ceiling.ref !== "laje" && (
              <label>
                {ceiling.ref === "forro" ? "Altura do forro (m)" : "Altura do fundo (m)"}
                <input
                  type="number"
                  step={0.05}
                  value={ceiling.level / 1000}
                  onChange={(e) => setCeiling({ ...ceiling, level: Math.round(Number(e.target.value) * 1000) })}
                  title="Acima do piso acabado do pavimento"
                />
              </label>
            )}
            {!(def.mounting === "teto" && ceiling.ref === "entreforro") && (
              <label>
                {heightLabel(def)} (mm)
                <input type="number" value={height} step={10} onChange={(e) => setHeight(Number(e.target.value))} />
              </label>
            )}
            <label title="Pavimento em que os próximos pontos entram. Automático: o da planta aberta (ou da superfície apontada no 3D).">
              Pavimento
              <select value={storeyChoice ?? ""} onChange={(e) => setStoreyChoice(e.target.value || null)}>
                <option value="">Automático{viewStorey ? ` (${viewStorey})` : ""}</option>
                {[...model.storeyLevels].sort((a, b) => a.level - b.level).map((x) => (
                  <option key={x.name} value={x.name}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sistema
              <input list="systems-list" value={system} onChange={(e) => setSystem(e.target.value)} />
            </label>
            <label>
              Arredondar posição
              <select value={snapMm} onChange={(e) => setSnapMm(Number(e.target.value))}>
                {SNAP_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s ? `${s} mm` : "livre"}
                  </option>
                ))}
              </select>
            </label>
            {def.mounting !== "parede" && (
              <label>
                Rotação (R)
                <select value={rotationDeg} onChange={(e) => setRotationDeg(Number(e.target.value))}>
                  {[0, 90, 180, 270].map((r) => (
                    <option key={r} value={r}>
                      {r}°
                    </option>
                  ))}
                </select>
              </label>
            )}
            {def.params.map((p) => (
              <label key={p.name}>
                {p.name}
                {p.unit ? ` (${p.unit})` : ""}
                {p.options ? (
                  <select value={String(params[p.name] ?? p.default)} onChange={(e) => setParams(withLinked(def, params, p.name, e.target.value))}>
                    {(brands.length > 1 && branded?.name === p.name ? p.options.filter((o) => optionBrandIn(def, String(o)) === curBrand) : p.options).map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={typeof p.default === "number" ? "number" : "text"}
                    value={params[p.name] ?? ""}
                    placeholder={p.name === "Circuito" ? "ex.: C3" : undefined}
                    onChange={(e) => setParams({ ...params, [p.name]: typeof p.default === "number" ? Number(e.target.value) : e.target.value })}
                  />
                )}
              </label>
            ))}
            <label className="span-2" title="Texto livre desenhado na planta junto ao ponto (altura de 1,8 mm no papel)">
              Identificação (opcional)
              <input value={params[IDENT_PARAM] ?? ""} placeholder="ex.: Geladeira, TV sala" onChange={(e) => setParams({ ...params, [IDENT_PARAM]: e.target.value })} />
            </label>
          </div>
          <datalist id="systems-list">
            {systems.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>

          <div className="segmented">
            <button className={mode === "ponto" ? "on" : ""} onClick={() => (setMode("ponto"), setCorner(null))}>
              Pontual
            </button>
            {def.mounting !== "parede" && (
              <button className={mode === "area" ? "on" : ""} onClick={() => setMode("area")}>
                Distribuir em área
              </button>
            )}
            {model.spaces.length > 0 && (
              <button className={mode === "ambiente" ? "on" : ""} onClick={() => (setMode("ambiente"), setCorner(null))}>
                Por ambiente
              </button>
            )}
          </div>
          {mode === "ambiente" && (
            <AmbientesSection
              model={model}
              viewer={viewer}
              def={def}
              height={height}
              ceiling={ceiling}
              resolveCeiling={resolveCeiling}
              rotationDeg={rotationDeg}
              params={params}
              selected={selectedSpaces}
              onSelectedChange={setSelectedSpaces}
              existing={points}
              onCreate={(items) => store.add(buildPoints(def, items.map((i) => i.placement)))}
            />
          )}
          {def.mounting !== "parede" && (
            <>
              {mode === "area" && (
                <div className="form-grid">
                  <label>
                    Distribuir por
                    <select value={areaBy} onChange={(e) => setAreaBy(e.target.value as AreaBy)}>
                      <option value="quantidade">Linhas × colunas</option>
                      <option value="espacamento">Espaçamento máximo</option>
                    </select>
                  </label>
                  {areaBy === "quantidade" ? (
                    <>
                      <label>
                        Linhas
                        <input type="number" min={1} value={rows} onChange={(e) => setRows(Math.max(1, Number(e.target.value)))} />
                      </label>
                      <label>
                        Colunas
                        <input type="number" min={1} value={cols} onChange={(e) => setCols(Math.max(1, Number(e.target.value)))} />
                      </label>
                    </>
                  ) : (
                    <label>
                      Espaçamento máx. (m)
                      <input type="number" min={0.1} step={0.1} value={spacing} onChange={(e) => setSpacing(Number(e.target.value))} />
                    </label>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {armed && <div className="status place-status">{status || instructions(def ?? COMPONENT_BY_ID[movingPoint!.componentId], mode, corner != null, movingPoint != null)}</div>}

      <section>
        <div className="section-title">Pontos locados ({points.length})</div>
        {summary.length === 0 ? (
          <p className="muted small">Escolha o elemento na faixa de opções e clique no modelo para locar.</p>
        ) : (
          <table className="grid-table">
            <tbody>
              {summary.map(({ def: c, items }) => (
                <tr key={c.id} className="clickable" onClick={() => onSelect(items.map((p) => p.id), true)} title="Selecionar no modelo">
                  <td>
                    <span className="swatch" style={{ background: DISCIPLINE_BY_ID[c.discipline].color }} /> {c.label}
                    <div className="muted small">{items.map((p) => p.tag).join(", ")}</div>
                  </td>
                  <td className="num">{items.length} un</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="btn-row wrap">
        <button className="btn primary" onClick={files.save} disabled={store.isEmpty} title="Ctrl+S">
          Salvar projeto{store.dirty && !store.isEmpty ? " •" : ""}
        </button>
        <button className="btn" onClick={files.open}>
          Abrir projeto…
        </button>
        <button className="btn" onClick={() => void files.exportIfc()} disabled={store.isEmpty}>
          Exportar IFC
        </button>
      </div>
      {files.message && <div className="status small">{files.message}</div>}
      <p className="muted small">
        Atalhos: Esc encerra · R gira (teto e piso) · Delete exclui · Ctrl+Z / Ctrl+Y · Ctrl+S salva. Pontos aparecem também em Quantitativos e
        Interferências.
      </p>
    </div>
  );
}

function instructions(d: ComponentDef, mode: Mode, hasCorner: boolean, moving: boolean): string {
  if (moving) return "Clique no novo local · Esc cancela";
  if (mode === "ambiente") return "Marque os ambientes na lista ou clicando neles na planta";
  const where = d.mounting === "parede" ? "em uma parede" : d.mounting === "teto" ? "no teto/forro" : "no piso";
  if (d.mounting !== "parede" && mode === "area") return hasCorner ? "Clique no canto oposto da área" : `Clique no primeiro canto da área ${where}`;
  return `Clique ${where} para locar · Esc encerra`;
}

function PointEditor({
  points,
  systems,
  store,
  coordinates,
  storeyLevels,
  onMove,
  onDelete,
}: {
  points: PlacedPoint[];
  systems: string[];
  store: PointsStore;
  coordinates: CoordinateSystem;
  storeyLevels: StoreyLevel[];
  onMove: (id: number) => void;
  onDelete: (ids: number[]) => void;
}) {
  const ids = points.map((p) => p.id);
  const single = points.length === 1 ? points[0] : null;
  const d = single ? COMPONENT_BY_ID[single.componentId] : null;
  const commonSystem = points.every((p) => p.system === points[0].system) ? points[0].system : "";
  const allHaveCircuit = points.every((p) => "Circuito" in p.params);
  const commonCircuit = allHaveCircuit && points.every((p) => p.params.Circuito === points[0].params.Circuito) ? String(points[0].params.Circuito ?? "") : "";

  return (
    <section className="card editor">
      <h3>{single ? `${single.tag} — ${d!.label}` : `${points.length} pontos selecionados`}</h3>
      {single && (
        <div className="muted small">
          {single.storey ?? "sem pavimento"} · fixação em {MOUNTING_LABEL[d!.mounting]}
        </div>
      )}
      <div className="form-grid">
        {single && (
          <label>
            Etiqueta
            <input value={single.tag} onChange={(e) => store.update(ids, () => ({ tag: e.target.value }), "tag")} />
          </label>
        )}
        <label>
          Sistema
          <input list="systems-list-edit" value={commonSystem} placeholder={commonSystem ? "" : "(vários)"} onChange={(e) => store.update(ids, () => ({ system: e.target.value }), "system")} />
        </label>
        {allHaveCircuit && (
          <label>
            Circuito
            <input
              disabled={points.some((p) => p.circuit)}
              title={points.some((p) => p.circuit) ? "Circuito gerenciado na aba Circuitos" : undefined}
              value={commonCircuit}
              placeholder={commonCircuit || points.length === 1 ? "" : "(vários)"}
              onChange={(e) => store.update(ids, (p) => ({ params: { ...p.params, Circuito: e.target.value } }), "circuito")}
            />
          </label>
        )}
        <label title="Texto livre desenhado na planta junto ao ponto (altura de 1,8 mm no papel)">
          Identificação (opcional)
          <input
            value={points.every((p) => (p.params[IDENT_PARAM] ?? "") === (points[0].params[IDENT_PARAM] ?? "")) ? String(points[0].params[IDENT_PARAM] ?? "") : ""}
            placeholder={points.length > 1 && !points.every((p) => (p.params[IDENT_PARAM] ?? "") === (points[0].params[IDENT_PARAM] ?? "")) ? "(vários)" : "ex.: Geladeira"}
            onChange={(e) => store.update(ids, (p) => ({ params: withoutEmptyIdent({ ...p.params, [IDENT_PARAM]: e.target.value }) }), "identificacao")}
          />
        </label>
        {single && d && (
          <label>
            {heightLabel(d)} (mm)
            <input
              type="number"
              step={10}
              value={single.height}
              onChange={(e) => {
                const h = Number(e.target.value);
                store.update(ids, (p) => ({ height: h, position: [p.position[0], elevationFor(sizedDef(p, d), p.refLevel, h), p.position[2]] }), "height");
              }}
            />
          </label>
        )}
        {single &&
          d?.params
            .filter((p) => p.name !== "Circuito")
            .map((p) => (
              <label key={p.name}>
                {p.name}
                {p.unit ? ` (${p.unit})` : ""}
                <input
                  type={typeof p.default === "number" ? "number" : "text"}
                  list={p.options ? `opts-${p.name}` : undefined}
                  value={single.params[p.name] ?? ""}
                  onChange={(e) =>
                    store.update(
                      ids,
                      (pt) => ({ params: withLinked(d, pt.params, p.name, typeof p.default === "number" ? Number(e.target.value) : e.target.value) }),
                      `param:${p.name}`,
                    )
                  }
                />
              </label>
            ))}
      </div>
      {d?.params
        .filter((p) => p.options)
        .map((p) => (
          <datalist key={p.name} id={`opts-${p.name}`}>
            {p.options!.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        ))}
      {single && <MecTools point={single} store={store} storeyLevels={storeyLevels} />}
      {single && <QgbtTools point={single} store={store} />}
      {single && <QdTools point={single} store={store} />}
      <datalist id="systems-list-edit">
        {systems.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {single && d && (
        <div className="muted small">
          Coordenadas do projeto (X · Y · Z): {coordinates.worldToIfc(single.position).map((v) => formatNumber(v, 3)).join(" · ")} m
        </div>
      )}
      <div className="btn-row wrap">
        {single && (
          <button className="btn" onClick={() => onMove(single.id)}>
            Mover
          </button>
        )}
        {single && d && d.mounting !== "parede" && (
          <button className="btn" onClick={() => store.update(ids, (p) => ({ rotation: p.rotation + Math.PI / 2 }))}>
            Girar 90°
          </button>
        )}
        <button className="btn danger" onClick={() => onDelete(ids)}>
          Excluir{points.length > 1 ? ` (${points.length})` : ""}
        </button>
      </div>
    </section>
  );
}

/** Identificação vazia não fica gravada no ponto (nem vai para o IFC). */
function withoutEmptyIdent(params: Record<string, string | number>): Record<string, string | number> {
  if (String(params[IDENT_PARAM] ?? "").trim()) return params;
  const { [IDENT_PARAM]: _omit, ...rest } = params;
  return rest;
}
