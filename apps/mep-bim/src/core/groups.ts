// Grupos de instalações (como os grupos de modelo do Revit): um conjunto de pontos e trechos
// (ex.: um banheiro, um apartamento tipo, um pavimento) que se repete no projeto. Cada cópia
// tem uma origem, um giro em torno da vertical e pode ser espelhada. Editar uma cópia e
// concluir a edição atualiza todas as outras.
//
// A definição do grupo não é guardada à parte: é a cópia de referência (`source`), lida em
// coordenadas locais. Cada cópia guarda os GlobalIds dos seus membros, alinhados pelo índice
// com os da cópia de referência (membro i da referência ↔ membro i de cada cópia).
import { COMPONENT_BY_ID } from "./library";
import { newGuid, newPointId, nextTag, storeyForMounting, type PlacedPoint, type StoreyLevel } from "./points";
import { newRunId, nextRunTag, type Run } from "./runs";
import type { Vec3 } from "./types";

export interface GroupType {
  id: string;
  name: string;
  /** Cópia de referência (a última editada): a definição do grupo. */
  source: string;
}

export interface GroupInstance {
  id: string;
  typeId: string;
  /** Ponto de inserção (cena). */
  origin: Vec3;
  /** Giro em torno da vertical (rad, anti-horário visto de cima). */
  rotation: number;
  /** Espelhada (no eixo local X, antes do giro). */
  mirror: boolean;
  /** GlobalIds dos membros (pontos e trechos), alinhados com os da cópia de referência. */
  members: string[];
}

export interface GroupData {
  types: GroupType[];
  instances: GroupInstance[];
}

export const EMPTY_GROUPS: GroupData = { types: [], instances: [] };

let seq = 0;
const newGroupId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

// ---- Transformações ------------------------------------------------------------------------

/** Local → cena: espelha (x → −x), gira e desloca para a origem. */
export function toWorld(inst: Pick<GroupInstance, "origin" | "rotation" | "mirror">, p: Vec3): Vec3 {
  const x = inst.mirror ? -p[0] : p[0];
  const c = Math.cos(inst.rotation);
  const s = Math.sin(inst.rotation);
  return [inst.origin[0] + x * c + p[2] * s, inst.origin[1] + p[1], inst.origin[2] - x * s + p[2] * c];
}

/** Cena → local (inversa de `toWorld`). */
export function toLocal(inst: Pick<GroupInstance, "origin" | "rotation" | "mirror">, p: Vec3): Vec3 {
  const dx = p[0] - inst.origin[0];
  const dz = p[2] - inst.origin[2];
  const c = Math.cos(inst.rotation);
  const s = Math.sin(inst.rotation);
  const x = dx * c - dz * s;
  const z = dx * s + dz * c;
  return [inst.mirror ? -x : x, p[1] - inst.origin[1], z];
}

/** Ângulo dos pontos (rotação em torno da vertical; direção [sen r, 0, cos r]). */
export const angleToWorld = (inst: Pick<GroupInstance, "rotation" | "mirror">, r: number) => (inst.mirror ? -r : r) + inst.rotation;
export const angleToLocal = (inst: Pick<GroupInstance, "rotation" | "mirror">, r: number) => (inst.mirror ? -(r - inst.rotation) : r - inst.rotation);

// ---- Consultas -----------------------------------------------------------------------------

/** Cópia (e grupo) a que pertence um ponto ou trecho, pelo GlobalId. */
export function instanceOfGuid(groups: GroupData, guid: string): GroupInstance | null {
  return groups.instances.find((i) => i.members.includes(guid)) ?? null;
}

export const typeOf = (groups: GroupData, inst: GroupInstance) => groups.types.find((t) => t.id === inst.typeId) ?? null;

/** Pontos e trechos de uma cópia, na ordem dos membros (ausentes: null). */
export function instanceMembers(inst: GroupInstance, points: PlacedPoint[], runs: Run[]): ({ kind: "p"; point: PlacedPoint } | { kind: "r"; run: Run } | null)[] {
  const pts = new Map(points.map((p) => [p.guid, p]));
  const rs = new Map(runs.map((r) => [r.guid, r]));
  return inst.members.map((g) => {
    const p = pts.get(g);
    if (p) return { kind: "p", point: p };
    const r = rs.get(g);
    return r ? { kind: "r", run: r } : null;
  });
}

