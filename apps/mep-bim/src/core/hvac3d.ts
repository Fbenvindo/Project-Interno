// Modelos 3D dos equipamentos de climatização (hvac.ts): caixa externa do catálogo, detalhes indicativos.
import { MeshBuilder } from "./boxModels";
import { HVAC_BY_ID, hvacModel, type HvacModel } from "./hvac";
import type { ComponentMesh } from "./library";

// ---- Modelos 3D ----------------------------------------------------------------------------

type V = [number, number, number];
type C = [number, number, number];
const W: C = [238, 240, 242];
const GR: C = [205, 208, 212];
const DK: C = [58, 62, 68];
const MID: C = [120, 126, 132];
const FIN: C = [176, 182, 188];
const FIN2: C = [150, 156, 162];
const CU: C = [184, 115, 51];
const BLUE: C = [70, 140, 200];
const RED: C = [200, 80, 70];
const GRN: C = [70, 160, 110];
const LED: C = [90, 200, 120];
const STEEL: C = [168, 172, 176];

const B = (b: MeshBuilder, p: V, q: V, c: C) =>
  b.box(
    [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])],
    [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])],
    c,
  );
/** Cilindro pelo diâmetro. */
const cyl = (
  b: MeshBuilder,
  c: V,
  axis: 0 | 1 | 2,
  d: number,
  len: number,
  col: C,
  sides = 16,
  phase = 0,
) => b.prism(c, axis, d / 2, len, col, sides, phase);

/** Ventilador com grade: na face +z (axis 2) ou no topo (axis 1). */
function fan(b: MeshBuilder, c: V, r: number, axis: 1 | 2) {
  const at = (off: number): V =>
    axis === 2 ? [c[0], c[1], c[2] + off] : [c[0], c[1] + off, c[2]];
  cyl(b, c, axis, r * 2, 6, DK, 32);
  for (let k = 1; k <= 5; k++)
    cyl(b, at(3 + 0.5 * k), axis, ((r * k) / 5) * 2, 1.2, k % 2 ? MID : DK, 32);
  for (let a = 0; a < 4; a += 2) {
    const ang = (a * Math.PI) / 4;
    const len = 2 * r;
    const sz: V =
      axis === 2
        ? [
            Math.abs(Math.cos(ang)) * len + 4,
            Math.abs(Math.sin(ang)) * len + 4,
            2,
          ]
        : [
            Math.abs(Math.cos(ang)) * len + 4,
            2,
            Math.abs(Math.sin(ang)) * len + 4,
          ];
    b.cube(at(6), sz, MID);
  }
  cyl(b, at(8), axis, r * 0.35, 6, MID, 24);
}

/** Serpentina aletada numa face (normal no eixo `ax`), faixas ao longo de `along`. */
function coil(
  b: MeshBuilder,
  p: V,
  q: V,
  ax: 0 | 1 | 2,
  along: 0 | 1 | 2,
  pitch = 14,
) {
  B(b, p, q, FIN2);
  const n = Math.floor(Math.abs(q[along] - p[along]) / pitch);
  const lo = Math.min(p[along], q[along]);
  const outer = Math.max(p[ax], q[ax]);
  for (let i = 0; i < n; i += 2) {
    const a = [...p] as V;
    const z = [...q] as V;
    a[along] = lo + i * pitch;
    z[along] = lo + i * pitch + pitch * 0.5;
    a[ax] = outer - 0.5;
    z[ax] = outer + 0.8;
    B(b, a, z, FIN);
  }
}

const pipes = (
  b: MeshBuilder,
  x: number,
  y: number,
  z: number,
  axis: 0 | 1 | 2,
  d = 14,
  len = 60,
) => {
  cyl(b, [x, y, z], axis, d, len, CU, 16);
  cyl(b, [x, y - 40, z], axis, d - 4, len, CU, 16);
};

// ---- Perfis arredondados ------------------------------------------------------------------
type P2 = [number, number];
/** Polígono convexo com cantos arredondados (raio por canto; 0 = canto vivo). */
function roundPoly(pts: P2[], radii: number[], seg = 10): P2[] {
  const out: P2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[(i - 1 + n) % n];
    const c = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lc = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const u: P2 = [(a[0] - p[0]) / la, (a[1] - p[1]) / la];
    const v: P2 = [(c[0] - p[0]) / lc, (c[1] - p[1]) / lc];
    const ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    if (!radii[i] || ang > Math.PI - 1e-3) {
      out.push(p);
      continue;
    }
    const d = Math.min(radii[i] / Math.tan(ang / 2), la * 0.49, lc * 0.49);
    const r = d * Math.tan(ang / 2);
    const bl = Math.hypot(u[0] + v[0], u[1] + v[1]);
    const bis: P2 = [(u[0] + v[0]) / bl, (u[1] + v[1]) / bl];
    const k = r / Math.sin(ang / 2);
    const ctr: P2 = [p[0] + bis[0] * k, p[1] + bis[1] * k];
    const t1: P2 = [p[0] + u[0] * d, p[1] + u[1] * d];
    const t2: P2 = [p[0] + v[0] * d, p[1] + v[1] * d];
    const a1 = Math.atan2(t1[1] - ctr[1], t1[0] - ctr[0]);
    let da = Math.atan2(t2[1] - ctr[1], t2[0] - ctr[0]) - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let s2 = 0; s2 <= seg; s2++) {
      const t = a1 + (da * s2) / seg;
      out.push([ctr[0] + r * Math.cos(t), ctr[1] + r * Math.sin(t)]);
    }
  }
  return out;
}
/**
 * Extrusão de um perfil convexo ao longo de um eixo (de t0 a t1), com as arestas das pontas arredondadas
 * (raio re). Eixo 0: perfil (z, y); eixo 1: perfil (x, z); eixo 2: perfil (x, y).
 */
