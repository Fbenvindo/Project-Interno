// Bombas hidráulicas prediais (mm; X ao longo da bomba/base, Y para cima, Z profundidade):
// recalque (monobloco Schneider BC-92 S, multiestágio vertical Grundfos CR, KSB Megabloc
// com medidas principais EN 733), pressurização (conjuntos booster), esgoto/drenagem
// (submersível Sulzer ABS XFP em pé de acoplamento com trilhos), incêndio (principal + jockey)
// e recirculação (circulador Grundfos ALPHA2). Medidas das tabelas dos catálogos dos fabricantes.
import {
  add,
  arc,
  at,
  cross,
  disc,
  flange,
  GAV,
  hexCh,
  lathe,
  manometro,
  mul,
  norm,
  sub,
  tube,
  type C,
  type MB,
  type V,
} from "./geo";
import { curva, gaveta, te, tuboF } from "./redutoras";

// ---- Cores
const AZUL_SCH: C = [24, 70, 150]; // Schneider
const AZUL_SCH2: C = [18, 54, 120];
const CINZA_GF: C = [150, 156, 162]; // Grundfos (ferro fundido pintado)
const VERM_GF: C = [196, 32, 40]; // Grundfos ALPHA
const MOTOR: C = [78, 84, 94];
const MOTOR2: C = [56, 60, 68];
const KSB: C = [26, 92, 160];
const KSB2: C = [20, 72, 130];
const XFP: C = [84, 90, 98];
const XFP2: C = [62, 66, 74];
const INOX: C = [196, 200, 206];
const INOX2: C = [168, 172, 178];
const BASE: C = [60, 64, 70];
const VERM: C = [176, 28, 30];
const VERM2: C = [140, 22, 24];
const PAINEL: C = [226, 228, 230];
const PAINEL2: C = [206, 208, 212];
const VASO: C = [36, 96, 190];
const ESC: C = [36, 38, 42];
const LATAO: C = [196, 156, 70];
const ALAV: C = [200, 36, 30];
const WILO: C = [0, 150, 120];
const TELA: C = [70, 150, 190];

// ======================= Utilitários de forma =======================
/** Tubo varrido ao longo de uma polilinha plana (b = normal do plano), com raio variável. */
function sweep(
  m: MB,
  pts: V[],
  rad: number[],
  b: V,
  col: C,
  n = 32,
  caps = true,
) {
  const N = pts.length;
  const rings = pts.map((p, i) => {
    const t = norm(sub(pts[Math.min(i + 1, N - 1)], pts[Math.max(i - 1, 0)]));
    const u = norm(cross(t, b));
    const w = cross(u, t);
    return Array.from({ length: n }, (_, k): V => {
      const q = (k / n) * Math.PI * 2;
      return add(
        p,
        add(mul(u, rad[i] * Math.cos(q)), mul(w, rad[i] * Math.sin(q))),
      );
    });
  });
  for (let i = 0; i + 1 < N; i++)
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      m.quad(rings[i][k], rings[i + 1][k], rings[i + 1][j], rings[i][j], col);
    }
  if (caps)
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      m.tri(pts[0], rings[0][j], rings[0][k], col);
      m.tri(pts[N - 1], rings[N - 1][k], rings[N - 1][j], col);
    }
}

/** Prisma de seção retangular com cantos arredondados: seção w (ex) × h (ey), extrudado L ao longo de ex × ey a partir de o. */
function prisma(
  m: MB,
  o: V,
  ex: V,
  ey: V,
  w: number,
  h: number,
  L: number,
  rr: number,
  col: C,
) {
  const F = at(m, o, ex, ey, cross(ex, ey));
  const r = Math.min(rr, w / 2 - 0.01, h / 2 - 0.01);
  const sec: [number, number][] = [];
  const cs: [number, number, number][] = [
    [w / 2 - r, h / 2 - r, 0],
    [-(w / 2 - r), h / 2 - r, Math.PI / 2],
    [-(w / 2 - r), -(h / 2 - r), Math.PI],
    [w / 2 - r, -(h / 2 - r), (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of cs)
    for (let s = 0; s <= 4; s++) {
      const a = a0 + (s / 4) * (Math.PI / 2);
      sec.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  const n = sec.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b] = [sec[i], sec[j]];
    F.quad(
      [a[0], a[1], 0],
      [b[0], b[1], 0],
      [b[0], b[1], L],
      [a[0], a[1], L],
      col,
    );
    F.tri([0, 0, 0], [b[0], b[1], 0], [a[0], a[1], 0], col);
    F.tri([0, 0, L], [a[0], a[1], L], [b[0], b[1], L], col);
  }
}

/** Referencial local: x = dir, y = up (ortogonalizado), z = x × y. */
function quadroRef(m: MB, o: V, dir: V, up: V) {
  const d = norm(dir);
  const u = norm(sub(up, mul(d, d[0] * up[0] + d[1] * up[1] + d[2] * up[2])));
  return at(m, o, d, u, cross(d, u));
}

/**
 * Motor elétrico TEFC (IEC): tampa dianteira, carcaça com aletas radiais finas, tampa traseira,
 * tampa defletora do ventilador com grade, caixa de ligação com prensa-cabo, olhal e pés.
 * Eixo ao longo de dir a partir de o (lado do acoplamento); up = lado da caixa de ligação.
 */
function motorTEFC(
  m: MB,
  o: V,
  dir: V,
  up: V,
  D: number,
  L: number,
  col: C = MOTOR,
  op: { pes?: number; olhal?: boolean; tampa?: C; caixa?: boolean } = {},
) {
  const F = quadroRef(m, o, dir, up);
  const X: V = [1, 0, 0];
  const r = D / 2;
  const tampa = op.tampa ?? col;
  // flange/tampa dianteira
  lathe(
    F,
    [0, 0, 0],
    X,
    [
      [0, r * 0.55],
      [L * 0.02, r * 0.62],
      [L * 0.03, r * 0.8],
      [L * 0.09, r * 0.87],
    ],
    col,
    48,
    true,
    false,
  );
  // carcaça (núcleo) e tampa traseira
  lathe(
    F,
    [L * 0.09, 0, 0],
    X,
    [
      [0, r * 0.84],
      [L * 0.66, r * 0.84],
      [L * 0.67, r * 0.88],
      [L * 0.74, r * 0.86],
      [L * 0.77, r * 0.78],
    ],
    col,
    48,
    false,
    true,
  );
  // aletas radiais finas
  const nA = 28;
  const t = Math.max(1.2, D * 0.011);
  const x0 = L * 0.1,
    x1 = L * 0.74;
  for (let k = 0; k < nA; k++) {
    const a = (k / nA) * Math.PI * 2;
    if (op.pes && Math.abs(a - Math.PI) < 0.55) continue; // sob o motor: pés
    const e: V = [0, Math.cos(a), Math.sin(a)];
    const g: V = [0, -Math.sin(a), Math.cos(a)];
    const P = (x: number, rr: number, s: number): V =>
      add([x, 0, 0], add(mul(e, rr), mul(g, s)));
    const r0 = r * 0.83,
      r1 = r * 0.99;
    const xa = x0 + (x1 - x0) * 0.03;
    F.quad(P(x0, r0, -t), P(x1, r0, -t), P(x1, r1, -t), P(xa, r1, -t), col);
    F.quad(P(x0, r0, t), P(xa, r1, t), P(x1, r1, t), P(x1, r0, t), col);
    F.quad(P(xa, r1, -t), P(x1, r1, -t), P(x1, r1, t), P(xa, r1, t), col);
    F.quad(P(x0, r0, -t), P(xa, r1, -t), P(xa, r1, t), P(x0, r0, t), col);
    F.quad(P(x1, r0, -t), P(x1, r0, t), P(x1, r1, t), P(x1, r1, -t), col);
  }
  // tampa defletora do ventilador + grade
  const xt = L * 0.79;
  lathe(
    F,
    [xt, 0, 0],
    X,
    [
      [0, r * 0.9],
      [L * 0.015, r * 0.95],
      [L - xt - L * 0.035, r * 0.95],
      [L - xt, r * 0.84],
    ],
    tampa,
    48,
    false,
    false,
  );
  disc(F, [L - 0.5, 0, 0], X, r * 0.84, ESC, 48);
  for (const [ro, ri] of [
    [0.8, 0.74],
    [0.62, 0.56],
    [0.44, 0.38],
    [0.26, 0.2],
  ])
    disc(F, [L, 0, 0], X, r * ro, tampa, 40, r * ri);
  disc(F, [L + 0.3, 0, 0], X, r * 0.1, tampa, 24);
  // caixa de ligação + prensa-cabo
  if (op.caixa !== false) {
    const s = Math.max(70, D * 0.36);
    const xc = L * 0.18;
    F.box(
      [xc, r * 0.78, -s / 2],
      [xc + s * 1.05, r * 0.92 + s * 0.42, s / 2],
      col,
    );
    F.box(
      [xc - 4, r * 0.92 + s * 0.42, -s / 2 - 4],
      [xc + s * 1.05 + 4, r * 0.92 + s * 0.5, s / 2 + 4],
      col,
    );
    lathe(
      F,
      [xc + s * 0.5, r * 0.92 + s * 0.2, s / 2],
      [0, 0, 1],
      [
        [0, s * 0.11],
        [s * 0.12, s * 0.11],
        [s * 0.12, s * 0.08],
        [s * 0.3, s * 0.07],
      ],
      ESC,
      16,
    );
  }
  // olhal de içamento
  if (op.olhal !== false) {
    const xo = L * 0.5,
      ro = Math.max(10, D * 0.06);
    tube(
      F,
      [xo, r * 0.84, 0],
      [xo, r + ro * 0.4, 0],
      ro * 0.35,
      col,
      ro * 0.35,
      12,
    );
    arc(
      F,
      [xo, r + ro * 1.4, 0],
      [1, 0, 0],
      [0, 1, 0],
      ro,
      0,
      Math.PI * 2,
      ro * 0.28,
      col,
      18,
      10,
    );
  }
  // pés (op.pes = distância do eixo ao piso)
  if (op.pes) {
    const h = op.pes;
    for (const xa of [L * 0.16, L * 0.56]) {
      F.box([xa, -h + 14, -r * 0.62], [xa + L * 0.16, -r * 0.7, r * 0.62], col);
      F.box(
        [xa - 10, -h, -r * 0.88],
        [xa + L * 0.16 + 10, -h + 14, r * 0.88],
        col,
      );
    }
  }
}

/** Lanterna (suporte de acoplamento) entre corpo e motor: anéis, 4 nervuras e janelas com o acoplamento visível. */
function lanterna(
  m: MB,
  o: V,
  dir: V,
  up: V,
  L: number,
  r1: number,
  r2: number,
  col: C,
) {
  const F = quadroRef(m, o, dir, up);
  const X: V = [1, 0, 0];
  lathe(
    F,
    [0, 0, 0],
    X,
    [
      [0, r1],
      [L * 0.16, r1],
      [L * 0.2, r1 * 0.92],
    ],
    col,
    40,
  );
  lathe(
    F,
    [L * 0.78, 0, 0],
    X,
    [
      [0, r2 * 0.9],
      [L * 0.08, r2 * 0.95],
      [L * 0.12, r2],
      [L * 0.22, r2],
    ],
    col,
    40,
  );
  // eixo + luva de acoplamento (visíveis pelas janelas)
  const rc = Math.min(r1, r2) * 0.42;
  lathe(
    F,
    [L * 0.2, 0, 0],
    X,
    [
      [0, rc * 0.4],
      [L * 0.6, rc * 0.4],
    ],
    INOX2,
    20,
    false,
    false,
  );
  lathe(
    F,
    [L * 0.34, 0, 0],
    X,
    [
      [0, rc],
      [L * 0.32, rc],
    ],
    ESC,
    28,
  );
  // nervuras a 45°
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const R = at(
      F,
      [0, 0, 0],
      [1, 0, 0],
      [0, Math.cos(a), Math.sin(a)],
      [0, -Math.sin(a), Math.cos(a)],
    );
    const ra = Math.min(r1, r2) * 0.8;
    const rb = Math.max(r1 * 0.92, r2 * 0.9);
    R.box(
      [L * 0.15, ra, -Math.max(6, rb * 0.13)],
      [L * 0.82, rb, Math.max(6, rb * 0.13)],
      col,
    );
  }
}

