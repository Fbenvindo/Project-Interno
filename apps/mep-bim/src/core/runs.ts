// Traçado de tubulações, eletrodutos e eletrocalhas: tipos, geometria
// ortogonal, conexões (curvas e tês) e conversão para ElementInfo.
// Coordenadas da cena: metros, Y para cima.
import { isDuctRun } from "./dutos";
import { getCategory } from "./disciplines";
import type { OBB } from "./obb";
import { COMPONENT_BY_ID } from "./library";
import { endInPoint, pointOBB, storeyAt, type PlacedPoint, type StoreyLevel } from "./points";
import type { BBox, Discipline, ElementInfo, PropertyGroup, Vec3 } from "./types";
import { INSTALL_LABEL, type ConduitInstall } from "./conduits";
import { trayFittingLabel, type TrayFittingShape } from "./bandejamento";
import { FRIGO_PARAM, FRIGO_RUN_TYPE, FRIGO_SIZES, parSize } from "./frigoCatalog";
import { atendeEnel, BUSWAY_LINES, buswayLineOfRunType, CONSTRUCTION_LABEL, ENEL_IP_MIN, findRating, ratingK, ratingLabel } from "./buswayCatalog";

export type Profile = "circular" | "retangular";

export interface RunSize {
  label: string;
  /** mm; no perfil circular, largura = altura = diâmetro externo. */
  width: number;
  height: number;
}

export interface RunType {
  id: string;
  group: string;
  label: string;
  discipline: Discipline;
  profile: Profile;
  sizes: RunSize[];
  defaultSize: string;
  system: string;
  systemType: string;
  material: string;
  tagPrefix: string;
  segmentType: string;
  segmentPredefined: string;
  fittingType: string;
  bendPredefined: string;
  teePredefined: string;
  /** Declividade padrão (%) para redes por gravidade; 0 = sem declividade. */
  slopeFor?: (size: RunSize) => number;
  /** Tem parâmetro de circuito (elétrica). */
  circuit?: boolean;
  /** Eletroduto flexível (corrugado): curvatura livre, só embutido no piso ou na laje. */
  flexible?: boolean;
  /** Material do eletroduto, para o tipo de caixa de passagem. */
  conduitMaterial?: "pvc" | "pead" | "aco";
  /** Rede frigorífica: a derivação (tê) é uma junta refnet. */
  refnet?: boolean;
}

const circ = (labels: [string, number][]): RunSize[] => labels.map(([label, d]) => ({ label, width: d, height: d }));
const mm = (ds: number[]): RunSize[] => circ(ds.map((d) => [`Ø${d}`, d]));
const rect = (ds: [number, number][]): RunSize[] => ds.map(([w, h]) => ({ label: `${w}x${h}`, width: w, height: h }));

const CONDUIT = { segmentType: "IFCCABLECARRIERSEGMENT", segmentPredefined: "CONDUITSEGMENT", fittingType: "IFCCABLECARRIERFITTING", bendPredefined: "BEND", teePredefined: "TEE" };
const TRAY = { ...CONDUIT, segmentPredefined: "CABLETRAYSEGMENT" };
const BUSWAY = { segmentType: "IFCCABLESEGMENT", segmentPredefined: "BUSBARSEGMENT", fittingType: "IFCCABLEFITTING", bendPredefined: "TRANSITION", teePredefined: "JUNCTION" };
/**
 * Barramento blindado genérico: corrente nominal → invólucro único (largura × altura, mm), valores
 * típicos para estudo. Para especificar, use as linhas de catálogo (Gimi, Schneider, BBTec, Novemp).
 */
const busway = (rows: [number, number, number][]): RunSize[] => rows.map(([a, w, h]) => ({ label: `${a} A`, width: w, height: h }));
export const BUSWAY_SIZES = {
  cobre: busway([[250, 130, 70], [400, 130, 80], [630, 130, 90], [800, 130, 105], [1000, 130, 120], [1250, 130, 140], [1600, 130, 165], [2000, 130, 200], [2500, 140, 250], [3200, 140, 300], [4000, 140, 360], [5000, 140, 420]]),
  aluminio: busway([[250, 130, 80], [400, 130, 95], [630, 130, 115], [800, 130, 135], [1000, 130, 155], [1250, 130, 185], [1600, 130, 225], [2000, 140, 260], [2500, 140, 300], [3200, 140, 380], [4000, 140, 440]]),
};
/** Tipos de trecho das linhas de catálogo de barramento blindado. */
const BUSWAY_TYPES: RunType[] = BUSWAY_LINES.filter((l) => l.runTypeId).map((l) => ({
  id: l.runTypeId!,
  group: "Barramento blindado",
  label: `${l.fabricante} ${l.linha} — ${CONSTRUCTION_LABEL[l.construcao]}, ${l.material === "cobre" ? "cobre" : "alumínio"} (IP${l.ip})`,
  discipline: "eletrica",
  profile: "retangular",
  sizes: l.ratings.map((r) => ({ label: ratingLabel(r), width: r.largura, height: r.altura })),
  defaultSize: ratingLabel(l.ratings.find((r) => r.corrente >= 800) ?? l.ratings[0]),
  system: "Distribuição",
  systemType: "ELECTRICAL",
  material: `${l.material === "cobre" ? "Cobre" : "Alumínio"} — barramento ${l.fabricante} ${l.linha}`,
  tagPrefix: "BW",
  ...BUSWAY,
}));
/** Corrente nominal (A) de um tamanho de barramento ("800 A"). */
export const buswayCurrent = (s: Pick<RunSize, "label">) => Number.parseFloat(s.label) || 0;
const DUCT = { segmentType: "IFCDUCTSEGMENT", segmentPredefined: "RIGIDSEGMENT", fittingType: "IFCDUCTFITTING", bendPredefined: "BEND", teePredefined: "JUNCTION" };
const DUCT_RECT = rect([[150, 100], [200, 150], [250, 150], [250, 200], [300, 200], [300, 250], [400, 200], [400, 250], [400, 300], [500, 250], [500, 300], [500, 400], [600, 300], [600, 400], [700, 400], [800, 400], [800, 500], [1000, 400], [1000, 500], [1200, 500], [1200, 600], [1500, 600], [1500, 750]]);
const PIPE = { segmentType: "IFCPIPESEGMENT", segmentPredefined: "RIGIDSEGMENT", fittingType: "IFCPIPEFITTING", bendPredefined: "BEND", teePredefined: "JUNCTION" };
const STEEL_INCH: [string, number][] = [
  ['3/4"', 26.7],
  ['1"', 33.4],
  ['1.1/4"', 42.2],
  ['1.1/2"', 48.3],
  ['2"', 60.3],
  ['2.1/2"', 73],
  ['3"', 88.9],
  ['4"', 114.3],
];

