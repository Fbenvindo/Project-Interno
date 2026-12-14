// Modelos 3D das peças genéricas da biblioteca (luminárias, louças, terminais de ar, incêndio,
// telecom e pontos), no lugar da caixa/cilindro simples. Cada modelo ocupa exatamente o tamanho do
// componente (mm), centrado na origem: X largura, Y para cima, Z para fora da parede (itens de teto:
// a face do forro em +Y). Assim a posição, as cotas e as interferências seguem como antes, e a planta
// real (que projeta as peças do 3D) mostra a peça como ela é.

import { defaultAssembly, supportsAssembly } from "./devices";
import {
  disc,
  HBuilder,
  lathe,
  tube,
  type C,
  type MB,
  type P,
  type V,
} from "./hidr/geo";
import type { ComponentDef, ComponentMesh } from "./library";

const BR: C = [246, 246, 244]; // branco (louça, plástico)
const BR2: C = [226, 228, 230]; // branco sombreado
const LOU: C = [240, 240, 236];
const AL: C = [196, 200, 206]; // alumínio
const AL2: C = [150, 156, 164];
const DIF: C = [252, 252, 240]; // difusor de luz
const INOX: C = [200, 204, 210];
const CROMO: C = [214, 218, 224];
const VERM: C = [200, 36, 36];
const VERM2: C = [160, 26, 26];
const VIDRO: C = [190, 214, 226];
const PRETO: C = [50, 50, 54];
const PVC: C = [242, 236, 222];
const AF: C = [64, 140, 214]; // ponto de água fria (azul)
const AQ: C = [214, 82, 64]; // água quente (vermelho)
const ESG: C = [224, 224, 224];
const GAS: C = [236, 190, 40];

type Size = [number, number, number];
type Build = (m: MB, w: number, d: number, h: number) => void;

/** Loft de elipses horizontais: anéis [y, cz, rx, rz] (centro em x = 0). */
function oval(
  m: MB,
  rings: [number, number, number, number][],
  col: C,
  capBottom = true,
  capTop = true,
  n = 40,
) {
  const ring = ([y, cz, rx, rz]: [number, number, number, number]) =>
    Array.from({ length: n }, (_, i): V => {
      const t = (i / n) * Math.PI * 2;
      return [rx * Math.cos(t), y, cz + rz * Math.sin(t)];
    });
  const R = rings.map(ring);
  for (let k = 0; k + 1 < R.length; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.quad(R[k][i], R[k][j], R[k + 1][j], R[k + 1][i], col);
    }
  const cap = (k: number) => {
    const [y, cz] = rings[k];
    for (let i = 0; i < n; i++)
      m.tri([0, y, cz], R[k][i], R[k][(i + 1) % n], col);
  };
  if (capBottom) cap(0);
  if (capTop) cap(R.length - 1);
}

/** Moldura retangular (vista de cima) entre o contorno externo e o interno, de y0 a y1. */
function frame(
  m: MB,
  [x0, z0, x1, z1]: number[],
  [i0, j0, i1, j1]: number[],
  y0: number,
  y1: number,
  col: C,
) {
  m.box([x0, y0, z0], [x1, y1, j0], col);
  m.box([x0, y0, j1], [x1, y1, z1], col);
  m.box([x0, y0, j0], [i0, y1, j1], col);
  m.box([i1, y0, j0], [x1, y1, j1], col);
}

const Y: V = [0, 1, 0];
const Z: V = [0, 0, 1];