function extrude(
  b: MeshBuilder,
  prof: P2[],
  axis: 0 | 1 | 2,
  t0: number,
  t1: number,
  col: C,
  re = 0,
  nr = 4,
  capCol: C = col,
  skip?: (k: number) => boolean,
) {
  const n = prof.length;
  let c0 = 0,
    c1 = 0,
    lo0 = Infinity,
    hi0 = -Infinity,
    lo1 = Infinity,
    hi1 = -Infinity;
  for (const p of prof) {
    c0 += p[0] / n;
    c1 += p[1] / n;
    lo0 = Math.min(lo0, p[0]);
    hi0 = Math.max(hi0, p[0]);
    lo1 = Math.min(lo1, p[1]);
    hi1 = Math.max(hi1, p[1]);
  }
  const w0 = hi0 - lo0,
    w1 = hi1 - lo1;
  const P3 = (q: P2, t: number): V =>
    axis === 0
      ? [t, q[1], q[0]]
      : axis === 1
        ? [q[0], t, q[1]]
        : [q[0], q[1], t];
  const sec = (t: number, off: number) =>
    prof.map((q) =>
      P3(
        [
          c0 + (q[0] - c0) * Math.max(0, 1 - (2 * off) / w0),
          c1 + (q[1] - c1) * Math.max(0, 1 - (2 * off) / w1),
        ],
        t,
      ),
    );
  const secs: V[][] = [];
  const r = Math.min(re, (t1 - t0) / 2);
  const steps = r > 0 ? nr : 0;
  for (let k = 0; k <= steps; k++) {
    const th = steps ? (k / steps) * (Math.PI / 2) : Math.PI / 2;
    secs.push(sec(t0 + r - r * Math.cos(th), r - r * Math.sin(th)));
  }
  for (let k = steps; k >= 0; k--) {
    const th = steps ? (k / steps) * (Math.PI / 2) : Math.PI / 2;
    secs.push(sec(t1 - r + r * Math.cos(th), r - r * Math.sin(th)));
  }
  for (let i = 0; i + 1 < secs.length; i++)
    for (let k = 0; k < n; k++) {
      if (skip?.(k)) continue;
      const j = (k + 1) % n;
      b.quad(secs[i][k], secs[i + 1][k], secs[i + 1][j], secs[i][j], col);
    }
  const ca = P3([c0, c1], secs[0][0][axis]);
  const cb = P3([c0, c1], secs[secs.length - 1][0][axis]);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    b.tri(ca, secs[0][j], secs[0][k], capCol);
    b.tri(cb, secs[secs.length - 1][k], secs[secs.length - 1][j], capCol);
  }
}
/** Ponto e normal externa a uma fração t do segmento a→b de um perfil anti-horário. */
const onSeg = (a: P2, c: P2, t: number, off = 0): P2 => {
  const dz = c[0] - a[0],
    dy = c[1] - a[1];
  const l = Math.hypot(dz, dy);
  return [a[0] + dz * t + (dy / l) * off, a[1] + dy * t - (dz / l) * off];
};

/** Anel de seção quadrada (espessura e) no plano normal ao eixo 1 (y) ou 2 (z). */
function ring(
  b: MeshBuilder,
  c: V,
  axis: 1 | 2,
  r: number,
  e: number,
  col: C,
  n = 48,
  depth = e,
) {
  const P = (ang: number, rr: number, off: number): V => {
    const u = Math.cos(ang) * rr,
      v = Math.sin(ang) * rr;
    return axis === 2
      ? [c[0] + u, c[1] + v, c[2] + off]
      : [c[0] + u, c[1] + off, c[2] + v];
  };
  const r0 = r - e / 2,
    r1 = r + e / 2;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 2 * Math.PI,
      a1 = ((i + 1) / n) * 2 * Math.PI;
    b.quad(P(a0, r1, 0), P(a1, r1, 0), P(a1, r1, depth), P(a0, r1, depth), col);
    b.quad(P(a0, r0, depth), P(a1, r0, depth), P(a1, r0, 0), P(a0, r0, 0), col);
    b.quad(
      P(a0, r0, depth),
      P(a0, r1, depth),
      P(a1, r1, depth),
      P(a1, r0, depth),
      col,
    );
  }
}

/** Chapa retangular (plano z) com furo circular. */
function holePlate(
  b: MeshBuilder,
  xa: number,
  xb: number,
  ya: number,
  yb: number,
  c: P2,
  rh: number,
  z: number,
  col: C,
  n = 96,
) {
  const angs: number[] = [];
  for (let i = 0; i < n; i++) angs.push((i / n) * 2 * Math.PI);
  for (const [x, y] of [
    [xa, ya],
    [xb, ya],
    [xb, yb],
    [xa, yb],
  ])
    angs.push((Math.atan2(y - c[1], x - c[0]) + 2 * Math.PI) % (2 * Math.PI));
  angs.sort((p, q) => p - q);
  const hit = (a: number): V => {
    const dx = Math.cos(a),
      dy = Math.sin(a);
    let t = Infinity;
    if (dx > 1e-9) t = Math.min(t, (xb - c[0]) / dx);
    if (dx < -1e-9) t = Math.min(t, (xa - c[0]) / dx);
    if (dy > 1e-9) t = Math.min(t, (yb - c[1]) / dy);
    if (dy < -1e-9) t = Math.min(t, (ya - c[1]) / dy);
    return [c[0] + dx * t, c[1] + dy * t, z];
  };
  const inn = (a: number): V => [
    c[0] + Math.cos(a) * rh,
    c[1] + Math.sin(a) * rh,
    z,
  ];
  for (let i = 0; i < angs.length; i++) {
    const a0 = angs[i],
      a1 =
        angs[(i + 1) % angs.length] + (i + 1 === angs.length ? 2 * Math.PI : 0);
    if (a1 - a0 < 1e-9) continue;
    b.quad(inn(a0), hit(a0), hit(a1), inn(a1), col);
  }
}

/** Retângulo com cantos arredondados centrado em c (perfil 2D). */
const roundRect = (c: P2, w: number, h: number, r: number, seg = 8) =>
  roundPoly(
    [
      [c[0] - w / 2, c[1] - h / 2],
      [c[0] + w / 2, c[1] - h / 2],
      [c[0] + w / 2, c[1] + h / 2],
      [c[0] - w / 2, c[1] + h / 2],
    ],
    [r, r, r, r],
    seg,
  );

/**
 * Cassete: painel centrado na origem (espessura t), corpo acima. Painel com cantos e bordas
 * boleados, saídas de ar arredondadas com aleta defletora levemente aberta e grelha de retorno
 * central com moldura.
 */
