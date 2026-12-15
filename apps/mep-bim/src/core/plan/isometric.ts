// Isométrico das instalações hidráulicas de um ambiente: as tubulações (água fria, quente,
// esgoto…) desenhadas em perspectiva isométrica, em linha única na cor do sistema, com o
// diâmetro de cada trecho (e a declividade no esgoto), os pontos de utilização com o nome e a
// altura, os registros e os tês. Onde duas linhas se cruzam no desenho, a de trás é interrompida.
// Coordenadas do desenho: X = (x − y)·cos 30°, Y = (x + y)·sen 30° + z (IFC, metros, verdadeira
// grandeza nos três eixos), depois de girar a planta conforme o lado de onde se olha.
import { sameFloor } from "../floors";
import { COMPONENT_BY_ID } from "../library";
import type { CoordinateSystem } from "../math";
import { endInPoint, storeyAt, type PlacedPoint, type StoreyLevel } from "../points";
import { runFittings, runSegments, RUN_TYPE_BY_ID, segmentElementId, storeyProbeY, type Run } from "../runs";
import type { Discipline, Vec3 } from "../types";
import { boundsOf } from "./build";
import { LAYER_PREFIX, PEN, PRINT_COLOR, type LegendItem, type PlanDrawing, type Prim } from "./drawing";
import type { P2 } from "./section";

/** Lado de onde se olha (0 = sudoeste, 1 = noroeste, 2 = nordeste, 3 = sudeste; norte = +Y do projeto). */
export type IsoDir = 0 | 1 | 2 | 3;
export const ISO_DIR_LABEL: Record<IsoDir, string> = { 0: "sudoeste", 1: "noroeste", 2: "nordeste", 3: "sudeste" };

export interface IsoDef {
  /** Retângulo da planta (coordenadas do projeto) com as instalações do isométrico. */
  region: { min: P2; max: P2 };
  /** Sistemas incluídos (ex.: "Água Fria", "Água Quente", "Esgoto"). */
  systems: string[];
  dir: IsoDir;
}

/** Disciplinas de tubulação que entram em isométricos. */
export const ISO_DISCIPLINES: Discipline[] = ["hidraulica", "gas", "incendio"];

/** Cor de cada sistema no isométrico (os demais: cor da disciplina). */
export const ISO_SYSTEM_COLOR: Record<string, string> = {
  "Água Fria": "#1f5fbf",
  "Água Quente": "#c0392b",
  Esgoto: "#7a4b1e",
  "Águas Pluviais": "#138d90",
  Gás: "#a07c00",
};

export interface IsoInput {
  cs: CoordinateSystem;
  storeyLevels: StoreyLevel[];
  storey: string;
  points: PlacedPoint[];
  runs: Run[];
  iso: IsoDef;
  scale: number;
  name: string;
  labels?: { tags: boolean; sizes: boolean };
}

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
const fmt = (v: number) => v.toFixed(2).replace(".", ",");
const inRect = (p: P2, r: IsoDef["region"], tol = 0.05) => p[0] >= r.min[0] - tol && p[0] <= r.max[0] + tol && p[1] >= r.min[1] - tol && p[1] <= r.max[1] + tol;

/** Trecho de tubulação do pavimento cujo eixo passa pela região (algum vértice ou o meio de um segmento dentro dela). */
function runInRegion(run: Run, cs: CoordinateSystem, input: IsoInput): boolean {
  const lowest = Math.min(...run.vertices.map((v) => v[1]));
  if (!sameFloor(input.storeyLevels, storeyAt(storeyProbeY(run, lowest), input.storeyLevels), input.storey)) return false;
  const plan = run.vertices.map((v) => cs.worldToIfc(v));
  if (plan.some((p) => inRect([p[0], p[1]], input.iso.region))) return true;
  for (let i = 0; i + 1 < plan.length; i++) {
    const m: P2 = [(plan[i][0] + plan[i + 1][0]) / 2, (plan[i][1] + plan[i + 1][1]) / 2];
    if (inRect(m, input.iso.region)) return true;
  }
  return false;
}

/** Sistemas de tubulação presentes numa região do pavimento (para sugerir o conteúdo do isométrico). */
export function isoSystemsIn(input: Omit<IsoInput, "iso" | "scale" | "name"> & { region: IsoDef["region"] }): string[] {
  const iso: IsoDef = { region: input.region, systems: [], dir: 0 };
  const out = new Set<string>();
  for (const r of input.runs) {
    const t = RUN_TYPE_BY_ID[r.typeId];
    if (!t || !ISO_DISCIPLINES.includes(t.discipline)) continue;
    if (runInRegion(r, input.cs, { ...input, iso, scale: 50, name: "" })) out.add(r.system);
  }
  const order = Object.keys(ISO_SYSTEM_COLOR);
  return [...out].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
}

