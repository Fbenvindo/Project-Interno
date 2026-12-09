// Pavimentos do projeto a partir dos pavimentos (IfcBuildingStorey) do modelo. O Revit costuma
// ter vários níveis para o mesmo andar ("TÉRREO - ACABADO", "TÉRREO (OSSO)", "TÉRREO FORRO"):
// eles viram um só pavimento ("TÉRREO"), com um pavimento principal (o de piso acabado) que
// recebe as plantas, os pontos e as anotações. Os demais níveis do andar ficam disponíveis como
// níveis extras da planta (criados pelo usuário no navegador).
import type { StoreyLevel } from "./points";

export interface FloorGroup {
  /** Nome do pavimento (sem o sufixo de nível: "TÉRREO"). */
  name: string;
  /** Pavimento do modelo que representa o andar (plantas, pontos e anotações). */
  principal: string;
  /** Todos os pavimentos do modelo que são este andar (o principal primeiro). */
  members: string[];
  /** Cota do pavimento principal (Y da cena). */
  level: number;
}

/** Sufixos de nível (o mesmo andar): ordem de preferência para o principal. */
const SUFFIXES: { re: string; rank: number }[] = [
  { re: "piso acabado|n[ií]vel acabado|acabado|acab\\.?|ffl|arq(uitetura)?|piso", rank: 1 },
  { re: "osso|bruto|estrutura(l)?|est\\.?|laje|ssl|tos", rank: 2 },
  { re: "forro|teto|cobertura do forro", rank: 3 },
];
const SUFFIX_RE = new RegExp(`^(.*?\\S)[\\s\\-–—_/.,:(\\[]+(${SUFFIXES.map((s) => s.re).join("|")})[\\s)\\].]*$`, "i");

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s\-–—_]+/g, " ")
    .trim();

