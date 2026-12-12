// Geometria das peças hidráulicas (mm): tubos, sólidos de revolução, sextavados, flanges, manômetro,
// volantes e um referencial local para montar conjuntos. Eixos locais do app: X largura, Y para cima, Z
// para fora da parede.

/** O que os desenhos usam do MeshBuilder (também implementado pelo referencial local `at`). */
export interface MB {
  tri(a: V, b: V, c: V, col: C): void;
  quad(a: V, b: V, c: V, d: V, col: C): void;
  box(min: V, max: V, col: C): void;
}
export type V = [number, number, number];
export type C = [number, number, number];
export const PVC: C = [242, 236, 222],
  PVCB: C = [230, 222, 205],
  ESG: C = [236, 236, 236],
  ESGB: C = [222, 222, 222],
  BRZ: C = [176, 120, 60],
  LAT: C = [210, 170, 70],
  CR: C = [214, 218, 224],
  CR2: C = [178, 184, 192],
  WALL: C = [205, 196, 186],
  WALLF: C = [232, 228, 220],
  RUB: C = [40, 40, 44],
  BLK: C = [50, 50, 54];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a: V) => Math.hypot(...a);
export const norm = (a: V) => mul(a, 1 / len(a));
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export function basis(d: V): [V, V] {
  const t: V = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(d, t));
  return [u, cross(d, u)];
}
/** Tubo (tronco de cone) entre dois pontos, com tampas. */
export function tube(
  m: MB,
  a: V,
  b: V,
  r1: number,
  c: C,
  r2 = r1,
  n = 28,
  caps = true,
  axis?: V,
) {
  // Comprimento nulo (anel plano de um perfil de revolução): usa o eixo informado; sem eixo, nada a desenhar.
  const ab = sub(b, a);
  if (len(ab) < 1e-9 && !axis) return;
  const d = len(ab) < 1e-9 ? norm(axis!) : norm(ab);
  const [u, v] = basis(d);
  const ring = (p: V, r: number) =>
    Array.from({ length: n }, (_, i): V => {
      const t = (i / n) * Math.PI * 2;
      return add(p, add(mul(u, r * Math.cos(t)), mul(v, r * Math.sin(t))));
    });
  const A = ring(a, r1),
    Bq = ring(b, r2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    m.quad(A[i], A[j], Bq[j], Bq[i], c);
    if (caps) {
      m.tri(a, A[j], A[i], c);
      m.tri(b, Bq[i], Bq[j], c);
    }
  }
}
/** Arco de tubo (raio R) de `a0` a `a1` (rad) no plano (e1,e2) com centro c: anéis com referencial fixo. */
export function arc(
  m: MB,
  c: V,
  e1: V,
  e2: V,
  R: number,
  a0: number,
  a1: number,
  r: number,
  col: C,
  seg = 16,
  n = 28,
) {
  const e3 = cross(e1, e2);
  const ring = (t: number) => {
    const rad = add(mul(e1, Math.cos(t)), mul(e2, Math.sin(t)));
    const p = add(c, mul(rad, R));
    return Array.from({ length: n }, (_, i): V => {
      const q = (i / n) * Math.PI * 2;
      return add(p, add(mul(rad, r * Math.cos(q)), mul(e3, r * Math.sin(q))));
    });
  };
  for (let i = 0; i < seg; i++) {
    const A = ring(a0 + ((a1 - a0) * i) / seg),
      Bq = ring(a0 + ((a1 - a0) * (i + 1)) / seg);
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      m.quad(A[k], Bq[k], Bq[j], A[j], col);
    }
  }
}
export const NIQ: C = [205, 209, 214],
  NIQ2: C = [178, 183, 190],
  NIQD: C = [120, 124, 130],
  AZ: C = [38, 92, 205],
  BZ: C = [190, 140, 72],
  BZ2: C = [168, 118, 58],
  BZD: C = [110, 76, 40],
  VM: C = [196, 38, 36],
  VMD: C = [150, 30, 28],
  FE: C = [64, 68, 76],
  AC: C = [170, 174, 180],
  BR: C = [250, 250, 248],
  PR: C = [30, 30, 34];
