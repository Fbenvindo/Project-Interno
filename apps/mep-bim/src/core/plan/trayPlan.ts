// Eletrocalhas e perfilados em planta: o contorno de todas as bandejas juntas (curvas, tês,
// cruzetas e cruzamentos saem do próprio encontro das faixas), com os cantos internos
// arredondados na eletrocalha (raio da peça, como no 3D) e em meia-esquadria no perfilado.
// Simbólica e real usam o mesmo desenho: a simbólica leva a linha de centro e a cor da
// disciplina; a real, a cor do material. Eletrodutos que chegam na bandeja param na parede
// dela, com a saída lateral.

import { RUN_TYPE_BY_ID, segmentElementId, type Run } from "../runs";
import { trayBendRadius } from "../bandejamento";
import type { Vec3 } from "../types";
import { chainSegments, type P2 } from "./section";
import { pointInPolygon } from "../spaces";
import { PEN, type Prim } from "./drawing";

const EPS = 1e-4;

/** Opacidade do fundo da eletrocalha na planta (o perfilado não tem fundo). */
export const TRAY_FILL_OPACITY = 0.5;

export const isTray = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "CABLETRAYSEGMENT";

export interface TrayBand {
  poly: P2[];
  runId: number;
  /** Cota do eixo (m) e meia altura: bandejas em cotas diferentes não se juntam. */
  y: number;
  half: number;
  /** Raio dos cantos internos (m); 0: meia-esquadria. */
  radius: number;
  box: [number, number, number, number];
}

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
const len = (a: P2) => Math.hypot(a[0], a[1]);
const norm = (a: P2): P2 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const bbox = (pts: P2[]): [number, number, number, number] => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts)
    ((x0 = Math.min(x0, x)),
      (y0 = Math.min(y0, y)),
      (x1 = Math.max(x1, x)),
      (y1 = Math.max(y1, y)));
  return [x0, y0, x1, y1];
};

/** Eixo em planta com as curvas da eletrocalha (raio no eixo = raio interno + meia largura). */
export function trayAxis(pts: P2[], rc: number): P2[] {
  if (pts.length < 3 || rc <= 0) return pts;
  const out: P2[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const d1 = norm(sub(pts[i], pts[i - 1]));
    const d2 = norm(sub(pts[i + 1], pts[i]));
    const cos = Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]));
    const theta = Math.acos(cos);
    if (theta < 1e-3) continue;
    const l1 = len(sub(pts[i], pts[i - 1])) * (i - 1 === 0 ? 0.9 : 0.5);
    const l2 =
      len(sub(pts[i + 1], pts[i])) * (i + 1 === pts.length - 1 ? 0.9 : 0.5);
    let R = rc;
    let t = R * Math.tan(theta / 2);
    if (t > Math.min(l1, l2)) {
      t = Math.min(l1, l2);
      R = t / Math.tan(theta / 2);
    }
    const a = sub(pts[i], mul(d1, t));
    const turn = Math.sign(d1[0] * d2[1] - d1[1] * d2[0]);
    const nrm: P2 = [-d1[1] * turn, d1[0] * turn];
    const c = add(a, mul(nrm, R));
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
    const steps = Math.max(4, Math.ceil(theta / (Math.PI / 24)));
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + turn * theta * (k / steps);
      out.push([c[0] + R * Math.cos(ang), c[1] + R * Math.sin(ang)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Faixa de largura `w` em volta do eixo (cantos em meia-esquadria). */
function band(axis: P2[], w: number): P2[] {
  const h = w / 2;
  const left: P2[] = [];
  const right: P2[] = [];
  for (let i = 0; i < axis.length; i++) {
    const dIn = i > 0 ? norm(sub(axis[i], axis[i - 1])) : null;
    const dOut = i < axis.length - 1 ? norm(sub(axis[i + 1], axis[i])) : null;
    const n1: P2 | null = dIn ? [-dIn[1], dIn[0]] : null;
    const n2: P2 | null = dOut ? [-dOut[1], dOut[0]] : null;
    let nv = norm(add(n1 ?? n2!, n2 ?? n1!));
    const c = n1 && n2 ? nv[0] * n1[0] + nv[1] * n1[1] : 1;
    const k = h / Math.max(c, 0.25);
    nv = mul(nv, k);
    left.push(add(axis[i], nv));
    right.push(sub(axis[i], nv));
  }
  return [...left, ...right.reverse()];
}

function strictlyInside(p: P2, b: TrayBand): boolean {
  if (
    p[0] < b.box[0] - EPS ||
    p[0] > b.box[2] + EPS ||
    p[1] < b.box[1] - EPS ||
    p[1] > b.box[3] + EPS
  )
    return false;
  if (!pointInPolygon(p, b.poly)) return false;
  for (let k = 0; k < b.poly.length; k++) {
    const a = b.poly[k];
    const c = b.poly[(k + 1) % b.poly.length];
    const d = sub(c, a);
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) /
          (d[0] * d[0] + d[1] * d[1] || 1),
      ),
    );
    if (len(sub(add(a, mul(d, t)), p)) < 1e-6) return false;
  }
  return true;
}

