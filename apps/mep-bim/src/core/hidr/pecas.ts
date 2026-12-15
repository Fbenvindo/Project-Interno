// Peças sanitárias com os pontos de água fria (azul), quente (vermelho) e esgoto (marrom) nas alturas
// usuais (NBR 5626/8160 e catálogos Deca). Parede em z = 0 (a peça avança em +z), piso em y = 0.
import { arc, CR, CR2, tube, type C, type MB, type V } from "./geo";
const LOU: C = [250, 250, 248],
  LOU2: C = [236, 236, 234],
  INOX: C = [196, 200, 206],
  GRANITO: C = [96, 92, 90],
  MAQ: C = [244, 245, 247],
  MAQ2: C = [60, 64, 70];
const AF: C = [40, 110, 225],
  AQ: C = [225, 55, 45],
  ES: C = [125, 78, 38];
type Ring = [number, number, number, number, number]; // y, cx, cz, rx, rz
/** Sólido por anéis elípticos empilhados (louças). */
function loft(
  m: MB,
  rings: Ring[],
  col: C,
  capTop = true,
  capBot = true,
  n = 40,
) {
  const pts = rings.map(([y, cx, cz, rx, rz]) =>
    Array.from({ length: n }, (_, i): V => {
      const t = (i / n) * Math.PI * 2;
      return [cx + rx * Math.cos(t), y, cz + rz * Math.sin(t)];
    }),
  );
  for (let r = 0; r + 1 < pts.length; r++)
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      m.quad(pts[r][k], pts[r][j], pts[r + 1][j], pts[r + 1][k], col);
    }
  const cap = (ri: number, c2: C) => {
    const [y, cx, cz] = rings[ri];
    for (let k = 0; k < n; k++)
      m.tri([cx, y, cz], pts[ri][k], pts[ri][(k + 1) % n], c2);
  };
  if (capBot) cap(0, col);
  if (capTop) cap(rings.length - 1, col);
}
const RAD: Record<string, number> = {
  '½"': 10,
  '¾"': 13,
  '1¼"': 21,
  "DN 40": 20,
  "DN 50": 25,
  "DN 100": 55,
};
/** Ponto na parede (z=0): toco saindo da parede + anel + cota vertical até o piso. */
export type TipoPonto = "AF" | "AQ" | "ES";
/** Ponto de ligação da peça (mm, eixos locais da peça; parede em z = 0, piso em y = 0). */
export interface PontoPeca {
  tipo: TipoPonto;
  /** Bitola ("½\"", "DN 100"...). */
  bitola: string;
  pos: V;
  /** Na parede ou no piso. */
  em: "parede" | "piso";
}
let coletor: PontoPeca[] | null = null;
const tipoDe = (c: C): TipoPonto => (c === AF ? "AF" : c === AQ ? "AQ" : "ES");
/** Pontos de ligação de uma peça (lidos do próprio desenho). */
export function pontosPeca(p: Peca3D): PontoPeca[] {
  coletor = [];
  const nada = { tri() {}, quad() {}, box() {} };
  try {
    p.build(nada);
    return coletor;
  } finally {
    coletor = null;
  }
}
function wpt(m: MB, x: number, y: number, kind: C, bit: string) {
  const r = RAD[bit];
  coletor?.push({
    tipo: tipoDe(kind),
    bitola: bit,
    pos: [x, y, 0],
    em: "parede",
  });
  tube(m, [x, y, -20], [x, y, 45], r + 3, kind);
  tube(m, [x, y, 45], [x, y, 58], r + 12, kind);
}
/** Ponto de esgoto no piso (eixo a z da parede): tubo descendo + anel no nível do piso. */
function fpt(m: MB, x: number, z: number, bit: string) {
  const r = RAD[bit];
  coletor?.push({ tipo: "ES", bitola: bit, pos: [x, 0, z], em: "piso" });
  tube(m, [x, -80, z], [x, 8, z], r, ES);
  tube(m, [x, 0, z], [x, 14, z], r + 10, ES);
}
function flex(m: MB, a: V, b: V, c: V = [190, 194, 200]) {
  tube(m, a, b, 5, c);
}
function torneiraMesa(m: MB, x: number, y: number, z: number) {
  tube(m, [x, y, z], [x, y + 140, z], 16, CR);
  arc(
    m,
    [x, y + 140, z + 60],
    [0, 0, -1],
    [0, 1, 0],
    60,
    0,
    Math.PI / 2,
    12,
    CR,
    10,
    20,
  );
  tube(m, [x, y + 200, z + 60], [x, y + 200, z + 110], 12, CR);
}
function torneiraParede(m: MB, x: number, y: number, bica = 200) {
  tube(m, [x, y, 0], [x, y, 25], 28, CR);
  tube(m, [x, y, 25], [x, y, 70], 16, CR);
  tube(m, [x, y + 15, 60], [x, y + 70, 60], 8, CR2);
  tube(m, [x, y, 70], [x, y - 20, bica], 11, CR);
}
function sifao(m: MB, x: number, yTop: number, zTop: number, yOut: number) {
  tube(m, [x, yTop, zTop], [x, yOut - 60, zTop], 16, CR);
  tube(m, [x, yOut - 140, zTop], [x, yOut - 40, zTop], 34, CR); // copo
  tube(m, [x, yOut, zTop], [x, yOut, 0], 16, CR);
}
/** Desenha só os pontos (tocos de ligação), sem a peça: menu "Pontos" da hidráulica. */
export function desenharPontos(m: MB, pontos: PontoPeca[]) {
  for (const q of pontos) {
    if (q.em === "piso") fpt(m, q.pos[0], q.pos[2], q.bitola);
    else wpt(m, q.pos[0], q.pos[1], q.tipo === "AF" ? AF : q.tipo === "AQ" ? AQ : ES, q.bitola);
  }
}

