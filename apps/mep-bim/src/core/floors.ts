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

/** Andares do modelo, de baixo para cima. */
export function floorGroups(levels: StoreyLevel[]): FloorGroup[] {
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