function cassette(b: MeshBuilder, md: HvacModel, vias: 1 | 2 | 4) {
  const { a: A, l: L, p: P } = md;
  const [pl, pp, t] = md.panel!;
  const y0 = t / 2;
  B(b, [-L / 2, y0, -P / 2], [L / 2, y0 + A, P / 2], STEEL);
  // Painel: retângulo boleado extrudado em y, com a borda inferior arredondada.
  const BR: C = [246, 247, 248];
  extrude(
    b,
    roundRect([0, 0], pl, pp, Math.min(pl, pp) * 0.05),
    1,
    -t / 2,
    t / 2,
    W,
    Math.min(10, t / 3),
    4,
    BR,
  );
  const yb = -t / 2;
  const k = 0.12 * Math.min(pl, pp);
  const mx = pl / 2 - k;
  const mz = pp / 2 - k;
  const w = Math.min(60, Math.min(pl, pp) * 0.08);
  /** Saída: rasgo escuro arredondado + aleta inclinada (no máx. 4 mm abaixo do painel). */
  const slot = (cx: number, cz: number, lx: number, lz: number) => {
    extrude(
      b,
      roundRect([cx, cz], lx, lz, Math.min(lx, lz) / 2 - 1),
      1,
      yb - 0.6,
      yb + 1,
      DK,
    );
    const alongX = lx > lz;
    const bw = (alongX ? lz : lx) * 0.8;
    const len = (alongX ? lx : lz) - 2 * Math.min(lx, lz);
    const ang = Math.asin(Math.min(1, 3.4 / bw));
    // Lâmina (perfil u = transversal, y), inclinada caindo para fora do painel.
    const out = alongX ? Math.sign(cz) || 1 : Math.sign(cx) || 1;
    const cu = alongX ? cz : cx;
    const blade: P2[] = [];
    for (let i = 0; i <= 6; i++) {
      const s2 = i / 6 - 0.5;
      blade.push([
        cu + out * s2 * bw * Math.cos(ang),
        yb -
          0.8 -
          (s2 + 0.5) * bw * Math.sin(ang) +
          Math.sin((i / 6) * Math.PI) * 0.6,
      ]);
    }
    for (let i = 6; i >= 0; i--) {
      const s2 = i / 6 - 0.5;
      blade.push([
        cu + out * s2 * bw * Math.cos(ang),
        yb -
          0.8 -
          (s2 + 0.5) * bw * Math.sin(ang) +
          Math.sin((i / 6) * Math.PI) * 0.6 +
          1.6,
      ]);
    }
    if (alongX)
      extrude(
        b,
        blade.map(([u, y]) => [u, y] as P2),
        0,
        cx - len / 2,
        cx + len / 2,
        BR,
        0,
      );
    else
      extrude(
        b,
        blade.map(([u, y]) => [u, y] as P2),
        2,
        cz - len / 2,
        cz + len / 2,
        BR,
        0,
      );
  };
  if (vias === 4)
    for (const s2 of [-1, 1]) {
      slot(0, s2 * mz, mx * 1.6, w);
      slot(s2 * mx, 0, w, mz * 1.6);
    }
  else if (vias === 2) for (const s2 of [-1, 1]) slot(0, s2 * mz, mx * 1.7, w);
  else slot(0, mz - w / 2, mx * 1.7, w);
  // Grelha de retorno: moldura boleada + ripas finas.
  const gx = vias === 4 ? mx * 0.62 : mx * 0.8;
  const gz0 = vias === 1 ? -mz * 0.8 : -mz * 0.55;
  const gz1 = vias === 1 ? mz * 0.35 : mz * 0.55;
  const gc: P2 = [0, (gz0 + gz1) / 2];
  extrude(
    b,
    roundRect(gc, 2 * gx + 16, gz1 - gz0 + 16, 10),
    1,
    yb - 1.2,
    yb + 1,
    GR,
  );
  extrude(
    b,
    roundRect(gc, 2 * gx, gz1 - gz0, 6),
    1,
    yb - 1.6,
    yb + 1,
    [222, 225, 228],
  );
  for (let z = gz0 + 8; z < gz1 - 4; z += 10)
    B(b, [-gx + 6, yb - 2.2, z - 1.6], [gx - 6, yb - 1.4, z + 1.6], MID);
  // Sensor / receptor no canto do painel.
  cyl(b, [pl / 2 - k * 0.5, yb - 0.5, pp / 2 - k * 0.5], 1, 18, 2, DK, 20);
  cyl(b, [pl / 2 - k * 0.5, yb - 1.5, pp / 2 - k * 0.5], 1, 5, 1, LED, 12);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const x = sx * (L / 2 - 20);
    const z = sz * (P / 2 - 20);
    B(b, [x - 10, y0 + A, z - 10], [x + 10, y0 + A + 150, z + 10], STEEL);
  }
  pipes(b, L / 2 + 30, y0 + A * 0.7, P / 4, 0);
}

/** Dutado: insuflamento na frente (+z), retorno com filtro atrás; y de 0 a A. */
function ducted(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], STEEL);
  B(b, [-L / 2 + 40, 25, P / 2], [L / 2 - 40, A - 25, P / 2 + 40], GR);
  B(b, [-L / 2 + 60, 40, P / 2 + 40], [L / 2 - 60, A - 40, P / 2 + 44], DK);
  B(b, [-L / 2 + 30, 15, -P / 2 - 30], [L / 2 - 30, A - 15, -P / 2], GR);
  for (let x = -L / 2 + 40; x < L / 2 - 40; x += 30)
    B(b, [x, 25, -P / 2 - 32], [x + 15, A - 25, -P / 2 - 30], MID);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const x = sx * (L / 2 + 15);
    const z = sz * (P / 2 - 60);
    B(b, [x - 25, A - 40, z - 15], [x + 25, A - 28, z + 15], DK);
    B(b, [x - 4, A - 28, z - 4], [x + 4, A + 150, z + 4], STEEL);
  }
  B(
    b,
    [L / 2 - 160, 0, -P / 2 + 60],
    [L / 2, Math.min(90, A * 0.4), -P / 2 + 160],
    [140, 160, 180],
  );
  pipes(b, L / 2 + 30, A * 0.7, P / 5, 0, 16);
  cyl(b, [L / 2 + 30, A * 0.2, P / 2 - 60], 0, 20, 60, [220, 220, 225], 12);
}

/** Teto aparente: y de 0 (fundo) a A; saída frontal arredondada em +z. */
function ceilingSusp(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2 - A / 2], W);
  cyl(b, [0, A / 2, P / 2 - A / 2], 0, A, L, W, 24, Math.PI / 2);
  B(b, [-L / 2 + 40, -1, -P / 2 + 80], [L / 2 - 40, 1, P / 2 - A / 2 - 20], DK);
  for (let x = -L / 2 + 60; x <= L / 2 - 80; x += 40)
    B(b, [x, -3, -P / 2 + 90], [x + 20, -1, P / 2 - A / 2 - 30], MID);
  B(
    b,
    [-L / 2 + 40, A * 0.25, P / 2 - 6],
    [L / 2 - 40, A * 0.55, P / 2 + 2],
    DK,
  );
  B(b, [-L / 2, 0, -P / 2], [-L / 2 + 20, A, P / 2 - 10], GR);
  B(b, [L / 2 - 20, 0, -P / 2], [L / 2, A, P / 2 - 10], GR);
  pipes(b, L / 2 - 40, A * 0.65, -P / 2 - 30, 2);
}

/** Teto aparente 4 vias quadrado: y de 0 a A. */
function ceiling4(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], W);
  for (const s of [-1, 1]) {
    B(
      b,
      [-L * 0.35, -1, s * P * 0.38 - 25],
      [L * 0.35, 1, s * P * 0.38 + 25],
      DK,
    );
    B(
      b,
      [s * L * 0.38 - 25, -1, -P * 0.35],
      [s * L * 0.38 + 25, 1, P * 0.35],
      DK,
    );
  }
  B(b, [-L * 0.25, -2, -P * 0.25], [L * 0.25, 0, P * 0.25], GR);
  for (let z = -P * 0.25 + 15; z < P * 0.25; z += 30)
    B(b, [-L * 0.25, -3, z - 4], [L * 0.25, -1, z + 4], MID);
  pipes(b, L / 2 + 30, A * 0.6, 0, 0);
}

