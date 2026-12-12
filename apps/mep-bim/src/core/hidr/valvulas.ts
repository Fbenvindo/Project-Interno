// Registros e válvulas de linha: bases Deca (gaveta e pressão, com acabamento), esferas Tupy
// (via geo.esfera) e válvulas de bronze genéricas (retenção, pé, globo, angular, borboleta, redutora,
// filtro Y, ventosa e boia). Eixo do tubo em X; haste para cima (Y) ou para fora da parede (Z) nos
// registros de embutir. Medidas Deca/Tupy pelos catálogos; as demais são representativas.
import {
  AC,
  add,
  arc,
  bar,
  BR,
  BRZ,
  BZ,
  BZ2,
  BZD,
  C,
  castelo,
  corpoLinha,
  CR,
  CR2,
  disc,
  FE,
  hexCh,
  LAT,
  lathe,
  mul,
  NIQ,
  norm,
  porta,
  PR,
  PVC,
  PVCB,
  RUB,
  seta,
  tube,
  V,
  VM,
  VMD,
  volante,
  type MB,
} from "./geo";
export const SOLD: Record<number, { bolsa: number; e: number }> = {
  20: { bolsa: 16, e: 2.5 },
  25: { bolsa: 18.5, e: 2.8 },
  32: { bolsa: 22, e: 3.2 },
  40: { bolsa: 26, e: 3.6 },
  50: { bolsa: 31, e: 4 },
};
/** Bolsa soldável na ponta `p`, abrindo para `dir`. */
export function socket(m: MB, p: V, dir: V, de: number, col: C) {
  const s = SOLD[de];
  const ro = de / 2 + s.e;
  tube(m, p, add(p, mul(dir, s.bolsa + 4)), ro, col);
  tube(
    m,
    add(p, mul(dir, s.bolsa + 3)),
    add(p, mul(dir, s.bolsa + 4.5)),
    ro + 0.6,
    col,
  );
}
export function pipe(m: MB, a: V, b: V, de: number, col = PVCB) {
  tube(m, a, b, de / 2, col);
}
export function regGaveta(
  m: MB,
  k: number,
  lenBody: number,
  dCast: number,
  hTop: number,
  dePipe = 0,
) {
  // eixo do tubo em X, haste em +Z (sai da parede); origem no eixo
  const rb = 20 * k;
  tube(m, [-lenBody / 2, 0, 0], [lenBody / 2, 0, 0], rb, BRZ, rb, 6, true); // corpo sextavado
  for (const s of [-1, 1])
    tube(
      m,
      [s * (lenBody / 2 - 6 * k), 0, 0],
      [(s * lenBody) / 2, 0, 0],
      rb + 2 * k,
      BRZ,
      rb + 2 * k,
      6,
    );
  tube(m, [0, 0, 0], [0, 0, 22 * k], 17 * k, BRZ); // pescoço
  tube(m, [0, 0, 22 * k], [0, 0, 34 * k], dCast / 2, BRZ, dCast / 2, 32); // flange do castelo
  tube(
    m,
    [0, 0, 34 * k],
    [0, 0, 44 * k],
    dCast / 2 - 3,
    RUB,
    dCast / 2 - 3,
    32,
  ); // anel de proteção
  tube(m, [0, 0, 44 * k], [0, 0, 58 * k], 14 * k, BRZ, 14 * k, 6); // porca do castelo
  tube(m, [0, 0, 58 * k], [0, 0, hTop], 5.5 * k, LAT, 5.5 * k, 16); // haste
  tube(m, [0, 0, hTop - 14 * k], [0, 0, hTop], 6.5 * k, LAT, 6.5 * k, 12);
  if (dePipe)
    for (const s of [-1, 1]) {
      const p: V = [(s * lenBody) / 2, 0, 0];
      socket(m, p, [s, 0, 0], dePipe, PVC);
    }
}
export function regPressao(m: MB, k: number) {
  const L = 56 * k,
    rb = 17 * k;
  tube(m, [-L / 2, 0, 0], [L / 2, 0, 0], rb, BRZ, rb, 6);
  tube(m, [0, 0, 0], [0, 0, 26 * k], 15 * k, BRZ, 15 * k, 32);
  tube(m, [0, 0, 26 * k], [0, 0, 40 * k], 21 * k, BRZ, 21 * k, 6);
  tube(m, [0, 0, 40 * k], [0, 0, 70 * k], 12 * k, LAT, 12 * k, 20);
  tube(m, [0, 0, 70 * k], [0, 0, 92 * k], 6 * k, LAT, 6 * k, 16);
}
/** Acabamento (canopla + volante cruzeta) na face acabada z = zf. */
export function acabamento(m: MB, zf: number, kind: "gaveta" | "pressao") {
  tube(m, [0, 0, zf], [0, 0, zf + 6], 38, CR, 36, 40);
  tube(m, [0, 0, zf + 6], [0, 0, zf + 16], 20, CR, 14, 32);
  tube(m, [0, 0, zf + 16], [0, 0, zf + 40], 9, CR, 9, 24);
  if (kind === "gaveta")
    for (const a of [0, Math.PI / 2])
      tube(
        m,
        [-36 * Math.cos(a), -36 * Math.sin(a), zf + 44],
        [36 * Math.cos(a), 36 * Math.sin(a), zf + 44],
        6,
        CR2,
        6,
        16,
      );
  else tube(m, [0, 0, zf + 36], [0, 0, zf + 58], 22, CR, 18, 32);
  tube(m, [0, 0, zf + 40], [0, 0, zf + 50], 10, CR2);
}
/** Parede em corte: bloco abaixo do eixo (alvenaria + reboco) e fundo atrás do tubo. */
export function volanteDeca(m: MB, z: number, R: number) {
  arc(
    m,
    [0, 0, z],
    [1, 0, 0],
    [0, 1, 0],
    R,
    0,
    Math.PI * 2,
    5,
    [200, 40, 40],
    32,
    14,
  );
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3])
    tube(
      m,
      [-R * Math.cos(a), -R * Math.sin(a), z],
      [R * Math.cos(a), R * Math.sin(a), z],
      3.5,
      [200, 40, 40],
      3.5,
      10,
    );
  tube(m, [0, 0, z - 6], [0, 0, z + 6], 9, [200, 40, 40], 9, 16);
}
export function retencaoHorizontal(m: MB) {
  corpoLinha(m, 33.2, 100, 30);
  lathe(
    m,
    [0, 0, 0],
    [0, 1, 0],
    [
      [18, 31],
      [30, 30],
      [34, 27],
    ],
    BZ,
    48,
    false,
    false,
  );
  hexCh(m, [0, 34, 0], [0, 50, 0], 26, BZ2);
  disc(m, [0, 50, 0], [0, 1, 0], 23, BZ2, 6);
  seta(m, -22, 22, 28.5, 12, BZ2);
}
export function retencaoVertical(m: MB) {
  corpoLinha(m, 33.2, 86, 27);
  seta(m, -18, 18, 26, 11, BZ2);
}
export function valvulaPe(m: MB) {
  const d = 48.8,
    R = (d * 1.35) / Math.sqrt(3);
  hexCh(m, [0, 130, 0], [0, 100, 0], R, BZ);
  porta(m, [0, 130, 0], [0, 1, 0], R * 0.9, d / 2, 26, BZ, BZD, R * 0.9);
  lathe(
    m,
    [0, 40, 0],
    [0, 1, 0],
    [
      [0, 42],
      [12, 44],
      [40, 36],
      [60, 32],
    ],
    BZ,
    48,
    true,
    false,
  );
  // crivo: barras verticais + anéis
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    m.box(
      [46 * Math.cos(a) - 2.2, -55, 46 * Math.sin(a) - 2.2],
      [46 * Math.cos(a) + 2.2, 38, 46 * Math.sin(a) + 2.2],
      BZ2,
    );
  }
  lathe(
    m,
    [0, -5, 0],
    [0, 1, 0],
    [
      [0, 48],
      [5, 48],
    ],
    BZ2,
    48,
    true,
    true,
  );
  lathe(
    m,
    [0, -60, 0],
    [0, 1, 0],
    [
      [0, 49],
      [6, 49],
    ],
    BZ,
    48,
    true,
    true,
  );
  lathe(
    m,
    [0, -50, 0],
    [0, 1, 0],
    [
      [0, 38],
      [88, 30],
    ],
    BZD,
    32,
    false,
    false,
  ); // obturador interno
}
export function globo(m: MB) {
  corpoLinha(m, 33.2, 105, 36);
  lathe(
    m,
    [0, 0, 0],
    [0, 1, 0],
    [
      [20, 34],
      [30, 28],
    ],
    BZ,
    48,
    false,
    false,
  );
  castelo(m, 30, 33, 118);
  volante(m, 124, 42);
}
export function registroAngular(m: MB) {
  const d = 26.4,
    R = (d * 1.4) / Math.sqrt(3);
  hexCh(m, [-55, 0, 0], [-35, 0, 0], R, BZ);
  porta(m, [-55, 0, 0], [-1, 0, 0], R * 0.9, d / 2, 18, BZ, BZD, R * 0.9);
  hexCh(m, [0, -55, 0], [0, -35, 0], R, BZ);
  porta(m, [0, -55, 0], [0, -1, 0], R * 0.9, d / 2, 18, BZ, BZD, R * 0.9);
  lathe(
    m,
    [-36, 0, 0],
    [1, 0, 0],
    [
      [0, d * 0.6],
      [20, 25],
      [36, 27],
      [52, 24],
    ],
    BZ,
    48,
    false,
    true,
  );
  lathe(
    m,
    [0, -36, 0],
    [0, 1, 0],
    [
      [0, d * 0.6],
      [22, 24],
    ],
    BZ,
    48,
    false,
    false,
  );
  castelo(m, 18, 26, 95);
  volante(m, 100, 34);
}
export function borboleta(m: MB) {
  const rb = 108;
  lathe(
    m,
    [-26, 0, 0],
    [1, 0, 0],
    [
      [0, rb - 4],
      [3, rb],
      [49, rb],
      [52, rb - 4],
    ],
    VM,
    64,
    false,
    false,
  );
  porta(m, [-26, 0, 0], [-1, 0, 0], rb - 4, 52, 4, VM, [40, 40, 44]);
  porta(m, [26, 0, 0], [1, 0, 0], rb - 4, 52, 4, VM, [40, 40, 44]);
  lathe(
    m,
    [-26.5, 0, 0],
    [1, 0, 0],
    [
      [0, 56],
      [53, 56],
    ],
    [40, 40, 44],
    48,
    false,
    false,
  );
  m.box([-1.5, -50, -50], [1.5, 50, 50], NIQ); // disco (fechado)
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2,
      cy = 112 * Math.sin(a),
      cz = 112 * Math.cos(a);
    m.box([-20, cy - 14, cz - 14], [20, cy + 14, cz + 14], VM);
    disc(m, [20.1, cy, cz], [1, 0, 0], 8, PR, 20);
    disc(m, [-20.1, cy, cz], [-1, 0, 0], 8, PR, 20);
  }
  lathe(
    m,
    [0, rb - 6, 0],
    [0, 1, 0],
    [
      [0, 22],
      [50, 18],
      [62, 18],
    ],
    VM,
    40,
    false,
    false,
  );
  m.box([-38, rb + 56, -38], [38, rb + 66, 38], VM); // flange ISO 5211
  for (const [x, z] of [
    [-28, -28],
    [28, -28],
    [-28, 28],
    [28, 28],
  ])
    tube(m, [x, rb + 66, z], [x, rb + 74, z], 4, AC, 4, 6);
  // setor dentado
  const ys = rb + 70;
  for (let k = 0; k <= 10; k++) {
    const a = Math.PI * (0.05 + 0.09 * k);
    m.box(
      [60 * Math.cos(a) - 3, ys, -60 * Math.sin(a) - 3],
      [60 * Math.cos(a) + 3, ys + 6, -60 * Math.sin(a) + 3],
      AC,
    );
  }
  m.box([-6, ys, -6], [6, ys + 16, 6], AC);
  bar(m, [-20, ys + 14, 0], [230, ys + 14, 0], 26, 8, FE);
  bar(m, [150, ys + 14, 0], [235, ys + 14, 0], 30, 22, VMD);
  bar(m, [60, ys + 4, 0], [130, ys + 4, 0], 10, 6, AC); // gatilho
}
export function redutoraBronze(m: MB) {
  corpoLinha(m, 33.2, 120, 32);
  lathe(
    m,
    [0, 20, 0],
    [0, 1, 0],
    [
      [0, 30],
      [8, 44],
      [14, 46],
      [60, 34],
      [80, 22],
      [86, 14],
    ],
    BZ,
    48,
    false,
    true,
  );
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    m.box(
      [44 * Math.cos(a) - 2, 26, 44 * Math.sin(a) - 2],
      [44 * Math.cos(a) + 2, 36, 44 * Math.sin(a) + 2],
      BZ2,
    );
  }
  hexCh(m, [0, 106, 0], [0, 114, 0], 10, AC);
  tube(m, [0, 114, 0], [0, 128, 0], 6, AC, 6, 24);
  // manômetro na frente
  lathe(
    m,
    [0, 0, 28],
    [0, 0, 1],
    [
      [0, 7],
      [22, 7],
    ],
    BZ,
    24,
    false,
    false,
  );
  hexCh(m, [0, 0, 36], [0, 0, 44], 10, BZ2);
  lathe(
    m,
    [0, 0, 50],
    [0, 0, 1],
    [
      [0, 30],
      [14, 32],
      [16, 30],
    ],
    AC,
    48,
    true,
    false,
  );
  disc(m, [0, 0, 66], [0, 0, 1], 28, BR, 48);
  for (let k = 0; k <= 12; k++) {
    const a = Math.PI * (1.25 - (1.5 * k) / 12);
    m.box(
      [22 * Math.cos(a) - 0.8, 22 * Math.sin(a) - 0.8, 66],
      [22 * Math.cos(a) + 0.8, 22 * Math.sin(a) + 0.8, 66.6],
      PR,
    );
  }
  bar(m, [0, 0, 67], [14, 14, 67], 1.5, 1.5, VM);
  disc(m, [0, 0, 67.5], [0, 0, 1], 2.5, PR, 16);
}
export function filtroYBronze(m: MB) {
  corpoLinha(m, 33.2, 105, 28);
  const dy: V = norm([0.55, -1, 0]);
  lathe(
    m,
    [0, 0, 0],
    dy,
    [
      [10, 24],
      [55, 22],
      [62, 24],
    ],
    BZ,
    48,
    false,
    false,
  );
  hexCh(m, add([0, 0, 0], mul(dy, 62)), add([0, 0, 0], mul(dy, 76)), 26, BZ2);
  hexCh(m, add([0, 0, 0], mul(dy, 76)), add([0, 0, 0], mul(dy, 84)), 9, BZ2);
  disc(m, add([0, 0, 0], mul(dy, 76)), dy, 23, BZ2, 6);
}
export function ventosaBronze(m: MB) {
  const d = 26.4,
    R = (d * 1.4) / Math.sqrt(3);
  hexCh(m, [0, -30, 0], [0, -8, 0], R, BZ);
  porta(m, [0, -30, 0], [0, -1, 0], R * 0.9, d / 2, 18, BZ, BZD, R * 0.9);
  lathe(
    m,
    [0, -8, 0],
    [0, 1, 0],
    [
      [0, 22],
      [10, 34],
      [60, 36],
      [66, 40],
      [74, 40],
    ],
    BZ,
    48,
    false,
    false,
  );
  lathe(
    m,
    [0, 74, 0],
    [0, 1, 0],
    [
      [0, 40],
      [6, 40],
      [10, 30],
      [22, 14],
    ],
    BZ2,
    48,
    false,
    true,
  );
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    hexCh(
      m,
      [36 * Math.cos(a), 74, 36 * Math.sin(a)],
      [36 * Math.cos(a), 82, 36 * Math.sin(a)],
      4,
      AC,
    );
  }
  lathe(
    m,
    [0, 96, 0],
    [1, 0.2, 0],
    [
      [0, 6],
      [18, 5],
    ],
    BZ2,
    20,
    false,
    true,
  );
}
export function torneiraBoia(m: MB) {
  const d = 26.4,
    R = (d * 1.4) / Math.sqrt(3);
  lathe(
    m,
    [-90, 0, 0],
    [1, 0, 0],
    [
      [0, d * 0.48],
      [30, d * 0.48],
    ],
    BZ,
    32,
    true,
    false,
  ); // espiga roscada
  for (let k = 0; k < 8; k++)
    lathe(
      m,
      [-90 + k * 3.6, 0, 0],
      [1, 0, 0],
      [
        [0, d * 0.5],
        [1.6, d * 0.5],
      ],
      BZD,
      32,
      false,
      false,
    );
  hexCh(m, [-58, 0, 0], [-46, 0, 0], R, BZ2);
  hexCh(m, [-40, 0, 0], [-28, 0, 0], R, BZ2); // contraporcas
  lathe(
    m,
    [-28, 0, 0],
    [1, 0, 0],
    [
      [0, 15],
      [26, 17],
      [40, 13],
    ],
    BZ,
    40,
    false,
    true,
  );
  lathe(
    m,
    [10, 0, 0],
    [0, -1, 0],
    [
      [0, 9],
      [26, 7],
    ],
    BZ,
    24,
    false,
    true,
  ); // bico de saída
  m.box([10, 6, -8], [22, 18, 8], BZ2);
  tube(m, [16, 12, -10], [16, 12, 10], 2.5, AC, 2.5, 12); // articulação
  tube(m, [18, 12, 0], [260, 40, 0], 3.5, AC, 3.5, 16);
  lathe(
    m,
    [260, -10, 0],
    [0, 1, 0],
    [
      [0, 6],
      [10, 55],
      [40, 78],
      [52, 79],
      [64, 78],
      [94, 55],
      [104, 8],
    ],
    BR,
    48,
    true,
    true,
  );
  lathe(
    m,
    [260, 40, 0],
    [0, 1, 0],
    [
      [0, 79.5],
      [3, 79.5],
    ],
    [215, 215, 212],
    48,
    false,
    false,
  );
}