const MODELS: Record<string, Build> = {
  // ---- Iluminação ----------------------------------------------------------------------------
  "lum-embutir-6060": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Aba no forro, corpo embutido acima, difusor e aletas na face de baixo.
    frame(
      m,
      [-x, -z, x, z],
      [-x + 15, -z + 15, x - 15, z - 15],
      -y,
      -y + 8,
      BR,
    );
    m.box([-x + 15, -y + 2, -z + 15], [x - 15, -y + 4, z - 15], DIF);
    m.box([-x + 25, -y + 8, -z + 25], [x - 25, y - 6, z - 25], AL);
    m.box([-x + 60, y - 6, -z + 60], [x - 60, y, z - 60], AL2); // reator/driver
    for (const s of [-1, 1]) {
      m.box([-x + 15, -y + 4, s * 2 - 6], [x - 15, -y + 10, s * 2 + 6], BR2);
      m.box([s * 2 - 6, -y + 4, -z + 15], [s * 2 + 6, -y + 10, z - 15], BR2);
    }
  },
  "lum-sobrepor-300": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    // Base no forro e cúpula descendo.
    lathe(
      m,
      [0, y, 0],
      [0, -1, 0],
      [
        [0, r * 0.82],
        [h * 0.2, r * 0.9],
        [h * 0.25, r],
        [h * 0.55, r * 0.97],
        [h * 0.85, r * 0.85],
        [h, r * 0.6],
      ] as P[],
      DIF,
    );
    tube(m, [0, y, 0], [0, y - h * 0.2, 0], r * 0.84, BR);
  },
  "lum-linear-1200": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x + 6, -y + 8, -z], [x - 6, y, z], AL);
    m.box([-x + 6, -y, -z + 12], [x - 6, -y + 8, z - 12], DIF);
    for (const s of [-1, 1])
      m.box([s > 0 ? x - 6 : -x, -y, -z], [s > 0 ? x : -x + 6, y, z], AL2);
    m.box([-x + 6, y - 3, -z + 20], [x - 6, y, z - 20], AL2);
  },
  arandela: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x * 0.5, -y * 0.6, -z], [x * 0.5, y * 0.6, -z + 12], BR2); // base na parede
    // Cúpula meio-cilindro aberta para cima e para baixo.
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      const P0: V = [x * Math.cos(a0), 0, -z + 12 + (d - 12) * Math.sin(a0)];
      const P1: V = [x * Math.cos(a1), 0, -z + 12 + (d - 12) * Math.sin(a1)];
      m.quad(
        [P0[0], -y, P0[2]],
        [P1[0], -y, P1[2]],
        [P1[0], y, P1[2]],
        [P0[0], y, P0[2]],
        DIF,
      );
    }
  },
  emergencia: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x, -y, -z], [x, y, z - 8], BR);
    m.box([-x + 20, -y + 10, z - 8], [x - 20, y - 10, z], DIF);
    m.box([x - 18, y - 16, z - 9], [x - 10, y - 8, z + 1], [40, 170, 60]); // LED de carga
  },

  // ---- Elétrica / telecom ------------------------------------------------------------------
  "tomada-piso": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x + 8, -y, -z + 8], [x - 8, y - 4, z - 8], [120, 120, 124]);
    frame(m, [-x, -z, x, z], [-x + 8, -z + 8, x - 8, z - 8], y - 4, y, INOX);
    tube(m, [0, y - 4, 0], [0, y, 0], Math.min(x, z) - 16, INOX); // tampa
    m.box([-14, y, -3], [14, y + 0.5, 3], AL2);
  },
  "access-point": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    lathe(
      m,
      [0, y, 0],
      [0, -1, 0],
      [
        [0, r * 0.7],
        [h * 0.25, r],
        [h * 0.75, r * 0.96],
        [h, r * 0.75],
      ] as P[],
      BR,
    );
    disc(m, [0, -y - 0.3, 0], [0, -1, 0], 6, [60, 140, 220], 16);
  },
  "camera-cftv": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    lathe(
      m,
      [0, y, 0],
      [0, -1, 0],
      [
        [0, r],
        [h * 0.35, r],
      ] as P[],
      BR,
    );
    const dome: P[] = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 8) * (Math.PI / 2);
      return [
        h * 0.35 + h * 0.65 * Math.sin(a),
        r * 0.88 * Math.cos(a) + 0.5,
      ] as P;
    });
    lathe(m, [0, y, 0], [0, -1, 0], dome, [70, 74, 80]);
  },

  // ---- Incêndio ------------------------------------------------------------------------------
  "sprinkler-pendente": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    lathe(
      m,
      [0, y, 0],
      [0, -1, 0],
      [
        [0, r * 0.75],
        [6, r * 0.75],
        [6, r * 0.35],
        [h * 0.3, r * 0.3],
      ] as P[],
      CROMO,
    ); // canopla + rosca
    // Braços do quadro, bulbo vermelho e defletor.
    for (const s of [-1, 1])
      tube(
        m,
        [s * r * 0.3, y - h * 0.3, 0],
        [s * r * 0.18, -y + 8, 0],
        2.5,
        LAT_C,
      );
    tube(m, [0, y - h * 0.32, 0], [0, -y + 12, 0], 3.5, VERM);
    disc(m, [0, -y + 6, 0], Y, r, LAT_C, 24);
    disc(m, [0, -y + 6, 0], [0, -1, 0], r, LAT_C, 24);
  },
  "detector-fumaca": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    lathe(
      m,
      [0, y, 0],
      [0, -1, 0],
      [
        [0, r],
        [h * 0.3, r],
        [h * 0.35, r * 0.9],
        [h * 0.8, r * 0.86],
        [h, r * 0.55],
      ] as P[],
      BR,
    );
    disc(m, [0, -y - 0.3, 0], [0, -1, 0], 4, VERM, 12);
  },
  "acionador-manual": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x, -y, -z], [x, y, z - 4], VERM);
    m.box([-x * 0.65, -y * 0.65, z - 4], [x * 0.65, y * 0.65, z], BR); // vidro/elemento frangível
    m.box([-x * 0.2, -y * 0.2, z], [x * 0.2, y * 0.2, z + 0.5], PRETO);
  },
  sirene: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x, -y, -z], [x, y, z - 25], VERM);
    lathe(
      m,
      [0, y * 0.25, z - 25],
      Z,
      [
        [0, x * 0.75],
        [12, x * 0.7],
        [25, x * 0.45],
      ] as P[],
      VERM2,
    );
    m.box([-x * 0.6, -y + 8, z - 25], [x * 0.6, -y * 0.25, z - 15], VIDRO); // estroboscópio
  },
  "abrigo-hidrante": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    m.box([-x, -y, -z], [x, y, z - 20], VERM);
    // Porta: moldura, visor de vidro e puxador.
    m.box([-x + 10, -y + 10, z - 20], [x - 10, y - 10, z - 6], VERM2);
    m.box([-x + 80, -y + 120, z - 6], [x - 80, y - 60, z - 2], VIDRO);
    m.box([x - 50, -40, z - 6], [x - 30, 40, z], CROMO);
    // Mangueira enrolada vista pelo visor.
    tube(
      m,
      [0, 40, z - 60],
      [0, 40, z - 22],
      Math.min(x, y) * 0.55,
      [222, 206, 170],
    );
  },

  // ---- Hidráulica ----------------------------------------------------------------------------
  "bacia-sanitaria": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Encosto junto à parede (-Z), pé e bacia oval, assento e tampa.
    const zb = -z + 170; // frente do encosto
    m.box([-x * 0.78, -y, -z], [x * 0.78, y - 30, zb], LOU);
    const cz = (zb - 60 + z) / 2;
    const rz = (z - (zb - 60)) / 2;
    oval(
      m,
      [
        [-y, cz + 10, x * 0.55, rz * 0.55],
        [-y + h * 0.35, cz + 5, x * 0.6, rz * 0.62],
        [y - 45, cz, x * 0.95, rz * 0.95],
        [y - 30, cz, x, rz],
      ],
      LOU,
      true,
      false,
    );
    // Assento e tampa abaixada.
    oval(
      m,
      [
        [y - 30, cz, x, rz],
        [y - 12, cz, x, rz],
      ],
      BR,
      false,
      false,
    );
    oval(
      m,
      [
        [y - 12, cz, x * 0.98, rz * 0.98],
        [y, cz, x * 0.94, rz * 0.94],
      ],
      BR,
      false,
      true,
    );
    m.box([-x * 0.5, y - 30, -z + 20], [x * 0.5, y - 10, zb - 20], LOU); // tampo do encosto
  },
  lavatorio: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Cuba oval suspensa, borda plana e torneira de mesa.
    const cz = 10;
    oval(
      m,
      [
        [-y, cz, x * 0.5, z * 0.45],
        [-y + h * 0.4, cz, x * 0.8, z * 0.75],
        [y - 20, cz, x * 0.98, z * 0.88],
      ],
      LOU,
      true,
      false,
    );
    m.box([-x, y - 20, -z], [x, y - 2, -z + 70], LOU); // dorso na parede
    // Borda com a cuba aberta (anel) e o fundo interno.
    oval(
      m,
      [
        [y - 20, cz, x * 0.98, z * 0.88],
        [y - 2, cz, x * 0.98, z * 0.88],
      ],
      LOU,
      false,
      false,
    );
    oval(
      m,
      [
        [y - 2, cz, x * 0.98, z * 0.88],
        [y - 2, cz + 15, x * 0.78, z * 0.62],
      ],
      LOU,
      false,
      false,
    );
    oval(
      m,
      [
        [y - 2, cz + 15, x * 0.78, z * 0.62],
        [-y + 30, cz + 15, x * 0.5, z * 0.38],
      ],
      BR2,
      false,
      true,
    );
    tube(m, [0, y - 2, -z + 35], [0, y, -z + 35], 26, CROMO);
    tube(m, [0, y - 9, -z + 35], [0, y - 9, -z + 120], 9, CROMO);
  },
  "pia-cozinha": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    const cx = -x * 0.25;
    const [ix0, ix1, iz0, iz1] = [cx - 250, cx + 250, -z + 90, z - 70];
    // Bancada com o recorte da cuba, cuba de inox e torneira.
    frame(
      m,
      [-x, -z, x, z],
      [ix0, iz0, ix1, iz1],
      y - 55,
      y - 25,
      [214, 206, 192],
    );
    frame(
      m,
      [ix0, iz0, ix1, iz1],
      [ix0 + 12, iz0 + 12, ix1 - 12, iz1 - 12],
      y - 55,
      y - 25.5,
      INOX,
    );
    m.box([ix0 + 12, -y, iz0 + 12], [ix1 - 12, -y + 4, iz1 - 12], INOX);
    for (const [a, b] of [
      [
        [ix0 + 12, -y, iz0 + 8],
        [ix1 - 12, y - 55, iz0 + 12],
      ],
      [
        [ix0 + 12, -y, iz1 - 12],
        [ix1 - 12, y - 55, iz1 - 8],
      ],
      [
        [ix0 + 8, -y, iz0 + 12],
        [ix0 + 12, y - 55, iz1 - 12],
      ],
      [
        [ix1 - 12, -y, iz0 + 12],
        [ix1 - 8, y - 55, iz1 - 12],
      ],
    ] as [V, V][])
      m.box(a, b, INOX);
    disc(m, [cx, -y + 4.5, (iz0 + iz1) / 2], Y, 45, AL2, 24);
    tube(m, [cx, y - 25, -z + 45], [cx, y - 20, -z + 45], 28, CROMO);
    tube(m, [cx, y - 20, -z + 45], [cx, y - 10, -z + 45], 10, CROMO);
    tube(m, [cx, y - 10, -z + 45], [cx, y - 10, -z + 230], 10, CROMO);
  },
  chuveiro: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Canopla na parede, braço e crivo redondo.
    disc(m, [0, y * 0.4, -z], Z, Math.min(x, 30), CROMO, 24);
    tube(m, [0, y * 0.4, -z], [0, y * 0.4, z - x - 10], 10, CROMO);
    lathe(
      m,
      [0, y, z - x],
      [0, -1, 0],
      [
        [0, 14],
        [h * 0.35, x * 0.95],
        [h * 0.6, x],
        [h * 0.75, x],
      ] as P[],
      CROMO,
    );
    disc(m, [0, y - h * 0.75, z - x], [0, -1, 0], x * 0.9, AL2, 32);
  },
  "registro-gaveta": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Canopla, haste e volante cromados.
    disc(m, [0, 0, -z], Z, x * 0.95, CROMO, 32);
    lathe(
      m,
      [0, 0, -z],
      Z,
      [
        [0, x * 0.95],
        [d * 0.25, x * 0.7],
        [d * 0.45, 9],
      ] as P[],
      CROMO,
    );
    tube(m, [0, 0, -z + d * 0.45], [0, 0, z - 14], 7, CROMO);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      tube(
        m,
        [-Math.cos(a) * x * 0.9, -Math.sin(a) * y * 0.9, z - 8],
        [Math.cos(a) * x * 0.9, Math.sin(a) * y * 0.9, z - 8],
        5,
        CROMO,
      );
    }
    tube(m, [0, 0, z - 14], [0, 0, z], 12, CROMO);
  },
  "ponto-agua-fria": (m, w, d) => stub(m, w, d, AF),
  "ponto-agua-quente": (m, w, d) => stub(m, w, d, AQ),
  "saida-esgoto-parede": (m, w, d) => stub(m, w, d, ESG),
  "ponto-gas": (m, w, d) => stub(m, w, d, GAS),
  "ponto-esgoto": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    // Ponta do tubo no piso, com a bolsa.
    tube(m, [0, -y, 0], [0, y, 0], r * 0.72, ESG);
    tube(m, [0, y - 8, 0], [0, y, 0], r, ESG);
    disc(m, [0, y + 0.2, 0], Y, r * 0.6, [90, 90, 94], 32);
  },
  "ralo-sifonado": (m, w, _d, h) => {
    const r = w / 2;
    const y = h / 2;
    tube(m, [0, -y, 0], [0, y - 4, 0], r * 0.95, PVC);
    disc(m, [0, y - 4, 0], Y, r, PVC, 40, r * 0.82);
    // Grelha: aro e barras.
    for (let k = -3; k <= 3; k++) {
      const zz = (k / 3.6) * r * 0.8;
      const hw = Math.sqrt(Math.max(0, (r * 0.82) ** 2 - zz * zz));
      m.box([-hw, y - 4, zz - 2.5], [hw, y, zz + 2.5], INOX);
    }
  },

  // ---- Ar-condicionado / ventilação ------------------------------------------------------------
  "difusor-6060": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Face no forro com quadros escalonados e colarinho redondo para o duto flexível.
    const steps = [0, 70, 130, 180];
    steps.forEach((s, i) => {
      const t = steps[i + 1] ?? s + 40;
      frame(
        m,
        [-x + s, -z + s, x - s, z - s],
        [-x + t, -z + t, x - t, z - t],
        -y,
        -y + 6 + i * 4,
        i % 2 ? BR2 : BR,
      );
    });
    m.box([-x + 220, -y, -z + 220], [x - 220, -y + 18, z - 220], BR);
    m.box([-x + 20, -y + 6, -z + 20], [x - 20, -y + 22, z - 20], AL);
    tube(m, [0, -y + 22, 0], [0, y, 0], Math.min(x, z) * 0.42, AL);
  },
  "grelha-retorno": (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    frame(
      m,
      [-x, -z, x, z],
      [-x + 25, -z + 25, x - 25, z - 25],
      -y,
      -y + 10,
      BR,
    );
    const n = Math.max(4, Math.round((d - 50) / 18));
    for (let i = 0; i < n; i++) {
      const zz = -z + 25 + ((i + 0.5) * (d - 50)) / n;
      m.box([-x + 25, -y + 2, zz - 2], [x - 25, -y + 22, zz + 2], BR2);
    }
    m.box([-x + 25, y - 6, -z + 25], [x - 25, y, z - 25], AL); // plenum
    frame(
      m,
      [-x + 25, -z + 25, x - 25, z - 25],
      [-x + 27, -z + 27, x - 27, z - 27],
      -y + 10,
      y,
      AL,
    );
  },
  exaustor: (m, w, d, h) => {
    const [x, z, y] = [w / 2, d / 2, h / 2];
    // Corpo embutido na parede e a moldura com venezianas na face.
    tube(m, [0, 0, -z], [0, 0, z - 20], Math.min(x, y) * 0.75, BR2);
    m.box([-x, -y, z - 20], [x, y, z - 12], BR);
    for (let i = 0; i < 6; i++) {
      const yy = -y + 25 + (i * (h - 50)) / 5;
      m.box([-x + 20, yy - 4, z - 12], [x - 20, yy + 4, z], BR2);
    }
  },
};

