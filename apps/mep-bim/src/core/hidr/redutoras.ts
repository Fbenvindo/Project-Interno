// Válvulas redutoras de pressão (Caleffi 5330/5350/576/578 e Bermad 720) e os conjuntos de
// montagem do catálogo predial Bermad (folha BR Rev.01 jan/23): ramais com gaveta, filtro Y,
// redutora e gaveta, em estação horizontal, vertical ou independente ascendente/descendente.
// Medidas da 720 pela tabela do catálogo; gavetas (DIN 3352 F4), filtros Y (EN 558-1), flanges
// PN16, hidrômetros e o circuito de comando são aproximados.
import {
  AC,
  ACO,
  ACO2,
  add,
  at,
  B720,
  BR,
  bar,
  BZ,
  BZ2,
  BZD,
  VM,
  CU,
  DF,
  disc,
  EPX,
  EPX2,
  esfera,
  flange,
  GAV,
  GR,
  GR2,
  hexCh,
  HID,
  INOXp,
  LAT,
  lathe,
  linha,
  manometro,
  mul,
  NIQ,
  NIQ2,
  NIQD,
  norm,
  OUROY,
  porca,
  porta,
  PTO,
  sub,
  tube,
  V,
  VENT,
  volante,
  YF,
  type MB,
  type P,
  basis,
  arc,
} from "./geo";
export function c5330(m: MB, d: number, B: number, gauge = false) {
  const R = (d * 1.35) / Math.sqrt(3),
    Lh = B * 0.26;
  for (const sg of [-1, 1]) {
    hexCh(m, [(sg * B) / 2, 0, 0], [sg * (B / 2 - Lh), 0, 0], R, NIQ);
    porta(
      m,
      [(sg * B) / 2, 0, 0],
      [sg, 0, 0],
      R * 0.9,
      d / 2,
      Lh * 0.9,
      NIQ,
      NIQD,
      R * 0.9,
    );
  }
  lathe(
    m,
    [-(B / 2 - Lh), 0, 0],
    [1, 0, 0],
    [
      [0, d * 0.55],
      [B / 2 - Lh, 19],
      [B - 2 * Lh, d * 0.55],
    ],
    NIQ,
    48,
    false,
    false,
  );
  const ax: V = norm([-0.38, 1, 0]); // campânula inclinada
  lathe(
    m,
    [0, 0, 0],
    ax,
    [
      [0, 17],
      [14, 21],
      [20, 23],
      [38, 23],
      [52, 18],
      [60, 11],
      [63, 9],
    ],
    NIQ,
    48,
    false,
    true,
  );
  lathe(
    m,
    [0, 0, 0],
    [0, -1, 0],
    [
      [0, 15],
      [16, 15],
      [22.5, 12],
    ],
    NIQ,
    40,
    false,
    true,
  ); // tampa do filtro embaixo
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const [u, v] = basis(ax);
    if (Math.sin(a) > 0.9) continue;
    const p = add(
      add(mul(ax, 30), mul(u, 22.5 * Math.cos(a))),
      mul(v, 22.5 * Math.sin(a)),
    );
    lathe(
      m,
      p,
      ax,
      [
        [-7, 1.4],
        [7, 1.4],
      ],
      NIQ2,
      8,
    );
  }
  hexCh(m, add([0, 0, 0], mul(ax, 63)), add([0, 0, 0], mul(ax, 69)), 5, NIQ2); // parafuso de regulagem
  if (gauge) manometro(m, [0, 2, 18], [0, 0.25, 1], 20);
  else {
    lathe(
      m,
      [0, 0, 17],
      [0, 0, 1],
      [
        [0, 6],
        [4, 6],
      ],
      NIQ,
      24,
    );
    hexCh(m, [0, 0, 21], [0, 0, 26], 6, NIQ2);
  }
}
// ---- Ação direta Caleffi 5350 (cartucho, uniões macho): B comprimento total, B' corpo, C abaixo, D acima, E Ø campânula
export function c5350(
  m: MB,
  d: number,
  B: number,
  Bc: number,
  C: number,
  D: number,
  E: number,
  filtro = 0,
) {
  const r = E / 2;
  // corpo
  lathe(
    m,
    [-Bc / 2, 0, 0],
    [1, 0, 0],
    [
      [0, d * 0.62],
      [Bc * 0.15, d * 0.72],
      [Bc * 0.5, r * 0.95],
      [Bc * 0.85, d * 0.72],
      [Bc, d * 0.62],
    ],
    LAT,
    48,
    false,
    false,
  );
  // uniões macho (porca sextavada + espigão roscado)
  for (const sg of [-1, 1]) {
    const x0 = (sg * Bc) / 2,
      Rn = (d * 1.5) / Math.sqrt(3),
      Ln = (B - Bc) / 2;
    hexCh(m, [x0, 0, 0], [x0 + sg * Ln * 0.45, 0, 0], Rn, LAT);
    const prof: P[] = [];
    for (let k = 0; k <= 10; k++)
      prof.push([Ln * 0.45 + (Ln * 0.55 * k) / 10, k % 2 ? d * 0.47 : d * 0.5]);
    lathe(m, [x0, 0, 0], [sg, 0, 0], prof, LAT, 32, false, false);
    porta(m, [x0 + sg * Ln, 0, 0], [sg, 0, 0], d * 0.5, d * 0.36, 6, LAT, BZD);
  }
  // campânula com janela da escala e manopla
  lathe(
    m,
    [0, d * 0.4, 0],
    [0, 1, 0],
    [
      [0, r * 0.9],
      [D * 0.15, r],
      [D * 0.62, r],
      [D * 0.66, r * 0.92],
    ],
    LAT,
    48,
    false,
    false,
  );
  m.box(
    [-r * 0.25, D * 0.3, r * 0.92],
    [r * 0.25, D * 0.55, r * 1.01],
    [40, 40, 44],
  ); // janela
  for (let k = 0; k < 6; k++)
    m.box(
      [-r * 0.2, D * 0.32 + k * D * 0.035, r * 1.01],
      [-r * 0.05, D * 0.32 + k * D * 0.035 + 0.8, r * 1.02],
      BR,
    );
  m.box([-r * 0.02, D * 0.38, r * 1.01], [r * 0.18, D * 0.39, r * 1.02], VM);
  lathe(
    m,
    [0, D * 0.66 + d * 0.4, 0],
    [0, 1, 0],
    [
      [0, r * 0.9],
      [D * 0.06, r * 0.95],
      [D * 0.3, r * 0.95],
      [D * 0.34 - d * 0.4, r * 0.7],
    ],
    [40, 42, 48],
    24,
    false,
    true,
  ); // manopla
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    m.box(
      [
        r * 0.92 * Math.cos(a) - 1.5,
        D * 0.7 + d * 0.4,
        r * 0.92 * Math.sin(a) - 1.5,
      ],
      [r * 0.98 * Math.cos(a) + 1.5, D * 0.93, r * 0.98 * Math.sin(a) + 1.5],
      [30, 32, 38],
    );
  }
  // tomadas de manômetro 1/4" com bujão nos dois lados
  for (const sz of [-1, 1]) {
    lathe(
      m,
      [0, 0, sz * d * 0.6],
      [0, 0, sz],
      [
        [0, 7],
        [r * 0.45, 7],
      ],
      LAT,
      24,
      false,
      false,
    );
    hexCh(
      m,
      [0, 0, sz * (d * 0.6 + r * 0.45)],
      [0, 0, sz * (d * 0.6 + r * 0.45 + 6)],
      7,
      BZ2,
    );
  }
  if (filtro) {
    lathe(
      m,
      [0, -d * 0.4, 0],
      [0, -1, 0],
      [
        [0, filtro / 2],
        [C * 0.85, filtro / 2],
        [C - d * 0.4, filtro * 0.4],
      ],
      [220, 225, 230],
      48,
      false,
      true,
    );
  } else
    lathe(
      m,
      [0, -d * 0.4, 0],
      [0, -1, 0],
      [
        [0, r * 0.5],
        [C - d * 0.4, r * 0.45],
      ],
      LAT,
      32,
      false,
      true,
    );
}
// ---- Ação direta Caleffi 576 (flangeada, ferro dúctil epóxi): L, Hmax, flange
export function c576(m: MB, dn: number, L: number, H: number, Df: number) {
  for (const sg of [-1, 1])
    flange(m, (sg * L) / 2, sg, Df, Df * 0.11, dn, 8, EPX);
  lathe(
    m,
    [-L / 2 + Df * 0.2, 0, 0],
    [1, 0, 0],
    [
      [0, dn * 0.62],
      [L * 0.2, Df * 0.48],
      [L / 2 - Df * 0.2, Df * 0.55],
      [L * 0.8 - Df * 0.4, Df * 0.48],
      [L - Df * 0.4, dn * 0.62],
    ],
    EPX,
    48,
    false,
    false,
  );
  // tampa inferior e campânula da mola
  lathe(
    m,
    [0, 0, 0],
    [0, -1, 0],
    [
      [Df * 0.2, Df * 0.38],
      [Df * 0.48, Df * 0.38],
      [Df * 0.52, Df * 0.3],
    ],
    EPX,
    48,
    false,
    true,
  );
  const y0 = Df * 0.35,
    Dc = Df * 1.05;
  lathe(
    m,
    [0, y0, 0],
    [0, 1, 0],
    [
      [0, Dc * 0.5],
      [12, Dc * 0.5],
      [14, Dc * 0.44],
      [H * 0.35, Dc * 0.36],
      [H * 0.72, Dc * 0.18],
      [H * 0.78, Dc * 0.12],
    ],
    EPX,
    48,
    false,
    true,
  );
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    hexCh(
      m,
      [Dc * 0.46 * Math.cos(a), y0 + 12, Dc * 0.46 * Math.sin(a)],
      [Dc * 0.46 * Math.cos(a), y0 + 20, Dc * 0.46 * Math.sin(a)],
      6,
      INOXp,
    );
  }
  hexCh(m, [0, y0 + H * 0.78, 0], [0, y0 + H * 0.78 + 14, 0], 14, INOXp);
  lathe(
    m,
    [0, y0 + H * 0.78 + 14, 0],
    [0, 1, 0],
    [
      [0, 8],
      [H * 0.08, 8],
    ],
    INOXp,
    16,
    false,
    true,
  );
  for (const sx of [-1, 1]) {
    lathe(
      m,
      [sx * L * 0.2, Df * 0.2, Df * 0.3],
      [0, 0, 1],
      [
        [0, 6],
        [Df * 0.25, 6],
      ],
      EPX,
      16,
      false,
      false,
    );
    manometro(m, [sx * L * 0.2, Df * 0.2, Df * 0.55], [0, 0.25, 1], 32);
  }
}
// ---- Pilotada Caleffi 578 (Cla-Val Hytrol 100-01 + piloto CRD): L, F (Ø flange), H (topo da tampa), H1 (meia flange), Hm (haste), A/B (envelope piloto)
export function c578(
  m: MB,
  dn: number,
  L: number,
  F: number,
  H: number,
  H1: number,
  Hm: number,
  A: number,
  B: number,
) {
  const Df = H1 * 2;
  for (const sg of [-1, 1])
    flange(m, (sg * L) / 2, sg, Df, Df * 0.1, dn, 8, EPX);
  // corpo globo
  lathe(
    m,
    [-L / 2 + Df * 0.18, 0, 0],
    [1, 0, 0],
    [
      [0, dn * 0.62],
      [L * 0.12, dn * 0.75],
      [L * 0.3, F * 0.5],
      [L / 2 - Df * 0.18, F * 0.56],
      [L * 0.7 - Df * 0.36, F * 0.5],
      [L * 0.88 - Df * 0.36, dn * 0.75],
      [L - Df * 0.36, dn * 0.62],
    ],
    EPX,
    64,
    false,
    false,
  );
  lathe(
    m,
    [0, 0, 0],
    [0, -1, 0],
    [
      [F * 0.3, F * 0.42],
      [H1 * 0.9, F * 0.36],
      [H1 * 1.02, F * 0.3],
    ],
    EPX,
    48,
    false,
    true,
  );
  // flange da tampa + tampa abaulada com parafusos
  const yc = H * 0.45;
  lathe(
    m,
    [0, F * 0.32, 0],
    [0, 1, 0],
    [
      [0, F * 0.5],
      [yc - F * 0.32, F * 0.55],
    ],
    EPX,
    64,
    false,
    false,
  );
  lathe(
    m,
    [0, yc, 0],
    [0, 1, 0],
    [
      [0, F * 0.62],
      [H * 0.08, F * 0.62],
      [H * 0.1, F * 0.56],
      [H * 0.35, F * 0.45],
      [H * 0.5, F * 0.2],
      [H * 0.55 - 0.1, F * 0.12],
    ],
    EPX,
    64,
    true,
    true,
  );
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    hexCh(
      m,
      [F * 0.57 * Math.cos(a), yc + H * 0.08, F * 0.57 * Math.sin(a)],
      [
        F * 0.57 * Math.cos(a),
        yc + H * 0.08 + F * 0.05,
        F * 0.57 * Math.sin(a),
      ],
      F * 0.03,
      INOXp,
    );
  }
  // indicador de posição (haste em tubo de vidro com capa)
  const yt = H;
  lathe(
    m,
    [0, yt, 0],
    [0, 1, 0],
    [
      [0, F * 0.1],
      [8, F * 0.1],
    ],
    BZ,
    24,
    false,
    false,
  );
  lathe(
    m,
    [0, yt + 8, 0],
    [0, 1, 0],
    [
      [0, F * 0.07],
      [Hm - H - 22, F * 0.07],
    ],
    [190, 215, 230],
    24,
    false,
    false,
  );
  tube(m, [0, yt + 4, 0], [0, Hm - 16, 0], F * 0.025, INOXp, F * 0.025, 12);
  hexCh(m, [0, Hm - 14, 0], [0, Hm, 0], F * 0.08, BZ2);
  // circuito piloto (lado +z): tomada a montante → esfera → filtro Y → (orifício) → tampa ; tampa → piloto CRD → jusante
  const zp = B,
    rt = 6.5;
  const pU: V = [-L / 2 + Df * 0.35, 0, F * 0.45],
    pD: V = [L / 2 - Df * 0.35, 0, F * 0.45],
    pC: V = [0, yc + H * 0.06, F * 0.62];
  const pipeP = (pts: V[]) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      tube(m, pts[i], pts[i + 1], rt, CU, rt, 14);
      lathe(
        m,
        pts[i + 1],
        [0, 1, 0],
        [
          [-rt * 1.1, rt * 1.15],
          [rt * 1.1, rt * 1.15],
        ],
        CU,
        14,
      );
    }
  };
  const ballMini = (p: V, ax: V) => {
    lathe(
      m,
      sub(p, mul(ax, rt * 3)),
      ax,
      [
        [0, rt * 1.6],
        [rt * 6, rt * 1.6],
      ],
      BZ,
      6,
    );
    lathe(
      m,
      p,
      [0, 1, 0],
      [
        [0, rt * 0.8],
        [rt * 3, rt * 0.8],
      ],
      BZ,
      12,
    );
    bar(
      m,
      add(p, [0, rt * 3, 0]),
      add(p, [A * 0.12, rt * 3, 0]),
      rt * 1.4,
      rt * 0.5,
      VM,
    );
  };
  const a1: V = [pU[0], 0, zp],
    a2: V = [pU[0], yc * 0.6, zp],
    a3: V = [-L * 0.12, yc * 0.6, zp],
    a4: V = [-L * 0.12, pC[1], zp],
    a5: V = [0, pC[1], zp];
  pipeP([pU, a1, a2, a3, a4, a5, pC]);
  ballMini([pU[0], 0, (pU[2] + zp) / 2], [0, 0, 1]);
  // filtro Y X46A
  lathe(
    m,
    [pU[0] + (a3[0] - pU[0]) * 0.25, yc * 0.6, zp],
    [1, 0, 0],
    [
      [0, rt * 1.7],
      [rt * 7, rt * 1.7],
    ],
    BZ,
    6,
  );
  lathe(
    m,
    [pU[0] + (a3[0] - pU[0]) * 0.25 + rt * 3.5, yc * 0.6, zp],
    norm([0.5, -1, 0]),
    [
      [0, rt * 1.4],
      [rt * 5, rt * 1.3],
    ],
    BZ,
    20,
    false,
    true,
  );
  // agulha / orifício de controle (CV)
  lathe(
    m,
    [-L * 0.12, yc * 0.6 + (pC[1] - yc * 0.6) * 0.45, zp],
    [0, 1, 0],
    [
      [0, rt * 1.7],
      [rt * 5, rt * 1.7],
    ],
    BZ,
    6,
  );
  lathe(
    m,
    [-L * 0.12, yc * 0.6 + (pC[1] - yc * 0.6) * 0.45 + rt * 2.5, zp],
    [0, 0, 1],
    [
      [0, rt * 0.8],
      [rt * 4, rt * 0.8],
      [rt * 4.2, rt * 1.6],
      [rt * 6, rt * 1.6],
    ],
    BZ2,
    16,
    false,
    true,
  );
  // piloto CRD (corpo + campânula + parafuso) e saída para jusante
  const pc: V = [L * 0.2, yc * 0.75, zp];
  const b1: V = [pc[0] - rt * 4, pC[1], zp],
    b2: V = [pc[0] - rt * 4, pc[1], zp];
  pipeP([pC, [pc[0] - rt * 4, pC[1], pC[2]], b1, b2]);
  lathe(
    m,
    [pc[0] - rt * 4, pc[1], zp],
    [1, 0, 0],
    [
      [0, rt * 2],
      [rt * 8, rt * 2],
    ],
    BZ,
    6,
  );
  lathe(
    m,
    pc,
    [0, 1, 0],
    [
      [0, rt * 3.2],
      [rt * 1.5, rt * 3.6],
      [rt * 7, rt * 3],
      [rt * 10, rt * 1.6],
      [rt * 11, rt * 1.2],
    ],
    BZ,
    32,
    false,
    true,
  );
  hexCh(m, add(pc, [0, rt * 11, 0]), add(pc, [0, rt * 13, 0]), rt * 1.1, AC);
  lathe(
    m,
    add(pc, [0, rt * 13, 0]),
    [0, 1, 0],
    [
      [0, rt * 0.6],
      [rt * 4, rt * 0.6],
    ],
    AC,
    12,
    false,
    true,
  );
  const c1: V = [pc[0] + rt * 4, pc[1], zp],
    c2: V = [pD[0], pc[1], zp],
    c3: V = [pD[0], 0, zp];
  pipeP([c1, c2, c3, pD]);
  ballMini([pD[0], pc[1] * 0.5, zp], [0, 1, 0]);
  manometro(
    m,
    [pU[0] + (a3[0] - pU[0]) * 0.75, yc * 0.6 + rt, zp],
    [0, 1, 0.6],
    32,
  );
  manometro(m, [pD[0], pc[1] * 0.25, zp + rt], [0, 0.2, 1], 32);
}
/** Válvula Bermad 720 (Y, ferro dúctil epóxi azul, piloto redutor, filtro [6], agulha [1], manômetro). Eixo x, fluxo +x, comando voltado a +z. */
export interface Op720 {
  sol?: boolean;
  wd?: boolean;
  bp?: number;
  ponto?: number;
}
export function b720(m: MB, dn: number, op: Op720 = {}) {
  const s = B720[dn],
    L = s.L,
    Df = DF[dn],
    R = s.R;
  for (const sg of [-1, 1])
    flange(m, (sg * L) / 2, sg, Df, Df * 0.1, dn, dn >= 80 ? 8 : 4, EPX);
  const k = Df * 0.17;
  lathe(
    m,
    [-L / 2 + k, 0, 0],
    [1, 0, 0],
    [
      [0, dn * 0.6],
      [L * 0.16, dn * 0.68],
      [L * 0.38, Df * 0.5],
      [L / 2 - k, Df * 0.53],
      [L * 0.62 - 2 * k, Df * 0.5],
      [L * 0.84 - 2 * k, dn * 0.68],
      [L - 2 * k, dn * 0.6],
    ],
    EPX,
    64,
    false,
    false,
  );
  lathe(
    m,
    [0, 0, 0],
    [0, -1, 0],
    [
      [0, Df * 0.4],
      [R * 0.78, Df * 0.32],
      [R * 0.86, Df * 0.18],
    ],
    EPX,
    48,
    false,
    true,
  ); // ventre
  // atuador oblíquo (padrão Y): pescoço, flange dupla do diafragma com parafusos, tampa
  const ax: V = norm([0.42, 1, 0]),
    Htop = s.H - R,
    an = s.An / 2;
  const t0 = Df * 0.28,
    tf = Htop * 0.58;
  lathe(
    m,
    [0, 0, 0],
    ax,
    [
      [t0, Df * 0.42],
      [tf - 4, an * 0.82],
    ],
    EPX,
    48,
    false,
    false,
  );
  lathe(
    m,
    [0, 0, 0],
    ax,
    [
      [tf - 4, an * 0.82],
      [tf - 4, an],
      [tf + an * 0.22, an],
      [tf + an * 0.24, an * 0.96],
    ],
    EPX,
    64,
    false,
    false,
  );
  lathe(
    m,
    [0, 0, 0],
    ax,
    [
      [tf + an * 0.24, an * 0.96],
      [tf + an * 0.24, an * 0.9],
      [tf + an * 0.42, an * 0.78],
      [tf + an * 0.62, an * 0.45],
      [tf + an * 0.68, an * 0.18],
    ],
    EPX2,
    64,
    false,
    true,
  );
  const [u, v] = basis(ax);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const p = add(
      mul(ax, tf - 4),
      add(mul(u, an * 0.93 * Math.cos(a)), mul(v, an * 0.93 * Math.sin(a))),
    );
    hexCh(m, sub(p, mul(ax, 7)), p, Df * 0.035, INOXp);
    hexCh(
      m,
      add(p, mul(ax, an * 0.22 + 4)),
      add(p, mul(ax, an * 0.22 + 11)),
      Df * 0.035,
      INOXp,
    );
    lathe(
      m,
      p,
      ax,
      [
        [-6, Df * 0.018],
        [an * 0.22 + 10, Df * 0.018],
      ],
      INOXp,
      8,
      false,
      false,
    );
  }
  // logotipo em relevo (faixa clara no corpo)
  m.box(
    [-L * 0.12, -Df * 0.1, Df * 0.5],
    [L * 0.12, -Df * 0.04, Df * 0.535],
    [210, 218, 235],
  );
  // ---- circuito de comando no lado +z
  const zc = Df * 0.52,
    rt = Math.max(4, Df * 0.022);
  const pIn: V = [-L / 2 + Df * 0.3, 0, Df * 0.3],
    pOut: V = [L / 2 - Df * 0.3, 0, Df * 0.3];
  const top = add([0, 0, 0], mul(ax, tf + an * 0.62)); // centro da tampa
  const tc: V = [top[0] - an * 0.15, top[1] - 4, zc * 0.3];
  // tomada a montante → filtro Y [6] → agulha [1] → câmara [4]
  const f1: V = [pIn[0], 0, zc],
    f2: V = [pIn[0], Htop * 0.42, zc];
  lathe(
    m,
    pIn,
    [0, 0, 1],
    [
      [0, rt * 1.6],
      [zc - pIn[2] - rt * 2, rt * 1.6],
    ],
    OUROY,
    6,
  );
  // filtro [6]: corpo vertical + perna em Y
  lathe(
    m,
    [f1[0], rt * 2, zc],
    [0, 1, 0],
    [
      [0, rt * 1.9],
      [rt * 8, rt * 1.9],
    ],
    OUROY,
    6,
  );
  lathe(
    m,
    [f1[0], rt * 4, zc],
    norm([-1, -1, 0]),
    [
      [0, rt * 1.5],
      [rt * 6, rt * 1.4],
    ],
    OUROY,
    20,
    false,
    true,
  );
  hexCh(
    m,
    add([f1[0], rt * 4, zc], mul(norm([-1, -1, 0]), rt * 6)),
    add([f1[0], rt * 4, zc], mul(norm([-1, -1, 0]), rt * 7.5)),
    rt * 1.5,
    OUROY,
  );
  linha(
    m,
    [[f1[0], rt * 10, zc], f2, [-an * 0.25, Htop * 0.42 + an * 0.05, zc]],
    rt,
    INOXp,
  );
  // agulha [1] (registro agulha com haste e porca de lacre)
  const ag: V = [-an * 0.25, Htop * 0.42 + an * 0.05, zc];
  lathe(
    m,
    add(ag, [-rt * 3, 0, 0]),
    [1, 0, 0],
    [
      [0, rt * 1.8],
      [rt * 6, rt * 1.8],
    ],
    OUROY,
    6,
  );
  lathe(
    m,
    add(ag, [0, rt * 1.6, 0]),
    [0, 1, 0],
    [
      [0, rt * 1.1],
      [rt * 3.5, rt * 1.1],
      [rt * 3.7, rt * 1.6],
      [rt * 5.5, rt * 1.6],
    ],
    OUROY,
    16,
    false,
    true,
  );
  const cA: V = add(tc, [-an * 0.45, 0, 0]);
  linha(
    m,
    [
      add(ag, [rt * 3, 0, 0]),
      [cA[0], ag[1], zc],
      [cA[0], cA[1], zc],
      [cA[0], cA[1], cA[2]],
    ],
    rt,
    INOXp,
  );
  porca(m, [cA[0], cA[1], cA[2]], [0, 0, 1], rt);
  // piloto redutor [2] com parafuso de ajuste [3] e manômetro de saída incorporado
  const pp: V = [an * 0.35, top[1] + an * 0.05, zc];
  linha(
    m,
    [
      add(tc, [an * 0.1, 0, 0]),
      [an * 0.1 + tc[0], tc[1], zc],
      [pp[0] - rt * 5, tc[1], zc],
      [pp[0] - rt * 5, pp[1], zc],
    ],
    rt,
    INOXp,
  );
  lathe(
    m,
    [pp[0] - rt * 5, pp[1], zc],
    [1, 0, 0],
    [
      [0, rt * 2.6],
      [rt * 10, rt * 2.6],
    ],
    OUROY,
    6,
  ); // corpo do piloto
  lathe(
    m,
    [pp[0], pp[1] + rt * 2.2, zc],
    [0.35, 1, 0],
    [
      [0, rt * 2.8],
      [rt * 1.2, rt * 3.2],
      [rt * 7, rt * 2.9],
      [rt * 9, rt * 2],
    ],
    PTO,
    32,
    false,
    true,
  ); // campânula da mola
  const sc0 = add(
    [pp[0], pp[1] + rt * 2.2, zc],
    mul(norm([0.35, 1, 0]), rt * 9),
  );
  hexCh(m, sc0, add(sc0, mul(norm([0.35, 1, 0]), rt * 1.6)), rt * 1.4, INOXp);
  lathe(
    m,
    add(sc0, mul(norm([0.35, 1, 0]), rt * 1.6)),
    [0.35, 1, 0],
    [
      [0, rt * 0.6],
      [rt * 4, rt * 0.6],
    ],
    INOXp,
    12,
    false,
    true,
  ); // [3]
  // manômetro no topo (H1)
  const gy = Htop + s.H1 - 32 * 1.05;
  lathe(
    m,
    [pp[0] - rt * 5, pp[1] + rt * 2.4, zc],
    [0, 1, 0],
    [
      [0, rt * 0.9],
      [gy - pp[1] - rt * 2.4, rt * 0.9],
    ],
    OUROY,
    12,
    false,
    false,
  );
  manometro(m, [pp[0] - rt * 5, gy, zc], [0, 0.12, 1], 32);
  // descarga do piloto → jusante
  linha(
    m,
    [
      [pp[0] + rt * 5, pp[1], zc],
      [pOut[0], pp[1], zc],
      [pOut[0], 0, zc],
      [pOut[0], 0, pOut[2]],
    ],
    rt,
    INOXp,
  );
  porca(m, [pOut[0], 0, pOut[2] + rt * 2], [0, 0, 1], rt);
  porca(m, [pIn[0], 0, pIn[2] + rt * 2], [0, 0, 1], rt);
  if (op.sol) {
    // solenoide 3 vias no trecho tampa → piloto, com bobina e conector DIN
    const sx = (tc[0] + an * 0.1 + pp[0] - rt * 5) / 2,
      sp: V = [sx, tc[1], zc];
    lathe(
      m,
      add(sp, [-rt * 2.6, 0, 0]),
      [1, 0, 0],
      [
        [0, rt * 2],
        [rt * 5.2, rt * 2],
      ],
      OUROY,
      6,
    );
    lathe(
      m,
      add(sp, [0, rt * 1.8, 0]),
      [0, 1, 0],
      [
        [0, rt * 1.1],
        [rt * 1.5, rt * 1.1],
      ],
      INOXp,
      16,
      false,
      false,
    );
    m.box(
      add(sp, [-rt * 2.4, rt * 3.2, -rt * 2.4]),
      add(sp, [rt * 2.4, rt * 8.4, rt * 2.4]),
      PTO,
    ); // bobina encapsulada
    m.box(
      add(sp, [-rt * 1.7, rt * 4, rt * 2.4]),
      add(sp, [rt * 1.7, rt * 7.6, rt * 4.4]),
      [70, 74, 80],
    ); // conector DIN
    lathe(
      m,
      add(sp, [0, rt * 5.8, rt * 4.4]),
      [0, 0, 1],
      [
        [0, rt * 0.9],
        [rt * 1.6, rt * 0.9],
        [rt * 1.6, rt * 0.6],
        [rt * 2.4, rt * 0.6],
      ],
      [40, 40, 44],
      12,
      false,
      false,
    );
    m.box(
      add(sp, [-rt * 0.6, rt * 7.7, rt * 4.4]),
      add(sp, [rt * 0.6, rt * 8.3, rt * 4.5]),
      [200, 40, 40],
    ); // LED
    if (op.ponto) {
      // eletroduto flexível até a caixa do ponto elétrico (acima)
      const c0 = add(sp, [0, rt * 5.8, rt * 6.8]),
        yb = op.ponto;
      const xo = c0[0] + 60;
      linha(
        m,
        [
          c0,
          add(c0, [0, 0, rt * 3]),
          [xo, c0[1], c0[2] + rt * 3],
          [xo, yb - 50, c0[2] + rt * 3],
        ],
        rt * 1.3,
        [70, 72, 78],
      );
      c0[0] = xo;
      m.box(
        [c0[0] - 50, yb - 50, c0[2] + rt * 3 - 30],
        [c0[0] + 50, yb + 50, c0[2] + rt * 3 + 25],
        [150, 155, 162],
      ); // caixa 4x4
      m.box(
        [c0[0] - 40, yb - 40, c0[2] + rt * 3 + 25],
        [c0[0] + 40, yb + 40, c0[2] + rt * 3 + 28],
        [230, 232, 236],
      );
    }
  }
  if (op.wd) {
    // Watchdog: pressostato/indicador de alarme na tomada de jusante
    const q: V = [pOut[0] + rt * 4, Htop * 0.25, zc];
    linha(m, [[pOut[0], Htop * 0.25, zc], q], rt, INOXp);
    lathe(
      m,
      q,
      [1, 0, 0],
      [
        [0, rt * 2.2],
        [rt * 3, rt * 2.2],
        [rt * 3, rt * 3.2],
        [rt * 9, rt * 3.2],
        [rt * 10, rt * 2.4],
      ],
      [200, 50, 44],
      24,
      false,
      true,
    );
    m.box(
      add(q, [rt * 4, rt * 3, -rt]),
      add(q, [rt * 6, rt * 5, rt]),
      [60, 62, 68],
    );
  }
  // bujão de dreno
  hexCh(m, [0, -R * 0.86, 0], [0, -R * 0.86 - 10, 0], Df * 0.06, INOXp);
}
/** Válvula de gaveta flangeada (volante verde voltado para +z). */
export function gaveta(m: MB, dn: number) {
  const L = GAV[dn],
    Df = DF[dn];
  const g = at(m, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
  for (const sg of [-1, 1])
    flange(g, (sg * L) / 2, sg, Df, Df * 0.1, dn, dn >= 80 ? 8 : 4, GR);
  lathe(
    g,
    [-L / 2 + Df * 0.17, 0, 0],
    [1, 0, 0],
    [
      [0, dn * 0.62],
      [L / 2 - Df * 0.17, Df * 0.42],
      [L - Df * 0.34, dn * 0.62],
    ],
    GR,
    48,
    false,
    false,
  );
  lathe(
    g,
    [0, 0, 0],
    [0, 1, 0],
    [
      [0, Df * 0.4],
      [Df * 0.45, Df * 0.38],
      [Df * 0.5, Df * 0.42],
      [Df * 0.56, Df * 0.42],
      [Df * 0.62, Df * 0.26],
      [Df * 0.78, Df * 0.18],
    ],
    GR,
    48,
    false,
    true,
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    hexCh(
      g,
      [Df * 0.4 * Math.cos(a), Df * 0.56, Df * 0.4 * Math.sin(a)],
      [Df * 0.4 * Math.cos(a), Df * 0.6, Df * 0.4 * Math.sin(a)],
      Df * 0.035,
      INOXp,
    );
  }
  lathe(
    g,
    [0, Df * 0.78, 0],
    [0, 1, 0],
    [
      [0, Df * 0.05],
      [Df * 0.22, Df * 0.05],
    ],
    AC,
    16,
    false,
    true,
  );
  volante(g, Df * 0.9, Df * 0.48, GR2);
}
/** Filtro Y flangeado (bronze), cesto para baixo e a jusante. */
export function filtroY(m: MB, dn: number) {
  const L = YF[dn],
    Df = DF[dn];
  for (const sg of [-1, 1])
    flange(m, (sg * L) / 2, sg, Df, Df * 0.1, dn, dn >= 80 ? 8 : 4, OUROY);
  lathe(
    m,
    [-L / 2 + Df * 0.17, 0, 0],
    [1, 0, 0],
    [
      [0, dn * 0.62],
      [L * 0.3, Df * 0.4],
      [L * 0.7 - Df * 0.34, Df * 0.4],
      [L - Df * 0.34, dn * 0.62],
    ],
    OUROY,
    48,
    false,
    false,
  );
  const d = norm([0.75, -1, 0]),
    o: V = [-L * 0.08, 0, 0];
  lathe(
    m,
    o,
    d,
    [
      [0, Df * 0.36],
      [Df * 0.75, Df * 0.34],
      [Df * 0.8, Df * 0.42],
      [Df * 0.9, Df * 0.42],
    ],
    OUROY,
    48,
    false,
    true,
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const [u, v] = basis(d);
    const p = add(
      add(o, mul(d, Df * 0.9)),
      add(mul(u, Df * 0.35 * Math.cos(a)), mul(v, Df * 0.35 * Math.sin(a))),
    );
    hexCh(m, p, add(p, mul(d, 8)), Df * 0.03, INOXp);
  }
  hexCh(
    m,
    add(o, mul(d, Df * 0.9)),
    add(o, mul(d, Df * 0.9 + 14)),
    Df * 0.08,
    BZ2,
  ); // bujão de limpeza
}
/** Tubo de aço com flange de acoplamento nas pontas (fa/fb). */
export function tuboF(m: MB, a: V, b: V, dn: number, fa = false, fb = false) {
  const r = dn * 0.57,
    Df = DF[dn] ?? dn * 2.4,
    d = norm(sub(b, a));
  tube(m, a, b, r, ACO, r, 32, false);
  if (fa)
    lathe(
      m,
      a,
      d,
      [
        [0, Df / 2],
        [Df * 0.09, Df / 2],
        [Df * 0.16, r * 1.25],
      ],
      ACO2,
      48,
      true,
      false,
    );
  if (fb)
    lathe(
      m,
      b,
      mul(d, -1),
      [
        [0, Df / 2],
        [Df * 0.09, Df / 2],
        [Df * 0.16, r * 1.25],
      ],
      ACO2,
      48,
      true,
      false,
    );
}
/** Curva 90° de aço: canto p, chegando de dirA, saindo em dirB (raio 1,5·DN). */
export function curva(m: MB, p: V, dA: V, dB: V, dn: number) {
  const R = dn * 1.5,
    r = dn * 0.57;
  const c = add(p, sub(mul(dB, R), mul(dA, R)));
  const e1 = mul(dB, -1),
    e2 = dA;
  arc(m, c, e1, e2, R, 0, Math.PI / 2, r, ACO, 12, 32);
  tube(m, sub(p, mul(dA, R)), sub(p, mul(dA, R + 1)), r, ACO, r, 32, false);
}
export const curvaRec = (dn: number) => dn * 1.5;
/** Tê: reforço no ponto da derivação. */
export function te(m: MB, p: V, run: V, br: V, dn: number, dnb = dn) {
  lathe(
    m,
    sub(p, mul(run, dn * 0.75)),
    run,
    [
      [0, dn * 0.66],
      [dn * 1.5, dn * 0.66],
    ],
    ACO2,
    32,
    false,
    false,
  );
  lathe(
    m,
    p,
    br,
    [
      [dn * 0.4, dnb * 0.66],
      [dn * 0.66 + dnb * 0.4, dnb * 0.66],
    ],
    ACO2,
    32,
    false,
    false,
  );
}
/** Ventosa (vermelha) no topo de prumada. */
export function ventosa(m: MB, p: V) {
  lathe(
    m,
    p,
    [0, 1, 0],
    [
      [0, 12],
      [30, 12],
    ],
    ACO,
    16,
    false,
    false,
  );
  esfera(at(m, add(p, [0, 30, 0]), [0, 1, 0], [-1, 0, 0]), {
    d: 20.9,
    L: 52,
    S: 26,
    rb: 15.5,
    H: 38,
    lev: 70,
  });
  lathe(
    m,
    add(p, [0, 60, 0]),
    [0, 1, 0],
    [
      [0, 22],
      [8, 30],
      [60, 30],
      [75, 18],
      [80, 10],
    ],
    VENT,
    32,
    false,
    true,
  );
}
/** Ramal de hidrômetro: registro de esfera + hidrômetro azul (Qn 1,5) + saída. */
export function ramalHid(m: MB, p: V, sx: number) {
  const g = at(m, p, [sx, 0, 0], [0, 1, 0], [0, 0, 1]);
  tube(g, [0, 0, 0], [70, 0, 0], 14, ACO, 14, 16, false);
  esfera(at(g, [96, 0, 0]), { d: 26.4, L: 52, S: 32, rb: 19, H: 40, lev: 85 });
  tube(g, [122, 0, 0], [150, 0, 0], 12, OUROY, 12, 16, false);
  lathe(
    g,
    [150, 0, 0],
    [1, 0, 0],
    [
      [0, 14],
      [20, 14],
      [30, 26],
      [85, 26],
      [95, 14],
      [115, 14],
    ],
    OUROY,
    32,
    true,
    true,
  );
  lathe(
    g,
    [182, 0, 18],
    [0, 0, 1],
    [
      [0, 34],
      [22, 36],
      [30, 32],
    ],
    HID,
    40,
    false,
    true,
  );
  disc(g, [182, 0, 48.2], [0, 0, 1], 26, [215, 230, 240], 32);
  tube(g, [265, 0, 0], [330, 0, 0], 12, OUROY, 12, 16, true);
}
/** Ramal de baixa vazão com 42LP (ação direta em latão) entre registros de esfera. */
export function ramal42(m: MB, X: number) {
  const r = 34 * 0.57,
    mid = X / 2;
  tube(m, [0, 0, 0], [mid - 190, 0, 0], r, ACO, r, 20, false);
  tube(m, [mid + 190, 0, 0], [X, 0, 0], r, ACO, r, 20, false);
  for (const sx of [-1, 1])
    esfera(at(m, [mid + sx * 150, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]), {
      d: 33.2,
      L: 80,
      S: 41,
      rb: 24.5,
      H: 50,
      lev: 110,
    });
  tube(
    m,
    [mid - 110, 0, 0],
    [mid - 90, 0, 0],
    r * 0.8,
    OUROY,
    r * 0.8,
    20,
    false,
  );
  tube(
    m,
    [mid + 90, 0, 0],
    [mid + 110, 0, 0],
    r * 0.8,
    OUROY,
    r * 0.8,
    20,
    false,
  );
  c5350(at(m, [mid, 0, 0]), 33.2, 180, 95, 30, 130, 60);
  manometro(m, [mid + 40, 0, 40], [0.2, 0.2, 1], 26);
}
/** Conjunto em série flange-flange: 720 (montante) + 2ª válvula (Watchdog ou 720-55); fluxo +x, centro no acoplamento. */
export function serie(
  m: MB,
  dn: number,
  tipo: "wd" | "sol",
  bp = false,
  ponto = 0,
) {
  const L = B720[dn].L;
  b720(at(m, [-L / 2, 0, 0]), dn);
  b720(
    at(m, [L / 2, 0, 0]),
    dn,
    tipo === "wd" ? { wd: true } : { sol: true, ponto },
  );
  if (bp) {
    // by-pass de baixa vazão com redutora de ação direta (latão), montado nos corpos — na frente, abaixo do eixo
    const Df = DF[dn],
      z = Df * 0.62,
      y = -Df * 0.32,
      xa = -L + Df * 0.32,
      xb = L - Df * 0.32,
      r = 9;
    for (const x of [xa, xb]) {
      lathe(
        m,
        [x, 0, Df * 0.4],
        [0, 0, 1],
        [
          [0, r * 1.3],
          [z - Df * 0.4, r * 1.3],
        ],
        OUROY,
        6,
      );
      linha(
        m,
        [
          [x, 0, z],
          [x, y, z],
        ],
        r,
        OUROY,
      );
    }
    linha(
      m,
      [
        [xa, y, z],
        [-70, y, z],
      ],
      r,
      OUROY,
    );
    linha(
      m,
      [
        [70, y, z],
        [xb, y, z],
      ],
      r,
      OUROY,
    );
    c5350(at(m, [0, y, z]), 20.9, 140, 76, 20.5, 112, 54);
  }
}

// ---------------------------------------------------------------------------------------------
// Conjuntos redutores configuráveis
// ---------------------------------------------------------------------------------------------
export type Conjunto = "720" | "720-55" | "72S-H" | "72S-2B-H" | "720 + 720-55";
export type Arranjo =
  | "Ramal"
  | "Horizontal"
  | "Vertical"
  | "Ascendente"
  | "Descendente";
export interface EstOpts {
  arranjo: Arranjo;
  conj: Conjunto;
  dn: number;
  filtro: boolean;
  /** Ramais em paralelo (o catálogo mostra 2: um opera, o outro é reserva). */
  ramais: 1 | 2;
  /** Ramal de baixa vazão com redutora de ação direta (720 + 42LP), em ascendente/descendente. */
  lp42: boolean;
  /** Padrão: fluxo da direita para a esquerda; opcional: da esquerda para a direita. */
  padrao: boolean;
  /** Ramais de hidrômetro na prumada da zona (ascendente/descendente). */
  hidrometros: number;
}
/** Tem solenoide (ponto elétrico). */
export const temSolenoide = (c: Conjunto) =>
  c === "720-55" || c === "720 + 720-55";
/** Comprimento (face a face) do conjunto redutor. */
export const compConjunto = (dn: number, c: Conjunto) =>
  (c === "720" || c === "720-55" ? 1 : 2) * B720[dn].L;
/** Altura da caixa do ponto elétrico acima do eixo (mm). */
const alturaPonto = (dn: number) => B720[dn].H - B720[dn].R + 330;

/** Conjunto redutor entre flanges, centrado em x = 0, fluxo +x. */
export function conjunto(m: MB, dn: number, c: Conjunto) {
  if (c === "720") return b720(m, dn);
  if (c === "720-55") return b720(m, dn, { sol: true, ponto: alturaPonto(dn) });
  serie(
    m,
    dn,
    c === "720 + 720-55" ? "sol" : "wd",
    c === "72S-2B-H",
    alturaPonto(dn),
  );
}

/** Ramal: gaveta + [filtro Y] + conjunto + gaveta, de x = 0 a x = comprimento (retornado). */
export function ramal(m: MB, o: EstOpts, stub = 120): number {
  const dn = o.dn;
  let x = 0;
  tuboF(m, [0, 0, 0], [stub, 0, 0], dn, false, true);
  x = stub;
  const put = (L: number, f: (g: MB) => void) => {
    f(at(m, [x + L / 2, 0, 0]));
    x += L;
  };
  put(GAV[dn], (g) => gaveta(g, dn));
  if (o.filtro) put(YF[dn], (g) => filtroY(g, dn));
  put(compConjunto(dn, o.conj), (g) => conjunto(g, dn, o.conj));
  put(GAV[dn], (g) => gaveta(g, dn));
  tuboF(m, [x, 0, 0], [x + stub, 0, 0], dn, true, false);
  return x + stub;
}

/** Comprimento do ramal sem desenhar. */
export const ramalLen = (o: EstOpts, stub = 120) =>
  2 * stub +
  2 * GAV[o.dn] +
  (o.filtro ? YF[o.dn] : 0) +
  compConjunto(o.dn, o.conj);

const raio = (dn: number) => dn * 0.57;
const tubo = (m: MB, a: V, b: V, dn: number) =>
  tube(m, a, b, raio(dn), ACO, raio(dn), 32, false);

/** Estação horizontal: entrada desce à esquerda, ramais em paralelo, saída sobe à direita. */
function estHoriz(m: MB, o: EstOpts) {
  const dn = o.dn,
    r = raio(dn),
    dy = 650,
    Rc = curvaRec(dn);
  const ys = o.ramais === 2 ? [0, dy] : [0];
  const X0 = ramalLen(o) + r * 2.1;
  for (const y of ys) ramal(at(m, [r * 1.1, y, 0]), o);
  const top = ys[ys.length - 1] + 500;
  tubo(m, [0, top, 0], [0, Rc, 0], dn);
  curva(m, [0, 0, 0], [0, -1, 0], [1, 0, 0], dn);
  tubo(m, [X0, Rc, 0], [X0, top, 0], dn);
  curva(m, [X0, 0, 0], [1, 0, 0], [0, 1, 0], dn);
  if (o.ramais === 2) {
    te(m, [0, dy, 0], [0, 1, 0], [1, 0, 0], dn);
    te(m, [X0, dy, 0], [0, 1, 0], [-1, 0, 0], dn);
  }
}

/** Estação vertical: ramais ascendentes (filtro embaixo), coletor inferior e superior. */
function estVert(m: MB, o: EstOpts) {
  const dn = o.dn,
    r = raio(dn),
    Rc = curvaRec(dn);
  const dx = Math.max(620, DF[dn] * 3.2);
  const xs = o.ramais === 2 ? [0, dx] : [0];
  const H = ramalLen(o) + r * 1.1;
  for (const x of xs)
    ramal(at(m, [x, r * 1.1, 0], [0, 1, 0], [-1, 0, 0], [0, 0, 1]), o);
  const Y1 = H + r,
    xe = -500,
    xl = xs[xs.length - 1];
  tubo(m, [xe, Y1 + 400, 0], [xe, Rc, 0], dn);
  curva(m, [xe, 0, 0], [0, -1, 0], [1, 0, 0], dn);
  if (o.ramais === 2) {
    tubo(m, [xe + Rc, 0, 0], [dx - Rc, 0, 0], dn);
    curva(m, [dx, 0, 0], [1, 0, 0], [0, 1, 0], dn);
    te(m, [0, 0, 0], [1, 0, 0], [0, 1, 0], dn);
    curva(m, [dx, Y1, 0], [0, 1, 0], [-1, 0, 0], dn);
    tubo(m, [dx - Rc, Y1, 0], [0, Y1, 0], dn);
    te(m, [0, Y1, 0], [1, 0, 0], [0, -1, 0], dn);
  } else {
    tubo(m, [xe + Rc, 0, 0], [-Rc, 0, 0], dn);
    curva(m, [0, 0, 0], [1, 0, 0], [0, 1, 0], dn);
  }
  void xl;
  tubo(m, [0, Y1, 0], [0, Y1 + 400, 0], dn);
}

/** Instalação independente (NBR 5626): prumada principal → ramais → prumada da zona com hidrômetros e ventosa. */
function estZona(m: MB, o: EstOpts, asc: boolean) {
  const dn = o.dn,
    r = raio(dn),
    Rc = curvaRec(dn);
  const dy = Math.max(720, B720[dn].H + B720[dn].H1 + DF[dn] * 1.4);
  const ys = o.ramais === 2 ? [0, dy] : [0];
  const top = ys[ys.length - 1];
  for (const y of ys) ramal(at(m, [r * 1.1, y, 0]), o);
  const X0 = ramalLen(o) + r * 2.1;
  const yLP = o.lp42 ? -480 : 0;
  // prumada principal (x = 0), passa direto para as outras zonas
  tubo(m, [0, yLP - 600, 0], [0, top + 600, 0], dn);
  for (const y of ys) te(m, [0, y, 0], [0, 1, 0], [1, 0, 0], dn);
  if (o.lp42) {
    te(m, [0, yLP, 0], [0, 1, 0], [1, 0, 0], dn, 32);
    ramal42(at(m, [r, yLP, 0]), X0 - 2 * r);
  }
  const yLow = yLP;
  const n = Math.max(0, Math.round(o.hidrometros));
  const passo = 160;
  if (asc) {
    const yTop = top + 300 + n * passo + 200;
    curva(m, [X0, yLow, 0], [1, 0, 0], [0, 1, 0], dn);
    tubo(m, [X0, yLow + Rc, 0], [X0, yTop, 0], dn);
    for (const y of ys)
      if (y !== yLow) te(m, [X0, y, 0], [0, 1, 0], [-1, 0, 0], dn);
    for (let k = 0; k < n; k++) {
      const y = top + 300 + k * passo;
      te(m, [X0, y, 0], [0, 1, 0], [1, 0, 0], dn, 25);
      ramalHid(m, [X0 + r, y, 0], 1);
    }
    ventosa(m, [X0, yTop, 0]);
  } else {
    const yBot = yLow - 300 - n * passo - 100;
    tubo(m, [X0, yBot, 0], [X0, top + 200, 0], dn);
    for (const y of [...ys, ...(o.lp42 ? [yLP] : [])])
      te(m, [X0, y, 0], [0, 1, 0], [-1, 0, 0], dn);
    ventosa(m, [X0, top + 200, 0]);
    for (let k = 0; k < n; k++) {
      const y = yLow - 300 - k * passo;
      te(m, [X0, y, 0], [0, 1, 0], [1, 0, 0], dn, 25);
      ramalHid(m, [X0 + r, y, 0], 1);
    }
    curva(m, [X0, yBot - Rc, 0], [0, -1, 0], [1, 0, 0], dn);
  }
}

/** Conjunto completo conforme as opções. Montagem padrão: espelhado (fluxo da direita para a esquerda). */
export function estacao(m: MB, o: EstOpts) {
  const g = o.padrao ? at(m, [0, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1]) : m;
  switch (o.arranjo) {
    case "Ramal":
      ramal(g, o);
      return;
    case "Horizontal":
      return estHoriz(g, o);
    case "Vertical":
      return estVert(g, o);
    case "Ascendente":
      return estZona(g, o, true);
    case "Descendente":
      return estZona(g, o, false);
  }
}
