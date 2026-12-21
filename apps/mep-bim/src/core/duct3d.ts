// Dutos de ar no 3D: seção retangular, circular ou oval varrida pelo eixo, com as curvas no raio
// do fabricante (ou cotovelo reto com veios), as reduções em cone, a boca de lobo nas derivações e
// as juntas de cada construção (flange TDC a cada módulo, luva do espiralado, perfil do painel MPU,
// flange de cantoneira do duto soldado), nas pontas das conexões e a cada módulo do trecho reto.
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import { runFittings, type Run } from "./runs";
import {
  DUCT_MATERIAL_COLOR,
  DUCT_MODULE,
  ductBendRadius,
  ductBranchShape,
  ductModelOf,
  ductReducerLength,
  isDuctRun,
  type DuctKind,
} from "./dutos";
import { add, cross, dot, hexRgb, len, mul, norm, sub } from "./conduit3d";
import { floorNormals } from "./tray3d";
import { ductLayout } from "./ductLayout";
import type { Vec3 } from "./types";

type RGB = [number, number, number];
type Shape = "rect" | "circ" | "oval";

export interface DuctPiece {
  /** "reta": trecho `index`; "curva"/"conexao": conexão `index` do trecho (ordem de runFittings). */
  kind: "reta" | "curva" | "conexao";
  index: number;
  /** Origem da malha (m, cena). */
  position: Vec3;
  mesh: ComponentMesh;
}

export interface DuctModels {
  pieces: Map<number, DuctPiece[]>;
  /** Conexões desenhadas aqui (`runId:index`): não levam o bloco genérico. */
  handled: Set<string>;
}

const shapeOf = (kind: DuctKind): Shape =>
  kind === "girotubo" ? "circ" : kind === "giroval" ? "oval" : "rect";

function inside(
  shape: Shape,
  w: number,
  h: number,
  x: number,
  y: number,
): boolean {
  if (shape === "circ") return x * x + y * y <= (w / 2) * (w / 2);
  if (shape === "rect") return Math.abs(x) <= w / 2 && Math.abs(y) <= h / 2;
  const a = Math.max(0, w / 2 - h / 2);
  if (Math.abs(y) > h / 2) return false;
  if (Math.abs(x) <= a) return true;
  const dx = Math.abs(x) - a;
  return dx * dx + y * y <= (h / 2) * (h / 2);
}

/** Contorno da seção (mm) nos ângulos dados (raios a partir do centro). */
function outline(
  shape: Shape,
  w: number,
  h: number,
  angles: number[],
): [number, number][] {
  return angles.map((t) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    let lo = 0;
    let hi = Math.max(w, h);
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (inside(shape, w, h, c * mid, s * mid)) lo = mid;
      else hi = mid;
    }
    return [c * lo, s * lo];
  });
}

/** Ângulos da seção: uniformes, mais os cantos dos retângulos (arestas vivas). */
function anglesFor(secs: { shape: Shape; w: number; h: number }[]): number[] {
  const set = new Set<number>();
  const n = secs.some((s) => s.shape !== "rect") ? 32 : 0;
  for (let i = 0; i < n; i++) set.add((i / n) * Math.PI * 2 - Math.PI);
  for (const s of secs)
    if (s.shape === "rect")
      for (const [sx, sy] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ])
        set.add(Math.atan2(sy * s.h, sx * s.w));
  return [...set].sort((x, y) => x - y);
}

interface Ring {
  p: Vec3;
  U: Vec3;
  N: Vec3;
  pts: [number, number][];
}

const at = (g: Ring, k: number): Vec3 =>
  add(g.p, add(mul(g.U, g.pts[k][0]), mul(g.N, g.pts[k][1])));

function sweep(
  m: MeshBuilder,
  rings: Ring[],
  color: RGB,
  capStart = false,
  capEnd = false,
) {
  const n = rings[0].pts.length;
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      m.quad(
        at(rings[i], k),
        at(rings[i], k1),
        at(rings[i + 1], k1),
        at(rings[i + 1], k),
        color,
      );
    }
  const cap = (g: Ring, flip: boolean) => {
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      if (flip) m.tri(g.p, at(g, k1), at(g, k), color);
      else m.tri(g.p, at(g, k), at(g, k1), color);
    }
  };
  if (capStart) cap(rings[0], false);
  if (capEnd) cap(rings[rings.length - 1], true);
}