const LAT_C: C = [196, 160, 70];

/** Ponto de água/esgoto/gás na parede: ponta do tubo saindo com a conexão de rosca. */
function stub(m: MB, w: number, d: number, col: C) {
  const r = w / 2;
  const z = d / 2;
  tube(m, [0, 0, -z], [0, 0, z], r * 0.62, col);
  tube(m, [0, 0, z - 18], [0, 0, z], r, col, r, 6); // sextavado
  disc(m, [0, 0, z + 0.2], Z, r * 0.45, [80, 80, 84], 24);
}

const CACHE = new Map<string, ComponentMesh | null>();

/** Modelo da peça genérica no tamanho dela (mm), ou undefined se o componente não tem modelo aqui. */
export function genericMesh(
  def: Pick<ComponentDef, "id" | "size">,
  size: Size = def.size,
): ComponentMesh | undefined {
  const f = MODELS[def.id];
  if (!f) return undefined;
  const key = `${def.id}|${size.join("x")}`;
  if (!CACHE.has(key)) {
    const b = new HBuilder();
    f(b, size[0], size[1], size[2]);
    const mesh = b.build();
    CACHE.set(key, mesh.positions.length ? mesh : null);
  }
  return CACHE.get(key) ?? undefined;
}

/** Componentes com modelo genérico (para os testes e a biblioteca). */
export const GENERIC_MODEL_IDS = Object.keys(MODELS);

/** Pontos de caixa (tomadas, interruptores…) sem montagem: a montagem padrão 4×2. */
export function defaultAssemblyOf(def: ComponentDef) {
  return supportsAssembly(def) ? defaultAssembly(def) : null;
}
