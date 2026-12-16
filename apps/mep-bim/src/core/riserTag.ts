// TAG de prumada: círculo com o nome da prumada em cima e o diâmetro embaixo, separados por uma
// linha horizontal, e a linha de chamada até a prumada. A seta indica o sentido no pavimento:
// subida (seta chegando ao círculo), descida (seta na ponta da prumada) ou passagem (as duas).
import type { P2 } from "./plan/section";
import type { Run } from "./runs";
import type { Vec3 } from "./types";

export type RiserDir = "subida" | "descida" | "passagem";

/** Prumada vinculada: trecho, segmento vertical e GlobalId (no arquivo: os ids mudam ao reabrir). */
export interface RiserRef {
  run: number;
  index: number;
  guid?: string;
}

const isVertical = (a: Vec3, b: Vec3) =>
  Math.hypot(b[0] - a[0], b[2] - a[2]) < 0.001 && Math.abs(b[1] - a[1]) > 0.01;

/** Segmentos verticais de um trecho que aparecem no pavimento (faixa [base, topo] da cena). */
function verticalsIn(run: Run, band: [number, number]): number[] {
  const out: number[] = [];
  for (let i = 0; i < run.vertices.length - 1; i++) {
    const a = run.vertices[i];
    const b = run.vertices[i + 1];
    if (!isVertical(a, b)) continue;
    const lo = Math.min(a[1], b[1]);
    const hi = Math.max(a[1], b[1]);
    if (hi > band[0] + 0.05 && lo < band[1] - 0.05) out.push(i);
  }
  return out;
}

/** Prumada mais próxima do clique (até `tol` m em planta) no pavimento. */
export function riserAt(
  runs: Run[],
  p: P2,
  band: [number, number],
  plan: (v: Vec3) => P2,
  tol = 0.3,
): RiserRef | null {
  let best: RiserRef | null = null;
  let bestD = tol;
  for (const r of runs)
    for (const i of verticalsIn(r, band)) {
      const q = plan(r.vertices[i]);
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < bestD)
        ((bestD = d), (best = { run: r.id, index: i, guid: r.guid }));
    }
  return best;
}

/**
 * Sentido da prumada no pavimento: passa (continua abaixo e acima), desce (continua abaixo),
 * sobe (continua acima); dentro do pavimento, pelo trecho horizontal ao qual se liga.
 */
export function riserDirection(
  run: Run,
  index: number,
  band: [number, number],
): RiserDir {
  const a = run.vertices[index];
  const b = run.vertices[index + 1];
  const lo = Math.min(a[1], b[1]);
  const hi = Math.max(a[1], b[1]);
  const below = lo < band[0] - 0.05;
  const above = hi > band[1] - 0.05;
  if (below && above) return "passagem";
  if (below) return "descida";
  if (above) return "subida";
  // Ligada a um trecho horizontal: sobe se a outra ponta está acima da ligação.
  const prevH = index > 0 && !isVertical(run.vertices[index - 1], a);
  const shared = prevH ? a : b;
  const other = shared === a ? b : a;
  return other[1] > shared[1] ? "subida" : "descida";
}

/** Diâmetro escrito na TAG: "Ø50" para bitolas numéricas; senão a bitola como está. */
export const riserDiameter = (run: Run) =>
  /^\d+([.,]\d+)?$/.test(run.size.label.trim())
    ? `Ø${run.size.label.trim()}`
    : run.size.label.trim();

/** Ponto da prumada na planta. */
export const riserPoint = (
  run: Run,
  index: number,
  plan: (v: Vec3) => P2,
): P2 => plan(run.vertices[index]);

