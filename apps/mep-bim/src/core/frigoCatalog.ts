// Rede frigorífica de VRF (par de cobre isolado): bitolas, refnets, dimensionamento pela topologia
// (condensadora → refnets → evaporadoras) e verificação dos limites de tubulação.
//
// Tabelas conforme o manual de instalação Daikin Brasil VRV 6 (RXYQ-BRYM, R-410A, 2 tubos):
//  - juntas refnet por índice de capacidade a jusante: < 200 KHRP26A22T, 200–289 KHRP26A33T,
//    290–639 KHRP26A72T, ≥ 640 KHRP26A73T; a primeira junta pela condensadora (8–10 HP 33T,
//    12–22 HP 72T, ≥ 24 HP 73T); coletores KHRP26M22H/33H/72H/73H (+73HP);
//  - tubo entre refnets: < 150 15,9/9,5; 150–199 19,1/9,5; 200–289 22,2/9,5; 290–419 28,6/12,7;
//    420–639 28,6/15,9; 640–919 34,9/19,1; ≥ 920 41,3/19,1 (gás/líquido, mm);
//  - linha principal pela capacidade da condensadora e ramal da evaporadora pelo índice dela;
//  - comprimento equivalente: junta refnet 0,5 m, coletor 1 m;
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
  [56, P(6.4, 12.7)],
  [200, P(9.5, 15.9)],
  [250, P(9.5, 19.1)],
  [400, P(9.5, 22.2)],
  [500, P(12.7, 28.6)],
  [Infinity, P(15.9, 28.6)],
];
/** Linha principal (condensadora → primeiro refnet), pela capacidade em HP (RXYQ-BRYM). */
const PRINCIPAL: [number, Par][] = [
  [10, P(9.5, 19.1)],
  [12, P(9.5, 22.2)],
  [18, P(12.7, 28.6)],
  [24, P(15.9, 28.6)],
  [26, P(15.9, 34.9)],
  [36, P(19.1, 34.9)],
  [74, P(19.1, 41.3)],
  [Infinity, P(22.2, 41.3)],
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
  if (indice < 200) return "KHRP26A22T";
  if (indice < 290) return "KHRP26A33T";
  if (indice < 640) return "KHRP26A72T";
  return "KHRP26A73T";
}
/** Primeira junta (logo após a condensadora): pela capacidade da condensadora. */
export function refnetPrimeira(hp: number): string {
  if (hp < 12) return "KHRP26A33T";
  if (hp < 24) return "KHRP26A72T";
  return "KHRP26A73T";
}
/** Coletor refnet pelo índice a jusante (≥ 640: 73H + adaptador 73HP). */
export function refnetColetor(indice: number, saidas = 4): string {
  if (indice < 200 && saidas <= 4) return "KHRP26M22H";
  if (indice < 290) return "KHRP26M33H";
  if (indice < 640) return "KHRP26M72H";
  return "KHRP26M73H + KHRP26M73HP";
}
/** Comprimento equivalente (m) de cada junta refnet e de cada coletor. */
export const EQUIVALENTE = { junta: 0.5, coletor: 1 };

/** Geometria das juntas refnet (desenhos do kit, mm): comprimento total, afastamento do
 * ramal desviado e diâmetros de entrada / saídas, para o tubo de gás e o de líquido. */
export interface JuntaGeo {
  comp: number;
  desvio: number;
  entrada: number;
  saida: number;
  ramal: number;
}
export const JUNTA_GEO: Record<string, { gas: JuntaGeo; liq: JuntaGeo }> = {
  "22T": {
    gas: { comp: 380, desvio: 80, entrada: 19.1, saida: 15.9, ramal: 15.9 },
    liq: { comp: 290, desvio: 80, entrada: 9.5, saida: 9.5, ramal: 9.5 },
  },
  "33T": {
    gas: { comp: 360, desvio: 80, entrada: 22.2, saida: 19.1, ramal: 15.9 },
    liq: { comp: 300, desvio: 80, entrada: 12.7, saida: 9.5, ramal: 9.5 },
  },
  "72T": {
    gas: { comp: 503, desvio: 80, entrada: 31.8, saida: 19.1, ramal: 25.4 },
    liq: { comp: 332, desvio: 80, entrada: 15.9, saida: 12.7, ramal: 12.7 },
  },
  "73T": {
    gas: { comp: 634, desvio: 93, entrada: 38.1, saida: 28.6, ramal: 31.8 },
    liq: { comp: 438, desvio: 90, entrada: 19.1, saida: 15.9, ramal: 15.9 },
  },
};
/** Geometria da junta pelo nome (KHRP26A..T), ou pelo índice/diâmetro de gás do trecho. */
export function juntaGeo(modelo: string | undefined, gas: number) {
  const k = modelo?.match(/(22|33|72|73)T/)?.[0];
  if (k && JUNTA_GEO[k]) return JUNTA_GEO[k];
  if (gas <= 19.1) return JUNTA_GEO["22T"];
  if (gas <= 22.2) return JUNTA_GEO["33T"];
  if (gas <= 28.6) return JUNTA_GEO["72T"];
  return JUNTA_GEO["73T"];
}

