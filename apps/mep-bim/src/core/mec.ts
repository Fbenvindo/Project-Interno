// Caixas de medição MEC (padrão Enel, CT-71, desenhos 68 a 72) para barramento blindado com
// medição eletrônica, e cofre de derivação (desenhos 75 e 81). Modelos 3D paramétricos:
// quantidade de medidores e fases de cada um, portas fechadas ou abertas.
// Referencial do componente: x largura, y altura, z para fora da parede (mm, centrado).
import { MeshBuilder } from "./boxModels";
import type { ComponentMesh } from "./library";

type RGB = [number, number, number];
type V = [number, number, number];
export type Fases = 1 | 2 | 3;

const hx = (h: string): RGB =>
  [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16)) as RGB;
const K = {
  body: hx("#d6d9d5"),
  inner: hx("#b9bdbb"),
  back: hx("#8a8f93"),
  seam: hx("#7d827d"),
  slot: hx("#2b2f33"),
  zinc: hx("#9aa0a6"),
  black: hx("#1f2226"),
  white: hx("#f7f7f5"),
  red: hx("#c0392b"),
  orange: hx("#c98a2e"),
  blue: hx("#2e4fa3"),
  mold: hx("#4a4e53"),
  plate: hx("#6b5a4a"),
  plateEdge: hx("#5a4c40"),
  blank: hx("#9a8a7a"),
  meter: hx("#5d6165"),
  meterBase: hx("#4b4f53"),
  lcd: hx("#8fdc5a"),
  rail: hx("#3d4247"),
  yellow: hx("#f2c230"),
  comm: hx("#c4c8c6"),
  tag: hx("#e8731a"),
  copper: hx("#b87333"),
  cofre: hx("#c9cdc8"),
  cofreDoor: hx("#b4b8b3"),
};

/** Profundidade das caixas MEC e altura do compartimento do CDPI (mm). */
export const MEC_DEPTH = 250;
const CD = 440;

export type MecModelo = "II" | "IV" | "VI" | "IX" | "XII";
export interface MecSpec {
  W: number;
  H: number;
  cols: number;
  rows: number;
  doors: 1 | 2;
  /** Corrente máxima da caixa (A). */
  maxA: number;
  /** Altura da base acima do piso (mm), faixa da norma. */
  base: [number, number];
}
export const MEC: Record<MecModelo, MecSpec> = {
  II: {
    W: 500,
    H: 1000,
    cols: 2,
    rows: 1,
    doors: 1,
    maxA: 200,
    base: [600, 800],
  },
  IV: {
    W: 500,
    H: 1400,
    cols: 2,
    rows: 2,
    doors: 2,
    maxA: 300,
    base: [600, 800],
  },
  VI: {
    W: 500,
    H: 1620,
    cols: 2,
    rows: 3,
    doors: 1,
    maxA: 300,
    base: [300, 500],
  },
  IX: {
    W: 750,
    H: 1620,
    cols: 3,
    rows: 3,
    doors: 2,
    maxA: 300,
    base: [300, 500],
  },
  XII: {
    W: 1000,
    H: 1620,
    cols: 4,
    rows: 3,
    doors: 2,
    maxA: 400,
    base: [300, 500],
  },
};
export const MEC_MODELOS = Object.keys(MEC) as MecModelo[];
export const mecCapacity = (m: MecModelo) => MEC[m].cols * MEC[m].rows;
/** Id do componente de cada caixa. */
export const mecComponentId = (m: MecModelo) => `mec-${m.toLowerCase()}`;
export const mecModelOf = (componentId: string): MecModelo | null =>
  MEC_MODELOS.find((m) => mecComponentId(m) === componentId) ?? null;
export const COFRE_ID = "cofre-derivacao";
/** Cofre de derivação (mm): largura, altura, profundidade. */
export const COFRE_SIZE: [number, number, number] = [320, 460, 230];

