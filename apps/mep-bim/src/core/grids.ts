// Eixos do projeto (IfcGrid): lidos do IFC (principal e vínculos) e desenhados nas plantas
// (linha traço-ponto com o círculo e o nome do eixo nas pontas) e nos cortes (linha vertical
// onde o eixo cruza o corte, com o círculo no topo).
import type { Prim } from "./plan/drawing";
import type { P2 } from "./plan/section";
import { clipSegmentPoly, insidePolygon } from "./plan/crop";
import { sameFloor } from "./floors";
import type { StoreyLevel } from "./points";

export interface GridAxis {
  /** GlobalId do IfcGrid + nome do eixo (identifica o eixo entre modelos). */
  key: string;
  /** Nome do eixo (AxisTag: "A", "1"…). */
  tag: string;
  /** Pontas em coordenadas do projeto (m), como os contornos dos ambientes. */
  a: P2;
  b: P2;
  /** Pavimento do IfcGrid (null: vale para todos). */
  storey: string | null;
}

const COLOR = "#333333";
const LAYER = "ANOT-EIXOS";

/** Raio do círculo do eixo (m na escala da vista). */
const bubbleR = (scale: number) => 4 * (scale / 1000);

function bubble(c: P2, tag: string, scale: number, plan = false): Prim[] {
  const m = scale / 1000;
  const R = bubbleR(scale);
  const grid = plan ? ("bubble" as const) : undefined;
  return [
    { t: "circle", c, r: R, weight: 0.25, fill: "#ffffff", layer: LAYER, color: COLOR, grid },
    { t: "text", p: c, text: tag, height: (tag.length > 2 ? 2.2 : 3) * m, anchor: "middle", layer: LAYER, color: COLOR, grid },
  ];
}

/** Planta: linha traço-ponto do eixo e um círculo com o nome em cada ponta. */
export function gridPlanPrims(axes: GridAxis[], scale: number): Prim[] {
  const out: Prim[] = [];
  const R = bubbleR(scale);
  for (const g of axes) {
    const len = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    if (len < 1e-6) continue;
    const u: P2 = [(g.b[0] - g.a[0]) / len, (g.b[1] - g.a[1]) / len];
    out.push({ t: "line", a: g.a, b: g.b, weight: 0.18, dashdot: true, layer: LAYER, color: COLOR, grid: { tag: g.tag, scale } });
    for (const [p, s] of [[g.a, -1], [g.b, 1]] as [P2, number][]) out.push(...bubble([p[0] + u[0] * R * s, p[1] + u[1] * R * s], g.tag, scale, true));
  }
  return out;
}

/**
 * Eixo de planta numa vista recortada: só o trecho que aparece no recorte, encurtado para que os
 * círculos com o nome caibam dentro dele (como no Revit, o eixo acompanha o recorte).
 */
export function cropGridLine(line: Extract<Prim, { t: "line" }>, poly: P2[]): Prim[] {
  const g = line.grid;
  if (!g || g === "bubble") return [];
  const pieces = clipSegmentPoly(line.a, line.b, poly);
  if (!pieces.length) return [];
  const [a, b] = pieces.reduce((x, y) => (Math.hypot(y[1][0] - y[0][0], y[1][1] - y[0][1]) > Math.hypot(x[1][0] - x[0][0], x[1][1] - x[0][1]) ? y : x));
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const R = bubbleR(g.scale);
  if (L < 1e-6) return [];
  const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  // O círculo cabe no recorte: centro e a volta (com folga) dentro do polígono.
  const fits = (c: P2) => Array.from({ length: 12 }, (_, i): P2 => [c[0] + 1.15 * R * Math.cos((i / 12) * 2 * Math.PI), c[1] + 1.15 * R * Math.sin((i / 12) * 2 * Math.PI)]).every((q) => insidePolygon(q, poly));
  const at = (t: number): P2 => [a[0] + u[0] * t, a[1] + u[1] * t];
  const N = 400;
  let t0 = -1;
  let t1 = -1;
  for (let i = 0; i <= N; i++) {
    const t = (L * i) / N;
    const p = at(t);
    if (fits([p[0] - u[0] * R, p[1] - u[1] * R])) {
      t0 = t;
      break;
    }
  }
  for (let i = N; i >= 0; i--) {
    const t = (L * i) / N;
    const p = at(t);
    if (fits([p[0] + u[0] * R, p[1] + u[1] * R])) {
      t1 = t;
      break;
    }
  }
  if (t0 < 0 || t1 < 0 || t1 - t0 < 2 * R) return [];
  const p0 = at(t0);
  const p1 = at(t1);
  return [
    { ...line, a: p0, b: p1 },
    ...bubble([p0[0] - u[0] * R, p0[1] - u[1] * R], g.tag, g.scale, true),
    ...bubble([p1[0] + u[0] * R, p1[1] + u[1] * R], g.tag, g.scale, true),
  ];
}