/** Índices de capacidade das evaporadoras e capacidade nominal (kW). */
const INDICES: [number, number][] = [
  [20, 2.2],
  [25, 2.8],
  [31.25, 3.6],
  [40, 4.5],
  [50, 5.6],
  [62.5, 7.1],
  [71, 8.0],
  [80, 9.0],
  [100, 11.2],
  [125, 14.0],
  [140, 16.0],
  [200, 22.4],
  [250, 28.0],
  [400, 45.0],
  [500, 56.0],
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
  entreCondensadoras: 5,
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
  /** De onde vem a rede principal na derivação (orientação da junta refnet). */
  entrada: "Entrada do refnet",
} as const;

/** Orientação da junta refnet: de onde chega a rede principal (sem valor: no sentido do desenho). */
export type RefnetEntrada = "por cima" | "por baixo" | "pelo início" | "pelo fim";
export const REFNET_ENTRADA_VERTICAL: RefnetEntrada[] = ["por cima", "por baixo"];
export const REFNET_ENTRADA_HORIZONTAL: RefnetEntrada[] = ["pelo início", "pelo fim"];
export const REFNET_ENTRADA_LABEL: Record<RefnetEntrada, string> = {
  "por cima": "Rede chega por cima",
  "por baixo": "Rede chega por baixo",
  "pelo início": "Rede chega pelo início do trecho principal",
  "pelo fim": "Rede chega pelo fim do trecho principal",
};

/**
 * Sentido do escoamento no principal (`hd`: direção do segmento como foi desenhado), conforme a
 * entrada escolhida. Sem escolha (ou escolha que não vale para a direção), fica o do desenho.
 */
export function refnetFlow(hd: [number, number, number], entrada: string | number | undefined): [number, number, number] {
  const flip = (): [number, number, number] => [-hd[0], -hd[1], -hd[2]];
  const vertical = Math.abs(hd[1]) > 0.7;
  if (vertical && entrada === "por cima") return hd[1] > 0 ? flip() : hd;
  if (vertical && entrada === "por baixo") return hd[1] < 0 ? flip() : hd;
  if (!vertical && entrada === "pelo fim") return flip();
  return hd;
}

type V3 = [number, number, number];
/**
 * Derivação refnet formada pelo ramal `branch`: uma das pontas dele no meio de um trecho
 * frigorífico existente. Devolve o trecho principal e se o segmento tocado é vertical (para
 * perguntar se a rede chega por cima/baixo ou pelo início/fim); null se não forma derivação.
 */
export function refnetTee(
  branch: { id: number; typeId: string; vertices: V3[] },
  runs: { id: number; typeId: string; tag: string; vertices: V3[] }[],
  tol = 0.01,
): { hostId: number; hostTag: string; vertical: boolean } | null {
  if (!isFrigoRun(branch) || branch.vertices.length < 2) return null;
  const ends = [branch.vertices[0], branch.vertices[branch.vertices.length - 1]];
  for (const r of runs) {
    if (r.id === branch.id || !isFrigoRun(r)) continue;
    for (let k = 0; k + 1 < r.vertices.length; k++) {
      const a = r.vertices[k];
      const b = r.vertices[k + 1];
      const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const L = Math.hypot(d[0], d[1], d[2]);
      if (L < 1e-6) continue;
      const u: V3 = [d[0] / L, d[1] / L, d[2] / L];
      for (const p of ends) {
        const s = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1] + (p[2] - a[2]) * u[2];
        // Só no interior do segmento: ponta com ponta é emenda/curva, não derivação.
        if (s <= tol || s >= L - tol) continue;
        const q = [a[0] + u[0] * s, a[1] + u[1] * s, a[2] + u[2] * s];
        if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > tol) continue;
        return { hostId: r.id, hostTag: r.tag, vertical: Math.abs(u[1]) > 0.7 };
      }
    }
  }
  return null;
}
