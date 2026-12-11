// Catálogo de barramentos blindados de fabricantes do mercado brasileiro: dimensões do invólucro,
// construção, grau de proteção e dados elétricos (R, X ou k) para o cálculo de queda de tensão.
// Os números são dos catálogos públicos citados em `fonte`; confira sempre a revisão vigente do
// fabricante homologado antes de especificar. Onde o catálogo não traz um dado, o campo fica vazio
// (o app não inventa valores).
import { COS_PHI_PADRAO, fatorK } from "./calc/barramento";

/** Construção do barramento. */
export type BuswayConstruction =
  | "colada-caixa" // barras isoladas prensadas (sanduíche) em carcaça retangular
  | "colada-perfil-i" // barras prensadas na alma de um perfil "I"
  | "espacada-fechada" // barras espaçadas sobre isoladores, tampas fechadas
  | "espacada-ventilada"; // barras espaçadas, tampas perfuradas

export const CONSTRUCTION_LABEL: Record<BuswayConstruction, string> = {
  "colada-caixa": "barra colada (sanduíche), carcaça retangular",
  "colada-perfil-i": "barra colada (sanduíche), perfil I",
  "espacada-fechada": "barra espaçada, invólucro fechado",
  "espacada-ventilada": "barra espaçada, invólucro ventilado",
};

export type BuswayMaterial = "cobre" | "aluminio";

export interface BuswayRating {
  /** Corrente nominal na horizontal (A). */
  corrente: number;
  /** Corrente nominal na vertical (A), quando o catálogo reduz. */
  correnteVertical?: number;
  /** Invólucro (mm): largura (eixo lateral do trecho) × altura. */
  largura: number;
  altura: number;
  /** Dutos (conjuntos de barras) dentro da mesma carcaça. */
  dutos?: number;
  /** Perfis empilhados unidos por espaçador (Schneider KTA 5000 A). */
  pilhas?: number;
  /** Barras visíveis na seção (barra espaçada). */
  barras?: number;
  /** Resistência e reatância de fase em regime (mΩ/m). */
  r?: number;
  x?: number;
  /** Fator de queda de tensão publicado em cosφ 0,92 (V/100 m·A), quando não há R e X. */
  k?: number;
  /** Peso com neutro (kg/m). */
  peso?: number;
}

export interface BuswayLine {
  id: string;
  /** Tipo de trecho do app; sem ele a linha só entra no cálculo (catálogo sem dimensões completas). */
  runTypeId?: string;
  fabricante: string;
  linha: string;
  construcao: BuswayConstruction;
  /** Grau de proteção IP (dois dígitos, ex.: 55). */
  ip: number;
  material: BuswayMaterial;
  /** Invólucro e acabamento. */
  involucro: string;
  /** Cor do invólucro. */
  cor: string;
  /** Elemento reto padrão (m) e se esse comprimento vem do catálogo (ou é o usual de 3 m). */
  elemento: number;
  elementoDoCatalogo: boolean;
  /** Comprimento da junção (mm). */
  juncao: number;
  /** Posições das saídas plug-in a partir do início de cada elemento (mm) e comprimento da janela (mm). */
  saidas: number[];
  janela: number;
  fonte: string;
  observacao?: string;
  ratings: BuswayRating[];
}

type Row = [
  corrente: number,
  largura: number,
  altura: number,
  extra?: Partial<BuswayRating>,
];
const rows = (
  r: Row[],
  data: Partial<Record<keyof BuswayRating, (number | undefined)[]>> = {},
  from = 0,
): BuswayRating[] =>
  r.map(([corrente, largura, altura, extra], i) => {
    const out: BuswayRating = { corrente, largura, altura, ...extra };
    for (const [k, vs] of Object.entries(data)) {
      const v = vs?.[i - from];
      if (i >= from && v !== undefined)
        (out as unknown as Record<string, number>)[k] = v;
    }
    return out;
  });

/** Barra espaçada BBTec: 4 barras a cada 100 mm de largura a partir de 170 mm. */
const bbtecBars = (w: number) => 4 * (1 + Math.round((w - 170) / 100));
/** Barra espaçada Novemp MBI: 4 barras a cada 72 mm de largura a partir de 253 mm. */
const mbiBars = (w: number) => 8 + 4 * Math.round((w - 253) / 72);