// ---- Criação -------------------------------------------------------------------------------

/**
 * Cria um grupo com os pontos e trechos dados (que passam a ser a primeira cópia). Origem: o
 * centro da seleção em planta, no nível `floorY` (piso do pavimento).
 */
export function createGroup(groups: GroupData, name: string, points: PlacedPoint[], runs: Run[], floorY: number): { groups: GroupData; type: GroupType; instance: GroupInstance } | null {
  const guids = [...points.map((p) => p.guid), ...runs.map((r) => r.guid)];
  if (!guids.length) return null;
  // Um ponto ou trecho fica em um grupo só: sai do grupo em que estava.
  const taken = new Set(guids);
  const xs: number[] = [];
  const zs: number[] = [];
  for (const p of points) (xs.push(p.position[0]), zs.push(p.position[2]));
  for (const r of runs) for (const v of r.vertices) (xs.push(v[0]), zs.push(v[2]));
  const origin: Vec3 = [(Math.min(...xs) + Math.max(...xs)) / 2, floorY, (Math.min(...zs) + Math.max(...zs)) / 2];
  const instance: GroupInstance = { id: newGroupId("copia"), typeId: "", origin, rotation: 0, mirror: false, members: guids };
  const type: GroupType = { id: newGroupId("grupo"), name: name.trim() || `Grupo ${groups.types.length + 1}`, source: instance.id };
  instance.typeId = type.id;
  const instances = groups.instances.map((i) => (i.members.some((g) => taken.has(g)) ? { ...i, members: i.members.filter((g) => !taken.has(g)) } : i));
  return { groups: { types: [...groups.types, type], instances: [...instances, instance] }, type, instance };
}

interface Built {
  points: PlacedPoint[];
  runs: Run[];
  members: string[];
}

/**
 * Membros da cópia `to` a partir dos da referência `from` (já na cena). `keep[i]`: membro que
 * já existia na cópia no índice i (mantém id, GlobalId, etiqueta e circuito).
 */
function buildMembers(
  from: GroupInstance,
  src: ReturnType<typeof instanceMembers>,
  to: Pick<GroupInstance, "origin" | "rotation" | "mirror">,
  keep: ({ kind: "p"; point: PlacedPoint } | { kind: "r"; run: Run } | null)[],
  allPoints: PlacedPoint[],
  allRuns: Run[],
  levels: StoreyLevel[],
): Built {
  const out: Built = { points: [], runs: [], members: [] };
  const dy = to.origin[1] - from.origin[1];
  const tagPoints = [...allPoints];
  const tagRuns = [...allRuns];
  src.forEach((m, i) => {
    if (!m) return;
    const old = keep[i];
    const map = (v: Vec3) => toWorld(to, toLocal(from, v));
    if (m.kind === "p") {
      const p = m.point;
      const prev = old?.kind === "p" ? old.point : null;
      const def = COMPONENT_BY_ID[p.componentId];
      const refLevel = p.refLevel + dy;
      const tag = prev?.componentId === p.componentId ? prev.tag : nextTag(tagPoints, def?.tagPrefix ?? "P");
      const np: PlacedPoint = {
        ...p,
        id: prev?.id ?? newPointId(),
        guid: prev?.guid ?? newGuid(),
        tag,
        position: map(p.position),
        rotation: angleToWorld(to, angleToLocal(from, p.rotation)),
        refLevel,
        storey: def ? storeyForMounting(def.mounting, refLevel, levels) : p.storey,
        // Circuito: o de cada cópia (apartamentos diferentes, circuitos diferentes).
        circuit: prev ? (prev.circuit ?? null) : (p.circuit ?? null),
        params: prev && prev.params.Circuito !== undefined ? { ...p.params, Circuito: prev.params.Circuito } : prev ? withoutCircuit(p.params) : p.params,
      };
      if (!prev) tagPoints.push(np);
      out.points.push(np);
      out.members.push(np.guid);
    } else {
      const r = m.run;
      const prev = old?.kind === "r" ? old.run : null;
      const tag = prev?.typeId === r.typeId ? prev.tag : nextRunTag(tagRuns, r.tag.replace(/-\d+$/, ""));
      const nr: Run = {
        ...r,
        id: prev?.id ?? newRunId(),
        guid: prev?.guid ?? newGuid(),
        tag,
        vertices: r.vertices.map(map),
        circuit: prev ? (prev.circuit ?? null) : (r.circuit ?? null),
        params: prev && prev.params.Circuito !== undefined ? { ...r.params, Circuito: prev.params.Circuito } : prev ? withoutCircuit(r.params) : r.params,
      };
      if (!prev) tagRuns.push(nr);
      out.runs.push(nr);
      out.members.push(nr.guid);
    }
  });
  return out;
}

