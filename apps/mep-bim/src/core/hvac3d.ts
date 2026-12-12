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

/** Cassete: painel centrado na origem (espessura t), corpo acima. */
function cassette(b: MeshBuilder, md: HvacModel, vias: 1 | 2 | 4) {
  const { a: A, l: L, p: P } = md;
  const [pl, pp, t] = md.panel!;
  const y0 = t / 2;
  B(b, [-L / 2, y0, -P / 2], [L / 2, y0 + A, P / 2], STEEL);
  B(b, [-pl / 2, -t / 2, -pp / 2], [pl / 2, t / 2, pp / 2], W);
  const yb = -t / 2;
  const slot = (x0: number, z0: number, x1: number, z1: number) =>
    B(b, [x0, yb - 1, z0], [x1, yb + 1, z1], DK);
  const k = 0.12 * Math.min(pl, pp);
  const mx = pl / 2 - k;
  const mz = pp / 2 - k;
  const w = Math.min(60, Math.min(pl, pp) * 0.08);
  if (vias === 4)
    for (const s of [-1, 1]) {
      slot(-mx * 0.8, s * mz - w / 2, mx * 0.8, s * mz + w / 2);
      slot(s * mx - w / 2, -mz * 0.8, s * mx + w / 2, mz * 0.8);
    }
  else if (vias === 2)
    for (const s of [-1, 1])
      slot(-mx * 0.85, s * mz - w / 2, mx * 0.85, s * mz + w / 2);
  else slot(-mx * 0.85, mz - w, mx * 0.85, mz);
  const gx = vias === 4 ? mx * 0.62 : mx * 0.8;
  const gz0 = vias === 1 ? -mz * 0.8 : -mz * 0.55;
  const gz1 = vias === 1 ? mz * 0.35 : mz * 0.55;
  B(b, [-gx, yb - 2, gz0], [gx, yb, gz1], GR);
  for (let z = gz0 + 15; z < gz1; z += 30)
    B(b, [-gx, yb - 3, z - 4], [gx, yb - 1, z + 4], MID);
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

/** Hi-wall: y de −A/2 a A/2; costas na parede (z = −P/2). */
function hiwall(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  // Frente arredondada tangente ao topo e à face frontal da caixa do catálogo.
  const zf = P / 2 - P * 0.3;
  B(b, [-L / 2, -A / 2, -P / 2], [L / 2, A / 2, zf], W);
  cyl(b, [0, A / 2 - P * 0.3, zf], 0, P * 0.6, L - 4, W, 24);
  B(
    b,
    [-L / 2 + 10, -A * 0.2, zf + 2],
    [L / 2 - 10, A / 2 - 10, zf + 6],
    [246, 247, 248],
  );
  B(
    b,
    [-L / 2 + 30, -A / 2, P / 2 - P * 0.6],
    [L / 2 - 30, -A / 2 + 25, P / 2 - P * 0.25],
    DK,
  );
  B(
    b,
    [-L / 2 + 35, -A / 2 + 8, P / 2 - P * 0.25],
    [L / 2 - 35, -A / 2 + 16, P / 2 - P * 0.2],
    GR,
  );
  B(b, [L / 2 - 150, 0, zf + 6], [L / 2 - 90, 14, zf + 8], DK);
  cyl(b, [L / 2 - 110, 7, zf + 9], 2, 4, 2, LED, 12);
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

/** Condensadora split (descarga frontal): y de 0 a A. */
function condSplit(b: MeshBuilder, md: HvacModel) {
  const { a: A, l: L, p: P } = md;
  B(b, [-L / 2, 0, -P / 2], [L / 2, A, P / 2], GR);
  B(b, [-L / 2, A - 10, -P / 2 - 5], [L / 2, A + 5, P / 2 + 5], W);
  const r = Math.min(A * 0.38, L * 0.3);
  fan(b, [-L * 0.12, A / 2, P / 2], r, 2);
  coil(
    b,
    [-L / 2 + 10, 20, -P / 2 - 4],
    [L / 2 - 10, A - 20, -P / 2],
    2,
    0,
    10,
  );
  B(b, [L / 2 - L * 0.23, 30, P / 2 + 1], [L / 2 - 10, A - 30, P / 2 + 4], W);
  cyl(b, [L / 2 + 20, A * 0.22, P * 0.2], 0, 22, 40, CU, 16);
  cyl(b, [L / 2 + 20, A * 0.15, P * 0.2], 0, 14, 40, CU, 16);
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
  cyl(b, [L / 2 - 120, 60, P / 2 + 20], 2, 22, 40, CU, 16);
  cyl(b, [L / 2 - 170, 60, P / 2 + 20], 2, 16, 40, CU, 16);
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
