// Operações de modificação na planta (copiar, mover, recortar, colar, apagar) sobre
// desenhos 2D, pontos locados e trechos. Deslocamentos em planta (IFC x, y em m),
// convertidos para a cena (Y para cima) por `toWorld`.
import { COMPONENT_BY_ID } from "./library";
import { isDraftId, mirrorDraft, newDraftId, reflectAngle, reflectPoint, rotateDraft, rotatePoint, translateDraft, type DraftEntity } from "./draft";
import { newGuid, newPointId, nextTag, type PlacedPoint } from "./points";
import { newRunId, nextRunTag, runIdOfElement, RUN_TYPE_BY_ID, segmentElementId, type Run } from "./runs";
import type { P2 } from "./plan/section";
import type { Vec3 } from "./types";
import { archElementId, archIdOf, copyArch, mirrorArch, moveArch, raiseArch, rotateArch, removeArch, archPlanPoints, type ArchElement } from "./arch";

export interface EditState {
  points: PlacedPoint[];
  runs: Run[];
  drafts: DraftEntity[];
  /** Arquitetura e estrutura modeladas no app (coordenadas do IFC). */
  arch?: ArchElement[];
}

/** Deslocamento da cena correspondente a um deslocamento em planta (sem componente vertical). */
export type PlanToWorld = (d: P2) => Vec3;

export interface Picked {
  points: number[];
  runs: number[];
  drafts: number[];
  arch?: number[];
}

/** Separa os ids de seleção (da cena) por tipo de objeto editável. */
export function splitSelection(ids: number[], st: EditState): Picked {
  const pointSet = new Set(st.points.map((p) => p.id));
  const runSet = new Set(st.runs.map((r) => r.id));
  const out: Picked = { points: [], runs: [], drafts: [], arch: [] };
  const archSet = new Set((st.arch ?? []).map((e) => e.id));
  for (const id of ids) {
    const a = archIdOf(id);
    if (a != null) {
      if (archSet.has(a) && !out.arch!.includes(a)) out.arch!.push(a);
      continue;
    }
    if (isDraftId(id)) {
      if (st.drafts.some((d) => d.id === id) && !out.drafts.includes(id)) out.drafts.push(id);
      continue;
    }
    const r = runIdOfElement(id);
    if (r != null) {
      if (runSet.has(r) && !out.runs.includes(r)) out.runs.push(r);
      continue;
    }
    if (pointSet.has(id) && !out.points.includes(id)) out.points.push(id);
  }
  return out;
}

export const pickedCount = (p: Picked) => p.points.length + p.runs.length + p.drafts.length + (p.arch?.length ?? 0);

const addV = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Move os objetos escolhidos. */
export function moveItems(st: EditState, sel: Picked, d: P2, toWorld: PlanToWorld): EditState {
  const w = toWorld(d);
  const ps = new Set(sel.points);
  const rs = new Set(sel.runs);
  const ds = new Set(sel.drafts);
  return {
    points: st.points.map((p) => (ps.has(p.id) ? { ...p, position: addV(p.position, w) } : p)),
    runs: st.runs.map((r) => (rs.has(r.id) ? { ...r, vertices: r.vertices.map((v) => addV(v, w)) } : r)),
    drafts: st.drafts.map((e) => (ds.has(e.id) ? translateDraft(e, d) : e)),
    ...(st.arch ? { arch: moveArchSel(st.arch, new Set(sel.arch ?? []), d) } : {}),
  };
}

/** Move elementos de arquitetura; portas e janelas soltas (sem a parede) deslizam ao longo dela. */
function moveArchSel(list: ArchElement[], ids: Set<number>, d: P2): ArchElement[] {
  if (!ids.size) return list;
  return list.map((e) => (ids.has(e.id) ? moveArch(e, d, list) : e));
}

/** Remove os objetos escolhidos. */
export function deleteItems(st: EditState, sel: Picked): EditState {
  const ps = new Set(sel.points);
  const rs = new Set(sel.runs);
  const ds = new Set(sel.drafts);
  return {
    points: st.points.filter((p) => !ps.has(p.id)),
    runs: st.runs.filter((r) => !rs.has(r.id)),
    drafts: st.drafts.filter((e) => !ds.has(e.id)),
    ...(st.arch ? { arch: removeArch(st.arch, new Set(sel.arch ?? [])) } : {}),
  };
}

/** Conteúdo da área de transferência: cópias soltas, com o ponto base em planta e o pavimento de origem. */
export interface Clipboard {
  points: PlacedPoint[];
  runs: Run[];
  drafts: DraftEntity[];
  arch?: ArchElement[];
  base: P2;
  storey: string;
  /** Y do piso do pavimento de origem (cena). */
  level: number;
}

