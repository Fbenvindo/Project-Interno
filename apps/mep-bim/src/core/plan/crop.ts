// Recorte de vista por polígono (retângulo ou poligonal desenhada pelo usuário), nas
// coordenadas do desenho da vista. Vale para polígonos côncavos: linhas são divididas nas
// arestas do recorte e ficam os pedaços com o meio dentro; preenchimentos que cruzam a borda
// são recortados triângulo a triângulo (o recorte é triangulado por orelhas).
import type { Prim } from "./drawing";
import type { P2 } from "./section";
import { cropGridLine } from "../grids";

const EPS = 1e-9;

/** Área com sinal (positiva = anti-horário). */
export function signedArea(poly: P2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Polígono válido para recorte: ≥ 3 vértices sem repetidos consecutivos e com área. */
export function normalizeCrop(pts: P2[]): P2[] | null {
  const out: P2[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) out.push([p[0], p[1]]);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-6) out.pop();
  if (out.length < 3 || Math.abs(signedArea(out)) < 1e-6) return null;
  return out;
}

/** Ponto dentro do polígono (par-ímpar; a borda conta como dentro). */
export function insidePolygon(p: P2, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    // Na borda?
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (Math.abs(cross) <= 1e-9 * Math.max(1, len) && p[0] >= Math.min(a[0], b[0]) - 1e-9 && p[0] <= Math.max(a[0], b[0]) + 1e-9 && p[1] >= Math.min(a[1], b[1]) - 1e-9 && p[1] <= Math.max(a[1], b[1]) + 1e-9)
      return true;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Pedaços do segmento a–b dentro do polígono. */
export function clipSegmentPoly(a: P2, b: P2, poly: P2[]): [P2, P2][] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const ts = [0, 1];
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % poly.length];
    const ex = d[0] - c[0];
    const ey = d[1] - c[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < EPS) continue;
    const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / den;
    const u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / den;
    if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const at = (t: number): P2 => [a[0] + dx * t, a[1] + dy * t];
  const out: [P2, P2][] = [];
  for (let i = 0; i < ts.length - 1; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    if (t1 - t0 < 1e-9) continue;
    if (!insidePolygon(at((t0 + t1) / 2), poly)) continue;
    const last = out[out.length - 1];
    // Pedaços contíguos viram um só.
    if (last && Math.hypot(last[1][0] - at(t0)[0], last[1][1] - at(t0)[1]) < 1e-9) last[1] = at(t1);
    else out.push([at(t0), at(t1)]);
  }
  return out;
}

/** Triangulação por orelhas (polígono simples). */
export function triangulate(poly: P2[]): [P2, P2, P2][] {
  const pts = signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
  const idx = pts.map((_, i) => i);
  const tris: [P2, P2, P2][] = [];
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const inTri = (p: P2, a: P2, b: P2, c: P2) => cross(a, b, p) >= -EPS && cross(b, c, p) >= -EPS && cross(c, a, p) >= -EPS;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length];
      const i1 = idx[k];
      const i2 = idx[(k + 1) % idx.length];
      const [a, b, c] = [pts[i0], pts[i1], pts[i2]];
      if (cross(a, b, c) <= EPS) continue; // reflexo ou colinear
      if (idx.some((j) => j !== i0 && j !== i1 && j !== i2 && inTri(pts[j], a, b, c))) continue;
      tris.push([a, b, c]);
      idx.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) {
      // Polígono degenerado (colineares): descarta um vértice e segue.
      idx.splice(0, 1);
    }
  }
  if (idx.length === 3) tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  return tris;
}

const ccw = (poly: P2[]) => (signedArea(poly) < 0 ? [...poly].reverse() : poly);

/** Polígono convexo (sem vértices reflexos). */
export function isConvex(poly: P2[]): boolean {
  const q = ccw(poly);
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    const c = q[(i + 2) % q.length];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-12) return false;
  }
  return true;
}