function withoutCircuit(params: Record<string, string | number>) {
  const { Circuito: _drop, ...rest } = params;
  return rest;
}

/**
 * Nova cópia do grupo com origem, giro e espelhamento dados. Devolve os pontos e trechos
 * novos (para acrescentar ao projeto) e os grupos atualizados.
 */
export function placeCopy(
  groups: GroupData,
  typeId: string,
  at: Pick<GroupInstance, "origin" | "rotation" | "mirror">,
  points: PlacedPoint[],
  runs: Run[],
  levels: StoreyLevel[],
): { groups: GroupData; points: PlacedPoint[]; runs: Run[]; instance: GroupInstance } | null {
  const type = groups.types.find((t) => t.id === typeId);
  const source = type && groups.instances.find((i) => i.id === type.source);
  if (!type || !source) return null;
  const src = instanceMembers(source, points, runs);
  const built = buildMembers(source, src, at, [], points, runs, levels);
  const instance: GroupInstance = { id: newGroupId("copia"), typeId, ...at, members: built.members };
  return { groups: { ...groups, instances: [...groups.instances, instance] }, points: built.points, runs: built.runs, instance };
}

// ---- Edição --------------------------------------------------------------------------------

export interface ProjectPart {
  points: PlacedPoint[];
  runs: Run[];
  groups: GroupData;
}

/**
 * Concluir a edição de uma cópia: ela vira a referência do grupo e todas as outras cópias são
 * refeitas a partir dela. `added`: pontos e trechos criados durante a edição (entram no grupo).
 * Membros mantidos conservam, em cada cópia, a etiqueta e o circuito.
 */
export function finishEdit(part: ProjectPart, instanceId: string, added: string[], levels: StoreyLevel[]): ProjectPart {
  const inst = part.groups.instances.find((i) => i.id === instanceId);
  if (!inst) return part;
  const exists = new Set([...part.points.map((p) => p.guid), ...part.runs.map((r) => r.guid)]);
  // Índices antigos que continuam (na ordem) e os novos membros no fim.
  const keptIdx = inst.members.map((g, i) => (exists.has(g) ? i : -1)).filter((i) => i >= 0);
  const taken = new Set(inst.members);
  const extra = added.filter((g) => exists.has(g) && !taken.has(g));
  const edited: GroupInstance = { ...inst, members: [...keptIdx.map((i) => inst.members[i]), ...extra] };
  const src = instanceMembers(edited, part.points, part.runs);

  let points = part.points;
  let runs = part.runs;
  const instances: GroupInstance[] = [];
  const extraSet = new Set(extra);
  for (const other of part.groups.instances) {
    // Membros novos saem do grupo em que estavam.
    const base = other.id === inst.id ? edited : extraSet.size ? { ...other, members: other.members.filter((g) => !extraSet.has(g)) } : other;
    if (other.id === inst.id || other.typeId !== inst.typeId) {
      instances.push(base);
      continue;
    }
    const cur = instanceMembers(other, points, runs);
    const keep = [...keptIdx.map((i) => cur[i] ?? null), ...extra.map(() => null)];
    const built = buildMembers(edited, src, other, keep, points, runs, levels);
    // Sai tudo o que era da cópia; entram os membros refeitos.
    const drop = new Set(other.members);
    points = [...points.filter((p) => !drop.has(p.guid)), ...built.points];
    runs = [...runs.filter((r) => !drop.has(r.guid)), ...built.runs];
    instances.push({ ...base, members: built.members });
  }
  const types = part.groups.types.map((t) => (t.id === inst.typeId ? { ...t, source: inst.id } : t));
  return { points, runs, groups: { types, instances } };
}