export function toClipboard(st: EditState, sel: Picked, base: P2, storey: string, level: number): Clipboard {
  return {
    points: st.points.filter((p) => sel.points.includes(p.id)),
    runs: st.runs.filter((r) => sel.runs.includes(r.id)),
    drafts: st.drafts.filter((e) => sel.drafts.includes(e.id)),
    arch: (st.arch ?? []).filter((e) => sel.arch?.includes(e.id)),
    base,
    storey,
    level,
  };
}

export interface PasteTarget {
  /** Deslocamento em planta. */
  d: P2;
  /** Pavimento de destino e diferença de cota (cena) em relação à origem. */
  storey: string;
  dy: number;
  /** Vista dona das anotações coladas (null/ausente = planta de trabalho). */
  view?: string | null;
}

/**
 * Insere cópias novas (ids, GUIDs e etiquetas novos). Pontos copiados saem sem circuito;
 * trechos levam o circuito apenas se o ponto de destino o mantiver (sem circuito também).
 * Devolve o novo estado e os ids de seleção das cópias.
 */
export function insertCopies(
  st: EditState,
  src: Pick<Clipboard, "points" | "runs" | "drafts" | "arch">,
  t: PasteTarget,
  toWorld: PlanToWorld,
): { state: EditState; ids: number[]; guids: Map<string, string> } {
  /** GlobalId do original → da cópia (para as cópias de grupo continuarem agrupadas). */
  const guids = new Map<string, string>();
  const w = addV(toWorld(t.d), [0, t.dy, 0]);
  const points = [...st.points];
  const runs = [...st.runs];
  const drafts = [...st.drafts];
  const ids: number[] = [];
  // Próximas etiquetas por prefixo: calculadas uma vez e incrementadas (muitas cópias de uma vez).
  const tagNext = new Map<string, number>();
  const pointTag = (prefix: string) => {
    const k = `p|${prefix}`;
    let n = tagNext.get(k);
    if (n == null) n = Number(nextTag(points, prefix).slice(prefix.length)) || 1;
    tagNext.set(k, n + 1);
    return `${prefix}${n}`;
  };
  const runTag = (prefix: string) => {
    const k = `r|${prefix}`;
    let n = tagNext.get(k);
    if (n == null) n = Number(nextRunTag(runs, prefix).slice(prefix.length + 1)) || 1;
    tagNext.set(k, n + 1);
    return `${prefix}-${n}`;
  };
  /** Ponto original → cópia (TAGs copiadas junto passam a apontar para a cópia). */
  const pointCopy = new Map<number, { id: number; tag: string }>();
  for (const p of src.points) {
    const def = COMPONENT_BY_ID[p.componentId];
    const id = newPointId();
    const guid = newGuid();
    guids.set(p.guid, guid);
    points.push({
      ...p,
      id,
      guid,
      tag: def ? pointTag(def.tagPrefix) : p.tag,
      position: addV(p.position, w),
      refLevel: p.refLevel + t.dy,
      storey: t.dy !== 0 ? t.storey : p.storey,
      circuit: null,
      params: Object.fromEntries(Object.entries(p.params).filter(([k]) => k !== "Circuito")),
    });
    ids.push(id);
    pointCopy.set(p.id, { id, tag: points[points.length - 1].tag });
  }
  for (const r of src.runs) {
    const type = RUN_TYPE_BY_ID[r.typeId];
    const id = newRunId();
    const guid = newGuid();
    guids.set(r.guid, guid);
    runs.push({
      ...r,
      id,
      guid,
      tag: type ? runTag(type.tagPrefix) : r.tag,
      vertices: r.vertices.map((v) => addV(v, w)),
      circuit: null,
      params: Object.fromEntries(Object.entries(r.params).filter(([k]) => k !== "Circuito")),
    });
    ids.push(segmentElementId(id, 0));
  }
  for (const e of src.drafts) {
    let c = { ...translateDraft(e, t.d), id: newDraftId(), storey: t.storey } as DraftEntity;
    // TAG: a chamada vai junto; presa à cópia do equipamento se ele também foi copiado.
    if (e.kind === "tag-prumada" && c.kind === "tag-prumada") {
      const { ref: _ref, ...rest } = c;
      c = { ...rest, p: [e.p[0] + t.d[0], e.p[1] + t.d[1]] };
    }
    if (e.kind === "tag" && c.kind === "tag") {
      const { ref, ...rest } = c;
      const to = ref && pointCopy.get(ref.point);
      c = { ...rest, p: [e.p[0] + t.d[0], e.p[1] + t.d[1]], ...(to && ref ? { ref: { point: to.id, off: ref.off }, label: to.tag } : {}) };
    }
    if (t.view) c.view = t.view;
    else delete c.view;
    drafts.push(c);
    ids.push(c.id);
  }
  let arch = st.arch;
  if (st.arch && src.arch?.length) {
    const copies = copyArch(src.arch, st.arch, t.d, t.dy, t.dy !== 0 ? t.storey : null);
    arch = [...st.arch, ...copies.added];
    ids.push(...copies.ids);
  }
  return { state: { points, runs, drafts, ...(arch ? { arch } : {}) }, ids, guids };
}

