// Dutos de ar: construção (chapa TDC e soldada, circular espiralado, oval, painel MPU), bitola da
// chapa pela tabela do fabricante (Refrin, NBR 16401), raios das curvas, comprimento das reduções e
// forma das derivações. As medidas vêm dos catálogos públicos; a geometria do 3D e da planta usa
// estas regras.
import type { Run } from "./runs";

export type DuctKind = "tdc" | "soldado" | "girotubo" | "giroval" | "mpu";

/** Tipo de trecho → construção do duto. */
export const DUCT_KIND_OF_TYPE: Record<string, DuctKind> = {
  "duto-retangular": "tdc",
  "duto-soldado": "soldado",
  "duto-circular": "girotubo",
  "duto-oval": "giroval",
  "duto-mpu": "mpu",
};

export const ductKindOf = (r: Pick<Run, "typeId">): DuctKind | null =>
  DUCT_KIND_OF_TYPE[r.typeId] ?? null;
export const isDuctRun = (r: Pick<Run, "typeId">) =>
  r.typeId in DUCT_KIND_OF_TYPE;

/** Parâmetros dos dutos no trecho. */
export const DUCT_PARAM = {
  pressao: "Classe de pressão (Pa)",
  curva: "Curva",
  derivacao: "Derivação",
  painel: "Painel MPU (mm)",
  reducao: "Redução",
  face: "Face reta da redução",
} as const;

export type DuctReducer = "concentrica" | "excentrica";
/** Face reta da redução excêntrica, olhando no sentido do ar (do maior para o menor). */
export type DuctFlat = "topo" | "fundo" | "esquerda" | "direita";
export const DUCT_REDUCER_LABEL: Record<DuctReducer, string> = {
  concentrica: "Concêntrica",
  excentrica: "Excêntrica",
};
export const DUCT_FLAT_LABEL: Record<DuctFlat, string> = {
  topo: "Em cima (alinhada pelo topo)",
  fundo: "Embaixo (alinhada pelo fundo)",
  esquerda: "À esquerda (no sentido do ar)",
  direita: "À direita (no sentido do ar)",
};

export type DuctCurve = "raio" | "raio-curto" | "veios";
export type DuctBranch = "boca-de-lobo" | "te" | "divisao";
export type DuctPressure = 125 | 250 | 500;

export const DUCT_CURVE_LABEL: Record<DuctCurve, string> = {
  raio: "Curva com raio (padrão do fabricante)",
  "raio-curto": "Curva de raio curto",
  veios: "Cotovelo reto com veios defletores",
};
export const DUCT_BRANCH_LABEL: Record<DuctBranch, string> = {
  "boca-de-lobo": "Boca de lobo (tipo 2)",
  te: "Tê com raio",
  divisao: "Divisão com curva (tipo 1)",
};
export const DUCT_PRESSURES: DuctPressure[] = [125, 250, 500];
export const MPU_PANELS = [10, 20, 30] as const;

export const DUCT_KIND_LABEL: Record<DuctKind, string> = {
  tdc: "Chapa galvanizada, flange TDC (Refrin)",
  soldado: "Chapa #18 soldada (exaustão de cozinha, pressurização)",
  girotubo: "Circular espiralado (Refrin Girotubo)",
  giroval: "Oval (Refrin Giroval)",
  mpu: "Painel MPU — PU com alumínio (Multivac / Isolamax)",
};

export interface DuctModel {
  kind: DuctKind;
  pressao: DuctPressure;
  curva: DuctCurve;
  derivacao: DuctBranch;
  painel: 10 | 20 | 30;
  reducao: DuctReducer;
  face: DuctFlat;
}

export function ductModelOf(
  r: Pick<Run, "typeId" | "params">,
): DuctModel | null {
  const kind = ductKindOf(r);
  if (!kind) return null;
  const p = r.params ?? {};
  const pr = Number(p[DUCT_PARAM.pressao]);
  const curva = String(p[DUCT_PARAM.curva] ?? "") as DuctCurve;
  const der = String(p[DUCT_PARAM.derivacao] ?? "") as DuctBranch;
  const painel = Number(p[DUCT_PARAM.painel]);
  const red = String(p[DUCT_PARAM.reducao] ?? "") as DuctReducer;
  const face = String(p[DUCT_PARAM.face] ?? "") as DuctFlat;
  const round = kind === "girotubo";
  return {
    kind,
    pressao: (DUCT_PRESSURES as number[]).includes(pr)
      ? (pr as DuctPressure)
      : 250,
    // Circular e oval: curva em gomos com raio; o cotovelo com veios é só do retangular.
    curva:
      curva in DUCT_CURVE_LABEL && !(round && curva === "veios")
        ? curva
        : "raio",
    // Circular: tê (com colarinho); retangular: boca de lobo (o mais usado nas derivações de insuflamento).
    derivacao: der in DUCT_BRANCH_LABEL ? der : round ? "te" : "boca-de-lobo",
    painel: (MPU_PANELS as readonly number[]).includes(painel)
      ? (painel as 10 | 20 | 30)
      : 20,
    reducao: red in DUCT_REDUCER_LABEL ? red : "concentrica",
    face: face in DUCT_FLAT_LABEL ? face : "topo",
  };
}

/** Raio interno da divisão tipo 1 (m): pequeno, junto à parede do principal; o externo = largura do ramal + ele. */
export const splitInnerRadius = (w4: number) => Math.min(Math.max(0.25 * w4, 0.075), 0.2);

/** Bitolas de chapa (número → espessura, mm). */
export const GAUGE_MM: Record<string, number> = {
  "#26": 0.5,
  "#24": 0.65,
  "#22": 0.8,
  "#20": 0.95,
  "#18": 1.25,
};