export const RUN_TYPES: RunType[] = [
  // Elétrica
  { id: "eletroduto-pvc", group: "Elétrica", label: "Eletroduto rígido de PVC", discipline: "eletrica", profile: "circular", sizes: mm([20, 25, 32, 40, 50, 60, 75, 85, 110]), defaultSize: "Ø25", system: "Tomadas", systemType: "ELECTRICAL", material: "PVC rígido", tagPrefix: "ELD", circuit: true, conduitMaterial: "pvc", ...CONDUIT },
  { id: "eletroduto-flexivel", group: "Elétrica", label: "Eletroduto flexível corrugado PVC (amarelo, parede)", discipline: "eletrica", profile: "circular", sizes: mm([20, 25, 32]), defaultSize: "Ø25", system: "Tomadas", systemType: "ELECTRICAL", material: "PVC corrugado", tagPrefix: "ELD", circuit: true, flexible: true, conduitMaterial: "pvc", ...CONDUIT },
  { id: "eletroduto-flexivel-reforcado", group: "Elétrica", label: "Eletroduto flexível corrugado PVC reforçado (laranja, laje e piso)", discipline: "eletrica", profile: "circular", sizes: mm([20, 25, 32, 40]), defaultSize: "Ø25", system: "Tomadas", systemType: "ELECTRICAL", material: "PVC corrugado reforçado", tagPrefix: "ELD", circuit: true, flexible: true, conduitMaterial: "pvc", ...CONDUIT },
  { id: "eletroduto-pead", group: "Elétrica", label: "Eletroduto flexível corrugado PEAD", discipline: "eletrica", profile: "circular", sizes: mm([32, 40, 50, 63, 75, 90, 110]), defaultSize: "Ø40", system: "Distribuição", systemType: "ELECTRICAL", material: "PEAD corrugado", tagPrefix: "ELD", circuit: true, flexible: true, conduitMaterial: "pead", ...CONDUIT },
  { id: "eletroduto-aco-eletrolitico", group: "Elétrica", label: "Eletroduto rígido de aço galvanizado eletrolítico (áreas internas)", discipline: "eletrica", profile: "circular", sizes: circ(STEEL_INCH), defaultSize: '3/4"', system: "Tomadas", systemType: "ELECTRICAL", material: "Aço galvanizado eletrolítico", tagPrefix: "ELD", circuit: true, conduitMaterial: "aco", ...CONDUIT },
  { id: "eletroduto-aco", group: "Elétrica", label: "Eletroduto rígido de aço galvanizado a fogo (áreas externas)", discipline: "eletrica", profile: "circular", sizes: circ(STEEL_INCH), defaultSize: '1"', system: "Distribuição", systemType: "ELECTRICAL", material: "Aço galvanizado a fogo", tagPrefix: "ELD", circuit: true, conduitMaterial: "aco", ...CONDUIT },
  { id: "eletrocalha", group: "Elétrica", label: "Eletrocalha perfurada", discipline: "eletrica", profile: "retangular", sizes: rect([[50, 50], [100, 50], [100, 100], [150, 50], [150, 100], [200, 50], [200, 100], [300, 100], [400, 100], [500, 100]]), defaultSize: "200x100", system: "Distribuição", systemType: "ELECTRICAL", material: "Aço galvanizado", tagPrefix: "ELC", ...TRAY },
  { id: "perfilado", group: "Elétrica", label: "Perfilado perfurado (aço galvanizado)", discipline: "eletrica", profile: "retangular", sizes: rect([[38, 38], [38, 19]]), defaultSize: "38x38", system: "Iluminação", systemType: "ELECTRICAL", material: "Aço galvanizado", tagPrefix: "PFL", ...TRAY },
  { id: "leito", group: "Elétrica", label: "Leito para cabos (aço)", discipline: "eletrica", profile: "retangular", sizes: rect([[100, 100], [200, 100], [300, 100], [400, 100], [500, 100], [600, 100]]), defaultSize: "300x100", system: "Distribuição", systemType: "ELECTRICAL", material: "Aço galvanizado", tagPrefix: "LTO", ...TRAY },
  ...BUSWAY_TYPES,
  { id: "barramento-cobre", group: "Barramento blindado", label: "Barramento genérico — cobre (dimensões típicas)", discipline: "eletrica", profile: "retangular", sizes: BUSWAY_SIZES.cobre, defaultSize: "800 A", system: "Distribuição", systemType: "ELECTRICAL", material: "Cobre (barramento blindado)", tagPrefix: "BW", ...BUSWAY },
  { id: "barramento-aluminio", group: "Barramento blindado", label: "Barramento genérico — alumínio (dimensões típicas)", discipline: "eletrica", profile: "retangular", sizes: BUSWAY_SIZES.aluminio, defaultSize: "800 A", system: "Distribuição", systemType: "ELECTRICAL", material: "Alumínio (barramento blindado)", tagPrefix: "BW", ...BUSWAY },
  { id: "eletroduto-dados", group: "Telecom", label: "Eletroduto de dados (PVC)", discipline: "telecom", profile: "circular", sizes: mm([20, 25, 32, 40, 50]), defaultSize: "Ø25", system: "Telecom - Dados", systemType: "COMMUNICATION", material: "PVC rígido", tagPrefix: "ELT", ...CONDUIT },
  // Hidráulica
  { id: "agua-fria", group: "Hidráulica", label: "Água fria — PVC soldável", discipline: "hidraulica", profile: "circular", sizes: mm([20, 25, 32, 40, 50, 60, 75, 85, 110]), defaultSize: "Ø25", system: "Água Fria", systemType: "DOMESTICCOLDWATER", material: "PVC soldável", tagPrefix: "AF", ...PIPE },
  { id: "agua-quente", group: "Hidráulica", label: "Água quente — CPVC", discipline: "hidraulica", profile: "circular", sizes: mm([15, 22, 28, 35, 42, 54]), defaultSize: "Ø22", system: "Água Quente", systemType: "DOMESTICHOTWATER", material: "CPVC", tagPrefix: "AQ", ...PIPE },
  // NBR 8160: declividade mínima de 2% para DN ≤ 75 e 1% para DN ≥ 100.
  { id: "esgoto", group: "Hidráulica", label: "Esgoto — PVC", discipline: "hidraulica", profile: "circular", sizes: mm([40, 50, 75, 100, 150]), defaultSize: "Ø100", system: "Esgoto", systemType: "SEWAGE", material: "PVC esgoto", tagPrefix: "ES", slopeFor: (s) => (s.width <= 75 ? 2 : 1), ...PIPE },
  { id: "pluvial", group: "Hidráulica", label: "Águas pluviais — PVC", discipline: "hidraulica", profile: "circular", sizes: mm([75, 100, 150, 200]), defaultSize: "Ø100", system: "Águas Pluviais", systemType: "STORMWATER", material: "PVC", tagPrefix: "AP", slopeFor: () => 0.5, ...PIPE },
  // Linhas Tigre (catálogo e manual técnico Tigre): diâmetros externos comerciais.
  { id: "agua-fria-roscavel", group: "Hidráulica", label: "Água fria — PVC roscável Tigre (branco, rosca BSP)", discipline: "hidraulica", profile: "circular", sizes: circ([['½"', 21], ['¾"', 26], ['1"', 33], ['1.1/4"', 42], ['1.1/2"', 48], ['2"', 60], ['2.1/2"', 75], ['3"', 88], ['4"', 113], ['5"', 140], ['6"', 165]]), defaultSize: '¾"', system: "Água Fria", systemType: "DOMESTICCOLDWATER", material: "PVC roscável", tagPrefix: "AF", ...PIPE },
  { id: "agua-quente-aquatherm", group: "Hidráulica", label: "Água quente — CPVC Tigre Aquatherm", discipline: "hidraulica", profile: "circular", sizes: mm([15, 22, 28, 35, 42, 54, 73, 89, 114]), defaultSize: "Ø22", system: "Água Quente", systemType: "DOMESTICHOTWATER", material: "CPVC Aquatherm", tagPrefix: "AQ", ...PIPE },
  { id: "agua-fria-ppr", group: "Hidráulica", label: "Água fria — PPR Tigre (termofusão)", discipline: "hidraulica", profile: "circular", sizes: mm([20, 25, 32, 40, 50, 63, 75, 90, 110]), defaultSize: "Ø25", system: "Água Fria", systemType: "DOMESTICCOLDWATER", material: "PPR", tagPrefix: "AF", ...PIPE },
  { id: "agua-quente-ppr", group: "Hidráulica", label: "Água quente — PPR Tigre (termofusão, PN 25)", discipline: "hidraulica", profile: "circular", sizes: mm([20, 25, 32, 40, 50, 63, 75, 90, 110]), defaultSize: "Ø25", system: "Água Quente", systemType: "DOMESTICHOTWATER", material: "PPR PN 25", tagPrefix: "AQ", ...PIPE },
  { id: "agua-fria-pex", group: "Hidráulica", label: "Água fria — PEX Tigre (flexível, crimpagem)", discipline: "hidraulica", profile: "circular", sizes: mm([16, 20, 25, 32]), defaultSize: "Ø20", system: "Água Fria", systemType: "DOMESTICCOLDWATER", material: "PEX", tagPrefix: "AF", ...PIPE },
  { id: "agua-quente-pex", group: "Hidráulica", label: "Água quente — PEX Tigre (flexível, crimpagem)", discipline: "hidraulica", profile: "circular", sizes: mm([16, 20, 25, 32]), defaultSize: "Ø20", system: "Água Quente", systemType: "DOMESTICHOTWATER", material: "PEX", tagPrefix: "AQ", ...PIPE },
  { id: "esgoto-reforcado", group: "Hidráulica", label: "Esgoto — PVC série reforçada Tigre", discipline: "hidraulica", profile: "circular", sizes: mm([40, 50, 75, 100, 150]), defaultSize: "Ø100", system: "Esgoto", systemType: "SEWAGE", material: "PVC esgoto série reforçada", tagPrefix: "ES", slopeFor: (s) => (s.width <= 75 ? 2 : 1), ...PIPE },
  { id: "ventilacao", group: "Hidráulica", label: "Ventilação sanitária — PVC", discipline: "hidraulica", profile: "circular", sizes: mm([40, 50, 75, 100]), defaultSize: "Ø50", system: "Ventilação", systemType: "VENT", material: "PVC esgoto", tagPrefix: "VE", ...PIPE },
  // Climatização (duto de ar)
  // Dutos de ar: construção e bitola da chapa em core/dutos.ts (Refrin TDC, soldado, Girotubo, Giroval; MPU).
  { id: "duto-retangular", group: "Climatização", label: "Duto retangular — chapa galvanizada, flange TDC (Refrin)", discipline: "hvac", profile: "retangular", sizes: DUCT_RECT, defaultSize: "400x300", system: "Climatização - Insuflamento", systemType: "AIRCONDITIONING", material: "Chapa galvanizada", tagPrefix: "DT", ...DUCT },
  { id: "duto-soldado", group: "Climatização", label: "Duto retangular — chapa #18 soldada (exaustão de cozinha, pressurização)", discipline: "hvac", profile: "retangular", sizes: DUCT_RECT, defaultSize: "400x300", system: "Climatização - Exaustão", systemType: "EXHAUST", material: "Chapa preta #18 soldada", tagPrefix: "DT", ...DUCT },
  { id: "duto-circular", group: "Climatização", label: "Duto circular — espiralado (Refrin Girotubo)", discipline: "hvac", profile: "circular", sizes: mm([100, 125, 150, 160, 200, 250, 300, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1250]), defaultSize: "Ø300", system: "Climatização - Insuflamento", systemType: "AIRCONDITIONING", material: "Chapa galvanizada espiralada", tagPrefix: "DT", ...DUCT },
  { id: "duto-oval", group: "Climatização", label: "Duto oval — espiralado (Refrin Giroval)", discipline: "hvac", profile: "retangular", sizes: rect([[300, 150], [400, 200], [500, 200], [500, 250], [600, 250], [600, 300], [800, 300], [800, 400], [1000, 400], [1200, 500]]), defaultSize: "500x250", system: "Climatização - Insuflamento", systemType: "AIRCONDITIONING", material: "Chapa galvanizada espiralada (oval)", tagPrefix: "DT", ...DUCT },
  { id: "duto-mpu", group: "Climatização", label: "Duto em painel MPU — PU com alumínio (Multivac, Isolamax)", discipline: "hvac", profile: "retangular", sizes: DUCT_RECT, defaultSize: "400x300", system: "Climatização - Insuflamento", systemType: "AIRCONDITIONING", material: "Painel PU com alumínio", tagPrefix: "DT", ...DUCT },
  // Climatização (rede frigorífica VRF e dreno)
  { id: FRIGO_RUN_TYPE, group: "Climatização", label: "Linha frigorífica — par de cobre isolado (líquido × gás)", discipline: "hvac", profile: "retangular", sizes: FRIGO_SIZES, defaultSize: parSize({ liq: 9.5, gas: 15.9 }).label, system: "Refrigerante", systemType: "REFRIGERATION", material: "Cobre (R-410A) com isolamento elastomérico", tagPrefix: "FR", refnet: true, ...PIPE },
  { id: "dreno-condensado", group: "Climatização", label: "Dreno de condensado — PVC", discipline: "hvac", profile: "circular", sizes: mm([25, 32, 40, 50]), defaultSize: "Ø25", system: "Dreno", systemType: "DRAINAGE", material: "PVC", tagPrefix: "DR", slopeFor: () => 1, ...PIPE },
  // Incêndio e gás
  { id: "incendio-aco", group: "Incêndio e gás", label: "Incêndio — aço carbono", discipline: "incendio", profile: "circular", sizes: circ(STEEL_INCH.slice(1)), defaultSize: '2.1/2"', system: "Incêndio - Hidrantes", systemType: "FIREPROTECTION", material: "Aço carbono", tagPrefix: "INC", ...PIPE },
  { id: "incendio-cpvc", group: "Incêndio e gás", label: "Incêndio — CPVC TigreFire (sprinklers)", discipline: "incendio", profile: "circular", sizes: circ([['¾"', 26.7], ['1"', 33.4], ['1.1/4"', 42.2], ['1.1/2"', 48.3], ['2"', 60.3], ['2.1/2"', 73], ['3"', 88.9]]), defaultSize: '1"', system: "Incêndio - Sprinklers", systemType: "FIREPROTECTION", material: "CPVC TigreFire", tagPrefix: "SPK", ...PIPE },
  { id: "gas-cobre", group: "Incêndio e gás", label: "Gás — cobre", discipline: "gas", profile: "circular", sizes: mm([15, 22, 28, 35]), defaultSize: "Ø22", system: "Gás", systemType: "GAS", material: "Cobre", tagPrefix: "GAS", ...PIPE },
];