/**
 * Hi-wall: y de −A/2 a A/2; costas na parede (z = −P/2). Perfil arredondado (tampa frontal curva
 * até o topo), cantos laterais boleados, grelha de retorno no topo, saída de ar com aleta
 * defletora entreaberta e palhetas verticais, display e tampa de acesso à tubulação.
 */
function hiwall(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const BR: C = [246, 247, 248];
  // Perfil (z, y) anti-horário: base, saída de ar, frente levemente inclinada, topo, costas.
  const c0: P2 = [-P / 2, -A / 2];
  const c1: P2 = [P / 2 - 0.4 * P, -A / 2];
  const c2: P2 = [P / 2 - 3.4, -A / 2 + 0.3 * A];
  const c3: P2 = [P / 2 - 3.4, A / 2];
  const c4: P2 = [-P / 2, A / 2];
  const prof = roundPoly(
    [c0, c1, c2, c3, c4],
    [6, 0.12 * A, 0.06 * A, 0.42 * P, 6],
    12,
  );
  extrude(b, prof, 0, -L / 2, L / 2, W, Math.min(16, A * 0.06), 5, BR);
  // Frisos da tampa frontal (topo e base da frente) e laterais.
  const xs = L / 2 - 14;
  const top = A / 2 - 0.2;
  const zg = -P / 2 + 0.42 * P;
  B(b, [-xs, top - 1, zg - 1.2], [xs, top, zg + 1.2], MID);
  const lip = onSeg(c1, c2, 0.98, 0.5);
  B(b, [-xs, lip[1] - 1, lip[0] - 1], [xs, lip[1] + 1, lip[0] + 1], GR);
  // Grelha de retorno no topo.
  for (let z = -P / 2 + 22; z < zg - 10; z += 9)
    B(
      b,
      [-(L / 2 - 50), top - 0.6, z - 2],
      [L / 2 - 50, top + 0.2, z + 2],
      [92, 98, 106],
    );
  // Saída de ar: rasgo escuro na face inferior inclinada, palhetas verticais e aleta.
  const s0 = onSeg(c1, c2, 0.12, 0.6),
    s1 = onSeg(c1, c2, 0.9, 0.6);
  const xo = L / 2 - 40;
  const dz = s1[0] - s0[0],
    dy = s1[1] - s0[1];
  b.quad(
    [-xo, s0[1], s0[0]],
    [xo, s0[1], s0[0]],
    [xo, s1[1], s1[0]],
    [-xo, s1[1], s1[0]],
    DK,
  );
  const vane: P2[] = [
    onSeg(c1, c2, 0.2, -0.5),
    onSeg(c1, c2, 0.5, -16),
    onSeg(c1, c2, 0.82, -0.5),
  ];
  for (let x = -xo + 30; x < xo - 20; x += 42)
    extrude(b, vane, 0, x - 1.2, x + 1.2, MID);
  // Aleta (defletor) entreaberta: lâmina curva articulada perto da frente.
  const len = Math.hypot(dz, dy) * 0.95;
  const ang = Math.atan2(dy, dz) - 0.55;
  const h0: P2 = [s1[0] + 2, s1[1] - 2];
  const dir: P2 = [-Math.cos(ang), -Math.sin(ang)];
  const nrm: P2 = [dir[1], -dir[0]];
  const blade: P2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const bow = Math.sin(t * Math.PI) * len * 0.07;
    blade.push([
      h0[0] + dir[0] * len * t + nrm[0] * bow,
      h0[1] + dir[1] * len * t + nrm[1] * bow,
    ]);
  }
  for (let i = 8; i >= 0; i--) {
    const t = i / 8;
    const bow = Math.sin(t * Math.PI) * len * 0.07 - 2.4;
    blade.push([
      h0[0] + dir[0] * len * t + nrm[0] * bow,
      h0[1] + dir[1] * len * t + nrm[1] * bow,
    ]);
  }
  extrude(b, blade, 0, -(xo - 4), xo - 4, BR, 0);
  // Display (à direita da frente) e placa do fabricante (centro).
  const fd = onSeg(c2, c3, 0.42, 0.6);
  B(
    b,
    [L / 2 - 170, fd[1] - 9, fd[0] - 1],
    [L / 2 - 100, fd[1] + 9, fd[0] + 1.5],
    [40, 44, 50],
  );
  B(
    b,
    [L / 2 - 160, fd[1] - 4, fd[0] + 1.5],
    [L / 2 - 136, fd[1] + 4, fd[0] + 2],
    [120, 200, 240],
  );
  cyl(b, [L / 2 - 116, fd[1], fd[0] + 2], 2, 4, 1.5, LED, 12);
  const fl = onSeg(c2, c3, 0.3, 0.4);
  B(
    b,
    [-28, fl[1] - 4, fl[0] - 1],
    [28, fl[1] + 4, fl[0] + 1],
    [176, 180, 186],
  );
  // Saída da tubulação pela parede (furo Ø80 atrás do canto inferior direito, Daikin FXAQ):
  // gás Ø12,7 e líquido Ø6,4 com porcas flange e mangueira de dreno, recolhidos atrás da unidade.
  const hx = L / 2 - 70,
    hy = -A / 2 + 49;
  ring(b, [hx, hy, -P / 2 + 0.2], 2, 40, 3, [150, 154, 160], 32, 1);
  for (const [dx, dy, d, col] of [
    [-12, 8, 12.7, CU],
    [12, 8, 6.4, CU],
    [0, -16, 18, [220, 222, 224]],
  ] as [number, number, number, C][]) {
    cyl(b, [hx + dx, hy + dy, -P / 2 + 15], 2, d, 30, col, 14);
    if (col === CU)
      cyl(b, [hx + dx, hy + dy, -P / 2 + 32], 2, d + 7, 8, [176, 150, 70], 6);
  }
  // Tampa de acesso à tubulação (canto inferior traseiro direito).
  B(
    b,
    [L / 2 - 150, -A / 2 - 0.4, -P / 2 + 10],
    [L / 2 - 30, -A / 2 + 1, -P / 2 + 70],
    GR,
  );
}

