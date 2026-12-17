// Cópias de unidade tipo na sessão.
//
// No arquivo (e no histórico de desfazer) uma unidade tipo guarda só os pontos e trechos da
// cópia de referência; as outras cópias são origem, giro e espelho. Para desenhar, selecionar e
// editar, o app trabalha com o projeto "expandido": cada cópia ganha pontos e trechos montados a
// partir da referência (ids e GlobalIds estáveis, derivados da cópia e do membro). Depois de cada
// alteração o projeto volta à forma guardada ("recolhido"):
//  - cópia movida, girada ou espelhada por inteiro: só a transformação dela muda;
//  - elemento alterado numa cópia: a alteração vai para a referência (todas as unidades mudam);
//  - cópia apagada por inteiro: a unidade sai; apagar só parte dela não vale (a unidade é igual
//    à referência; para ter uma unidade diferente, "Tornar diferente" no painel de grupos);
//  - referência apagada por inteiro: a próxima cópia passa a ser a referência.
// O circuito dos elementos das cópias fica vazio (o parâmetro "Circuito" continua, para o
// desenho): cargas e quadros contam a unidade pela referência.
import { COMPONENT_BY_ID } from "./library";
import {
  angleToLocal,
  angleToWorld,
  toLocal,
  toWorld,
  type GroupData,
  type GroupInstance,
  type ProjectPart,
} from "./groups";
import {
  newPointId,
  storeyForMounting,
  type PlacedPoint,
  type StoreyLevel,
} from "./points";
import { newRunId, type Run } from "./runs";
import type { Vec3 } from "./types";

// ---- Pavimentos (para o pavimento dos pontos das cópias) -----------------------------------

let levels: StoreyLevel[] = [];
/** Pavimentos do modelo aberto (o app chama ao abrir um modelo). */
export function setUnitLevels(l: StoreyLevel[]) {
  if (l === levels) return;
  levels = l;
  clones = new WeakMap();
  expanded = new WeakMap();
}

// ---- Ids e GlobalIds das cópias ------------------------------------------------------------

/** Faixas próprias: pontos −400.000…−899.999; trechos a partir de 5·10⁹. */
const POINT_BASE = 400_000;
const RUN_BASE = 5_000_000_000;
const ids = new Map<string, number>();
const virtualGuids = new Set<string>();
let nPoints = 0;
let nRuns = 0;

const GUID_CHARS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
/** GlobalId (22 caracteres) estável a partir de um texto (FNV-1a de 128 bits em 4 partes). */
function stableGuid(text: string): string {
  const h = [0x811c9dc5, 0x01000193, 0x050c5d1f, 0x6a09e667];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    for (let k = 0; k < 4; k++)
      h[k] = Math.imul(h[k] ^ (c + k * 31), 0x01000193 + k * 2) >>> 0;
  }
  let big = 0n;
  for (const x of h) big = (big << 32n) | BigInt(x >>> 0);
  let out = GUID_CHARS[Number(big & 3n)];
  big >>= 2n;
  for (let i = 0; i < 21; i++) {
    out += GUID_CHARS[Number(big & 63n)];
    big >>= 6n;
  }
  return out;
}

const keyOf = (copy: GroupInstance, srcGuid: string) => `${copy.id}|${srcGuid}`;
function idFor(kind: "p" | "r", key: string): number {
  const k = `${kind}|${key}`;
  let id = ids.get(k);
  if (id == null) {
    id = kind === "p" ? -(POINT_BASE + nPoints++) : RUN_BASE + nRuns++;
    ids.set(k, id);
  }
  return id;
}
function guidFor(key: string): string {
  const g = stableGuid(key);
  virtualGuids.add(g);
  return g;
}
/** GlobalId de elemento de cópia de unidade tipo montado nesta sessão. */
export const isVirtualGuid = (g: string) => virtualGuids.has(g);

// ---- Expandir ------------------------------------------------------------------------------

type Pose = Pick<GroupInstance, "origin" | "rotation" | "mirror">;
const poseKey = (p: Pose) =>
  `${p.origin.join(",")}|${p.rotation}|${p.mirror ? 1 : 0}`;
/** Cópias já montadas, por membro da referência (mesmo objeto → mesma cópia: os caches das malhas valem). */
let clones = new WeakMap<object, Map<string, PlacedPoint | Run>>();

function clonePoint(
  p: PlacedPoint,
  src: Pose,
  copy: GroupInstance,
): PlacedPoint {
  const ck = `${copy.id}|${poseKey(src)}|${poseKey(copy)}`;
  let m = clones.get(p);
  const hit = m?.get(ck);
  if (hit) return hit as PlacedPoint;
  const key = keyOf(copy, p.guid);
  const dy = copy.origin[1] - src.origin[1];
  const refLevel = p.refLevel + dy;
  const def = COMPONENT_BY_ID[p.componentId];
  const out: PlacedPoint = {
    ...p,
    id: idFor("p", key),
    guid: guidFor(key),
    position: toWorld(copy, toLocal(src, p.position)),
    rotation: angleToWorld(copy, angleToLocal(src, p.rotation)),
    refLevel,
    storey:
      (def && levels.length
        ? storeyForMounting(def.mounting, refLevel, levels)
        : null) ?? p.storey,
    circuit: null,
  };
  if (!m) clones.set(p, (m = new Map()));
  m.set(ck, out);
  return out;
}

