// Unidade de desenho (Configurações › Unidades): como os comprimentos aparecem nas cotas e nas
// medições e como os valores digitados são lidos. O modelo continua em metros; só muda a
// apresentação e a entrada.

export type LengthUnit = "mm" | "cm" | "m";

export interface LengthFormat {
  unit: LengthUnit;
  /** Casas decimais do texto das cotas (null: o padrão da unidade). */
  dimDecimals: number | null;
}

export const UNIT_FACTOR: Record<LengthUnit, number> = {
  mm: 1000,
  cm: 100,
  m: 1,
};
export const UNIT_LABEL: Record<LengthUnit, string> = {
  mm: "milímetros (mm)",
  cm: "centímetros (cm)",
  m: "metros (m)",
};
/** Casas decimais padrão das cotas e das medições em cada unidade. */
const DIM_DECIMALS: Record<LengthUnit, number> = { mm: 0, cm: 1, m: 2 };
const MEASURE_DECIMALS: Record<LengthUnit, number> = { mm: 0, cm: 1, m: 3 };

let current: LengthFormat = { unit: "m", dimDecimals: null };

export function setLengthFormat(f: LengthFormat) {
  current = { ...f };
}

export function getLengthFormat(): LengthFormat {
  return current;
}

const br = (v: number, dec: number) => v.toFixed(dec).replace(".", ",");

/** Casas decimais das cotas no formato atual. */
export function dimDecimals(f: LengthFormat = current): number {
  return f.dimDecimals ?? DIM_DECIMALS[f.unit];
}

/** Texto da cota (sem unidade, como nos desenhos): 2,35 (m) · 235,0 (cm) · 2350 (mm). */
export function fmtDim(meters: number, f: LengthFormat = current): string {
  return br(meters * UNIT_FACTOR[f.unit], dimDecimals(f));
}

/** Comprimento com a unidade (medições, mensagens): "2,350 m" · "235,0 cm" · "2350 mm". */
export function fmtLength(meters: number, f: LengthFormat = current): string {
  return `${br(meters * UNIT_FACTOR[f.unit], MEASURE_DECIMALS[f.unit])} ${f.unit}`;
}

/** Valor sem unidade nas casas da medição (Δx, Δy…). */
export function fmtLengthValue(
  meters: number,
  f: LengthFormat = current,
): string {
  return br(meters * UNIT_FACTOR[f.unit], MEASURE_DECIMALS[f.unit]);
}

/** Valor digitado na unidade atual → metros (aceita vírgula). NaN se inválido. */
export function parseLength(text: string, f: LengthFormat = current): number {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(n) ? n / UNIT_FACTOR[f.unit] : NaN;
}

/** Metros → número na unidade atual (para campos de edição), sem ruído de ponto flutuante. */
export function toUnit(meters: number, f: LengthFormat = current): number {
  return Math.round(meters * UNIT_FACTOR[f.unit] * 1e6) / 1e6;
}
