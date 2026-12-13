// Rede frigorífica de VRF (par de cobre isolado): bitolas, refnets, dimensionamento pela topologia
// (condensadora → refnets → evaporadoras) e verificação dos limites de tubulação.
//
// Tabelas no padrão Daikin VRV IV (R-410A, 2 tubos):
//  - juntas refnet por índice de capacidade a jusante: < 200 KHRQ22M20T, 200–289 KHRQ22M29T9,
//    290–639 KHRQ22M64T, ≥ 640 KHRQ22M75T; coletores KHRQ22M29H/64H/75H;
//  - tubo entre refnets: < 150 15,9/9,5; 150–199 19,1/9,5; 200–289 22,2/9,5; 290–419 28,6/12,7;
//    420–639 28,6/15,9; 640–919 34,9/19,1; ≥ 920 41,3/19,1 (gás/líquido, mm);
//  - linha principal pela capacidade da condensadora e ramal da evaporadora pelo índice dela;
//  - limites: 165 m real (190 m equivalente) até a evaporadora mais distante, 1000 m de rede,
//    40 m após o primeiro refnet, 50 m de desnível condensadora–evaporadora (40 m com a
//    condensadora abaixo) e 30 m entre evaporadoras.
// Valores de referência para estudo: confira o manual de instalação do modelo especificado.
import type { RunSize } from "./runs";

export const FRIGO_RUN_TYPE = "frigorifica-cobre";
export const isFrigoRun = (r: { typeId: string }) =>
  r.typeId === FRIGO_RUN_TYPE;

/** Diâmetros externos do tubo de cobre (mm) e designação em polegadas. */
export const COBRE: [number, string][] = [
  [6.4, '1/4"'],
  [9.5, '3/8"'],
  [12.7, '1/2"'],
  [15.9, '5/8"'],
  [19.1, '3/4"'],
  [22.2, '7/8"'],
  [28.6, '1.1/8"'],
  [34.9, '1.3/8"'],
  [41.3, '1.5/8"'],
];
export const polegada = (d: number) =>
  COBRE.find(([x]) => Math.abs(x - d) < 0.05)?.[1] ?? `Ø${d}`;

/** Espessura do isolamento elastomérico (mm): líquido e gás. */
export const ISOLAMENTO = { liq: 10, gas: 13 };
/** Folga entre os dois tubos isolados (mm). */
export const FOLGA_PAR = 10;

/** Par de tubos: diâmetros externos do líquido e do gás (sucção), mm. */
export interface Par {
  liq: number;
  gas: number;
}
export const parLabel = (p: Par) => `${polegada(p.liq)} × ${polegada(p.gas)}`;
/** Envoltória do par isolado lado a lado: largura × altura (mm). */
export function parSize(p: Par): RunSize {
  const dl = p.liq + 2 * ISOLAMENTO.liq;
  const dg = p.gas + 2 * ISOLAMENTO.gas;
  return {
    label: parLabel(p),
    width: Math.round(dl + dg + FOLGA_PAR),
    height: Math.round(dg),
  };
}
/** Par a partir do tamanho do trecho. */
export function parDe(size: Pick<RunSize, "label">): Par | null {
  const m = size.label.split(" × ");
  if (m.length !== 2) return null;
  const d = (s: string) => COBRE.find(([, n]) => n === s.trim())?.[0];
  const liq = d(m[0]);
  const gas = d(m[1]);
  return liq && gas ? { liq, gas } : null;
}