function cloneRun(r: Run, src: Pose, copy: GroupInstance): Run {
  const ck = `${copy.id}|${poseKey(src)}|${poseKey(copy)}`;
  let m = clones.get(r);
  const hit = m?.get(ck);
  if (hit) return hit as Run;
  const key = keyOf(copy, r.guid);
  const out: Run = {
    ...r,
    id: idFor("r", key),
    guid: guidFor(key),
    vertices: r.vertices.map((v) => toWorld(copy, toLocal(src, v))),
    circuit: null,
  };
  if (!m) clones.set(r, (m = new Map()));
  m.set(ck, out);
  return out;
}

let expanded = new WeakMap<
  object,
  { runs: Run[]; groups: GroupData; x: ProjectPart }
>();

/** Projeto com as cópias de unidade tipo montadas (o mesmo objeto se não há unidade tipo). */
export function expandUnits<T extends ProjectPart>(part: T): T {
  if (!part.groups.types.some((t) => t.unit)) return part;
  const hit = expanded.get(part.points);
  if (hit && hit.runs === part.runs && hit.groups === part.groups)
    return { ...part, ...hit.x };
  const pts = new Map(part.points.map((p) => [p.guid, p]));
  const rs = new Map(part.runs.map((r) => [r.guid, r]));
  const points = [...part.points];
  const runs = [...part.runs];
  const instances = part.groups.instances.map((inst) => {
    const type = part.groups.types.find((t) => t.id === inst.typeId);
    if (!type?.unit || type.source === inst.id) return inst;
    const src = part.groups.instances.find((i) => i.id === type.source);
    if (!src) return inst;
    const members: string[] = [];
    for (const g of src.members) {
      const p = pts.get(g);
      if (p) {
        const c = clonePoint(p, src, inst);
        points.push(c);
        members.push(c.guid);
        continue;
      }
      const r = rs.get(g);
      if (r) {
        const c = cloneRun(r, src, inst);
        runs.push(c);
        members.push(c.guid);
      }
    }
    return { ...inst, members };
  });
  const x: ProjectPart = {
    points,
    runs,
    groups: { ...part.groups, instances },
  };
  expanded.set(part.points, { runs: part.runs, groups: part.groups, x });
  return { ...part, ...x };
}

// ---- Recolher ------------------------------------------------------------------------------

const near = (a: Vec3, b: Vec3) =>
  Math.abs(a[0] - b[0]) < 1e-6 &&
  Math.abs(a[1] - b[1]) < 1e-6 &&
  Math.abs(a[2] - b[2]) < 1e-6;

/**
 * Projeto expandido (depois de uma alteração) → forma guardada. `before`: o projeto expandido
 * antes da alteração (para saber o que mudou nas cópias).
 */