export const RUN_TYPE_BY_ID: Record<string, RunType> = Object.fromEntries(RUN_TYPES.map((t) => [t.id, t]));

export interface Run {
  /** Número de série positivo e único na sessão. */
  id: number;
  guid: string;
  typeId: string;
  tag: string;
  size: RunSize;
  system: string;
  /** Declividade aplicada (%), informativa. */
  slope: number;
  /** Eixo do trecho (cena). */
  vertices: Vec3[];
  params: Record<string, string | number>;
  /** Circuito (uid) cujos condutores passam por este trecho. */
  circuit?: string | null;
  /** Eletrodutos: embutido no piso, na laje ou aparente no teto, e arranjo das caixas. */
  install?: ConduitInstall;
  /** Caixas de passagem no local indicado pelo usuário: distância (m) desde o início do trecho. */
  boxesAt?: number[];
}

/**
 * Cota usada para achar o pavimento de um ponto do trecho: eletrodutos na laje ou
 * aparentes no teto pertencem ao pavimento de baixo; embutidos no piso, ao próprio piso.
 */
export function storeyProbeY(run: Pick<Run, "install"> & { typeId?: string }, y: number): number {
  const mode = run.install?.mode;
  // Gás em cobre "na laje" fica no contrapiso do próprio pavimento.
  if (mode === "laje" && run.typeId === "gas-cobre") return y + 0.2;
  if (mode === "laje" || mode === "laje-aparente" || mode === "entreforro") return y - 0.4;
  // Na terra a rede fica até ~60 cm abaixo do piso acabado: ainda é do pavimento.
  if (mode === "piso") return y + 1.0;
  if (mode === "canaleta") return y + 0.1;
  return y;
}

let runSerial = 1;
export function newRunId(): number {
  return runSerial++;
}

// ---- Identificadores na cena ----------------------------------------------------
// Pontos locados usam ids negativos pequenos; trechos usam a faixa ≤ −1.000.000.
const RUN_BASE = 1_000_000;
const FITTING_OFFSET = 500;

export const segmentElementId = (runId: number, i: number) => -(RUN_BASE + runId * 1000 + i);
export const fittingElementId = (runId: number, j: number) => -(RUN_BASE + runId * 1000 + FITTING_OFFSET + j);
/** Índice do segmento de um id de elemento de segmento (null para conexões ou outros ids). */
export function segmentIndexOf(id: number): number | null {
  if (id > -RUN_BASE) return null;
  const k = (-id - RUN_BASE) % 1000;
  return k < FITTING_OFFSET ? k : null;
}

/** Trecho dono de um id de elemento da cena, ou null. */
export function runIdOfElement(id: number): number | null {
  if (id > -RUN_BASE) return null;
  return Math.floor((-id - RUN_BASE) / 1000);
}

// ---- Geometria ---------------------------------------------------------------------
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 0 ? scale(a, 1 / l) : [0, 0, 0];
};
export const distance = (a: Vec3, b: Vec3) => len(sub(a, b));

const EPS = 0.0005; // 0,5 mm

/**
 * Base do perfil de um segmento: X = largura (horizontal), Z = altura.
 * Em segmentos horizontais, a altura fica na vertical.
 */
export function segmentBasis(dir: Vec3): { x: Vec3; z: Vec3 } {
  const d = norm(dir);
  let x = cross(d, [0, 1, 0]);
  if (len(x) < 1e-6) x = [1, 0, 0];
  x = norm(x);
  return { x, z: cross(x, d) };
}