/**
 * Voluta em espiral (caracol) no plano (e1, e2) com centro o, eixo e1 × e2. A seção cresce de r0 (lingueta)
 * a r1; o bocal sai tangente (+e2) a partir de (Re, 0) e curva até o alvo (tx, ty) com raio rn.
 */
function voluta(
  m: MB,
  o: V,
  e1: V,
  e2: V,
  R0: number,
  r0: number,
  r1: number,
  alvo: [number, number],
  rn: number,
  col: C,
) {
  const F = at(m, o, e1, e2, cross(e1, e2));
  const Z: V = [0, 0, 1];
  const N = 44,
    th0 = 0.35;
  const pts: V[] = [],
    rad: number[] = [];
  for (let i = 0; i <= N; i++) {
    const th = th0 + ((Math.PI * 2 - th0) * i) / N;
    const r = r0 + ((r1 - r0) * i) / N;
    const Rc = R0 + r * 0.72;
    pts.push([Rc * Math.cos(th), Rc * Math.sin(th), 0]);
    rad.push(r);
  }
  sweep(F, pts, rad, Z, col, 28, true);
  // miolo (paredes laterais da carcaça)
  const w = r1 * 0.72;
  lathe(
    F,
    [0, 0, -w],
    Z,
    [
      [0, R0 * 0.55],
      [w * 0.25, R0 + r0 * 0.4],
      [2 * w - w * 0.25, R0 + r0 * 0.4],
      [2 * w, R0 * 0.55],
    ],
    col,
    56,
  );
  // bocal: Bézier cúbica de (Re, 0) até o alvo, tangente +y nas duas pontas
  const E = pts[N];
  const [tx, ty] = alvo;
  const P1: V = [E[0], ty * 0.45, 0],
    P2: V = [tx, ty * 0.55, 0],
    T: V = [tx, ty, 0];
  const bp: V[] = [],
    br: number[] = [];
  for (let i = 0; i <= 14; i++) {
    const s = i / 14,
      q = 1 - s;
    const p = add(
      add(mul(E, q * q * q), mul(P1, 3 * q * q * s)),
      add(mul(P2, 3 * q * s * s), mul(T, s * s * s)),
    );
    bp.push(p);
    br.push(r1 + (rn - r1) * s);
  }
  sweep(F, bp, br, Z, col, 28, false);
}

/** Bocal roscado (macho com sextavado) a partir de p ao longo de d. */
function bocalRosca(m: MB, p: V, d: V, r: number, col: C) {
  lathe(
    m,
    p,
    d,
    [
      [0, r * 1.1],
      [r * 0.5, r * 1.1],
    ],
    col,
    28,
    false,
    false,
  );
  hexCh(m, add(p, mul(d, r * 0.5)), add(p, mul(d, r * 1.1)), r * 1.35, col);
  lathe(
    m,
    add(p, mul(d, r * 1.1)),
    d,
    [
      [0, r],
      [r * 0.8, r],
    ],
    col,
    28,
    false,
    true,
  );
  disc(m, add(p, mul(d, r * 1.9 + 0.3)), d, r * 0.78, ESC, 24);
}

/** Registro de esfera (latão) com alavanca vermelha, centrado em p ao longo de d; up = lado da haste. */
function regEsfera(m: MB, p: V, d: V, r: number, up: V) {
  hexCh(m, add(p, mul(d, -r * 2.7)), add(p, mul(d, -r * 1.9)), r * 1.3, LATAO);
  hexCh(m, add(p, mul(d, r * 1.9)), add(p, mul(d, r * 2.7)), r * 1.3, LATAO);
  lathe(
    m,
    add(p, mul(d, -r * 1.9)),
    d,
    [
      [0, r * 1.15],
      [r * 0.7, r * 1.5],
      [r * 3.1, r * 1.5],
      [r * 3.8, r * 1.15],
    ],
    LATAO,
    28,
    false,
    false,
  );
  tube(
    m,
    add(p, mul(up, r * 1.4)),
    add(p, mul(up, r * 2.2)),
    r * 0.28,
    LATAO,
    r * 0.28,
    10,
  );
  hexCh(
    m,
    add(p, mul(up, r * 2.2)),
    add(p, mul(up, r * 2.45)),
    r * 0.42,
    INOX2,
  );
  const F = quadroRef(m, add(p, mul(up, r * 2.45)), d, up);
  F.box([-r * 0.5, 0, -r * 0.32], [r * 4.6, r * 0.32, r * 0.32], ALAV);
  F.box([r * 3.4, -r * 0.1, -r * 0.42], [r * 4.8, r * 0.36, r * 0.42], ALAV);
}

/** Válvula de retenção (portinhola) roscada, centrada em p ao longo de d. */
function retencao(m: MB, p: V, d: V, r: number, up: V, col: C = LATAO) {
  hexCh(m, add(p, mul(d, -r * 2.7)), add(p, mul(d, -r * 2.0)), r * 1.3, col);
  hexCh(m, add(p, mul(d, r * 2.0)), add(p, mul(d, r * 2.7)), r * 1.3, col);
  lathe(
    m,
    add(p, mul(d, -r * 2.0)),
    d,
    [
      [0, r * 1.15],
      [r * 0.6, r * 1.55],
      [r * 3.4, r * 1.55],
      [r * 4.0, r * 1.15],
    ],
    col,
    28,
    false,
    false,
  );
  lathe(
    m,
    add(p, mul(up, r * 1.3)),
    up,
    [
      [0, r * 1.1],
      [r * 0.5, r * 1.1],
    ],
    col,
    28,
  );
  hexCh(m, add(p, mul(up, r * 1.8)), add(p, mul(up, r * 2.2)), r * 0.9, col);
}

/** Retenção flangeada (ferro fundido) entre faces a e a + d·L. */
function retencaoF(m: MB, a: V, d: V, dn: number, col: C) {
  const Df = dn * 2.2 + 50,
    L = dn * 2.4 + 60;
  for (const [p, s] of [
    [a, 1],
    [add(a, mul(d, L)), -1],
  ] as [V, number][])
    lathe(
      m,
      p,
      mul(d, s),
      [
        [0, Df / 2],
        [Df * 0.1, Df / 2],
        [Df * 0.16, dn * 0.7],
      ],
      col,
      48,
      true,
      false,
    );
  lathe(
    m,
    add(a, mul(d, Df * 0.16)),
    d,
    [
      [0, dn * 0.7],
      [L * 0.2, dn * 0.95],
      [L * 0.7, dn * 0.95],
      [L - Df * 0.32, dn * 0.7],
    ],
    col,
    48,
    false,
    false,
  );
  const up: V = Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
  const c = add(a, mul(d, L * 0.5));
  lathe(
    m,
    add(c, mul(up, dn * 0.7)),
    up,
    [
      [0, dn * 0.6],
      [dn * 0.4, dn * 0.6],
      [dn * 0.4, dn * 0.7],
      [dn * 0.5, dn * 0.7],
    ],
    col,
    32,
  );
  return L;
}

/** Transdutor de pressão (corpo inox + conector) saindo de p ao longo de d. */
function transdutor(m: MB, p: V, d: V, r: number) {
  hexCh(m, p, add(p, mul(d, r * 0.5)), r * 0.7, INOX2);
  lathe(
    m,
    add(p, mul(d, r * 0.5)),
    d,
    [
      [0, r * 0.55],
      [r * 2.4, r * 0.55],
    ],
    INOX,
    24,
  );
  lathe(
    m,
    add(p, mul(d, r * 2.9)),
    d,
    [
      [0, r * 0.5],
      [r * 1.0, r * 0.4],
    ],
    ESC,
    16,
  );
}

/** Vaso de pressão (membrana) apoiado no piso em p (centro da base). */
function vaso(m: MB, p: V, rv: number, H: number) {
  const pf: [number, number][] = [];
  const hc = rv * 0.55;
  for (let k = 0; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    pf.push([hc - hc * Math.cos(a), rv * Math.sin(a) + 0.01]);
  }
  pf.push([H - hc, rv]);
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    pf.push([H - hc + hc * Math.sin(a), rv * Math.cos(a) + 0.01]);
  }
  lathe(m, add(p, [0, rv * 0.5, 0]), [0, 1, 0], pf, VASO, 40, false, false);
  lathe(
    m,
    p,
    [0, 1, 0],
    [
      [0, rv * 0.8],
      [rv * 0.5, rv * 0.8],
    ],
    ESC,
    32,
    false,
    false,
  );
  hexCh(
    m,
    add(p, [0, rv * 0.5 + H, 0]),
    add(p, [0, rv * 0.5 + H + 22, 0]),
    18,
    LATAO,
  );
}

/**
 * Quadro de comando: caixa w × h × p com a face frontal no plano z = 0 do referencial (o, ex, Y),
 * porta com puxador, IHM, chave geral e sinaleiros.
 */
function quadro(
  m: MB,
  o: V,
  ex: V,
  w: number,
  h: number,
  p: number,
  col: C,
  col2: C,
) {
  const F = quadroRef(m, o, ex, [0, 1, 0]);
  F.box([-w / 2, 0, -p], [w / 2, h, 0], col);
  F.box([-w / 2 + 8, 8, 0], [w / 2 - 8, h - 8, 4], col2);
  F.box([-w / 2 - 10, h, -p - 10], [w / 2 + 10, h + 8, 14], col);
  F.box([w / 2 - 48, h * 0.42, 4], [w / 2 - 34, h * 0.58, 20], ESC);
  F.box([-w * 0.36, h * 0.66, 4], [w * 0.08, h * 0.86, 8], ESC);
  F.box([-w * 0.33, h * 0.69, 8], [w * 0.05, h * 0.83, 9], TELA);
  const ch: V = [w * 0.24, h * 0.76, 4];
  lathe(
    F,
    ch,
    [0, 0, 1],
    [
      [0, w * 0.08],
      [5, w * 0.08],
    ],
    [232, 196, 30],
    28,
  );
  F.box(
    [ch[0] - w * 0.015, ch[1] - w * 0.07, 9],
    [ch[0] + w * 0.015, ch[1] + w * 0.07, 22],
    ALAV,
  );
  const cores: C[] = [
    [40, 180, 70],
    [230, 170, 30],
    [210, 40, 40],
  ];
  cores.forEach((c, i) =>
    lathe(
      F,
      [-w * 0.3 + i * w * 0.14, h * 0.52, 4],
      [0, 0, 1],
      [
        [0, w * 0.035],
        [8, w * 0.03],
      ],
      c,
      20,
    ),
  );
}