const sameLevel = (a: TrayBand, b: TrayBand) =>
  Math.abs(a.y - b.y) < a.half + b.half + 0.01;
const overlap = (a: TrayBand, b: TrayBand) =>
  a.box[0] <= b.box[2] + EPS &&
  a.box[2] >= b.box[0] - EPS &&
  a.box[1] <= b.box[3] + EPS &&
  a.box[3] >= b.box[1] - EPS;

function segX(a: P2, b: P2, c: P2, d: P2): number | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
}

/** Contorno da união das faixas: pedaços de borda fora das outras faixas da mesma cota. */
function unionOutline(bands: TrayBand[]): { a: P2; b: P2; owner: number }[] {
  const out: { a: P2; b: P2; owner: number }[] = [];
  const seen = new Set<string>();
  const key = (p: P2) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
  bands.forEach((P, pi) => {
    const others = bands.filter(
      (Q, qi) => qi !== pi && sameLevel(P, Q) && overlap(P, Q),
    );
    for (let k = 0; k < P.poly.length; k++) {
      const a = P.poly[k];
      const b = P.poly[(k + 1) % P.poly.length];
      if (len(sub(b, a)) < 1e-9) continue;
      const ts = [0, 1];
      for (const Q of others)
        for (let j = 0; j < Q.poly.length; j++) {
          const t = segX(a, b, Q.poly[j], Q.poly[(j + 1) % Q.poly.length]);
          if (t != null) ts.push(t);
        }
      ts.sort((x, y) => x - y);
      for (let i = 0; i + 1 < ts.length; i++) {
        if (ts[i + 1] - ts[i] < 1e-9) continue;
        const p0 = add(a, mul(sub(b, a), ts[i]));
        const p1 = add(a, mul(sub(b, a), ts[i + 1]));
        const mid = mul(add(p0, p1), 0.5);
        if (others.some((Q) => strictlyInside(mid, Q))) continue;
        const k0 = key(p0);
        const k1 = key(p1);
        const kk = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
        if (seen.has(kk)) continue;
        seen.add(kk);
        out.push({ a: p0, b: p1, owner: P.runId });
      }
    }
  });
  return out;
}

/**
 * Cantos internos entre bandejas com raio (eletrocalha): onde a borda de uma cruza a da outra e as
 * duas seguem no contorno, um remendo com o arco do raio arredonda o canto (tês e cruzetas).
 */
function filletPatches(bands: TrayBand[]): TrayBand[] {
  const patches: TrayBand[] = [];
  const seen = new Set<string>();
  for (let pi = 0; pi < bands.length; pi++)
    for (let qi = pi + 1; qi < bands.length; qi++) {
      const P = bands[pi];
      const Q = bands[qi];
      const R = Math.min(P.radius, Q.radius);
      if (R <= 0 || !sameLevel(P, Q) || !overlap(P, Q)) continue;
      for (let i = 0; i < P.poly.length; i++)
        for (let j = 0; j < Q.poly.length; j++) {
          const a = P.poly[i];
          const b = P.poly[(i + 1) % P.poly.length];
          const c = Q.poly[j];
          const d = Q.poly[(j + 1) % Q.poly.length];
          const t = segX(a, b, c, d);
          if (t == null) continue;
          const X = add(a, mul(sub(b, a), t));
          const k = `${Math.round(X[0] * 1e4)},${Math.round(X[1] * 1e4)}`;
          if (seen.has(k)) continue;
          const e1 = norm(sub(b, a));
          const e2 = norm(sub(d, c));
          const probe = 1e-3;
          const d1 = [e1, mul(e1, -1)].find(
            (v) => !strictlyInside(add(X, mul(v, probe)), Q),
          ) as P2 | undefined;
          const d2 = [e2, mul(e2, -1)].find(
            (v) => !strictlyInside(add(X, mul(v, probe)), P),
          ) as P2 | undefined;
          if (!d1 || !d2) continue;
          const rest = bands.filter(
            (B) => B !== P && B !== Q && sameLevel(B, P),
          );
          if (
            rest.some(
              (B) =>
                strictlyInside(add(X, mul(d1, probe)), B) ||
                strictlyInside(add(X, mul(d2, probe)), B),
            )
          )
            continue;
          const cos = d1[0] * d2[0] + d1[1] * d2[1];
          const phi = Math.acos(Math.max(-1, Math.min(1, cos)));
          if (phi < 0.2 || phi > Math.PI - 0.2) continue;
          // Só cantos côncavos (a bissetriz aponta para fora das duas faixas).
          const bis = norm(add(d1, d2));
          if (
            strictlyInside(add(X, mul(bis, probe)), P) ||
            strictlyInside(add(X, mul(bis, probe)), Q)
          )
            continue;
          seen.add(k);
          const tl = R / Math.tan(phi / 2);
          const A = add(X, mul(d1, tl));
          const B = add(X, mul(d2, tl));
          const C = add(X, mul(bis, R / Math.sin(phi / 2)));
          const a0 = Math.atan2(A[1] - C[1], A[0] - C[0]);
          let a1 = Math.atan2(B[1] - C[1], B[0] - C[0]);
          let da = a1 - a0;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          a1 = a0 + da;
          const steps = 10;
          const arcPts: P2[] = Array.from({ length: steps + 1 }, (_, s) => {
            const ang = a0 + (da * s) / steps;
            return [C[0] + R * Math.cos(ang), C[1] + R * Math.sin(ang)];
          });
          const eps = 5e-4;
          const poly: P2[] = [
            add(X, mul(add(d1, d2), -eps)),
            add(A, mul(d2, -eps)),
            ...arcPts,
            add(B, mul(d1, -eps)),
          ];
          patches.push({
            poly,
            runId: P.runId,
            y: P.y,
            half: P.half,
            radius: 0,
            box: bbox(poly),
          });
        }
    }
  return patches;
}