/** Remove vértices repetidos e intermediários colineares. */
export function simplify(vertices: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (const v of vertices) {
    if (out.length && distance(out[out.length - 1], v) < EPS) continue;
    out.push(v);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      const d1 = norm(sub(b, a));
      const d2 = norm(sub(c, b));
      if (dot(d1, d2) > 1 - 1e-6) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

/** Restringe o próximo vértice ao eixo horizontal dominante (X ou Z), mantendo a cota. */
export function orthoSnap(prev: Vec3, candidate: Vec3): Vec3 {
  const dx = candidate[0] - prev[0];
  const dz = candidate[2] - prev[2];
  return Math.abs(dx) >= Math.abs(dz) ? [candidate[0], prev[1], prev[2]] : [prev[0], prev[1], candidate[2]];
}

/**
 * Direção em planta para trechos rígidos (dutos, tubulações, eletrocalhas, eletrodutos rígidos):
 * ortogonal (0°, 90°, 180°, 270°), liberando a diagonal (45°, 135°, 225°, 315°) quando a direção
 * do cursor está a até `tolDeg` dela. Mantém a cota.
 */
export function snap45(prev: Vec3, candidate: Vec3, tolDeg = 15): Vec3 {
  const dx = candidate[0] - prev[0];
  const dz = candidate[2] - prev[2];
  const l = Math.hypot(dx, dz);
  if (l < 1e-9) return [prev[0], prev[1], prev[2]];
  const a = (Math.atan2(dz, dx) * 180) / Math.PI;
  const diag = 45 + 90 * Math.round((a - 45) / 90);
  const deg = Math.abs(a - diag) <= tolDeg ? diag : 90 * Math.round(a / 90);
  const r = (deg * Math.PI) / 180;
  const ux = Math.round(Math.cos(r) * 1e12) / 1e12;
  const uz = Math.round(Math.sin(r) * 1e12) / 1e12;
  const along = dx * ux + dz * uz;
  return [prev[0] + ux * along, prev[1], prev[2] + uz * along];
}

/** Guia de referência: o elemento `from` fica na perpendicular do trecho em desenho no ponto `point`. */
export interface PerpendicularGuide {
  point: Vec3;
  from: Vec3;
  label: string;
}

/**
 * Rastreamento perpendicular: no trecho que sai de `prev` na direção de `candidate`, o ponto em que
 * um elemento existente (`anchors`) fica exatamente na perpendicular, se o cursor estiver a até `tol`
 * (m) dele. Vale o elemento mais perto do cursor; elementos sobre a própria linha ou atrás de `prev`
 * não contam.
 */
export function perpendicularGuide(prev: Vec3, candidate: Vec3, anchors: { p: Vec3; label: string }[], tol: number): PerpendicularGuide | null {
  const dx = candidate[0] - prev[0];
  const dz = candidate[2] - prev[2];
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return null;
  const ux = dx / l;
  const uz = dz / l;
  let best: PerpendicularGuide | null = null;
  let bestD = tol;
  for (const a of anchors) {
    const ax = a.p[0] - prev[0];
    const az = a.p[2] - prev[2];
    const t = ax * ux + az * uz;
    const off = Math.abs(ax * uz - az * ux);
    if (t < 0.01 || off < 0.01) continue;
    const d = Math.abs(t - l);
    if (d <= bestD) {
      bestD = d;
      best = { point: [prev[0] + ux * t, prev[1], prev[2] + uz * t], from: a.p, label: a.label };
    }
  }
  return best;
}

/** Restringe a direção em planta a múltiplos de `stepDeg` (ex.: 45° para eletrodutos rígidos), mantendo a cota. */
export function angleSnap(prev: Vec3, candidate: Vec3, stepDeg = 45): Vec3 {
  const dx = candidate[0] - prev[0];
  const dz = candidate[2] - prev[2];
  const l = Math.hypot(dx, dz);
  if (l < 1e-9) return [prev[0], prev[1], prev[2]];
  const step = (stepDeg * Math.PI) / 180;
  const a = Math.round(Math.atan2(dz, dx) / step) * step;
  const ux = Math.cos(a);
  const uz = Math.sin(a);
  const along = dx * ux + dz * uz;
  return [prev[0] + ux * along, prev[1], prev[2] + uz * along];
}

/**
 * Caminho ortogonal: sobe/desce até a elevação, anda em X e depois em Z
 * (ou o inverso) e desce/sobe até o destino.
 */
export function manhattanPath(from: Vec3, to: Vec3, elevation: number, firstAxis: "x" | "z" = "x"): Vec3[] {
  const a: Vec3 = [from[0], elevation, from[2]];
  const corner: Vec3 = firstAxis === "x" ? [to[0], elevation, from[2]] : [from[0], elevation, to[2]];
  const b: Vec3 = [to[0], elevation, to[2]];
  return simplify([from, a, corner, b, to]);
}

/**
 * Caminho horizontal na `elevation` que sai perpendicular à parede de origem (`nFrom`, normal
 * horizontal) e/ou chega perpendicular à parede de destino (`nTo`): o eletroduto nunca corre
 * ao longo da parede de onde sai. Sem normais, é o caminho ortogonal de sempre.
 */
export function perpendicularPath(from: Vec3, to: Vec3, elevation: number, nFrom: Vec3 | null, nTo: Vec3 | null): Vec3[] {
  if (!nFrom && !nTo) return manhattanPath(from, to, elevation);
  const a: Vec3 = [from[0], elevation, from[2]];
  const b: Vec3 = [to[0], elevation, to[2]];
  const d: [number, number] = [b[0] - a[0], b[2] - a[2]];
  const at = (p: Vec3, n: Vec3, k: number): Vec3 => [p[0] + n[0] * k, elevation, p[2] + n[2] * k];
  const dot = (n: Vec3) => d[0] * n[0] + d[1] * n[2];
  let mid: Vec3[];
  if (nFrom && nTo) {
    const cr = nFrom[0] * nTo[2] - nFrom[2] * nTo[0];
    if (Math.abs(cr) > 0.1) {
      // Paredes concorrentes: a perpendicular de uma encontra a da outra.
      const t = (d[0] * nTo[2] - d[1] * nTo[0]) / cr;
      mid = [at(a, nFrom, t)];
    } else {
      const k = dot(nFrom);
      // Paredes paralelas: sai, corre no meio e entra. Na mesma parede, o horizontal vai na laje/forro
      // sobre a própria parede (só duas curvas: sobe/desce em cada ponta), como na ligação piso-teto.
      mid = Math.abs(k) > 0.05 ? [at(a, nFrom, k / 2), at(b, nFrom, -k / 2)] : [];
    }
  } else if (nFrom) mid = [at(a, nFrom, dot(nFrom))];
  else mid = [at(b, nTo!, -dot(nTo!))];
  return simplify([from, a, ...mid, b, to]);
}

/**
 * Caminho horizontal com curvas de 45°: um trecho reto (em X ou Z) e um a 45° chegando ao destino.
 * Saindo de um ponto de parede (`nFrom`), se o reto correria ao longo da parede, sai a 45° e
 * faz o reto no fim; com o destino atrás da parede de origem, volta ao caminho ortogonal.
 */
export function diagonalPath(from: Vec3, to: Vec3, elevation: number, nFrom: Vec3 | null, nTo: Vec3 | null = null): Vec3[] {
  const a: Vec3 = [from[0], elevation, from[2]];
  const b: Vec3 = [to[0], elevation, to[2]];
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const m = Math.min(Math.abs(dx), Math.abs(dz));
  if (nFrom && dx * nFrom[0] + dz * nFrom[2] < -1e-3) return perpendicularPath(from, to, elevation, nFrom, nTo);
  if (m < 1e-3 || Math.abs(Math.abs(dx) - Math.abs(dz)) < 1e-3) return simplify([from, a, b, to]);
  const straight: Vec3 = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx) * (Math.abs(dx) - m), 0, 0] : [0, 0, Math.sign(dz) * (Math.abs(dz) - m)];
  const sl = Math.hypot(straight[0], straight[2]);
  const along = (n: Vec3 | null) => !!n && Math.abs((straight[0] * n[0] + straight[2] * n[2]) / sl) < 0.5;
  const diagFirst = along(nFrom) && !along(nTo);
  const mid: Vec3 = diagFirst ? [a[0] + Math.sign(dx) * m, elevation, a[2] + Math.sign(dz) * m] : [a[0] + straight[0], elevation, a[2] + straight[2]];
  return simplify([from, a, mid, b, to]);
}

/**
 * Chegada por uma face escolhida da caixa de destino (`n`: normal horizontal para fora da face):
 * o último trecho entra perpendicular à face. Com a origem do lado de trás da face, contorna
 * a caixa, passando a `clear` m da face.
 */
export function facePath(from: Vec3, to: Vec3, elevation: number, nFrom: Vec3 | null, n: Vec3, clear = 0.3): Vec3[] {
  const d = (to[0] - from[0]) * n[0] + (to[2] - from[2]) * n[2];
  if (d <= 1e-6) return perpendicularPath(from, to, elevation, nFrom, n);
  const a: Vec3 = [from[0], elevation, from[2]];
  const e: Vec3 = [to[0] + n[0] * clear, elevation, to[2] + n[2] * clear];
  const k = (e[0] - a[0]) * n[0] + (e[2] - a[2]) * n[2];
  const m: Vec3 = [a[0] + n[0] * k, elevation, a[2] + n[2] * k];
  return simplify([from, a, m, e, [to[0], elevation, to[2]], to]);
}

/**
 * Chegada à conexão de um equipamento (bocal com normal `n` e folga `clear`, m): na cota do
 * traçado até a frente do bocal, desce/sobe até a altura dele e entra perpendicular. Bocal com
 * normal vertical: desce/sobe direto sobre ele.
 */
export function portPath(from: Vec3, to: Vec3, elevation: number, nFrom: Vec3 | null, n: Vec3, clear: number): Vec3[] {
  if (Math.abs(n[1]) > 0.5) return perpendicularPath(from, to, elevation, nFrom, null);
  const a: Vec3 = [from[0], elevation, from[2]];
  const e: Vec3 = [to[0] + n[0] * clear, elevation, to[2] + n[2] * clear];
  const k = (e[0] - a[0]) * n[0] + (e[2] - a[2]) * n[2];
  const m: Vec3 = [a[0] + n[0] * k, elevation, a[2] + n[2] * k];
  return simplify([from, a, m, e, [e[0], to[1], e[2]], to]);
}

/** Aplica declividade (%) aos trechos horizontais, no sentido do primeiro para o último vértice. */
export function applySlope(vertices: Vec3[], slopePct: number): Vec3[] {
  if (!slopePct || vertices.length < 2) return vertices;
  let run = 0;
  return vertices.map((v, i) => {
    if (i > 0) {
      const p = vertices[i - 1];
      run += Math.hypot(v[0] - p[0], v[2] - p[2]);
    }
    return [v[0], v[1] - (slopePct / 100) * run, v[2]];
  });
}

export interface Segment {
  index: number;
  start: Vec3;
  end: Vec3;
  length: number;
}

export function runSegments(run: Run): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < run.vertices.length - 1; i++) {
    const start = run.vertices[i];
    const end = run.vertices[i + 1];
    out.push({ index: i, start, end, length: distance(start, end) });
  }
  return out;
}

/** Ponto a uma distância (m) do início do trecho, com a direção do segmento ali. */
export function pointAlongRun(run: Pick<Run, "vertices">, d: number): { point: Vec3; dir: Vec3 } {
  const v = run.vertices;
  let acc = 0;
  for (let i = 0; i < v.length - 1; i++) {
    const l = distance(v[i], v[i + 1]);
    if (l < 1e-9) continue;
    const dir: Vec3 = [(v[i + 1][0] - v[i][0]) / l, (v[i + 1][1] - v[i][1]) / l, (v[i + 1][2] - v[i][2]) / l];
    if (acc + l >= d - 1e-9 || i === v.length - 2) {
      const t = Math.max(0, Math.min(l, d - acc));
      return { point: [v[i][0] + dir[0] * t, v[i][1] + dir[1] * t, v[i][2] + dir[2] * t], dir };
    }
    acc += l;
  }
  return { point: v[0], dir: [1, 0, 0] };
}