/** Dados atuais da prumada vinculada (null: trecho apagado ou sem prumada no pavimento). */
export function riserInfo(
  runs: Run[],
  ref: RiserRef,
  band: [number, number],
  plan: (v: Vec3) => P2,
): { p: P2; name: string; diam: string; dir: RiserDir; index: number; pr: number } | null {
  const run = runs.find((r) => r.id === ref.run);
  if (!run) return null;
  const vs = verticalsIn(run, band);
  if (!vs.length) return null;
  const index = vs.includes(ref.index) ? ref.index : vs[0];
  return {
    p: riserPoint(run, index, plan),
    name: run.tag,
    diam: riserDiameter(run),
    dir: riserDirection(run, index, band),
    index,
    pr: run.size.width / 2000,
  };
}

// ---- Desenho (m de modelo; tamanhos em mm de papel) -------------------------------------------

export const RISER_TAG_TEXT_MM = 2.5;
export const RISER_TAG_PEN_MM = 0.25;
const ARROW_LEN_MM = 2.2;
const ARROW_HALF_MM = 0.8;
/** Raio do símbolo da prumada na planta (mm de papel): a chamada para na borda dele. */
export const RISER_SYMBOL_R_MM = 1.1;

/** Raio do círculo (mm de papel) para caber nome e diâmetro (até 4 caracteres cada) com folga. */
export function riserTagRadiusMm(
  name: string,
  diam: string,
  h = RISER_TAG_TEXT_MM,
): number {
  const w = Math.max(name.length, diam.length, 3) * h * 0.66;
  const top = 0.6 + h + 0.4; // da linha do meio ao topo do texto
  return Math.max(4.5, Math.hypot(w / 2 + 0.5, top));
}

export interface RiserTagGeometry {
  center: P2;
  r: number;
  h: number;
  /** Linha do meio do círculo. */
  mid: [P2, P2];
  nameAt: P2;
  diamAt: P2;
  /** Linha de chamada: da borda do círculo até a prumada. */
  leader: [P2, P2];
  /** Setas (triângulos cheios). */
  arrows: P2[][];
}

export function riserTagGeometry(
  e: { p: P2; at: P2; name: string; diam: string; dir: RiserDir; pr?: number },
  scale: number,
): RiserTagGeometry {
  const m = scale / 1000;
  const h = RISER_TAG_TEXT_MM * m;
  const r = riserTagRadiusMm(e.name, e.diam) * m;
  const c = e.at;
  const dx = e.p[0] - c[0];
  const dy = e.p[1] - c[1];
  const L = Math.hypot(dx, dy) || 1;
  const u: P2 = [dx / L, dy / L];
  const edge: P2 = [c[0] + u[0] * r, c[1] + u[1] * r];
  // A chamada não vai ao centro da prumada: para na borda do símbolo (ou do tubo, se maior).
  const rp = Math.max(RISER_SYMBOL_R_MM * m, e.pr ?? 0);
  const end: P2 = [e.p[0] - u[0] * rp, e.p[1] - u[1] * rp];
  const arrow = (tip: P2, dir: P2): P2[] => {
    const base: P2 = [
      tip[0] - dir[0] * ARROW_LEN_MM * m,
      tip[1] - dir[1] * ARROW_LEN_MM * m,
    ];
    const n: P2 = [-dir[1] * ARROW_HALF_MM * m, dir[0] * ARROW_HALF_MM * m];
    return [
      tip,
      [base[0] + n[0], base[1] + n[1]],
      [base[0] - n[0], base[1] - n[1]],
    ];
  };
  const arrows: P2[][] = [];
  const outside = L > r + rp + 1e-9;
  // Subida: seta chegando ao círculo; descida: seta na prumada; passagem: as duas.
  if (outside && (e.dir === "subida" || e.dir === "passagem"))
    arrows.push(arrow(edge, [-u[0], -u[1]]));
  if (outside && (e.dir === "descida" || e.dir === "passagem"))
    arrows.push(arrow(end, u));
  const textOff = 0.6 * m + h / 2;
  return {
    center: c,
    r,
    h,
    mid: [
      [c[0] - r, c[1]],
      [c[0] + r, c[1]],
    ],
    nameAt: [c[0], c[1] + textOff],
    diamAt: [c[0], c[1] - textOff],
    leader: [outside ? edge : end, end],
    arrows,
  };
}