/** Piso aparente (gabinete com saída no topo) ou embutido (sem gabinete): y de 0 a A, frente em +z. */
function floorUnit(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const emb = md.variant === "embutido";
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], emb ? STEEL : W);
  B(b, [-L / 2 + 40, A - 1, -P / 2 + 40], [L / 2 - 40, A + 1, P / 2 - 30], DK);
  for (let x = -L / 2 + 50; x < L / 2 - 60; x += 30)
    B(b, [x, A + 1, -P / 2 + 45], [x + 15, A + 3, P / 2 - 35], MID);
  B(
    b,
    [-L / 2 + 40, 60, P / 2 - 1],
    [L / 2 - 40, A * 0.4, P / 2 + 1],
    emb ? FIN2 : GR,
  );
  for (let y = 70; y < A * 0.4 - 10; y += 24)
    B(b, [-L / 2 + 50, y, P / 2 + 1], [L / 2 - 50, y + 10, P / 2 + 3], MID);
  if (!emb)
    for (const x of [-L / 2 + 60, L / 2 - 60])
      B(b, [x - 25, -1, -P / 2 + 10], [x + 25, 0, P / 2 - 10], DK);
  pipes(b, L / 2 + 30, A * 0.3, 0, 0);
}

/** Piso duto vertical: y de 0 a A, colarinho de insuflamento no topo. */
function floorDuct(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], STEEL);
  B(b, [-L / 2 + 50, A, -P / 2 + 50], [L / 2 - 50, A + 50, P / 2 - 50], GR);
  B(
    b,
    [-L / 2 + 70, A + 50, -P / 2 + 70],
    [L / 2 - 70, A + 54, P / 2 - 70],
    DK,
  );
  B(b, [-L / 2 + 40, 60, P / 2], [L / 2 - 40, A * 0.45, P / 2 + 3], GR);
  for (let y = 80; y < A * 0.45 - 10; y += 30)
    B(b, [-L / 2 + 50, y, P / 2 + 3], [L / 2 - 50, y + 14, P / 2 + 5], MID);
  B(
    b,
    [L / 2 - 260, A * 0.6, P / 2],
    [L / 2 - 40, A * 0.85, P / 2 + 3],
    [214, 218, 214],
  );
  pipes(b, L / 2 + 30, A * 0.3, 0, 0, 16);
}

/**
 * Condensadora split: gabinete com quinas boleadas sobre trilhos, tampo com aba, bocal do
 * ventilador com grade de anéis concêntricos e raios, hélice de 3 pás, serpentina atrás,
 * painel de serviço com venezianas e válvulas de serviço com tampas; y de 0 a A.
 */
function condSplit(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const CAB: C = [226, 228, 230];
  const yr = Math.min(28, A * 0.06);
  // Trilhos de apoio.
  for (const sz of [-1, 1])
    B(
      b,
      [-L / 2 + 30, 0, sz * (P / 2 - 40) - 25],
      [L / 2 - 30, yr, sz * (P / 2 - 40) + 25],
      [90, 94, 100],
    );
  // Gabinete com quinas boleadas; a face frontal é uma chapa com o furo do ventilador.
  const rc = 14,
    seg = 8;
  const cab = roundRect([0, 0], L, P - 6, rc, seg);
  const fk = 3 * (seg + 1) - 1;
  extrude(b, cab, 1, yr, A - 12, CAB, 0, 4, CAB, (k) => k === fk);
  extrude(b, roundRect([0, 0], L, P, 16), 1, A - 12, A, W, 4, 3);
  const zf = (P - 6) / 2;
  // Bocal do ventilador.
  const r = Math.min((A - yr) * 0.4, L * 0.3);
  const fc: V = [-L * 0.12, yr + (A - yr) / 2, zf];
  holePlate(
    b,
    -L / 2 + rc,
    L / 2 - rc,
    yr,
    A - 12,
    [fc[0], fc[1]],
    r + 2,
    zf,
    CAB,
  );
  ring(b, [fc[0], fc[1], zf - 1], 2, r + 10, 18, W, 64, 3.5);
  ring(b, [fc[0], fc[1], zf - 80], 2, r + 3, 4, [40, 43, 48], 64, 80);
  cyl(b, [fc[0], fc[1], zf - 80], 2, 2 * r + 8, 2, [30, 32, 36], 48);
  // Hélice: 3 pás torcidas.
  const hz = zf - 40;
  for (let k = 0; k < 3; k++) {
    const a0 = (k * 2 * Math.PI) / 3;
    const N = 6;
    for (let i = 0; i < N; i++) {
      const rA = r * 0.2 + (r * 0.72 * i) / N,
        rB = r * 0.2 + (r * 0.72 * (i + 1)) / N;
      const span = 0.45 + 0.3 * (i / N);
      const pt = (rr: number, ang: number, dz: number): V => [
        fc[0] + rr * Math.cos(ang),
        fc[1] + rr * Math.sin(ang),
        hz + dz,
      ];
      const sw = 0.25 * (i / N);
      b.quad(
        pt(rA, a0 + sw, -8),
        pt(rB, a0 + sw + 0.04, -8),
        pt(rB, a0 + sw + span, 8),
        pt(rA, a0 + sw + span - 0.1, 8),
        [96, 102, 110],
      );
    }
  }
  cyl(b, [fc[0], fc[1], hz - 10], 2, r * 0.42, 40, [70, 74, 80], 32);
  // Grade frontal: anéis concêntricos + raios + emblema.
  for (let k = 1; k <= 8; k++)
    ring(b, [fc[0], fc[1], zf + 0.5], 2, (r * k) / 8, 2.4, [58, 62, 68], 56);
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const u = [Math.cos(ang), Math.sin(ang)];
    const h = r / 2;
    b.cube(
      [
        fc[0] + u[0] * (h + r * 0.06),
        fc[1] + u[1] * (h + r * 0.06),
        zf + 1.7,
      ],
      [Math.abs(u[0]) * r * 0.9 + 3, Math.abs(u[1]) * r * 0.9 + 3, 2.2],
      [58, 62, 68],
    );
  }
  cyl(b, [fc[0], fc[1], zf + 1.2], 2, r * 0.24, 3, [200, 204, 208], 32);
  // Serpentina traseira (com grade fina de proteção).
  coil(
    b,
    [-L / 2 + 14, yr + 20, -P / 2 + 3],
    [L / 2 - 14, A - 30, -P / 2 + 6],
    2,
    0,
    9,
  );
  for (let y = yr + 40; y < A - 40; y += 40)
    B(
      b,
      [-L / 2 + 14, y - 1, -P / 2 + 1.5],
      [L / 2 - 14, y + 1, -P / 2 + 3],
      MID,
    );
  // Painel de serviço à direita: venezianas e puxador.
  const x0 = L / 2 - L * 0.24,
    x1 = L / 2 - 12;
  B(b, [x0, yr + 24, P / 2 - 4], [x1, A - 40, P / 2 - 1.5], W);
  for (let y = yr + 50; y < yr + 50 + (A - yr) * 0.35; y += 14)
    B(b, [x0 + 20, y, P / 2 - 2], [x1 - 20, y + 4, P / 2], [170, 174, 178]);
  B(b, [x1 - 60, A - 90, P / 2 - 2], [x1 - 20, A - 80, P / 2], DK);
  // Válvulas de serviço (lateral direita) com tampas.
  for (const [y, d] of [
    [yr + (A - yr) * 0.22, 22],
    [yr + (A - yr) * 0.12, 15],
  ] as const) {
    cyl(b, [L / 2 + 10, y, P * 0.25], 0, d + 12, 20, [176, 150, 70], 6);
    cyl(b, [L / 2 + 30, y, P * 0.25], 0, d, 20, CU, 20);
    cyl(b, [L / 2 + 6, y + d / 2 + 8, P * 0.25], 1, 14, 16, [176, 150, 70], 6);
  }
}