/** Nome base do pavimento e o tipo do nível (0: sem sufixo; 1: acabado; 2: osso; 3: forro). */
export function storeyBase(name: string): { base: string; rank: number } {
  const m = SUFFIX_RE.exec(name.trim());
  if (!m) return { base: name.trim(), rank: 0 };
  const suffix = fold(m[2]);
  const rank = SUFFIXES.find((s) => new RegExp(`^(${s.re})$`, "i").test(suffix))?.rank ?? 1;
  return { base: m[1].replace(/[\s\-–—_/.,:(\[]+$/, "").trim() || name.trim(), rank };
}

/** Diferença máxima (m) entre os níveis do mesmo andar (osso, acabado e forro). */
const MAX_SPAN = 4.5;

const cache = new WeakMap<StoreyLevel[], FloorGroup[]>();

/** Agrupamento definido para o modelo aberto (análise do conteúdo + ajustes do usuário). */
const registry = new WeakMap<StoreyLevel[], FloorGroup[]>();
/** Passa a valer o agrupamento dado para os níveis deste modelo (plantas, pontos, filtros). */
export function setFloorGroups(levels: StoreyLevel[], groups: FloorGroup[]): void {
  registry.set(levels, groups);
}

/** Andares do modelo, de baixo para cima. */
export function floorGroups(levels: StoreyLevel[]): FloorGroup[] {
  const set = registry.get(levels);
  if (set) return set;
  return nameGroups(levels);
}

/** Agrupamento só pelos nomes (sufixos ACABADO/OSSO/FORRO…), quando não há o conteúdo do modelo. */
function nameGroups(levels: StoreyLevel[]): FloorGroup[] {
  const hit = cache.get(levels);
  if (hit) return hit;
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  const groups: { key: string; items: (StoreyLevel & { rank: number; base: string })[] }[] = [];
  for (const s of sorted) {
    const { base, rank } = storeyBase(s.name);
    const key = fold(base);
    const g = groups.find((x) => x.key === key && s.level - x.items[0].level <= MAX_SPAN);
    if (g) g.items.push({ ...s, rank, base });
    else groups.push({ key, items: [{ ...s, rank, base }] });
  }
  const out = groups.map(({ items }) => {
    // Principal: sem sufixo ou "acabado"; empate, o mais baixo.
    const p = [...items].sort((a, b) => (a.rank || 1) - (b.rank || 1) || a.rank - b.rank || a.level - b.level)[0];
    return {
      name: items.length > 1 ? p.base : p.name,
      principal: p.name,
      members: [p.name, ...items.filter((i) => i !== p).map((i) => i.name)],
      level: p.level,
    };
  });
  cache.set(levels, out);
  return out;
}

/** Andar de um pavimento do modelo. */
export function floorOf(levels: StoreyLevel[], storey: string): FloorGroup | null {
  return floorGroups(levels).find((g) => g.members.includes(storey)) ?? null;
}

/** Pavimento principal do andar de um pavimento (o próprio, se não houver agrupamento). */
export const principalOf = (levels: StoreyLevel[], storey: string) => floorOf(levels, storey)?.principal ?? storey;

/** Os dois pavimentos do modelo são o mesmo andar? */
export function sameFloor(levels: StoreyLevel[], a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return a === b;
  if (a === b) return true;
  const g = floorOf(levels, a);
  return !!g && g.members.includes(b);
}

/** Nome do andar de um pavimento do modelo ("TÉRREO" para "TÉRREO - ACABADO"). */
export const floorName = (levels: StoreyLevel[], storey: string) => floorOf(levels, storey)?.name ?? storey;

// ---- Análise pelo conteúdo do modelo -----------------------------------------------------------

/** Pé-direito mínimo (m) entre dois pavimentos de verdade; mais perto que isso é o mesmo andar. */
const MIN_FLOOR_HEIGHT = 2.2;
/** Fração do maior conteúdo para um nível contar como pavimento (paredes e laje de piso). */
const MAIN_SHARE = 0.12;

interface FloorElement {
  storey?: string | null;
  ifcType: string;
  bbox?: { min: [number, number, number] | number[]; max: [number, number, number] | number[] } | null;
}

/**
 * Conteúdo de pavimento de cada nível: comprimento das paredes que nascem nele (m) e metade da
 * área das lajes de piso (m²) com topo no nível. Forros, níveis de referência ("Nível 37"),
 * terraplanagem e níveis de acabamento quase não têm isso.
 */
export function floorEvidence(levels: StoreyLevel[], elements: FloorElement[]): Map<string, number> {
  const lv = new Map(levels.map((l) => [l.name, l.level]));
  const out = new Map(levels.map((l) => [l.name, 0]));
  for (const e of elements) {
    if (!e.storey || !e.bbox || !lv.has(e.storey)) continue;
    const y = lv.get(e.storey)!;
    const [x0, y0, z0] = e.bbox.min;
    const [x1, y1, z1] = e.bbox.max;
    let v = 0;
    if (e.ifcType.startsWith("IFCWALL")) {
      if (y1 - y0 < 1.2 || y0 < y - 0.6 || y0 > y + 0.6) continue;
      v = Math.max(x1 - x0, z1 - z0);
    } else if (e.ifcType.startsWith("IFCSLAB")) {
      if (y1 < y - 0.6 || y1 > y + 0.4) continue;
      v = ((x1 - x0) * (z1 - z0)) / 2;
    } else continue;
    out.set(e.storey, out.get(e.storey)! + v);
  }
  return out;
}

/**
 * Andares do modelo pelo conteúdo (não pelo nome): os níveis com paredes e lajes de piso são os
 * pavimentos; os demais (forro, níveis de referência, osso/acabado a poucos centímetros) entram no
 * pavimento logo abaixo. Dois pavimentos a menos de 2,2 m são o mesmo andar. `manual`: ajustes do
 * usuário (nível → pavimento do modelo cujo andar ele passa a integrar; "" = andar próprio).
 */
export function analyzeFloors(levels: StoreyLevel[], elements: FloorElement[], manual: Record<string, string> = {}): FloorGroup[] {
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  if (!sorted.length) return [];
  const ev = floorEvidence(sorted, elements);
  const max = Math.max(...ev.values());
  if (max <= 0) return applyManual(nameGroups(levels), sorted, manual);
  // Pavimentos de verdade, de baixo para cima; os muito próximos viram um só (o de mais conteúdo manda).
  const mains: { principal: StoreyLevel; members: StoreyLevel[] }[] = [];
  for (const s of sorted) {
    if ((ev.get(s.name) ?? 0) < max * MAIN_SHARE) continue;
    const last = mains[mains.length - 1];
    if (last && s.level - last.members[0].level < MIN_FLOOR_HEIGHT) {
      last.members.push(s);
      if ((ev.get(s.name) ?? 0) > (ev.get(last.principal.name) ?? 0)) last.principal = s;
    } else mains.push({ principal: s, members: [s] });
  }
  // Demais níveis: no pavimento logo abaixo (até 30 cm acima conta como o mesmo, ex.: osso sob o acabado);
  // abaixo de todos: no primeiro, se estiver a menos de 2,2 m; senão, andar próprio.
  const lone: { principal: StoreyLevel; members: StoreyLevel[] }[] = [];
  for (const s of sorted) {
    if (mains.some((m) => m.members.includes(s))) continue;
    let host: (typeof mains)[number] | undefined;
    for (const m of mains) if (m.members[0].level <= s.level + 0.3) host = m;
    if (!host && mains.length && mains[0].members[0].level - s.level < MIN_FLOOR_HEIGHT) host = mains[0];
    if (host) host.members.push(s);
    else lone.push({ principal: s, members: [s] });
  }
  const groups = [...lone, ...mains]
    .map(({ principal, members }) => toGroup(principal, members))
    .sort((a, b) => a.level - b.level);
  return applyManual(groups, sorted, manual);
}

function toGroup(principal: StoreyLevel, members: StoreyLevel[]): FloorGroup {
  const others = members.filter((m) => m !== principal).sort((a, b) => a.level - b.level);
  // Nome: o do principal sem sufixo; se outro nível tem um nome que começa o dele ("TÉRREO" e
  // "TÉRREO (ACADEMIA)"), o mais curto.
  const base = storeyBase(principal.name).base;
  const shorter = members
    .map((m) => storeyBase(m.name).base)
    .filter((b) => b.length < base.length && fold(base).startsWith(fold(b)) && b.trim().length >= 3)
    .sort((a, b) => a.length - b.length)[0];
  return { name: others.length ? (shorter ?? base) : principal.name, principal: principal.name, members: [principal.name, ...others.map((m) => m.name)], level: principal.level };
}

/** Ajustes do usuário: o nível sai do seu andar e entra no andar do pavimento indicado (ou fica sozinho). */
function applyManual(groups: FloorGroup[], sorted: StoreyLevel[], manual: Record<string, string>): FloorGroup[] {
  const entries = Object.entries(manual).filter(([s]) => sorted.some((l) => l.name === s));
  if (!entries.length) return groups;
  const byName = new Map(sorted.map((l) => [l.name, l]));
  let sets = groups.map((g) => ({ principal: g.principal, members: g.members.map((m) => byName.get(m)!).filter(Boolean) }));
  for (const [storey, target] of entries) {
    const st = byName.get(storey)!;
    sets = sets.map((g) => ({ ...g, members: g.members.filter((m) => m !== st) })).filter((g) => g.members.length);
    // Saiu o principal: o mais baixo dos que ficaram assume.
    sets = sets.map((g) => (g.members.some((m) => m.name === g.principal) ? g : { ...g, principal: [...g.members].sort((a, b) => a.level - b.level)[0].name }));
    const host = target ? sets.find((g) => g.members.some((m) => m.name === target)) : undefined;
    if (host) host.members.push(st);
    else sets.push({ principal: st.name, members: [st] });
  }
  return sets.map((g) => toGroup(byName.get(g.principal)!, g.members)).sort((a, b) => a.level - b.level);
}