/**
 * Pontos de uma peça com ou sem água quente: sem, tira os de AQ; com, acrescenta um AQ ao lado
 * de cada AF de consumo que não tenha (200 mm, para o lado livre), na mesma altura e bitola.
 */
export function pontosComAQ(pontos: PontoPeca[], aq: boolean): PontoPeca[] {
  if (!aq) return pontos.filter((q) => q.tipo !== "AQ");
  if (pontos.some((q) => q.tipo === "AQ")) return pontos;
  const out = [...pontos];
  for (const q of pontos.filter((x) => x.tipo === "AF" && x.em === "parede")) {
    const livre = (dx: number) => !pontos.some((o) => o !== q && Math.abs(o.pos[0] - (q.pos[0] + dx)) < 120 && Math.abs(o.pos[1] - q.pos[1]) < 150);
    const dx = livre(200) ? 200 : -200;
    out.push({ ...q, tipo: "AQ", pos: [q.pos[0] + dx, q.pos[1], q.pos[2]] });
  }
  return out;
}

export interface Peca3D {
  id: string;
  label: string;
  /** Descrição dos pontos (alturas usuais). */
  name: string;
  cam?: number[];
  zoom?: number;
  build: (m: MB) => void;
}
export const PECAS_3D: Peca3D[] = [
  {
    id: "bacia-caixa-acoplada",
    label: "Bacia com caixa acoplada",
    cam: [-0.55, 0.45, 1],
    name: 'Bacia c/ caixa acoplada — AF ½" a 0,20 m (0,15 à esq. do eixo) · ESG DN 100 no piso a 0,30 m da parede',
    build: (m) => {
      wpt(m, -150, 200, AF, '½"');
      fpt(m, 0, 300, "DN 100");
      loft(
        m,
        [
          [0, 0, 330, 115, 150],
          [180, 0, 370, 150, 220],
          [370, 0, 390, 180, 265],
          [385, 0, 390, 182, 268],
        ],
        LOU,
      );
      loft(
        m,
        [
          [385, 0, 395, 182, 268],
          [405, 0, 395, 180, 262],
        ],
        LOU2,
      );
      m.box([-185, 400, 40], [185, 760, 200], LOU);
      m.box([-190, 760, 36], [190, 780, 204], LOU2);
      m.box([-150, 330, 60], [150, 400, 200], LOU);
      tube(m, [-30, 780, 120], [-30, 792, 120], 18, CR);
      flex(m, [-150, 200, 40], [-150, 200, 110]);
      flex(m, [-150, 200, 110], [-150, 400, 110]);
    },
  },
  {
    id: "bacia-valvula-descarga",
    label: "Bacia com válvula de descarga",
    name: 'Bacia c/ válvula de descarga — AF 1¼" a 1,10 m · ESG DN 100 no piso a 0,30 m',
    build: (m) => {
      wpt(m, 0, 1100, AF, '1¼"');
      fpt(m, 0, 300, "DN 100");
      loft(
        m,
        [
          [0, 0, 330, 115, 150],
          [180, 0, 370, 150, 220],
          [370, 0, 390, 180, 265],
          [385, 0, 390, 182, 268],
        ],
        LOU,
      );
      loft(
        m,
        [
          [385, 0, 395, 182, 268],
          [405, 0, 395, 180, 262],
        ],
        LOU2,
      );
      m.box([-150, 300, 40], [150, 400, 200], LOU);
      m.box([-80, 1030, 0], [80, 1170, 12], CR);
      tube(m, [0, 1100, 12], [0, 1100, 40], 30, CR2); // acabamento da válvula
      tube(m, [0, 1080, 40], [0, 1080, 90], 19, CR);
      tube(m, [0, 1080, 90], [0, 420, 90], 19, CR); // tubo de ligação
    },
  },
  {
    id: "lavatorio-suspenso",
    label: "Lavatório suspenso com torneira de mesa",
    name: 'Lavatório suspenso + torneira de mesa — AF/AQ ½" a 0,60 m (±0,10) · ESG DN 40 na parede a 0,50 m',
    build: (m) => {
      wpt(m, -100, 600, AF, '½"');
      wpt(m, 100, 600, AQ, '½"');
      wpt(m, 0, 500, ES, "DN 40");
      loft(
        m,
        [
          [700, 0, 220, 120, 100],
          [780, 0, 230, 210, 170],
          [850, 0, 230, 250, 205],
        ],
        LOU,
        false,
        true,
      );
      m.box([-260, 830, 0], [260, 850, 60], LOU);
      loft(
        m,
        [
          [850, 0, 230, 250, 205],
          [835, 0, 235, 215, 170],
        ],
        LOU2,
        false,
        false,
      );
      torneiraMesa(m, 0, 850, 70);
      flex(m, [-100, 600, 40], [-40, 850, 70]);
      flex(m, [100, 600, 40], [40, 850, 70]);
      sifao(m, 0, 700, 220, 500);
      tube(m, [0, 500, 220], [0, 500, 40], 16, CR);
    },
  },
  {
    id: "pia-cozinha-bancada",
    label: "Pia de cozinha (bancada e cuba inox)",
    name: 'Pia de cozinha (bancada + cuba inox) — AF ½" a 1,10 m (bica de parede) · ESG DN 50 a 0,60 m',
    build: (m) => {
      wpt(m, 0, 1100, AF, '½"');
      wpt(m, 150, 600, ES, "DN 50");
      const t = 920;
      m.box([-600, t - 30, 0], [-250, t, 550], GRANITO);
      m.box([250, t - 30, 0], [600, t, 550], GRANITO);
      m.box([-250, t - 30, 0], [250, t, 90], GRANITO);
      m.box([-250, t - 30, 490], [250, t, 550], GRANITO);
      m.box([-245, t - 200, 95], [245, t - 190, 485], INOX); // fundo da cuba
      for (const [a, b] of [
        [
          [-250, t - 200, 90],
          [-245, t - 30, 490],
        ],
        [
          [245, t - 200, 90],
          [250, t - 30, 490],
        ],
        [
          [-250, t - 200, 90],
          [250, t - 30, 95],
        ],
        [
          [-250, t - 200, 485],
          [250, t - 30, 490],
        ],
      ] as [V, V][])
        m.box(a, b, INOX);
      torneiraParede(m, 0, 1100, 260);
      sifao(m, 150, t - 200, 290, 600);
      tube(m, [150, 600, 290], [150, 600, 40], 16, CR);
    },
  },
  {
    id: "tanque-coluna",
    label: "Tanque de louça com coluna",
    name: 'Tanque (louça, com coluna) — AF ¾" a 1,15 m (torneira de parede) · ESG DN 40 a 0,55 m',
    build: (m) => {
      wpt(m, 0, 1150, AF, '¾"');
      wpt(m, 120, 550, ES, "DN 40");
      m.box([-120, 0, 160], [120, 600, 360], LOU2);
      m.box([-300, 600, 20], [300, 880, 560], LOU);
      m.box([-270, 700, 50], [270, 881, 420], [225, 225, 222]); // bacia do tanque
      m.box([-270, 860, 420], [270, 881, 540], [236, 236, 230]); // esfregador
      torneiraParede(m, 0, 1150, 220);
      tube(m, [120, 600, 200], [120, 550, 200], 16, CR);
      tube(m, [120, 550, 200], [120, 550, 40], 16, CR);
    },
  },
  {
    id: "chuveiro-registros",
    label: "Chuveiro com registros",
    zoom: 3.4,
    cam: [0.55, 0.3, 1],
    name: "Chuveiro (box + ralo sifonado) — ponto do chuveiro 2,20 m · registros AF/AQ a 1,10 m · ralo DN 40 no piso",
    build: (m) => {
      wpt(m, 0, 2200, AF, '½"');
      wpt(m, -100, 1100, AF, '¾"');
      wpt(m, 100, 1100, AQ, '¾"');
      tube(m, [0, 2200, 0], [0, 2200, 300], 12, CR);
      tube(m, [0, 2200, 300], [0, 2140, 330], 12, CR);
      tube(m, [0, 2120, 330], [0, 2160, 330], 95, CR, 85, 40);
      for (const x of [-100, 100]) {
        tube(m, [x, 1100, 0], [x, 1100, 8], 38, CR, 36, 40);
        tube(m, [x, 1100, 8], [x, 1100, 55], 12, CR);
        tube(m, [x - 35, 1100, 55], [x + 35, 1100, 55], 7, CR2);
      }
      // ralo sifonado (grelha 150 + corpo abaixo do piso)
      m.box([-75, 0, 425], [75, 6, 575], CR);
      for (let i = -3; i <= 3; i++)
        m.box([i * 18 - 3, 6, 435], [i * 18 + 3, 8, 565], CR2);
      tube(m, [0, -90, 500], [0, -10, 500], 75, [235, 235, 235]);
      tube(m, [0, -70, 500], [0, -70, 640], 20, ES);
    },
  },
  {
    id: "maquina-lavar-roupa",
    label: "Máquina de lavar roupa",
    name: 'Máquina de lavar roupa — AF ¾" a 1,10 m (torneira) · ESG DN 50 a 0,95 m (sifão na parede)',
    build: (m) => {
      wpt(m, -220, 1100, AF, '¾"');
      wpt(m, 220, 950, ES, "DN 50");
      tube(m, [220, 950, 58], [220, 950, 62], 40, ES);
      tube(m, [220, 950, 50], [220, 1010, 50], 28, ES, 30, 28, false);
      m.box([-300, 20, 60], [300, 870, 700], MAQ);
      m.box([-300, 870, 60], [300, 880, 700], [225, 228, 232]);
      tube(m, [0, 520, 700], [0, 520, 715], 200, [200, 205, 212]);
      tube(m, [0, 520, 715], [0, 520, 720], 160, MAQ2);
      m.box([-280, 760, 700], [280, 860, 704], [210, 214, 220]);
      torneiraParede(m, -220, 1100, 120);
      flex(m, [-220, 1060, 120], [-150, 870, 300], [235, 235, 235]);
      // mangueira de descarga: sai do fundo da máquina, sobe atrás dela e entra no ponto com curva em gancho
      const HG: C = [110, 112, 118];
      tube(m, [220, 300, 60], [220, 300, 110], 11, HG);
      tube(m, [220, 300, 110], [220, 880, 110], 11, HG);
      arc(
        m,
        [220, 880, 82],
        [0, 0, 1],
        [0, 1, 0],
        28,
        0,
        Math.PI,
        11,
        HG,
        12,
        16,
      );
      tube(m, [220, 880, 54], [220, 940, 54], 11, HG, 11, 16, false);
    },
  },
  {
    id: "maquina-lavar-louca",
    label: "Máquina de lavar louça",
    name: 'Máquina de lavar louça (sob bancada) — AF ½" a 0,50 m · ESG DN 50 a 0,50 m',
    build: (m) => {
      wpt(m, -350, 500, AF, '½"');
      wpt(m, 350, 500, ES, "DN 50");
      m.box([-300, 20, 60], [300, 840, 620], INOX);
      m.box([-300, 700, 620], [300, 840, 628], [170, 174, 180]);
      m.box([-200, 740, 628], [200, 760, 640], MAQ2);
      m.box([-480, 860, 0], [480, 900, 620], GRANITO);
      flex(m, [-350, 500, 40], [-260, 300, 80], [235, 235, 235]);
      tube(m, [350, 500, 45], [260, 300, 80], 11, [120, 120, 125]);
    },
  },
  {
    id: "ducha-higienica",
    label: "Ducha higiênica",
    name: 'Ducha higiênica — AF ½" a 0,60 m (ao lado da bacia)',
    build: (m) => {
      wpt(m, 0, 600, AF, '½"');
      tube(m, [0, 600, 0], [0, 600, 8], 30, CR, 28, 40);
      tube(m, [0, 600, 8], [0, 600, 50], 10, CR);
      tube(m, [-30, 600, 50], [30, 600, 50], 6, CR2);
      m.box([-30, 460, 0], [30, 520, 40], CR); // suporte
      tube(m, [0, 470, 45], [0, 560, 60], 14, CR);
      tube(m, [0, 560, 60], [0, 590, 90], 12, CR); // gatilho
      arc(
        m,
        [70, 450, 40],
        [-1, 0, 0],
        [0, -1, 0],
        70,
        0,
        Math.PI,
        6,
        [200, 204, 210],
        16,
        12,
      );
    },
  },
  {
    id: "mictorio",
    label: "Mictório com válvula",
    name: 'Mictório (louça, válvula) — AF ½" a 1,10 m · ESG DN 40 na parede a 0,65 m',
    build: (m) => {
      wpt(m, 0, 1100, AF, '½"');
      wpt(m, 0, 650, ES, "DN 40");
      loft(
        m,
        [
          [580, 0, 130, 150, 120],
          [700, 0, 170, 180, 170],
          [900, 0, 150, 175, 150],
          [1000, 0, 110, 150, 105],
        ],
        LOU,
      );
      m.box([-60, 1060, 0], [60, 1140, 50], CR);
      tube(m, [0, 1080, 50], [0, 1080, 70], 10, CR);
      tube(m, [0, 1060, 30], [0, 1000, 30], 10, CR);
    },
  },
];
