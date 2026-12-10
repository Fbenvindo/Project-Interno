// Eixos do projeto (IfcGrid): lidos do IFC (principal e vínculos) e desenhados nas plantas
// (linha traço-ponto com o círculo e o nome do eixo nas pontas) e nos cortes (linha vertical
// onde o eixo cruza o corte, com o círculo no topo).
import type { Prim } from "./plan/drawing";
import type { P2 } from "./plan/section";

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

function bubble(c: P2, tag: string, scale: number): Prim[] {
  const m = scale / 1000;
  const R = bubbleR(scale);
  return [
    { t: "circle", c, r: R, weight: 0.25, fill: "#ffffff", layer: LAYER, color: COLOR },
    { t: "text", p: c, text: tag, height: (tag.length > 2 ? 2.2 : 3) * m, anchor: "middle", layer: LAYER, color: COLOR },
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
    out.push({ t: "line", a: g.a, b: g.b, weight: 0.18, dashdot: true, layer: LAYER, color: COLOR });
    for (const [p, s] of [[g.a, -1], [g.b, 1]] as [P2, number][]) out.push(...bubble([p[0] + u[0] * R * s, p[1] + u[1] * R * s], g.tag, scale));
  }
  return out;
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