// ======================= Schneider BC-92 S (monobloco, bocais BSP) =======================
/** Lâmina técnica BC-92 S 1 (60 Hz): A = comprimento total por potência (trif.), peso (kg). */
export const BC92: Record<string, { A: number; kg: number; kw: number }> = {
  "3/4": { A: 283, kg: 14, kw: 0.55 },
  "1": { A: 293, kg: 17, kw: 0.75 },
  "1,5": { A: 317, kg: 19, kw: 1.1 },
  "2": { A: 317, kg: 21, kw: 1.5 },
  "3": { A: 347, kg: 23, kw: 2.2 },
};
/** BC-92 S 1: sucção 1½" axial (−X), recalque 1" para cima; eixo a 100 mm do piso. */
export function bc92(m: MB, cv: string) {
  const { A } = BC92[cv] ?? BC92["1"];
  const hE = 100; // altura do eixo
  const xv = 58; // plano da voluta
  // voluta em caracol, bocal de recalque 1" na vertical de centro
  voluta(
    m,
    [xv, hE, 0],
    [0, 0, 1],
    [0, 1, 0],
    46,
    8,
    22,
    [0, 104],
    17,
    AZUL_SCH,
  );
  bocalRosca(m, [xv, hE + 104, 0], [0, 1, 0], 16.5, AZUL_SCH);
  // bujões de escorva (topo) e dreno
  hexCh(m, [xv - 14, hE + 70, 34], [xv - 14, hE + 82, 42], 8, INOX2);
  hexCh(m, [xv, hE - 78, 0], [xv, hE - 90, 0], 8, INOX2);
  // sucção 1½" axial
  lathe(
    m,
    [xv - 16, hE, 0],
    [-1, 0, 0],
    [
      [0, 40],
      [12, 30],
      [26, 26],
    ],
    AZUL_SCH,
    32,
    false,
    false,
  );
  bocalRosca(m, [xv - 42, hE, 0], [-1, 0, 0], 24, AZUL_SCH);
  // tampa traseira + adaptador do motor
  lathe(
    m,
    [xv + 16, hE, 0],
    [1, 0, 0],
    [
      [0, 66],
      [14, 70],
      [26, 62],
      [40, 60],
    ],
    AZUL_SCH2,
    40,
  );
  motorTEFC(
    m,
    [xv + 56, hE, 0],
    [1, 0, 0],
    [0, 1, 0],
    140,
    A - xv - 56 + 42,
    AZUL_SCH,
    {
      pes: hE,
      olhal: false,
    },
  );
  // pé sob a voluta
  m.box([xv - 20, 0, -50], [xv + 30, hE - 60, 50], AZUL_SCH2);
  m.box([xv - 30, 0, -56], [xv + 40, 10, 56], AZUL_SCH2);
}

// ======================= Grundfos CR (multiestágio vertical) =======================
interface CRSerie {
  dn: number;
  rosca?: string;
  A: number; // bocal a bocal
  hb: number; // eixo dos bocais acima do piso
  base: [number, number]; // comprimento (X) × largura (Z) da base
  dc: number; // Ø da camisa
}
export const CR_SERIE: Record<string, CRSerie> = {
  "CR 3": { dn: 25, rosca: "Rp 1", A: 250, hb: 75, base: [220, 180], dc: 110 },
  "CR 5": { dn: 32, rosca: "Rp 1¼", A: 250, hb: 75, base: [220, 180], dc: 110 },
  "CR 10": {
    dn: 40,
    rosca: "Rp 1½",
    A: 280,
    hb: 80,
    base: [256, 215],
    dc: 140,
  },
  "CR 15": { dn: 50, rosca: "Rp 2", A: 300, hb: 90, base: [256, 215], dc: 150 },
  "CR 20": { dn: 50, rosca: "Rp 2", A: 300, hb: 90, base: [256, 215], dc: 150 },
  "CR 32": { dn: 65, A: 320, hb: 105, base: [298, 240], dc: 180 },
  "CR 45": { dn: 80, A: 365, hb: 140, base: [331, 266], dc: 205 },
  "CR 64": { dn: 80, A: 365, hb: 140, base: [331, 266], dc: 205 },
  "CR 95": { dn: 100, A: 380, hb: 140, base: [419, 350], dc: 230 },
};
/** Modelos do data booklet (50 Hz): kW, B1 (até o motor), B1+B2 (total), D1 (Ø motor), kg. */
export const CR_MODELOS: Record<
  string,
  { s: string; kw: number; B1: number; H: number; D1: number; kg: number }
> = {
  "CR 3-10": { s: "CR 3", kw: 0.75, B1: 411, H: 642, D1: 141, kg: 30 },
  "CR 3-23": { s: "CR 3", kw: 2.2, B1: 661, H: 982, D1: 178, kg: 47 },
  "CR 5-11": { s: "CR 5", kw: 2.2, B1: 544, H: 865, D1: 178, kg: 44 },
  "CR 5-22": { s: "CR 5", kw: 4, B1: 845, H: 1217, D1: 220, kg: 69 },
  "CR 10-7": { s: "CR 10", kw: 3, B1: 518, H: 853, D1: 198, kg: 64 },
  "CR 10-12": { s: "CR 10", kw: 4, B1: 668, H: 1040, D1: 220, kg: 79 },
  "CR 15-7": { s: "CR 15", kw: 5.5, B1: 677, H: 1056, D1: 260, kg: 103 },
  "CR 20-6": { s: "CR 20", kw: 7.5, B1: 632, H: 1011, D1: 260, kg: 109 },
  "CR 32-5": { s: "CR 32", kw: 11, B1: 895, H: 1377, D1: 318, kg: 168 },
  "CR 45-3": { s: "CR 45", kw: 11, B1: 829, H: 1311, D1: 318, kg: 173 },
  "CR 64-2": { s: "CR 64", kw: 11, B1: 754, H: 1236, D1: 318, kg: 172 },
  "CR 95-4": { s: "CR 95", kw: 30, B1: 1009, H: 1717, D1: 431, kg: 419 },
};
/** CR em linha: sucção (−X) e recalque (+X) no mesmo eixo, a hb do piso; motor no topo. */
export function crBomba(m: MB, modelo: string) {
  const md = CR_MODELOS[modelo] ?? CR_MODELOS["CR 10-7"];
  const s = CR_SERIE[md.s];
  const [bl, bw] = s.base;
  const rc = s.dc / 2;
  // base fundida com 4 olhais de fixação
  prisma(m, [0, 0, 0], [1, 0, 0], [0, 0, -1], bl, bw, 16, 24, CINZA_GF);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      lathe(
        m,
        [(sx * bl) / 2 - sx * 22, 16, (sz * bw) / 2 - sz * 22],
        [0, 1, 0],
        [
          [0, 16],
          [6, 13],
        ],
        CINZA_GF,
        20,
      );
  // câmara de bocais (pé da bomba)
  const yc = s.hb * 1.75;
  lathe(
    m,
    [0, 16, 0],
    [0, 1, 0],
    [
      [0, rc * 1.15],
      [s.hb - 16 - s.dn * 0.7, rc * 1.3],
      [s.hb - 16 + s.dn * 0.7, rc * 1.3],
      [yc - 16, rc * 1.12],
      [yc - 10, rc * 1.12],
    ],
    CINZA_GF,
    48,
  );
  for (const sg of [-1, 1]) {
    const x0 = (sg * s.A) / 2;
    lathe(
      m,
      [sg * rc * 1.1, s.hb, 0],
      [sg, 0, 0],
      [
        [0, s.dn * 0.75],
        [Math.abs(x0) - rc * 1.1 - 16, s.dn * 0.66],
      ],
      CINZA_GF,
      32,
      false,
      false,
    );
    if (s.rosca && s.dn <= 50) {
      // flange oval com rosca interna (Rp) e 2 parafusos
      const ex: V = sg > 0 ? [0, 0, 1] : [0, 0, -1];
      prisma(
        m,
        [x0, s.hb, 0],
        ex,
        [0, 1, 0],
        s.dn * 3,
        s.dn * 1.8,
        16,
        s.dn * 0.85,
        CINZA_GF,
      );
      disc(m, [x0 + sg * 0.4, s.hb, 0], [sg, 0, 0], s.dn * 0.5, ESC, 24);
      for (const sz of [-1, 1])
        hexCh(
          m,
          [x0 + sg * 0.5, s.hb, sz * s.dn * 1.15],
          [x0 + sg * 9, s.hb, sz * s.dn * 1.15],
          8,
          INOX2,
        );
    } else
      flange(
        at(m, [0, s.hb, 0]),
        x0,
        sg,
        s.dn * 2.2 + 50,
        18,
        s.dn,
        s.dn >= 65 ? 8 : 4,
        CINZA_GF,
      );
  }
  hexCh(
    m,
    [0, s.hb * 0.6, rc * 1.25],
    [0, s.hb * 0.6, rc * 1.25 + 10],
    9,
    INOX2,
  ); // dreno
  // camisa (estágios) com tirantes e porcas
  const yTop = md.B1 - 70;
  lathe(
    m,
    [0, yc, 0],
    [0, 1, 0],
    [
      [0, rc],
      [yTop - yc, rc],
    ],
    INOX,
    48,
    false,
    false,
  );
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const px = Math.cos(a) * rc * 1.22,
      pz = Math.sin(a) * rc * 1.22;
    tube(m, [px, yc - 6, pz], [px, yTop + 40, pz], 6, INOX, 6, 10);
    hexCh(m, [px, yTop + 26, pz], [px, yTop + 38, pz], 10, INOX2);
    hexCh(m, [px, yc - 4, pz], [px, yc - 16, pz], 10, INOX2);
  }
  // cabeçote fundido com respiro
  lathe(
    m,
    [0, yTop, 0],
    [0, 1, 0],
    [
      [0, rc * 1.08],
      [6, rc * 1.4],
      [24, rc * 1.4],
      [34, rc * 1.0],
      [48, rc * 0.92],
    ],
    CINZA_GF,
    48,
  );
  hexCh(m, [rc * 0.95, yTop + 40, 0], [rc * 1.15, yTop + 40, 0], 8, INOX2);
  // lanterna com janelas do acoplamento + motor
  lanterna(
    m,
    [0, yTop + 48, 0],
    [0, 1, 0],
    [0, 0, 1],
    md.B1 - yTop - 48,
    rc * 0.92,
    md.D1 * 0.42,
    CINZA_GF,
  );
  motorTEFC(
    m,
    [0, md.B1, 0],
    [0, 1, 0],
    [0, 0, 1],
    md.D1,
    md.H - md.B1,
    MOTOR,
    {
      olhal: false,
      tampa: MOTOR2,
    },
  );
}

// ======================= KSB Megabloc (EN 733) =======================
/** Medidas principais EN 733 (a: flange de sucção → eixo do recalque; h1: altura do eixo; h2: eixo → face do recalque). */
export const MEGABLOC: Record<
  string,
  { dns: number; dnd: number; a: number; h1: number; h2: number; Dv: number }
