// Eletrocalhas, perfilados, dutos de ar e barramentos em planta (desenho em linha dupla): o
// contorno de todas as peças juntas (curvas, tês, cruzetas e cruzamentos saem do próprio encontro
// das faixas), com as curvas no raio do fabricante (como no 3D), as reduções em cone e, nos dutos,
// a derivação desenhada (boca de lobo, tê com raio ou divisão). Cada conexão leva as linhas de
// junta nas pontas (onde a peça encontra o trecho reto). Simbólica e real usam o mesmo desenho: a
// simbólica leva a linha de centro e a cor da disciplina; a real, a cor do material. Eletrodutos
// que chegam na bandeja param na parede dela, com a saída lateral.

import { RUN_TYPE_BY_ID, segmentElementId, type Fitting, type Run } from "../runs";
import { buswaySpec } from "../busway3d";
import { trayNeck, trayPieceRadius, trayReducerLength, traySegments } from "../bandejamento";
import type { DuctLayout } from "../ductLayout";
import { ductBendRadius, ductBranchShape, ductModelOf, ductReducerLength, isDuctRun } from "../dutos";
import type { Vec3 } from "../types";
import { chainSegments, type P2 } from "./section";
import { pointInPolygon } from "../spaces";
import { PEN, type Prim } from "./drawing";

const EPS = 1e-4;

/** Opacidade do fundo da eletrocalha na planta (o perfilado não tem fundo). */
export const TRAY_FILL_OPACITY = 0.5;

export const isTray = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "CABLETRAYSEGMENT";
export const isBusway = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "BUSBARSEGMENT";

type Family = "tray" | "duct" | "busway";
const familyOf = (r: Pick<Run, "typeId">): Family =>
  isDuctRun(r) ? "duct" : isBusway(r) ? "busway" : "tray";

/** Trecho desenhado em linha dupla pelo contorno das faixas (bandejas, dutos e, na simbólica, barramentos). */
export const isBandRun = (r: Pick<Run, "typeId">, real: boolean) =>
  isTray(r) || isDuctRun(r) || (!real && isBusway(r));