/** Condensadora VRF: descarga no topo (módulos altos) ou frontal (FIT, Mini); y de 0 a A. */
function condVrf(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const cab: C = [222, 224, 226];
  if (md.variant === "frontal") {
    B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], cab);
    const n = A > 1200 ? 2 : 1;
    const r = Math.min((A / n) * 0.4, L * 0.36);
    for (let i = 0; i < n; i++)
      fan(b, [-L * 0.05, (A * (i + 0.5)) / n, P / 2], r, 2);
    coil(
      b,
      [-L / 2 + 10, 20, -P / 2 - 4],
      [L / 2 - 10, A - 20, -P / 2],
      2,
      0,
      12,
    );
  } else {
    const hb = 120;
    B(b, [-L / 2, 0, -P / 2], [L / 2, hb, P / 2], DK);
    B(b, [-L / 2, hb, -P / 2], [L / 2, A - 80, P / 2], cab);
    coil(
      b,
      [-L / 2 + 20, hb + 30, -P / 2 - 4],
      [L / 2 - 20, A - 110, -P / 2],
      2,
      0,
      12,
    );
    coil(
      b,
      [-L / 2 - 4, hb + 30, -P / 2 + 20],
      [-L / 2, A - 110, P / 2 - 20],
      0,
      2,
      12,
    );
    coil(
      b,
      [L / 2, hb + 30, -P / 2 + 20],
      [L / 2 + 4, A - 110, P / 2 - 20],
      0,
      2,
      12,
    );
    B(
      b,
      [-L / 2 + 30, hb + 40, P / 2],
      [L / 2 - 30, A * 0.55, P / 2 + 3],
      [214, 216, 218],
    );
    B(b, [-L / 2, A - 80, -P / 2], [L / 2, A - 20, P / 2], cab);
    const n = Math.max(1, Math.round(L / 950));
    const r = Math.min((L / n) * 0.42, P * 0.42);
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + ((i + 0.5) * L) / n;
      cyl(b, [x, A - 10, 0], 1, r * 2 + 50, 20, cab, 32);
      fan(b, [x, A, 0], r, 1);
    }
  }
  // Conexões frigoríficas conforme os desenhos Daikin: RXYQ-BRYM pela abertura frontal inferior
  // esquerda (159–299 mm da lateral, 85–213 mm de altura); FIT/Mini pela abertura inferior direita
  // da frente (19–108 mm da lateral, 53–148 mm de altura), com as válvulas atrás da tampa lateral.
  const frontal = md.variant === "frontal";
  const [x0, x1, y0, y1] = frontal
    ? [L / 2 - 108, L / 2 - 19, 53, 148]
    : [-L / 2 + 159, -L / 2 + 299, 85, 213];
  const zf = P / 2;
  B(b, [x0, y0, zf - 0.2], [x1, y1, zf + 0.8], [26, 28, 32]);
  B(b, [x0 - 6, y0 - 6, zf], [x1 + 6, y0, zf + 1.5], MID);
  B(b, [x0 - 6, y1, zf], [x1 + 6, y1 + 6, zf + 1.5], MID);
  const xm = (x0 + x1) / 2;
  const yc = (y0 + y1) / 2;
  // Líquido (Ø9,5) e gás (Ø19,1–25,4; FIT Ø15,9) saindo pela abertura, com porca/flange.
  const gas = frontal ? 15.9 : 22.2;
  for (const [x, d] of [
    [xm - 28, 9.5],
    [xm + 22, gas],
  ] as [number, number][]) {
    cyl(b, [x, yc, zf + 25], 2, d, 50, CU, 16);
    cyl(b, [x, yc, zf + 4], 2, d + 9, 8, [176, 150, 70], 6);
  }
  // Válvula de serviço de carga (flange 7,9) junto à de gás.
  cyl(b, [xm + 22, yc + gas / 2 + 12, zf + 6], 1, 10, 16, [176, 150, 70], 6);
}

/** Chiller a ar: L em x, W em z, y de 0 a H; ventiladores no topo. */
function chillerAr(b: MeshBuilder, md: HvacModel) {
  const { a: H, l: L, p: Wd } = md;
  const x0 = -L / 2;
  const x1 = L / 2;
  const z0 = -Wd / 2;
  const z1 = Wd / 2;
  const hb = Math.min(H * 0.38, 800);
  const body: C = [196, 200, 196];
  B(b, [x0, 0, z0], [x1, hb, z1], body);
  const nc = Math.max(2, Math.round(L / 1000));
  for (let k = 0; k < nc; k++)
    cyl(
      b,
      [x0 + 300 + k * 450, hb * 0.45, z0 + Wd * 0.3],
      1,
      Math.min(300, Wd * 0.25),
      hb * 0.75,
      [80, 95, 120],
      20,
    );
  cyl(
    b,
    [x1 - L * 0.22, hb * 0.55, 0],
    0,
    Math.min(hb * 0.7, 500),
    L * 0.3,
    [60, 70, 90],
    24,
  );
  B(b, [x0, hb, z0], [x0 + 20, H - 70, z1], STEEL);
  B(b, [x1 - 20, hb, z0], [x1, H - 70, z1], STEEL);
  coil(b, [x0 + 20, hb + 20, z0 - 10], [x1 - 20, H - 80, z0 + 10], 2, 0, 16);
  coil(b, [x0 + 20, hb + 20, z1 - 10], [x1 - 20, H - 80, z1 + 10], 2, 0, 16);
  B(b, [x0, H - 80, z0 - 10], [x1, H - 20, z1 + 10], [200, 204, 200]);
  const nW = Wd > 1800 ? 2 : 1;
  const nL = Math.max(1, Math.round(L / 1150));
  const r = Math.min(400, (Math.min(L / nL, Wd / nW) * 0.82) / 2);
  for (let i = 0; i < nL; i++)
    for (let j = 0; j < nW; j++) {
      const x = x0 + (i + 0.5) * (L / nL);
      const z = z0 + (j + 0.5) * (Wd / nW);
      cyl(b, [x, H + 10, z], 1, r * 2 + 60, 60, [200, 204, 200], 32);
      fan(b, [x, H + 42, z], r, 1);
    }
  for (const [z, c] of [
    [-150, BLUE],
    [150, RED],
  ] as const) {
    cyl(b, [x1 + 70, hb * 0.55, z], 0, 110, 140, c, 20);
    cyl(b, [x1 + 150, hb * 0.55, z], 0, 150, 20, STEEL, 20);
  }
  B(
    b,
    [x0, 100, z1],
    [x0 + Math.min(600, L * 0.25), hb - 50, z1 + 10],
    [70, 80, 90],
  );
}