> = {
  "32-160": { dns: 50, dnd: 32, a: 80, h1: 132, h2: 160, Dv: 300 },
  "32-200": { dns: 50, dnd: 32, a: 80, h1: 160, h2: 180, Dv: 340 },
  "50-160": { dns: 65, dnd: 50, a: 100, h1: 160, h2: 180, Dv: 320 },
  "50-200": { dns: 65, dnd: 50, a: 100, h1: 160, h2: 200, Dv: 360 },
  "65-200": { dns: 80, dnd: 65, a: 100, h1: 180, h2: 225, Dv: 380 },
  "80-250": { dns: 100, dnd: 80, a: 125, h1: 225, h2: 280, Dv: 460 },
};
/** Motores IEC (2 polos): carcaça → Ø e comprimento aproximados. */
const IEC: [number, number, number, number][] = [
  // kW, carcaça(altura eixo), Ø, comprimento
  [3, 100, 200, 380],
  [5.5, 132, 260, 470],
  [11, 160, 320, 620],
  [22, 180, 360, 700],
  [37, 200, 400, 790],
  [55, 250, 490, 920],
];
const iec = (kw: number) => IEC.find((r) => r[0] >= kw) ?? IEC[IEC.length - 1];
/** Altura do eixo do Megabloc acima do piso. */
const hEixoMB = (tam: string, kw: number) => {
  const t = MEGABLOC[tam] ?? MEGABLOC["50-200"];
  return Math.max(t.h1, iec(kw)[1], t.Dv / 2 + 25);
};
/** Megabloc: sucção axial (−X), recalque radial para cima; motor IEC em +X; pés sob voluta e motor. */
export function megabloc(m: MB, tam: string, kw: number, col: C = KSB) {
  const t = MEGABLOC[tam] ?? MEGABLOC["50-200"];
  const [, , Dm, Lm] = iec(kw);
  const hE = hEixoMB(tam, kw);
  const xs = 0; // face do flange de sucção
  const xv = t.a; // eixo do recalque (plano da voluta)
  const r1 = t.dnd * 0.8,
    R0 = t.Dv / 2 - 1.72 * r1;
  const col2: C = col === KSB ? KSB2 : VERM2;
  voluta(
    m,
    [xv, hE, 0],
    [0, 0, 1],
    [0, 1, 0],
    R0,
    r1 * 0.3,
    r1,
    [0, t.h2 - 22],
    t.dnd * 0.62,
    col,
  );
  const fr = at(m, [xv, hE + t.h2, 0], [0, 1, 0], [1, 0, 0], [0, 0, -1]);
  flange(fr, 0, 1, t.dnd * 2.2 + 50, 20, t.dnd, t.dnd >= 65 ? 8 : 4, col);
  // bocal de sucção axial (cônico) + flange
  const w = r1 * 0.72;
  lathe(
    m,
    [xv - w, hE, 0],
    [-1, 0, 0],
    [
      [0, R0 * 0.55],
      [12, t.dns * 0.72],
      [xv - w - xs - 30, t.dns * 0.62],
    ],
    col,
    40,
    false,
    false,
  );
  flange(
    at(m, [0, hE, 0]),
    xs,
    -1,
    t.dns * 2.2 + 50,
    20,
    t.dns,
    t.dns >= 80 ? 8 : 4,
    col,
  );
  // bujões (escorva/dreno)
  hexCh(
    m,
    [xv, hE - R0 - r1 * 1.2, 0],
    [xv, hE - R0 - r1 * 1.2 - 12, 0],
    10,
    INOX2,
  );
  // tampa da carcaça + lanterna + motor
  lathe(
    m,
    [xv + w, hE, 0],
    [1, 0, 0],
    [
      [0, R0 * 0.95],
      [10, R0 * 0.95],
      [16, R0 * 0.7],
    ],
    col2,
    48,
  );
  const xl = xv + w + 16,
    xm = xv + 140;
  lanterna(
    m,
    [xl, hE, 0],
    [1, 0, 0],
    [0, 1, 0],
    xm - xl,
    R0 * 0.62,
    Dm * 0.42,
    col,
  );
  motorTEFC(
    m,
    [xm, hE, 0],
    [1, 0, 0],
    [0, 1, 0],
    Dm,
    Lm,
    col === KSB ? MOTOR : VERM,
    {
      pes: hE,
      tampa: MOTOR2,
    },
  );
  // pé da carcaça (fundido, nervurado)
  m.box([xv - 30, 14, -12], [xv + 30, hE - R0 * 0.8, 12], col2);
  m.box([xv - 12, 14, -R0 * 0.55], [xv + 12, hE - R0 * 0.8, R0 * 0.55], col2);
  m.box([xv - 45, 0, -R0 * 0.7], [xv + 45, 14, R0 * 0.7], col2);
}

// ======================= Sulzer ABS XFP (submersível, pé de acoplamento) =======================
/** Desenhos de instalação submersa (AN-M.22.554/566/570): medidas em mm. */
export const XFP_WW: Record<
  string,
  {
    dn: number;
    H: number;
    hPe: number;
    topPe: number;
    hIn: number;
    pe: [number, number];
    trilho: number;
    bomba: number;
    R: number;
    kg: number;
  }
> = {
  "XFP 80C": {
    dn: 80,
    H: 700,
    hPe: 200,
    topPe: 342,
    hIn: 97,
    pe: [182, 275],
    trilho: 88,
    bomba: 240,
    R: 160,
    kg: 117,
  },
  "XFP 100E": {
    dn: 100,
    H: 762,
    hPe: 225,
    topPe: 371,
    hIn: 117,
    pe: [205, 300],
    trilho: 92,
    bomba: 280,
    R: 200,
    kg: 181,
  },
  "XFP 150E": {
    dn: 150,
    H: 783,
    hPe: 280,
    topPe: 463,
    hIn: 153,
    pe: [290, 310],
    trilho: 98,
    bomba: 310,
    R: 210,
    kg: 187,
  },
};
type XfpDim = (typeof XFP_WW)[string];
/** Corpo da XFP (eixo vertical em x = z = 0, piso em y = 0): voluta a hPe com bocal de comprimento `bocal` para −X; devolve a entrada de cabo. */
function xfpBomba(m: MB, d: XfpDim, bocal: number, pes = true): V {
  const xb = 0;
  const Df = d.dn * 2.2 + 60;
  const r1 = d.dn * 0.62,
    R0 = Math.max(d.R * 0.42, d.R - 1.72 * r1);
  voluta(
    m,
    [xb, d.hPe, 0],
    [0, 0, 1],
    [-1, 0, 0],
    R0,
    r1 * 0.32,
    r1,
    [0, bocal],
    d.dn * 0.62,
    XFP,
  );
  flange(at(m, [0, d.hPe, 0]), -bocal, -1, Df, 18, d.dn, 8, XFP);
  // entrada (boca de sucção) com 3 pés de apoio
  const w = r1 * 0.72;
  lathe(
    m,
    [xb, d.hPe - w, 0],
    [0, -1, 0],
    [
      [0, R0 * 0.6],
      [(d.hPe - w - d.hIn) * 0.5, d.dn * 0.62],
      [d.hPe - w - d.hIn, d.dn * 0.75],
    ],
    XFP,
    40,
    false,
    false,
  );
  disc(m, [xb, d.hIn, 0], [0, -1, 0], d.dn * 0.75, ESC, 40, d.dn * 0.5);
  for (let k = 0; pes && k < 3; k++) {
    const a = Math.PI / 6 + (k * 2 * Math.PI) / 3;
    const p: V = [xb + Math.cos(a) * d.R * 0.62, 0, Math.sin(a) * d.R * 0.62];
    tube(m, p, [p[0], d.hPe - w, p[2]], 14, XFP2, 14, 12);
    lathe(
      m,
      p,
      [0, 1, 0],
      [
        [0, 26],
        [12, 22],
      ],
      XFP2,
      16,
    );
  }
  // câmara de óleo/mancais, carcaça do motor, tampa superior, entrada de cabo e alça
  const yv = d.hPe + w;
  lathe(
    m,
    [xb, yv, 0],
    [0, 1, 0],
    [
      [0, R0 * 0.85],
      [14, d.R * 0.58],
      [70, d.R * 0.58],
      [78, d.R * 0.66],
    ],
    XFP2,
    48,
    false,
    false,
  );
  const ym = yv + 78,
    yt = d.H - 70;
  lathe(
    m,
    [xb, ym, 0],
    [0, 1, 0],
    [
      [0, d.R * 0.66],
      [(yt - ym) * 0.18, d.R * 0.66],
      [(yt - ym) * 0.2, d.R * 0.69],
      [(yt - ym) * 0.25, d.R * 0.69],
      [(yt - ym) * 0.27, d.R * 0.66],
      [(yt - ym) * 0.86, d.R * 0.66],
      [(yt - ym) * 0.88, d.R * 0.69],
      [yt - ym, d.R * 0.69],
    ],
    XFP,
    48,
    false,
    false,
  );
  lathe(
    m,
    [xb, yt, 0],
    [0, 1, 0],
    [
      [0, d.R * 0.69],
      [22, d.R * 0.62],
      [46, d.R * 0.42],
      [56, d.R * 0.2],
    ],
    XFP2,
    48,
    false,
    true,
  );
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    hexCh(
      m,
      [xb + Math.cos(a) * d.R * 0.6, yt + 6, Math.sin(a) * d.R * 0.6],
      [xb + Math.cos(a) * d.R * 0.6, yt + 16, Math.sin(a) * d.R * 0.6],
      8,
      INOX2,
    );
  }
  const ce: V = [xb + d.R * 0.28, yt + 40, d.R * 0.18];
  lathe(
    m,
    ce,
    [0, 1, 0],
    [
      [0, 18],
      [26, 18],
      [26, 14],
      [60, 12],
    ],
    ESC,
    16,
  );
  arc(
    m,
    [xb, yt + 56, 0],
    [1, 0, 0],
    [0, 1, 0],
    d.R * 0.32,
    0,
    Math.PI,
    9,
    INOX,
    18,
    12,
  );
  for (const sg of [-1, 1])
    lathe(
      m,
      [xb + sg * d.R * 0.32, yt + 30, 0],
      [0, 1, 0],
      [
        [0, 16],
        [26, 12],
      ],
      XFP2,
      16,
    );
  return ce;
}
/** XFP no pé de acoplamento: pé na origem (X = 0), bomba em +X, trilhos 2" até hTrilho, recalque sobe até hTubo. */
export function xfpPoco(m: MB, modelo: string, hTrilho = 1800, hTubo = 1800) {
  const d = XFP_WW[modelo] ?? XFP_WW["XFP 80C"];
  const [pl, pw] = d.pe;
  const Df = d.dn * 2.2 + 60;
  const xf = d.trilho - 10; // face do flange de acoplamento (voltada para +X)
  // pé de acoplamento: chapa de base, pedestal nervurado e curva fundida até o flange superior
  m.box([-pl / 2, 0, -pw / 2], [pl / 2, 20, pw / 2], XFP2);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      hexCh(
        m,
        [(sx * pl) / 2 - sx * 22, 20, (sz * pw) / 2 - sz * 22],
        [(sx * pl) / 2 - sx * 22, 34, (sz * pw) / 2 - sz * 22],
        11,
        INOX2,
      );
  m.box([-d.dn * 0.5, 20, -10], [xf - 10, d.hPe - d.dn * 0.4, 10], XFP2);
  m.box([-10, 20, -d.dn * 0.55], [10, d.hPe - d.dn * 0.4, d.dn * 0.55], XFP2);
  const Rb = xf;
  const pts: V[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 - (i / 12) * (Math.PI / 2);
    pts.push([Rb + Rb * Math.cos(a), d.hPe + Rb + Rb * Math.sin(a), 0]);
  }
  pts.push([0, d.topPe - 24, 0]);
  sweep(
    m,
    pts,
    pts.map(() => d.dn * 0.62),
    [0, 0, 1],
    XFP,
    32,
    false,
  );
  flange(at(m, [0, d.hPe, 0]), xf, 1, Df, 20, d.dn, 8, XFP2);
  flange(
    at(m, [0, d.topPe, 0], [0, 1, 0], [1, 0, 0], [0, 0, -1]),
    0,
    1,
    Df,
    20,
    d.dn,
    8,
    XFP2,
  );
  // recalque para cima desde o topo do pé
  tuboF(m, [0, d.topPe + 0.5, 0], [0, hTubo, 0], d.dn, true, false);
  // trilhos-guia 2" (Ø 60,3) em ressaltos do pé, entre o recalque e a bomba
  const xr = xf - 26,
    zr = d.dn * 0.6 + 44;
  for (const sg of [-1, 1]) {
    lathe(
      m,
      [xr, d.hPe + d.dn * 0.5, sg * zr],
      [0, 1, 0],
      [
        [0, 40],
        [40, 36],
      ],
      XFP2,
      24,
    );
    tube(
      m,
      [xr, d.hPe + d.dn * 0.5 + 40, sg * zr],
      [xr, hTrilho, sg * zr],
      30.15,
      INOX,
      30.15,
      20,
    );
  }
  // suporte superior dos trilhos (chumbado na laje/parede)
  m.box(
    [xr - 45, hTrilho - 12, -zr - 45],
    [xr + 45, hTrilho + 12, zr + 45],
    INOX,
  );
  m.box(
    [xr - 45, hTrilho - 12, -zr - 45],
    [xr - 33, hTrilho + 120, zr + 45],
    INOX,
  );
  // garra deslizante (no flange da bomba) abraçando os trilhos
  const xg = xf + 0.5;
  m.box(
    [xg, d.hPe - d.dn * 0.95, -zr + 10],
    [xg + 34, d.hPe + d.dn * 0.95, zr - 10],
    XFP2,
  );
  for (const sg of [-1, 1]) {
    m.box(
      [xr - 38, d.hPe + d.dn * 0.55, sg * zr - 38],
      [xr - 30, d.hPe + d.dn * 0.95, sg * zr + 38],
      XFP2,
    );
    m.box(
      [xr - 30, d.hPe + d.dn * 0.55, sg * zr + sg * 32 - 6],
      [xg + 34, d.hPe + d.dn * 0.95, sg * zr + sg * 32 + 6],
      XFP2,
    );
  }
  // bomba: voluta horizontal com bocal tangente até a garra
  const xb = d.trilho + d.bomba;
  const ce = add(xfpBomba(at(m, [xb, 0, 0]), d, xb - (xg + 34.5)), [xb, 0, 0]);
  // cabo de força até o topo
  tube(m, add(ce, [0, 60, 0]), [ce[0], hTrilho, ce[2] + 40], 8, ESC, 8, 10);
  void d.kg;
}