export type P = [number, number];
/** Sólido de revolução: perfil [t, r] ao longo de dir a partir de o. */
export function lathe(
  m: MB,
  o: V,
  dir: V,
  prof: P[],
  col: C,
  n = 48,
  capA = true,
  capB = true,
) {
  const d = norm(dir);
  for (let i = 0; i + 1 < prof.length; i++)
    tube(
      m,
      add(o, mul(d, prof[i][0])),
      add(o, mul(d, prof[i + 1][0])),
      prof[i][1],
      col,
      prof[i + 1][1],
      n,
      false,
      d,
    );
  if (capA) disc(m, add(o, mul(d, prof[0][0])), d, prof[0][1], col, n);
  if (capB)
    disc(
      m,
      add(o, mul(d, prof[prof.length - 1][0])),
      d,
      prof[prof.length - 1][1],
      col,
      n,
    );
}
export function ringPts(p: V, d: V, r: number, n: number, hex = 0): V[] {
  const [u, v] = basis(norm(d));
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    let rr = r;
    if (hex) {
      const a = ((t * 180) / Math.PI) % 60;
      rr = (hex * Math.cos(Math.PI / 6)) / Math.cos(((a - 30) * Math.PI) / 180);
    }
    return add(p, add(mul(u, rr * Math.cos(t)), mul(v, rr * Math.sin(t))));
  });
}
export function disc(
  m: MB,
  p: V,
  d: V,
  r: number,
  col: C,
  n = 48,
  rin = 0,
  hexOut = 0,
) {
  const A = ringPts(p, d, r, n, hexOut);
  if (!rin) {
    for (let i = 0; i < n; i++) m.tri(p, A[i], A[(i + 1) % n], col);
    return;
  }
  const B = ringPts(p, d, rin, n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    m.quad(A[i], A[j], B[j], B[i], col);
  }
}
/** Boca com rosca fêmea: face anular (sextavada ou redonda) + furo com filetes. */
export function porta(
  m: MB,
  p: V,
  dir: V,
  rFace: number,
  rIn: number,
  depth: number,
  col: C,
  dark: C,
  hexR = 0,
) {
  disc(m, p, dir, rFace, col, 48, rIn, hexR);
  const d = norm(dir),
    steps = Math.max(4, Math.round(depth / (rIn * 0.18)));
  const prof: P[] = [];
  for (let k = 0; k <= steps; k++)
    prof.push([-(depth * k) / steps, k % 2 ? rIn * 0.93 : rIn]);
  lathe(m, p, d, prof, dark, 40, false, false);
  disc(m, add(p, mul(d, -depth)), d, rIn, [40, 40, 44], 40);
}
/** Sextavado com chanfro nas pontas (R = raio do canto). */
export function hexCh(m: MB, a: V, b: V, R: number, col: C) {
  const d = sub(b, a),
    L = len(d),
    dn = norm(d),
    ch = Math.min(L * 0.15, R * 0.12);
  lathe(
    m,
    a,
    dn,
    [
      [0, R * 0.9],
      [ch, R],
      [L - ch, R],
      [L, R * 0.9],
    ],
    col,
    6,
    false,
    false,
  );
}
/** Barra orientada (lâmina de alavanca) de a a b, largura w (em z), espessura t (no plano). */
export function bar(m: MB, a: V, b: V, w: number, t: number, col: C) {
  const d = norm(sub(b, a)),
    z: V = [0, 0, 1],
    nrm = norm(cross(z, d));
  const c = (p: V, sw: number, st: number): V =>
    add(add(p, mul(z, (sw * w) / 2)), mul(nrm, (st * t) / 2));
  const A = [c(a, -1, -1), c(a, 1, -1), c(a, 1, 1), c(a, -1, 1)],
    B = [c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    m.quad(A[i], A[j], B[j], B[i], col);
  }
  m.quad(A[0], A[1], A[2], A[3], col);
  m.quad(B[0], B[1], B[2], B[3], col);
}
// ---------------- Esfera Tupy
export interface Esf {
  d: number;
  L: number;
  S: number;
  rb: number;
  H: number;
  lev: number;
}
export function esfera(m: MB, s: Esf, heavy = false) {
  const R = s.S / Math.sqrt(3),
    Lh = s.L * 0.27,
    X = s.L / 2;
  for (const sg of [-1, 1]) {
    hexCh(m, [sg * X, 0, 0], [sg * (X - Lh), 0, 0], R, NIQ);
    porta(
      m,
      [sg * X, 0, 0],
      [sg, 0, 0],
      R * 0.9,
      s.d / 2,
      Lh * 0.9,
      NIQ,
      NIQD,
      R * 0.9,
    );
    lathe(
      m,
      [sg * (X - Lh), 0, 0],
      [-sg, 0, 0],
      [
        [0, s.rb * 0.86],
        [s.L * 0.03, s.rb * 0.88],
      ],
      NIQ2,
      48,
      true,
      false,
    );
  }
  const xb = X - Lh - s.L * 0.03;
  lathe(
    m,
    [-xb, 0, 0],
    [1, 0, 0],
    [
      [0, s.rb * 0.9],
      [xb * 0.25, s.rb * 0.99],
      [xb, s.rb * (heavy ? 1.08 : 1.04)],
      [xb * 1.75, s.rb * 0.99],
      [xb * 2, s.rb * 0.9],
    ],
    NIQ,
    48,
    false,
    false,
  );
  lathe(
    m,
    [-xb * 0.62, 0, 0],
    [1, 0, 0],
    [
      [0, s.rb * 1.0],
      [0.8, s.rb * 0.97],
      [1.6, s.rb * 1.0],
    ],
    NIQD,
    48,
    false,
    false,
  ); // linha de união do corpo
  // castelo da haste
  const yb = s.rb * 0.8,
    r1 = s.d * 0.34;
  lathe(
    m,
    [0, yb, 0],
    [0, 1, 0],
    [
      [0, r1 * 1.25],
      [s.H * 0.18, r1],
      [s.H * 0.46, r1 * 0.98],
    ],
    NIQ,
    40,
    false,
    true,
  );
  hexCh(m, [0, s.H * 0.46 + yb, 0], [0, s.H * 0.62 + yb, 0], r1 * 0.95, NIQ2); // porca de gaxeta
  const yt = s.H * 0.62 + yb,
    w = Math.max(11, s.d * 0.5),
    t = Math.max(2.4, s.d * 0.075);
  m.box(
    [-s.d * 0.12, yt, -s.d * 0.12],
    [s.d * 0.12, yt + t * 2, s.d * 0.12],
    NIQ2,
  ); // haste quadrada
  m.box(
    [-s.rb * 0.15, yb + s.H * 0.05, s.rb * 0.55],
    [s.rb * 0.15, yb + s.H * 0.2, s.rb * 0.85],
    NIQ2,
  ); // batente
  // alavanca: anel em volta da haste, dobra e manopla com capa azul
  const y0 = yt + t / 2,
    a: V = [-w * 0.55, y0, 0],
    b: V = [w * 0.9, y0, 0],
    c: V = [w * 0.9 + s.lev * 0.17, y0 + s.lev * 0.075, 0],
    e: V = [s.lev, y0 + s.lev * 0.075, 0];
  bar(m, a, b, w, t, NIQ);
  bar(m, b, c, w, t, NIQ);
  bar(m, c, e, w * 0.9, t, NIQ);
  tube(
    m,
    [-w * 0.55, y0 - t / 2, 0],
    [-w * 0.55, y0 + t / 2, 0],
    w / 2,
    NIQ,
    w / 2,
    24,
  );
  const gs: V = [c[0] + (e[0] - c[0]) * 0.18, e[1], 0];
  bar(m, gs, e, w * 1.12, t * 3.2, AZ);
  tube(
    m,
    [e[0], e[1] - t * 1.6, 0],
    [e[0], e[1] + t * 1.6, 0],
    w * 0.56,
    AZ,
    w * 0.56,
    24,
  );
  hexCh(
    m,
    [0, yt + t * 2, 0],
    [0, yt + t * 2 + s.d * 0.22, 0],
    s.d * 0.2,
    NIQ2,
  ); // porca da alavanca
  disc(m, [0, yt + t * 2 + s.d * 0.22, 0], [0, 1, 0], s.d * 0.2 * 0.9, NIQ2, 6);
}
// ---------------- Volante redondo (aro torneado + 4 raios + cubo)
export function volante(m: MB, y: number, R: number, col = VM) {
  arc(
    m,
    [0, y, 0],
    [1, 0, 0],
    [0, 0, 1],
    R,
    0,
    Math.PI * 2,
    R * 0.085,
    col,
    48,
    16,
  );
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    lathe(
      m,
      [0, y, 0],
      [Math.cos(a), 0.12, Math.sin(a)],
      [
        [R * 0.12, R * 0.075],
        [R * 0.95, R * 0.055],
      ],
      col,
      16,
      false,
      false,
    );
  }
  lathe(
    m,
    [0, y - R * 0.12, 0],
    [0, 1, 0],
    [
      [0, R * 0.17],
      [R * 0.24, R * 0.17],
    ],
    col,
    32,
  );
  hexCh(m, [0, y + R * 0.12, 0], [0, y + R * 0.24, 0], R * 0.1, AC);
}
// ---------------- Corpo bronze roscado em linha (eixo x)
export function corpoLinha(m: MB, d: number, L: number, rb: number, col = BZ) {
  const R = (d * 1.4) / Math.sqrt(3),
    Lh = L * 0.2;
  for (const sg of [-1, 1]) {
    hexCh(m, [(sg * L) / 2, 0, 0], [sg * (L / 2 - Lh), 0, 0], R, col);
    porta(
      m,
      [(sg * L) / 2, 0, 0],
      [sg, 0, 0],
      R * 0.9,
      d / 2,
      Lh * 0.9,
      col,
      BZD,
      R * 0.9,
    );
  }
  const x = L / 2 - Lh;
  lathe(
    m,
    [-x, 0, 0],
    [1, 0, 0],
    [
      [0, d * 0.62],
      [x * 0.3, rb * 0.92],
      [x, rb],
      [x * 1.7, rb * 0.92],
      [2 * x, d * 0.62],
    ],
    col,
    48,
    false,
    false,
  );
}
export function seta(
  m: MB,
  x0: number,
  x1: number,
  z: number,
  h: number,
  col: C,
) {
  m.box([x0, -h * 0.18, z], [x1 - h * 0.7, h * 0.18, z + h * 0.25], col);
  const A: V = [x1 - h * 0.7, h * 0.5, z + h * 0.25],
    B: V = [x1 - h * 0.7, -h * 0.5, z + h * 0.25],
    T: V = [x1, 0, z + h * 0.25];
  m.tri(A, B, T, col);
  m.tri([A[0], A[1], z], [B[0], B[1], z], [T[0], T[1], z], col);
  m.quad([A[0], A[1], z], A, T, [T[0], T[1], z], col);
  m.quad([B[0], B[1], z], [T[0], T[1], z], T, B, col);
}
export function castelo(m: MB, y0: number, d: number, hTop: number, col = BZ) {
  hexCh(m, [0, y0, 0], [0, y0 + d * 0.5, 0], d * 0.95, col); // porca de união do castelo
  lathe(
    m,
    [0, y0 + d * 0.5, 0],
    [0, 1, 0],
    [
      [0, d * 0.62],
      [d * 0.6, d * 0.5],
      [d * 0.9, d * 0.45],
    ],
    col,
    40,
    false,
    true,
  );
  hexCh(m, [0, y0 + d * 1.4, 0], [0, y0 + d * 1.75, 0], d * 0.42, col); // porca de gaxeta
  const prof: P[] = [];
  const n = 14,
    h0 = y0 + d * 1.75;
  for (let k = 0; k <= n; k++)
    prof.push([((hTop - h0) * k) / n, k % 2 ? d * 0.15 : d * 0.17]);
  lathe(m, [0, h0, 0], [0, 1, 0], prof, AC, 24, false, true); // haste com rosca
}
export const EPX: C = [34, 82, 165],
  EPX2: C = [26, 64, 132],
  INOXp: C = [200, 204, 210],
  CU: C = [196, 120, 70];
