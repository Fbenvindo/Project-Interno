import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DISCIPLINE_BY_ID } from "../../../core/disciplines";
import { formatNumber } from "../../../core/format";
import { intersectRayPlane } from "../../../core/math";
import type { SurfaceHit } from "../../../core/placement";
import { newGuid, pointSize, storeyAt } from "../../../core/points";
import { COMPONENT_BY_ID } from "../../../core/library";
import { hvacPortWorld } from "../../../core/hvac";
import { FRIGO_PARAM, isFrigoRun, refnetTee, REFNET_ENTRADA_HORIZONTAL, REFNET_ENTRADA_LABEL, REFNET_ENTRADA_VERTICAL, type RefnetEntrada } from "../../../core/frigoCatalog";
import {
  angleSnap,
  perpendicularGuide,
  snap45,
  applySlope,
  autoRoute,
  closestOnSegment,
  distance,
  perpendicularPath,
  diagonalPath,
  facePath,
  portPath,
  newRunId,
  nextRunTag,
  orthoSnap,
  runFittings,
  runIdOfElement,
  runLength,
  distanceAlongRun,
  pointAlongRun,
  runSegments,
  RUN_TYPES,
  RUN_TYPE_BY_ID,
  segmentElementId,
  simplify,
  arcThrough,
  type AutoRouteMode,
  type Run,
  type RunType,
} from "../../../core/runs";
import type { ElementInfo, Vec3 } from "../../../core/types";
import type { Discipline } from "../../../core/types";
import { defaultSystemCode, SYSTEM_BY_CODE, systemsFor, systemText, tagPrefixFor } from "../../../core/systemCatalog";
import { levelBelow,
  BOX_REASON_LABEL,
  boxElementId,
  boxSizeLabel,
  allowedModes,
  ceilingClearance,
  defaultInstallFor,
  isWallMode,
  modeLabel,
  modeSummary,
  runElevation,
  withCeilingClearance,
  DEFAULT_INSTALL,
  INSTALL_LABEL,
  INSTALL_MODES,
  isApparent as isApparentMode,
  isConduitRun,
  isConduitType,
  applyInstall,
  pullBoxes,
  pendingPullBoxes,
  runFloorProbeY,
  typeAllowed,
  sameWallLink,
  type WallLinkPath,
  type WallDetour,
  pointAnchor,
  wallNormalOf,
  isJunctionBox,
  conduitTypeFor,
  nearestSize,
  familyOf,
  isLightingPoint,
  LIGHTING_INSTALL_MODE,
  boxFaceAt,
  panelArrival,
  boxIndexOf,
  fitToBoxes,
  routePoints,
  wallOffset,
  type ConduitInstall,
  type InstallMode,
  type InstallSettings,
} from "../../../core/conduits";
import { makeInsideProbe, makeSlabProbe } from "../locacao/ceiling";
import type { LoadedModel } from "../../../ifc/loadIfc";
import { useProjectFiles } from "../locacao/useProjectFiles";
import type { PointsStore } from "../locacao/usePointsStore";
import { storeyScheme } from "../../../core/plan/levels";
import { runLevel } from "../../../core/runHeight";
import { LevelScheme } from "../shell/LevelScheme";
import type { PointerContext, PreviewItem, Viewer } from "../viewer/Viewer";
import { getDrawAids } from "../desenho/drawAids";

interface Props {
  model: LoadedModel;
  fileName: string | null;
  store: PointsStore;
  viewer: Viewer;
  selection: number[];
  onSelect: (ids: number[], frame?: boolean) => void;
  systems: string[];
  /** Tipos de trecho da disciplina ativa; todos se omitido. */
  typeIds?: string[];
  /** Tipo escolhido na faixa de ferramentas (n muda a cada clique): já inicia o desenho. */
  preset?: { typeId: string; n: number; from?: { start: Vec3; size: string; system: string; circuit?: string | null } } | null;
  elementById: Map<number, ElementInfo>;
  /** Abre o painel de medidas das instalações do empreendimento. */
  onConfigureInstalls?: () => void;
  /** Pavimento ativo (esquema dos níveis e altura de referência). */
  storey?: string;
}

type Mode = "desenhar" | "ligar";

/** Destino ou ponto de encaixe: ponto locado, trecho existente, superfície ou plano de trabalho. */
interface Candidate {
  point: Vec3;
  snap: "ponto" | "trecho" | "superficie" | "plano";
  label: string;
  /** Elemento na perpendicular do trecho neste ponto (guia tracejada). */
  guide?: { from: Vec3; label: string } | null;
  /** Caixa locada: face escolhida pelo cursor (normal para fora); o eletroduto entra/sai por ela. */
  face?: Vec3 | null;
  /** Conexão do equipamento (linha frigorífica e dreno): normal de chegada e folga (m). */
  port?: { n: Vec3; clear: number } | null;
}

const GROUPS = [...new Set(RUN_TYPES.map((t) => t.group))];
const STEP = 0.01; // arredondamento dos comprimentos: 10 mm
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
const roundStep = (v: number) => Math.round(v / STEP) * STEP;

/** Distância ao longo do eixo real que corresponde a `d` medido no eixo achatado na planta (mesmos vértices). */
function realAlong(flat: Pick<Run, "vertices">, real: Pick<Run, "vertices">, d: number): number {
  let accF = 0;
  let accR = 0;
  for (let i = 0; i < flat.vertices.length - 1; i++) {
    const lf = distance(flat.vertices[i], flat.vertices[i + 1]);
    const lr = distance(real.vertices[i], real.vertices[i + 1]);
    if (lf > 1e-9 && accF + lf >= d - 1e-9) return accR + (lr * (d - accF)) / lf;
    accF += lf;
    accR += lr;
  }
  return accR;
}