const GIMI_AL: Row[] = [
  [320, 137, 60],
  [400, 137, 60],
  [500, 137, 60],
  [630, 137, 87],
  [800, 137, 85],
  [1000, 137, 95],
  [1250, 137, 121],
  [1600, 137, 160],
  [2000, 137, 205],
  [2500, 137, 286, { dutos: 2 }],
  [3200, 137, 376, { dutos: 2 }],
  [4000, 137, 416, { dutos: 2 }],
  [5000, 137, 567, { dutos: 3 }],
];
const GIMI_CU: Row[] = [
  [400, 137, 85],
  [630, 137, 85],
  [1000, 137, 85],
  [1250, 137, 85],
  [1600, 137, 121],
  [2000, 137, 150],
  [2500, 137, 185],
  [3200, 137, 248, { dutos: 2 }],
  [4000, 137, 306, { dutos: 2 }],
  [5000, 137, 376, { dutos: 2 }],
];
const KTA: Row[] = [
  [800, 140, 74],
  [1000, 140, 104],
  [1250, 140, 124],
  [1600, 140, 164],
  [2000, 140, 204],
  [2500, 140, 244],
  [3200, 140, 324],
  [4000, 140, 404],
  [5000, 140, 618, { pilhas: 2 }],
];
const BBTEC: Row[] = (
  [
    [630, 170, 125],
    [800, 170, 145],
    [1000, 170, 165],
    [1250, 170, 165],
    [1600, 170, 205],
    [2000, 270, 135],
    [2500, 270, 165],
    [3000, 370, 175],
    [3500, 370, 165],
    [4000, 470, 145],
    [4500, 470, 165],
    [5000, 470, 185],
    [6000, 470, 195],
  ] as [number, number, number][]
).map(([a, w, h]) => [a, w, h, { barras: bbtecBars(w) }]);
const MBI: Row[] = (
  [
    [1000, 253, 106],
    [1250, 253, 116],
    [1600, 253, 131],
    [2000, 253, 156],
    [2500, 253, 166],
    [3000, 325, 166],
    [3500, 325, 166],
    [4100, 397, 156],
    [6000, 397, 216],
  ] as [number, number, number][]
).map(([a, w, h]) => [a, w, h, { barras: mbiBars(w) }]);

export const BUSWAY_LINES: BuswayLine[] = [
  {
    id: "gimi-bxe-al",
    runTypeId: "barramento-gimi-bxe-al",
    fabricante: "Gimi Pogliano",
    linha: "BX-E",
    construcao: "colada-caixa",
    ip: 55,
    material: "aluminio",
    involucro:
      "aço ou alumínio 1,5 mm, RAL 7032; a carcaça é o condutor de proteção",
    cor: "#c6c1a8",
    elemento: 3,
    elementoDoCatalogo: true,
    juncao: 220,
    saidas: [890, 1500, 2110],
    janela: 300,
    fonte: "Gimi Pogliano, catálogo BX-E (grupogimi.com.br/catalogos)",
    observacao: "Dois ou três dutos ficam sempre numa carcaça única de 137 mm.",
    ratings: rows(
      GIMI_AL,
      {
        r: [
          0.07, 0.0675, 0.0503, 0.0408, 0.0324, 0.0232, 0.0185, 0.0162, 0.0133,
        ],
        x: [0.017, 0.016, 0.015, 0.014, 0.01, 0.006, 0.005, 0.005, 0.005],
        peso: [14.7, 16.1, 19, 24, 29.3, 36.7, 45.7, 52, 65.7],
      },
      4,
    ),
  },
  {
    id: "gimi-bxe-cu",
    runTypeId: "barramento-gimi-bxe-cu",
    fabricante: "Gimi Pogliano",
    linha: "BX-E",
    construcao: "colada-caixa",
    ip: 55,
    material: "cobre",
    involucro:
      "aço ou alumínio 1,5 mm, RAL 7032; a carcaça é o condutor de proteção",
    cor: "#c6c1a8",
    elemento: 3,
    elementoDoCatalogo: true,
    juncao: 220,
    saidas: [890, 1500, 2110],
    janela: 300,
    fonte: "Gimi Pogliano, catálogo BX-E (grupogimi.com.br/catalogos)",
    observacao: "Dois dutos ficam sempre numa carcaça única de 137 mm.",
    ratings: rows(
      GIMI_CU,
      {
        r: [0.0523, 0.0398, 0.0277, 0.0218, 0.0177, 0.0121, 0.0108, 0.0089],
        x: [0.019, 0.017, 0.015, 0.014, 0.01, 0.006, 0.006, 0.005],
        peso: [26.3, 28.7, 37, 41.7, 51.7, 68, 83, 102.7],
      },
      2,
    ),
  },
  {
    id: "schneider-kta",
    runTypeId: "barramento-schneider-kta",
    fabricante: "Schneider Electric",
    linha: "Canalis KTA",
    construcao: "colada-perfil-i",
    ip: 55,
    material: "aluminio",
    involucro:
      "chapa pré-pintada em perfil I (abas de 140 mm); a carcaça é o condutor de proteção",
    cor: "#cfd0cb",
    elemento: 4,
    elementoDoCatalogo: true,
    juncao: 200,
    saidas: [500, 2500],
    janela: 290,
    fonte: "Schneider Electric, catálogo Canalis KTA 800 a 5000 A (DEBU021EN)",
    observacao: "5000 A: dois perfis de 244 mm unidos por espaçador de 130 mm.",
    ratings: rows(KTA, {
      r: [0.096, 0.069, 0.056, 0.042, 0.034, 0.028, 0.021, 0.017, 0.014],
      x: [0.018, 0.016, 0.015, 0.013, 0.011, 0.008, 0.007, 0.007, 0.004],
      peso: [13, 16, 18, 22, 26, 30, 37, 45, 60],
    }),
  },
  {
    id: "bbtec-espacada",
    runTypeId: "barramento-bbtec-espacada",
    fabricante: "BBTec",
    linha: "Barra espaçada",
    construcao: "espacada-fechada",
    ip: 55,
    material: "aluminio",
    involucro:
      "chapa de aço zincada, tampas com abas; a carcaça é o condutor de proteção",
    cor: "#c3c7ca",
    elemento: 3,
    elementoDoCatalogo: false,
    juncao: 240,
    saidas: [1500],
    janela: 320,
    fonte: "BBTec, apresentação Compacta (barramentosblindados.com.br)",
    observacao:
      "Linha de IP31 a IP55; cofres plug-in até 800 A. Elemento de 3 m adotado (não consta no catálogo).",
    ratings: rows(BBTEC, {
      k: [
        0.0194, 0.0141, 0.0125, 0.0089, 0.0076, 0.0051, 0.0044, 0.0043, 0.0033,
        0.0027, 0.0026, 0.0023, 0.0021,
      ],
      peso: [
        11.8, 13.8, 15.3, 18, 17, 23.8, 27.4, 32, 34.8, 38.9, 43.8, 54.8, 61.5,
      ],
    }),
  },
  {
    id: "novemp-mbi",
    runTypeId: "barramento-novemp-mbi",
    fabricante: "Novemp",
    linha: "MBI / MBIC",
    construcao: "espacada-ventilada",
    ip: 31,
    material: "cobre",
    involucro: "chapa de aço zincada, tampas perfuradas",
    cor: "#bfc4c7",
    elemento: 3,
    elementoDoCatalogo: false,
    juncao: 240,
    saidas: [1500],
    janela: 320,
    fonte: "Novemp, linhas MBM/MBI (novemp.com.br)",
    observacao:
      "Ventilado (IP31). Não há 5000 A: de 4100 A passa a 6000 A (MBIC). Elemento de 3 m adotado.",
    ratings: rows(MBI, {
      correnteVertical: [800, 1000, 1280, 1600, 2000, 2400, 2800, 3280, 4800],
      r: [0.055, 0.047, 0.037, 0.031, 0.022, 0.018, 0.017, 0.015, 0.006],
      x: [0.044, 0.032, 0.029, 0.023, 0.021, 0.013, 0.011, 0.01, 0.003],
      peso: [26, 30.1, 36.1, 42.9, 50.2, 59.9, 70.8, 76.7, 152.9],
    }),
  },
  {
    // Sem largura do invólucro no catálogo: só entra no cálculo de queda de tensão.
    id: "novemp-mbm",
    fabricante: "Novemp",
    linha: "MBM",
    construcao: "espacada-fechada",
    ip: 54,
    material: "cobre",
    involucro: "chapa de aço zincada",
    cor: "#bfc4c7",
    elemento: 3,
    elementoDoCatalogo: false,
    juncao: 240,
    saidas: [1500],
    janela: 320,
    fonte: "Novemp, linhas MBM/MBI (novemp.com.br)",
    observacao:
      "O catálogo não informa a largura do invólucro; a linha não tem modelo 3D.",
    ratings: rows(
      [
        [225, 0, 59],
        [315, 0, 69],
        [450, 0, 83],
        [550, 0, 96],
        [700, 0, 108],
      ],
      {
        correnteVertical: [180, 252, 360, 440, 560],
        r: [0.207, 0.143, 0.107, 0.07, 0.048],
        x: [0.199, 0.172, 0.146, 0.119, 0.107],
        peso: [9.6, 12.1, 15.4, 18.7, 22],
      },
    ),
  },
];