export function collapseUnits<T extends ProjectPart>(
  next: T,
  before: ProjectPart,
): T {
  const units = next.groups.types.filter((t) => t.unit);
  if (!units.length) return next;
  const prevPts = new Map(before.points.map((p) => [p.guid, p]));
  const prevRuns = new Map(before.runs.map((r) => [r.guid, r]));
  const prevInst = new Map(before.groups.instances.map((i) => [i.id, i]));
  let points = next.points;
  let runs = next.runs;
  const nPts = new Map(points.map((p) => [p.guid, p]));
  const nRs = new Map(runs.map((r) => [r.guid, r]));
  let types = next.groups.types;
  let instances = next.groups.instances;

  // Referência apagada por inteiro: a próxima cópia que ainda existe vira a referência
  // (os seus elementos passam a ser reais, com ids novos).
  for (const t of units) {
    const src = instances.find((i) => i.id === t.source);
    if (src && src.members.some((g) => nPts.has(g) || nRs.has(g))) continue;
    const heir = instances.find(
      (i) =>
        i.typeId === t.id &&
        i.id !== t.source &&
        i.members.some((g) => nPts.has(g) || nRs.has(g)),
    );
    if (!heir) continue;
    const own = new Set(heir.members);
    // Os circuitos eram os da referência (membro de mesmo índice).
    const prevSrc = before.groups.instances.find((i) => i.id === t.source);
    const prevHeir = prevInst.get(heir.id);
    const srcOf = new Map<string, string>();
    prevHeir?.members.forEach(
      (g, k) => prevSrc?.members[k] && srcOf.set(g, prevSrc.members[k]),
    );
    const circ = (g: string) => {
      const sg = srcOf.get(g);
      const o = sg ? (prevPts.get(sg) ?? prevRuns.get(sg)) : undefined;
      return o
        ? {
            circuit: o.circuit ?? null,
            params: withCircuit(
              (nPts.get(g) ?? nRs.get(g))!.params,
              o.params.Circuito,
            ),
          }
        : {};
    };
    points = points.map((p) =>
      own.has(p.guid) ? { ...p, id: newPointId(), ...circ(p.guid) } : p,
    );
    runs = runs.map((r) =>
      own.has(r.guid) ? { ...r, id: newRunId(), ...circ(r.guid) } : r,
    );
    types = types.map((x) => (x.id === t.id ? { ...x, source: heir.id } : x));
    instances = instances
      .filter((i) => i.id !== t.source)
      .map((i) =>
        i.id === heir.id
          ? { ...i, members: i.members.filter((g) => own.has(g)) }
          : i,
      );
  }
  const groups0: GroupData = { types, instances };
  const virtual = (i: GroupInstance) => {
    const t = types.find((x) => x.id === i.typeId);
    return !!t?.unit && t.source !== i.id;
  };

  // Alterações nas cópias → referência.
  const srcPts = new Map(points.map((p) => [p.guid, p]));
  const srcRuns = new Map(runs.map((r) => [r.guid, r]));
  const toSourcePoint = new Map<string, PlacedPoint>();
  const toSourceRun = new Map<string, Run>();
  const drop = new Set<string>();
  const keep: GroupInstance[] = [];
  for (const inst of groups0.instances) {
    if (!virtual(inst)) {
      keep.push(inst);
      continue;
    }
    inst.members.forEach((g) => drop.add(g));
    const alive = inst.members.filter((g) => srcPts.has(g) || srcRuns.has(g));
    const old = prevInst.get(inst.id);
    // Cópia apagada por inteiro (já tinha membros antes): sai.
    if (!alive.length && inst.members.length && old?.members.length) continue;
    keep.push({ ...inst, members: [] });
    // Cópia nova (colada) ou mexida como bloco (transformação mudou): nada a levar à referência.
    if (
      !old ||
      !near(old.origin, inst.origin) ||
      old.rotation !== inst.rotation ||
      old.mirror !== inst.mirror
    )
      continue;
    const type = types.find((x) => x.id === inst.typeId)!;
    const src = groups0.instances.find((i) => i.id === type.source);
    const prevSrc = before.groups.instances.find((i) => i.id === type.source);
    if (!src || !prevSrc) continue;
    const idx = new Map(old.members.map((g, k) => [g, k]));
    for (const g of alive) {
      const k = idx.get(g);
      const sg = k != null ? prevSrc.members[k] : undefined;
      if (!sg) continue;
      const p = srcPts.get(g);
      if (p) {
        const was = prevPts.get(g);
        const sp = srcPts.get(sg);
        // A referência mudou junto (selecionada também): vale a mudança dela.
        if (!was || was === p || !sp || sp !== prevPts.get(sg)) continue;
        const dy = src.origin[1] - inst.origin[1];
        const refLevel = p.refLevel + dy;
        const def = COMPONENT_BY_ID[p.componentId];
        const circuitChanged = (p.circuit ?? null) !== (was.circuit ?? null);
        toSourcePoint.set(sg, {
          ...p,
          id: sp.id,
          guid: sp.guid,
          position: toWorld(src, toLocal(inst, p.position)),
          rotation: angleToWorld(src, angleToLocal(inst, p.rotation)),
          refLevel,
          storey:
            (def && levels.length
              ? storeyForMounting(def.mounting, refLevel, levels)
              : null) ?? sp.storey,
          circuit: circuitChanged ? (p.circuit ?? null) : (sp.circuit ?? null),
          params: circuitChanged
            ? p.params
            : withCircuit(p.params, sp.params.Circuito),
        });
        continue;
      }
      const r = srcRuns.get(g);
      const was = prevRuns.get(g);
      const sr = srcRuns.get(sg);
      if (!r || !was || was === r || !sr || sr !== prevRuns.get(sg)) continue;
      const circuitChanged = (r.circuit ?? null) !== (was.circuit ?? null);
      toSourceRun.set(sg, {
        ...r,
        id: sr.id,
        guid: sr.guid,
        vertices: r.vertices.map((v) => toWorld(src, toLocal(inst, v))),
        circuit: circuitChanged ? (r.circuit ?? null) : (sr.circuit ?? null),
        params: circuitChanged
          ? r.params
          : withCircuit(r.params, sr.params.Circuito),
      });
    }
  }
  // Elementos de cópias que já não existem (unidade excluída) também saem.
  for (const g of virtualGuids) drop.add(g);
  for (const i of keep)
    if (!virtual(i)) i.members.forEach((g) => drop.delete(g));
  points = points
    .filter((p) => !drop.has(p.guid))
    .map((p) => toSourcePoint.get(p.guid) ?? p);
  runs = runs
    .filter((r) => !drop.has(r.guid))
    .map((r) => toSourceRun.get(r.guid) ?? r);
  return {
    ...next,
    points,
    runs,
    groups: {
      types: types.filter((t) => keep.some((i) => i.typeId === t.id)),
      instances: keep,
    },
  };
}

function withCircuit(
  params: Record<string, string | number>,
  c: string | number | undefined,
) {
  if (c === undefined) {
    if (params.Circuito === undefined) return params;
    const { Circuito: _d, ...rest } = params;
    return rest;
  }
  return params.Circuito === c ? params : { ...params, Circuito: c };
}