/** Desagrupa uma cópia: os pontos e trechos ficam, soltos. Grupo sem cópias some. */
export function ungroup(groups: GroupData, instanceId: string): GroupData {
  const inst = groups.instances.find((i) => i.id === instanceId);
  if (!inst) return groups;
  let instances = groups.instances.filter((i) => i.id !== instanceId);
  let types = groups.types;
  const left = instances.filter((i) => i.typeId === inst.typeId);
  if (!left.length) types = types.filter((t) => t.id !== inst.typeId);
  else if (types.find((t) => t.id === inst.typeId)?.source === instanceId) {
    // A referência passa para outra cópia.
    types = types.map((t) => (t.id === inst.typeId ? { ...t, source: left[0].id } : t));
  }
  instances = instances.filter((i) => types.some((t) => t.id === i.typeId));
  return { types, instances };
}

/** Exclui uma cópia com os seus pontos e trechos. */
export function deleteCopy(part: ProjectPart, instanceId: string): ProjectPart {
  const inst = part.groups.instances.find((i) => i.id === instanceId);
  if (!inst) return part;
  const drop = new Set(inst.members);
  return { points: part.points.filter((p) => !drop.has(p.guid)), runs: part.runs.filter((r) => !drop.has(r.guid)), groups: ungroup(part.groups, instanceId) };
}

/** Tira dos grupos os membros que não existem mais (pontos ou trechos excluídos). */
export function pruneGroups(groups: GroupData, points: PlacedPoint[], runs: Run[]): GroupData {
  if (!groups.instances.length) return groups;
  const exists = new Set([...points.map((p) => p.guid), ...runs.map((r) => r.guid)]);
  let changed = false;
  const instances = groups.instances.map((i) => {
    const m = i.members.filter((g) => exists.has(g));
    if (m.length === i.members.length) return i;
    changed = true;
    return { ...i, members: m };
  });
  return changed ? { ...groups, instances } : groups;
}

/** Renomeia um grupo. */
export const renameGroup = (groups: GroupData, typeId: string, name: string): GroupData => ({
  ...groups,
  types: groups.types.map((t) => (t.id === typeId ? { ...t, name } : t)),
});

// ---- Arquivo -------------------------------------------------------------------------------

export interface StoredGroups {
  tipos: { id: string; nome: string; referencia: string }[];
  copias: { id: string; tipo: string; origem: Vec3; giro: number; espelhada: boolean; membros: string[] }[];
}

export function writeGroups(g: GroupData, toFile: (v: Vec3) => Vec3): StoredGroups | null {
  if (!g.types.length) return null;
  return {
    tipos: g.types.map((t) => ({ id: t.id, nome: t.name, referencia: t.source })),
    copias: g.instances.map((i) => ({ id: i.id, tipo: i.typeId, origem: toFile(i.origin), giro: i.rotation, espelhada: i.mirror, membros: i.members })),
  };
}

export function readGroups(raw: unknown, fromFile: (v: Vec3) => Vec3): GroupData {
  const s = raw as StoredGroups | undefined;
  if (!s || !Array.isArray(s.tipos) || !Array.isArray(s.copias)) return EMPTY_GROUPS;
  const types = s.tipos.filter((t) => t && typeof t.id === "string").map((t) => ({ id: t.id, name: String(t.nome ?? ""), source: String(t.referencia ?? "") }));
  const instances = s.copias
    .filter((i) => i && typeof i.id === "string" && Array.isArray(i.origem) && Array.isArray(i.membros) && types.some((t) => t.id === i.tipo))
    .map((i) => ({ id: i.id, typeId: i.tipo, origin: fromFile(i.origem), rotation: Number(i.giro) || 0, mirror: !!i.espelhada, members: i.membros.map(String) }));
  return { types: types.filter((t) => instances.some((i) => i.typeId === t.id)), instances };
}

// ---- Bloco: transformação da cópia acompanha o movimento -----------------------------------

type Pair = [Vec3, Vec3];
const lin = (m: number[], v: [number, number]): [number, number] => [m[0] * v[0] + m[1] * v[1], m[2] * v[0] + m[3] * v[1]];