/** Distância (m) desde o início do trecho até o ponto do eixo mais próximo de `p`. */
export function distanceAlongRun(run: Pick<Run, "vertices">, p: Vec3): number {
  const v = run.vertices;
  let acc = 0;
  let best = { d2: Infinity, at: 0 };
  for (let i = 0; i < v.length - 1; i++) {
    const a = v[i];
    const b = v[i + 1];
    const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const l = Math.sqrt(l2);
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2));
    const q: Vec3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
    const d2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
    if (d2 < best.d2) best = { d2, at: acc + t * l };
    acc += l;
  }
  return best.at;
}

export function runLength(run: Run): number {
  return runSegments(run).reduce((s, g) => s + g.length, 0);
}

/** Caixa envolvente do prisma do segmento (perfil × comprimento). */
export function segmentBBox(start: Vec3, end: Vec3, size: RunSize): BBox {
  const { x, z } = segmentBasis(sub(end, start));
  const hx = scale(x, size.width / 2000);
  const hz = scale(z, size.height / 2000);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of [start, end]) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const c = add(add(p, scale(hx, sx)), scale(hz, sz));
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], c[k]);
          max[k] = Math.max(max[k], c[k]);
        }
      }
    }
  }
  return { min, max };
}

/** Caixa orientada do prisma do segmento (cilindros aproximados pela caixa circunscrita). */
export function segmentOBB(start: Vec3, end: Vec3, size: RunSize): OBB {
  const d = sub(end, start);
  const l = len(d);
  const { x, z } = segmentBasis(d);
  return {
    center: scale(add(start, end), 0.5),
    axes: [x, norm(d), z],
    half: [size.width / 2000, l / 2, size.height / 2000],
  };
}

/** Ponto mais próximo de `p` sobre um segmento [a, b]. */
export function closestOnSegment(p: Vec3, a: Vec3, b: Vec3): { point: Vec3; t: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return { point: add(a, scale(ab, t)), t };
}

export interface RunHit {
  runId: number;
  segmentIndex: number;
  point: Vec3;
  distance: number;
}

// ---- Índice espacial dos trechos ----------------------------------------------------------
// Prédios com muitos apartamentos copiados têm milhares de trechos: as buscas de vizinhança
// (tês, emendas, terminais, pares ligados) olham só os trechos das células próximas, numa grade
// de 1 m, em vez de todos contra todos. Os resultados são os mesmos da busca completa.

const CELL = 1;
const cellKey = (i: number, j: number, k: number) => `${i},${j},${k}`;

export interface RunLocator {
  /** Igual a `nearestRun(p, runs, tol, exclude)`. */
  nearest(p: Vec3, tol: number, excludeRunId?: number): RunHit | null;
  /** Trechos com algum segmento a até `tol` de `p` (cada trecho uma vez, na ordem de `runs`). */
  within(p: Vec3, tol: number): Run[];
  /** Trechos com o primeiro ou o último vértice a menos de `tol` de `p`. */
  endsAt(p: Vec3, tol: number): Run[];
}

const locators = new WeakMap<Run[], RunLocator>();

export function runLocator(runs: Run[]): RunLocator {
  const hit = locators.get(runs);
  if (hit) return hit;
  const segs: { ri: number; s: Segment }[] = [];
  const grid = new Map<string, number[]>();
  const big: number[] = [];
  const ends = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / CELL);
  runs.forEach((r, ri) => {
    for (const s of runSegments(r)) {
      const si = segs.push({ ri, s }) - 1;
      const lo = [0, 1, 2].map((a) => cell(Math.min(s.start[a], s.end[a])));
      const hi = [0, 1, 2].map((a) => cell(Math.max(s.start[a], s.end[a])));
      const n = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1);
      if (n > 4000) {
        big.push(si);
        continue;
      }
      for (let i = lo[0]; i <= hi[0]; i++)
        for (let j = lo[1]; j <= hi[1]; j++)
          for (let k = lo[2]; k <= hi[2]; k++) {
            const key = cellKey(i, j, k);
            const list = grid.get(key);
            if (list) list.push(si);
            else grid.set(key, [si]);
          }
    }
    const vs = r.vertices;
    if (vs.length)
      for (const v of vs.length > 1 ? [vs[0], vs[vs.length - 1]] : [vs[0]]) {
        const key = cellKey(cell(v[0]), cell(v[1]), cell(v[2]));
        const list = ends.get(key);
        if (list) list.push(ri);
        else ends.set(key, [ri]);
      }
  });
  const around = <T>(m: Map<string, T[]>, p: Vec3, tol: number, out: Set<T>) => {
    for (let i = cell(p[0] - tol); i <= cell(p[0] + tol); i++)
      for (let j = cell(p[1] - tol); j <= cell(p[1] + tol); j++)
        for (let k = cell(p[2] - tol); k <= cell(p[2] + tol); k++) for (const x of m.get(cellKey(i, j, k)) ?? []) out.add(x);
    return out;
  };
  /** Segmentos candidatos na ordem da busca completa (trecho, depois segmento). */
  const candidates = (p: Vec3, tol: number) => [...around(grid, p, tol, new Set<number>(big))].sort((a, b) => a - b);
  const loc: RunLocator = {
    nearest(p, tol, excludeRunId) {
      let best: RunHit | null = null;
      for (const si of candidates(p, tol)) {
        const { ri, s } = segs[si];
        const r = runs[ri];
        if (r.id === excludeRunId) continue;
        const { point } = closestOnSegment(p, s.start, s.end);
        const d = distance(p, point);
        if (d <= tol && (!best || d < best.distance)) best = { runId: r.id, segmentIndex: s.index, point, distance: d };
      }
      return best;
    },
    within(p, tol) {
      const found = new Set<number>();
      for (const si of candidates(p, tol)) {
        const { ri, s } = segs[si];
        if (found.has(ri)) continue;
        if (distance(p, closestOnSegment(p, s.start, s.end).point) <= tol) found.add(ri);
      }
      return [...found].sort((a, b) => a - b).map((ri) => runs[ri]);
    },
    endsAt(p, tol) {
      const out: Run[] = [];
      for (const ri of [...around(ends, p, tol, new Set<number>())].sort((a, b) => a - b)) {
        const vs = runs[ri].vertices;
        if (distance(vs[0], p) < tol || distance(vs[vs.length - 1], p) < tol) out.push(runs[ri]);
      }
      return out;
    },
  };
  locators.set(runs, loc);
  return loc;
}

/** Trecho mais próximo de `p` (dentro da tolerância, em metros). */
export function nearestRun(p: Vec3, runs: Run[], tolerance: number, excludeRunId?: number): RunHit | null {
  let best: RunHit | null = null;
  for (const r of runs) {
    if (r.id === excludeRunId) continue;
    for (const s of runSegments(r)) {
      const { point } = closestOnSegment(p, s.start, s.end);
      const d = distance(p, point);
      if (d <= tolerance && (!best || d < best.distance)) best = { runId: r.id, segmentIndex: s.index, point, distance: d };
    }
  }
  return best;
}

// ---- Conexões -------------------------------------------------------------------------
export interface Fitting {
  runId: number;
  /** Índice da conexão dentro do trecho. */
  index: number;
  /** Redução: bandejas, dutos e tubulações; terminal só nas bandejas (eletrocalha, perfilado, leito). */
  kind: "curva" | "te" | "reducao" | "terminal";
  position: Vec3;
  /** Ângulo da curva em graus (curvas). */
  angle: number;
  size: RunSize;
  typeId: string;
  system: string;
  label: string;
  /** Bandejas: forma da conexão (nome do catálogo). */
  tray?: TrayFittingShape;
  /** Tê: trecho principal; redução: o trecho maior. */
  hostId?: number;
  /** Segunda metade de uma cruzeta (ou de um desvio): a peça já foi contada na outra. */
  secondary?: boolean;
}

const isTrayType = (typeId: string) => RUN_TYPE_BY_ID[typeId]?.segmentPredefined === "CABLETRAYSEGMENT";
const isBuswayType = (typeId: string) => RUN_TYPE_BY_ID[typeId]?.segmentPredefined === "BUSBARSEGMENT";

/** Tipo IFC da conexão (curva, tê, cruzeta, redução, terminal). */
export function fittingPredefined(f: Pick<Fitting, "kind" | "typeId" | "tray">): string {
  const t = RUN_TYPE_BY_ID[f.typeId];
  if (f.kind === "curva") return t.bendPredefined;
  if (f.kind === "reducao") return "REDUCER";
  if (f.kind === "terminal") return "USERDEFINED";
  return f.tray?.kind === "te" && f.tray.cross ? "CROSS" : t.teePredefined;
}

/**
 * Curvas em cada vértice interno com mudança de direção e tês onde a
 * extremidade de um trecho chega ao meio de outro do mesmo tipo de rede.
 */
const fittingCache = new WeakMap<Run[], Fitting[]>();

/** Direção do trecho saindo da ponta em `p`. */
function outDir(r: Run, p: Vec3): Vec3 {
  const v = r.vertices;
  return distance(v[0], p) < 0.005 ? norm(sub(v[1], v[0])) : norm(sub(v[v.length - 2], v[v.length - 1]));
}

export interface DuctSplit {
  /** Principal que chega (o maior), o que segue reto e o ramal. */
  upstream: Run;
  through: Run;
  branch: Run;
}