export interface TrayBand {
  poly: P2[];
  runId: number;
  /** Cota do eixo (m) e meia altura: bandejas em cotas diferentes não se juntam. */
  y: number;
  half: number;
  /** Raio dos cantos internos (m); 0: meia-esquadria. */
  radius: number;
  box: [number, number, number, number];
  /** Só faixas da mesma família se juntam (duto não se une à eletrocalha que cruza). */
  family?: Family;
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

/** Linha de junta: ponto no eixo e direção do eixo ali (a linha atravessa a largura da peça). */
export interface AxisJoint {
  p: P2;
  d: P2;
}

/**
 * Eixo em planta com as curvas (raio no eixo `rc`; 0 = cotovelo em meia-esquadria) e as juntas
 * das curvas: nas tangentes do arco ou, no cotovelo reto, a `collar` além do canto interno.
 */
export interface AxisOptions {
  /** Ponta reta da peça além da curva (m): a junta fica nela. */
  neck?: number;
  /** Curva segmentada: gomos pelo ângulo (graus → nº de gomos; 0 = curvilínea). */
  segments?: (deg: number) => number;
  /** Desvio: duas curvas de 45° opostas e próximas formam uma peça (sem juntas entre elas). */
  offsets?: boolean;
}

export function axisWithJoints(
  pts: P2[],
  rc: number,
  w = 0,
  collar = 0,
  opt: AxisOptions = {},
): { axis: P2[]; joints: AxisJoint[]; miters: { p: P2; d1: P2; d2: P2 }[] } {
  const joints: AxisJoint[] = [];
  const miters: { p: P2; d1: P2; d2: P2 }[] = [];
  if (pts.length < 3) return { axis: pts, joints, miters };
  const neck = opt.neck ?? 0;
  const turnAt = (i: number) => {
    if (i < 1 || i >= pts.length - 1) return 0;
    const a = norm(sub(pts[i], pts[i - 1]));
    const b = norm(sub(pts[i + 1], pts[i]));
    const ang = (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) * 180) / Math.PI;
    if (Math.abs(ang - 45) > 3) return 0;
    return Math.sign(a[0] * b[1] - a[1] * b[0]);
  };
  // Desvios: pares (i, i + 1) pareados da esquerda para a direita, como nas conexões.
  const offFirst = new Set<number>();
  if (opt.offsets)
    for (let k = 1; k < pts.length - 2; k++) {
      const t = turnAt(k);
      if (t !== 0 && turnAt(k + 1) === -t && len(sub(pts[k + 1], pts[k])) <= 0.6 + 1e-6) {
        offFirst.add(k);
        k++;
      }
    }
  const out: P2[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const d1 = norm(sub(pts[i], pts[i - 1]));
    const d2 = norm(sub(pts[i + 1], pts[i]));
    const cos = Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]));
    const theta = Math.acos(cos);
    if (theta < 1e-3) {
      out.push(pts[i]);
      continue;
    }
    const l1 = len(sub(pts[i], pts[i - 1])) * (i - 1 === 0 ? 0.9 : 0.5);
    const l2 =
      len(sub(pts[i + 1], pts[i])) * (i + 1 === pts.length - 1 ? 0.9 : 0.5);
    // Juntas da peça: no desvio, só as de fora do par.
    const jIn = !offFirst.has(i - 1);
    const jOut = !offFirst.has(i);
    const push2 = (a: AxisJoint, b: AxisJoint) => {
      if (jIn) joints.push(a);
      if (jOut) joints.push(b);
    };
    if (rc <= 0) {
      out.push(pts[i]);
      miters.push({ p: pts[i], d1, d2 });
      const leg = Math.min((w / 2) * Math.tan(theta / 2) + collar, l1, l2);
      if (w > 0 && leg > 1e-4)
        push2(
          { p: sub(pts[i], mul(d1, leg)), d: d1 },
          { p: add(pts[i], mul(d2, leg)), d: d2 },
        );
      continue;
    }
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
    // Segmentada: os gomos são cordas do arco; curvilínea: arco fino.
    const segs = opt.segments?.((theta * 180) / Math.PI) ?? 0;
    const steps = segs > 0 ? segs : Math.max(4, Math.ceil(theta / (Math.PI / 24)));
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + turn * theta * (k / steps);
      out.push([c[0] + R * Math.cos(ang), c[1] + R * Math.sin(ang)]);
    }
    const n1 = Math.min(neck, Math.max(0, l1 - t));
    const n2 = Math.min(neck, Math.max(0, l2 - t));
    push2({ p: sub(a, mul(d1, n1)), d: d1 }, { p: add(pts[i], mul(d2, t + n2)), d: d2 });
  }
  out.push(pts[pts.length - 1]);
  return { axis: out, joints, miters };
}

/** Eixo em planta com as curvas da eletrocalha (raio no eixo = raio interno + meia largura). */
export function trayAxis(pts: P2[], rc: number): P2[] {
  if (rc <= 0) return pts;
  return axisWithJoints(pts, rc).axis;
}