/**
 * A cópia movida, girada ou espelhada como um bloco (todos os membros com o mesmo movimento
 * rígido): a origem, o giro e o espelhamento dela acompanham, para que editar o grupo depois
 * continue correto. Cópias alteradas só em parte (edição) ficam como estão.
 */
export function syncGroupTransforms(groups: GroupData, prevPoints: PlacedPoint[], prevRuns: Run[], points: PlacedPoint[], runs: Run[]): GroupData {
  if (!groups.instances.length) return groups;
  const pp = new Map(prevPoints.map((p) => [p.guid, p]));
  const pr = new Map(prevRuns.map((r) => [r.guid, r]));
  const np = new Map(points.map((p) => [p.guid, p]));
  const nr = new Map(runs.map((r) => [r.guid, r]));
  let changed = false;
  const instances = groups.instances.map((inst) => {
    const pairs: Pair[] = [];
    for (const g of inst.members) {
      const a = pp.get(g);
      const b = np.get(g);
      if (a && b) {
        if (a === b) continue;
        pairs.push([a.position, b.position]);
        continue;
      }
      const ra = pr.get(g);
      const rb = nr.get(g);
      if (ra && rb) {
        if (ra === rb) continue;
        if (ra.vertices.length !== rb.vertices.length) return inst;
        ra.vertices.forEach((v, i) => pairs.push([v, rb.vertices[i]]));
        continue;
      }
      return inst;
    }
    // Só vale se todos os membros mudaram (os que não mudaram não entram em `pairs`).
    const moved = inst.members.every((g) => (pp.get(g) && pp.get(g) !== np.get(g)) || (pr.get(g) && pr.get(g) !== nr.get(g)));
    if (!pairs.length || !moved) return inst;
    const fit = fitTransform(inst, pairs);
    if (!fit) return inst;
    changed = true;
    return { ...inst, ...fit };
  });
  return changed ? { ...groups, instances } : groups;
}

/**
 * Movimento rígido (deslocamento, giro, espelhamento) que leva cada par antes→depois, aplicado à
 * transformação da cópia. Null se os pares não formam um movimento rígido.
 */
function fitTransform(inst: GroupInstance, pairs: Pair[]): Pick<GroupInstance, "origin" | "rotation" | "mirror"> | null {
  const dy = pairs[0][1][1] - pairs[0][0][1];
  if (pairs.some(([a, b]) => Math.abs(b[1] - a[1] - dy) > 1e-4)) return null;
  const [A, A2] = pairs[0];
  let B: Pair | null = null;
  let best = 0.01;
  for (const q of pairs) {
    const d = Math.hypot(q[0][0] - A[0], q[0][2] - A[2]);
    if (d > best) (best = d), (B = q);
  }
  const xz = (p: Vec3, o: Vec3): [number, number] => [p[0] - o[0], p[2] - o[2]];
  const cands: { m: number[]; flip: boolean }[] = [];
  if (!B) cands.push({ m: [1, 0, 0, 1], flip: false });
  else {
    const u = xz(B[0], A);
    const v = xz(B[1], A2);
    const t = Math.atan2(v[1], v[0]) - Math.atan2(u[1], u[0]);
    cands.push({ m: [Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)], flip: false });
    const f = Math.atan2(v[1], v[0]) + Math.atan2(u[1], u[0]);
    cands.push({ m: [Math.cos(f), Math.sin(f), Math.sin(f), -Math.cos(f)], flip: true });
  }
  const fit = cands.find(({ m }) =>
    pairs.every(([a, b]) => {
      const q = lin(m, xz(a, A));
      return Math.hypot(A2[0] + q[0] - b[0], A2[2] + q[1] - b[2]) < 1e-3;
    }),
  );
  if (!fit) return null;
  const map = (p: Vec3): Vec3 => {
    const q = lin(fit.m, xz(p, A));
    return [A2[0] + q[0], p[1] + dy, A2[2] + q[1]];
  };
  const origin = map(inst.origin);
  const mirror = inst.mirror !== fit.flip;
  // Direção do X local na cena, depois do movimento → giro (com o espelhamento novo).
  const ux = toWorld(inst, [1, 0, 0]);
  const u = lin(fit.m, xz(ux, inst.origin));
  const sx = mirror ? -1 : 1;
  const rotation = Math.atan2(-u[1] * sx, u[0] * sx);
  return { origin, rotation, mirror };
}

