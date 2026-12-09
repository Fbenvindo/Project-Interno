// Operações geométricas dos comandos Alinhar, Offset e Matriz (Modificar).
import { newDraftId, type DraftEntity } from "./draft";
import type { P2 } from "./plan/section";

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
const len = (a: P2) => Math.hypot(a[0], a[1]);
/** Normal à esquerda (unitária) de a→b. */
const leftNormal = (a: P2, b: P2): P2 => {
  const d = sub(b, a);
  const l = len(d) || 1;
  return [-d[1] / l, d[0] / l];
};

/**
 * Alinhar: deslocamento (perpendicular à referência) que leva a face clicada até a linha de referência.
 * `seg` é a face do elemento (se paralela, usa-se o meio dela); sem face paralela, o ponto clicado.
 */
export function alignDelta(ref: [P2, P2], seg: [P2, P2] | null, p: P2): P2 | null {
  const dir = sub(ref[1], ref[0]);
  if (len(dir) < 1e-9) return null;
  const n = leftNormal(ref[0], ref[1]);
  let q = p;
  if (seg) {
    const sd = sub(seg[1], seg[0]);
    const sl = len(sd);
    // Face paralela (até ~3°): o meio dela representa a face toda.
    if (sl > 1e-9 && Math.abs(cross(dir, sd)) / (len(dir) * sl) < 0.05) q = mul(add(seg[0], seg[1]), 0.5);
  }
  const off = (ref[0][0] - q[0]) * n[0] + (ref[0][1] - q[1]) * n[1];
  return mul(n, off);
}

/** Interseção das retas p+t·r e q+u·s (null se paralelas). */
function lineHit(p: P2, r: P2, q: P2, s: P2): P2 | null {
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(q, p), s) / den;
  return add(p, mul(r, t));
}

/** Área com sinal (positiva no sentido anti-horário). */
function signedArea(pts: P2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) a += cross(pts[i], pts[(i + 1) % pts.length]);
  return a / 2;
}

function pointInPoly(p: P2, pts: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSeg(p: P2, a: P2, b: P2): number {
  const ab = sub(b, a);
  const l2 = ab[0] ** 2 + ab[1] ** 2;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2));
  return len(sub(p, add(a, mul(ab, t))));
}

/** Poligonal deslocada `d` para a esquerda de cada segmento (d < 0: direita). */
export function offsetPolyline(pts: P2[], closed: boolean, d: number): P2[] {
  const n = pts.length;
  const segs: [P2, P2][] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if (len(sub(b, a)) < 1e-9) continue;
    const k = mul(leftNormal(a, b), d);
    segs.push([add(a, k), add(b, k)]);
  }
  if (!segs.length) return pts;
  const out: P2[] = [];
  const m = segs.length;
  for (let i = 0; i < m; i++) {
    if (!closed && i === 0) {
      out.push(segs[0][0]);
      continue;
    }
    const prev = segs[(i - 1 + m) % m];
    const cur = segs[i];
    out.push(lineHit(prev[0], sub(prev[1], prev[0]), cur[0], sub(cur[1], cur[0])) ?? cur[0]);
  }
  if (!closed) out.push(segs[m - 1][1]);
  return out;
}

/**
 * Offset: cópia da linha, arco, círculo, elipse ou poligonal a `dist` metros, do lado do ponto `side`.
 * Retorna null para entidades sem offset (textos, cotas) ou distância inválida.
 */
export function offsetEntity(e: DraftEntity, dist: number, side: P2): DraftEntity | null {
  if (!(dist > 0)) return null;
  const base = { ...e, id: newDraftId() };
  switch (e.kind) {
    case "linha": {
      const s = cross(sub(e.b, e.a), sub(side, e.a)) >= 0 ? 1 : -1;
      const k = mul(leftNormal(e.a, e.b), s * dist);
      return { ...base, kind: "linha", a: add(e.a, k), b: add(e.b, k) } as DraftEntity;
    }
    case "circulo":
    case "arco": {
      const out = len(sub(side, e.c)) > e.r;
      const r = out ? e.r + dist : e.r - dist;
      return r > 1e-6 ? ({ ...base, r } as DraftEntity) : null;
    }
    case "elipse": {
      // Aproximação: os dois semieixos crescem (ou diminuem) da mesma distância.
      const c = Math.cos(-e.rot);
      const sn = Math.sin(-e.rot);
      const v = sub(side, e.c);
      const lx = (v[0] * c - v[1] * sn) / e.rx;
      const ly = (v[0] * sn + v[1] * c) / e.ry;
      const s = lx * lx + ly * ly > 1 ? 1 : -1;
      const rx = e.rx + s * dist;
      const ry = e.ry + s * dist;
      return rx > 1e-6 && ry > 1e-6 ? ({ ...base, rx, ry } as DraftEntity) : null;
    }
    case "poligono": {
      if (e.pts.length < 2) return null;
      let s: number;
      if (e.closed && e.pts.length >= 3) {
        // Anti-horário: a esquerda é o interior.
        const inside = pointInPoly(side, e.pts);
        const ccw = signedArea(e.pts) > 0;
        s = inside === ccw ? 1 : -1;
      } else {
        let bi = 0;
        let bd = Infinity;
        for (let i = 0; i + 1 < e.pts.length; i++) {
          const k = distToSeg(side, e.pts[i], e.pts[i + 1]);
          if (k < bd) (bd = k), (bi = i);
        }
        s = cross(sub(e.pts[bi + 1], e.pts[bi]), sub(side, e.pts[bi])) >= 0 ? 1 : -1;
      }
      const { shape: _shape, ...rest } = base as Extract<DraftEntity, { kind: "poligono" }>;
      return { ...rest, kind: "poligono", pts: offsetPolyline(e.pts, e.closed, s * dist), closed: e.closed, shape: "poligonal" } as DraftEntity;
    }
    default:
      return null;
  }
}

/** Deslocamentos da matriz (sem o original): nx colunas × ny linhas, espaçamentos dx e dy. */
export function arrayOffsets(nx: number, ny: number, dx: number, dy: number): P2[] {
  const out: P2[] = [];
  const cx = Math.max(1, Math.floor(nx));
  const cy = Math.max(1, Math.floor(ny));
  for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) if (i || j) out.push([i * dx, j * dy]);
  return out;
}