/** Chiller a água (casco e tubo): L em x, W em z, y de 0 a H. */
function chillerAgua(b: MeshBuilder, md: HvacModel) {
  const { a: H, l: L, p: Wd } = md;
  const x0 = -L / 2;
  const x1 = L / 2;
  B(b, [x0, 0, -Wd / 2], [x1, 120, Wd / 2], [70, 76, 84]);
  const de = Math.min(Wd * 0.6, H * 0.3);
  const dc = de * 0.88;
  const ye = 120 + 80 + de / 2;
  const yc = ye + de / 2 + 60 + dc / 2;
  const ls = L - 300;
  const zs = -Wd * 0.08;
  cyl(b, [0, ye, zs], 0, de, ls, [60, 70, 90], 32);
  cyl(b, [0, yc, zs], 0, dc, ls, [96, 104, 120], 32);
  for (const x of [-ls / 2, ls / 2]) {
    cyl(b, [x, ye, zs], 0, de + 60, 60, [80, 86, 96], 32);
    cyl(b, [x, yc, zs], 0, dc + 60, 60, [110, 116, 128], 32);
  }
  for (const x of [-ls / 2 + 400, ls / 2 - 400])
    B(b, [x - 30, 120, zs - de / 2], [x + 30, yc, zs + de / 2], [80, 86, 96]);
  const room = H - yc - dc / 2;
  const dk = Math.max(200, Math.min(420, room * 0.85));
  const yk = Math.min(yc + dc / 2 + Math.min(220, room / 2), H - dk / 2);
  const ncomp = L > 4000 ? 2 : 1;
  for (let k = 0; k < ncomp; k++) {
    const cx = ncomp === 1 ? -L * 0.05 : (k ? 1 : -1) * L * 0.2;
    cyl(b, [cx, yk, zs], 0, dk, L * 0.28, [86, 120, 150], 28);
    cyl(b, [cx + L * 0.2, yk, zs], 0, dk * 1.08, L * 0.14, [70, 100, 130], 28);
  }
  for (const [y, z, c] of [
    [ye, -120, BLUE],
    [ye, 120, RED],
    [yc, -110, GRN],
    [yc, 110, GRN],
  ] as const) {
    cyl(b, [x1 - 30, y, z + zs], 0, Math.min(160, de * 0.35), 120, c, 20);
    cyl(b, [x1 + 30, y, z + zs], 0, Math.min(260, de * 0.5), 24, STEEL, 20);
  }
  const pz = Wd / 2;
  B(
    b,
    [x0 + 50, 150, pz - 250],
    [x0 + 50 + Math.min(900, L * 0.22), H * 0.92, pz],
    [214, 218, 214],
  );
  B(b, [x0 + 150, H * 0.6, pz], [x0 + 450, H * 0.72, pz + 6], [40, 50, 60]);
}

/** Torre de resfriamento de tiragem induzida: y de 0 a A (com o difusor do ventilador). */
function torre(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const FRP: C = [70, 120, 160];
  const cells = L > P * 1.5 ? 2 : 1;
  const hs = Math.min(450, A * 0.17);
  const hd = Math.min(320, A * 0.12);
  const top = A - hd;
  B(b, [-L / 2, 0, -P / 2], [L / 2, hs, P / 2], FRP);
  B(
    b,
    [-L / 2 + 20, hs, -P / 2 + 20],
    [L / 2 - 20, top - 80, P / 2 - 20],
    [86, 136, 176],
  );
  const lv1 = hs + (top - hs) * 0.45;
  for (let y = hs + 70; y < lv1; y += 70) {
    B(b, [-L / 2 + 20, y, P / 2 - 20], [L / 2 - 20, y + 35, P / 2 + 5], DK);
    B(b, [-L / 2 + 20, y, -P / 2 - 5], [L / 2 - 20, y + 35, -P / 2 + 20], DK);
    B(b, [L / 2 - 20, y, -P / 2 + 20], [L / 2 + 5, y + 35, P / 2 - 20], DK);
    B(b, [-L / 2 - 5, y, -P / 2 + 20], [-L / 2 + 20, y + 35, P / 2 - 20], DK);
  }
  B(b, [-L / 2, top - 80, -P / 2], [L / 2, top, P / 2], FRP);
  const cw = L / cells;
  const d = Math.min(cw, P) * 0.87;
  for (let i = 0; i < cells; i++) {
    const x = -L / 2 + (i + 0.5) * cw;
    cyl(b, [x, top + hd / 2, 0], 1, d, hd, FRP, 40);
    fan(b, [x, A, 0], d * 0.46, 1);
  }
  cyl(b, [L / 2 + 150, top - 250, 0], 0, 200, 300, RED, 20);
  cyl(b, [L / 2 + 150, hs * 0.45, -P * 0.17], 0, 220, 300, BLUE, 20);
  cyl(b, [L / 2 + 60, hs * 0.65, P * 0.22], 0, 50, 120, STEEL, 12);
  for (const z of [-200, 200])
    B(b, [-L / 2 - 60, 0, z - 15], [-L / 2 - 30, top + 150, z + 15], STEEL);
  for (let y = 250; y < top + 150; y += 300)
    B(b, [-L / 2 - 60, y, -200], [-L / 2 - 30, y + 25, 200], STEEL);
}

/** Desloca a malha em y (mm). */
/**
 * Coletor refnet (Daikin KHRP26M..H): coletor de gás atrás e de líquido à frente, horizontais, com a
 * entrada escalonada à esquerda e as saídas para baixo (bocais escalonados, tampados), conforme os
 * desenhos do kit; y de 0 a A.
 */