const P = (liq: number, gas: number): Par => ({ liq, gas });
/** Entre refnets, pelo índice de capacidade a jusante. */
const ENTRE: [number, Par][] = [
  [150, P(9.5, 15.9)],
  [200, P(9.5, 19.1)],
  [290, P(9.5, 22.2)],
  [420, P(12.7, 28.6)],
  [640, P(15.9, 28.6)],
  [920, P(19.1, 34.9)],
  [Infinity, P(19.1, 41.3)],
];
/** Ramal da evaporadora, pelo índice dela. */
const INTERNA: [number, Par][] = [
  [63, P(6.4, 12.7)],
  [200, P(9.5, 15.9)],
  [250, P(9.5, 19.1)],
  [Infinity, P(9.5, 22.2)],
];
/** Linha principal (condensadora → primeiro refnet), pela capacidade em HP. */
const PRINCIPAL: [number, Par][] = [
  [8, P(9.5, 15.9)],
  [10, P(9.5, 19.1)],
  [12, P(9.5, 22.2)],
  [18, P(12.7, 28.6)],
  [24, P(15.9, 28.6)],
  [36, P(19.1, 34.9)],
  [Infinity, P(19.1, 41.3)],
];
const faixa = (t: [number, Par][], v: number) => t.find(([lim]) => v < lim)![1];
export const parEntreRefnets = (indice: number) => faixa(ENTRE, indice);
export const parEvaporadora = (indice: number) => faixa(INTERNA, indice);
export const parPrincipal = (hp: number) => faixa(PRINCIPAL, hp);

/** Pares de catálogo (tamanhos do tipo de trecho), do menor para o maior. */
export const FRIGO_SIZES: RunSize[] = (() => {
  const all = [...INTERNA, ...ENTRE, ...PRINCIPAL].map(([, p]) => p);
  const seen = new Map<string, Par>();
  for (const p of all) seen.set(parLabel(p), p);
  return [...seen.values()]
    .sort((a, b) => a.gas - b.gas || a.liq - b.liq)
    .map(parSize);
})();

/** Junta refnet pelo índice a jusante. */
export function refnetJunta(indice: number): string {
  if (indice < 200) return "KHRQ22M20T";
  if (indice < 290) return "KHRQ22M29T9";
  if (indice < 640) return "KHRQ22M64T";
  return "KHRQ22M75T";
}
/** Primeira junta (logo após a condensadora): pela capacidade da condensadora. */
export function refnetPrimeira(hp: number): string {
  if (hp < 12) return "KHRQ22M29T9";
  if (hp < 24) return "KHRQ22M64T";
  return "KHRQ22M75T";
}
/** Coletor refnet pelo índice a jusante. */
export function refnetColetor(indice: number): string {
  if (indice < 200) return "KHRQ22M29H";
  if (indice < 640) return "KHRQ22M64H";
  return "KHRQ22M75H";
}

/** Índices de capacidade das evaporadoras e capacidade nominal (kW). */
const INDICES: [number, number][] = [
  [15, 1.7],
  [20, 2.2],
  [25, 2.8],
  [32, 3.6],
  [40, 4.5],
  [50, 5.6],
  [63, 7.1],
  [71, 8.0],
  [80, 9.0],
  [100, 11.2],
  [125, 14.0],
  [140, 16.0],
  [200, 22.4],
  [250, 28.0],
];
/** Índice de capacidade da evaporadora pela capacidade em BTU/h (o mais próximo da tabela). */
export function indiceDeBtu(btu: number): number {
  const kw = btu / 3412.14;
  let best = INDICES[0];
  for (const x of INDICES)
    if (Math.abs(x[1] - kw) < Math.abs(best[1] - kw)) best = x;
  return best[0];
}
/** Índice da condensadora: 25 por HP (8 HP = 200). */
export const indiceDeHp = (hp: number) => hp * 25;

export const LIMITES = {
  maiorReal: 165,
  maiorEquivalente: 190,
  total: 1000,
  aposPrimeiroRefnet: 40,
  desnivelAcima: 50,
  desnivelAbaixo: 40,
  entreEvaporadoras: 30,
  razaoMin: 0.5,
  razaoMax: 1.3,
};

export type FuncaoTrecho = "principal" | "entre-refnets" | "evaporadora";
export const FUNCAO_LABEL: Record<FuncaoTrecho, string> = {
  principal: "Linha principal",
  "entre-refnets": "Entre refnets",
  evaporadora: "Ramal da evaporadora",
};
export const FRIGO_PARAM = {
  indice: "Índice a jusante",
  funcao: "Função",
  refnet: "Refnet",
} as const;