/**
 * Chapa do duto retangular TDC pela tabela de construção da Refrin (módulos de 1,10 m), pelo
 * maior lado (mm) e pela classe de pressão. `reforco`: tirante interno (TR) ou barra Z, quando a
 * tabela pede (a alternativa com uma bitola abaixo).
 */
export function tdcGauge(
  maiorLado: number,
  pressao: DuctPressure,
): { bitola: string; reforco: string | null } {
  const col = pressao <= 125 ? 0 : pressao <= 250 ? 1 : 2;
  const rows: [
    number,
    [string, string, string],
    [string | null, string | null, string | null],
  ][] = [
    [750, ["#26", "#26", "#26"], [null, null, null]],
    [900, ["#26", "#26", "#24"], [null, null, "ou #26 + TRpn"]],
    [1200, ["#26", "#24", "#22"], [null, "ou #26 + TR / 1 Z", null]],
    [1500, ["#24", "#22", "#20"], [null, null, null]],
    [1800, ["#22", "#18", "#20"], [null, "ou #22 + TR / 2 Z", "+ TR ou 2 Z"]],
  ];
  const row = rows.find((r) => maiorLado <= r[0]);
  if (!row)
    return { bitola: "#18", reforco: "+ reforço (consultar o fabricante)" };
  return { bitola: row[1][col], reforco: row[2][col] };
}

/** Espessura do circular espiralado (Girotubo) pelo diâmetro (mm), +2500 / −500 Pa. */
export function girotuboGauge(d: number): number {
  return d <= 355
    ? 0.5
    : d <= 630
      ? 0.55
      : d <= 900
        ? 0.7
        : d <= 1250
          ? 0.85
          : 1.0;
}

/** Texto da chapa/painel do duto (propriedades e lista de materiais). */
export function ductSheet(r: Pick<Run, "typeId" | "params" | "size">): string {
  const m = ductModelOf(r);
  if (!m) return "";
  const W = r.size.width;
  const H = r.size.height;
  const fmt = (v: number) => v.toFixed(2).replace(".", ",");
  switch (m.kind) {
    case "tdc": {
      const g = tdcGauge(Math.max(W, H), m.pressao);
      return `${g.bitola} (${fmt(GAUGE_MM[g.bitola])} mm)${g.reforco ? ` ${g.reforco}` : ""} · ${m.pressao} Pa`;
    }
    case "soldado":
      return `#18 (${fmt(GAUGE_MM["#18"])} mm), costura MIG contínua`;
    case "girotubo":
      return `${fmt(girotuboGauge(W))} mm, costura helicoidal`;
    case "giroval": {
      const g = tdcGauge(Math.max(W, H), m.pressao);
      return `${g.bitola} (${fmt(GAUGE_MM[g.bitola])} mm) · ${m.pressao} Pa`;
    }
    case "mpu":
      return `Painel PU ${m.painel} mm, alumínio gofrado nas duas faces`;
  }
}

/** Comprimento do módulo reto (m): uma junta (flange, luva ou perfil) a cada módulo. */
export const DUCT_MODULE: Record<DuctKind, number> = {
  tdc: 1.1,
  soldado: 1.2,
  girotubo: 3,
  giroval: 3,
  mpu: 4,
};

/**
 * Raio da curva no eixo (mm) para a dimensão do duto no plano da curva (`w`, mm). 0: cotovelo reto
 * (meia-esquadria, com veios defletores).
 * - Retangular (TDC, soldado, MPU): R = 1 × largura (raio interno = meia largura).
 * - Circular espiralado: R = 1,5 × D (curto: 1 × D), curvas em gomos.
 * - Oval: R = 1,5 × a (curto: 1 × a).
 */
export function ductBendRadius(
  r: Pick<Run, "typeId" | "params">,
  w: number,
): number {
  const m = ductModelOf(r);
  if (!m) return 0;
  if (m.curva === "veios") return 0;
  if (m.kind === "girotubo" || m.kind === "giroval")
    return (m.curva === "raio-curto" ? 1 : 1.5) * w;
  return (m.curva === "raio-curto" ? 0.75 : 1) * w;
}

/** Comprimento da redução (mm): inclinação de até 30° em cada lado, mínimo de 150 mm. */
export function ductReducerLength(
  w1: number,
  h1: number,
  w2: number,
  h2: number,
): number {
  return Math.max(
    150,
    Math.max(Math.abs(w1 - w2), Math.abs(h1 - h2)) / 2 / Math.tan(Math.PI / 6),
  );
}

/** Derivação do duto em planta (m): raio/chanfro de cada lado e onde ficam as juntas. */
export function ductBranchShape(
  kind: DuctBranch,
  wb: number,
): {
  up: { size: number; shape: "arc" | "chamfer" | "none" };
  down: { size: number; shape: "arc" | "chamfer" | "none" };
} {
  const small = Math.min(Math.max(0.5 * wb, 0.075), 0.3);
  if (kind === "boca-de-lobo")
    return {
      up: { size: Math.min(0.5 * wb, 0.3), shape: "chamfer" },
      down: { size: 0, shape: "none" },
    };
  if (kind === "divisao")
    return {
      up: { size: wb, shape: "arc" },
      down: { size: small, shape: "arc" },
    };
  return {
    up: { size: small, shape: "arc" },
    down: { size: small, shape: "arc" },
  };
}

/** Cor do material no 3D e na planta real. */
export const DUCT_MATERIAL_COLOR: Record<string, string> = {
  "duto-retangular": "#c3c8cc",
  "duto-soldado": "#6f7377",
  "duto-circular": "#c9ced2",
  "duto-oval": "#c9ced2",
  "duto-mpu": "#d9dcdf",
};