export const PARAM = {
  mono: "Medidores monofásicos",
  bi: "Medidores bifásicos",
  tri: "Medidores trifásicos",
  portas: "Portas",
  alimentacao: "Alimentação",
  comunicacao: "Comunicação",
  disjuntor: "Disjuntor geral",
} as const;
export const ALIMENTACAO = [
  "Plug-in no barramento",
  "Cofre de derivação",
] as const;
export const PORTAS = ["Fechadas", "Abertas"] as const;
export const LADOS = ["Direita", "Esquerda"] as const;

/** Fases de cada medidor, na ordem de montagem (mono, depois bi, depois tri). */
export function mecUnits(params: Record<string, string | number>): Fases[] {
  const n = (k: string) => Math.max(0, Math.round(Number(params[k]) || 0));
  return [
    ...Array(n(PARAM.mono)).fill(1),
    ...Array(n(PARAM.bi)).fill(2),
    ...Array(n(PARAM.tri)).fill(3),
  ];
}

/** Problemas da caixa (vazio se está de acordo). */
export function mecProblems(
  modelo: MecModelo,
  params: Record<string, string | number>,
): string[] {
  const out: string[] = [];
  const units = mecUnits(params);
  const cap = mecCapacity(modelo);
  if (units.length > cap)
    out.push(
      `MEC ${modelo} comporta até ${cap} medidores (${units.length} informados).`,
    );
  if (!units.length) out.push("Nenhum medidor informado.");
  const a = Number(params[PARAM.disjuntor]) || 0;
  if (a > MEC[modelo].maxA)
    out.push(
      `Disjuntor geral de ${a} A acima do máximo da MEC ${modelo} (${MEC[modelo].maxA} A).`,
    );
  if (a && (a < 63 || a > 400))
    out.push("Disjuntor geral fora da faixa de 63 a 400 A.");
  return out;
}