function refnetColetor(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const k = md.label.match(/(22|33|72|73)H/)?.[1] ?? "33";
  // [comprimento, saídas, Ø corpo, Ø saída, queda] de gás e de líquido (mm).
  const G: Record<string, [number[], number[]]> = {
    "22": [
      [380, 4, 19.1, 12.7, 120],
      [410, 4, 9.5, 6.4, 85],
    ],
    "33": [
      [615, 8, 22.2, 15.9, 120],
      [670, 8, 12.7, 9.5, 85],
    ],
    "72": [
      [755, 8, 28.6, 19.1, 150],
      [660, 8, 15.9, 9.5, 90],
    ],
    "73": [
      [775, 8, 34.9, 19.1, 130],
      [710, 8, 19.1, 9.5, 76],
    ],
  };
  const tampa: C = [176, 150, 70];
  G[k].forEach(([len, n, dc, ds, drop], j) => {
    const z = j === 0 ? -P / 4 : P / 4;
    const y = j === 0 ? A - 34 : A - 60;
    const xa = -L / 2 + 70;
    const xb = -L / 2 + len - 6;
    // Corpo e tampa abaulada.
    cyl(b, [(xa + xb) / 2, y, z], 0, dc + 2, xb - xa, CU, 20);
    cyl(b, [xb + 3, y, z], 0, dc * 0.8, 6, CU, 20);
    // Entrada escalonada (corta-se no diâmetro da obra).
    for (const [x, d] of [
      [xa - 12, dc + 2],
      [xa - 35, dc * 0.86 + 2],
      [xa - 58, dc * 0.72 + 2],
    ])
      cyl(b, [x, y, z], 0, d, 24, CU, 16);
    if (j === 0) cyl(b, [-L / 2 + 3, y, z], 0, dc * 0.72 + 2, 6, CU, 16);
    // Saídas para baixo.
    const y0 = j === 0 ? 0 : Math.max(0, y - drop);
    const h = y - y0;
    for (let i = 0; i < n; i++) {
      const x = xa + 50 + ((xb - xa - 90) * (n > 1 ? i / (n - 1) : 0.5));
      cyl(b, [x, y - h * 0.3, z], 1, ds + 2, h * 0.6, CU, 14);
      cyl(b, [x, y0 + h * 0.25, z], 1, ds * 0.8 + 2, h * 0.3, CU, 14);
      cyl(b, [x, y0 + h * 0.05, z], 1, ds * 0.8 + 3, h * 0.1, tampa, 6);
    }
  });
}

/**
 * Caixa de passagem do split (AC&A Top 3S, Joinsul Facilit/Compac): caixa plástica aberta,
 * embutida com 10 mm para fora da parede (aba de 0 a P), corpo atrás (z < −P/2). Coletor de dreno
 * no fundo com as saídas Ø25 para baixo; par de cobre com porcas flange, mangueira de dreno e cabo
 * de interligação chegando por cima, dentro da parede; y de 0 a A.
 */
function caixaSplit(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  const D = md.corpo ?? 50;
  const z0 = -P / 2;
  const zb = z0 - D;
  const CX: C = md.cor === "preto" ? [44, 46, 50] : [242, 243, 244];
  const IN: C = md.cor === "preto" ? [30, 31, 34] : [214, 216, 218];
  const e = 3;
  // Aba frontal (moldura) e paredes da caixa.
  B(b, [-L / 2, A - e - 3, z0], [L / 2, A, P / 2], CX);
  B(b, [-L / 2, 0, z0], [L / 2, e + 3, P / 2], CX);
  for (const sx of [-1, 1])
    B(b, [sx * L / 2 - (sx > 0 ? e + 3 : 0), 0, z0], [sx * L / 2 + (sx < 0 ? e + 3 : 0), A, P / 2], CX);
  const li = L / 2 - 6;
  B(b, [-li, 6, zb], [li, A - 6, zb + e], IN);
  B(b, [-li, A - 6 - e, zb], [li, A - 6, z0], IN);
  for (const sx of [-1, 1])
    B(b, [sx * li - (sx > 0 ? e : 0), 6, zb], [sx * li + (sx < 0 ? e : 0), A - 6, z0], IN);
  // Coletor de dreno: fundo inclinado (degrau) e saídas Ø25 para baixo.
  const n = md.saidas ?? 1;
  B(b, [-li, 6, zb], [li, 6 + 14, z0], IN);
  const xs = n === 1 ? [li * 0.55] : [-li * 0.6, 0, li * 0.6];
  for (const x of xs) {
    cyl(b, [x, 6 + 14.5, zb + D / 2], 1, 25, 1, [12, 12, 14], 24);
    cyl(b, [x, 6, zb + D / 2], 1, 25, 12, CX, 24);
  }
  // Par de cobre com porcas flange, mangueira de dreno e cabo de interligação (chegam por cima).
  const yc = A * 0.55;
  const zc = zb + D / 2;
  const top = A - 6;
  for (const [x, d] of [
    [-li * 0.55, 12.7],
    [-li * 0.3, 6.4],
  ] as [number, number][]) {
    cyl(b, [x, (yc + top + 30) / 2, zc], 1, d, top + 30 - yc, CU, 14);
    cyl(b, [x, yc, zc], 1, d + 8, 14, [176, 150, 70], 6);
  }
  const xd = xs[xs.length - 1];
  cyl(b, [xd, (6 + 16 + top + 30) / 2, zc], 1, 18, top + 30 - 22, [226, 228, 230], 14);
  cyl(b, [li * 0.05, (yc + top + 30) / 2, zc], 1, 9, top + 30 - yc, [40, 42, 46], 10);
}

function shiftY(mesh: ComponentMesh, dy: number): ComponentMesh {
  for (let i = 1; i < mesh.positions.length; i += 3) mesh.positions[i] += dy;
  return mesh;
}

/** Malha do equipamento centrada na caixa do ponto (mm; X largura, Y altura, Z para a frente). */
export function hvacMesh(
  componentId: string,
  params?: Record<string, string | number>,
): ComponentMesh | null {
  const f = HVAC_BY_ID[componentId];
  const md = hvacModel(componentId, params);
  if (!f || !md) return null;
  const b = new MeshBuilder();
  switch (f.kind) {
    case "cassete4":
      cassette(b, md, 4);
      return b.build();
    case "cassete2":
      cassette(b, md, 2);
      return b.build();
    case "cassete1":
      cassette(b, md, 1);
      return b.build();
    case "hiwall":
      hiwall(b, md);
      return b.build();
    case "dutado":
      ducted(b, md);
      break;
    case "teto4":
      ceiling4(b, md);
      break;
    case "teto":
      ceilingSusp(b, md);
      break;
    case "piso":
      floorUnit(b, md);
      break;
    case "pisoDuto":
      floorDuct(b, md);
      break;
    case "condSplit":
      condSplit(b, md);
      break;
    case "condVrf":
      condVrf(b, md);
      break;
    case "chillerAr":
      chillerAr(b, md);
      break;
    case "chillerAgua":
      chillerAgua(b, md);
      break;
    case "torre":
      torre(b, md);
      break;
    case "refnetColetor":
      refnetColetor(b, md);
      break;
    case "caixaSplit":
      caixaSplit(b, md);
      break;
  }
  return shiftY(b.build(), -md.a / 2);
}

const meshCache = new Map<string, ComponentMesh | null>();
export function cachedHvacMesh(
  componentId: string,
  params?: Record<string, string | number>,
): ComponentMesh | undefined {
  const md = hvacModel(componentId, params);
  if (!md) return undefined;
  const key = `${componentId}|${md.label}`;
  if (!meshCache.has(key)) meshCache.set(key, hvacMesh(componentId, params));
  return meshCache.get(key) ?? undefined;
}