/** Vértices em planta dos objetos (para a caixa de seleção e os cortes). */
export function itemPlanPoints(st: EditState, sel: Picked, toPlan: (v: Vec3) => P2, draftPts: (e: DraftEntity) => P2[]): P2[] {
  const out: P2[] = [];
  for (const p of st.points) if (sel.points.includes(p.id)) out.push(toPlan(p.position));
  for (const r of st.runs) if (sel.runs.includes(r.id)) out.push(...r.vertices.map(toPlan));
  for (const e of st.drafts) if (sel.drafts.includes(e.id)) out.push(...draftPts(e));
  for (const e of st.arch ?? []) if (sel.arch?.includes(e.id)) out.push(...archPlanPoints(e, st.arch!));
  return out;
}

export interface MirrorOptions {
  /** Mantém os originais e espelha cópias (padrão); falso = espelha os próprios elementos. */
  copy: boolean;
  storey: string;
  /** Vista dona das anotações copiadas (null/ausente = planta de trabalho). */
  view?: string | null;
}

/**
 * Espelha os objetos escolhidos pelo eixo a→b (em planta). Pontos e trechos mantêm a altura; os
 * pontos viram para o lado espelhado. Paredes levam junto as portas e janelas delas. Devolve o
 * novo estado e os ids de seleção do resultado.
 */
export function mirrorItems(
  st: EditState,
  sel: Picked,
  axis: [P2, P2],
  toPlan: (v: Vec3) => P2,
  planToWorld: (p: P2, y: number) => Vec3,
  o: MirrorOptions,
): { state: EditState; ids: number[]; guids: Map<string, string> } {
  // Aberturas acompanham a parede; abertura sem a parede não tem como ser espelhada sozinha.
  const walls = new Set((st.arch ?? []).filter((e) => e.kind === "parede" && sel.arch?.includes(e.id)).map((e) => e.guid));
  const archSel = (st.arch ?? []).filter((e) => ((e.kind === "porta" || e.kind === "janela") ? walls.has(e.host) : sel.arch?.includes(e.id))).map((e) => e.id);
  let pick: Picked = { ...sel, arch: archSel };
  let cur = st;
  let guids = new Map<string, string>();
  if (o.copy) {
    const r = insertCopies(st, toClipboard(st, pick, [0, 0], o.storey, 0), { d: [0, 0], storey: o.storey, dy: 0, view: o.view }, () => [0, 0, 0]);
    cur = r.state;
    guids = r.guids;
    pick = splitSelection(r.ids, cur);
    // As aberturas copiadas com a parede entram junto.
    const copiedWalls = new Set((cur.arch ?? []).filter((e) => e.kind === "parede" && pick.arch?.includes(e.id)).map((e) => e.guid));
    pick.arch = (cur.arch ?? []).filter((e) => pick.arch?.includes(e.id) || ((e.kind === "porta" || e.kind === "janela") && copiedWalls.has(e.host))).map((e) => e.id);
  }
  const t = (p: P2) => reflectPoint(axis, p);
  const mw = (v: Vec3): Vec3 => planToWorld(t(toPlan(v)), v[1]);
  const ps = new Set(pick.points);
  const rs = new Set(pick.runs);
  const ds = new Set(pick.drafts);
  const as = new Set(pick.arch ?? []);
  const state: EditState = {
    points: cur.points.map((p) => {
      if (!ps.has(p.id)) return p;
      const pos = mw(p.position);
      // Frente do ponto: o reflexo da direção para onde ele olha.
      const f = mw([p.position[0] + Math.sin(p.rotation), p.position[1], p.position[2] + Math.cos(p.rotation)]);
      return { ...p, position: pos, rotation: Math.atan2(f[0] - pos[0], f[2] - pos[2]) };
    }),
    runs: cur.runs.map((r) => (rs.has(r.id) ? { ...r, vertices: r.vertices.map(mw) } : r)),
    drafts: cur.drafts.map((e) => (ds.has(e.id) ? mirrorDraft(e, axis) : e)),
    ...(cur.arch ? { arch: cur.arch.map((e) => (as.has(e.id) ? mirrorArch(e, t, (a) => reflectAngle(axis, a)) : e)) } : {}),
  };
  const ids = [
    ...pick.points,
    ...pick.runs.map((id) => segmentElementId(id, 0)),
    ...pick.drafts,
    ...(cur.arch ?? []).filter((e) => as.has(e.id)).map((e) => archElementId(e.id)),
  ];
  return { state, ids, guids };
}