/** Manômetro com mostrador voltado para dir. */
export function manometro(m: MB, p: V, dir: V, r: number) {
  const d = norm(dir);
  lathe(
    m,
    p,
    d,
    [
      [0, r * 0.2],
      [r * 0.5, r * 0.2],
    ],
    BZ,
    16,
    false,
    false,
  );
  hexCh(m, add(p, mul(d, r * 0.5)), add(p, mul(d, r * 0.75)), r * 0.28, BZ2);
  const c = add(p, mul(d, r * 0.75));
  lathe(
    m,
    c,
    d,
    [
      [0, r],
      [r * 0.45, r * 1.04],
      [r * 0.5, r],
    ],
    AC,
    40,
    true,
    false,
  );
  const f = add(c, mul(d, r * 0.5));
  disc(m, f, d, r * 0.92, BR, 40);
  const [u, v] = basis(d);
  for (let k = 0; k <= 10; k++) {
    const a = Math.PI * (1.25 - (1.5 * k) / 10);
    const q = add(
      add(f, mul(u, r * 0.72 * Math.cos(a))),
      mul(v, r * 0.72 * Math.sin(a)),
    );
    lathe(
      m,
      q,
      d,
      [
        [0, r * 0.05],
        [0.3, r * 0.05],
      ],
      PR,
      6,
    );
  }
  const tip = add(add(f, mul(u, r * 0.5)), mul(v, r * 0.4));
  tube(
    m,
    add(f, mul(d, 0.4)),
    add(tip, mul(d, 0.4)),
    r * 0.04,
    VM,
    r * 0.04,
    6,
  );
}
/** Flange (disco com furos de parafuso) no eixo x em x0, voltado para sg. */
export function flange(
  m: MB,
  x0: number,
  sg: number,
  D: number,
  t: number,
  dn: number,
  nb: number,
  col: C,
) {
  lathe(
    m,
    [x0, 0, 0],
    [-sg, 0, 0],
    [
      [0, D / 2],
      [t, D / 2],
      [t * 1.8, dn * 0.65],
    ],
    col,
    64,
    false,
    false,
  );
  disc(m, [x0, 0, 0], [sg, 0, 0], D / 2, col, 64, dn / 2);
  lathe(
    m,
    [x0, 0, 0],
    [-sg, 0, 0],
    [
      [0, dn / 2],
      [t * 2, dn / 2],
    ],
    [40, 42, 46],
    40,
    false,
    false,
  );
  const rc = (D / 2 + dn / 2) / 2 + D * 0.04;
  for (let k = 0; k < nb; k++) {
    const a = Math.PI / nb + (k * 2 * Math.PI) / nb,
      y = rc * Math.sin(a),
      z = rc * Math.cos(a);
    hexCh(
      m,
      [x0 + sg * 0.5, y, z],
      [x0 + sg * D * 0.07, y, z],
      D * 0.045,
      INOXp,
    );
    lathe(
      m,
      [x0, y, z],
      [-sg, 0, 0],
      [
        [0, D * 0.028],
        [t + D * 0.06, D * 0.028],
      ],
      INOXp,
      12,
      false,
      true,
    );
  }
}
// ---- Ação direta Caleffi 5330 (inclinada): B=64/66 comprimento, campânula Ø46, 72,5 acima do eixo, 22,5 abaixo
export class XB implements MB {
  constructor(
    public m: MB,
    public o: V,
    public ex: V,
    public ey: V,
    public ez: V,
  ) {}
  T(p: V): V {
    return add(
      this.o,
      add(add(mul(this.ex, p[0]), mul(this.ey, p[1])), mul(this.ez, p[2])),
    );
  }
  tri(a: V, b: V, c: V, col: C) {
    this.m.tri(this.T(a), this.T(b), this.T(c), col);
  }
  quad(a: V, b: V, c: V, d: V, col: C) {
    this.m.quad(this.T(a), this.T(b), this.T(c), this.T(d), col);
  }
  box(n: V, x: V, col: C) {
    const P = (i: number): V => [
      i & 1 ? x[0] : n[0],
      i & 2 ? x[1] : n[1],
      i & 4 ? x[2] : n[2],
    ];
    for (const f of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
    ])
      this.quad(P(f[0]), P(f[1]), P(f[2]), P(f[3]), col);
  }
}
export const at = (
  m: MB,
  o: V,
  ex: V = [1, 0, 0],
  ey: V = [0, 1, 0],
  ez: V = cross(ex, ey),
) => new XB(m, o, ex, ey, ez) as MB;
export const GR: C = [52, 128, 84],
  GR2: C = [38, 100, 64],
  OUROY: C = [196, 150, 62],
  ACO: C = [96, 99, 106],
  ACO2: C = [80, 83, 90],
  PTO: C = [34, 36, 40],
  HID: C = [36, 70, 150],
  VENT: C = [150, 34, 36];