// ======================= Conjunto booster =======================
export type BoosterTipo = "Hydro Multi-B (CM)" | "SiBoost Smart Helix V";
/** Grundfos Hydro Multi-B (data booklet): L por número de bombas; Wilo SiBoost Smart Helix V: L1 = 300 entre bombas. */
export const BOOSTER: Record<
  BoosterTipo,
  {
    L: Record<number, number>;
    W: number;
    H: number;
    passo: number;
    dn: number;
    coletor: [number, number];
    vaso: number;
  }
> = {
  "Hydro Multi-B (CM)": {
    L: { 2: 700, 3: 1100, 4: 1500 },
    W: 700,
    H: 499,
    passo: 400,
    dn: 50,
    coletor: [130, 409],
    vaso: 8,
  },
  "SiBoost Smart Helix V": {
    L: { 2: 850, 3: 1150, 4: 1450 },
    W: 706,
    H: 1055,
    passo: 300,
    dn: 50,
    coletor: [140, 250],
    vaso: 8,
  },
};
/** Bomba horizontal CM: sucção axial em +Z (frente, em zF), recalque no topo; motor para −Z. */
function cm(m: MB, x: number, zF: number, hE: number) {
  // bocal de sucção + corpo (câmara de estágios) em inox
  bocalRosca(m, [x, hE, zF - 26], [0, 0, 1], 15, INOX);
  lathe(
    m,
    [x, hE, zF - 26],
    [0, 0, -1],
    [
      [0, 30],
      [12, 52],
      [120, 52],
      [126, 56],
      [140, 56],
      [146, 46],
    ],
    INOX,
    40,
  );
  for (const z of [40, 64, 88])
    lathe(
      m,
      [x, hE, zF - 26 - z],
      [0, 0, -1],
      [
        [0, 53],
        [3, 53],
      ],
      INOX2,
      40,
      false,
      false,
    );
  // recalque no topo
  lathe(
    m,
    [x, hE + 40, zF - 26 - 30],
    [0, 1, 0],
    [
      [0, 22],
      [26, 20],
    ],
    INOX,
    24,
    false,
    false,
  );
  bocalRosca(m, [x, hE + 66, zF - 56], [0, 1, 0], 15, INOX);
  // pé do corpo
  m.box([x - 50, 45, zF - 150], [x + 50, hE - 40, zF - 80], INOX2);
  motorTEFC(m, [x, hE, zF - 172], [0, 0, -1], [0, 1, 0], 140, 210, MOTOR, {
    pes: hE - 45,
    olhal: false,
    tampa: MOTOR2,
  });
}
/** Helix V compacta: bocais em linha (±Z) a hb; camisa inox, lanterna, motor com módulo eletrônico (Wilo). */
function helix(m: MB, x: number, z: number, hb: number, H: number, A: number) {
  const y0 = 50;
  prisma(m, [x, y0, z], [1, 0, 0], [0, 0, -1], 170, 150, 14, 20, CINZA_GF);
  lathe(
    m,
    [x, y0 + 14, z],
    [0, 1, 0],
    [
      [0, 62],
      [hb - y0 - 14 + 40, 66],
      [hb - y0 + 60, 56],
    ],
    CINZA_GF,
    40,
  );
  for (const sg of [-1, 1]) {
    const z0 = z + (sg * A) / 2;
    lathe(
      m,
      [x, hb, z + sg * 60],
      [0, 0, sg],
      [
        [0, 26],
        [A / 2 - 76, 24],
      ],
      CINZA_GF,
      28,
      false,
      false,
    );
    prisma(m, [x, hb, z0], [-sg, 0, 0], [0, 1, 0], 120, 74, 16, 36, CINZA_GF);
    for (const sx of [-1, 1])
      hexCh(
        m,
        [x + sx * 44, hb, z0 + sg * 0.5],
        [x + sx * 44, hb, z0 + sg * 9],
        7,
        INOX2,
      );
  }
  const yc = hb + 60;
  const yt = y0 + H * 0.5;
  lathe(
    m,
    [x, yc, 0 + z],
    [0, 1, 0],
    [
      [0, 50],
      [yt - yc, 50],
    ],
    INOX,
    40,
    false,
    false,
  );
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    tube(
      m,
      [x + Math.cos(a) * 62, yc - 4, z + Math.sin(a) * 62],
      [x + Math.cos(a) * 62, yt + 30, z + Math.sin(a) * 62],
      5,
      INOX,
      5,
      8,
    );
  }
  lathe(
    m,
    [x, yt, z],
    [0, 1, 0],
    [
      [0, 72],
      [24, 72],
      [34, 56],
    ],
    CINZA_GF,
    40,
  );
  lanterna(m, [x, yt + 34, z], [0, 1, 0], [0, 0, 1], 90, 52, 58, CINZA_GF);
  const ym = yt + 124,
    Lm = y0 + H - ym - 70;
  motorTEFC(m, [x, ym, z], [0, 1, 0], [0, 0, 1], 140, Lm, MOTOR, {
    olhal: false,
    caixa: false,
    tampa: MOTOR2,
  });
  // módulo eletrônico (conversor) no topo
  prisma(m, [x, y0 + H - 70, z], [1, 0, 0], [0, 0, -1], 150, 150, 70, 30, WILO);
  m.box([x - 45, y0 + H - 50, z + 75], [x + 45, y0 + H - 10, z + 77], ESC);
}
export function booster(m: MB, tipo: BoosterTipo, n: 2 | 3 | 4) {
  const b = BOOSTER[tipo];
  const L = b.L[n];
  const hS = b.coletor[0];
  const hel = tipo === "SiBoost Smart Helix V";
  // base: perfis tubulares longitudinais + travessas sob as bombas + sapatas
  for (const sz of [-1, 1]) {
    const z = sz * (b.W / 2 - 40);
    m.box([-L / 2, 8, z - 30], [L / 2, 50, z + 30], BASE);
    for (const sx of [-1, 1])
      m.box(
        [sx * (L / 2 - 50) - 30, 0, z - 36],
        [sx * (L / 2 - 50) + 30, 8, z + 36],
        ESC,
      );
  }
  const x0 = -((n - 1) * b.passo) / 2;
  const xs = (i: number) => x0 + i * b.passo;
  for (let i = 0; i < n; i++)
    m.box(
      [xs(i) - 60, 50, -b.W / 2 + 10],
      [xs(i) + 60, 60, b.W / 2 - 10],
      BASE,
    );
  const zF = b.W / 2 - 70; // coletor de sucção (frente)
  const dnC = b.dn + 15;
  const rC = dnC * 0.57;
  // coletor de sucção: flange de entrada em −X, flange cego em +X
  const xa = -L / 2 - 80,
    xz = xs(n - 1) + 140;
  tuboF(m, [xa, hS, zF], [xz, hS, zF], dnC, true, true);
  disc(m, [xz + 0.5, hS, zF], [1, 0, 0], dnC * 1.1, INOX2, 40);
  manometro(m, [xa + 120, hS + rC, zF], [0, 1, 0], 30);
  // coletor de recalque
  let hD: number, zD: number;
  if (hel) {
    hD = Math.max(b.coletor[1], hS + 380);
    zD = -b.W / 2 + 10;
  } else {
    hD = b.coletor[1];
    zD = zF;
  }
  tuboF(m, [xa, hD, zD], [xz, hD, zD], dnC, true, true);
  disc(m, [xa - 0.5, hD, zD], [-1, 0, 0], dnC * 1.1, INOX2, 40);
  manometro(m, [xz - 110, hD + rC, zD], [0, 1, 0], 34);
  transdutor(m, [xz - 50, hD + rC, zD], [0, 1, 0], 18);
  const rb = hel ? 22 : 18,
    dnb = hel ? 40 : 32;
  for (let i = 0; i < n; i++) {
    const x = xs(i);
    // reforços de solda no coletor
    lathe(
      m,
      [x, hS, zF - rC * 0.8],
      [0, 0, -1],
      [
        [0, rb * 1.35],
        [rC * 0.4, rb * 1.2],
      ],
      INOX,
      24,
      false,
      false,
    );
    if (hel) {
      const A = 250,
        zp = -40;
      helix(m, x, zp, hS, b.H - 40, A);
      // sucção: coletor → registro → bocal
      const zs = zp + A / 2;
      tube(m, [x, hS, zF - rC], [x, hS, zs], rb, INOX, rb, 24, false);
      regEsfera(m, [x, hS, (zF - rC + zs) / 2 + 10], [0, 0, -1], rb, [0, 1, 0]);
      // recalque: bocal → retenção → curva → registro → coletor (por baixo)
      const zd = zp - A / 2;
      const Rc = dnb * 1.5;
      const zc = zD + 0; // vertical sob o coletor
      tube(m, [x, hS, zd], [x, hS, zc + Rc], rb, INOX, rb, 24, false);
      retencao(m, [x, hS, (zd + zc + Rc) / 2], [0, 0, -1], rb * 0.8, [0, 1, 0]);
      curva(m, [x, hS, zc], [0, 0, -1], [0, 1, 0], dnb);
      tube(m, [x, hS + Rc, zc], [x, hD - rC, zc], rb, INOX, rb, 24, false);
      regEsfera(m, [x, (hS + Rc + hD) / 2, zc], [0, 1, 0], rb, [1, 0, 0]);
    } else {
      const zP = zF - rC - 150;
      cm(m, x, zP + 26, hS);
      tube(m, [x, hS, zF - rC], [x, hS, zP + 26], rb, INOX, rb, 24, false);
      regEsfera(m, [x, hS, zP + 26 + 75], [0, 0, 1], rb * 0.85, [0, 1, 0]);
      // recalque: topo da bomba → retenção → curva → registro → coletor (por trás)
      const zr = zP - 30,
        Rc = dnb * 1.5;
      const yTopo = hS + 66 + 30;
      tube(m, [x, yTopo, zr], [x, hD - Rc, zr], rb, INOX, rb, 24, false);
      retencao(
        m,
        [x, (yTopo + hD - Rc) / 2, zr],
        [0, 1, 0],
        rb * 0.8,
        [1, 0, 0],
      );
      curva(m, [x, hD, zr], [0, 1, 0], [0, 0, 1], dnb);
      tube(m, [x, hD, zr + Rc], [x, hD, zD - rC], rb, INOX, rb, 24, false);
      regEsfera(
        m,
        [x, hD, (zr + Rc + zD - rC) / 2],
        [0, 0, 1],
        rb * 0.85,
        [0, 1, 0],
      );
    }
  }
  // vaso de pressão no piso, ligado à extremidade do coletor de recalque
  const xvv = xa - 150;
  const rv = b.vaso > 10 ? 140 : 110,
    Hv = b.vaso > 10 ? 380 : 280;
  vaso(m, [xvv, 0, zD], rv, Hv);
  const yv = rv * 0.5 + Hv + 22;
  tube(m, [xvv, yv, zD], [xvv, hD, zD], 12, INOX, 12, 16);
  tube(m, [xvv, hD, zD], [xa - 20, hD, zD], 12, INOX, 12, 16);
  // quadro de comando em pedestal na extremidade +X (frente voltada para +X)
  const xq = L / 2 - 30;
  const yq = Math.max(320, b.H - 520);
  m.box([xq - 30, 50, -40], [xq, yq, 40], BASE);
  quadro(m, [L / 2 + 40, yq, 0], [0, 0, -1], 360, 460, 70, PAINEL, PAINEL2);
}