/** Polígono recortado por um polígono convexo anti-horário (Sutherland–Hodgman). */
function clipConvex(subject: P2[], clip: P2[]): P2[] {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const side = (p: P2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const src = out;
    out = [];
    for (let k = 0; k < src.length; k++) {
      const cur = src[k];
      const prev = src[(k + src.length - 1) % src.length];
      const sc = side(cur);
      const sp = side(prev);
      const cut = (): P2 => {
        const t = sp / (sp - sc);
        return [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
      };
      if (sc >= 0) {
        if (sp < 0) out.push(cut());
        out.push(cur);
      } else if (sp >= 0) out.push(cut());
    }
  }
  return out;
}

const segInfo = (p: Prim) => ({ weight: ("weight" in p ? p.weight : undefined) ?? 0.18, layer: p.layer, color: p.color, id: p.id, opacity: p.opacity, dashed: "dashed" in p ? p.dashed : undefined, dashdot: "dashdot" in p ? p.dashdot : undefined });

/**
 * Primitivas recortadas pelo polígono: linhas e contornos são cortados na borda, preenchimentos
 * recortados, círculos e textos ficam se o centro/ponto de inserção estiver dentro.
 */
export function cropPrims(prims: Prim[], crop: P2[]): Prim[] {
  const poly = normalizeCrop(crop);
  if (!poly) return prims;
  let tris: P2[][] | null = null;
  const out: Prim[] = [];
  for (const p of prims) {
    // Eixos do projeto: refeitos na borda do recorte (os círculos antigos saem).
    if (p.grid === "bubble") continue;
    if (p.t === "line" && p.grid) {
      out.push(...cropGridLine(p, poly));
      continue;
    }
    if (p.t === "line") {
      for (const [a, b] of clipSegmentPoly(p.a, p.b, poly)) out.push({ ...p, a, b });
    } else if (p.t === "poly") {
      if (p.pts.length < 2) continue;
      const ins = p.pts.map((q) => insidePolygon(q, poly));
      const n = p.pts.length;
      const segs: [P2, P2][] = [];
      let whole = true;
      for (let i = 0; i < (p.closed ? n : n - 1); i++) {
        const a = p.pts[i];
        const b = p.pts[(i + 1) % n];
        const parts = clipSegmentPoly(a, b, poly);
        if (!(parts.length === 1 && Math.hypot(parts[0][0][0] - a[0], parts[0][0][1] - a[1]) < 1e-9 && Math.hypot(parts[0][1][0] - b[0], parts[0][1][1] - b[1]) < 1e-9)) whole = false;
        segs.push(...parts);
      }
      if (whole && ins.every(Boolean)) {
        // Inteiro dentro; mas um recorte côncavo pode ficar dentro do preenchimento.
        if (!(p.closed && p.fill) || !poly.some((q) => insidePolygon(q, p.pts) && !p.pts.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 1e-9))) {
          out.push(p);
          continue;
        }
      }
      if (p.closed && p.fill) {
        // Preenchimento: recorte por triângulo (sem contorno), e o contorno como linhas.
        // Recorte convexo (ex.: retângulo): uma peça só; côncavo: uma por triângulo.
        tris ??= isConvex(poly) ? [ccw(poly)] : triangulate(poly);
        for (const t of tris) {
          const piece = clipConvex(p.pts, t);
          if (piece.length >= 3 && Math.abs(signedArea(piece)) > 1e-12) out.push({ ...p, pts: piece, weight: 0 });
        }
        if (p.weight > 0) for (const [a, b] of segs) out.push({ t: "line", a, b, ...segInfo(p) });
        continue;
      }
      if (!segs.length) continue;
      // Contorno aberto: emenda os pedaços contíguos em poligonais.
      let cur: P2[] = [segs[0][0], segs[0][1]];
      const flush = () => {
        if (cur.length === 2) out.push({ t: "line", a: cur[0], b: cur[1], ...segInfo(p) });
        else out.push({ ...p, pts: cur, closed: false, fill: undefined } as Prim);
      };
      for (let i = 1; i < segs.length; i++) {
        const last = cur[cur.length - 1];
        if (Math.hypot(last[0] - segs[i][0][0], last[1] - segs[i][0][1]) < 1e-9) cur.push(segs[i][1]);
        else {
          flush();
          cur = [segs[i][0], segs[i][1]];
        }
      }
      flush();
    } else if (p.t === "circle") {
      if (insidePolygon(p.c, poly)) out.push(p);
    } else if (insidePolygon(p.p, poly)) out.push(p);
  }
  return out;
}

/** Caixa do polígono de recorte. */
export function cropBounds(crop: P2[]): { min: P2; max: P2 } {
  const xs = crop.map((p) => p[0]);
  const ys = crop.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}