interface Seg {
  a: Vec3;
  b: Vec3;
  A: P2;
  B: P2;
  color: string;
  layer: string;
  id: number;
}

export function buildIsometric(input: IsoInput): PlanDrawing {
  const { cs, iso, scale } = input;
  const m = scale / 1000;
  const systems = new Set(iso.systems);
  const cx = (iso.region.min[0] + iso.region.max[0]) / 2;
  const cy = (iso.region.min[1] + iso.region.max[1]) / 2;
  const k = iso.dir;
  // Planta girada de k·90° em torno do centro da região; olha-se sempre do sudoeste.
  const rot = (x: number, y: number): P2 => {
    const dx = x - cx;
    const dy = y - cy;
    if (k === 1) return [-dy, dx];
    if (k === 2) return [-dx, -dy];
    if (k === 3) return [dy, -dx];
    return [dx, dy];
  };
  /** Cena → IFC girado (x, y na planta, z cota). */
  const local = (v: Vec3): Vec3 => {
    const p = cs.worldToIfc(v);
    const [x, y] = rot(p[0], p[1]);
    return [x, y, p[2]];
  };
  const proj = (q: Vec3): P2 => [(q[0] - q[1]) * COS30, (q[0] + q[1]) * SIN30 + q[2]];
  /** Profundidade (maior = mais longe do observador, que olha para +x, +y e para baixo). */
  const depth = (q: Vec3) => q[0] + q[1] - q[2];
  const level = input.storeyLevels.find((s) => s.name === input.storey)?.level ?? 0;

  const runs = input.runs.filter((r) => {
    const t = RUN_TYPE_BY_ID[r.typeId];
    return !!t && ISO_DISCIPLINES.includes(t.discipline) && systems.has(r.system) && runInRegion(r, cs, input);
  });
  const colorOf = (system: string, d: Discipline) => ISO_SYSTEM_COLOR[system] ?? PRINT_COLOR[d];

  const prims: Prim[] = [];
  const texts: Prim[] = [];
  const legend = new Map<string, LegendItem>();
  const segs: Seg[] = [];
  const sizeLabels: { seg: number; text: string; vertical: boolean; color: string; layer: string }[] = [];
  const textH = 1.8 * m;

  for (const run of runs) {
    const t = RUN_TYPE_BY_ID[run.typeId];
    const color = colorOf(run.system, t.discipline);
    const prefix = LAYER_PREFIX[t.discipline];
    if (!legend.has(run.system)) legend.set(run.system, { group: "infra", key: `iso-${run.system}`, label: run.system, color, prims: [{ t: "line", a: [-4, 0], b: [4, 0] }] });
    runSegments(run).forEach((sg, i) => {
      if (sg.length < 1e-4) return;
      const a = local(sg.start);
      const b = local(sg.end);
      segs.push({ a, b, A: proj(a), B: proj(b), color, layer: `${prefix}-ISO`, id: segmentElementId(run.id, i) });
      if (input.labels?.sizes === false) return;
      const vertical = Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-3;
      sizeLabels.push({ seg: segs.length - 1, text: `${run.size.label}${run.slope && !vertical ? ` i=${String(run.slope).replace(".", ",")}%` : ""}`, vertical, color, layer: `${prefix}-ISO-TEXTOS` });
    });
  }

  // ---- Cruzamentos: a linha de trás é interrompida ------------------------------------------
  const gaps = segs.map(() => [] as number[]);
  /** Cruzamentos na tela (os rótulos fogem deles). */
  const crossings: P2[] = [];
  const gap = 1.3 * m;
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i];
      const q = segs[j];
      const r: P2 = [s.B[0] - s.A[0], s.B[1] - s.A[1]];
      const d: P2 = [q.B[0] - q.A[0], q.B[1] - q.A[1]];
      const den = r[0] * d[1] - r[1] * d[0];
      if (Math.abs(den) < 1e-12) continue;
      const w: P2 = [q.A[0] - s.A[0], q.A[1] - s.A[1]];
      const tS = (w[0] * d[1] - w[1] * d[0]) / den;
      const tQ = (w[0] * r[1] - w[1] * r[0]) / den;
      const lS = Math.hypot(...r);
      const lQ = Math.hypot(...d);
      // Só cruzamentos de verdade (longe das pontas, onde os trechos se ligam).
      const edge = 1.5 * m;
      if (tS * lS < edge || (1 - tS) * lS < edge || tQ * lQ < edge || (1 - tQ) * lQ < edge) continue;
      const at = (g: Seg, t: number): Vec3 => [g.a[0] + (g.b[0] - g.a[0]) * t, g.a[1] + (g.b[1] - g.a[1]) * t, g.a[2] + (g.b[2] - g.a[2]) * t];
      const dS = depth(at(s, tS));
      const dQ = depth(at(q, tQ));
      crossings.push([s.A[0] + r[0] * tS, s.A[1] + r[1] * tS]);
      if (Math.abs(dS - dQ) < 1e-3) continue;
      if (dS > dQ) gaps[i].push(tS);
      else gaps[j].push(tQ);
    }
  segs.forEach((s, i) => {
    const L = Math.hypot(s.B[0] - s.A[0], s.B[1] - s.A[1]);
    const cuts = gaps[i].sort((x, y) => x - y);
    let t0 = 0;
    const lerp = (t: number): P2 => [s.A[0] + (s.B[0] - s.A[0]) * t, s.A[1] + (s.B[1] - s.A[1]) * t];
    const base = { weight: PEN.infra, layer: s.layer, color: s.color, id: s.id };
    for (const c of cuts) {
      const h = gap / L;
      if (c - h > t0) prims.push({ t: "line", a: lerp(t0), b: lerp(c - h), ...base });
      t0 = Math.max(t0, c + h);
    }
    if (t0 < 1) prims.push({ t: "line", a: lerp(t0), b: lerp(1), ...base });
  });

  // ---- Diâmetros (e declividade): no ponto do trecho mais longe dos cruzamentos e de outros rótulos.
  const used: P2[] = [];
  for (const l of sizeLabels) {
    const s = segs[l.seg];
    const L = Math.hypot(s.B[0] - s.A[0], s.B[1] - s.A[1]);
    if (L < 7 * m) continue;
    const lerp = (t: number): P2 => [s.A[0] + (s.B[0] - s.A[0]) * t, s.A[1] + (s.B[1] - s.A[1]) * t];
    let best: P2 = lerp(0.5);
    let bestScore = -Infinity;
    for (const t of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85]) {
      const q = lerp(t);
      const near = Math.min(Infinity, ...crossings.map((c) => Math.hypot(c[0] - q[0], c[1] - q[1]) / 4), ...used.map((c) => Math.hypot(c[0] - q[0], c[1] - q[1]) / 8));
      const score = Math.min(near / m, 1) - Math.abs(t - 0.5) * 0.2;
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = q;
      }
    }
    used.push(best);
    const base = { height: textH, layer: l.layer, color: l.color, id: s.id };
    if (l.vertical) {
      texts.push({ t: "text", p: [best[0] + 1.2 * m, best[1]], text: l.text, anchor: "start", ...base });
      continue;
    }
    let ang = Math.atan2(s.B[1] - s.A[1], s.B[0] - s.A[0]);
    if (ang > Math.PI / 2 + 1e-6) ang -= Math.PI;
    if (ang <= -Math.PI / 2 + 1e-6) ang += Math.PI;
    const off = 1.1 * m;
    texts.push({ t: "text", p: [best[0] - Math.sin(ang) * off, best[1] + Math.cos(ang) * off], text: l.text, anchor: "middle", angle: ang, ...base });
  }

  // ---- Tês --------------------------------------------------------------------------------
  const runIds = new Set(runs.map((r) => r.id));
  for (const f of runFittings(input.runs)) {
    if (f.kind !== "te" || !runIds.has(f.runId)) continue;
    const t = RUN_TYPE_BY_ID[f.typeId];
    prims.push({ t: "circle", c: proj(local(f.position)), r: 0.55 * m, weight: PEN.fino, fill: colorOf(f.system, t.discipline), layer: `${LAYER_PREFIX[t.discipline]}-ISO`, color: colorOf(f.system, t.discipline) });
  }

  // ---- Pontos e registros -------------------------------------------------------------------
  const ends = runs.flatMap((r) => [r.vertices[0], r.vertices[r.vertices.length - 1]].map((v) => ({ v, run: r })));
  const placedLabels: P2[] = [];
  for (const p of input.points) {
    const def = COMPONENT_BY_ID[p.componentId];
    if (!def || !ISO_DISCIPLINES.includes(def.discipline)) continue;
    if (p.storey && !sameFloor(input.storeyLevels, p.storey, input.storey)) continue;
    const pl = cs.worldToIfc(p.position);
    if (!inRect([pl[0], pl[1]], iso.region)) continue;
    const hits = ends.filter((e) => endInPoint(e.v, p, def));
    // Entra se é de um sistema do isométrico ou se uma tubulação do isométrico chega nele.
    if (!hits.length && !systems.has(p.system)) continue;
    const system = hits[0]?.run.system ?? p.system;
    const color = colorOf(system, def.discipline);
    const prefix = LAYER_PREFIX[def.discipline];
    const anchor3 = hits.length ? local(hits[0].v) : local(p.position);
    const c = proj(anchor3);
    const valve = def.ifcType === "IFCVALVE";
    if (valve) {
      // Registro: dois triângulos opostos ao longo da tubulação mais próxima.
      let dir: P2 = [COS30, SIN30];
      let best = Infinity;
      for (const s of segs) {
        const ab: P2 = [s.B[0] - s.A[0], s.B[1] - s.A[1]];
        const l2 = ab[0] ** 2 + ab[1] ** 2;
        if (l2 < 1e-12) continue;
        const tt = Math.max(0, Math.min(1, ((c[0] - s.A[0]) * ab[0] + (c[1] - s.A[1]) * ab[1]) / l2));
        const dd = Math.hypot(s.A[0] + ab[0] * tt - c[0], s.A[1] + ab[1] * tt - c[1]);
        if (dd < best) {
          best = dd;
          const l = Math.sqrt(l2);
          dir = [ab[0] / l, ab[1] / l];
        }
      }
      const u: P2 = [dir[0] * 1.6 * m, dir[1] * 1.6 * m];
      const n: P2 = [-dir[1] * 1.1 * m, dir[0] * 1.1 * m];
      for (const sgn of [1, -1])
        prims.push({
          t: "poly",
          pts: [c, [c[0] + sgn * u[0] + n[0], c[1] + sgn * u[1] + n[1]], [c[0] + sgn * u[0] - n[0], c[1] + sgn * u[1] - n[1]]],
          closed: true,
          weight: PEN.simbolo,
          fill: color,
          layer: `${prefix}-ISO`,
          color,
          id: p.id,
        });
      if (!legend.has("iso-registro")) legend.set("iso-registro", { key: "iso-registro", label: "Registro", color: "#333333", prims: [{ t: "poly", pts: [[0, 0], [-3, 2], [-3, -2]], closed: true, fill: true }, { t: "poly", pts: [[0, 0], [3, 2], [3, -2]], closed: true, fill: true }] });
    } else prims.push({ t: "circle", c, r: 0.7 * m, weight: PEN.simbolo, fill: "#ffffff", layer: `${prefix}-ISO`, color, id: p.id });
    if (input.labels?.tags === false) continue;
    // Nome e altura do ponto (acima do piso), numa chamada inclinada que evita outras chamadas.
    const h = anchor3[2] - (cs.worldToIfc([0, level, 0])[2]);
    const name = valve ? `${def.label} ${p.tag}` : def.label;
    let tip: P2 = [c[0] + 5 * m, c[1] + 5 * m];
    for (let tries = 0; tries < 6 && placedLabels.some((q) => Math.abs(q[0] - tip[0]) < 18 * m && Math.abs(q[1] - tip[1]) < 4.5 * m); tries++) tip = [tip[0], tip[1] + 4.5 * m];
    placedLabels.push(tip);
    const tl = { layer: `${prefix}-ISO-TEXTOS`, color, id: p.id };
    prims.push({ t: "poly", pts: [c, tip, [tip[0] + 14 * m, tip[1]]], closed: false, weight: PEN.fino, ...tl });
    texts.push({ t: "text", p: [tip[0] + 0.5 * m, tip[1] + 0.8 * m], text: name, height: textH, anchor: "start", ...tl });
    texts.push({ t: "text", p: [tip[0] + 0.5 * m, tip[1] - 2.4 * m], text: `h=${fmt(h)} m`, height: textH * 0.9, anchor: "start", ...tl });
  }

  // ---- Indicação do norte (eixos da planta em isométrico) ---------------------------------------
  const all = [...prims, ...texts];
  const b = boundsOf(all);
  if (b) {
    const o: P2 = [b.min[0] - 6 * m, b.min[1] - 6 * m];
    // Norte do projeto (+Y) depois do giro.
    const [nx, ny] = rot(cx, cy + 1);
    const nd = proj([nx, ny, 0]);
    const l = Math.hypot(...nd) || 1;
    const tip: P2 = [o[0] + (nd[0] / l) * 8 * m, o[1] + (nd[1] / l) * 8 * m];
    const base = { layer: "ANOT-NORTE", color: "#374151" };
    prims.push({ t: "line", a: o, b: tip, weight: 0.25, ...base });
    prims.push({ t: "text", p: [tip[0] + (nd[0] / l) * 2 * m, tip[1] + (nd[1] / l) * 2 * m - 1 * m], text: "N", height: 2.2 * m, anchor: "middle", ...base });
  }

  const out = [...prims, ...texts];
  return { prims: out, bounds: boundsOf(out), legend: [...legend.values()], scale, storey: input.storey, cutHeight: 0 };
}