// ======================= Incêndio: principal (Megabloc vermelha) + jockey (CR) =======================
export function conjuntoIncendio(
  m: MB,
  tam: string,
  kw: number,
  jockey = "CR 3-23",
) {
  const t = MEGABLOC[tam] ?? MEGABLOC["65-200"];
  const [, , , Lm] = iec(kw);
  const Lb = t.a + 140 + Lm + 120;
  const gs = GAV[t.dns] ?? 0;
  const xb0 = -(gs + 140);
  m.box([xb0, 0, -300], [Lb, 60, 300], BASE);
  m.box([-120, 0, 360], [Lb, 60, 760], BASE);
  const g = at(m, [0, 60, 0]);
  megabloc(g, tam, kw, VERM);
  const j = at(m, [Lb * 0.45, 60, 560]);
  crBomba(j, jockey);
  const hE = hEixoMB(tam, kw) + 60;
  // sucção: registro de gaveta + trecho de tubo
  if (gs) {
    const gf = at(m, [-gs / 2, hE, 0], [1, 0, 0], [0, 0, -1], [0, 1, 0]);
    gaveta(gf, t.dns);
    tuboF(m, [-gs, hE, 0], [xb0 - 60, hE, 0], t.dns, true, false);
  }
  // recalque: retenção + gaveta + manômetro, barrilete ao longo de Z
  const yF = hE + t.h2 + 0.5;
  const Lr = retencaoF(m, [t.a, yF, 0], [0, 1, 0], t.dnd, VERM);
  let y = yF + Lr;
  const gd = GAV[t.dnd];
  if (gd) {
    const gf = at(m, [t.a, y + gd / 2, 0], [0, 1, 0], [0, 0, -1], [-1, 0, 0]);
    gaveta(gf, t.dnd);
    y += gd;
  } else {
    regEsfera(
      m,
      [t.a, y + t.dnd * 1.4, 0],
      [0, 1, 0],
      t.dnd * 0.57,
      [-1, 0, 0],
    );
    y += t.dnd * 2.8;
  }
  const yR = y + 260;
  tuboF(m, [t.a, y, 0], [t.a, yR, 0], t.dnd, true, false);
  manometro(m, [t.a - t.dnd * 0.57, y + 120, 0], [-1, 0, 0], 40);
  curva(m, [t.a, yR, 0], [0, 1, 0], [0, 0, 1], t.dnd);
  const s = CR_SERIE[(CR_MODELOS[jockey] ?? CR_MODELOS["CR 3-23"]).s];
  const xj = Lb * 0.45 + s.A / 2;
  tuboF(m, [t.a, yR, t.dnd * 1.5], [t.a, yR, 900], t.dnd, false, true);
  manometro(m, [t.a, yR + t.dnd * 0.57, 760], [0, 1, 0], 40);
  // jockey: retenção + registro, sobe e entra no barrilete
  const rj = s.dn * 0.57,
    yj = 60 + s.hb;
  tube(
    m,
    [xj, yj, 560],
    [xj + 260 - s.dn * 1.5, yj, 560],
    rj,
    INOX,
    rj,
    24,
    false,
  );
  retencao(m, [xj + 70, yj, 560], [1, 0, 0], rj * 0.8, [0, 1, 0]);
  regEsfera(m, [xj + 180, yj, 560], [1, 0, 0], rj * 0.85, [0, 1, 0]);
  curva(m, [xj + 260, yj, 560], [1, 0, 0], [0, 1, 0], s.dn);
  tube(
    m,
    [xj + 260, yj + s.dn * 1.5, 560],
    [xj + 260, yR, 560],
    rj,
    INOX,
    rj,
    24,
    false,
  );
  tube(m, [xj + 260, yR, 560], [t.a, yR, 560], rj, INOX, rj, 24, false);
  // pressostatos no barrilete
  for (const dz of [600, 660]) {
    tube(
      m,
      [t.a, yR + t.dnd * 0.57, dz],
      [t.a, yR + t.dnd * 0.57 + 40, dz],
      5,
      INOX,
      5,
      8,
    );
    m.box(
      [t.a - 30, yR + t.dnd * 0.57 + 40, dz - 22],
      [t.a + 30, yR + t.dnd * 0.57 + 100, dz + 22],
      [210, 212, 216],
    );
  }
  // painel de comando de incêndio (frente para +Z)
  quadro(m, [180, 0, -600], [1, 0, 0], 600, 1600, 300, VERM, VERM2);
}

// ======================= Grundfos ALPHA2 (circulador) =======================
/** Data sheet ALPHA2: L1 = 130 entre roscas G1 / G 1½, cabeçote 104 de altura. */
export function alpha2(m: MB, rosca = "G 1 1/2") {
  const r = rosca === "G1" ? 16 : 24;
  const G: C = [88, 92, 98];
  // corpo da bomba em linha (L1 = 130): roscas macho nas pontas, câmara central
  for (const sg of [-1, 1]) {
    lathe(
      m,
      [sg * 65, 0, 0],
      [-sg, 0, 0],
      [
        [0, r],
        [14, r],
        [14, r * 1.15],
        [26, r * 1.15],
        [34, 28],
      ],
      G,
      32,
      true,
      false,
    );
    hexCh(m, [sg * 51, 0, 0], [sg * 45, 0, 0], r * 1.25, G);
  }
  lathe(
    m,
    [0, 0, -36],
    [0, 0, 1],
    [
      [0, 34],
      [10, 44],
      [46, 46],
      [52, 50],
    ],
    G,
    40,
  );
  // carcaça do estator (eixo ao longo de Z) e caixa de controle quadrada arredondada
  lathe(
    m,
    [0, 0, 16],
    [0, 0, 1],
    [
      [0, 46],
      [26, 46],
      [30, 50],
    ],
    G,
    40,
    false,
    false,
  );
  prisma(m, [0, 0, 46], [1, 0, 0], [0, 1, 0], 108, 108, 40, 22, VERM_GF);
  prisma(m, [0, 0, 86], [1, 0, 0], [0, 1, 0], 100, 100, 3, 19, ESC);
  m.box([-24, 10, 89], [24, 30, 90], [40, 190, 80]);
  m.box([-36, -32, 89], [-12, -22, 90], [210, 210, 214]);
  for (let k = 0; k < 5; k++)
    m.box(
      [4 + k * 7, -30, 89],
      [9 + k * 7, -24, 90],
      k < 3 ? [240, 180, 40] : [90, 94, 100],
    );
  // plugue ALPHA (conector de alimentação) na lateral
  prisma(m, [54, -10, 66], [0, 1, 0], [0, 0, 1], 30, 24, 26, 6, ESC);
  tube(m, [80, -10, 66], [120, -30, 66], 4, ESC, 4, 8);
}

// ======================= Submersíveis de drenagem: Grundfos Unilift KP / AP =======================
/** Data booklet Unilift CC/KP/AP: H/A altura total, D Ø (base), off = excentricidade do recalque, kW = P1. */
export const UNILIFT: Record<
  string,
  {
    tipo: "KP" | "AP";
    H: number;
    D: number;
    off: number;
    rosca: string;
    r: number;
    kw: number;
    I?: number;
    kg: number;
  }
