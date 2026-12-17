// Níveis de referência das plantas de pavimento (faixa de visualização):
// - planta de piso: nível do piso da arquitetura (a laje do pavimento). Se o pavimento tem
//   lajes em níveis diferentes, cada nível vira uma planta (mesmo nome, com o nível);
// - planta de teto: face inferior da laje de teto (a laje acima do pavimento).
import { floorOf, sameFloor } from "../floors";
import type { StoreyLevel } from "../points";
import type { ElementInfo } from "../types";
import { CEILING_RANGE_ABOVE_FLOOR, GENERAL_CUT, parseFloorPlanId, RANGE_AUTO, rangeOf, type PlanType, type ViewDef } from "../views";

export interface PlanRange {
  type: PlanType;
  /** Nível base (Y da cena). */
  base: number;
  /** Abaixo do nível base (m). */
  below: number;
  /** Acima do nível base (m). */
  above: number;
  /** Plano de corte da arquitetura (Y da cena), quando não é o limite da faixa (planta geral). */
  cut?: number;
}

const SLAB_TYPES = new Set(["IFCSLAB", "IFCSLABSTANDARDCASE", "IFCSLABELEMENTEDCASE"]);
const CEILING_TYPES = new Set([...SLAB_TYPES, "IFCROOF"]);
/** Área mínima (m²) de laje para definir um nível. */
const MIN_AREA = 4;
/** Lajes com topo até esta diferença (m) são o mesmo nível. */
const TOL = 0.05;

const footprint = (e: ElementInfo) => (e.bbox ? (e.bbox.max[0] - e.bbox.min[0]) * (e.bbox.max[2] - e.bbox.min[2]) : 0);

/** Distância mínima (m) para um pavimento contar como o de cima (o Revit costuma ter pares
 * "osso"/"piso acabado" a poucos centímetros, que são o mesmo andar). */
const MIN_STOREY_GAP = 1.8;

function levelOf(levels: StoreyLevel[], storey: string): { level: number; next: number } {
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  const i = sorted.findIndex((s) => s.name === storey);
  const level = i >= 0 ? sorted[i].level : 0;
  // O de cima é o primeiro de outro andar (o forro do mesmo andar não conta).
  const above = sorted.find((s) => s.level > level + MIN_STOREY_GAP && !sameFloor(levels, s.name, storey));
  return { level, next: above ? above.level : level + 3 };
}

/** Agrupa valores próximos, somando o peso de cada grupo. */
function groups(items: { y: number; w: number }[]): { y: number; w: number }[] {
  const out: { y: number; w: number; s: number }[] = [];
  for (const it of [...items].sort((a, b) => a.y - b.y)) {
    const g = out[out.length - 1];
    if (g && it.y - g.y / g.w <= TOL * 2 && Math.abs(it.y - g.s) <= TOL) {
      g.y += it.y * it.w;
      g.w += it.w;
    } else out.push({ y: it.y * it.w, w: it.w, s: it.y });
  }
  return out.map((g) => ({ y: Math.round((g.y / g.w) * 1000) / 1000, w: g.w }));
}

/**
 * Níveis de piso do pavimento (Y da cena): o topo das lajes do andar agrupado por nível (de baixo
 * para cima; sem lajes ou com um só nível, o nível do pavimento) e, depois, os níveis dos demais
 * pavimentos do mesmo andar (osso, forro) que não coincidem com eles. O primeiro é a planta do
 * pavimento; os outros são níveis extras que o usuário pode criar no navegador.
 */
export function floorSubLevels(elements: ElementInfo[], levels: StoreyLevel[], storey: string): number[] {
  const { level, next } = levelOf(levels, storey);
  const members = new Set(floorOf(levels, storey)?.members ?? [storey]);
  const tops: { y: number; w: number }[] = [];
  for (const e of elements) {
    if (!e.storey || !members.has(e.storey) || !SLAB_TYPES.has(e.ifcType) || !e.bbox) continue;
    const top = e.bbox.max[1];
    const a = footprint(e);
    if (a < MIN_AREA || top < level - 1.2 || top > Math.min(next - 0.5, level + 1.8)) continue;
    tops.push({ y: top, w: a });
  }
  const g = groups(tops);
  const out = g.length <= 1 ? [level] : g.map((x) => x.y);
  const others = levels
    .filter((l) => l.name !== storey && members.has(l.name))
    .map((l) => l.level)
    .sort((a, b) => a - b);
  for (const y of others) if (!out.some((o) => Math.abs(o - y) <= TOL + 0.01)) out.push(y);
  return out;
}

/** Face inferior da laje de teto do pavimento (Y da cena), a partir do nível de piso dado. */
export function ceilingBase(elements: ElementInfo[], levels: StoreyLevel[], storey: string, floor: number): number {
  const { level, next } = levelOf(levels, storey);
  const hi = Math.max(next, floor + 2.2) + 1.2;
  const bottoms: { y: number; w: number }[] = [];
  for (const e of elements) {
    if (!CEILING_TYPES.has(e.ifcType) || !e.bbox) continue;
    const bottom = e.bbox.min[1];
    const a = footprint(e);
    if (a < MIN_AREA || bottom < floor + 1.8 || bottom > hi) continue;
    bottoms.push({ y: bottom, w: a });
  }
  // A laje de maior área (somada por nível) é a de teto do pavimento.
  const g = groups(bottoms).sort((a, b) => b.w - a.w)[0];
  if (g) return g.y;
  return Number.isFinite(next) && next > level ? next - 0.12 : floor + 2.8;
}