export function TracadoPanel({ model, fileName, store, viewer, selection, onSelect, systems, typeIds, preset, elementById, onConfigureInstalls, storey }: Props) {
  const [typeId, setTypeId] = useState(preset?.typeId ?? typeIds?.[0] ?? "eletroduto-pvc");
  const type = RUN_TYPE_BY_ID[typeId];
  const [sizeLabel, setSizeLabel] = useState(type.defaultSize);
  const size = type.sizes.find((s) => s.label === sizeLabel) ?? type.sizes[0];
  const [system, setSystem] = useState(defaultSystem(type));
  const [circuit, setCircuit] = useState("");
  const [slope, setSlope] = useState(type.slopeFor?.(size) ?? 0);
  const [workElevation, setWorkElevation] = useState(2.8);
  // Rígido: curvas de 45° liberadas por padrão ("Só 90°" ou o ORTO/F8 da barra restringem a 90°).
  const [ortho, setOrtho] = useState(() => !isConduitType(RUN_TYPE_BY_ID[preset?.typeId ?? typeIds?.[0] ?? "eletroduto-pvc"]));
  const [install, setInstall] = useState<ConduitInstall>(DEFAULT_INSTALL);
  /** Caixas na parede em alturas diferentes: sai pela lateral (horizontal antes) ou por cima/baixo (vertical antes). */
  const [wallPath, setWallPath] = useState<WallLinkPath>("piso-teto");
  const [wallDetour, setWallDetour] = useState<WallDetour>("fundo");
  /** Prumada: trecho vertical entre pavimentos, num clique (null = desenho normal). */
  const [riser, setRiser] = useState<Riser | null>(null);
  const conduit = isConduitType(type);
  const slabAt = useMemo(() => makeSlabProbe(viewer, elementById, model.storeyLevels), [viewer, elementById, model.storeyLevels]);
  const insideAt = useMemo(() => makeInsideProbe(viewer, model.elements, elementById), [viewer, model.elements, elementById]);
  /** Face inferior da laje de piso em (x, z), se há pavimento abaixo (eletroduto de piso embutido nela). */
  const floorSlabAt = useCallback(
    (x: number, z: number, floorY: number): number | null => {
      const below = levelBelow(model.storeyLevels, floorY);
      return below == null ? null : slabAt(x, z, below);
    },
    [model.storeyLevels, slabAt],
  );
  /** Níveis do pavimento ativo (esquema) e a altura que a forma de instalação dá aos eletrodutos. */
  const scheme = useMemo(() => (storey ? storeyScheme(model.elements, model.storeyLevels, storey) : null), [model, storey]);
  /** Face inferior da laje de piso do pavimento (a laje de teto do pavimento de baixo), se houver. */
  const schemeFloorSlab = useMemo(() => {
    if (!scheme) return null;
    const below = levelBelow(model.storeyLevels, scheme.floor);
    const name = below == null ? null : model.storeyLevels.find((l) => l.level === below)?.name;
    return name ? storeyScheme(model.elements, model.storeyLevels, name).slab : null;
  }, [model, scheme]);
  const [mode, setMode] = useState<Mode>("desenhar");
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<Vec3[]>([]);
  /** Flexível: desenho em arco por 3 pontos (início = último vértice, ponto do arco, fim). */
  const [arc, setArc] = useState(false);
  const [arcMid, setArcMid] = useState<Vec3 | null>(null);
  const [status, setStatus] = useState("");
  /** Ramal frigorífico recém-traçado que deriva de uma rede existente: falta a orientação do refnet. */
  const [refnetAsk, setRefnetAsk] = useState<{ runId: number; tag: string; hostTag: string; vertical: boolean } | null>(null);
  const [routeMode, setRouteMode] = useState<AutoRouteMode>("cadeia");
  /** Caminho automático (chegada a pontos e "Ligar pontos") com curvas de 45° em vez de 90°. */
  const [at45, setAt45] = useState(false);
  // Desenho livre de trechos rígidos: além de 0°/90°, a diagonal de 45° quando o cursor está a ±15° dela.
  const [diag45, setDiag45] = useState(true);
  const [destination, setDestination] = useState<Candidate | null>(null);
  const [pickingDestination, setPickingDestination] = useState(false);
  /** Eletroduto que passou do limite de curvas/comprimento: o usuário clica onde fica a caixa. */
  const [boxPick, setBoxPick] = useState<number | null>(null);
  const boxPickRef = useRef<number | null>(null);
  boxPickRef.current = boxPick;

  /** `keepWidth`: troca de material mantendo a bitola mais próxima (ex.: PVC Ø25 → aço 3/4"). */
  const chooseType = (id: string, keepWidth?: number) => {
    const t = RUN_TYPE_BY_ID[id];
    const s = keepWidth != null ? nearestSize(t, keepWidth) : t.sizes.find((x) => x.label === t.defaultSize)!;
    setTypeId(id);
    setSizeLabel(s.label);
    setSystem(defaultSystem(t));
    setSlope(t.slopeFor?.(s) ?? 0);
    // Cada rede tem as suas formas de instalação: se a atual não vale para ela, usa a padrão.
    setInstall((cur) => (typeAllowed(t, cur.mode) ? cur : defaultInstallFor(t)));
  };
  /** O usuário escolheu a forma de instalação: o padrão da iluminação não a troca mais. */
  const installTouched = useRef(false);
  const chooseInstall = (next: ConduitInstall) => {
    installTouched.current = true;
    setInstall(next);
    // Elétrica: o material do eletroduto segue a forma de instalação (PVC no entreforro, aço
    // aparente, corrugado embutido, PEAD enterrado externo).
    const auto = isConduitType(type) && familyOf(type) === "eletrica" && type.discipline === "eletrica" ? conduitTypeFor(next.mode, !!next.external) : null;
    if (auto && auto !== type.id && (!typeIds || typeIds.includes(auto))) return chooseType(auto, size.width);
    // Aparente exige eletroduto rígido.
    if (isConduitType(type) && !typeAllowed(type, next.mode)) chooseType(RUN_TYPES.find((t) => isConduitType(t) && typeAllowed(t, next.mode) && (!typeIds || typeIds.includes(t.id)))?.id ?? "eletroduto-pvc");
  };
  const chooseSize = (label: string) => {
    setSizeLabel(label);
    const s = type.sizes.find((x) => x.label === label);
    if (s && type.slopeFor) setSlope(type.slopeFor(s));
  };

  useEffect(() => {
    if (!preset) return;
    chooseType(preset.typeId);
    setMode("desenhar");
    const from = preset.from;
    if (from) {
      // Continuar um trecho pela ponta livre: mesma bitola, sistema e circuito.
      setSizeLabel(from.size);
      setSystem(from.system);
      if (from.circuit) setCircuit(from.circuit);
      setDraft([from.start]);
      setStatus("Continuando o trecho a partir da ponta: clique os próximos vértices (Enter termina).");
    } else setDraft([]);
    setDrawing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.n]);

  const pointById = useMemo(() => new Map(store.points.map((p) => [p.id, p])), [store.points]);
  const runById = useMemo(() => new Map(store.runs.map((r) => [r.id, r])), [store.runs]);
  const selectedPoints = useMemo(() => store.points.filter((p) => selection.includes(p.id)), [store.points, selection]);
  /**
   * Iluminação: eletroduto no entreforro por padrão (sem forro, o usuário escolhe "aparente na
   * laje" e as caixas viram conduletes). Só troca a forma padrão, nunca uma escolhida pelo usuário.
   */
  const lightingDefault = useCallback(() => {
    const L = live.current;
    if (installTouched.current || !isConduitType(L.type) || L.install.mode !== DEFAULT_INSTALL.mode) return;
    const next: ConduitInstall = { ...L.install, mode: LIGHTING_INSTALL_MODE };
    L.install = next;
    setInstall(next);
    const auto = L.type.discipline === "eletrica" ? conduitTypeFor(next.mode) : null;
    if (auto && auto !== L.type.id && (!typeIds || typeIds.includes(auto))) chooseType(auto, L.size.width);
    else if (!typeAllowed(L.type, next.mode)) chooseType(RUN_TYPES.find((t) => isConduitType(t) && typeAllowed(t, next.mode) && (!typeIds || typeIds.includes(t.id)))?.id ?? "eletroduto-pvc");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeIds]);
  // Sistema de iluminação ou pontos de iluminação selecionados para ligar: entreforro.
  useEffect(() => {
    // Só iluminação (EIL): "iluminação e tomadas" (EIT) não leva ao entreforro.
    if (/ilumina/i.test(system) && !/tomada/i.test(system)) lightingDefault();
  }, [system, lightingDefault]);
  useEffect(() => {
    if (selectedPoints.length && selectedPoints.every(isLightingPoint)) lightingDefault();
  }, [selectedPoints, lightingDefault]);
  const selectedRunIds = useMemo(() => [...new Set(selection.map(runIdOfElement).filter((x): x is number => x != null))], [selection]);
  const selectedRuns = useMemo(() => store.runs.filter((r) => selectedRunIds.includes(r.id)), [store.runs, selectedRunIds]);

  /** Nível do piso (Y) do pavimento de uma cota. */
  const floorAt = useCallback(
    (y: number) => {
      const name = storeyAt(y, model.storeyLevels);
      return model.storeyLevels.find((s) => s.name === name)?.level ?? 0;
    },
    [model.storeyLevels],
  );

  /**
   * Cota (Y) dos trechos horizontais em (x, z) pela forma de instalação: nada fica solto no meio
   * do pavimento. Parede: acompanha as conexões (a cota do último vértice, que parte do centro da
   * caixa); altura livre: a informada pelo usuário.
   */
  const conduitY = useCallback(
    (x: number, z: number, floorY: number): number | null => {
      const L = live.current;
      if (L.install.mode === "livre") return floorY + L.workElevation;
      if (isWallMode(L.install.mode)) return L.draft.length ? L.draft[L.draft.length - 1][1] : null;
      // Eletroduto de piso: na laje de piso (há pavimento abaixo) ou na terra, 20 cm dentro da
      // edificação e 60 cm fora dela (sem laje de piso embaixo).
      if (L.install.mode === "piso" && isConduitType(L.type)) {
        const fs = floorSlabAt(x, z, floorY);
        const install = fs == null && !L.install.external && !insideAt(x, z, floorY) ? { ...L.install, external: true } : L.install;
        return runElevation(L.type, install, floorY, slabAt(x, z, floorY), L.size, L.settings, fs);
      }
      // Tubulações no piso: na terra ou, com pavimento abaixo, no enchimento do piso.
      return runElevation(L.type, L.install, floorY, slabAt(x, z, floorY), L.size, L.settings, L.install.mode === "piso" ? floorSlabAt(x, z, floorY) : undefined);
    },
    [slabAt, floorSlabAt, insideAt],
  );
  /** Caixas de passagem automáticas (pontos de ligação para novos eletrodutos). */
  const autoBoxes = useMemo(() => pullBoxes(store.runs, store.points, undefined, store.installSettings), [store.runs, store.points, store.installSettings]);
  /** Eletrodutos que passaram do limite sem caixa: o local é indicado pelo usuário. */
  const pendingBoxes = useMemo(() => pendingPullBoxes(store.runs, store.points), [store.runs, store.points]);
  // Eletroduto novo (ou alterado) que passou do limite: pede logo o local da caixa.
  const pendingSeen = useRef<Set<number> | null>(null);
  useEffect(() => {
    const ids = new Set(pendingBoxes.map((p) => p.runId));
    const seen = pendingSeen.current;
    pendingSeen.current = ids;
    if (!seen) return; // ao abrir o projeto, só lista; não interrompe
    const fresh = pendingBoxes.find((p) => !seen.has(p.runId));
    if (fresh && boxPickRef.current == null) setBoxPick(fresh.runId);
    if (boxPickRef.current != null && !ids.has(boxPickRef.current)) setBoxPick(null);
  }, [pendingBoxes]);
  /** Local da caixa no eletroduto sob o cursor (distância desde o início, em passos de 5 cm; perto de um vértice, no vértice). */
  const boxSpotOn = useCallback(
    (run: Pick<Run, "vertices">, p: Vec3, real: Pick<Run, "vertices"> = run): { d: number; point: Vec3 } => {
      let d = distanceAlongRun(run, p);
      let acc = 0;
      let snapped = false;
      for (let i = 0; i < run.vertices.length - 1; i++) {
        acc += distance(run.vertices[i], run.vertices[i + 1]);
        if (i < run.vertices.length - 2 && Math.abs(acc - d) < 0.15) {
          d = acc;
          snapped = true;
          break;
        }
      }
      if (!snapped) d = Math.round(d * 20) / 20;
      // Distância medida na planta: convertida para o eixo real (verticais não aparecem na planta).
      if (real !== run) d = realAlong(run, real, d);
      return { d, point: pointAlongRun(real, d).point };
    },
    [],
  );
  const addBoxAt = useCallback(
    (run: Run, d: number) => {
      const list = [...(run.boxesAt ?? []), Math.round(d * 1e4) / 1e4].sort((a, b) => a - b);
      // Se o eletroduto ainda passar do limite adiante, segue pedindo o próximo local.
      store.updateRuns([run.id], () => ({ boxesAt: list }));
    },
    [store],
  );
  /** Ponto locado ou trecho sob o cursor. */
  const objectCandidate = useCallback(
    (ctx: PointerContext): Candidate | null => {
      if (ctx.objectId == null) return null;
      const p = pointById.get(ctx.objectId);
      // Eletroduto liga no centro da caixa (embutida: dentro da parede). Caixa do teto: a face
      // mais próxima do cursor define por onde o eletroduto entra (ou sai).
      if (p) {
        // Linha frigorífica e dreno: ligam na conexão do equipamento (catálogo do fabricante).
        const port = isFrigoRun({ typeId: live.current.type.id }) || live.current.type.id === "dreno-condensado" ? hvacPortWorld(p) : null;
        if (port) return { point: port.point, snap: "ponto", label: `${p.tag} — conexão`, port: { n: port.n, clear: port.clear } };
        const face = boxFaceAt(p, ctx.cursor ?? ctx.objectPoint);
        // Quadro: chega no lugar indicado pelo mouse (ao longo da largura), não no centro.
        const arrival = face ? null : panelArrival(p, ctx.cursor);
        if (arrival) return { point: arrival, snap: "ponto", label: `${p.tag} no ponto indicado` };
        return { point: pointAnchor(p), snap: "ponto", label: face ? `${p.tag} pela face junto ao cursor` : p.tag, face };
      }
      // Caixa de passagem automática: também é ponto de ligação (fica sobre o eletroduto).
      const bi = boxIndexOf(ctx.objectId);
      const box = bi != null ? autoBoxes.find((b) => b.index === bi) : undefined;
      if (box) {
        // Caixa no pé/topo de uma prumada, com um trecho em andamento noutra altura: liga na
        // prumada, na altura do trecho (derivação), em vez de descer/subir até a caixa.
        const L = live.current;
        const y = L.draft.length ? L.draft[L.draft.length - 1][1] : null;
        if (y != null && Math.abs(y - box.position[1]) > 0.3)
          for (const rr of store.runs)
            for (const sg of runSegments(rr)) {
              const vertical = Math.hypot(sg.end[0] - sg.start[0], sg.end[2] - sg.start[2]) < 1e-3;
              if (!vertical || Math.hypot(box.position[0] - sg.start[0], box.position[2] - sg.start[2]) > 0.05) continue;
              if (y > Math.min(sg.start[1], sg.end[1]) + 0.05 && y < Math.max(sg.start[1], sg.end[1]) - 0.05)
                return { point: [sg.start[0], y, sg.start[2]], snap: "trecho", label: `${rr.tag} (prumada)` };
            }
        return { point: box.position, snap: "trecho", label: box.tag };
      }
      const runId = runIdOfElement(ctx.objectId);
      const r = runId != null ? runById.get(runId) : undefined;
      if (r && ctx.objectPoint) {
        const op = ctx.objectPoint;
        // Prumada (trecho vertical) clicada: liga na altura em que se desenha (o último vértice, ou a
        // rede deste pavimento), não no pé da prumada — vale para os pavimentos do meio do caminho.
        const riserSeg = runSegments(r).find((s) => Math.hypot(s.end[0] - s.start[0], s.end[2] - s.start[2]) < 1e-3 && Math.hypot(op[0] - s.start[0], op[2] - s.start[2]) < 0.05);
        if (riserSeg) {
          const lo = Math.min(riserSeg.start[1], riserSeg.end[1]);
          const hi = Math.max(riserSeg.start[1], riserSeg.end[1]);
          const L = live.current;
          const floorY = model.storeyLevels.find((l) => l.name === storey)?.level ?? floorAt(op[1]);
          const above = [...model.storeyLevels].map((l) => l.level).filter((y) => y > floorY + 0.01).sort((a, b) => a - b)[0] ?? Infinity;
          const [x, z] = [riserSeg.start[0], riserSeg.start[2]];
          const y = L.draft.length
            ? L.draft[L.draft.length - 1][1]
            : op[1] > floorY + 0.01 && op[1] < above - 0.01
              ? op[1]
              : (conduitY(x, z, floorY) ?? floorY + L.workElevation);
          return { point: [x, Math.min(hi, Math.max(lo, y)), z], snap: "trecho", label: `${r.tag} (prumada)` };
        }
        let best: Vec3 = r.vertices[0];
        for (const s of runSegments(r)) {
          const c = closestOnSegment(op, s.start, s.end).point;
          if (distance(c, op) < distance(best, op)) best = c;
        }
        return { point: best, snap: "trecho", label: r.tag };
      }
      return null;
    },
    [pointById, runById, autoBoxes, model.storeyLevels, storey, floorAt, conduitY, store.runs],
  );

  /** Instalação de parede (alvenaria, canaleta perimetral): ponto na face da parede deslocado pela medida do empreendimento. */
  const onWall = useCallback((hit: SurfaceHit | null): Vec3 | null => {
    const L = live.current;
    if (!hit || !isWallMode(L.install.mode) || Math.abs(hit.normal[1]) > 0.3) return null;
    const off = wallOffset(L.install, L.size.width, L.settings);
    if (off == null) return null;
    return hit.point.map((v, i) => v + hit.normal[i] * off) as Vec3;
  }, []);

  // Estado mais recente para os callbacks do visualizador.
  const settings: InstallSettings = store.installSettings;
  /** Altura em que a próxima rede será desenhada (m acima do piso); null na parede (acompanha as conexões). */
  const newHeight =
    install.mode === "livre" ? workElevation : isWallMode(install.mode) || !scheme ? null : runElevation(type, install, scheme.floor, scheme.slab, size, settings, schemeFloorSlab) - scheme.floor;
  const arcOn = arc && isConduitType(type) && !!type.flexible;
  const live = useRef({ type, size, system, circuit, slope, workElevation, ortho, at45, diag45, draft, mode, destination, pickingDestination, install, settings, arc: arcOn, arcMid, riser, wallPath, wallDetour });
  live.current = { type, size, system, circuit, slope, workElevation, ortho, at45, diag45, draft, mode, destination, pickingDestination, install, settings, arc: arcOn, arcMid, riser, wallPath, wallDetour };
  // O ponto do arco pendente vale só para o último vértice atual.
  useEffect(() => setArcMid(null), [draft, arcOn]);
  /**
   * O usuário mudou a altura: no teto, vira a nova distância à laje (vale para as próximas
   * redes da família); nas demais formas, passa a altura livre informada.
   */
  const setHeight = (h: number) => {
    if (!Number.isFinite(h)) return;
    if (install.mode === "laje-aparente" && scheme) {
      const r = (type.profile === "retangular" ? size.height : size.width) / 2;
      const clearance = (scheme.slab - scheme.floor - h) * 1000 - r;
      store.setInstallSettings((cur) => withCeilingClearance(type, cur, clearance));
      return;
    }
    setWorkElevation(h);
    if (install.mode !== "livre") setInstall({ ...install, mode: "livre", height: h });
  };

  /** Normal da parede do ponto locado cuja ligação está em `p` (null se não é ponto de parede). */
  const wallNormalAt = useCallback(
    (p: Vec3): Vec3 | null => {
      const pt = store.points.find((q) => distance(pointAnchor(q), p) < 1e-4);
      return pt ? wallNormalOf(pt) : null;
    },
    [store.points],
  );
  /** Face de saída escolhida na caixa de início (clique perto da face). */
  const startFace = useRef<{ point: Vec3; n: Vec3 } | null>(null);
  /**
   * Saída de um ponto de parede: enquanto o traçado ainda não andou na horizontal, o próximo
   * trecho vai perpendicular à parede (nunca ao longo dela). Null se não se aplica.
   */
  const exitNormal = useCallback(
    (draft: Vec3[]): Vec3 | null => {
      if (!draft.length || isWallMode(live.current.install.mode)) return null;
      const s0 = draft[0];
      if (draft.some((v) => Math.hypot(v[0] - s0[0], v[2] - s0[2]) > 1e-6)) return null;
      const sf = startFace.current;
      if (sf && distance(sf.point, s0) < 1e-4) return sf.n;
      return wallNormalAt(s0);
    },
    [wallNormalAt],
  );

  /** Caixa locada (de passagem, octogonal) cuja ligação está em `p`. */
  const boxPointAt = useCallback((p: Vec3) => store.points.find((q) => isJunctionBox(q) && distance(pointAnchor(q), p) < 1e-4), [store.points]);

  const mepAnchors = useMemo(
    () =>
      model.elements
        .filter((e) => e.bbox && (e.category === "terminal" || e.category === "equipamento" || e.category === "acessorio"))
        .map((e) => ({
          p: [(e.bbox!.min[0] + e.bbox!.max[0]) / 2, e.bbox!.min[1] + 0.05, (e.bbox!.min[2] + e.bbox!.max[2]) / 2] as Vec3,
          label: e.name || e.ifcType,
        })),
    [model.elements],
  );

  /**
   * Elementos de referência para o rastreamento perpendicular, no mesmo pavimento do trecho em
   * desenho: pontos locados, vértices de outros trechos e os vértices já desenhados deste.
   */
  const guideAnchors = useCallback(
    (last: Vec3): { p: Vec3; label: string }[] => {
      const floor = floorAt(last[1]);
      const out: { p: Vec3; label: string }[] = [];
      for (const q of store.points) {
        const a = pointAnchor(q);
        if (floorAt(a[1]) === floor) out.push({ p: a, label: q.tag || COMPONENT_BY_ID[q.componentId]?.label || "ponto" });
      }
      for (const r of store.runs) for (const v of r.vertices) if (floorAt(v[1]) === floor) out.push({ p: v, label: r.tag });
      // Elementos de instalação do IFC (caixas, terminais, equipamentos): pelo centro.
      for (const e of mepAnchors) if (floorAt(e.p[1]) === floor) out.push(e);
      const d = live.current.draft;
      for (let i = 0; i < d.length - 1; i++) out.push({ p: d[i], label: "vértice do trecho" });
      return out;
    },
    [store.points, store.runs, floorAt, mepAnchors],
  );

  /** Próximo vértice a partir do cursor, com as restrições de desenho. */
  const nextCandidate = useCallback(
    (hit: SurfaceHit | null, ctx: PointerContext): Candidate | null => {
      const L = live.current;
      const obj = objectCandidate(ctx);
      if (obj) return obj;
      const last = L.draft[L.draft.length - 1];
      if (!last) {
        if (!hit) return null;
        const off = Math.max(L.size.width, L.size.height) / 2000;
        const p = onWall(hit) ?? (hit.point.map((v, i) => v + hit.normal[i] * off) as Vec3);
        // Eletroduto: começa já na cota da instalação (piso, laje ou aparente).
        const y = conduitY(p[0], p[2], floorAt(hit.point[1] - 0.1));
        if (y != null) return { point: [p[0], y, p[2]], snap: "superficie", label: INSTALL_LABEL[L.install.mode] };
        return { point: p, snap: "superficie", label: "superfície" };
      }
      if (ctx.shift) {
        // Vertical: plano vertical pelo último vértice, voltado para a câmera.
        const n: Vec3 = [ctx.ray.direction[0], 0, ctx.ray.direction[2]];
        const p = intersectRayPlane(ctx.ray.origin, ctx.ray.direction, last, n);
        if (!p) return null;
        return { point: [last[0], last[1] + roundStep(p[1] - last[1]), last[2]], snap: "plano", label: "vertical" };
      }
      // Instalação de parede: acompanha a face da parede, na mesma cota.
      const w = onWall(hit);
      if (w) return { point: [w[0], last[1], w[2]], snap: "superficie", label: INSTALL_LABEL[L.install.mode] };
      let p = intersectRayPlane(ctx.ray.origin, ctx.ray.direction, last, [0, 1, 0]);
      if (!p && hit) p = [hit.point[0], last[1], hit.point[2]];
      if (!p) return null;
      const nx = exitNormal(L.draft);
      if (nx) {
        // Saindo da parede: perpendicular a ela ou ao longo dela, por dentro (o que estiver mais
        // perto do cursor); nunca em diagonal.
        const tx: Vec3 = [-nx[2], 0, nx[0]];
        const kn = (p[0] - last[0]) * nx[0] + (p[2] - last[2]) * nx[2];
        const kt = (p[0] - last[0]) * tx[0] + (p[2] - last[2]) * tx[2];
        const along = Math.abs(kt) > Math.abs(kn);
        const u = along ? tx : nx;
        const k = roundStep(along ? kt : kn);
        return { point: [last[0] + u[0] * k, last[1], last[2] + u[2] * k], snap: "plano", label: along ? "ao longo da parede (embutido)" : "perpendicular à parede" };
      }
      const only90 = L.ortho || getDrawAids().ortho;
      const flexible = isConduitType(L.type) && !!L.type.flexible;
      if (isConduitType(L.type)) {
        // Rígido: 90°, e 45° com o cursor a ±15° da diagonal; flexível: curvatura livre.
        if (!flexible) p = only90 ? angleSnap(last, p, 90) : snap45(last, p);
      } else if (L.type.segmentPredefined === "BUSBARSEGMENT") p = orthoSnap(last, p);
      // Barramento blindado: só cotovelos de 90° (sem peças de 45°).
      else if (L.ortho) p = L.diag45 ? snap45(last, p) : orthoSnap(last, p);
      else if (getDrawAids().ortho) p = orthoSnap(last, p);
      let q: Vec3 = [last[0] + roundStep(p[0] - last[0]), last[1], last[2] + roundStep(p[2] - last[2])];
      if (Math.abs(q[0] - last[0]) > 1e-9 && Math.abs(q[2] - last[2]) > 1e-9 && Math.abs(Math.abs(p[0] - last[0]) - Math.abs(p[2] - last[2])) < 1e-9) {
        // Diagonal de 45°: o mesmo arredondamento nos dois eixos, para não sair do ângulo.
        const k = roundStep(Math.abs(p[0] - last[0]));
        q = [last[0] + Math.sign(p[0] - last[0]) * k, last[1], last[2] + Math.sign(p[2] - last[2]) * k];
      }
      // Rastreamento perpendicular: elemento existente na perpendicular do trecho (guia tracejada).
      const g = perpendicularGuide(last, q, guideAnchors(last), 12 * (ctx.pxSize ?? 0.02));
      if (g) return { point: g.point, snap: "plano", label: `perpendicular a ${g.label}`, guide: { from: g.from, label: g.label } };
      return { point: q, snap: "plano", label: "plano de trabalho" };
    },
    [objectCandidate, conduitY, floorAt, onWall, exitNormal, guideAnchors],
  );

  /**
   * Primeiro vértice num ponto locado: o eletroduto sai do ponto e sobe (ou desce)
   * pela parede até a cota da instalação, e daí segue no plano horizontal.
   */
  const startAt = useCallback(
    (c: Candidate): Vec3[] => {
      if (c.snap !== "ponto") return [c.point];
      // Caixa locada (ex.: no forro): sai pela lateral, na altura da caixa.
      if (boxPointAt(c.point)) return [c.point];
      const y = conduitY(c.point[0], c.point[2], floorAt(c.point[1]));
      if (y == null || Math.abs(y - c.point[1]) < 0.01) return [c.point];
      return [c.point, [c.point[0], y, c.point[2]]];
    },
    [conduitY, floorAt, boxPointAt],
  );

  /** Chegada a um ponto ou trecho: horizontal até a vertical do destino e desce/sobe até ele. */
  const arriveAt = useCallback(
    (last: Vec3, target: Vec3, face?: Vec3 | null, port?: Candidate["port"]): Vec3[] => {
      const L = live.current;
      if (port) return portPath(last, target, last[1], exitNormal(L.draft), port.n, port.clear);
      // Pontos de parede: sai e chega perpendicular à parede. Caixa com face escolhida: entra por ela.
      const nFrom = exitNormal(L.draft);
      const nTo = face ?? (isWallMode(L.install.mode) ? null : wallNormalAt(target));
      if (face) return facePath(last, target, last[1], nFrom, face);
      if (!nFrom && !nTo && isConduitType(L.type) && L.type.flexible) return simplify([last, [target[0], last[1], target[2]], target]);
      if (L.at45 && !(isConduitType(L.type) && L.type.flexible)) return diagonalPath(last, target, last[1], nFrom, nTo);
      return perpendicularPath(last, target, last[1], nFrom, nTo);
    },
    [exitNormal, wallNormalAt],
  );

  /** Arco do último vértice ao candidato, passando por `mid`; num ponto/trecho, desce/sobe até ele no fim. */
  const arcPath = useCallback((last: Vec3, mid: Vec3, c: Candidate): Vec3[] => {
    const end: Vec3 = [c.point[0], last[1], c.point[2]];
    const path = arcThrough(last, mid, end);
    return Math.abs(c.point[1] - last[1]) > 0.001 ? [...path, c.point] : path;
  }, []);

  /**
   * Do ponto de parede de início a outro na mesma parede, por dentro dela: na mesma altura,
   * reto de lateral a lateral (ou pelo fundo das caixas, com duas curvas de 90°, se houver outra
   * caixa no caminho); em alturas diferentes, em L, saindo pela lateral ou por cima/baixo.
   */
  const wallLink = useCallback(
    (draft: Vec3[], c: Candidate): { vertices: Vec3[]; mode: InstallMode } | null => {
      const L = live.current;
      if (c.snap !== "ponto" || !isConduitType(L.type) || !draft.length || draft.length > 2) return null;
      const s0 = draft[0];
      if (draft.length === 2 && Math.hypot(draft[1][0] - s0[0], draft[1][2] - s0[2]) > 1e-6) return null;
      const same = (a: Vec3, b: Vec3) => distance(a, b) < 1e-6;
      const a = store.points.find((p) => same(pointAnchor(p), s0));
      const b = store.points.find((p) => same(pointAnchor(p), c.point));
      if (!a || !b || a.id === b.id) return null;
      const da = COMPONENT_BY_ID[a.componentId];
      const db = COMPONENT_BY_ID[b.componentId];
      if (da?.mounting !== "parede" || db?.mounting !== "parede") return null;
      // Cotas dos horizontais embutidos no piso e na laje do teto, no meio entre as duas caixas.
      const x = (a.position[0] + b.position[0]) / 2;
      const z = (a.position[2] + b.position[2]) / 2;
      const floorY = floorAt(a.position[1]);
      const slab = slabAt(x, z, floorY);
      const levels = {
        piso: runElevation(L.type, { ...L.install, mode: "piso" }, floorY, slab, L.size, L.settings, floorSlabAt(x, z, floorY)),
        teto: runElevation(L.type, { ...L.install, mode: "laje" }, floorY, slab, L.size, L.settings),
      };
      return sameWallLink(a, b, [pointSize(a, da)[1] / 1000, pointSize(b, db)[1] / 1000], {
        others: store.points,
        dia: L.size.width / 1000,
        heights: true,
        path: L.wallPath,
        detour: L.wallDetour,
        levels,
      });
    },
    [store.points, floorAt, slabAt, floorSlabAt],
  );

  const finishRun = useCallback(
    (vertices: Vec3[], mode?: InstallMode) => {
      const L = live.current;
      // Ponta em caixa locada: corre na altura dela e entra pela lateral.
      const v = simplify(mode ? vertices : fitToBoxes(vertices, store.points));
      if (v.length < 2) return;
      // Rede de piso no térreo que passa fora da edificação: externa (caixas em alvenaria).
      // Aparente (sem forro ou na parede) fora da edificação: área externa (aço a fogo).
      const apparentOut = (L.install.mode === "laje-aparente" || L.install.mode === "alvenaria-aparente") && !mode;
      const outside =
        isConduitType(L.type) &&
        !L.install.external &&
        ((L.install.mode === "piso" &&
          v.some((p) => {
            const f = floorAt(p[1] + 1.0);
            return levelBelow(model.storeyLevels, f) == null && !insideAt(p[0], p[2], f);
          })) ||
          (apparentOut && v.some((p) => !insideAt(p[0], p[2], floorAt(p[1] - 0.1)))));
      // Material de área externa no lugar do interno escolhido pela regra (eletrolítico → a fogo; corrugado → PEAD).
      const extType = outside && L.type.discipline === "eletrica" && L.type.id === conduitTypeFor(L.install.mode, false) ? conduitTypeFor(L.install.mode, true) : null;
      const runType = extType ? RUN_TYPE_BY_ID[extType] : L.type;
      const runSize = extType ? nearestSize(runType, L.size.width) : L.size;
      const run: Run = {
        id: newRunId(),
        guid: newGuid(),
        typeId: runType.id,
        tag: nextRunTag(store.runs, tagPrefixFor(L.system, runType.tagPrefix)),
        size: runSize,
        system: L.system.trim(),
        slope: L.slope,
        vertices: L.slope ? applySlope(v, L.slope) : v,
        params: L.type.circuit && L.circuit.trim() ? { Circuito: L.circuit.trim() } : {},
        install: mode ? { ...L.install, mode } : { ...L.install, ...(L.install.mode === "livre" ? { height: L.workElevation } : {}), ...(outside ? { external: true } : {}) },
      };
      store.addRuns([run]);
      setDraft([]);
      // Ligado no meio de uma rede frigorífica existente: perguntar de onde vem a rede no refnet.
      const tee = refnetTee(run, store.runs);
      setRefnetAsk(tee ? { runId: run.id, tag: run.tag, hostTag: tee.hostTag, vertical: tee.vertical } : null);
    },
    [store, floorAt, insideAt, model.storeyLevels],
  );

  /** Prumada no local do cursor: do pavimento de início ao de término (null se não há local). */
  const riserPath = useCallback(
    (hit: SurfaceHit | null, ctx: PointerContext): { path: Vec3[]; label: string } | null => {
      const L = live.current;
      const R = L.riser;
      if (!R) return null;
      const obj = objectCandidate(ctx);
      const p = obj?.point ?? onWall(hit) ?? hit?.point;
      if (!p) return null;
      const y0 = riserLevel(model.storeyLevels, R.from) + R.offFrom;
      const y1 = riserLevel(model.storeyLevels, R.to) + R.offTo;
      if (Math.abs(y1 - y0) < 0.01) return null;
      return { path: [[p[0], y0, p[2]], [p[0], y1, p[2]]], label: obj?.label ?? INSTALL_LABEL[L.install.mode] };
    },
    [objectCandidate, onWall, model.storeyLevels],
  );
  const finishRiser = useCallback(
    (path: Vec3[]) => {
      const L = live.current;
      const R = L.riser!;
      const run: Run = {
        id: newRunId(),
        guid: newGuid(),
        typeId: L.type.id,
        tag: nextRunTag(store.runs, tagPrefixFor(L.system, L.type.tagPrefix)),
        size: L.size,
        system: L.system.trim(),
        slope: 0,
        vertices: path,
        params: { ...(L.type.circuit && L.circuit.trim() ? { Circuito: L.circuit.trim() } : {}), Prumada: `${R.from} → ${R.to}` },
        install: { ...L.install },
      };
      store.addRuns([run]);
      setStatus(`Prumada ${run.tag} criada: ${R.from} → ${R.to}, ${formatNumber(runLength(run), 2)} m.`);
    },
    [store],
  );

  /** Caminhos do traçado automático para os pontos selecionados. */
  const autoRoutes = useCallback((): { vertices: Vec3[]; mode?: InstallMode }[] => {
    const L = live.current;
    if (!L.destination || !selectedPoints.length) return [];
    const floorY = floorAt(L.destination.point[1]);
    const elevation = conduitY(L.destination.point[0], L.destination.point[2], floorY) ?? floorY + L.workElevation;
    // Eletrodutos: pontos vizinhos na mesma parede e altura ligados pela lateral das caixas.
    if (isConduitType(L.type))
      return routePoints(selectedPoints, L.destination.point, elevation, routeMode, L.destination.snap === "ponto" ? wallNormalAt(L.destination.point) : null, L.at45 && !L.type.flexible).map((r) =>
        r.mode ? r : { ...r, vertices: fitToBoxes(r.vertices, store.points) },
      );
    return autoRoute(selectedPoints.map(pointAnchor), L.destination.point, elevation, routeMode).map((vertices) => ({ vertices }));
  }, [selectedPoints, floorAt, routeMode, conduitY, wallNormalAt, store.points, at45]);
  const autoPaths = useCallback(() => autoRoutes().map((r) => r.vertices), [autoRoutes]);

  const generateAuto = () => {
    const L = live.current;
    const routes = autoRoutes();
    if (!routes.length) return;
    let all = [...store.runs];
    const created: Run[] = [];
    for (const { vertices: path, mode: linkMode } of routes) {
      const run: Run = {
        id: newRunId(),
        guid: newGuid(),
        typeId: L.type.id,
        tag: nextRunTag(all, tagPrefixFor(L.system, L.type.tagPrefix)),
        size: L.size,
        system: L.system.trim(),
        slope: L.slope,
        vertices: L.slope ? applySlope(path, L.slope) : path,
        params: L.type.circuit && L.circuit.trim() ? { Circuito: L.circuit.trim() } : {},
        install: linkMode ? { ...L.install, mode: linkMode } : { ...L.install, ...(L.install.mode === "livre" ? { height: L.workElevation } : {}) },
      };
      all = [...all, run];
      created.push(run);
    }
    store.addRuns(created);
    setStatus(`${created.length} trecho(s) gerado(s), ${formatNumber(created.reduce((s, r) => s + runLength(r), 0), 2)} m no total.`);
  };

  // ---- Modo de edição no visualizador ------------------------------------------------
  const armed = (mode === "desenhar" && drawing) || (mode === "ligar" && pickingDestination) || boxPick != null;

  useEffect(() => {
    if (!armed) {
      viewer.setPlacementHandler(null);
      return;
    }
    const segPreview = (path: Vec3[], ok = true): PreviewItem[] => {
      const L = live.current;
      const w = L.size.width / 1000;
      const h = L.size.height / 1000;
      const out: PreviewItem[] = [];
      for (let i = 0; i < path.length - 1; i++) {
        out.push({ kind: "segmento", profile: L.type.profile, width: w, height: h, start: path[i], end: path[i + 1], ok });
      }
      for (const v of path) out.push({ kind: "no", profile: L.type.profile, width: w, height: h, position: v, ok });
      return out;
    };

    const boxRun = () => (boxPickRef.current == null ? null : store.runs.find((r) => r.id === boxPickRef.current) ?? null);
    const boxPreview = (point: Vec3, ok: boolean): PreviewItem[] => [{ kind: "no", profile: "retangular", width: 0.12, height: 0.12, position: point, ok }];
    // Clique sobre o eletroduto ou perto dele na planta (até 50 cm): vale mesmo com ele oculto na
    // vista (ex.: eletroduto na laje visto na planta de piso).
    const boxSpot = (hit: SurfaceHit | null, ctx: PointerContext) => {
      const r = boxRun();
      if (!r) return null;
      const onRun = ctx.objectId != null && runIdOfElement(ctx.objectId) === r.id;
      const p = onRun ? (ctx.cursor ?? ctx.objectPoint) : (ctx.cursor ?? hit?.point ?? null);
      if (!p) return null;
      const flat = { vertices: r.vertices.map((v) => [v[0], 0, v[2]] as Vec3) };
      const q = pointAlongRun(flat, distanceAlongRun(flat, [p[0], 0, p[2]])).point;
      if (!onRun && Math.hypot(q[0] - p[0], q[2] - p[2]) > 0.5) return null;
      return { run: r, ...boxSpotOn(flat, [p[0], 0, p[2]], r) };
    };

    viewer.setPlacementHandler({
      surface: () => "teto",
      hover(hit, ctx) {
        const r = boxRun();
        if (r) {
          const spot = boxSpot(hit, ctx);
          const sug = pendingBoxes.find((x) => x.runId === r.id);
          if (spot) {
            setStatus(`Caixa de passagem em ${r.tag} a ${formatNumber(spot.d, 2)} m do início · clique para confirmar · Esc = depois`);
            return boxPreview(spot.point, true);
          }
          setStatus(`${r.tag} passou do limite (${sug ? BOX_REASON_LABEL[sug.reason] : "curvas/comprimento"}): clique sobre ele onde ficará a caixa de passagem · ponto vermelho = limite pela regra · Esc = depois`);
          return sug ? boxPreview(sug.position, false) : [];
        }
        const L = live.current;
        if (L.mode === "ligar") {
          if (L.pickingDestination) {
            const obj = objectCandidate(ctx);
            setStatus(obj ? `Destino: ${obj.label} — clique para escolher` : "Clique em um ponto locado (ex.: quadro) ou em um trecho existente");
            return obj ? segPreview([obj.point]) : [];
          }
          return [];
        }
        if (L.riser) {
          const r = riserPath(hit, ctx);
          setStatus(r ? `Prumada ${L.riser.from} → ${L.riser.to} em ${r.label} · ${formatNumber(Math.abs(r.path[1][1] - r.path[0][1]), 2)} m · clique para criar` : "Prumada: clique no local (ponto, trecho, parede ou piso); escolha os pavimentos no painel");
          return r ? segPreview(r.path) : [];
        }
        const c = nextCandidate(hit, ctx);
        const last = L.draft[L.draft.length - 1];
        if (!c) {
          setStatus(last ? "Mova o cursor sobre o plano de trabalho" : "Clique em um ponto locado, trecho ou superfície para começar");
          return segPreview(L.draft);
        }
        if (!last) {
          const start = startAt(c);
          if (boxPointAt(c.point)) {
            setStatus(`Início em ${c.label} · na altura da caixa (${formatNumber(c.point[1] - floorAt(c.point[1]), 2)} m), entrando pela lateral · clique para começar`);
            return segPreview(start);
          }
          setStatus(`Início em ${c.label}${start.length > 1 ? ` · ${start[1][1] > c.point[1] ? "sobe" : "desce"} até a cota ${INSTALL_LABEL[L.install.mode]}` : ""} · clique para começar`);
          return segPreview(start);
        }
        if (L.arc && !ctx.shift) {
          const target = c.snap === "ponto" || c.snap === "trecho";
          const pt: Vec3 = [c.point[0], last[1], c.point[2]];
          if (!L.arcMid) {
            setStatus("Arco: clique um ponto por onde o arco passa · A = desligar o arco");
            return segPreview([...L.draft, pt]);
          }
          const path = arcPath(last, L.arcMid, c);
          const total = runLength({ vertices: [...L.draft, ...path.slice(1)] } as Run);
          setStatus(`Arco: ${target ? `até ${c.label} e finalizar` : "clique o ponto final"} · arco ${formatNumber(runLength({ vertices: path } as Run), 2)} m · total ${formatNumber(total, 2)} m · Backspace = refazer o ponto do arco`);
          return segPreview([...L.draft, ...path.slice(1)]);
        }
        const link = wallLink(L.draft, c);
        if (link) {
          const how =
            link.mode === "piso" || link.mode === "laje"
              ? `descendo/subindo na parede e ${link.mode === "piso" ? "pelo piso" : "pela laje do teto"}`
              : link.vertices.length === 4
              ? L.wallDetour === "cima"
                ? "por cima da caixa no caminho"
                : L.wallDetour === "baixo"
                  ? "por baixo da caixa no caminho"
                  : "pelo fundo das caixas, desviando da caixa no caminho"
              : link.vertices.length === 3
                ? L.wallPath === "vertical"
                  ? "pela parede, saindo por cima/baixo da caixa"
                  : "pela parede, saindo pela lateral da caixa"
                : "pela parede, na mesma altura";
          setStatus(`Ligar a ${c.label} ${how} (${INSTALL_LABEL[link.mode]}) · ${formatNumber(runLength({ vertices: link.vertices } as Run), 2)} m · clique para finalizar`);
          return segPreview(link.vertices);
        }
        const tail = c.snap === "ponto" || c.snap === "trecho" ? arriveAt(last, c.point, c.face, c.port) : [last, c.point];
        const legLength = runLength({ vertices: tail } as Run);
        const totalLength = runLength({ vertices: [...L.draft, ...tail.slice(1)] } as Run);
        setStatus(
          `${c.snap === "ponto" || c.snap === "trecho" ? `Ligar a ${c.label} e finalizar` : c.label} · trecho ${formatNumber(legLength, 2)} m · total ${formatNumber(totalLength, 2)} m · Shift = vertical · Enter/duplo clique finaliza`,
        );
        const shown = c.snap === "ponto" ? fitToBoxes([...L.draft, ...tail.slice(1)], store.points) : [...L.draft, ...tail.slice(1)];
        if (c.snap === "ponto" && boxPointAt(c.point) && Math.abs(c.point[1] - last[1]) > 0.005)
          setStatus(`Ligar a ${c.label} pela lateral, na altura da caixa (${formatNumber(c.point[1] - floorAt(c.point[1]), 2)} m) · trecho ${formatNumber(legLength, 2)} m · clique para finalizar`);
        if (c.guide) {
          const g = c.guide.from;
          return [...segPreview(shown), { kind: "guia", start: [g[0], c.point[1], g[2]], end: c.point, ok: true }];
        }
        return segPreview(shown);
      },
      click(hit, ctx) {
        if (boxRun()) {
          const spot = boxSpot(hit, ctx);
          if (spot) addBoxAt(spot.run, spot.d);
          return;
        }
        const L = live.current;
        if (L.mode === "ligar") {
          if (!L.pickingDestination) return;
          const obj = objectCandidate(ctx);
          if (obj) {
            setDestination(obj);
            setPickingDestination(false);
          }
          return;
        }
        if (L.riser) {
          const r = riserPath(hit, ctx);
          if (r) finishRiser(r.path);
          return;
        }
        const c = nextCandidate(hit, ctx);
        if (!c) return;
        const last = L.draft[L.draft.length - 1];
        if (!last) {
          // Começando num ponto de iluminação (luminária, caixa do teto): entreforro por padrão.
          const sp = c.snap === "ponto" ? store.points.find((q) => distance(pointAnchor(q), c.point) < 1e-4) : undefined;
          if (sp && isLightingPoint(sp)) lightingDefault();
          startFace.current = c.face ? { point: c.point, n: c.face } : c.port ? { point: c.point, n: c.port.n } : null;
          setDraft(startAt(c));
          return;
        }
        if (L.arc && !ctx.shift) {
          const pt: Vec3 = [c.point[0], last[1], c.point[2]];
          if (!L.arcMid) {
            if (distance(last, pt) > 0.001) setArcMid(pt);
            return;
          }
          if (distance(L.arcMid, pt) < 0.001) return;
          const path = [...L.draft, ...arcPath(last, L.arcMid, c).slice(1)];
          if (c.snap === "ponto" || c.snap === "trecho") finishRun(path);
          else setDraft(path);
          return;
        }
        const link = wallLink(L.draft, c);
        if (link) {
          finishRun(link.vertices, link.mode);
          return;
        }
        if (c.snap === "ponto" || c.snap === "trecho") {
          finishRun([...L.draft, ...arriveAt(last, c.point, c.face, c.port).slice(1)]);
          return;
        }
        if (distance(last, c.point) > 0.001) setDraft([...L.draft, c.point]);
      },
      doubleClick() {
        const L = live.current;
        if (L.mode === "desenhar" && L.draft.length >= 2) finishRun(L.draft);
      },
      stacked(ctx) {
        if (live.current.riser || ctx.objectId == null) return [];
        const ref = objectCandidate(ctx)?.point ?? ctx.objectPoint;
        if (!ref) return [];
        const floor = floorAt(ref[1]);
        const near = (q: Vec3) => Math.hypot(q[0] - ref[0], q[2] - ref[2]) < 0.06 && floorAt(q[1]) === floor;
        const items: { id: number; label: string; point: Vec3 }[] = [];
        for (const p of store.points) {
          const a = pointAnchor(p);
          if (near(a)) items.push({ id: p.id, label: `${p.tag} — ${COMPONENT_BY_ID[p.componentId]?.label ?? p.componentId}`, point: a });
        }
        for (const b of autoBoxes) if (near(b.position)) items.push({ id: boxElementId(b.index), label: `${b.tag} — caixa de passagem`, point: b.position });
        // Só pergunta quando há alturas diferentes (caixas lado a lado na mesma altura não contam).
        const ys = items.map((i) => i.point[1]);
        if (items.length < 2 || Math.max(...ys) - Math.min(...ys) < 0.05) return [];
        return items
          .sort((a, b) => b.point[1] - a.point[1])
          .map((i) => ({ ...i, label: `${i.label}, h = ${formatNumber(i.point[1] - floor, 2)} m` }));
      },
    });
    return () => viewer.setPlacementHandler(null);
  }, [armed, viewer, nextCandidate, objectCandidate, finishRun, autoPaths, startAt, arriveAt, arcPath, wallLink, boxPointAt, floorAt, store.points, store.runs, lightingDefault, riserPath, finishRiser, autoBoxes, pendingBoxes, boxSpotOn, addBoxAt]);

  // Qualquer mudança de configuração atualiza a pré-visualização.
  useEffect(() => viewer.refreshPlacement());

  // Traçado automático proposto, exibido enquanto há destino e pontos selecionados.
  useEffect(() => {
    if (mode !== "ligar") {
      viewer.setStaticPreview([]);
      return;
    }
    const w = size.width / 1000;
    const h = size.height / 1000;
    viewer.setStaticPreview(
      autoPaths().flatMap((path) => [
        ...path.slice(0, -1).map((v, i): PreviewItem => ({ kind: "segmento", profile: type.profile, width: w, height: h, start: v, end: path[i + 1], ok: true })),
        ...path.map((v): PreviewItem => ({ kind: "no", profile: type.profile, width: w, height: h, position: v, ok: true })),
      ]),
    );
  }, [viewer, mode, autoPaths, size, type, destination, workElevation]);
  useEffect(() => () => viewer.setStaticPreview([]), [viewer]);

  const goToWorkElevation = useCallback(() => {
    const last = live.current.draft[live.current.draft.length - 1];
    if (!last) return;
    const y = conduitY(last[0], last[2], floorAt(last[1] - 0.1)) ?? floorAt(last[1]) + live.current.workElevation;
    setDraft([...live.current.draft, [last[0], y, last[2]]]);
  }, [floorAt, conduitY]);

  const files = useProjectFiles(store, model, fileName, () => onSelect([]));

  // ---- Teclado ------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const L = live.current;
      if (e.key === "Escape" && boxPickRef.current != null) {
        setBoxPick(null);
        return;
      }
      if (e.key === "Escape") {
        // Esc encerra: o trecho em andamento (2+ vértices) é gravado; o app volta a Selecionar.
        if (L.draft.length >= 2) finishRun(L.draft);
        else if (L.draft.length) setDraft([]);
        else if (L.pickingDestination) setPickingDestination(false);
        else setDrawing(false);
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        files.save();
        return;
      }
      if (isTyping(e.target)) return;
      if (e.key === "Enter" && L.draft.length >= 2) finishRun(L.draft);
      else if (e.key === "Backspace" && L.arcMid) setArcMid(null);
      else if (e.key === "Backspace" && L.draft.length) setDraft(L.draft.slice(0, -1));
      else if (e.key.toLowerCase() === "a" && !mod && L.type.flexible && isConduitType(L.type)) {
        e.preventDefault(); // a letra é do traçado, não um atalho
        setArc((v) => !v);
      }
      else if (e.key.toLowerCase() === "e" && !mod && L.draft.length) goToWorkElevation();
      // Ctrl+Z / Ctrl+Y e Delete são tratados no app inteiro (App.tsx).
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, files, finishRun, goToWorkElevation, selectedRunIds, onSelect]);

  // ---- Resumo -------------------------------------------------------------------------
  const summary = useMemo(() => {
    const fittings = runFittings(store.runs);
    const groups = new Map<string, { type: RunType; size: string; runs: Run[]; length: number; curvas: number; tes: number }>();
    for (const r of store.runs) {
      const key = `${r.typeId}|${r.size.label}`;
      const g = groups.get(key) ?? { type: RUN_TYPE_BY_ID[r.typeId], size: r.size.label, runs: [], length: 0, curvas: 0, tes: 0 };
      g.runs.push(r);
      g.length += runLength(r);
      groups.set(key, g);
    }
    for (const f of fittings) {
      const g = groups.get(`${f.typeId}|${f.size.label}`);
      if (g && !f.secondary && (f.kind === "curva" || f.kind === "te")) g[f.kind === "curva" ? "curvas" : "tes"] += 1;
    }
    return [...groups.values()];
  }, [store.runs]);

  const boxes = useMemo(() => pullBoxes(store.runs, store.points, undefined, store.installSettings), [store.runs, store.points, store.installSettings]);
  /** Muda a instalação dos eletrodutos selecionados e os leva para a nova cota. */
  const reinstall = (runs: Run[], patch: Partial<ConduitInstall>) => {
    const changes = new Map(
      runs.map((r) => {
        const inst = { ...(r.install ?? defaultInstallFor(RUN_TYPE_BY_ID[r.typeId])), ...patch };
        const floorY = floorAt(runFloorProbeY(r));
        const mid = r.vertices[Math.floor(r.vertices.length / 2)];
        const moved = applyInstall(r, inst, { floorY, slabUnderside: slabAt(mid[0], mid[2], floorY), settings, points: store.points, floorSlab: floorSlabAt(mid[0], mid[2], floorY) });
        // Mudou a forma: o material do eletroduto segue a regra (PVC, aço eletrolítico/a fogo, corrugado, PEAD).
        const t = RUN_TYPE_BY_ID[r.typeId];
        const auto = patch.mode && t && isConduitType(t) && t.discipline === "eletrica" ? conduitTypeFor(inst.mode, !!inst.external) : null;
        if (!auto || auto === r.typeId) return [r.id, moved];
        return [r.id, { ...moved, typeId: auto, size: nearestSize(RUN_TYPE_BY_ID[auto], r.size.width) }];
      }),
    );
    store.updateRuns([...changes.keys()], (r) => changes.get(r.id)!);
  };
  /** Ajuste do arranjo de uma caixa: grava em todos os eletrodutos que passam por ela. */
  const setBoxInstall = (runIds: number[], patch: Partial<ConduitInstall>) =>
    store.updateRuns(runIds, (r) => ({ install: { ...(r.install ?? DEFAULT_INSTALL), ...patch } }), `box:${Object.keys(patch).join(",")}`);

  const runElementIds = (runs: Run[]) => runs.flatMap((r) => runSegments(r).map((s) => segmentElementId(r.id, s.index)));

  return (
    <div className="panel-body locacao">
      <div className="panel-head">
        <h2>Traçado</h2>
        <div className="btn-row">
          <button className="btn" onClick={store.undo} disabled={!store.canUndo} title="Desfazer (Ctrl+Z)">
            ↶
          </button>
          <button className="btn" onClick={store.redo} disabled={!store.canRedo} title="Refazer (Ctrl+Y)">
            ↷
          </button>
        </div>
      </div>

      {selectedRuns.length > 0 && (
        <RunEditor runs={selectedRuns} store={store} systems={systems} onDelete={() => (store.removeRuns(selectedRunIds), onSelect([]))} onReinstall={reinstall} />
      )}

      <section className="card">
        {/* Altura da rede: em destaque, antes de desenhar. */}
        <label className="height-field">
          <span>Altura da rede (m, acima do piso) · {modeLabel(type, install.mode)}</span>
          <HeightInput value={newHeight} placeholder={isWallMode(install.mode) ? "acompanha as conexões" : ""} onCommit={setHeight} />
          <small className="muted">
            {install.mode === "laje-aparente"
              ? `Face superior a ${ceilingClearance(type, settings)} mm da laje. Mudando a altura, a nova distância vale para as próximas redes.`
              : install.mode === "livre"
                ? "Altura livre, informada por você."
                : isWallMode(install.mode)
                  ? "Na parede, o traçado acompanha as conexões (caixas pelo centro)."
                  : "Pela forma de instalação. Digitando outra altura, a rede passa a ter altura livre."}
          </small>
        </label>
        <div className="form-grid">
          <label>
            Tipo
            <select value={typeId} onChange={(e) => chooseType(e.target.value)}>
              {GROUPS.filter((g) => RUN_TYPES.some((t) => t.group === g && (!typeIds || typeIds.includes(t.id)))).map((g) => (
                <optgroup key={g} label={g}>
                  {RUN_TYPES.filter((t) => t.group === g && (!typeIds || typeIds.includes(t.id))).map((t) => (
                    <option key={t.id} value={t.id} disabled={isConduitType(t) && !typeAllowed(t, install.mode)}>
                      {t.label}
                      {isConduitType(t) && !typeAllowed(t, install.mode) ? " (só embutido)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            Bitola
            <select value={size.label} onChange={(e) => chooseSize(e.target.value)}>
              {type.sizes.map((s) => (
                <option key={s.label} value={s.label}>
                  {s.label}
                  {type.profile === "circular" && !s.label.startsWith("Ø") ? ` (Ø${s.width} mm)` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sistema
            <input list="systems-list-run" value={system} onChange={(e) => setSystem(e.target.value)} />
          </label>
          {type.circuit && (
            <label>
              Circuito
              <input value={circuit} onChange={(e) => setCircuit(e.target.value)} placeholder="ex.: C3" />
            </label>
          )}
          {!conduit && (
            <label>
              Declividade (%)
              <input type="number" step={0.5} min={0} value={slope} onChange={(e) => setSlope(Math.max(0, Number(e.target.value)))} />
            </label>
          )}
        </div>
        <datalist id="systems-list-run">
          {systemOptions(type.discipline, systems).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <InstallChooser type={type} install={install} onChange={chooseInstall} settings={settings} onConfigure={onConfigureInstalls} riser={riser} onRiser={(r) => (setRiser(r), setDraft([]))} storeys={model.storeyLevels} storey={storey} />
        <div className="muted small">
          <span className="swatch" style={{ background: DISCIPLINE_BY_ID[type.discipline].color }} /> {type.material}
          {conduit && (type.flexible ? " · flexível: curvatura livre, curva de 90° só na subida/descida" : " · rígido: curvas de 45° e 90°")}
          {type.slopeFor && ` · declividade padrão ${formatNumber(type.slopeFor(size), 1)}% (no sentido do desenho)`}
        </div>

        <div className="segmented">
          <button className={mode === "desenhar" ? "on" : ""} onClick={() => (setMode("desenhar"), setPickingDestination(false))}>
            Desenhar
          </button>
          <button className={mode === "ligar" ? "on" : ""} onClick={() => (setMode("ligar"), setDrawing(false), setDraft([]))}>
            Ligar pontos
          </button>
        </div>

        {mode === "desenhar" ? (
          <div className="mode-body">
            {conduit && !type.flexible && (
              <label className="check-row">
                <input type="checkbox" checked={ortho} onChange={(e) => setOrtho(e.target.checked)} /> Só curvas de 90° (desmarcado: 90°, e 45° com o cursor a até 15° da
                diagonal; o ORTO/F8 também força 90°)
              </label>
            )}
            {type.segmentPredefined === "BUSBARSEGMENT" && <p className="muted small">Barramento blindado: só cotovelos de 90° (direções em X e Y).</p>}
            {!conduit && type.segmentPredefined !== "BUSBARSEGMENT" && (
              <div className="field">
                <span className="muted small">Direções ao desenhar</span>
                <div className="segmented" title="45°: com o cursor a até 15° da diagonal (45°, 135°, 225°, 315°), o trecho segue inclinado; fora disso, em X ou Y">
                  <button className={!ortho ? "on" : ""} onClick={() => setOrtho(false)}>
                    Livre
                  </button>
                  <button className={ortho && !diag45 ? "on" : ""} onClick={() => (setOrtho(true), setDiag45(false))}>
                    90°
                  </button>
                  <button className={ortho && diag45 ? "on" : ""} onClick={() => (setOrtho(true), setDiag45(true))}>
                    90° e 45°
                  </button>
                </div>
              </div>
            )}
            <p className="muted small">
              Guia tracejada: ao passar na perpendicular de um ponto, caixa ou vértice existente, o trecho encaixa nele.
            </p>
            {conduit && !type.flexible && (
              <div className="field">
                <span className="muted small">Caminho automático até o ponto ou quadro</span>
                <div className="segmented" title="Como o eletroduto chega ao ponto clicado (e no Ligar pontos)">
                  <button className={!at45 ? "on" : ""} onClick={() => setAt45(false)}>
                    Curvas de 90°
                  </button>
                  <button className={at45 ? "on" : ""} onClick={() => setAt45(true)}>
                    Curvas de 45°
                  </button>
                </div>
              </div>
            )}
            {conduit && (
              <div className="field">
                <span className="muted small">Caixas na mesma parede em alturas diferentes</span>
                <div className="segmented" title="Caminho entre caixas de parede em alturas diferentes">
                  <button className={wallPath === "piso-teto" ? "on" : ""} onClick={() => setWallPath("piso-teto")} title="Só verticais na parede; o horizontal vai embutido no piso ou na laje do teto (o que for mais perto)">
                    Pelo piso/teto
                  </button>
                  <button className={wallPath === "lateral" ? "on" : ""} onClick={() => setWallPath("lateral")}>
                    Sai pela lateral
                  </button>
                  <button className={wallPath === "vertical" ? "on" : ""} onClick={() => setWallPath("vertical")}>
                    Sai por cima/baixo
                  </button>
                </div>
              </div>
            )}
            {conduit && (
              <div className="field">
                <span className="muted small">Caixa no caminho (mesma parede e altura)</span>
                <div className="segmented" title="Desvio de uma caixa entre duas caixas ligadas pela parede">
                  <button className={wallDetour === "fundo" ? "on" : ""} onClick={() => setWallDetour("fundo")}>
                    Por trás
                  </button>
                  <button className={wallDetour === "cima" ? "on" : ""} onClick={() => setWallDetour("cima")}>
                    Por cima
                  </button>
                  <button className={wallDetour === "baixo" ? "on" : ""} onClick={() => setWallDetour("baixo")}>
                    Por baixo
                  </button>
                </div>
              </div>
            )}
            {conduit && type.flexible && (
              <div className="segmented" title="A alterna entre reta e arco">
                <button className={!arc ? "on" : ""} onClick={() => setArc(false)}>
                  Reta
                </button>
                <button className={arc ? "on" : ""} onClick={() => setArc(true)}>
                  Arco (3 pontos)
                </button>
              </div>
            )}
            {arcOn && <p className="muted small">Arco: a partir do último vértice, clique um ponto por onde o arco passa e depois o ponto final. Tecla A alterna reta/arco.</p>}
            <div className="btn-row wrap">
              <button className={`btn ${drawing ? "" : "primary"}`} onClick={() => (setDrawing(!drawing), setDraft([]))}>
                {drawing ? "Parar de desenhar (Esc)" : "Desenhar trecho"}
              </button>
              {drawing && (
                <>
                  <button className="btn" onClick={goToWorkElevation} disabled={!draft.length} title="E">
                    ↕ Ir à elevação de trabalho
                  </button>
                  <button className="btn" onClick={() => setDraft(draft.slice(0, -1))} disabled={!draft.length} title="Backspace">
                    Desfazer vértice
                  </button>
                  <button className="btn" onClick={() => finishRun(draft)} disabled={draft.length < 2} title="Enter">
                    Finalizar
                  </button>
                </>
              )}
            </div>
            {conduit && (
              <p className="muted small">
                Saindo de um ponto locado (ex.: tomada a 30 cm), o eletroduto sobe ou desce pela parede até a cota {INSTALL_LABEL[install.mode]} e
                segue por ela; ao chegar em outro ponto, desce ou sobe até ele.
              </p>
            )}
            <p className="muted small">
              Comece num ponto locado, num trecho (gera tê) ou numa superfície. Os próximos cliques seguem no plano do último vértice; segure Shift
              para subir ou descer. Clicar num ponto ou trecho liga até ele e finaliza.
            </p>
          </div>
        ) : (
          <div className="mode-body">
            <div className="small">
              Origens: <b>{selectedPoints.length}</b> ponto(s) selecionado(s){" "}
              <span className="muted">(selecione na aba Locação, no modelo com Ctrl+clique ou na lista de pontos)</span>
            </div>
            <div className="btn-row wrap">
              <button className="btn" onClick={() => setPickingDestination(true)}>
                {destination ? `Destino: ${destination.label} (trocar)` : "Escolher destino no modelo"}
              </button>
              <select value={routeMode} onChange={(e) => setRouteMode(e.target.value as AutoRouteMode)}>
                <option value="cadeia">Em cadeia (ponto a ponto)</option>
                <option value="individual">Individual (cada ponto ao destino)</option>
              </select>
              <button className="btn primary" onClick={generateAuto} disabled={!destination || !selectedPoints.length}>
                Gerar traçado
              </button>
            </div>
            {conduit && !type.flexible && (
              <div className="field">
                <span className="muted small">Caminho automático até o ponto ou quadro</span>
                <div className="segmented" title="Como o eletroduto chega ao ponto clicado (e no Ligar pontos)">
                  <button className={!at45 ? "on" : ""} onClick={() => setAt45(false)}>
                    Curvas de 90°
                  </button>
                  <button className={at45 ? "on" : ""} onClick={() => setAt45(true)}>
                    Curvas de 45°
                  </button>
                </div>
              </div>
            )}
            <p className="muted small">
              Os trechos sobem de cada ponto até a elevação de trabalho, seguem em X e depois em Y do projeto e descem até o destino. Confira as
              interferências depois.
            </p>
          </div>
        )}
      </section>

      {status && (drawing || mode === "ligar" || boxPick != null) && <div className="status place-status">{status}</div>}

      {refnetAsk && (
        <section>
          <div className="section-title">Orientação do refnet</div>
          <p className="muted small">
            {refnetAsk.tag} deriva de {refnetAsk.hostTag}. De onde chega a rede principal na junta refnet?
          </p>
          <div className="btn-row wrap">
            {(refnetAsk.vertical ? REFNET_ENTRADA_VERTICAL : REFNET_ENTRADA_HORIZONTAL).map((e: RefnetEntrada) => (
              <button
                key={e}
                className="btn"
                onClick={() => {
                  store.updateRuns([refnetAsk.runId], (r) => ({ params: { ...r.params, [FRIGO_PARAM.entrada]: e } }));
                  setStatus(`Refnet de ${refnetAsk.tag}: ${REFNET_ENTRADA_LABEL[e].toLowerCase()}.`);
                  setRefnetAsk(null);
                }}
              >
                {REFNET_ENTRADA_LABEL[e]}
              </button>
            ))}
          </div>
        </section>
      )}

      {pendingBoxes.length > 0 && (
        <section>
          <div className="section-title">Caixas de passagem a indicar ({pendingBoxes.length})</div>
          <p className="muted small">
            Estes eletrodutos passaram do limite (15 m sem curva, 12 m com 1 curva, 9 m com 2, no máximo 2 curvas entre caixas). Indique no eletroduto
            onde fica a caixa; a contagem recomeça nela.
          </p>
          <table className="grid-table">
            <tbody>
              {pendingBoxes.map((p) => {
                const r = store.runs.find((x) => x.id === p.runId);
                return (
                  <tr key={p.runId}>
                    <td>
                      <b>{p.tag}</b>
                      <div className="muted small">{BOX_REASON_LABEL[p.reason]}</div>
                    </td>
                    <td>
                      <button className={boxPick === p.runId ? "active" : ""} onClick={() => setBoxPick(boxPick === p.runId ? null : p.runId)}>
                        Indicar local
                      </button>
                      {r && (
                        <button title="Coloca a caixa onde a regra indica (no limite)" onClick={() => addBoxAt(r, distanceAlongRun(r, p.position))}>
                          Usar sugerido
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <div className="section-title">Trechos ({store.runs.length})</div>
        {summary.length === 0 ? (
          <p className="muted small">Nenhum trecho ainda.</p>
        ) : (
          <table className="grid-table">
            <thead>
              <tr>
                <th>Tipo / bitola</th>
                <th className="num">Compr.</th>
                <th className="num">Curvas</th>
                <th className="num">Tês</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((g) => (
                <tr key={`${g.type.id}|${g.size}`} className="clickable" onClick={() => onSelect(runElementIds(g.runs), true)} title="Selecionar no modelo">
                  <td>
                    <span className="swatch" style={{ background: DISCIPLINE_BY_ID[g.type.discipline].color }} /> {g.type.label} {g.size}
                    <div className="muted small">{g.runs.map((r) => r.tag).join(", ")}</div>
                  </td>
                  <td className="num">{formatNumber(g.length, 2)} m</td>
                  <td className="num">{g.curvas}</td>
                  <td className="num">{g.tes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {boxes.length > 0 && (
        <section>
          <div className="section-title">Caixas de passagem ({boxes.length})</div>
          <p className="muted small">
            Derivações e pontas livres levam caixa; nos trechos acima do limite de curvas/comprimento, a caixa fica no local indicado pelo usuário.
            Eletrodutos flexíveis não entram no cálculo.
          </p>
          <table className="grid-table boxes">
            <thead>
              <tr>
                <th>Caixa</th>
                <th>Tipo e medidas</th>
                <th>Arranjo</th>
              </tr>
            </thead>
            <tbody>
              {boxes.map((b) => {
                const tubes = store.runs.filter((r) => b.runIds.includes(r.id));
                return (
                  <tr key={b.tag} className="clickable" onClick={() => onSelect([boxElementId(b.index)], true)} title={b.reasons.map((r) => BOX_REASON_LABEL[r]).join(", ")}>
                    <td>
                      <b>{b.tag}</b>
                      <div className="muted small">{tubes.map((r) => `${r.tag} ${r.size.label}`).join(", ")}</div>
                    </td>
                    <td>
                      {b.spec.count > 1 ? `${b.spec.count}× ` : ""}
                      {b.spec.label}
                      <div className="muted small">
                        {boxSizeLabel(b)} · mín. {Math.round(b.spec.required[0])}×{Math.round(b.spec.required[1])} mm
                      </div>
                      {b.spec.warning && <div className="warn-text small">{b.spec.warning}</div>}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {b.spec.kind === "alvenaria" ? (
                        <span className="matrix">
                          <input
                            type="number"
                            min={1}
                            title="Tubos na horizontal"
                            value={b.install.matrix?.cols ?? b.runIds.length}
                            onChange={(e) => setBoxInstall(b.runIds, { matrix: { cols: Math.max(1, Number(e.target.value)), rows: b.install.matrix?.rows ?? 1 } })}
                          />
                          ×
                          <input
                            type="number"
                            min={1}
                            title="Tubos na vertical"
                            value={b.install.matrix?.rows ?? 1}
                            onChange={(e) => setBoxInstall(b.runIds, { matrix: { cols: b.install.matrix?.cols ?? b.runIds.length, rows: Math.max(1, Number(e.target.value)) } })}
                          />
                        </span>
                      ) : b.runIds.length > 1 && b.spec.kind !== "condulete" ? (
                        <select value={b.install.layout ?? "horizontal"} onChange={(e) => setBoxInstall(b.runIds, { layout: e.target.value as "horizontal" | "vertical" })}>
                          <option value="horizontal">horizontal</option>
                          <option value="vertical">vertical</option>
                        </select>
                      ) : (
                        <span className="muted small">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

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
      {scheme && storey && (
        <LevelScheme
          scheme={scheme}
          storey={storey}
          marks={[
            ...(newHeight != null ? [{ y: scheme.floor + newHeight, label: "nova rede" }] : []),
            ...selectedRuns
              .slice(0, 3)
              .map((r) => ({ y: runLevel(r), label: r.tag, color: "#0e7490" }))
              .filter((m): m is { y: number; label: string; color: string } => m.y != null),
          ]}
        />
      )}
      <p className="muted small">
        Atalhos: Enter finaliza · Backspace desfaz vértice · E vai à elevação de trabalho · Shift = vertical · Esc cancela · Delete exclui
        trechos selecionados.
      </p>
    </div>
  );
}

function RunEditor({
  runs,
  store,
  systems,
  onDelete,
  onReinstall,
}: {
  runs: Run[];
  store: PointsStore;
  systems: string[];
  onDelete: () => void;
  onReinstall: (runs: Run[], patch: Partial<ConduitInstall>) => void;
}) {
  const conduits = runs.every(isConduitRun);
  const modeOf = (r: Run) => r.install?.mode ?? "laje";
  const commonMode = runs.every((r) => modeOf(r) === modeOf(runs[0])) ? modeOf(runs[0]) : "";
  const ids = runs.map((r) => r.id);
  const single = runs.length === 1 ? runs[0] : null;
  const sameType = runs.every((r) => r.typeId === runs[0].typeId);
  const t = RUN_TYPE_BY_ID[runs[0].typeId];
  const commonSize = runs.every((r) => r.size.label === runs[0].size.label) ? runs[0].size.label : "";
  const commonSystem = runs.every((r) => r.system === runs[0].system) ? runs[0].system : "";
  const total = runs.reduce((s, r) => s + runLength(r), 0);
  const circuits = runs.every((r) => RUN_TYPE_BY_ID[r.typeId].circuit);
  const commonCircuit = runs.every((r) => r.params.Circuito === runs[0].params.Circuito) ? String(runs[0].params.Circuito ?? "") : "";

  return (
    <section className="card editor">
      <h3>{single ? `${single.tag} — ${t.label}` : `${runs.length} trechos selecionados`}</h3>
      <div className="muted small">
        Comprimento: {formatNumber(total, 2)} m{single?.slope ? ` · declividade ${formatNumber(single.slope, 1)}%` : ""}
      </div>
      <div className="form-grid">
        {conduits && (
          <label>
            Instalação
            <select value={commonMode} onChange={(e) => e.target.value && onReinstall(runs, { mode: e.target.value as InstallMode })}>
              {!commonMode && <option value="">(várias)</option>}
              {INSTALL_MODES.map((m) => (
                <option key={m} value={m}>
                  {INSTALL_LABEL[m].charAt(0).toUpperCase() + INSTALL_LABEL[m].slice(1)}
                </option>
              ))}
            </select>
          </label>
        )}
        {single && (
          <label>
            Etiqueta
            <input value={single.tag} onChange={(e) => store.updateRuns(ids, () => ({ tag: e.target.value }), "tag")} />
          </label>
        )}
        {sameType && (
          <label>
            Bitola
            <select
              value={commonSize}
              onChange={(e) => {
                const s = t.sizes.find((x) => x.label === e.target.value);
                if (s) store.updateRuns(ids, () => ({ size: s }));
              }}
            >
              {!commonSize && <option value="">(várias)</option>}
              {t.sizes.map((s) => (
                <option key={s.label} value={s.label}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Sistema
          <input list="systems-list-run-edit" value={commonSystem} placeholder={commonSystem ? "" : "(vários)"} onChange={(e) => {
                const tags = retagForSystem(runs, store.runs, e.target.value);
                store.updateRuns(ids, (r) => ({ system: e.target.value, ...(tags.has(r.id) ? { tag: tags.get(r.id)! } : {}) }), "system");
              }} />
        </label>
        {circuits && (
          <label>
            Circuito
            <input
              value={commonCircuit}
              placeholder={commonCircuit || single ? "" : "(vários)"}
              onChange={(e) => store.updateRuns(ids, (r) => ({ params: { ...r.params, Circuito: e.target.value } }), "circuito")}
            />
          </label>
        )}
      </div>
      <datalist id="systems-list-run-edit">
        {systemOptions(t.discipline, systems).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="btn-row wrap">
        <button className="btn danger" onClick={onDelete}>
          Excluir{runs.length > 1 ? ` (${runs.length})` : ""}
        </button>
      </div>
    </section>
  );
}

/** Campo de altura (m): grava ao sair do campo ou com Enter. */
function HeightInput({ value, placeholder, onCommit }: { value: number | null; placeholder?: string; onCommit: (v: number) => void }) {
  const text = value == null ? "" : (Math.round(value * 1000) / 1000).toString();
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const commit = () => {
    if (draft === text || draft.trim() === "") return setDraft(text);
    const v = Number(draft.replace(",", "."));
    if (Number.isFinite(v)) onCommit(v);
    else setDraft(text);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** Forma de instalação da rede (piso, parede, teto ou altura livre), com as medidas do empreendimento. */
/** Prumada: pavimentos de início e término e as cotas acima do piso de cada um (m). */
export interface Riser {
  from: string;
  to: string;
  offFrom: number;
  offTo: number;
}
const riserLevel = (levels: { name: string; level: number }[], name: string) => levels.find((l) => l.name === name)?.level ?? 0;

function RiserFields({ riser, onRiser, storeys, storey }: { riser: Riser | null; onRiser: (r: Riser | null) => void; storeys: { name: string; level: number }[]; storey?: string }) {
  const sorted = [...storeys].sort((a, b) => a.level - b.level);
  const start = () => {
    const i = Math.max(0, sorted.findIndex((s) => s.name === storey));
    const from = sorted[i]?.name ?? "";
    const to = sorted[Math.min(i + 1, sorted.length - 1)]?.name ?? from;
    onRiser({ from, to, offFrom: 0, offTo: 0 });
  };
  const num = (v: string) => (Number.isFinite(Number(v.replace(",", "."))) ? Number(v.replace(",", ".")) : 0);
  return (
    <>
      <div className="install-row">
        <span className="install-zone">Prumada</span>
        <div className="segmented small">
          <button className={riser ? "on" : ""} onClick={() => (riser ? onRiser(null) : start())} title="Trecho vertical entre pavimentos: escolha o início e o término e clique no local">
            Vertical entre pavimentos
          </button>
        </div>
      </div>
      {riser && (
        <div className="options">
          {(
            [
              ["Início", "from", "offFrom"],
              ["Término", "to", "offTo"],
            ] as const
          ).map(([label, k, ko]) => (
            <label key={k}>
              {label}:
              <select value={riser[k]} onChange={(e) => onRiser({ ...riser, [k]: e.target.value })}>
                {sorted.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input type="number" step="0.05" style={{ width: 64 }} value={riser[ko]} onChange={(e) => onRiser({ ...riser, [ko]: num(e.target.value) })} title="Cota acima do piso do pavimento (m)" /> m
            </label>
          ))}
          <div className="muted small">
            Cotas acima do piso de cada pavimento ({formatNumber(Math.abs(riserLevel(storeys, riser.to) + riser.offTo - riserLevel(storeys, riser.from) - riser.offFrom), 2)} m de prumada). Clique no local: ponto, trecho, parede (shaft) ou piso, na planta, no corte ou no 3D.
          </div>
        </div>
      )}
    </>
  );
}

function InstallChooser({
  type,
  install,
  onChange,
  settings,
  onConfigure,
  riser,
  onRiser,
  storeys,
  storey,
}: {
  type: RunType;
  install: ConduitInstall;
  onChange: (i: ConduitInstall) => void;
  settings: InstallSettings;
  onConfigure?: () => void;
  riser: Riser | null;
  onRiser: (r: Riser | null) => void;
  storeys: { name: string; level: number }[];
  storey?: string;
}) {
  const allowed = allowedModes(type);
  const groups: [string, InstallMode[]][] = (
    [
      ["Piso", ["piso", "canaleta", "laje"].filter((m) => m !== "laje" || !isConduitType(type))],
      ["Parede", ["alvenaria", "alvenaria-aparente"]],
      ["Teto", ["entreforro", "laje-aparente", ...(isConduitType(type) ? ["laje"] : [])]],
      ["Livre", ["livre"]],
    ] as [string, InstallMode[]][]
  )
    .map(([g, ms]): [string, InstallMode[]] => [g, ms.filter((m) => allowed.includes(m))])
    .filter(([, ms]) => ms.length);
  const short = (m: InstallMode) => {
    const l = modeLabel(type, m);
    return l.charAt(0).toUpperCase() + l.slice(1);
  };
  return (
    <div className="install-chooser">
      <div className="field-label">Instalação</div>
      {groups.map(([g, modes]) => (
        <div key={g} className="install-row">
          <span className="install-zone">{g}</span>
          <div className="segmented small">
            {modes.map((m) => (
              <button key={m} className={install.mode === m ? "on" : ""} onClick={() => onChange({ ...install, mode: m })}>
                {short(m)}
              </button>
            ))}
          </div>
        </div>
      ))}
      {storeys.length > 1 && <RiserFields riser={riser} onRiser={onRiser} storeys={storeys} storey={storey} />}
      {install.mode === "piso" && (
        <div className="options">
          <label>
            <input type="checkbox" checked={!!install.external} onChange={(e) => onChange({ ...install, external: e.target.checked })} /> Rede externa (fora da
            edificação; caixas em alvenaria). Detectada sozinha onde não há laje de piso.
          </label>
          {!install.external && (
            <label title='Caixa de piso interno: só 4×4" com eletroduto até 1"'>
              Acima de 1":
              <select value={install.floorLarge ?? "alvenaria"} onChange={(e) => onChange({ ...install, floorLarge: e.target.value as "alvenaria" | "parede" })}>
                <option value="alvenaria">caixa em alvenaria</option>
                <option value="parede">caixa na parede (camada única)</option>
              </select>
            </label>
          )}
          {(install.external || (install.floorLarge ?? "alvenaria") === "alvenaria") && (
            <label title="Caixas de piso em alvenaria (paredes de 10 cm)">
              Caixas em alvenaria:
              <select value={install.lid ?? "jardim"} onChange={(e) => onChange({ ...install, lid: e.target.value as "jardim" | "rua" })}>
                <option value="jardim">em jardim (tampa de concreto)</option>
                <option value="rua">em rua (tampão de ferro fundido Ø80 cm, acima de 60 cm)</option>
              </select>
            </label>
          )}
        </div>
      )}
      <div className="muted small">
        {modeSummary(type, install.mode, settings)}.{" "}
        {isConduitType(type) && (isApparentMode(install.mode) ? "Só eletroduto rígido (PVC ou aço)." : "PVC/PEAD flexível permitido.")}{" "}
        {(install.mode === "alvenaria" || install.mode === "alvenaria-aparente" || (install.mode === "canaleta" && settings.canaleta.local === "parede")) &&
          "Clique na face da parede: o traçado acompanha a parede."}{" "}
        {onConfigure && (
          <button className="link" onClick={onConfigure}>
            medidas do empreendimento…
          </button>
        )}
      </div>
    </div>
  );
}

/** Sistema inicial do tipo de trecho: o do catálogo do escritório (ex.: "AFG - …"), senão o do tipo. */
function defaultSystem(t: RunType): string {
  const code = defaultSystemCode(t.id, t.discipline);
  return code ? systemText(SYSTEM_BY_CODE[code]) : t.system;
}

/** Sugestões do campo Sistema: os do catálogo para a disciplina e os já usados no projeto. */
function systemOptions(discipline: Discipline, used: string[]): string[] {
  const cat = systemsFor(discipline).map(systemText);
  return [...cat, ...used.filter((x) => !cat.includes(x))];
}

/**
 * Trocar o sistema troca a etiqueta automática (sigla-número) pela da nova sigla; etiquetas
 * editadas à mão ficam como estão.
 */
function retagForSystem(sel: Run[], all: Run[], next: string): Map<number, string> {
  const out = new Map<number, string>();
  const pool = all.filter((r) => !sel.some((x) => x.id === r.id));
  for (const r of sel) {
    const t = RUN_TYPE_BY_ID[r.typeId];
    const oldPrefix = tagPrefixFor(r.system, t.tagPrefix);
    const newPrefix = tagPrefixFor(next, t.tagPrefix);
    if (oldPrefix === newPrefix || !new RegExp(`^${oldPrefix}-\\d+$`).test(r.tag)) {
      pool.push(r);
      continue;
    }
    const tag = nextRunTag(pool, newPrefix);
    out.set(r.id, tag);
    pool.push({ ...r, tag });
  }
  return out;
}
