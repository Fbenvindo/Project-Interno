// Tipos de sistema das redes (padrão do escritório): sigla e descrição. O sistema do trecho é
// gravado como "SIGLA - descrição" (ex.: "AFR - Água fria potável alimentada por válvula
// redutora"); a sigla vira o prefixo da etiqueta do trecho (AFR-1) e da TAG de prumada.
import type { Discipline } from "./types";

export interface SystemDef {
  code: string;
  label: string;
  /** Instalações em que o sistema é oferecido (pela disciplina do tipo de trecho). */
  disciplines: Discipline[];
  /** Palavra usada para a cor de impressão por sistema (ver plan/systemColor). */
  hint?: string;
}

const ELE: Discipline[] = ["eletrica", "telecom"];
const HID: Discipline[] = ["hidraulica"];
const INC: Discipline[] = ["incendio"];
const AVAC: Discipline[] = ["hvac"];

const s = (
  code: string,
  label: string,
  disciplines: Discipline[],
  hint?: string,
): SystemDef => ({ code, label, disciplines, ...(hint ? { hint } : {}) });

/** Água quente: as mesmas variantes da água de reúso (AR → AQ) e a solar (AS). */
const hot = (p: "AQ" | "AS", what: string): SystemDef[] => [
  s(`${p}G`, `${what} por gravidade`, HID, "quente"),
  s(`${p}P`, `${what} alimentada por sistema de pressurização`, HID, "quente"),
  s(`${p}R`, `${what} alimentada por válvula redutora`, HID, "quente"),
];

/** Exaustão e o ar externo correspondente (EX → AE). */
const exhaust = (k: string, what: string): SystemDef[] => [
  s(`EX${k}`, `Exaustão de ${what}`, AVAC, "exaust"),
  s(`AE${k}`, `Ar externo de ${what}`, AVAC),
];

export const SYSTEM_CATALOG: SystemDef[] = [
  // Elétrica
  s("EAL", "Elétrica - Alimentadores", ELE, "alimentadores"),
  s("EIL", "Elétrica - Iluminação", ELE, "iluminação"),
  s("ETO", "Elétrica - Tomadas", ELE, "tomada"),
  s("EIT", "Elétrica - Iluminação e tomadas", ELE, "iluminação"),
  s("ENB", "Elétrica - Circuitos de no-break", ELE, "circuito"),
  s("EEM", "Elétrica - Circuitos de emergência", ELE, "emergência"),
  s(
    "EIN",
    "Elétrica - Circuitos para equipamentos de incêndio",
    ELE,
    "circuito",
  ),
  // Sistemas eletrônicos
  s("SVD", "Sistema de voz e dados", ELE, "dados"),
  s("SSO", "Sistema de sonorização", ELE, "sinal"),
  s("SCA", "Sistema de controle de acesso", ELE, "sinal"),
  s("SSE", "Sistema de segurança", ELE, "sinal"),
  s("SCF", "Sistema de circuito fechado de TV", ELE, "sinal"),
  s("SSP", "Sistema de supervisão / automação predial", ELE, "sinal"),
  s(
    "SDA",
    "Sistema de detecção e alarme de incêndio",
    [...ELE, ...INC],
    "sinal",
  ),
  // Água fria potável
  s("RAF", "Recalque de água fria potável", HID, "fria"),
  s("RPA", "Ramal predial de água fria potável", HID, "fria"),
  s("AFG", "Água fria potável por gravidade", HID, "fria"),
  s("AFP", "Água fria potável por sistema de pressurização", HID, "fria"),
  s("AFR", "Água fria potável alimentada por válvula redutora", HID, "fria"),
  // Água de reúso
  s("RAR", "Recalque de água de reúso", HID, "reuso"),
  s("ARG", "Água de reúso por gravidade", HID, "reuso"),
  s(
    "ARP",
    "Água de reúso alimentada por sistema de pressurização",
    HID,
    "reuso",
  ),
  s("ARR", "Água de reúso alimentada por válvula redutora", HID, "reuso"),
  // Água quente e solar
  ...hot("AQ", "Água quente"),
  ...hot("AS", "Água quente solar"),
  s("RAQ", "Retorno de água quente", HID, "quente"),
  s("RAS", "Retorno de água quente solar", HID, "quente"),
  // Esgoto, pluviais e recalques
  s("ESG", "Rede de esgoto sanitário", HID, "esgoto"),
  s("EGO", "Rede de esgoto gorduroso", HID, "esgoto"),
  s("EES", "Rede de esgoto espumoso", HID, "esgoto"),
  s("EAS", "Rede de esgoto de águas servidas", HID, "esgoto"),
  s("APC", "Rede de águas pluviais de cobertura", HID, "pluvial"),
  s("APG", "Rede de águas pluviais gerais", HID, "pluvial"),
  s("RES", "Rede de recalque de esgoto", HID, "esgoto"),
  s("RAP", "Rede de recalque de águas pluviais", HID, "pluvial"),
  // RAS já é o retorno de água quente solar: o recalque de águas servidas usa RSV.
  s("RSV", "Rede de recalque de águas servidas", HID, "esgoto"),
  s("RDR", "Rede de recalque de drenagem", HID, "pluvial"),
  // Incêndio
  s("HID", "Rede de hidrantes", INC, "hidrante"),
  s("SPK", "Rede de chuveiros automáticos (sprinkler)", INC, "sprinkler"),
  s("INC", "Rede de incêndio", INC),
  // Climatização e ventilação
  s("RFR", "Rede frigorígena", AVAC, "frigor"),
  s("AGP", "Rede de água gelada primária", AVAC),
  s("AGS", "Rede de água gelada secundária", AVAC),
  s("AGT", "Rede de água gelada terciária", AVAC),
  s("RAG", "Retorno de água gelada", AVAC, "retorno"),
  ...exhaust("S", "sanitários"),
  ...exhaust("C", "cozinha"),
  ...exhaust("G", "garagem"),
  ...exhaust("A", "áreas gerais"),
  ...exhaust("T", "áreas técnicas"),
  s("IAC", "Insuflamento de ar climatizado", AVAC, "insuflamento"),
  s("RAC", "Retorno de ar climatizado", AVAC, "retorno"),
];