/** Faixa de visualização de uma planta de pavimento (null para as demais vistas). */
export function planRangeOf(view: ViewDef, elements: ElementInfo[], levels: StoreyLevel[]): PlanRange | undefined {
  // Ampliações e plantas à parte com o tipo escolhido na barra (piso, teto ou geral): mesma faixa da planta do pavimento.
  const p =
    parseFloorPlanId(view.id) ??
    ((view.kind === "ampliacao" || view.kind === "planta") && view.storey && view.planType && view.range ? { section: view.section, type: view.planType, storey: view.storey, sub: 0 } : null);
  if (!p) return detailRangeOf(view, elements, levels);
  const subs = floorSubLevels(elements, levels, p.storey);
  const floor = subs[Math.min(p.sub, subs.length - 1)];
  const r = rangeOf(view, p.type);
  if (p.type === "geral") {
    // Do piso até a face inferior da laje de teto (mais a folga), com o corte a 1,5 m do piso.
    const top = ceilingBase(elements, levels, p.storey, floor);
    return { type: "geral", base: floor, below: r.below, above: Math.max(GENERAL_CUT, top - floor) + r.above, cut: floor + GENERAL_CUT };
  }
  if (p.type === "teto") {
    const base = ceilingBase(elements, levels, p.storey, floor);
    // Automático: de 20 cm acima do piso até a laje.
    const below = r.below === RANGE_AUTO ? Math.max(0, base - floor - CEILING_RANGE_ABOVE_FLOOR) : r.below;
    return { type: "teto", base, below, above: r.above };
  }
  // Automático: até a face inferior da laje de piso.
  const below = r.below === RANGE_AUTO ? floor - floorSlabBottom(elements, floor) : r.below;
  return { type: p.type, base: floor, below, above: r.above };
}

/** Espessura assumida da laje de piso quando o modelo não tem laje no nível (m). */
const DEFAULT_FLOOR_SLAB = 0.2;

/** Face inferior da laje de piso (Y da cena): a laje de maior área com o topo no nível do piso (ou logo abaixo, sob o contrapiso). */
export function floorSlabBottom(elements: ElementInfo[], floor: number): number {
  const bottoms: { y: number; w: number }[] = [];
  for (const e of elements) {
    if (!SLAB_TYPES.has(e.ifcType) || !e.bbox) continue;
    const top = e.bbox.max[1];
    const a = footprint(e);
    if (a < MIN_AREA || top < floor - 0.25 || top > floor + TOL || e.bbox.min[1] >= floor - 0.02) continue;
    bottoms.push({ y: e.bbox.min[1], w: a });
  }
  const g = groups(bottoms).sort((a, b) => b.w - a.w)[0];
  return g ? Math.min(g.y, floor) : floor - DEFAULT_FLOOR_SLAB;
}

/** Profundidade padrão abaixo do piso (m) das ampliações, como na planta de piso. */
export const DETAIL_BELOW_FLOOR = 1.0;
export const detailDepthOf = (v: Pick<ViewDef, "cutHeight" | "viewDepth">) => v.viewDepth ?? (v.cutHeight ?? 1.2) + DETAIL_BELOW_FLOOR;

/**
 * Ampliações e plantas avulsas: corte na altura da vista, vista para baixo até a profundidade
 * (a partir do corte) e instalações até o limite superior (padrão: o pavimento de cima).
 */
function detailRangeOf(view: ViewDef, elements: ElementInfo[], levels: StoreyLevel[]): PlanRange | undefined {
  if ((view.kind !== "ampliacao" && view.kind !== "planta") || !view.storey) return undefined;
  const floor = floorSubLevels(elements, levels, view.storey)[0];
  const { next } = levelOf(levels, view.storey);
  const cut = view.cutHeight ?? 1.2;
  const depth = Math.max(0, detailDepthOf(view));
  const top = view.viewTop ?? Math.max(cut, next - floor - 0.05);
  return { type: "piso", base: floor, below: depth - cut, above: Math.max(top, cut), cut: floor + cut };
}

/** Níveis de um pavimento para o esquema (Y da cena): piso, forro (se houver), face inferior da laje e piso de cima. */
export interface StoreyScheme {
  floor: number;
  ceiling: number | null;
  slab: number;
  next: number;
}

export function storeyScheme(elements: ElementInfo[], levels: StoreyLevel[], storey: string): StoreyScheme {
  const floor = floorSubLevels(elements, levels, storey)[0];
  const slab = ceilingBase(elements, levels, storey, floor);
  const { next } = levelOf(levels, storey);
  // Forro: a face inferior mais comum (por área) dos forros entre o piso e a laje.
  const ceilings: { y: number; w: number }[] = [];
  for (const e of elements) {
    if (e.ifcType !== "IFCCOVERING" || !e.bbox || !/CEILING/i.test(e.predefinedType ?? "")) continue;
    const y = e.bbox.min[1];
    if (y > floor + 1.8 && y < slab - 0.05) ceilings.push({ y, w: footprint(e) });
  }
  const c = groups(ceilings).sort((a, b) => b.w - a.w)[0];
  return { floor, ceiling: c ? c.y : null, slab, next: Math.max(next, slab + 0.1) };
}
