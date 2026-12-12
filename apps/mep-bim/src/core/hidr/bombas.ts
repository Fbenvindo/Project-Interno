// Bombas hidráulicas prediais (mm; X ao longo da bomba/base, Y para cima, Z profundidade):
// recalque (monobloco Schneider BC-92 S, multiestágio vertical Grundfos CR, KSB Megabloc
// com medidas principais EN 733), pressurização (conjuntos booster), esgoto/drenagem
// (submersível Sulzer ABS XFP em pé de acoplamento com trilhos), incêndio (principal + jockey)
// e recirculação (circulador Grundfos ALPHA2). Medidas das tabelas dos catálogos dos fabricantes.
import {
  add,
  at,
  disc,
  flange,
  hexCh,
  lathe,
  mul,
  tube,
  type C,
  type MB,
  type V,
} from "./geo";
import { curva, tuboF } from "./redutoras";

// ---- Cores
const AZUL_SCH: C = [24, 70, 150]; // Schneider
const CINZA_GF: C = [150, 156, 162]; // Grundfos (inox/ferro)
const VERM_GF: C = [196, 32, 40]; // motor Grundfos (topo)
const MOTOR: C = [70, 76, 86];
const MOTOR2: C = [52, 56, 64];
const KSB: C = [26, 92, 160];
const XFP: C = [78, 84, 92];
const XFP2: C = [58, 62, 70];
const INOX: C = [196, 200, 206];
const BASE: C = [60, 64, 70];
const VERM: C = [176, 28, 30];
const PAINEL: C = [226, 228, 230];
const VASO: C = [36, 96, 190];
const ESC: C = [36, 38, 42];