> = {
  "KP 150": {
    tipo: "KP",
    H: 225,
    D: 149,
    off: 31,
    rosca: "Rp 1¼",
    r: 21,
    kw: 0.26,
    kg: 6.5,
  },
  "KP 250": {
    tipo: "KP",
    H: 225,
    D: 149,
    off: 31,
    rosca: "Rp 1¼",
    r: 21,
    kw: 0.42,
    kg: 7,
  },
  "KP 350": {
    tipo: "KP",
    H: 235,
    D: 149,
    off: 31,
    rosca: "Rp 1¼",
    r: 21,
    kw: 0.56,
    kg: 8,
  },
  "AP12.40.06": {
    tipo: "AP",
    H: 320,
    D: 216,
    off: 70,
    rosca: '1½"',
    r: 24,
    kw: 0.98,
    I: 4.4,
    kg: 12,
  },
  "AP12.40.08": {
    tipo: "AP",
    H: 320,
    D: 216,
    off: 70,
    rosca: '1½"',
    r: 24,
    kw: 1.18,
    I: 5.8,
    kg: 13.2,
  },
  "AP35.40.08": {
    tipo: "AP",
    H: 410,
    D: 216,
    off: 70,
    rosca: '1½"',
    r: 24,
    kw: 1.28,
    I: 5.3,
    kg: 12.7,
  },
  "AP35B.50.08": {
    tipo: "AP",
    H: 468,
    D: 234,
    off: 116,
    rosca: '2"',
    r: 30,
    kw: 1.44,
    I: 6.74,
    kg: 9.4,
  },
  "AP50.50.11": {
    tipo: "AP",
    H: 436,
    D: 241,
    off: 80,
    rosca: '2"',
    r: 30,
    kw: 1.77,
    I: 8.4,
    kg: 16.9,
  },
};
/** Unilift em pé no fundo (y = 0), recalque roscado vertical no topo; boia de nível pendurada (opcional). */
export function unilift(m: MB, modelo: string, boia = true) {
  const u = UNILIFT[modelo] ?? UNILIFT["KP 250"];
  const R = u.D / 2;
  const H = u.H;
  // pé com grelha de sucção (rasgos escuros)
  const hb = u.tipo === "KP" ? 42 : H * 0.2;
  lathe(
    m,
    [0, 0, 0],
    [0, 1, 0],
    [
      [0, R],
      [hb, R * 0.98],
    ],
    INOX,
    48,
    true,
    false,
  );
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    const F = at(
      m,
      [0, 0, 0],
      [Math.cos(a), 0, Math.sin(a)],
      [0, 1, 0],
      [-Math.sin(a), 0, Math.cos(a)],
    );
    F.box([R - 0.5, 8, -R * 0.05], [R + 0.6, hb - 8, R * 0.05], ESC);
  }
  if (u.tipo === "KP") {
    // corpo inox com anel, tampa abaulada, recalque excêntrico, alça
    lathe(
      m,
      [0, hb, 0],
      [0, 1, 0],
      [
        [0, R * 0.98],
        [6, R * 0.92],
        [H - hb - 40, R * 0.92],
        [H - hb - 34, R * 0.96],
        [H - hb - 26, R * 0.96],
        [H - hb - 8, R * 0.7],
        [H - hb, R * 0.4],
      ],
      INOX,
      48,
      false,
      true,
    );
    bocalRosca(m, [u.off, H - 8, 0], [0, 1, 0], u.r * 0.8, INOX2);
    arc(
      m,
      [-R * 0.25, H - 6, 0],
      [0, 0, 1],
      [0, 1, 0],
      R * 0.42,
      0,
      Math.PI,
      5,
      ESC,
      14,
      10,
    );
  } else {
    // AP: caracol inox na base, camisa do motor, recalque lateral subindo ao topo, alça
    const Rm = R * 0.62;
    lathe(
      m,
      [0, hb, 0],
      [0, 1, 0],
      [
        [0, R * 0.98],
        [H * 0.06, R * 0.98],
        [H * 0.12, Rm * 1.05],
      ],
      INOX,
      48,
      false,
      false,
    );
    lathe(
      m,
      [0, hb + H * 0.12, 0],
      [0, 1, 0],
      [
        [0, Rm],
        [H - hb - H * 0.12 - 34, Rm],
        [H - hb - H * 0.12 - 10, Rm * 0.8],
        [H - hb - H * 0.12, Rm * 0.35],
      ],
      INOX,
      48,
      false,
      true,
    );
    const yb = hb + H * 0.05;
    const xo = Math.min(u.off, R - u.r * 1.2);
    lathe(
      m,
      [xo, yb, 0],
      [0, 1, 0],
      [
        [0, u.r * 1.25],
        [30, u.r * 0.95],
        [H - yb - 40, u.r * 0.95],
      ],
      INOX,
      28,
      false,
      false,
    );
    bocalRosca(m, [xo, H - 40, 0], [0, 1, 0], u.r * 0.9, INOX2);
    arc(
      m,
      [-Rm * 0.2, H - 6, 0],
      [0, 0, 1],
      [0, 1, 0],
      Rm * 0.6,
      0,
      Math.PI,
      6,
      ESC,
      14,
      10,
    );
  }
  // prensa-cabo + cabo; boia
  const c: V = [-R * 0.45, H - 10, R * 0.3];
  lathe(
    m,
    c,
    [0, 1, 0],
    [
      [0, 10],
      [22, 8],
    ],
    ESC,
    16,
  );
  tube(m, add(c, [0, 22, 0]), add(c, [-60, 160, 0]), 4.5, ESC, 4.5, 8);
  if (boia) {
    const p: V = [-R - 40, H * 0.6, 0];
    tube(m, [-R * 0.6, H * 0.75, 0], p, 3, ESC, 3, 8);
    lathe(
      m,
      p,
      [-1, -0.4, 0],
      [
        [0, 10],
        [18, 26],
        [70, 26],
        [96, 12],
      ],
      [40, 44, 50],
      24,
    );
  }
}

// ======================= Submersa de poço 4"/6": Grundfos SP =======================
/** Data booklet SP-NE (MS 4000, 3 × 400 V): C bomba, B motor, A total, D Ø motor, E Ø máx com guarda-cabo. */
export const SP_POCO: Record<
  string,
  {
    kw: number;
    C: number;
    B: number;
    A: number;
    D: number;
    E: number;
    rosca: string;
    r: number;
    I: number;
    kg: number;
  }
> = {
  "SP 3A-9": {
    kw: 0.75,
    C: 389,
    B: 398,
    A: 787,
    D: 95,
    E: 101,
    rosca: "Rp 1¼",
    r: 21,
    I: 1.84,
    kg: 19,
  },
  "SP 3A-15": {
    kw: 1.1,
    C: 515,
    B: 413,
    A: 928,
    D: 95,
    E: 101,
    rosca: "Rp 1¼",
    r: 21,
    I: 2.75,
    kg: 22,
  },
  "SP 3A-25": {
    kw: 1.5,
    C: 725,
    B: 413,
    A: 1138,
    D: 95,
    E: 101,
    rosca: "Rp 1¼",
    r: 21,
    I: 4.0,
    kg: 25,
  },
  "SP 5A-8": {
    kw: 0.75,
    C: 368,
    B: 398,
    A: 766,
    D: 95,
    E: 101,
    rosca: "Rp 1½",
    r: 24,
    I: 1.84,
    kg: 19,
  },
  "SP 5A-17": {
    kw: 1.5,
    C: 557,
    B: 413,
    A: 970,
    D: 95,
    E: 101,
    rosca: "Rp 1½",
    r: 24,
    I: 4.0,
    kg: 22,
  },
  "SP 5A-25": {
    kw: 2.2,
    C: 725,
    B: 453,
    A: 1178,
    D: 95,
    E: 101,
    rosca: "Rp 1½",
    r: 24,
    I: 6.05,
    kg: 27,
  },
  "SP 5A-33": {
    kw: 3.0,
    C: 893,
    B: 493,
    A: 1386,
    D: 95,
    E: 101,
    rosca: "Rp 1½",
    r: 24,
    I: 7.85,
    kg: 30,
  },
  "SP 17-3": {
    kw: 2.2,
    C: 435,
    B: 453,
    A: 888,
    D: 95,
    E: 131,
    rosca: "Rp 2",
    r: 30,
    I: 6.05,
    kg: 23,
  },
  "SP 17-5": {
    kw: 3.0,
    C: 556,
    B: 493,
    A: 1049,
    D: 95,
    E: 131,
    rosca: "Rp 2",
    r: 30,
    I: 7.85,
    kg: 26,
  },
  "SP 17-7": {
    kw: 4.0,
    C: 677,
    B: 573,
    A: 1250,
    D: 95,
    E: 131,
    rosca: "Rp 2",
    r: 30,
    I: 9.6,
    kg: 33,
  },
  "SP 17-10": {
    kw: 5.5,
    C: 858,
    B: 673,
    A: 1531,
    D: 95,
    E: 131,
    rosca: "Rp 2",
    r: 30,
    I: 13.0,
    kg: 41,
  },
};
/** SP vertical: fundo do motor em y = 0, tubo edutor e cabo até a tampa do poço em hPoco, com curva de saída. */
export function spPoco(m: MB, modelo: string, hPoco = 1800) {
  const s = SP_POCO[modelo] ?? SP_POCO["SP 5A-17"];
  const rm = s.D / 2,
    rp = s.E / 2 - 5;
  // motor (inox) com tampa inferior e flange NEMA 4"
  lathe(
    m,
    [0, 0, 0],
    [0, 1, 0],
    [
      [0, rm * 0.7],
      [8, rm],
      [s.B - 20, rm],
      [s.B, rm * 1.02],
    ],
    INOX,
    40,
  );
  lathe(
    m,
    [0, s.B, 0],
    [0, 1, 0],
    [
      [0, rm * 0.85],
      [14, rm * 0.85],
    ],
    INOX2,
    40,
    false,
    false,
  );
  // sucção com tela (rasgos)
  const yi = s.B + 14;
  lathe(
    m,
    [0, yi, 0],
    [0, 1, 0],
    [
      [0, rp],
      [60, rp],
    ],
    INOX,
    40,
    false,
    false,
  );
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const F = at(
      m,
      [0, yi, 0],
      [Math.cos(a), 0, Math.sin(a)],
      [0, 1, 0],
      [-Math.sin(a), 0, Math.cos(a)],
    );
    F.box([rp - 0.5, 10, -3], [rp + 0.6, 50, 3], ESC);
  }
  // estágios (anéis) e cabeçote com válvula de retenção e rosca
  const ys = yi + 60,
    yt = s.B + s.C - 40;
  lathe(
    m,
    [0, ys, 0],
    [0, 1, 0],
    [
      [0, rp * 0.96],
      [yt - ys, rp * 0.96],
    ],
    INOX,
    40,
    false,
    false,
  );
  const nEst = Math.max(2, Math.round((yt - ys) / 42));
  for (let k = 1; k < nEst; k++)
    lathe(
      m,
      [0, ys + ((yt - ys) * k) / nEst, 0],
      [0, 1, 0],
      [
        [0, rp],
        [4, rp],
      ],
      INOX2,
      40,
      false,
      false,
    );
  lathe(
    m,
    [0, yt, 0],
    [0, 1, 0],
    [
      [0, rp],
      [24, rp],
      [40, s.r * 1.4],
    ],
    INOX,
    40,
    false,
    false,
  );
  hexCh(m, [0, s.B + s.C - 4, 0], [0, s.B + s.C + 14, 0], s.r * 1.45, INOX2);
  // guarda-cabo ao longo da bomba
  m.box([-12, yi, rp - 1], [12, yt + 20, s.E / 2], INOX2);
  // tubo edutor + cabo com abraçadeiras
  const y0 = s.B + s.C + 14;
  tube(m, [0, y0, 0], [0, hPoco - 60, 0], s.r, INOX, s.r, 28, false);
  tube(m, [0, s.B - 20, rm + 3], [0, hPoco - 40, s.r + 8], 6, ESC, 6, 10);
  for (let y = y0 + 300; y < hPoco - 100; y += 600)
    lathe(
      m,
      [0, y, 0],
      [0, 1, 0],
      [
        [0, s.r + 14],
        [16, s.r + 14],
      ],
      ESC,
      24,
      false,
      false,
    );
  // tampa sanitária do poço (Ø 6" / 8") e curva de saída com registro
  const Rt = s.E > 110 ? 110 : 90;
  lathe(
    m,
    [0, hPoco - 60, 0],
    [0, 1, 0],
    [
      [0, Rt],
      [40, Rt],
      [40, Rt * 1.18],
      [60, Rt * 1.18],
      [70, s.r * 1.4],
    ],
    [90, 96, 104],
    48,
  );
  const yc = hPoco + 40;
  tube(m, [0, hPoco + 10, 0], [0, yc, 0], s.r, INOX, s.r, 24, false);
  curva(m, [0, yc + s.r * 2.6, 0], [0, 1, 0], [1, 0, 0], s.r * 1.75);
  tube(
    m,
    [s.r * 2.6, yc + s.r * 2.6, 0],
    [s.r * 2.6 + 260, yc + s.r * 2.6, 0],
    s.r,
    INOX,
    s.r,
    24,
    false,
  );
  regEsfera(m, [s.r * 2.6 + 140, yc + s.r * 2.6, 0], [1, 0, 0], s.r, [0, 1, 0]);
  lathe(
    m,
    [Rt * 0.6, hPoco + 10, 0],
    [0, 1, 0],
    [
      [0, 12],
      [50, 12],
    ],
    ESC,
    16,
  );
}