/**
 * Divisão de duto (tipo 1) no ponto `p`: três trechos de duto com ponta ali, dois alinhados (o
 * principal e o que segue) e o ramal de lado, todos na horizontal. `r` é um deles.
 */
export function ductSplitAt(r: Run, p: Vec3, atPoint: Run[]): DuctSplit | null {
  const runs = [r, ...atPoint.filter((o) => o.id !== r.id && isDuctRun(o) && o.vertices.length >= 2)];
  if (runs.length !== 3 || r.vertices.length < 2) return null;
  const dirs = runs.map((o) => outDir(o, p));
  if (dirs.some((d) => Math.abs(d[1]) > 0.1)) return null;
  for (let a = 0; a < 3; a++)
    for (let b = a + 1; b < 3; b++) {
      if (dot(dirs[a], dirs[b]) > -0.95) continue;
      const c = 3 - a - b;
      if (Math.abs(dot(dirs[c], dirs[a])) > 0.5) return null;
      const A = runs[a];
      const B = runs[b];
      const endsHere = (o: Run) => distance(o.vertices[o.vertices.length - 1], p) < 0.005;
      const upFirst = A.size.width !== B.size.width ? A.size.width > B.size.width : endsHere(A) || !endsHere(B);
      return { upstream: upFirst ? A : B, through: upFirst ? B : A, branch: runs[c] };
    }
  return null;
}

/** Dutos (qualquer construção) e tubulações do mesmo tipo levam redução entre bitolas diferentes. */
export function reducibleWith(a: Pick<Run, "typeId" | "size">, b: Pick<Run, "typeId" | "size">): boolean {
  if (a.size.label === b.size.label && a.typeId === b.typeId) return false;
  if (isDuctRun(a) && isDuctRun(b)) return true;
  const t = RUN_TYPE_BY_ID[a.typeId];
  if (!t || a.typeId !== b.typeId || t.refnet || t.segmentType !== "IFCPIPESEGMENT") return false;
  return a.size.width !== b.size.width || a.size.height !== b.size.height;
}