export const SYSTEM_BY_CODE: Record<string, SystemDef> = Object.fromEntries(
  SYSTEM_CATALOG.map((d) => [d.code, d]),
);

/** Texto gravado no trecho. */
export const systemText = (d: SystemDef) => `${d.code} - ${d.label}`;

/** Sistema do catálogo pelo texto do trecho ("AFR - …" ou só "AFR"); null se não for do catálogo. */
export function systemOf(text: string | null | undefined): SystemDef | null {
  const m = (text ?? "").trim().match(/^([A-Z]{3})(?:\s*[-–—]|\s*$)/);
  return (m && SYSTEM_BY_CODE[m[1]]) || null;
}

/** Sistemas oferecidos para um tipo de trecho (pela disciplina dele). */
export const systemsFor = (discipline: Discipline): SystemDef[] =>
  SYSTEM_CATALOG.filter((d) => d.disciplines.includes(discipline));

/** Sistema inicial de cada tipo de trecho (null: mantém o do tipo, ex.: gás, dreno, ventilação sanitária). */
export function defaultSystemCode(
  typeId: string,
  discipline: Discipline,
): string | null {
  if (/^barramento/.test(typeId)) return "EAL";
  if (typeId === "eletroduto-dados") return "SVD";
  if (discipline === "eletrica") return "EIT";
  if (discipline === "telecom") return "SVD";
  if (/^agua-fria/.test(typeId)) return "AFG";
  if (/^agua-quente/.test(typeId)) return "AQG";
  if (/^esgoto/.test(typeId)) return "ESG";
  if (typeId === "pluvial") return "APG";
  if (typeId === "incendio-cpvc") return "SPK";
  if (discipline === "incendio") return "HID";
  if (/frigo|frigor|cobre-frig/.test(typeId)) return "RFR";
  if (typeId === "duto-retangular" || /^duto/.test(typeId)) return "IAC";
  return null;
}

/** Prefixo da etiqueta do trecho: a sigla do sistema, senão o prefixo do tipo. */
export const tagPrefixFor = (
  system: string | null | undefined,
  typePrefix: string,
) => systemOf(system)?.code ?? typePrefix;