const B = (m: MeshBuilder, a: V, b: V, c: RGB) =>
  m.box(
    [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
    c,
  );

/** Retângulo frontal: (x0,y0)–(x1,y1) na cota z, espessura t, a partir da origem `o`. */
const F = (
  m: MeshBuilder,
  o: V,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  t: number,
  c: RGB,
) =>
  B(
    m,
    [o[0] + x0, o[1] + y0, o[2] + z],
    [o[0] + x1, o[1] + y1, o[2] + z + t],
    c,
  );

function grille(
  m: MeshBuilder,
  o: V,
  cx: number,
  cy: number,
  z: number,
  n = 6,
) {
  F(m, o, cx - 42, cy - n * 9 - 6, cx + 42, cy + n * 9 + 6, z, 2, K.inner);
  for (const s of [-1, 1])
    for (let k = 0; k < n; k++)
      F(
        m,
        o,
        cx + s * 20 - 16,
        cy - n * 9 + k * 18 + 2,
        cx + s * 20 + 16,
        cy - n * 9 + k * 18 + 10,
        z + 2,
        1,
        K.slot,
      );
}

function warning(m: MeshBuilder, o: V, cx: number, cy: number, z: number) {
  F(m, o, cx - 40, cy - 35, cx + 40, cy + 35, z, 1.5, K.white);
  F(m, o, cx - 40, cy + 20, cx + 40, cy + 35, z + 1.5, 0.5, K.red);
  F(m, o, cx - 14, cy - 20, cx + 14, cy + 10, z + 1.5, 0.5, K.yellow);
}

const cellOf = (k: MecSpec, c: number, r: number) => {
  const top = k.H - CD - 22 - 330; // abaixo do disjuntor geral e da comunicação
  const pitchX = (k.W - 40) / k.cols;
  const pitchY = (top - 30) / k.rows;
  return {
    cx: 20 + pitchX * (c + 0.5),
    cy: top - pitchY * (r + 0.5),
    pw: pitchX - 8,
    ph: pitchY - 10,
  };
};

/** Frente fechada: portinholas do CDPI, porta(s) com venezianas, etiqueta de perigo, lacre e dobradiças. */
function closed(m: MeshBuilder, o: V, k: MecSpec) {
  const { W, H } = k;
  const D = MEC_DEPTH;
  B(m, o, [o[0] + W, o[1] + H, o[2] + D], K.body);
  F(m, o, 6, H - CD - 4, W - 6, H - CD, D, 1.5, K.seam);
  F(m, o, W / 2 - 2, H - CD + 8, W / 2 + 2, H - 8, D, 1.5, K.seam);
  for (const x of [W * 0.25, W * 0.75])
    for (let i = 0; i < 3; i++)
      F(
        m,
        o,
        x - 28,
        H - CD / 2 - 20 + i * 18,
        x + 28,
        H - CD / 2 - 12 + i * 18,
        D,
        1.5,
        K.slot,
      );
  F(
    m,
    o,
    W / 2 - 6,
    H - CD / 2 - 40,
    W / 2 + 6,
    H - CD / 2 + 20,
    D,
    10,
    K.zinc,
  );
  const top = H - CD - 22;
  F(m, o, 8, 8, W - 8, 12, D, 1.5, K.seam);
  F(m, o, 8, top - 4, W - 8, top, D, 1.5, K.seam);
  if (k.doors === 2) F(m, o, W / 2 - 2, 8, W / 2 + 2, top, D, 1.5, K.seam);
  const leaves =
    k.doors === 2
      ? [
          [0, W / 2],
          [W / 2, W],
        ]
      : [[0, W]];
  for (const [a, b] of leaves) {
    const cx = (a + b) / 2;
    warning(m, o, cx, top - 130, D);
    F(m, o, cx + 50, top - 110, cx + 90, top - 80, D, 1, K.white);
    for (let r = 0; r < k.rows; r++) {
      const cy = cellOf(k, 0, r).cy;
      const per = Math.max(1, Math.round((b - a) / 240));
      for (let j = 0; j < per; j++)
        grille(m, o, a + ((b - a) * (j + 0.5)) / per, cy, D);
    }
  }
  const hxp = k.doors === 2 ? W / 2 - 30 : 40;
  F(m, o, hxp - 8, top / 2 - 30, hxp + 8, top / 2 + 30, D, 12, K.zinc);
  F(m, o, hxp + 20, top / 2 - 8, hxp + 36, top / 2 + 8, D, 8, K.black);
  for (const y of [70, top - 220, H - CD + 60, H - 70]) {
    B(
      m,
      [o[0] + W, o[1] + y, o[2] + D - 30],
      [o[0] + W + 10, o[1] + y + 45, o[2] + D],
      K.zinc,
    );
    if (k.doors === 2)
      B(
        m,
        [o[0] - 10, o[1] + y, o[2] + D - 30],
        [o[0], o[1] + y + 45, o[2] + D],
        K.zinc,
      );
  }
}

/** Interior: CDPI com disjuntores DIN centralizados, disjuntor geral, placas de comunicação e medidores internos. */
function open(
  m: MeshBuilder,
  o: V,
  k: MecSpec,
  units: Fases[],
  commSide: 1 | -1,
) {
  const { W, H } = k;
  const D = MEC_DEPTH;
  const P = (a: V, b: V, c: RGB) =>
    B(
      m,
      [o[0] + a[0], o[1] + a[1], o[2] + a[2]],
      [o[0] + b[0], o[1] + b[1], o[2] + b[2]],
      c,
    );
  P([0, 0, 0], [W, H, 3], K.inner);
  P([0, 0, 0], [3, H, D], K.body);
  P([W - 3, 0, 0], [W, H, D], K.body);
  P([0, 0, 0], [W, 3, D], K.body);
  P([0, H - 3, 0], [W, H, D], K.body);
  P([0, H - CD - 22, 0], [W, H - CD, D], K.body);
  for (const [x0, y0, x1, y1] of [
    [0, 0, 22, H],
    [W - 22, 0, W, H],
    [0, 0, W, 22],
    [0, H - 22, W, H],
    [0, H - CD - 22, W, H - CD + 8],
  ])
    P([x0, y0, D - 4], [x1, y1, D], K.body);
  // CDPI: placa de montagem e um disjuntor DIN por unidade (18 mm por polo, 90 mm de altura).
  const yc = H - CD / 2 + 20;
  P([30, yc - 95, 3], [W - 30, yc + 95, 8], K.orange);
  const gap = 9;
  const shown = units.slice(0, Math.floor((W - 80) / 27));
  const total =
    shown.reduce((a, p) => a + p * 18, 0) + gap * Math.max(0, shown.length - 1);
  if (shown.length)
    P(
      [W / 2 - total / 2 - 15, yc - 17, 8],
      [W / 2 + total / 2 + 15, yc + 17, 20],
      K.zinc,
    );
  let x = W / 2 - total / 2;
  for (const ph of shown) {
    const w = ph * 18;
    P([x, yc - 45, 20], [x + w, yc + 45, 75], K.white);
    P([x + 1, yc - 22, 75], [x + w - 1, yc + 22, 85], K.white);
    P([x + 2, yc + 26, 75], [x + w - 2, yc + 40, 76], K.blue);
    P([x + 3, yc - 6, 85], [x + w - 3, yc + 6, 98], K.black);
    for (let i = 0; i < ph; i++)
      for (const yy of [yc - 40, yc + 32])
        P([x + i * 18 + 5, yy, 75], [x + i * 18 + 13, yy + 8, 76], K.back);
    x += w + gap;
  }
  P([40, yc - 85, 8], [W - 40, yc - 72, 14], K.copper);
  // Compartimento dos medidores: fundo, trilhos.
  const top = H - CD - 22;
  P([22, 22, 3], [W - 22, top, 6], K.back);
  for (let c = 0; c <= k.cols; c++) {
    const xx = 20 + ((W - 40) * c) / k.cols;
    P([xx - 12, 22, 6], [xx + 12, top, 40], K.rail);
  }
  // Disjuntor geral (caixa moldada) e placa(s) de comunicação.
  P([W / 2 - 55, top - 300, 6], [W / 2 + 55, top - 40, 110], K.mold);
  for (const y of [top - 70, top - 270])
    for (let i = -1; i <= 1; i++)
      P(
        [W / 2 + i * 32 - 9, y - 9, 110],
        [W / 2 + i * 32 + 9, y + 9, 116],
        K.black,
      );
  P([W / 2 - 10, top - 190, 110], [W / 2 + 10, top - 150, 135], K.tag);
  const comm = (cx: number) => {
    P([cx - 60, top - 280, 6], [cx + 60, top - 60, 70], K.comm);
    for (let r = 0; r < 3; r++)
      for (const s of [-1, 1])
        P(
          [cx + s * 18 - 10, top - 230 + r * 40, 70],
          [cx + s * 18 + 10, top - 210 + r * 40, 72],
          K.black,
        );
  };
  comm(commSide > 0 ? W - 85 : 85);
  if (k.cols >= 3) comm(commSide > 0 ? 85 : W - 85);
  // Medidores nas placas universais; tamanho pelo número de fases; posições vagas com placa cega.
  const SIZE: Record<Fases, V> = {
    1: [112, 160, 70],
    2: [140, 190, 80],
    3: [160, 225, 85],
  };
  let u = 0;
  for (let r = 0; r < k.rows; r++)
    for (let c = 0; c < k.cols; c++) {
      const { cx, cy, pw, ph } = cellOf(k, c, r);
      P(
        [cx - pw / 2, cy - ph / 2, 40],
        [cx + pw / 2, cy + ph / 2, 46],
        K.plate,
      );
      P(
        [cx - pw / 2, cy - ph / 2 - 6, 40],
        [cx + pw / 2, cy - ph / 2, 120],
        K.plateEdge,
      );
      const unit = units[u++];
      if (!unit) {
        P(
          [cx - pw / 2 + 15, cy - ph / 2 + 15, 46],
          [cx + pw / 2 - 15, cy + ph / 2 - 15, 50],
          K.blank,
        );
        continue;
      }
      for (let i = 0; i < 6; i++)
        P(
          [cx - pw / 2 + 8, cy - ph / 2 + 12 + i * 10, 46],
          [cx - pw / 2 + 22, cy - ph / 2 + 16 + i * 10, 47],
          K.slot,
        );
      const [sw, sh, sd] = SIZE[unit];
      const mw = Math.min(sw, pw - 36);
      const mh = Math.min(sh, ph - 20);
      P(
        [cx - mw / 2, cy - mh / 2, 46],
        [cx + mw / 2, cy + mh / 2, 46 + sd],
        K.meter,
      );
      P(
        [cx - mw / 2 + 10, cy + mh / 2 - 50, 46 + sd],
        [cx + mw / 2 - 40, cy + mh / 2 - 20, 48 + sd],
        K.lcd,
      );
      P(
        [cx + mw / 2 - 32, cy + mh / 2 - 46, 46 + sd],
        [cx + mw / 2 - 10, cy + mh / 2 - 24, 49 + sd],
        K.white,
      );
      P(
        [cx - mw / 2 + 10, cy - 8, 46 + sd],
        [cx + mw / 2 - 10, cy + 20, 48 + sd],
        K.white,
      );
      P(
        [cx - mw / 2, cy - mh / 2, 46],
        [cx + mw / 2, cy - mh / 2 + 40, 40 + sd],
        K.meterBase,
      );
      for (let i = 0; i < unit; i++)
        P(
          [cx - mw / 2 + 10 + i * 12, cy - mh / 2 + 48, 46 + sd],
          [cx - mw / 2 + 18 + i * 12, cy - mh / 2 + 56, 48 + sd],
          K.tag,
        );
    }
  // Portas abertas a 90°, com as venezianas no lado interno.
  const leaf = (x0: number, w: number, y0: number, y1: number, sgn: number) => {
    const xs = sgn > 0 ? x0 : x0 - 3;
    P([xs, y0, D], [xs + 3, y1, D + w], K.body);
    for (let r = 0; r < Math.max(1, k.rows); r++) {
      const cy = y0 + ((y1 - y0) * (r + 0.5)) / Math.max(1, k.rows);
      for (const s of [-1, 1])
        for (let i = 0; i < 6; i++)
          P(
            [
              xs + (sgn > 0 ? 3 : -1),
              cy - 54 + i * 18,
              D + w / 2 + s * 20 - 16,
            ],
            [xs + (sgn > 0 ? 4 : 0), cy - 46 + i * 18, D + w / 2 + s * 20 + 16],
            K.slot,
          );
    }
  };
  if (k.doors === 2) {
    leaf(0, W / 2, 10, top, -1);
    leaf(W, W / 2, 10, top, 1);
  } else leaf(W, W, 10, top, 1);
  leaf(0, W / 2, H - CD + 5, H - 10, -1);
  leaf(W, W / 2, H - CD + 5, H - 10, 1);
}

/**
 * Entradas da caixa (mm, no referencial centrado do componente): comunicação (lateral, junto ao
 * disjuntor geral: uma vinda de cima e outra indo para baixo) e alimentador do cofre (lateral
 * inferior, no meio da profundidade).
 */
export function mecPorts(
  modelo: MecModelo,
  commSide: 1 | -1,
  feedSide: 1 | -1 = commSide,
) {
  const k = MEC[modelo];
  const top = k.H - CD - 22;
  const up = top - 80 - k.H / 2;
  return {
    commUp: [(commSide * k.W) / 2, up, 0] as V,
    commDown: [(commSide * k.W) / 2, up - 70, 0] as V,
    feed: [(feedSide * k.W) / 2, 120 - k.H / 2, 0] as V,
  };
}

/** Malha da caixa MEC (centrada): fechada ou aberta, com as buchas das entradas laterais. */
export function mecMesh(
  modelo: MecModelo,
  units: Fases[],
  aberta: boolean,
  commSide: 1 | -1 = 1,
  feed = false,
): ComponentMesh {
  const k = MEC[modelo];
  const m = new MeshBuilder();
  const o: V = [-k.W / 2, -k.H / 2, -MEC_DEPTH / 2];
  if (aberta) open(m, o, k, units, commSide);
  else closed(m, o, k);
  // Buchas nas entradas laterais (comunicação e, com cofre, alimentador).
  const p = mecPorts(modelo, commSide, -commSide as 1 | -1);
  const gland = (q: V, r: number) =>
    B(
      m,
      [q[0] - (q[0] < 0 ? 12 : 0), q[1] - r, q[2] - r],
      [q[0] + (q[0] > 0 ? 12 : 0), q[1] + r, q[2] + r],
      K.black,
    );
  gland(p.commUp, 24);
  gland(p.commDown, 24);
  if (feed) gland(p.feed, 45);
  return m.build();
}

/** Cofre de derivação plug-in (centrado): caixa com porta, manopla do disjuntor, lacre e saída inferior. */
export function cofreMesh(): ComponentMesh {
  const [W, H, Dp] = COFRE_SIZE;
  const m = new MeshBuilder();
  const z0 = -Dp / 2;
  const z1 = Dp / 2;
  const y0 = -H / 2;
  B(m, [-W / 2, y0, z0], [W / 2, y0 + H, z1], K.cofre);
  B(
    m,
    [-W / 2 + 12, y0 + 12, z1],
    [W / 2 - 12, y0 + H - 12, z1 + 2],
    K.cofreDoor,
  );
  B(m, [-30, -40, z1 + 2], [30, 40, z1 + 30], K.black);
  B(m, [-8, 0, z1 + 30], [8, 60, z1 + 46], K.tag);
  warning(m, [0, 0, 0], 0, y0 + H - 80, z1 + 2);
  B(m, [W / 2 - 40, y0 + 60, z1 + 2], [W / 2 - 28, y0 + 110, z1 + 12], K.zinc);
  for (const y of [y0 + 50, y0 + H - 100])
    B(m, [-W / 2 - 8, y, z1 - 30], [-W / 2, y + 45, z1], K.zinc);
  // Bucha da saída, centrada no fundo.
  B(m, [-45, y0 - 14, -45], [45, y0, 45], K.black);
  return m.build();
}

const cache = new Map<string, ComponentMesh>();
export function cachedMecMesh(
  modelo: MecModelo,
  params: Record<string, string | number>,
): ComponentMesh {
  const units = mecUnits(params).slice(0, mecCapacity(modelo));
  const aberta = String(params[PARAM.portas] ?? "") === "Abertas";
  const side: 1 | -1 =
    String(params[PARAM.comunicacao] ?? "") === "Esquerda" ? -1 : 1;
  const feed = String(params[PARAM.alimentacao] ?? "") === "Cofre de derivação";
  const key = `${modelo}|${units.join("")}|${aberta}|${side}|${feed}`;
  let m = cache.get(key);
  if (!m) {
    m = mecMesh(modelo, units, aberta, side, feed);
    cache.set(key, m);
  }
  return m;
}
let cofreCache: ComponentMesh | null = null;
export const cachedCofreMesh = () => (cofreCache ??= cofreMesh());

// ---- Eletrodutos da caixa MEC ------------------------------------------------------------------

type Vec3 = [number, number, number];
interface Placed {
  componentId: string;
  position: Vec3;
  rotation: number;
  params: Record<string, string | number>;
}

/** Ponto local do componente (mm, centrado) na cena (m). */
function toScene(p: Placed, q: V): Vec3 {
  const r: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
  const n: Vec3 = [Math.sin(p.rotation), 0, Math.cos(p.rotation)];
  return [
    p.position[0] + (r[0] * q[0] + n[0] * q[2]) / 1000,
    p.position[1] + q[1] / 1000,
    p.position[2] + (r[2] * q[0] + n[2] * q[2]) / 1000,
  ];
}

export const commSideOf = (params: Record<string, string | number>): 1 | -1 =>
  String(params[PARAM.comunicacao] ?? "") === "Esquerda" ? -1 : 1;

/**
 * Eletrodutos de comunicação (Ø32, CT-71 desenho 75): dois, independentes, ao lado da caixa, entrando
 * pela lateral junto ao disjuntor geral — um vindo do pavimento de cima e outro indo para o de baixo.
 * `floorY`: cota do piso do pavimento; `nextY`: cota do pavimento de cima (m).
 */
export function mecCommRoutes(
  p: Placed,
  floorY: number,
  nextY: number,
): [Vec3[], Vec3[]] | null {
  const modelo = mecModelOf(p.componentId);
  if (!modelo) return null;
  const side = commSideOf(p.params);
  const ports = mecPorts(modelo, side);
  const out = (q: V): V => [q[0] + side * 150, q[1], q[2]];
  const yUp = (nextY - p.position[1]) * 1000;
  const yDown = (floorY - 0.15 - p.position[1]) * 1000;
  const up: Vec3[] = [
    [out(ports.commUp)[0], yUp, 0],
    out(ports.commUp),
    ports.commUp,
  ].map((q) => toScene(p, q as V));
  const down: Vec3[] = [
    [out(ports.commDown)[0], yDown, 0],
    out(ports.commDown),
    ports.commDown,
  ].map((q) => toScene(p, q as V));
  return [up, down];
}

/**
 * Alimentador do cofre de derivação até a caixa (CT-71 desenho 81): sai centralizado no fundo do
 * cofre, desce até a altura da entrada e entra centralizado na lateral inferior da caixa, do lado
 * oposto ao da comunicação.
 */
export function mecFeedRoute(mec: Placed, cofre: Placed): Vec3[] | null {
  const modelo = mecModelOf(mec.componentId);
  if (!modelo || cofre.componentId !== COFRE_ID) return null;
  const side = commSideOf(mec.params);
  const entry: V = mecPorts(modelo, side, -side as 1 | -1).feed;
  const E = toScene(mec, entry);
  const Q = toScene(mec, [entry[0] - side * 150, entry[1], entry[2]]);
  const S = toScene(cofre, [0, -COFRE_SIZE[1] / 2 - 14, 0]);
  if (S[1] - E[1] < 0.15) return null;
  if (S[1] - E[1] <= 0.6) return [S, [S[0], E[1], S[2]], Q, E];
  // Cofre de cima (desenho 81): desce 320 mm, afasta-se do barramento (e do cofre de baixo) até
  // ficar a 340 mm da caixa e desce até a altura da entrada.
  const y1 = S[1] - 0.32;
  const A = toScene(mec, [entry[0] - side * 340, entry[1], entry[2]]);
  return [S, [S[0], y1, S[2]], [A[0], y1, A[2]], A, E];
}

/** Cofre mais próximo da caixa, no mesmo pavimento (diferença de cota até 2,5 m). */
export function nearestCofre<T extends Placed>(
  mec: Placed,
  points: T[],
): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const c of points) {
    if (
      c.componentId !== COFRE_ID ||
      Math.abs(c.position[1] - mec.position[1]) > 2.5
    )
      continue;
    const d = Math.hypot(
      c.position[0] - mec.position[0],
      c.position[2] - mec.position[2],
    );
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}