/** Parâmetro t (0..1 em a→b do corte) onde o eixo cruza o corte; null se não cruza. */
export function gridCrossing(g: GridAxis, a: P2, b: P2): number | null {
  const d1: P2 = [b[0] - a[0], b[1] - a[1]];
  const d2: P2 = [g.b[0] - g.a[0], g.b[1] - g.a[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  const l1 = Math.hypot(...d1);
  const l2 = Math.hypot(...d2);
  // Eixo paralelo (ou quase) ao corte: não aparece.
  if (!l1 || !l2 || Math.abs(den) / (l1 * l2) < 0.2) return null;
  const w: P2 = [g.a[0] - a[0], g.a[1] - a[1]];
  const t = (w[0] * d2[1] - w[1] * d2[0]) / den;
  const s = (w[0] * d1[1] - w[1] * d1[0]) / den;
  // O eixo é estendido um pouco além das pontas (como no Revit, a linha vale no prolongamento).
  const ext = 2 / l2;
  if (t < -1e-6 || t > 1 + 1e-6 || s < -ext || s > 1 + ext) return null;
  return t;
}

/**
 * Corte: linha vertical traço-ponto onde cada eixo cruza o corte, de `v0` a `v1` (cotas do
 * desenho), com o círculo e o nome acima. `L`: comprimento do corte no desenho.
 */
export function gridSectionPrims(axes: GridAxis[], a: P2, b: P2, L: number, v0: number, v1: number, scale: number): Prim[] {
  const out: Prim[] = [];
  const R = bubbleR(scale);
  const seen = new Set<string>();
  for (const g of axes) {
    const t = gridCrossing(g, a, b);
    if (t == null) continue;
    const u = t * L;
    const k = `${g.tag}|${Math.round(u * 100)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ t: "line", a: [u, v0], b: [u, v1], weight: 0.18, dashdot: true, layer: LAYER, color: COLOR });
    out.push(...bubble([u, v1 + R], g.tag, scale));
  }
  return out;
}

/** Eixos sem repetição (o mesmo eixo vindo do principal e de um vínculo). */
export function mergeGrids(...lists: GridAxis[][]): GridAxis[] {
  const seen = new Set<string>();
  const out: GridAxis[] = [];
  for (const l of lists)
    for (const g of l) {
      if (seen.has(g.key)) continue;
      seen.add(g.key);
      out.push(g);
    }
  return out;
}

/** Nomes dos eixos (para ocultar pelo nome), em ordem natural. */
export const gridTags = (axes: GridAxis[]): string[] => [...new Set(axes.map((g) => g.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

/**
 * Eixos que aparecem numa vista: sem os ocultos pelo nome; numa planta, só os do IfcGrid do
 * pavimento (o Revit exporta um IfcGrid por pavimento, e os de um andar não valem nos outros) e
 * os sem pavimento; sem repetir o mesmo eixo (mesmo nome e posição) vindo de vários IfcGrid.
 */
export function visibleGrids(axes: GridAxis[] | undefined, opts: { storey?: string | null; levels?: StoreyLevel[]; hidden?: (string[] | undefined)[] } = {}): GridAxis[] {
  if (!axes?.length) return [];
  const hidden = new Set(opts.hidden?.flatMap((h) => h ?? []) ?? []);
  let list = hidden.size ? axes.filter((g) => !hidden.has(g.tag)) : axes;
  if (opts.storey && opts.levels) {
    const own = list.filter((g) => g.storey && sameFloor(opts.levels!, g.storey, opts.storey));
    if (own.length) list = [...own, ...list.filter((g) => !g.storey)];
    else if (list.some((g) => g.storey)) {
      // Pavimento sem IfcGrid próprio: os eixos do IfcGrid de pavimento mais próximo abaixo (ou o primeiro).
      const levelOf = new Map(opts.levels.map((l) => [l.name, l.level]));
      const y = levelOf.get(opts.storey) ?? 0;
      const withLevel = list.filter((g) => g.storey && levelOf.has(g.storey));
      const below = withLevel.filter((g) => levelOf.get(g.storey!)! <= y + 1e-6).sort((a, b) => levelOf.get(b.storey!)! - levelOf.get(a.storey!)!);
      const pick = below[0]?.storey ?? withLevel.sort((a, b) => levelOf.get(a.storey!)! - levelOf.get(b.storey!)!)[0]?.storey;
      if (pick) list = list.filter((g) => !g.storey || sameFloor(opts.levels!, g.storey, pick));
    }
  }
  const seen = new Set<string>();
  const r = (v: number) => Math.round(v * 100);
  return list.filter((g) => {
    const [p, q] = g.a[0] < g.b[0] || (g.a[0] === g.b[0] && g.a[1] <= g.b[1]) ? [g.a, g.b] : [g.b, g.a];
    const k = `${g.tag}|${r(p[0])},${r(p[1])}|${r(q[0])},${r(q[1])}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