/** Faixa de largura `w` (ou uma largura por ponto do eixo) em volta do eixo (cantos em meia-esquadria). */
function band(axis: P2[], w: number | number[]): P2[] {
  const left: P2[] = [];
  const right: P2[] = [];
  for (let i = 0; i < axis.length; i++) {
    const h = (typeof w === "number" ? w : w[i]) / 2;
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

/** Polilinha paralela, a `u` para a esquerda (cantos em meia-esquadria). */
function offsetPolyline(pts: P2[], u: number): P2[] {
  const b = band(pts, 2 * Math.abs(u));
  // band(): os pontos da esquerda vêm primeiro; os da direita, depois (invertidos).
  return u > 0 ? b.slice(0, pts.length) : b.slice(pts.length).reverse();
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
  (a.family ?? "tray") === (b.family ?? "tray") &&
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
      const ab = sub(b, a);
      const L2 = ab[0] * ab[0] + ab[1] * ab[1];
      const nAB: P2 = mul([-ab[1], ab[0]], 1 / Math.sqrt(L2));
      for (const Q of others)
        for (let j = 0; j < Q.poly.length; j++) {
          const c = Q.poly[j];
          const d = Q.poly[(j + 1) % Q.poly.length];
          const t = segX(a, b, c, d);
          if (t != null) ts.push(t);
          // Bordas colineares (pontas que se encostam): corta nas pontas da outra.
          for (const q of [c, d]) {
            const off = (q[0] - a[0]) * nAB[0] + (q[1] - a[1]) * nAB[1];
            if (Math.abs(off) > 1e-6) continue;
            const tq = ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1]) / L2;
            if (tq > 1e-9 && tq < 1 - 1e-9) ts.push(tq);
          }
        }
      ts.sort((x, y) => x - y);
      for (let i = 0; i + 1 < ts.length; i++) {
        if (ts[i + 1] - ts[i] < 1e-9) continue;
        const p0 = add(a, mul(sub(b, a), ts[i]));
        const p1 = add(a, mul(sub(b, a), ts[i + 1]));
        const mid = mul(add(p0, p1), 0.5);
        if (others.some((Q) => strictlyInside(mid, Q))) continue;
        // Borda compartilhada (as duas faixas se encostam por ela): fica por dentro do contorno.
        const dl = 1e-4;
        const covered = (q: P2) => pointInPolygon(q, P.poly) || others.some((Q) => pointInPolygon(q, Q.poly));
        if (covered(add(mid, mul(nAB, dl))) && covered(sub(mid, mul(nAB, dl)))) continue;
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
  /** Trechos em linha dupla visíveis nesta planta (bandejas, dutos, barramentos; posição de exibição). */
  trays: Run[];
  /** Eletrodutos desenhados (para as saídas laterais). */
  conduits: Run[];
  plan: (v: Vec3) => P2;
  real: boolean;
  colorOf: (r: Run) => string;
  layerOf: (r: Run) => string;
  /** Tamanho de 1 mm no papel, em metros do modelo (escala). */
  m: number;
  /** Conexões de todos os trechos (reduções e tês desenhados com as juntas). */
  fittings?: Fitting[];
  /** Dutos: reduções excêntricas e divisões (deslocamentos e pontas). */
  layout?: DuctLayout;
}

/** Medidas de desenho de um trecho em linha dupla (m). */
function bandSpec(r: Run) {
  const w = r.size.width / 1000;
  const fam = familyOf(r);
  if (fam === "duct") {
    // Raio do fabricante no eixo (Refrin: R = largura; espiralado 1,5 D); veios: cotovelo reto.
    const rc = ductBendRadius(r, r.size.width) / 1000;
    return { w, fam, rc, fillet: 0, collar: 0.1, neck: 0 };
  }
  if (fam === "busway") return { w, fam, rc: 0, fillet: 0, collar: 0.25, neck: 0 };
  // Raio interno da curva horizontal (catálogo pela largura ou fixo); perfilado e construção reta em
  // meia-esquadria (cotovelo). Ponta reta das peças (pescoço) onde a linha tem.
  const fillet = (trayPieceRadius(r, "curva-h", r.size.width) ?? 0) / 1000;
  const neck = trayNeck(r) / 1000;
  return { w, fam, rc: fillet > 0 ? fillet + w / 2 : 0, fillet, collar: neck > 0 ? neck : 0.05, neck };
}

const near2 = (a: P2, b: P2, tol = 2e-3) => len(sub(a, b)) < tol;

/** Ponto de cruzamento de duas retas (p + t·u, q + s·v). */
function lineX(p: P2, u: P2, q: P2, v: P2): P2 | null {
  const den = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den;
  return add(p, mul(u, t));
}

/**
 * Remendo de canto côncavo entre duas faixas, no canto K com as bordas seguindo `a1` e `a2`:
 * arco de raio `size` tangente às duas ou chanfro com as pernas `size` (boca de lobo).
 */
function cornerPatch(K: P2, a1: P2, a2: P2, size: number, shape: "arc" | "chamfer"): P2[] | null {
  const cos = a1[0] * a2[0] + a1[1] * a2[1];
  const phi = Math.acos(Math.max(-1, Math.min(1, cos)));
  if (phi < 0.2 || phi > Math.PI - 0.2 || size <= 0) return null;
  const eps = 5e-4;
  let A: P2;
  let B: P2;
  let mid: P2[] = [];
  if (shape === "chamfer") {
    A = add(K, mul(a1, size));
    B = add(K, mul(a2, size));
  } else {
    const tl = size / Math.tan(phi / 2);
    A = add(K, mul(a1, tl));
    B = add(K, mul(a2, tl));
    const bis = norm(add(a1, a2));
    const C = add(K, mul(bis, size / Math.sin(phi / 2)));
    const a0 = Math.atan2(A[1] - C[1], A[0] - C[0]);
    let da = Math.atan2(B[1] - C[1], B[0] - C[0]) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const steps = 12;
    mid = Array.from({ length: steps - 1 }, (_, k) => {
      const ang = a0 + (da * (k + 1)) / steps;
      return [C[0] + size * Math.cos(ang), C[1] + size * Math.sin(ang)] as P2;
    });
  }
  return [add(K, mul(add(a1, a2), -eps)), add(A, mul(a2, -eps)), A, ...mid, B, add(B, mul(a1, -eps))];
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
  /** Linhas de junta (atravessam a peça) e os detalhes do cotovelo com veios. */
  const marks: { run: Run; a: P2; b: P2 }[] = [];
  const jointAcross = (run: Run, p: P2, d: P2, w: number) => {
    const n: P2 = [-d[1] * (w / 2), d[0] * (w / 2)];
    marks.push({ run, a: add(p, n), b: sub(p, n) });
  };
  const fittings = input.fittings ?? [];
  const byRun = new Map(input.trays.map((r) => [r.id, r]));
  /** Eixos horizontais de cada trecho (para achar o principal de um tê). */
  const chainsOf = new Map<number, { axis: P2[]; y: number }[]>();
  for (const r of input.trays) {
    const spec = bandSpec(r);
    const { w } = spec;
    const hh = r.size.height / 2000;
    // Trechos horizontais contínuos; os verticais aparecem como a seção da peça.
    const runs: { pts: P2[]; y: number; i0: number; i1: number }[] = [];
    let cur: { pts: P2[]; ys: number[]; i0: number; i1: number } | null = null;
    const flush = () => {
      if (cur && cur.pts.length >= 2)
        runs.push({
          pts: cur.pts,
          y: cur.ys.reduce((s, v) => s + v, 0) / cur.ys.length,
          i0: cur.i0,
          i1: cur.i1,
        });
      cur = null;
    };
    const isVertical = (k: number) => k >= 0 && k + 1 < r.vertices.length && len(sub(plan(r.vertices[k + 1]), plan(r.vertices[k]))) < 1e-3;
    // Curva vertical (subida/descida): a junta no trecho horizontal, no início da curva (raio no eixo).
    // Bandejas: subindo a partir do horizontal é curva interna (fundo do lado de dentro); descendo, externa.
    const rvOf = (up: boolean) => {
      if (spec.fam === "duct") return Math.max(ductBendRadius(r, r.size.height) / 1000, hh + 0.1);
      if (spec.fam === "busway") return hh + spec.collar;
      const ri = trayPieceRadius(r, up ? "curva-v-int" : "curva-v-ext", r.size.width);
      return ri == null ? hh + spec.collar : ri / 1000 + hh + spec.neck;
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
          family: spec.fam,
        });
        continue;
      }
      if (!cur) cur = { pts: [a], ys: [A[1]], i0: i, i1: i + 1 };
      cur.pts.push(b);
      cur.ys.push(B[1]);
      cur.i1 = i + 1;
    }
    flush();
    const lay = input.layout;
    const off = lay?.offset.get(r.id) ?? { u: 0, v: 0 };
    const tr = lay?.trim.get(r.id) ?? [0, 0];
    const p0 = plan(r.vertices[0]);
    const pN = plan(r.vertices[r.vertices.length - 1]);
    for (const h of runs) {
      let pts = [...h.pts];
      // Pontas recuadas (ou avançadas) pela divisão tipo 1.
      const move = (i: number, j: number, t: number) => {
        const d = norm(sub(pts[j], pts[i]));
        pts[i] = add(pts[i], mul(d, t));
      };
      const atS = near2(pts[0], p0);
      const atE = near2(pts[pts.length - 1], pN);
      // Redução na ponta deste trecho (o menor): cone até a seção do maior, com junta nas duas pontas;
      // na excêntrica o menor fica deslocado e a face reta segue a do maior.
      for (const f of fittings) {
        if (f.kind !== "reducao" || f.runId !== r.id) continue;
        if (lay?.splitFittings.has(`${f.runId}:${f.index}`)) continue;
        const X = plan(f.position);
        const atStart = near2(pts[0], X);
        const atEnd = near2(pts[pts.length - 1], X);
        if (!atStart && !atEnd) continue;
        const W = f.size.width / 1000;
        if (W < w - 1e-6) continue;
          const Lr0 =
          spec.fam === "duct"
            ? ductReducerLength(f.size.width, f.size.height, r.size.width, r.size.height) / 1000
            : trayReducerLength(r, f.size.width, r.size.width) / 1000;
        const i0 = atStart ? 0 : pts.length - 1;
        const i1 = atStart ? 1 : pts.length - 2;
        const d = norm(sub(pts[i1], pts[i0]));
        const Lr = Math.min(Lr0, len(sub(pts[i1], pts[i0])) * 0.8);
        const nL: P2 = [-d[1], d[0]];
        const uL = atStart ? off.u : -off.u;
        const P = add(add(X, mul(d, Lr)), mul(nL, uL));
        const poly: P2[] = [add(X, mul(nL, W / 2)), add(P, mul(nL, w / 2)), sub(P, mul(nL, w / 2)), sub(X, mul(nL, W / 2))];
        bands.push({ poly, runId: r.id, y: h.y, half: hh, radius: 0, box: bbox(poly), family: spec.fam });
        jointAcross(r, X, d, W);
        jointAcross(r, P, d, w);
        move(i0, i1, Lr);
      }
      if (atS && tr[0]) move(0, 1, tr[0]);
      if (atE && tr[1]) move(pts.length - 1, pts.length - 2, tr[1]);
      if (off.u) pts = offsetPolyline(pts, off.u);
      const { axis, joints, miters } = axisWithJoints(pts, spec.rc, w, spec.collar, {
        neck: spec.neck,
        segments: spec.fam === "tray" ? (deg) => traySegments(r, deg) : undefined,
        offsets: spec.fam === "tray",
      });
      for (const j of joints) jointAcross(r, j.p, j.d, w);
      const V = r.vertices;
      if (spec.fam === "busway") {
        // Junções entre elementos (comprimento do fabricante), contadas desde o início do barramento,
        // como no 3D; longe das peças (cotovelos e tês) nos vértices internos.
        const E = buswaySpec(r).line.elemento;
        let acc = 0;
        for (let i = 0; i < h.i0; i++) acc += Math.hypot(V[i + 1][0] - V[i][0], V[i + 1][1] - V[i][1], V[i + 1][2] - V[i][2]);
        for (let i = h.i0; i < h.i1; i++) {
          const a = plan(V[i]);
          const b = plan(V[i + 1]);
          const L = Math.hypot(V[i + 1][0] - V[i][0], V[i + 1][1] - V[i][1], V[i + 1][2] - V[i][2]);
          const d = norm(sub(b, a));
          const keep0 = i > 0 ? w / 2 + spec.collar + 0.1 : 0.1;
          const keep1 = i + 1 < V.length - 1 ? w / 2 + spec.collar + 0.1 : 0.1;
          for (let sAbs = Math.ceil((acc + 1e-3) / E) * E; sAbs < acc + L; sAbs += E) {
            const t = sAbs - acc;
            if (t > keep0 && t < L - keep1) jointAcross(r, add(a, mul(d, t)), d, w);
          }
          acc += L;
        }
      }
      for (const [vert, e0, e1, up] of [
        [isVertical(h.i0 - 1), 0, 1, h.i0 > 0 && V[h.i0 - 1][1] > V[h.i0][1]],
        [isVertical(h.i1), axis.length - 1, axis.length - 2, h.i1 + 1 < V.length && V[h.i1 + 1][1] > V[h.i1][1]],
      ] as [boolean, number, number, boolean][]) {
        if (!vert) continue;
        const rv = rvOf(up);
        const L0 = len(sub(axis[e1], axis[e0]));
        if (rv >= L0 * 0.95) continue;
        const d = norm(sub(axis[e1], axis[e0]));
        jointAcross(r, add(axis[e0], mul(d, rv)), d, w);
      }
      // Cotovelo reto do duto: a diagonal da meia-esquadria e os veios defletores.
      if (spec.fam === "duct")
        for (const mt of miters) {
          const n1: P2 = [-mt.d1[1], mt.d1[0]];
          const n2: P2 = [-mt.d2[1], mt.d2[0]];
          const c = Math.max(0.25, n1[0] * norm(add(n1, n2))[0] + n1[1] * norm(add(n1, n2))[1]);
          const nv = mul(norm(add(n1, n2)), w / 2 / c);
          const inner = add(mt.p, nv);
          const outer = sub(mt.p, nv);
          marks.push({ run: r, a: inner, b: outer });
          const turn = Math.sign(mt.d1[0] * mt.d2[1] - mt.d1[1] * mt.d2[0]);
          const innerSide = turn > 0 ? inner : outer;
          const outerSide = turn > 0 ? outer : inner;
          const rv = w / 6;
          for (let k = 1; k <= 3; k++) {
            const P = add(innerSide, mul(sub(outerSide, innerSide), k / 4));
            const A = sub(P, mul(mt.d1, rv));
            const B = add(P, mul(mt.d2, rv));
            const pts: P2[] = Array.from({ length: 9 }, (_, q) => {
              const t = q / 8;
              return add(add(mul(A, (1 - t) * (1 - t)), mul(P, 2 * (1 - t) * t)), mul(B, t * t));
            });
            for (let q = 0; q + 1 < pts.length; q++) marks.push({ run: r, a: pts[q], b: pts[q + 1] });
          }
        }
      axes.push({ run: r, axis });
      chainsOf.set(r.id, [...(chainsOf.get(r.id) ?? []), { axis, y: h.y }]);
      const poly = band(axis, w);
      bands.push({
        poly,
        runId: r.id,
        y: h.y,
        half: hh,
        // Bandejas: os cantos dos tês e cruzetas saem das conexões (raio de cada peça).
        radius: spec.fam === "tray" ? 0 : spec.fillet,
        box: bbox(poly),
        family: spec.fam,
      });
    }
  }

  // Derivações (tês): forma do duto (boca de lobo, tê com raio, divisão) e as linhas de junta.
  const teePatches: TrayBand[] = [];
  for (const f of fittings) {
    if (f.kind !== "te" || f.hostId == null) continue;
    if (input.layout?.splitFittings.has(`${f.runId}:${f.index}`)) continue;
    const br = byRun.get(f.runId);
    const host = byRun.get(f.hostId);
    if (!br || !host || familyOf(br) !== familyOf(host)) continue;
    const X = plan(f.position);
    const bch = (chainsOf.get(br.id) ?? []).find((c) => near2(c.axis[0], X) || near2(c.axis[c.axis.length - 1], X));
    if (!bch) {
      // Barramento: tê vertical (o ramal sobe/desce do principal): junções da peça no principal.
      if (familyOf(host) === "busway" && familyOf(br) === "busway")
        for (const c of chainsOf.get(host.id) ?? [])
          for (let i = 0; i + 1 < c.axis.length; i++) {
            const a = c.axis[i];
            const e = sub(c.axis[i + 1], a);
            const L = len(e);
            if (L < 1e-6) continue;
            const t = ((X[0] - a[0]) * e[0] + (X[1] - a[1]) * e[1]) / (L * L);
            if (t < -1e-6 || t > 1 + 1e-6 || len(sub(add(a, mul(e, t)), X)) > 2e-3) continue;
            const d = mul(e, 1 / L);
            const k = Math.max(br.size.width, br.size.height) / 2000 + bandSpec(br).collar;
            for (const sg of [-1, 1]) jointAcross(host, add(X, mul(d, sg * k)), d, host.size.width / 1000);
          }
      continue;
    }
    const bseq = near2(bch.axis[0], X) ? bch.axis : [...bch.axis].reverse();
    const db = norm(sub(bseq[1], bseq[0]));
    let dh: P2 | null = null;
    for (const c of chainsOf.get(host.id) ?? []) {
      if (Math.abs(c.y - bch.y) > 0.05 + host.size.height / 1000) continue;
      for (let i = 0; i + 1 < c.axis.length && !dh; i++) {
        const a = c.axis[i];
        const b = c.axis[i + 1];
        const e = sub(b, a);
        const L = len(e);
        if (L < 1e-6) continue;
        const t = ((X[0] - a[0]) * e[0] + (X[1] - a[1]) * e[1]) / (L * L);
        if (t < -1e-6 || t > 1 + 1e-6) continue;
        if (len(sub(add(a, mul(e, t)), X)) < 2e-3) dh = mul(e, 1 / L);
      }
    }
    if (!dh || Math.abs(db[0] * dh[0] + db[1] * dh[1]) > 0.95) continue;
    const wh = host.size.width / 1000;
    const wb = br.size.width / 1000;
    const nRaw = sub(db, mul(dh, db[0] * dh[0] + db[1] * dh[1]));
    const n = norm(nRaw);
    const ub: P2 = [-db[1], db[0]];
    const edgeP = add(X, mul(n, wh / 2));
    const E = [1, -1].map((sg) => lineX(add(X, mul(ub, (sg * wb) / 2)), db, edgeP, dh));
    if (!E[0] || !E[1]) continue;
    const along = (q: P2) => (q[0] - X[0]) * dh![0] + (q[1] - X[1]) * dh![1];
    // Montante: o lado do início do trecho principal (o ar vem dele).
    const [Eup, Edown] = along(E[0]) < along(E[1]) ? [E[0], E[1]] : [E[1], E[0]];
    const H = lineX(X, db, edgeP, dh) ?? X;
    const fam = familyOf(br);
    let up = 0;
    let down = 0;
    if (fam === "duct") {
      const m = ductModelOf(br)!;
      const shape = ductBranchShape(m.derivacao, wb);
      up = shape.up.size;
      down = shape.down.size;
      for (const [K, a1, side] of [
        [Eup, mul(dh, -1), shape.up],
        [Edown, dh, shape.down],
      ] as [P2, P2, (typeof shape)["up"]][]) {
        if (side.shape === "none") continue;
        const poly = cornerPatch(K, a1, db, side.size, side.shape);
        if (poly) teePatches.push({ poly, runId: br.id, y: bch.y, half: br.size.height / 2000, radius: 0, box: bbox(poly), family: fam });
      }
      // Boca de lobo: o principal segue sem emenda; tê e divisão são peças com junta no principal.
      if (m.derivacao !== "boca-de-lobo") {
        jointAcross(host, add(X, mul(dh, along(Eup) - up)), dh, wh);
        jointAcross(host, add(X, mul(dh, along(Edown) + down)), dh, wh);
      } else {
        // Boca de lobo: a junta da peça no principal, pela borda dele, do início do chanfro à outra parede do ramal.
        marks.push({ run: br, a: sub(Eup, mul(dh, up)), b: Edown });
      }
    } else if (fam === "tray") {
      // Bandejas: tê/cruzeta com os cantos no raio da peça (tabela pela largura do principal, ou o
      // fixo), mais a ponta reta; tê e cruzeta retos e junção 45° sem raio.
      const t = f.tray?.kind === "te" ? f.tray : null;
      const ri = t?.junction ? null : trayPieceRadius(host, t?.cross ? "cruzeta" : "te-h", host.size.width);
      const R = (ri ?? 0) / 1000;
      const nk = trayNeck(host) / 1000;
      if (R > 0)
        for (const [K, a1] of [
          [Eup, mul(dh, -1)],
          [Edown, dh],
        ] as [P2, P2][]) {
          const poly = cornerPatch(K, a1, db, R, "arc");
          if (poly) teePatches.push({ poly, runId: br.id, y: bch.y, half: br.size.height / 2000, radius: 0, box: bbox(poly), family: fam });
        }
      up = down = R > 0 ? R + nk : Math.max(nk, bandSpec(br).collar);
      jointAcross(host, add(X, mul(dh, along(Eup) - up)), dh, wh);
      jointAcross(host, add(X, mul(dh, along(Edown) + down)), dh, wh);
      // Ramal: a junta no fim da peça (canto do raio + ponta reta), medida da borda do principal.
      const far = Math.max(...[Eup, Edown].map((q) => (q[0] - H[0]) * db[0] + (q[1] - H[1]) * db[1]));
      jointAcross(br, add(H, mul(db, far + Math.max(R + nk, 0.05))), db, wb);
      continue;
    } else {
      // Barramento: a peça do tê.
      const sp = bandSpec(br);
      up = down = sp.collar;
      jointAcross(host, add(X, mul(dh, along(Eup) - up)), dh, wh);
      jointAcross(host, add(X, mul(dh, along(Edown) + down)), dh, wh);
    }
    jointAcross(br, add(H, mul(db, Math.max(up, down, 0.05))), db, wb);
  }

  // Divisão tipo 1: o principal se divide no que segue reto (alinhado pela parede oposta) e no ramal,
  // que sai em curva (raio interno pequeno junto à parede, externo = largura do ramal + ele).
  for (const S of input.layout?.splits ?? []) {
    const up = byRun.get(S.upstream.id);
    const br = byRun.get(S.branch.id);
    const th = byRun.get(S.through.id);
    if (!up || !br || !th) continue;
    const X = plan(S.X);
    const ex = norm(sub(plan([S.X[0] + S.dh[0], S.X[1], S.X[2] + S.dh[2]]), X));
    const ey = norm(sub(plan([S.X[0] + S.n[0], S.X[1], S.X[2] + S.n[2]]), X));
    const L = (x: number, y: number): P2 => add(add(X, mul(ex, x)), mul(ey, y));
    const C: [number, number] = [-S.W4 / 2 - S.ri, S.W1 / 2 + S.ri];
    const arc = (r0: number, a0: number, a1: number) =>
      Array.from({ length: 13 }, (_, k) => {
        const t = a0 + ((a1 - a0) * k) / 12;
        return L(C[0] + r0 * Math.cos(t), C[1] + r0 * Math.sin(t));
      });
    const poly = [...arc(S.ri, -Math.PI / 2, 0), ...arc(S.Ro, 0, -Math.PI / 2)];
    bands.push({ poly, runId: br.id, y: S.X[1], half: br.size.height / 2000, radius: 0, box: bbox(poly), family: "duct" });
    const xs = -S.W4 / 2 - S.ri;
    jointAcross(up, L(xs, 0), ex, S.W1);
    jointAcross(br, L(0, S.W1 / 2 + S.ri), ey, S.W4);
    jointAcross(th, L(S.W4 / 2, -S.W1 / 2 + S.W3 / 2), ex, S.W3);
  }

  const all = [...bands, ...filletPatches(bands), ...teePatches];
  const edges = unionOutline(all);
  const prims: Prim[] = [];
  // Fundo sólido a 50%: eletrocalha sempre; dutos na real (perfilado, leito e barramento, só o contorno).
  const solid = all.filter((b) => {
    const r = byRun.get(b.runId);
    if (!r) return false;
    const fam = familyOf(r);
    if (fam === "duct") return input.real;
    return fam === "tray" && r.typeId !== "perfilado" && r.typeId !== "leito";
  });
  const byColor = new Map<string, TrayBand[]>();
  for (const b of solid) {
    const c = input.colorOf(byRun.get(b.runId)!);
    byColor.set(c, [...(byColor.get(c) ?? []), b]);
  }
  for (const group of byColor.values()) {
    const own = new Map<number, [P2, P2][]>();
    for (const e of unionOutline(group)) own.set(e.owner, [...(own.get(e.owner) ?? []), [e.a, e.b]]);
    const segs = [...own.values()].flat();
    const first = byRun.get(group[0].runId)!;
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
  // Juntas: no traço do símbolo (mais fino que o contorno).
  for (const mk of marks)
    prims.push({
      t: "line",
      a: mk.a,
      b: mk.b,
      weight: PEN.simbolo,
      layer: input.layerOf(mk.run),
      color: input.colorOf(mk.run),
      id: segmentElementId(mk.run.id, 0),
    });
  // Linha de centro: na simbólica em todas; na real, só nos dutos (as bandejas ficam com o fundo).
  for (const { run, axis } of axes)
    if (!input.real || familyOf(run) === "duct")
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
            (b.family ?? "tray") === "tray" &&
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