export interface TrayPlanInput {
  /** Bandejas visíveis nesta planta (posição de exibição). */
  trays: Run[];
  /** Eletrodutos desenhados (para as saídas laterais). */
  conduits: Run[];
  plan: (v: Vec3) => P2;
  real: boolean;
  colorOf: (r: Run) => string;
  layerOf: (r: Run) => string;
  /** Tamanho de 1 mm no papel, em metros do modelo (escala). */
  m: number;
}

/** Desenho das bandejas e as faixas (para recortar o que passa por dentro delas). */
export function trayPlan(input: TrayPlanInput): {
  prims: Prim[];
  bands: TrayBand[];
  entering: Map<number, P2[][]>;
} {
  const { plan } = input;
  const bands: TrayBand[] = [];
  const axes: { run: Run; axis: P2[] }[] = [];
  for (const r of input.trays) {
    const w = r.size.width / 1000;
    const hh = r.size.height / 2000;
    // Raio interno da curva horizontal pela largura (catálogo); perfilado em meia-esquadria.
    const radius = (trayBendRadius(r.typeId, r.size.width) ?? 0) / 1000;
    // Trechos horizontais contínuos; os verticais aparecem como a seção da bandeja.
    const runs: { pts: P2[]; y: number }[] = [];
    let cur: { pts: P2[]; ys: number[] } | null = null;
    const flush = () => {
      if (cur && cur.pts.length >= 2)
        runs.push({
          pts: cur.pts,
          y: cur.ys.reduce((s, v) => s + v, 0) / cur.ys.length,
        });
      cur = null;
    };
    for (let i = 0; i + 1 < r.vertices.length; i++) {
      const A = r.vertices[i];
      const B = r.vertices[i + 1];
      const a = plan(A);
      const b = plan(B);
      if (len(sub(b, a)) < 1e-3) {
        flush();
        // Vertical: seção W × H vista de cima, alinhada ao trecho vizinho.
        const nb = r.vertices[i + 2] ?? r.vertices[i - 1];
        const dir = nb ? norm(sub(plan(nb), a)) : ([1, 0] as P2);
        const u: P2 = [-dir[1], dir[0]];
        const poly = [
          add(add(a, mul(u, w / 2)), mul(dir, -hh)),
          add(add(a, mul(u, -w / 2)), mul(dir, -hh)),
          add(add(a, mul(u, -w / 2)), mul(dir, hh)),
          add(add(a, mul(u, w / 2)), mul(dir, hh)),
        ];
        bands.push({
          poly,
          runId: r.id,
          y: Math.max(A[1], B[1]),
          half: Math.abs(B[1] - A[1]) / 2 + hh,
          radius: 0,
          box: bbox(poly),
        });
        continue;
      }
      if (!cur) cur = { pts: [a], ys: [A[1]] };
      cur.pts.push(b);
      cur.ys.push(B[1]);
    }
    flush();
    for (const h of runs) {
      const axis = trayAxis(h.pts, radius > 0 ? radius + w / 2 : 0);
      axes.push({ run: r, axis });
      const poly = band(axis, w);
      bands.push({
        poly,
        runId: r.id,
        y: h.y,
        half: hh,
        radius,
        box: bbox(poly),
      });
    }
  }
  const all = [...bands, ...filletPatches(bands)];
  const edges = unionOutline(all);
  const prims: Prim[] = [];
  const byRun = new Map(input.trays.map((r) => [r.id, r]));
  // Eletrocalha: fundo sólido na cor dela, a 50% (perfilado e leito, sem fundo, ficam só com o contorno).
  const solid = all.filter((b) => {
    const t = byRun.get(b.runId)?.typeId;
    return t !== "perfilado" && t !== "leito";
  });
  if (solid.length) {
    const own = new Map<number, [P2, P2][]>();
    for (const e of unionOutline(solid)) own.set(e.owner, [...(own.get(e.owner) ?? []), [e.a, e.b]]);
    const segs = [...own.values()].flat();
    const first = byRun.get(solid[0].runId)!;
    for (const ch of chainSegments(segs, 1e-5))
      if (ch.closed && ch.points.length >= 3)
        prims.push({
          t: "poly",
          pts: ch.points,
          closed: true,
          weight: 0.01,
          fill: input.colorOf(first),
          opacity: TRAY_FILL_OPACITY,
          layer: input.layerOf(first),
          color: input.colorOf(first),
          id: segmentElementId(first.id, 0),
        });
  }
  const groups = new Map<number, [P2, P2][]>();
  for (const e of edges)
    groups.set(e.owner, [...(groups.get(e.owner) ?? []), [e.a, e.b]]);
  for (const [rid, segs] of groups) {
    const r = byRun.get(rid)!;
    for (const ch of chainSegments(segs, 1e-5))
      prims.push({
        t: "poly",
        pts: ch.points,
        closed: ch.closed,
        weight: PEN.infra,
        layer: input.layerOf(r),
        color: input.colorOf(r),
        id: segmentElementId(r.id, 0),
      });
  }
  if (!input.real)
    for (const { run, axis } of axes)
      prims.push({
        t: "poly",
        pts: axis,
        closed: false,
        weight: PEN.fino,
        dashdot: true,
        layer: input.layerOf(run).replace(/-TRECHOS$/, "-EIXOS"),
        color: input.colorOf(run),
        id: segmentElementId(run.id, 0),
      });

  // Saídas laterais: eletroduto que termina dentro de uma bandeja (mesma cota) para na parede dela.
  const entering = new Map<number, P2[][]>();
  if (bands.length)
    for (const c of input.conduits) {
      const D = c.size.width / 1000;
      for (const end of [0, 1] as const) {
        const vs = c.vertices;
        const P = vs[end === 0 ? 0 : vs.length - 1];
        let Q: Vec3 | undefined;
        for (let i = 1; i < vs.length; i++) {
          const v = vs[end === 0 ? i : vs.length - 1 - i];
          if (len(sub(plan(v), plan(P))) > 1e-3) {
            Q = v;
            break;
          }
        }
        if (!Q) continue;
        const p = plan(P);
        const host = bands.find(
          (b) =>
            b.radius >= 0 &&
            Math.abs(b.y - P[1]) < b.half + D + 0.02 &&
            strictlyInside(p, b),
        );
        if (!host) continue;
        entering.set(c.id, [...(entering.get(c.id) ?? []), host.poly]);
        if (input.real) continue; // real: a saída é a peça do 3D
        const q = plan(Q);
        // Ponto em que o eletroduto atravessa a borda da bandeja.
        let hit: { t: number; e: P2 } | null = null;
        for (let k = 0; k < host.poly.length; k++) {
          const a = host.poly[k];
          const b = host.poly[(k + 1) % host.poly.length];
          const t = segX(p, q, a, b);
          if (t != null && (!hit || t < hit.t)) hit = { t, e: norm(sub(b, a)) };
        }
        if (!hit) continue;
        const X = add(p, mul(sub(q, p), hit.t));
        const out = norm(sub(q, p));
        const along = hit.e;
        const hw = Math.max(D * 0.8, 0.6 * input.m);
        const dep = Math.max(D * 0.5, 0.5 * input.m);
        const poly: P2[] = [
          add(X, mul(along, -hw)),
          add(X, mul(along, hw)),
          add(add(X, mul(along, hw)), mul(out, dep)),
          add(add(X, mul(along, -hw)), mul(out, dep)),
        ];
        prims.push({
          t: "poly",
          pts: poly,
          closed: true,
          weight: PEN.simbolo,
          layer: input.layerOf(c),
          color: input.colorOf(c),
          id: segmentElementId(c.id, 0),
        });
      }
    }
  return { prims, bands, entering };
}