/**
 * Gira os objetos escolhidos em torno de `c` (planta), ângulo `ang` (radianos, anti-horário).
 * Pontos e trechos mantêm a altura; os pontos giram junto. Paredes levam as portas e janelas.
 * `copy`: mantém os originais e gira cópias.
 */
export function rotateItems(
  st: EditState,
  sel: Picked,
  c: P2,
  ang: number,
  toPlan: (v: Vec3) => P2,
  planToWorld: (p: P2, y: number) => Vec3,
  o: MirrorOptions,
): { state: EditState; ids: number[]; guids: Map<string, string> } {
  const walls = new Set((st.arch ?? []).filter((e) => e.kind === "parede" && sel.arch?.includes(e.id)).map((e) => e.guid));
  const archSel = (st.arch ?? []).filter((e) => (e.kind === "porta" || e.kind === "janela" ? walls.has(e.host) : sel.arch?.includes(e.id))).map((e) => e.id);
  let pick: Picked = { ...sel, arch: archSel };
  let cur = st;
  let guids = new Map<string, string>();
  if (o.copy) {
    const r = insertCopies(st, toClipboard(st, pick, [0, 0], o.storey, 0), { d: [0, 0], storey: o.storey, dy: 0, view: o.view }, () => [0, 0, 0]);
    cur = r.state;
    guids = r.guids;
    pick = splitSelection(r.ids, cur);
    const copiedWalls = new Set((cur.arch ?? []).filter((e) => e.kind === "parede" && pick.arch?.includes(e.id)).map((e) => e.guid));
    pick.arch = (cur.arch ?? []).filter((e) => pick.arch?.includes(e.id) || ((e.kind === "porta" || e.kind === "janela") && copiedWalls.has(e.host))).map((e) => e.id);
  }
  const t = (p: P2) => rotatePoint(c, ang, p);
  const mw = (v: Vec3): Vec3 => planToWorld(t(toPlan(v)), v[1]);
  const ps = new Set(pick.points);
  const rs = new Set(pick.runs);
  const ds = new Set(pick.drafts);
  const as = new Set(pick.arch ?? []);
  const state: EditState = {
    points: cur.points.map((p) => {
      if (!ps.has(p.id)) return p;
      const pos = mw(p.position);
      const f = mw([p.position[0] + Math.sin(p.rotation), p.position[1], p.position[2] + Math.cos(p.rotation)]);
      return { ...p, position: pos, rotation: Math.atan2(f[0] - pos[0], f[2] - pos[2]) };
    }),
    runs: cur.runs.map((r) => (rs.has(r.id) ? { ...r, vertices: r.vertices.map(mw) } : r)),
    drafts: cur.drafts.map((e) => (ds.has(e.id) ? rotateDraft(e, c, ang) : e)),
    ...(cur.arch ? { arch: cur.arch.map((e) => (as.has(e.id) ? rotateArch(e, t, ang) : e)) } : {}),
  };
  const ids = [...pick.points, ...pick.runs.map((id) => segmentElementId(id, 0)), ...pick.drafts, ...(cur.arch ?? []).filter((e) => as.has(e.id)).map((e) => archElementId(e.id))];
  return { state, ids, guids };
}

/**
 * Move os objetos escolhidos para outro pavimento, na mesma posição em planta (`dy`: diferença
 * de cota entre os pisos). Ids e GlobalIds ficam; portas e janelas acompanham a parede.
 */
export function moveToStorey(st: EditState, sel: Picked, dy: number, storey: string): EditState {
  const ps = new Set(sel.points);
  const rs = new Set(sel.runs);
  const ds = new Set(sel.drafts);
  const as = new Set(sel.arch ?? []);
  const up = (v: Vec3): Vec3 => [v[0], v[1] + dy, v[2]];
  const walls = new Set((st.arch ?? []).filter((e) => e.kind === "parede" && as.has(e.id)).map((e) => e.guid));
  return {
    points: st.points.map((p) => (ps.has(p.id) ? { ...p, position: up(p.position), refLevel: p.refLevel + dy, storey } : p)),
    runs: st.runs.map((r) => (rs.has(r.id) ? { ...r, vertices: r.vertices.map(up) } : r)),
    drafts: st.drafts.map((e) => (ds.has(e.id) ? { ...e, storey } : e)),
    ...(st.arch
      ? {
          arch: st.arch.map((e) => {
            if (e.kind === "porta" || e.kind === "janela") return walls.has(e.host) ? { ...e, storey } : e;
            return as.has(e.id) ? ({ ...raiseArch(e, dy), storey } as ArchElement) : e;
          }),
        }
      : {}),
  };
}