/**
 * Cópias de membros de grupo (copiar, colar, matriz, espelhar com cópia): cada mapa liga o
 * GlobalId do original ao da cópia. Uma cópia de grupo copiada por inteiro vira nova cópia do
 * mesmo grupo, com a origem, o giro e o espelhamento do movimento.
 */
export function cloneGroupCopies(groups: GroupData, maps: Map<string, string>[], points: PlacedPoint[], runs: Run[]): GroupData {
  if (!groups.instances.length || !maps.length) return groups;
  const pos = new Map<string, Vec3[]>([...points.map((p) => [p.guid, [p.position]] as [string, Vec3[]]), ...runs.map((r) => [r.guid, r.vertices] as [string, Vec3[]])]);
  const added: GroupInstance[] = [];
  for (const map of maps) {
    for (const inst of groups.instances) {
      if (!inst.members.length || !inst.members.every((g) => map.has(g))) continue;
      const pairs: Pair[] = [];
      let ok = true;
      for (const g of inst.members) {
        const a = pos.get(g);
        const b = pos.get(map.get(g)!);
        if (!a || !b || a.length !== b.length) {
          ok = false;
          break;
        }
        a.forEach((v, i) => pairs.push([v, b[i]]));
      }
      const fit = ok && pairs.length ? fitTransform(inst, pairs) : null;
      if (!fit) continue;
      added.push({ ...inst, ...fit, id: newGroupId("copia"), members: inst.members.map((g) => map.get(g)!) });
    }
  }
  return added.length ? { ...groups, instances: [...groups.instances, ...added] } : groups;
}

/** Ids (pontos e segmentos de trechos) de cada membro de grupo → todos os ids da sua cópia. */
export function groupBlocks(groups: GroupData, points: PlacedPoint[], runs: Run[], segId: (runId: number, i: number) => number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const inst of groups.instances) {
    const ids: number[] = [];
    for (const m of instanceMembers(inst, points, runs)) {
      if (m?.kind === "p") ids.push(m.point.id);
      else if (m?.kind === "r") m.run.vertices.slice(1).forEach((_, i) => ids.push(segId(m.run.id, i)));
    }
    for (const id of ids) out.set(id, ids);
  }
  return out;
}

// ---- Acrescentar ao grupo e ponto de inserção ----------------------------------------------

/**
 * Acrescenta pontos e trechos soltos (`guids`) a uma cópia do grupo: entram nela e as demais
 * cópias ganham os equivalentes, na mesma posição relativa (como concluir uma edição).
 */
export function addToGroup(part: ProjectPart, instanceId: string, guids: string[], levels: StoreyLevel[]): ProjectPart {
  if (!guids.length) return part;
  return finishEdit(part, instanceId, guids, levels);
}

/**
 * Novo ponto de inserção do grupo, escolhido na cópia `instanceId` (ponto `p` da cena; a altura
 * da origem fica no piso). Nenhum elemento sai do lugar: a origem de todas as cópias passa para
 * o ponto equivalente, e as próximas cópias são inseridas por ele.
 */
export function setInsertionPoint(groups: GroupData, instanceId: string, p: Vec3): GroupData {
  const inst = groups.instances.find((i) => i.id === instanceId);
  if (!inst) return groups;
  const l = toLocal(inst, p);
  const L: Vec3 = [l[0], 0, l[2]];
  return { ...groups, instances: groups.instances.map((i) => (i.typeId === inst.typeId ? { ...i, origin: toWorld(i, L) } : i)) };
}

/** Cópia do grupo mais próxima (em planta) de um ponto. */
export function nearestCopy(groups: GroupData, typeId: string, p: Vec3): GroupInstance | null {
  let best: GroupInstance | null = null;
  let d = Infinity;
  for (const i of groups.instances) {
    if (i.typeId !== typeId) continue;
    const di = Math.hypot(i.origin[0] - p[0], i.origin[2] - p[2]);
    if (di < d) (d = di), (best = i);
  }
  return best;
}