// ======================= Estações elevatórias compactas (tanque de recalque) =======================
const TANQUE: C = [150, 156, 166];
const TANQUE2: C = [128, 134, 144];
/** Sulzer ABS Sanimat 4002 (TDS 08.2024): A/A1 comprimento total, C, D, E por bomba. Tanque 348 L, 1020 × 750 × 720. */
export const SANIMAT: Record<
  string,
  {
    A: number;
    A1: number;
    B: number;
    C: number;
    D: number;
    E: number;
    kw: number;
    I: number;
    kg: number;
  }
> = {
  "XFP 80C": {
    A: 2015,
    A1: 1825,
    B: 169.5,
    C: 766,
    D: 240,
    E: 778,
    kw: 2.2,
    I: 4.6,
    kg: 231,
  },
  "XFP 100E": {
    A: 2185,
    A1: 1995,
    B: 226.5,
    C: 950,
    D: 280,
    E: 848,
    kw: 6.0,
    I: 13.6,
    kg: 387,
  },
};
/** Sanimat 4002: duas XFP instaladas a seco (horizontais) ligadas ao tanque PE; recalque com retenção, gaveta e junção. */
export function sanimat(m: MB, modelo: string) {
  const s = SANIMAT[modelo] ?? SANIMAT["XFP 80C"];
  const d = XFP_WW[modelo] ?? XFP_WW["XFP 80C"];
  const Lt = 1020,
    Wt = 750,
    Ht = 720;
  const Xt = s.A - Lt;
  // tanque PE com nervuras, tampa de inspeção, ventilação DN70 e entradas
  prisma(
    m,
    [Xt + Lt / 2, 0, 0],
    [1, 0, 0],
    [0, 0, -1],
    Lt,
    Wt,
    Ht - 40,
    300,
    TANQUE,
  );
  for (const y of [180, 360, 540])
    prisma(
      m,
      [Xt + Lt / 2, y, 0],
      [1, 0, 0],
      [0, 0, -1],
      Lt + 12,
      Wt + 12,
      24,
      306,
      TANQUE2,
    );
  prisma(
    m,
    [Xt + Lt / 2, Ht - 40, 0],
    [1, 0, 0],
    [0, 0, -1],
    Lt - 60,
    Wt - 60,
    40,
    270,
    TANQUE,
  );
  const xi = Xt + Lt * 0.55;
  lathe(
    m,
    [xi, Ht, 0],
    [0, 1, 0],
    [
      [0, 170],
      [30, 170],
      [40, 150],
      [120, 150],
    ],
    TANQUE2,
    48,
  );
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    hexCh(
      m,
      [xi + Math.cos(a) * 160, Ht + 30, Math.sin(a) * 160],
      [xi + Math.cos(a) * 160, Ht + 38, Math.sin(a) * 160],
      7,
      INOX2,
    );
  }
  lathe(
    m,
    [Xt + Lt - 140, Ht, -200],
    [0, 1, 0],
    [
      [0, 40],
      [140, 38],
    ],
    TANQUE2,
    24,
  );
  lathe(
    m,
    [Xt + Lt - 4, 450, 0],
    [1, 0, 0],
    [
      [0, 88],
      [80, 80],
    ],
    TANQUE2,
    32,
  );
  lathe(
    m,
    [Xt + Lt - 4, 250, 230],
    [1, 0, 0],
    [
      [0, 62],
      [80, 56],
    ],
    TANQUE2,
    32,
  );
  // bombas a seco: eixo horizontal a D do piso, sucção voltada para o tanque (+X)
  const xo = d.H + 20;
  const bocal = d.R * 0.9;
  const yF = s.D + bocal;
  const dn = d.dn;
  const yH = yF + retencaoLen(dn) + (GAV[dn] ?? 180) + 140;
  for (const sz of [-1, 1]) {
    const z = sz * 230;
    const F = at(m, [xo, s.D, z], [0, -1, 0], [-1, 0, 0], [0, 0, -1]);
    xfpBomba(F, d, bocal, false);
    // suporte da bomba
    m.box(
      [xo - d.H * 0.75, 0, z - 80],
      [xo - d.H * 0.75 + 60, s.D - d.R * 0.6, z + 80],
      XFP2,
    );
    m.box(
      [xo - d.hPe - 40, 0, z - 90],
      [xo - d.hPe + 40, s.D - d.R * 0.9, z + 90],
      XFP2,
    );
    // sucção: gaveta DN100 + carretel até o tanque
    const xs = xo - d.hIn + 10;
    const gs = GAV[100];
    gaveta(at(m, [xs + gs / 2, s.D, z], [1, 0, 0], [0, 0, -1], [0, 1, 0]), 100);
    tuboF(m, [xs + gs, s.D, z], [Xt + 30, s.D, z], 100, true, false);
    lathe(
      m,
      [Xt + 30, s.D, z],
      [1, 0, 0],
      [
        [0, 70],
        [40, 76],
      ],
      TANQUE2,
      32,
    );
    // recalque: retenção + gaveta verticais, curva para o centro
    const xd = xo - d.hPe;
    const Lr = retencaoF(m, [xd, yF, z], [0, 1, 0], dn, XFP2);
    const g = GAV[dn] ?? 180;
    gaveta(
      at(m, [xd, yF + Lr + g / 2, z], [0, 1, 0], [0, 0, -1], [-1, 0, 0]),
      dn,
    );
    tuboF(m, [xd, yF + Lr + g, z], [xd, yH - dn * 1.5, z], dn, true, false);
    curva(m, [xd, yH, z], [0, 1, 0], [0, 0, -sz], dn);
    tube(
      m,
      [xd, yH, z - sz * dn * 1.5],
      [xd, yH, -sz * dn * 0.75],
      dn * 0.57,
      [96, 99, 106],
      dn * 0.57,
      32,
      false,
    );
  }
  const xd = xo - d.hPe;
  te(m, [xd, yH, 0], [0, 0, 1], [0, 1, 0], dn);
  tuboF(
    m,
    [xd, yH + dn * 0.66 + dn * 0.4, 0],
    [xd, yH + 420, 0],
    dn,
    false,
    true,
  );
  // quadro de comando na parede atrás do tanque
  quadro(
    m,
    [Xt + Lt / 2, 1100, -Wt / 2 - 120],
    [1, 0, 0],
    400,
    500,
    180,
    PAINEL,
    PAINEL2,
  );
}
const retencaoLen = (dn: number) => dn * 2.4 + 60;

/** Wilo DrainLift M2/8 (manual): 810 × 505 × 780 (L × A × P), 115 L, recalque DN80, entradas a 180/250 mm, ventilação DN70. */
export function drainLiftM2(m: MB) {
  const L = 810,
    P = 780,
    H = 505;
  const ht = 400;
  const CINZA: C = [196, 200, 204];
  // tanque PE (perfil escalonado) com pés
  prisma(m, [0, 0, 0], [1, 0, 0], [0, 0, -1], L, P, ht, 120, CINZA);
  prisma(
    m,
    [0, ht, -P * 0.12],
    [1, 0, 0],
    [0, 0, -1],
    L - 80,
    P * 0.6,
    30,
    100,
    CINZA,
  );
  for (const y of [120, 260])
    prisma(
      m,
      [0, y, 0],
      [1, 0, 0],
      [0, 0, -1],
      L + 10,
      P + 10,
      16,
      124,
      [176, 180, 186],
    );
  // duas bombas com motor vertical sobre o tanque
  for (const sx of [-1, 1]) {
    const x = sx * 190,
      z = P * 0.12;
    lathe(
      m,
      [x, ht, z],
      [0, 1, 0],
      [
        [0, 95],
        [14, 95],
        [20, 80],
      ],
      [70, 74, 80],
      40,
    );
    motorTEFC(
      m,
      [x, ht + 20, z],
      [0, 1, 0],
      [0, 0, 1],
      150,
      H - ht - 20,
      [70, 74, 80],
      { olhal: false, caixa: false, tampa: WILO },
    );
    // tubo de recalque de cada bomba até a junção
    tube(
      m,
      [x * 0.55, ht + 15, z - 60],
      [x * 0.55, ht + 70, -P * 0.3],
      26,
      [210, 214, 218],
      26,
      24,
      false,
    );
  }
  // junção e flange de recalque DN80 (para trás)
  lathe(
    m,
    [-150, ht + 70, -P * 0.3],
    [1, 0, 0],
    [
      [0, 40],
      [300, 40],
    ],
    [210, 214, 218],
    32,
  );
  tuboF(m, [0, ht + 70, -P * 0.3], [0, ht + 70, -P / 2 - 60], 80, false, true);
  // entradas DN150 (lateral) e DN100, ventilação DN70, conexão da bomba manual DN40
  lathe(
    m,
    [L / 2 - 2, 250, -P * 0.15],
    [1, 0, 0],
    [
      [0, 85],
      [60, 80],
    ],
    [176, 180, 186],
    32,
  );
  lathe(
    m,
    [-L / 2 + 2, 180, -P * 0.15],
    [-1, 0, 0],
    [
      [0, 60],
      [60, 56],
    ],
    [176, 180, 186],
    32,
  );
  lathe(
    m,
    [L * 0.3, ht + 30, -P * 0.35],
    [0, 1, 0],
    [
      [0, 40],
      [90, 38],
    ],
    [176, 180, 186],
    24,
  );
  lathe(
    m,
    [-L * 0.3, ht + 30, -P * 0.35],
    [0, 1, 0],
    [
      [0, 26],
      [50, 24],
    ],
    [176, 180, 186],
    20,
  );
  // quadro de comando (fornecido com o conjunto), fixado na parede atrás
  quadro(m, [0, 900, -P / 2 - 160], [1, 0, 0], 300, 380, 140, PAINEL, PAINEL2);
}