/** Motor elétrico fechado com aletas e tampa do ventilador, ao longo de dir a partir de o. */
function motorAletado(
  m: MB,
  o: V,
  dir: V,
  D: number,
  L: number,
  col = MOTOR,
  caixa = true,
) {
  const r = D / 2;
  lathe(
    m,
    o,
    dir,
    [
      [0, r * 0.82],
      [L * 0.04, r * 0.95],
      [L * 0.75, r * 0.95],
      [L * 0.78, r * 0.9],
      [L, r * 0.88],
    ],
    col,
    40,
  );
  // aletas (8 faixas)
  const n = 12;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const [u, v] =
      Math.abs(dir[1]) > 0.9
        ? [[1, 0, 0] as V, [0, 0, 1] as V]
        : Math.abs(dir[0]) > 0.9
          ? [[0, 1, 0] as V, [0, 0, 1] as V]
          : [[1, 0, 0] as V, [0, 1, 0] as V];
    const off = add(
      mul(u, Math.cos(a) * r * 0.98),
      mul(v, Math.sin(a) * r * 0.98),
    );
    tube(
      m,
      add(o, add(off, mul(dir, L * 0.08))),
      add(o, add(off, mul(dir, L * 0.72))),
      r * 0.05,
      MOTOR2,
      r * 0.05,
      6,
      true,
    );
  }
  if (caixa) {
    // caixa de ligação sobre o motor (perpendicular ao eixo)
    const up: V = Math.abs(dir[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    const s = Math.max(60, D * 0.32);
    const c = add(o, add(mul(dir, L * 0.35), mul(up, r * 0.9)));
    const lo = c.map((x, k) => x - (up[k] ? 0 : s / 2)) as V;
    const hi = c.map((x, k) => x + (up[k] ? s * 0.55 : s / 2)) as V;
    m.box(lo, hi, col);
  }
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
  const xv = 0; // face da sucção
  // caracol (voluta) Ø ~ 2×(123−?) — corpo de Ø 170 com espessura 76
  const vol = at(m, [xv + 50, hE, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);
  lathe(
    vol,
    [0, 0, 0],
    [0, 0, 1],
    [
      [-38, 0],
      [-38, 82],
      [-30, 88],
      [30, 88],
      [38, 82],
      [38, 0],
    ],
    AZUL_SCH,
    48,
    false,
    false,
  );
  // bocal de sucção 1½"
  lathe(
    m,
    [xv - 30, hE, 0],
    [1, 0, 0],
    [
      [0, 26],
      [22, 26],
      [22, 32],
      [40, 32],
      [52, 30],
    ],
    AZUL_SCH,
    32,
  );
  hexCh(m, [xv - 30, hE, 0], [xv - 12, hE, 0], 30, AZUL_SCH);
  // bocal de recalque 1" (tangente, para cima)
  lathe(
    m,
    [xv + 50, hE + 60, 40],
    [0, 1, 0],
    [
      [0, 26],
      [62, 22],
      [70, 24],
      [84, 24],
    ],
    AZUL_SCH,
    32,
  );
  hexCh(m, [xv + 50, hE + 130, 40], [xv + 50, hE + 148, 40], 24, AZUL_SCH);
  // lanterna + motor
  lathe(
    m,
    [xv + 88, hE, 0],
    [1, 0, 0],
    [
      [0, 70],
      [20, 62],
      [38, 62],
    ],
    AZUL_SCH,
    40,
  );
  motorAletado(m, [xv + 126, hE, 0], [1, 0, 0], 132, A - 126, AZUL_SCH);
  // pés (B = 76 entre furos na largura, base 124 × 100)
  m.box([xv + 30, 0, -62], [xv + 70, hE - 70, 62], AZUL_SCH);
  m.box([xv + 150, 0, -62], [xv + 200, hE - 60, 62], AZUL_SCH);
  m.box([xv + 20, 0, -66], [xv + 210, 10, 66], AZUL_SCH);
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
  // base
  m.box([-bl / 2, 0, -bw / 2], [bl / 2, 18, bw / 2], CINZA_GF);
  // câmara de bocais (corpo inferior)
  lathe(
    m,
    [0, 18, 0],
    [0, 1, 0],
    [
      [0, rc * 1.25],
      [s.hb * 1.7, rc * 1.25],
      [s.hb * 1.9, rc * 1.05],
    ],
    CINZA_GF,
    40,
  );
  for (const sg of [-1, 1]) {
    const x0 = (sg * s.A) / 2;
    lathe(
      m,
      [0, s.hb, 0],
      [sg, 0, 0],
      [
        [rc, s.dn * 0.62],
        [Math.abs(x0) - 18, s.dn * 0.62],
      ],
      CINZA_GF,
      32,
      false,
      false,
    );
    if (s.rosca && s.dn <= 50)
      lathe(
        m,
        [x0 - sg * 30, s.hb, 0],
        [sg, 0, 0],
        [
          [0, s.dn * 0.85],
          [30, s.dn * 0.85],
        ],
        CINZA_GF,
        6,
      );
    else
      flange(
        m,
        x0,
        sg,
        s.dn * 2.6 + 30,
        18,
        s.dn,
        s.dn >= 65 ? 8 : 4,
        CINZA_GF,
      );
  }
  // camisa (estágios) com tirantes
  const yTop = md.B1 - 60;
  lathe(
    m,
    [0, s.hb * 1.9 + 18, 0],
    [0, 1, 0],
    [
      [0, rc],
      [yTop - s.hb * 1.9 - 18, rc],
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
      [Math.cos(a) * rc * 1.18, s.hb * 1.9, Math.sin(a) * rc * 1.18],
      [Math.cos(a) * rc * 1.18, yTop + 30, Math.sin(a) * rc * 1.18],
      6,
      INOX,
      6,
      8,
    );
  }
  // cabeçote + lanterna do motor
  lathe(
    m,
    [0, yTop, 0],
    [0, 1, 0],
    [
      [0, rc * 1.2],
      [30, rc * 1.2],
      [36, rc * 0.9],
      [60, md.D1 * 0.42],
      [60, md.D1 * 0.5],
    ],
    CINZA_GF,
    40,
  );
  // motor
  motorAletado(m, [0, md.B1, 0], [0, 1, 0], md.D1, md.H - md.B1 - 20, MOTOR);
  lathe(
    m,
    [0, md.H - 22, 0],
    [0, 1, 0],
    [
      [0, md.D1 * 0.4],
      [22, md.D1 * 0.3],
    ],
    VERM_GF,
    32,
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
/** Megabloc: sucção axial (−X), recalque radial para cima; motor IEC em +X; pés sob voluta e motor. */
export function megabloc(m: MB, tam: string, kw: number, col: C = KSB) {
  const t = MEGABLOC[tam] ?? MEGABLOC["50-200"];
  const [, , Dm, Lm] = iec(kw);
  const hE = Math.max(t.h1, Dm / 2 + 40); // eixo
  const xs = 0; // face do flange de sucção
  const xv = t.a; // eixo do recalque
  const R = t.Dv / 2;
  // voluta (caracol): disco + espiral para o recalque
  const vz = at(m, [xv, hE, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);
  lathe(
    vz,
    [0, 0, 0],
    [0, 0, 1],
    [
      [-48, 0],
      [-48, R * 0.86],
      [-36, R * 0.95],
      [36, R * 0.95],
      [48, R * 0.86],
      [48, 0],
    ],
    col,
    56,
    false,
    false,
  );
  // bocal de sucção axial
  lathe(
    m,
    [xs, hE, 0],
    [1, 0, 0],
    [
      [0, t.dns * 0.6],
      [xv - 48 - xs, t.dns * 0.66],
    ],
    col,
    40,
    false,
    false,
  );
  flange(m, xs, -1, t.dns * 2.2 + 50, 20, t.dns, t.dns >= 80 ? 8 : 4, col);
  // bocal de recalque (tangente, sobe a h2)
  lathe(
    m,
    [xv, hE + R * 0.5, 0],
    [0, 1, 0],
    [
      [0, t.dnd * 0.9],
      [t.h2 - R * 0.5 - 20, t.dnd * 0.62],
    ],
    col,
    40,
    false,
    false,
  );
  const fr = at(m, [xv, hE + t.h2, 0], [0, 1, 0], [1, 0, 0], [0, 0, -1]);
  flange(fr, 0, 1, t.dnd * 2.2 + 50, 20, t.dnd, t.dnd >= 65 ? 8 : 4, col);
  // lanterna + motor
  lathe(
    m,
    [xv + 48, hE, 0],
    [1, 0, 0],
    [
      [0, R * 0.6],
      [40, Dm * 0.42],
      [80, Dm * 0.42],
    ],
    col,
    40,
  );
  motorAletado(m, [xv + 128, hE, 0], [1, 0, 0], Dm, Lm, MOTOR);
  // pés
  m.box([xv - 60, 0, -R * 0.55], [xv + 40, hE - R * 0.8, R * 0.55], col);
  m.box(
    [xv + 128 + Lm * 0.2, 0, -Dm * 0.45],
    [xv + 128 + Lm * 0.55, hE - Dm * 0.4, Dm * 0.45],
    MOTOR,
  );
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
/** XFP no pé de acoplamento: pé na origem (X = 0), bomba em +X, trilhos 2" até hTrilho, recalque sobe até hTubo. */
export function xfpPoco(m: MB, modelo: string, hTrilho = 1800, hTubo = 1800) {
  const d = XFP_WW[modelo] ?? XFP_WW["XFP 80C"];
  const [pl, pw] = d.pe;
  // pé de acoplamento (fixado no fundo): bloco + curva 90° até o flange superior
  m.box([-pl / 2, 0, -pw / 2], [pl / 2, 22, pw / 2], XFP2);
  lathe(
    m,
    [0, 22, 0],
    [0, 1, 0],
    [
      [0, d.dn * 0.75],
      [d.hPe - 22 + d.dn * 0.4, d.dn * 0.72],
    ],
    XFP,
    40,
  );
  curva(m, [0, d.hPe, 0], [0, 1, 0], [1, 0, 0], d.dn);
  // flange vertical de acoplamento (face para +X)
  flange(m, d.trilho - 10, 1, d.dn * 2.2 + 60, 22, d.dn, 8, XFP2);
  // recalque para cima desde o topo do pé
  tuboF(m, [0, d.topPe, 0], [0, hTubo, 0], d.dn, true, false);
  // trilhos-guia 2" (Ø 60,3) dos dois lados do flange
  for (const sg of [-1, 1])
    tube(
      m,
      [d.trilho - 30, d.topPe, (sg * 52) / 2 + sg * 30],
      [d.trilho - 30, hTrilho, (sg * 52) / 2 + sg * 30],
      30.15,
      INOX,
      30.15,
      16,
    );
  // suporte superior dos trilhos
  m.box(
    [d.trilho - 70, hTrilho - 10, -100],
    [d.trilho + 10, hTrilho + 10, 100],
    INOX,
  );
  // bomba: garra deslizante + voluta + motor
  const xb = d.trilho + d.bomba;
  m.box([d.trilho, d.hPe - 60, -70], [d.trilho + 60, d.hPe + 80, 70], XFP2);
  tube(
    m,
    [d.trilho + 40, d.hPe, 0],
    [xb - d.R * 0.6, d.hPe, 0],
    d.dn * 0.6,
    XFP,
  );
  lathe(
    m,
    [xb, d.hIn, 0],
    [0, 1, 0],
    [
      [-d.hIn + 8, d.R * 0.45],
      [0, d.R * 0.7],
      [d.R * 0.35, d.R],
      [d.R * 0.9, d.R * 0.95],
      [d.R * 1.1, d.R * 0.7],
    ],
    XFP,
    48,
  );
  const y0 = d.hIn + d.R * 1.1;
  lathe(
    m,
    [xb, y0, 0],
    [0, 1, 0],
    [
      [0, d.R * 0.62],
      [(d.H - y0) * 0.82, d.R * 0.62],
      [(d.H - y0) * 0.92, d.R * 0.5],
      [d.H - y0 - 40, d.R * 0.3],
    ],
    XFP,
    40,
  );
  // alça de içamento + cabo
  tube(m, [xb - 40, d.H - 40, 0], [xb - 40, d.H + 30, 0], 8, INOX, 8, 10);
  tube(m, [xb + 40, d.H - 40, 0], [xb + 40, d.H + 30, 0], 8, INOX, 8, 10);
  tube(m, [xb - 40, d.H + 30, 0], [xb + 40, d.H + 30, 0], 8, INOX, 8, 10);
  tube(
    m,
    [xb + d.R * 0.4, d.H - 60, 0],
    [xb + d.R * 0.4, hTrilho, d.R * 0.4],
    7,
    ESC,
    7,
    8,
  );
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
/** Bomba horizontal compacta CM (corpo + motor) para o Hydro Multi-B. */
function cm(m: MB, x: number, z: number, hE: number, L: number) {
  lathe(
    m,
    [x, hE, z],
    [0, 0, -1],
    [
      [0, 55],
      [L * 0.38, 58],
      [L * 0.42, 70],
      [L, 64],
    ],
    CINZA_GF,
    32,
  );
  m.box([x - 50, 40, z - L], [x + 50, hE - 40, z], CINZA_GF);
}
/** Helix V compacta (bocais em linha, motor no topo). */
function helix(m: MB, x: number, z: number, hb: number, H: number) {
  lathe(
    m,
    [x, 40, z],
    [0, 1, 0],
    [
      [0, 70],
      [hb + 50, 70],
      [hb + 70, 50],
      [H * 0.58, 50],
      [H * 0.62, 66],
    ],
    INOX,
    32,
  );
  lathe(
    m,
    [x, 40 + H * 0.62, z],
    [0, 1, 0],
    [
      [0, 80],
      [H * 0.36, 80],
      [H * 0.38, 60],
    ],
    [0, 150, 70],
    32,
  );
}
export function booster(m: MB, tipo: BoosterTipo, n: 2 | 3 | 4) {
  const b = BOOSTER[tipo];
  const L = b.L[n];
  const hS = b.coletor[0],
    hD = b.coletor[1];
  // base (perfis)
  m.box([-L / 2, 0, -b.W / 2], [L / 2, 40, -b.W / 2 + 60], BASE);
  m.box([-L / 2, 0, b.W / 2 - 60], [L / 2, 40, b.W / 2], BASE);
  for (let i = 0; i < n; i++)
    m.box(
      [-L / 2 + 80 + i * b.passo - 20, 40, -b.W / 2],
      [-L / 2 + 80 + i * b.passo + 20, 50, b.W / 2],
      BASE,
    );
  const zC = b.W / 2 - 110; // coletores à frente
  const xs = (i: number) => -L / 2 + 100 + i * b.passo;
  // coletores de sucção (baixo) e recalque (alto), com tampões e flanges de saída
  for (const [h, sg] of [
    [hS, -1],
    [hD, 1],
  ] as [number, number][]) {
    tuboF(
      m,
      [-L / 2 - 60, h, zC],
      [xs(n - 1) + 120, h, zC],
      b.dn + 15,
      true,
      false,
    );
    disc(m, [xs(n - 1) + 120, h, zC], [1, 0, 0], (b.dn + 15) * 0.6, INOX);
    void sg;
  }
  for (let i = 0; i < n; i++) {
    const x = xs(i);
    const zp = -40;
    if (tipo === "SiBoost Smart Helix V") {
      helix(m, x, zp, hS - 40, b.H - 40);
      // sucção: gaveta + tubo até a bomba; recalque: retenção + gaveta
      tube(m, [x, hS, zC], [x, hS, zp], b.dn * 0.45, INOX);
      tube(m, [x, hD, zp], [x, hD, zC], b.dn * 0.45, INOX);
    } else {
      cm(m, x, zC - 90, hS + 60, 260);
      tube(m, [x, hS, zC], [x, hS + 60, zC - 90], b.dn * 0.42, INOX);
      tube(m, [x, hS + 120, zC - 120], [x, hD, zC], b.dn * 0.42, INOX);
    }
    // válvulas de gaveta (por bomba) nos ramais
    const zg = (zC + zp) / 2 + 30;
    lathe(
      m,
      [x, hD, zg - 35],
      [0, 0, 1],
      [
        [0, 30],
        [10, 34],
        [60, 34],
        [70, 30],
      ],
      [180, 140, 60],
      24,
    );
    tube(m, [x, hD + 30, zg], [x, hD + 60, zg], 6, INOX, 6, 8);
    m.box(
      [x - 70, hD + 60, zg - 10],
      [x + 10, hD + 68, zg + 10],
      [200, 30, 30],
    );
    // retenção (cilindro curto)
    lathe(
      m,
      [x, hD, (zC + zp) / 2 - 40],
      [0, 0, 1],
      [
        [0, 36],
        [40, 36],
      ],
      [180, 140, 60],
      24,
    );
  }
  // vaso de pressão no coletor de recalque
  const xv = -L / 2 - 60;
  tube(m, [xv, hD, zC], [xv, hD + 120, zC], 14, INOX);
  lathe(
    m,
    [xv, hD + 120, zC],
    [0, 1, 0],
    [
      [0, 40],
      [30, 110],
      [260, 110],
      [290, 40],
    ],
    VASO,
    32,
  );
  // quadro de comando (em pé numa das extremidades)
  const xq = L / 2 - 40;
  m.box(
    [xq - 10, 40, -b.W / 2 + 60],
    [xq + 10, b.H * 0.65, -b.W / 2 + 80],
    BASE,
  );
  m.box(
    [xq - 140, b.H * 0.45, -b.W / 2 + 80],
    [xq + 140, b.H * 0.45 + 380, -b.W / 2 + 280],
    PAINEL,
  );
  m.box(
    [xq - 90, b.H * 0.45 + 220, -b.W / 2 + 280],
    [xq + 90, b.H * 0.45 + 340, -b.W / 2 + 282],
    ESC,
  );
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
  const Lb = t.a + 128 + Lm + 120;
  m.box([-120, 0, -300], [Lb, 60, 300], BASE);
  m.box([-120, 0, 360], [Lb, 60, 760], BASE);
  const g = at(m, [0, 60, 0]);
  megabloc(g, tam, kw, VERM);
  const j = at(m, [Lb * 0.45, 60, 560]);
  crBomba(j, jockey);
  // barrilete de recalque comum: sobe da principal e da jockey e corre ao longo de Z
  const hE = Math.max(t.h1, iec(kw)[2] / 2 + 40) + 60;
  const yR = hE + t.h2 + 320;
  tuboF(m, [t.a, hE + t.h2 + 20, 0], [t.a, yR, 0], t.dnd, true, false);
  curva(m, [t.a, yR, 0], [0, 1, 0], [0, 0, 1], t.dnd);
  const s = CR_SERIE[(CR_MODELOS[jockey] ?? CR_MODELOS["CR 3-23"]).s];
  const xj = Lb * 0.45 + s.A / 2;
  tuboF(m, [t.a, yR, t.dnd * 1.5], [t.a, yR, 900], t.dnd, false, true);
  tube(m, [xj, 60 + s.hb, 560], [xj + 80, 60 + s.hb, 560], s.dn * 0.55, INOX);
  tube(m, [xj + 80, 60 + s.hb, 560], [xj + 80, yR, 560], s.dn * 0.55, INOX);
  tube(m, [xj + 80, yR, 560], [t.a, yR, 560], s.dn * 0.55, INOX);
  // painel de comando de incêndio
  m.box([-120, 0, -900], [480, 1600, -600], VERM);
  m.box([-80, 900, -600], [440, 1450, -598], PAINEL);
}

// ======================= Grundfos ALPHA2 (circulador) =======================
/** Data sheet ALPHA2: L1 = 130 entre roscas G1 / G 1½, cabeçote 104 de altura. */
export function alpha2(m: MB, rosca = "G 1 1/2") {
  const r = rosca === "G1" ? 16 : 24;
  const G: C = [90, 94, 100];
  // corpo em linha (L1 = 130), roscas nas pontas
  lathe(
    m,
    [-65, 0, 0],
    [1, 0, 0],
    [
      [0, r],
      [16, r],
      [16, 30],
      [114, 30],
      [114, r],
      [130, r],
    ],
    G,
    32,
  );
  hexCh(m, [-65, 0, 0], [-52, 0, 0], r * 1.3, G);
  hexCh(m, [52, 0, 0], [65, 0, 0], r * 1.3, G);
  // carcaça da bomba (abaixo/centro: H1 = 36) e cabeçote do motor com eixo horizontal (B1 + B2 = 108)
  lathe(
    m,
    [0, 20, -44],
    [0, 0, 1],
    [
      [0, 52],
      [40, 56],
    ],
    G,
    40,
  );
  lathe(
    m,
    [0, 20, -4],
    [0, 0, 1],
    [
      [0, 70],
      [52, 70],
      [58, 64],
    ],
    VERM_GF,
    48,
  );
  disc(m, [0, 20, 54.2], [0, 0, 1], 44, ESC, 40);
  m.box([-18, 88, 0], [18, 104, 40], ESC);
}