export const BUSWAY_LINE_BY_ID: Record<string, BuswayLine> = Object.fromEntries(
  BUSWAY_LINES.map((l) => [l.id, l]),
);

/** Linha do catálogo de um tipo de trecho. */
export const buswayLineOfRunType = (typeId: string): BuswayLine | undefined =>
  BUSWAY_LINES.find((l) => l.runTypeId === typeId);

/** Rótulo do tamanho de catálogo ("1600 A"). */
export const ratingLabel = (r: Pick<BuswayRating, "corrente">) =>
  `${r.corrente} A`;

export const findRating = (line: BuswayLine, corrente: number) =>
  line.ratings.find((r) => r.corrente === corrente);

/** k (V/100 m·A) do tamanho: de R e X quando publicados, senão o k do catálogo (só em cosφ 0,92). */
export function ratingK(
  r: BuswayRating,
  cosPhi = COS_PHI_PADRAO,
): number | null {
  if (r.r !== undefined && r.x !== undefined) return fatorK(r.r, r.x, cosPhi);
  if (r.k !== undefined && Math.abs(cosPhi - COS_PHI_PADRAO) < 1e-9) return r.k;
  return null;
}

/** Enel (GRI-0018): barramento da entrada coletiva com grau de proteção mínimo IP54 (e IK-08). */
export const ENEL_IP_MIN = 54;
export const atendeEnel = (line: Pick<BuswayLine, "ip">) =>
  line.ip >= ENEL_IP_MIN;