export function runFittings(runs: Run[]): Fitting[] {
  const cached = fittingCache.get(runs);
  if (cached) return cached;
  const out: Fitting[] = [];
  const byId = new Map(runs.map((r) => [r.id, r]));
  const loc = runLocator(runs);
  for (const r of runs) {
    let j = 0;
    // Desvio (bandejas): duas curvas horizontais de 45° em sentidos opostos com até 0,6 m entre elas.
    const turnAt = (i: number): number => {
      const v = r.vertices;
      if (i < 1 || i >= v.length - 1) return 0;
      const a = norm(sub(v[i], v[i - 1]));
      const b = norm(sub(v[i + 1], v[i]));
      if (Math.abs(a[1]) > 0.1 || Math.abs(b[1]) > 0.1) return 0;
      const ang = (Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI;
      if (Math.abs(ang - 45) > 3) return 0;
      // Esquerda (em planta) de a: (a.z, 0, −a.x).
      return a[2] * b[0] - a[0] * b[2] > 0 ? 1 : -1;
    };
    const offsetPair = (i: number): "first" | "second" | null => {
      if (!isTrayType(r.typeId)) return null;
      const v = r.vertices;
      const pair = (k: number) => {
        const t1 = turnAt(k);
        const t2 = turnAt(k + 1);
        return t1 !== 0 && t2 === -t1 && distance(v[k], v[k + 1]) <= 0.6;
      };
      // Pareia da esquerda para a direita: 45° → 45° → 45° forma um desvio e sobra uma curva.
      let k = 1;
      while (k < v.length - 2) {
        if (pair(k)) {
          if (k === i) return "first";
          if (k + 1 === i) return "second";
          k += 2;
        } else k++;
      }
      return null;
    };
    for (let i = 1; i < r.vertices.length - 1; i++) {
      const d1 = norm(sub(r.vertices[i], r.vertices[i - 1]));
      const d2 = norm(sub(r.vertices[i + 1], r.vertices[i]));
      const angle = (Math.acos(Math.min(1, Math.max(-1, dot(d1, d2)))) * 180) / Math.PI;
      if (angle < 1) continue;
      // Eletroduto flexível: curvatura livre; só leva curva na passagem vertical ↔ horizontal.
      if (RUN_TYPE_BY_ID[r.typeId].flexible && Math.abs(d1[1]) < 0.7 && Math.abs(d2[1]) < 0.7) continue;
      const rounded = Math.round(angle);
      let tray: TrayFittingShape | undefined;
      if (isTrayType(r.typeId)) {
        const nIn = norm(sub(d2, scale(d1, dot(d1, d2))));
        const vertical = Math.abs(d1[1]) > 0.5 || Math.abs(d2[1]) > 0.5 || Math.abs(nIn[1]) > 0.5;
        // Fundo para cima nos horizontais: interna quando a curva sobe a partir deles (ou chega descendo).
        const inner = Math.abs(d1[1]) <= 0.5 ? nIn[1] > 0 : d1[1] < 0;
        tray = { kind: "curva", angle: rounded, vertical, inner };
        const op = vertical ? null : offsetPair(i);
        if (op) {
          const first = op === "first" ? i : i - 1;
          tray.offset = turnAt(first) > 0 ? "esquerda" : "direita";
        }
      }
      const secondHalf = !!tray && tray.kind === "curva" && !!tray.offset && offsetPair(i) === "second";
      out.push({
        runId: r.id,
        index: j++,
        kind: "curva",
        position: r.vertices[i],
        angle: rounded,
        size: r.size,
        typeId: r.typeId,
        system: r.system,
        label: tray
          ? trayFittingLabel(r, tray)
          : isBuswayType(r.typeId)
            ? `Cotovelo ${Math.abs(d1[1]) > 0.5 || Math.abs(d2[1]) > 0.5 ? "vertical" : "horizontal"} ${rounded}°`
            : `Curva ${rounded}°`,
        tray,
        ...(secondHalf ? { secondary: true } : {}),
      });
    }
    const type = RUN_TYPE_BY_ID[r.typeId];
    const trayRun = isTrayType(r.typeId);
    const nv = r.vertices.length;
    for (const [ei, end] of [[0, r.vertices[0]], [nv - 1, r.vertices[nv - 1]]] as [number, Vec3][]) {
      if (!end) continue;
      const hit = loc.nearest(end, 0.005, r.id);
      if (!hit) {
        // Bandeja com a ponta livre: terminal de fechamento (a não ser que um ramal chegue nela).
        if (trayRun && nv >= 2 && !loc.endsAt(end, 0.005).some((o) => o.id !== r.id)) {
          const tray: TrayFittingShape = { kind: "terminal" };
          out.push({ runId: r.id, index: j++, kind: "terminal", position: end, angle: 0, size: r.size, typeId: r.typeId, system: r.system, label: trayFittingLabel(r, tray), tray });
        }
        continue;
      }
      const host = byId.get(hit.runId)!;
      const hostType = RUN_TYPE_BY_ID[host.typeId];
      // Só une redes do mesmo grupo (ex.: eletroduto em eletroduto).
      if (hostType.segmentType !== type.segmentType) continue;
      const isHostEnd = distance(hit.point, host.vertices[0]) < 0.005 || distance(hit.point, host.vertices[host.vertices.length - 1]) < 0.005;
      if (isHostEnd && isDuctRun(r)) {
        // Dutos: três pontas no mesmo ponto (o principal termina, outro segue reto e um sai de lado) = divisão (tipo 1).
        const sp = ductSplitAt(r, end, loc.endsAt(end, 0.005));
        if (sp) {
          if (sp.branch.id === r.id)
            out.push({ runId: r.id, index: j++, kind: "te", position: end, angle: 90, size: sp.upstream.size, typeId: sp.upstream.typeId, system: sp.upstream.system, label: `Divisão ${sp.upstream.size.label} → ${sp.through.size.label} + ${r.size.label}`, hostId: sp.upstream.id });
          continue;
        }
      }
      if (isHostEnd) {
        // Ponta com ponta: emenda; entre bandejas de larguras diferentes, redução (do lado da menor).
        if (trayRun && isTrayType(host.typeId) && host.typeId === r.typeId) {
          const big = host.size.width > r.size.width || (host.size.width === r.size.width && host.size.height > r.size.height);
          if (big) {
            const tray: TrayFittingShape = { kind: "reducao" };
            out.push({ runId: r.id, index: j++, kind: "reducao", position: end, angle: 0, size: { ...host.size, label: `${host.size.label} → ${r.size.label}` }, typeId: r.typeId, system: r.system, label: trayFittingLabel(r, tray), tray });
          }
        } else if (reducibleWith(r, host)) {
          // Dutos e tubulações: redução concêntrica do lado do trecho menor.
          const a = r.size.width * r.size.height;
          const b = host.size.width * host.size.height;
          if (b > a || (b === a && host.size.width > r.size.width)) {
            const kind = isDuctRun(r) && (RUN_TYPE_BY_ID[r.typeId].profile !== hostType.profile || r.typeId !== host.typeId) ? "Transição" : "Redução";
            out.push({ runId: r.id, index: j++, kind: "reducao", position: end, angle: 0, size: { ...host.size, label: `${host.size.label} → ${r.size.label}` }, typeId: r.typeId, system: r.system, label: `${kind} ${host.size.label} → ${r.size.label}`, hostId: host.id });
          }
        }
        continue;
      }
      let tray: TrayFittingShape | undefined;
      if (trayRun && isTrayType(host.typeId)) {
        const hs = runSegments(host)[hit.segmentIndex];
        const e = norm(sub(hs.end, hs.start));
        const next = r.vertices[ei === 0 ? 1 : nv - 2];
        const away = norm(sub(next, end));
        const tee = Math.abs(e[1]) > 0.5 ? "derivacao" : away[1] > 0.5 ? "subida" : away[1] < -0.5 ? "descida" : "horizontal";
        // Cruzeta: outro ramal sai do mesmo ponto da principal, para o lado oposto.
        const twin = tee === "horizontal" && loc.endsAt(end, 0.005).find((o) => {
          if (o.id === r.id || o.id === host.id || !isTrayType(o.typeId)) return false;
          const k = distance(o.vertices[0], end) < 0.005 ? 0 : distance(o.vertices[o.vertices.length - 1], end) < 0.005 ? o.vertices.length - 1 : -1;
          if (k < 0 || o.vertices.length < 2) return false;
          const aw = norm(sub(o.vertices[k === 0 ? 1 : k - 1], o.vertices[k]));
          return dot(aw, away) < -0.9;
        });
        tray = { kind: "te", tee, cross: !!twin };
        // Ramal inclinado (≈ 45°) no principal: junção à direita/esquerda do sentido dele.
        if (tee === "horizontal" && Math.abs(dot(away, e)) > 0.5)
          tray.junction = e[2] * away[0] - e[0] * away[2] > 0 ? "esquerda" : "direita";
        if (twin && twin.id < r.id) {
          out.push({ runId: r.id, index: j++, kind: "te", position: hit.point, angle: 90, size: host.size, typeId: host.typeId, system: host.system, label: trayFittingLabel(host, tray), tray, secondary: true, hostId: host.id });
          continue;
        }
      }
      // Barramento blindado: tê horizontal ou vertical e cruzeta (dois ramais opostos no mesmo ponto).
      let busLabel: string | null = null;
      if (isBuswayType(r.typeId) && isBuswayType(host.typeId)) {
        const hs = runSegments(host)[hit.segmentIndex];
        const e = norm(sub(hs.end, hs.start));
        const next = r.vertices[ei === 0 ? 1 : nv - 2];
        const away = norm(sub(next, end));
        const vertical = Math.abs(e[1]) > 0.5 || Math.abs(away[1]) > 0.5;
        const twin =
          !vertical &&
          loc.endsAt(end, 0.005).find((o) => {
            if (o.id === r.id || o.id === host.id || !isBuswayType(o.typeId) || o.vertices.length < 2) return false;
            const k = distance(o.vertices[0], end) < 0.005 ? 0 : distance(o.vertices[o.vertices.length - 1], end) < 0.005 ? o.vertices.length - 1 : -1;
            if (k < 0) return false;
            return dot(norm(sub(o.vertices[k === 0 ? 1 : k - 1], o.vertices[k])), away) < -0.9;
          });
        busLabel = twin ? "Cruzeta horizontal" : `Tê ${vertical ? "vertical" : "horizontal"}`;
        if (twin && twin.id < r.id) {
          out.push({ runId: r.id, index: j++, kind: "te", position: hit.point, angle: 90, size: host.size, typeId: host.typeId, system: host.system, label: busLabel, secondary: true, hostId: host.id });
          continue;
        }
      }
      out.push({
        runId: r.id,
        index: j++,
        kind: "te",
        position: hit.point,
        angle: 90,
        size: host.size,
        typeId: host.typeId,
        system: host.system,
        label: tray ? trayFittingLabel(host, tray) : busLabel ? busLabel : type.refnet && hostType.refnet ? `Refnet ${r.params?.[FRIGO_PARAM.refnet] || "(a dimensionar)"}`.trim() : "Tê",
        tray,
        hostId: host.id,
      });
    }
  }
  fittingCache.set(runs, out);
  return out;
}

// ---- Etiquetas e elementos ----------------------------------------------------------
export function nextRunTag(runs: Run[], prefix: string): string {
  const re = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const r of runs) {
    const m = r.tag.match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${max + 1}`;
}

/** Elementos (segmentos e conexões) para filtros, quantitativos e interferências. */
export function runElements(runs: Run[], levels: StoreyLevel[]): ElementInfo[] {
  const out: ElementInfo[] = [];
  const byIdEl = new Map(runs.map((r) => [r.id, r]));
  for (const r of runs) {
    const t = RUN_TYPE_BY_ID[r.typeId];
    for (const s of runSegments(r)) {
      if (s.length < EPS) continue;
      out.push({
        expressID: segmentElementId(r.id, s.index),
        globalId: derivedGuid(r.guid, s.index),
        ifcType: t.segmentType,
        name: `${r.tag} - ${t.label} ${r.size.label}`,
        objectType: t.label,
        predefinedType: t.segmentPredefined,
        storey: storeyAt(storeyProbeY(r, Math.min(s.start[1], s.end[1])), levels),
        systems: r.system ? [r.system] : [],
        discipline: t.discipline,
        category: "segmento",
        bbox: segmentBBox(s.start, s.end, r.size),
        length: s.length,
        size: r.size.label,
        origin: "locacao",
        obb: segmentOBB(s.start, s.end, r.size),
      });
    }
  }
  for (const f of runFittings(runs)) {
    const t = RUN_TYPE_BY_ID[f.typeId];
    // Eletrodutos não têm tê: a derivação é feita numa caixa de passagem (ver conduits.ts).
    if (f.kind === "te" && t.segmentPredefined === "CONDUITSEGMENT") continue;
    if (f.secondary) continue;
    const r = byIdEl.get(f.runId)!;
    const half = (Math.max(f.size.width, f.size.height) * 0.6) / 1000;
    out.push({
      expressID: fittingElementId(f.runId, f.index),
      globalId: derivedGuid(r.guid, FITTING_OFFSET + f.index),
      ifcType: t.fittingType,
      name: `${r.tag} - ${f.label} ${f.size.label}`,
      objectType: f.label,
      predefinedType: fittingPredefined(f),
      storey: storeyAt(storeyProbeY(r, f.position[1]), levels),
      systems: f.system ? [f.system] : [],
      discipline: t.discipline,
      category: getCategory(t.fittingType),
      bbox: { min: f.position.map((v) => v - half) as Vec3, max: f.position.map((v) => v + half) as Vec3 },
      length: null,
      size: f.size.label,
      origin: "locacao",
      obb: { center: f.position, axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [half, half, half] },
    });
  }
  return out;
}


const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function runProperties(r: Run): PropertyGroup[] {
  const t = RUN_TYPE_BY_ID[r.typeId];
  const fittings = runFittings([r]);
  return [
    {
      name: "Traçado",
      kind: "propriedades",
      values: [
        { name: "Etiqueta", value: r.tag },
        { name: "Tipo", value: t.label },
        { name: "Bitola", value: r.size.label },
        { name: "Material", value: t.material },
        { name: "Sistema", value: r.system },
        ...(r.install ? [{ name: "Instalação", value: capitalize(INSTALL_LABEL[r.install.mode]) + (r.install.mode === "piso" && r.install.external ? " (área externa)" : "") }] : []),
        ...(t.flexible ? [{ name: "Eletroduto", value: "flexível (curvatura livre)" }] : t.conduitMaterial ? [{ name: "Eletroduto", value: "rígido (curvas de 45° e 90°)" }] : []),
        { name: "Comprimento total (m)", value: Math.round(runLength(r) * 100) / 100 },
        { name: "Segmentos", value: runSegments(r).length },
        { name: "Curvas", value: fittings.filter((f) => f.kind === "curva").length },
        ...(r.slope ? [{ name: "Declividade (%)", value: r.slope }] : []),
        ...Object.entries(r.params).map(([name, value]) => ({ name, value })),
      ],
    },
    ...buswayProperties(r),
  ];
}

const fmt = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Dados de catálogo do barramento blindado (fabricante, construção, IP, R/X/k, peso) e conferência Enel. */
function buswayProperties(r: Run): PropertyGroup[] {
  const line = buswayLineOfRunType(r.typeId);
  if (!line) return [];
  const rating = findRating(line, buswayCurrent(r.size));
  const k = rating ? ratingK(rating) : null;
  const L = runLength(r);
  return [
    {
      name: "Barramento blindado",
      kind: "propriedades",
      values: [
        { name: "Fabricante", value: line.fabricante },
        { name: "Linha", value: line.linha },
        { name: "Construção", value: CONSTRUCTION_LABEL[line.construcao] },
        { name: "Grau de proteção", value: `IP${line.ip}` },
        { name: "Condutores", value: line.material === "cobre" ? "cobre" : "alumínio" },
        { name: "Invólucro", value: line.involucro },
        { name: "Seção do invólucro (mm)", value: `${r.size.width} × ${r.size.height}` },
        ...(rating?.dutos && rating.dutos > 1 ? [{ name: "Dutos na carcaça", value: rating.dutos }] : []),
        ...(rating?.pilhas && rating.pilhas > 1 ? [{ name: "Perfis empilhados", value: rating.pilhas }] : []),
        ...(rating?.correnteVertical ? [{ name: "Corrente na vertical (A)", value: rating.correnteVertical }] : []),
        ...(rating?.r !== undefined ? [{ name: "R (mΩ/m)", value: rating.r }] : []),
        ...(rating?.x !== undefined ? [{ name: "X (mΩ/m)", value: rating.x }] : []),
        ...(k !== null ? [{ name: "k em cosφ 0,92 (V/100 m·A)", value: fmt(k, 5) }] : []),
        ...(rating?.peso ? [{ name: "Peso (kg/m)", value: rating.peso }, { name: "Peso do trecho (kg)", value: fmt(rating.peso * L, 1) }] : []),
        { name: "Elemento reto (m)", value: line.elemento + (line.elementoDoCatalogo ? "" : " (adotado)") },
        { name: "Enel — entrada coletiva", value: atendeEnel(line) ? `atende (IP${line.ip} ≥ IP${ENEL_IP_MIN})` : `não atende: exige IP${ENEL_IP_MIN} e IK-08` },
        { name: "Fonte", value: line.fonte },
      ],
    },
  ];
}

const GUID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** GlobalId estável derivado do GlobalId do trecho e de um índice (até 262.143). */
export function derivedGuid(base: string, n: number): string {
  const suffix = [Math.floor(n / 4096) % 64, Math.floor(n / 64) % 64, n % 64].map((i) => GUID_CHARS[i]).join("");
  // Troca o 4º caractere para não colidir com o GlobalId do próprio trecho.
  return base.slice(0, 3) + GUID_CHARS[(GUID_CHARS.indexOf(base[3]) + 1) % 64] + base.slice(4, 19) + suffix;
}

export type AutoRouteMode = "individual" | "cadeia";

/**
 * Caminhos ortogonais ligando cada origem ao destino na elevação dada.
 * - individual: cada origem vai direto ao destino (home-run);
 * - cadeia: liga o destino à origem mais próxima, esta à próxima mais próxima, e assim por diante.
 * Os caminhos vão no sentido origem → destino.
 */
export function autoRoute(sources: Vec3[], target: Vec3, elevation: number, mode: AutoRouteMode): Vec3[][] {
  if (mode === "individual") return sources.map((s) => manhattanPath(s, target, elevation));
  const remaining = [...sources];
  const paths: Vec3[][] = [];
  let current = target;
  while (remaining.length) {
    let best = 0;
    for (let i = 1; i < remaining.length; i++) {
      if (distance(remaining[i], current) < distance(remaining[best], current)) best = i;
    }
    const next = remaining.splice(best, 1)[0];
    paths.push(manhattanPath(next, current, elevation));
    current = next;
  }
  return paths;
}

/** Ids de elementos da cena (segmentos e conexões) de um trecho. */
export function runElementIds(run: Run, fittings: Fitting[]): number[] {
  return [
    ...runSegments(run).map((s) => segmentElementId(run.id, s.index)),
    ...fittings.filter((f) => f.runId === run.id).map((f) => fittingElementId(run.id, f.index)),
  ];
}

/**
 * Pares conectados que não devem ser tratados como interferência: o trecho
 * e o ponto onde ele começa ou termina, e trechos ligados entre si (tês e emendas).
 */
export function connectedPairs(runs: Run[], points: PlacedPoint[]): (a: number, b: number) => boolean {
  const fittings = runFittings(runs);
  const fitByRun = new Map<number, Fitting[]>();
  for (const f of fittings) fitByRun.set(f.runId, [...(fitByRun.get(f.runId) ?? []), f]);
  const groups = new Map<number, number[]>(runs.map((r) => [r.id, runElementIds(r, fitByRun.get(r.id) ?? [])]));
  const pairs = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const link = (as: number[], bs: number[]) => {
    for (const a of as) for (const b of bs) pairs.add(key(a, b));
  };
  const inside = (p: Vec3, pt: PlacedPoint) => endInPoint(p, pt, COMPONENT_BY_ID[pt.componentId]);
  // Pontos numa grade de 1 m, cada um nas células que o seu alcance (peça e caixa embutida) cobre.
  const pgrid = new Map<string, PlacedPoint[]>();
  const pc = (v: number) => Math.floor(v / CELL);
  for (const pt of points) {
    const def = COMPONENT_BY_ID[pt.componentId];
    let reach = 0.05;
    if (def) {
      const o = pointOBB(pt, def);
      reach = distance(o.center, pt.position) + Math.hypot(...o.half) + 0.6;
    }
    const P = pt.position;
    for (let i = pc(P[0] - reach); i <= pc(P[0] + reach); i++)
      for (let j = pc(P[1] - reach); j <= pc(P[1] + reach); j++)
        for (let k = pc(P[2] - reach); k <= pc(P[2] + reach); k++) {
          const kk = cellKey(i, j, k);
          const l = pgrid.get(kk);
          if (l) l.push(pt);
          else pgrid.set(kk, [pt]);
        }
  }
  const loc = runLocator(runs);
  for (const r of runs) {
    const ends = [r.vertices[0], r.vertices[r.vertices.length - 1]].filter(Boolean);
    const near = new Set<PlacedPoint>();
    for (const e of ends) for (const pt of pgrid.get(cellKey(pc(e[0]), pc(e[1]), pc(e[2]))) ?? []) near.add(pt);
    for (const pt of near) if (ends.some((e) => inside(e, pt))) link(groups.get(r.id)!, [pt.id]);
    const others = new Set<Run>();
    for (const e of ends) for (const o of loc.within(e, 0.005)) if (o.id !== r.id) others.add(o);
    for (const other of others) link(groups.get(r.id)!, groups.get(other.id)!);
  }
  return (a, b) => pairs.has(key(a, b));
}

/**
 * Arco por três pontos (início, um ponto do arco e fim) no plano horizontal do início,
 * discretizado em vértices a cada `stepDeg` graus no máximo. Retorna do início ao fim,
 * inclusive; pontos alinhados (ou coincidentes) dão o segmento reto.
 * Usado no eletroduto flexível, que faz curvas livres sem conexões.
 */
export function arcThrough(a: Vec3, m: Vec3, b: Vec3, stepDeg = 7.5): Vec3[] {
  const y = a[1];
  const [ax, az, mx, mz, bx, bz] = [a[0], a[2], m[0], m[2], b[0], b[2]];
  const d = 2 * (ax * (mz - bz) + mx * (bz - az) + bx * (az - mz));
  const chord = Math.hypot(bx - ax, bz - az);
  if (chord < 1e-6 || Math.abs(d) < 1e-9 * Math.max(1, chord * chord)) return [a, [b[0], y, b[2]]];
  const s1 = ax * ax + az * az;
  const s2 = mx * mx + mz * mz;
  const s3 = bx * bx + bz * bz;
  const cx = (s1 * (mz - bz) + s2 * (bz - az) + s3 * (az - mz)) / d;
  const cz = (s1 * (bx - mx) + s2 * (ax - bx) + s3 * (mx - ax)) / d;
  const r = Math.hypot(ax - cx, az - cz);
  // Raio enorme frente à corda: na prática, reto.
  if (r > 1e3 * chord) return [a, [b[0], y, b[2]]];
  const ang = (x: number, z: number) => Math.atan2(z - cz, x - cx);
  const t0 = ang(ax, az);
  const norm2pi = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  // Sentido: o que passa pelo ponto do meio.
  const ccw = norm2pi(ang(mx, mz) - t0) < norm2pi(ang(bx, bz) - t0);
  const sweep = ccw ? norm2pi(ang(bx, bz) - t0) : -norm2pi(t0 - ang(bx, bz));
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / ((stepDeg * Math.PI) / 180) - 1e-9));
  const out: Vec3[] = [a];
  for (let i = 1; i < n; i++) {
    const t = t0 + (sweep * i) / n;
    out.push([cx + r * Math.cos(t), y, cz + r * Math.sin(t)]);
  }
  out.push([b[0], y, b[2]]);
  return out;
}

// ---- Pontas livres (alças na planta) --------------------------------------------------------

export type RunEnd = "start" | "end";

/** Pontas do trecho que não encostam em nada (outro trecho ou ponto locado). */
export function freeEnds(run: Run, runs: Run[], points: PlacedPoint[]): RunEnd[] {
  const vs = run.vertices;
  if (vs.length < 2) return [];
  const loc = runLocator(runs);
  const out: RunEnd[] = [];
  for (const which of ["start", "end"] as const) {
    const e = which === "start" ? vs[0] : vs[vs.length - 1];
    if (loc.within(e, 0.005).some((o) => o.id !== run.id)) continue;
    if (points.some((p) => Math.abs(p.position[1] - e[1]) < 3 && endInPoint(e, p, COMPONENT_BY_ID[p.componentId]))) continue;
    out.push(which);
  }
  return out;
}

/**
 * Estica ou encurta o trecho pela ponta `which`, ao longo do último segmento: `frac` é o novo
 * comprimento do segmento em frações do atual (mínimo 2 cm). Trecho igual se não der.
 */
export function stretchRunEnd(run: Run, which: RunEnd, frac: number): Run {
  const vs = run.vertices;
  if (vs.length < 2 || !Number.isFinite(frac)) return run;
  const i = which === "start" ? 0 : vs.length - 1;
  const j = which === "start" ? 1 : vs.length - 2;
  const a = vs[j];
  const b = vs[i];
  const L = distance(a, b);
  if (L < 1e-6) return run;
  const k = Math.max(frac, 0.02 / L);
  const nb: Vec3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const vertices = vs.map((v, n) => (n === i ? nb : v));
  return { ...run, vertices };
}