/** Rotação de `v` em torno do eixo unitário `k` (Rodrigues). */
function rot(v: Vec3, k: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

/** Junta de cada construção: quanto sai da parede (mm), espessura ao longo do eixo (mm) e cor. */
const JOINT: Record<DuctKind, { out: number; thick: number; color: string }> = {
  tdc: { out: 35, thick: 16, color: "#8f969c" },
  soldado: { out: 40, thick: 12, color: "#4a4e52" },
  girotubo: { out: 8, thick: 100, color: "#aeb4b9" },
  giroval: { out: 8, thick: 100, color: "#aeb4b9" },
  mpu: { out: 12, thick: 40, color: "#b9bec3" },
};

const cache = new WeakMap<Run[], DuctModels>();

export function ductModels(runs: Run[]): DuctModels {
  const hit = cache.get(runs);
  if (hit) return hit;
  const out: DuctModels = { pieces: new Map(), handled: new Set() };
  const ducts = runs.filter(isDuctRun);
  if (!ducts.length) {
    cache.set(runs, out);
    return out;
  }
  const byId = new Map(runs.map((r) => [r.id, r]));
  const fits = runFittings(runs);
  const lay = ductLayout(runs);
  for (const run of ducts) {
    const model = ductModelOf(run)!;
    const shape = shapeOf(model.kind);
    const W = run.size.width;
    const H = shape === "circ" ? W : run.size.height;
    const color = hexRgb(DUCT_MATERIAL_COLOR[run.typeId] ?? "#c3c8cc");
    const jc = hexRgb(JOINT[model.kind].color);
    const v = run.vertices.map((p) => mul(p, 1000));
    const n = v.length;
    if (n < 2) continue;
    const dirs: Vec3[] = [];
    const lens: number[] = [];
    for (let i = 0; i + 1 < n; i++) {
      dirs.push(norm(sub(v[i + 1], v[i])));
      lens.push(len(sub(v[i + 1], v[i])));
    }
    const Ns = floorNormals(dirs);
    const Us = dirs.map((d, i) => norm(cross(d, Ns[i])));
    const own = fits.filter((f) => f.runId === run.id);
    const pieces: DuctPiece[] = [];
    const angles = anglesFor([{ shape, w: W, h: H }]);
    const pts = outline(shape, W, H, angles);
    // Eixo deslocado (redução excêntrica, trecho que segue da divisão): `u` à esquerda, `v` para cima.
    const off = lay.offset.get(run.id) ?? { u: 0, v: 0 };
    const shiftBy = (U: Vec3, N: Vec3): Vec3 => add(mul(U, -off.u * 1000), mul(N, off.v * 1000));
    const ring = (p: Vec3, k: number, o: Vec3, pp = pts, centered = false): Ring => ({
      p: sub(centered ? p : add(p, shiftBy(Us[k], Ns[k])), o),
      U: Us[k],
      N: Ns[k],
      pts: pp,
    });
    const jointRing = (m: MeshBuilder, c: Vec3, k: number, o: Vec3, dims?: { shape: Shape; w: number; h: number }) => {
      const J = JOINT[model.kind];
      const sec = dims ?? { shape, w: W, h: H };
      const ang = anglesFor([sec, { ...sec, w: sec.w + 2 * J.out, h: sec.h + 2 * J.out }]);
      const big = outline(sec.shape, sec.w + 2 * J.out, sec.h + 2 * J.out, ang);
      const d = dirs[k];
      sweep(
        m,
        [
          ring(sub(c, mul(d, J.thick / 2)), k, o, big, !!dims),
          ring(add(c, mul(d, J.thick / 2)), k, o, big, !!dims),
        ],
        jc,
        true,
        true,
      );
    };

    // Recuo das pontas retas em cada vértice (curvas) e nas pontas (reduções, ramais de tê).
    const trim: number[] = new Array(n).fill(0);
    const R: number[] = new Array(n).fill(0);
    const miter: boolean[] = new Array(n).fill(false);
    const curveIndex = new Map<number, number>();
    const curves = own.filter((f) => f.kind === "curva");
    for (let i = 1; i < n - 1; i++) {
      const c = dot(dirs[i - 1], dirs[i]);
      const theta = Math.acos(Math.max(-1, Math.min(1, c)));
      if (theta < Math.PI / 180) continue;
      const f = curves.find((q) => len(sub(mul(q.position, 1000), v[i])) < 5);
      if (f) curveIndex.set(i, f.index);
      // Dimensão da seção no plano da curva.
      const nIn = norm(sub(dirs[i], mul(dirs[i - 1], c)));
      const dim =
        Math.abs(dot(nIn, Us[i - 1])) >= Math.abs(dot(nIn, Ns[i - 1])) ? W : H;
      let rc = ductBendRadius(run, dim);
      const cap = Math.min(
        lens[i - 1] * (i - 1 === 0 ? 0.9 : 0.5),
        lens[i] * (i + 1 === n - 1 ? 0.9 : 0.5),
      );
      if (rc <= 0) {
        miter[i] = true;
        trim[i] = Math.min((dim / 2) * Math.tan(theta / 2) + 100, cap);
        continue;
      }
      let t = rc * Math.tan(theta / 2);
      if (t > cap) {
        t = cap;
        rc = t / Math.tan(theta / 2);
      }
      trim[i] = t;
      R[i] = rc;
    }
    const lt = lay.trim.get(run.id) ?? [0, 0];
    const startTrim = [lt[0] * 1000, lt[1] * 1000];
    const endPieces: {
      end: 0 | 1;
      build: (m: MeshBuilder, o: Vec3) => void;
      at: Vec3;
      index: number;
      kind: "conexao";
    }[] = [];
    for (const f of own) {
      if (f.kind !== "reducao" && f.kind !== "te") continue;
      if (lay.splitFittings.has(`${f.runId}:${f.index}`)) continue;
      const P = mul(f.position, 1000);
      const endAt =
        len(sub(P, v[0])) < 5 ? 0 : len(sub(P, v[n - 1])) < 5 ? 1 : -1;
      if (endAt < 0) continue;
      const end = endAt as 0 | 1;
      const k = end === 0 ? 0 : n - 2;
      const d = end === 0 ? dirs[0] : mul(dirs[n - 2], -1); // para dentro do trecho
      const segLen = lens[k];
      if (f.kind === "reducao") {
        const host = f.hostId != null ? byId.get(f.hostId) : undefined;
        const hm = host ? ductModelOf(host) : null;
        const hshape = hm ? shapeOf(hm.kind) : shape;
        const hW = f.size.width;
        const hH = hshape === "circ" ? hW : f.size.height;
        const Lr = Math.min(ductReducerLength(hW, hH, W, H), segLen * 0.8);
        startTrim[end] = Lr;
        const ang = anglesFor([
          { shape, w: W, h: H },
          { shape: hshape, w: hW, h: hH },
        ]);
        endPieces.push({
          end,
          at: P,
          index: f.index,
          kind: "conexao",
          build: (m, o) => {
            sweep(
              m,
              [
                ring(P, k, o, outline(hshape, hW, hH, ang), true),
                ring(add(P, mul(d, Lr)), k, o, outline(shape, W, H, ang)),
              ],
              color,
            );
            jointRing(m, P, k, o, { shape: hshape, w: hW, h: hH });
            jointRing(m, add(P, mul(d, Lr)), k, o);
          },
        });
        out.handled.add(`${run.id}:${f.index}`);
      } else if (f.hostId != null) {
        // Ramal de tê: o duto começa na parede do principal; boca de lobo como peça de transição.
        const host = byId.get(f.hostId);
        if (!host || !isDuctRun(host)) continue;
        const hshape = shapeOf(ductModelOf(host)!.kind);
        const hW = host.size.width;
        const hH = hshape === "circ" ? hW : host.size.height;
        const vertical = Math.abs(d[1]) > 0.7;
        const face = Math.min((vertical ? hH : hW) / 2, segLen * 0.5);
        const shapeB = ductBranchShape(model.derivacao, W / 1000);
        const L = Math.min(
          Math.max(shapeB.up.size, shapeB.down.size, 0.1) * 1000,
          segLen * 0.5 - face,
        );
        startTrim[end] = face + Math.max(L, 0);
        // Montante do principal: o lado do início dele.
        const hv = host.vertices.map((p) => mul(p, 1000));
        let dh: Vec3 = [1, 0, 0];
        for (let i = 0; i + 1 < hv.length; i++) {
          const e = sub(hv[i + 1], hv[i]);
          const l = len(e);
          if (l < 1) continue;
          const t = dot(sub(P, hv[i]), e) / (l * l);
          if (t >= -0.01 && t <= 1.01) dh = mul(e, 1 / l);
        }
        const up = mul(dh, -1);
        const side = dot(up, Us[k]) >= 0 ? 1 : -1;
        const c = shapeB.up.shape === "chamfer" ? shapeB.up.size * 1000 : 0;
        const ang = anglesFor([
          { shape, w: W, h: H },
          { shape, w: W + c, h: H },
        ]);
        const P0 = add(P, mul(d, face));
        const P1 = add(P0, mul(d, Math.max(L, 0)));
        endPieces.push({
          end,
          at: P0,
          index: f.index,
          kind: "conexao",
          build: (m, o) => {
            if (L > 1) {
              const r0 = ring(
                add(P0, mul(Us[k], (side * c) / 2)),
                k,
                o,
                outline(shape, W + c, H, ang),
              );
              const r1 = ring(P1, k, o, outline(shape, W, H, ang));
              sweep(m, [r0, r1], color);
            }
            jointRing(m, P1, k, o);
          },
        });
        out.handled.add(`${run.id}:${f.index}`);
      }
    }

    // Trechos retos (com as juntas a cada módulo e nas pontas das conexões) e as curvas.
    const module = DUCT_MODULE[model.kind] * 1000;
    for (let k = 0; k + 1 < n; k++) {
      const d = dirs[k];
      const a = add(v[k], mul(d, k === 0 ? startTrim[0] : trim[k]));
      const b = sub(v[k + 1], mul(d, k === n - 2 ? startTrim[1] : trim[k + 1]));
      const o = a;
      const m = new MeshBuilder();
      const L = dot(sub(b, a), d);
      if (L > 1) {
        sweep(
          m,
          [ring(a, k, o), ring(b, k, o)],
          color,
          k === 0 && !startTrim[0],
          k === n - 2 && !startTrim[1],
        );
        if ((k > 0 && trim[k] > 0) || (k === 0 && startTrim[0] > 0))
          jointRing(m, a, k, o);
        if ((k < n - 2 && trim[k + 1] > 0) || (k === n - 2 && startTrim[1] > 0))
          jointRing(m, b, k, o);
        for (let s = module; s < L - 150; s += module)
          jointRing(m, add(a, mul(d, s)), k, o);
      }
      pieces.push({
        kind: "reta",
        index: k,
        position: mul(o, 1 / 1000),
        mesh: m.build(),
      });
      const j = k + 1;
      if (j < n - 1 && trim[j] > 0) {
        const cm = new MeshBuilder();
        const co = b;
        if (miter[j]) {
          // Cotovelo reto: as duas pernas até além do canto (a quina externa fechada).
          const e = trim[j];
          sweep(
            cm,
            [
              ring(b, j - 1, co),
              ring(add(v[j], mul(dirs[j - 1], e - 100)), j - 1, co),
            ],
            color,
          );
          const c2 = add(v[j], mul(dirs[j], trim[j]));
          sweep(
            cm,
            [ring(sub(v[j], mul(dirs[j], e - 100)), j, co), ring(c2, j, co)],
            color,
          );
        } else {
          const d1 = dirs[j - 1];
          const d2 = dirs[j];
          const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
          const nIn = norm(sub(d2, mul(d1, dot(d1, d2))));
          const C = add(b, mul(nIn, R[j]));
          const bin = norm(cross(d1, nIn));
          // Gomos no circular/oval (como a curva espiralada); retangular liso.
          const steps = Math.max(4, Math.ceil(theta / (Math.PI / 24)));
          const rings: Ring[] = [];
          for (let q = 0; q <= steps; q++) {
            const f = (theta * q) / steps;
            const p = add(C, rot(sub(b, C), bin, f));
            const U = rot(Us[j - 1], bin, f);
            const N = rot(Ns[j - 1], bin, f);
            rings.push({ p: sub(add(p, shiftBy(U, N)), co), U, N, pts });
          }
          sweep(cm, rings, color);
          if (shape !== "rect") {
            const gomos = Math.max(2, Math.round(theta / (Math.PI / 8)));
            const fine = outline(shape, W + 6, H + 6, angles);
            for (let q = 1; q < gomos; q++) {
              const f = (theta * q) / gomos;
              const p = add(C, rot(sub(b, C), bin, f));
              const tg = rot(d1, bin, f);
              const U = rot(Us[j - 1], bin, f);
              const N = rot(Ns[j - 1], bin, f);
              sweep(
                cm,
                [
                  { p: sub(add(sub(p, mul(tg, 6)), shiftBy(U, N)), co), U, N, pts: fine },
                  { p: sub(add(add(p, mul(tg, 6)), shiftBy(U, N)), co), U, N, pts: fine },
                ],
                jc,
              );
            }
          }
        }
        const fi = curveIndex.get(j);
        if (fi != null) {
          pieces.push({
            kind: "curva",
            index: fi,
            position: mul(co, 1 / 1000),
            mesh: cm.build(),
          });
          out.handled.add(`${run.id}:${fi}`);
        } else
          pieces.push({
            kind: "reta",
            index: k,
            position: mul(co, 1 / 1000),
            mesh: cm.build(),
          });
      }
    }
    // Divisão tipo 1 (este é o ramal): a curva do ramal saindo da faixa de cima do principal.
    for (const S of lay.splits) {
      if (S.branch.id !== run.id) continue;
      const X = mul(S.X, 1000);
      const [W1, W3, W4, ri] = [S.W1 * 1000, S.W3 * 1000, S.W4 * 1000, S.ri * 1000];
      const up: Vec3 = [0, 1, 0];
      const U0 = norm(cross(S.dh, up));
      const kx = norm(cross(S.dh, S.n));
      const rc = ri + W4 / 2;
      const S0 = add(add(X, mul(S.dh, -(W4 / 2 + ri))), mul(S.n, W1 / 2 - W4 / 2));
      const C3 = add(S0, mul(S.n, rc));
      const m = new MeshBuilder();
      const rings: Ring[] = [];
      for (let q = 0; q <= 12; q++) {
        const f = (Math.PI / 2) * (q / 12);
        rings.push({ p: sub(add(C3, rot(sub(S0, C3), kx, f)), X), U: rot(U0, kx, f), N: up, pts });
      }
      sweep(m, rings, color);
      const J = JOINT[model.kind];
      const flange = (c: Vec3, d: Vec3, U: Vec3, w: number, h: number) => {
        const sec = { shape, w, h };
        const ang = anglesFor([sec, { ...sec, w: w + 2 * J.out, h: h + 2 * J.out }]);
        const big = outline(shape, w + 2 * J.out, h + 2 * J.out, ang);
        sweep(m, [
          { p: sub(sub(c, mul(d, J.thick / 2)), X), U, N: up, pts: big },
          { p: sub(add(c, mul(d, J.thick / 2)), X), U, N: up, pts: big },
        ], jc, true, true);
      };
      // As juntas do principal e do ramal vêm nas pontas deles; a do que segue, no fim da peça.
      flange(add(add(X, mul(S.dh, W4 / 2)), mul(S.n, -W1 / 2 + W3 / 2)), S.dh, U0, W3, S.through.size.height);
      pieces.push({ kind: "conexao", index: S.fitting.index, position: S.X, mesh: m.build() });
      out.handled.add(`${run.id}:${S.fitting.index}`);
    }
    for (const ep of endPieces) {
      const m = new MeshBuilder();
      ep.build(m, ep.at);
      pieces.push({
        kind: ep.kind,
        index: ep.index,
        position: mul(ep.at, 1 / 1000),
        mesh: m.build(),
      });
    }
    out.pieces.set(run.id, pieces);
  }
  cache.set(runs, out);
  return out;
}