// Flanges PN16 (Ø externo) e comprimentos face a face por DN
export const DF: Record<number, number> = {
  25: 115,
  32: 140,
  50: 165,
  65: 185,
  80: 200,
  100: 220,
  150: 285,
  200: 340,
};
export const GAV: Record<number, number> = {
  50: 150,
  65: 170,
  80: 180,
  100: 190,
  150: 210,
  200: 230,
}; // gaveta F4 (DIN 3352)
export const YF: Record<number, number> = {
  50: 230,
  65: 290,
  80: 310,
  100: 350,
  150: 480,
  200: 600,
}; // filtro Y EN 558-1 s.1
// Bermad 720 (folha BR Rev.01 jan/23): L, H, H1, An, R, A/B, C, peso
export const B720: Record<
  number,
  {
    L: number;
    H: number;
    H1: number;
    An: number;
    R: number;
    AB: number;
    C: number;
    kg: number;
    kv: number;
  }
> = {
  50: {
    L: 230,
    H: 244,
    H1: 150,
    An: 165,
    R: 82.5,
    AB: 183,
    C: 180,
    kg: 9.7,
    kv: 50,
  },
  65: {
    L: 290,
    H: 250,
    H1: 150,
    An: 185,
    R: 100,
    AB: 193,
    C: 180,
    kg: 13.2,
    kv: 55,
  },
  80: {
    L: 310,
    H: 305,
    H1: 150,
    An: 200,
    R: 100,
    AB: 200,
    C: 230,
    kg: 21,
    kv: 115,
  },
  100: {
    L: 350,
    H: 369,
    H1: 150,
    An: 235,
    R: 118,
    AB: 218,
    C: 275,
    kg: 31,
    kv: 200,
  },
  150: {
    L: 480,
    H: 500,
    H1: 150,
    An: 320,
    R: 150,
    AB: 260,
    C: 385,
    kg: 70,
    kv: 460,
  },
  200: {
    L: 600,
    H: 592,
    H1: 150,
    An: 390,
    R: 180,
    AB: 295,
    C: 460,
    kg: 115,
    kv: 815,
  },
};
/** Tubulação poligonal com dobras curtas (mangueira/tubo de comando). */
export function linha(m: MB, pts: V[], r: number, col: C) {
  for (let i = 0; i + 1 < pts.length; i++)
    tube(m, pts[i], pts[i + 1], r, col, r, 12, false);
  for (let i = 1; i + 1 < pts.length; i++)
    lathe(
      m,
      pts[i],
      [0, 1, 0],
      [
        [-r, r * 1.02],
        [r, r * 1.02],
      ],
      col,
      12,
    );
}
/** Conexão do circuito (porca sextavada) num ponto. */
export const porca = (m: MB, p: V, d: V, r: number, col = OUROY) =>
  hexCh(
    m,
    sub(p, mul(norm(d), r * 0.8)),
    add(p, mul(norm(d), r * 0.8)),
    r * 1.6,
    col,
  );

/** Construtor de malha das peças (sem depender dos outros módulos de geometria). */
export class HBuilder implements MB {
  private pos: number[] = [];
  private idx: number[] = [];
  private col: number[] = [];
  tri(a: V, b: V, c: V, color: C) {
    const i = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c);
    this.idx.push(i, i + 1, i + 2);
    this.col.push(...color);
  }
  quad(a: V, b: V, c: V, d: V, color: C) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  box(n: V, x: V, col: C) {
    const P = (i: number): V => [
      i & 1 ? x[0] : n[0],
      i & 2 ? x[1] : n[1],
      i & 4 ? x[2] : n[2],
    ];
    for (const f of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
    ])
      this.quad(P(f[0]), P(f[1]), P(f[2]), P(f[3]), col);
  }
  build(): {
    positions: Float32Array;
    indices: Uint32Array;
    triColors: Uint8Array;
  } {
    return {
      positions: Float32Array.from(this.pos),
      indices: Uint32Array.from(this.idx),
      triColors: Uint8Array.from(this.col),
    };
  }
}
