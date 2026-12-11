// Queda de tensão em barramento blindado de entrada coletiva, pelo método da
// Enel (especificação técnica GRI-0018, Conexão coletiva, itens 7.22.14 e
// 7.22.15, tabelas 41 e 42).
//
// O cálculo é feito trecho a trecho, com carga concentrada: cada trecho tem o
// seu comprimento L (m), a corrente de demanda máxima que passa por ele I (A)
// e o fator de queda de tensão k (V/100 m·A) do cabo ou do barramento.
//
//   Z = R·cosφ + X·senφ                (mΩ/m)
//   k = √3/10 · Z                      (V/100 m·A)
//   ΔV = k · L · I / 100               (V), equivalente a √3·L·Z·I·10⁻³
//   ΔV% = ΔV / V · 100                 (V entre fases)
//
// A soma vai do ponto de conexão até a medição mais distante e não pode passar
// de 2% (uso residencial, ou misto com 50% ou mais de unidades habitacionais)
// ou 1% (uso comercial, industrial ou misto).

import { resistenciaOhmKm, type MaterialCondutor } from "./eletrica";

export type UsoEdificacao = "residencial" | "comercial";

/** Tabela 41: queda de tensão máxima admissível no barramento blindado (%). */
export const LIMITE_QUEDA_BARRAMENTO: Record<UsoEdificacao, number> = {
  residencial: 2,
  comercial: 1,
};

/** Correntes nominais usuais de barramento blindado (A), na faixa de 160 a 6000 A. */
export const CORRENTES_NOMINAIS_BARRAMENTO = [
  160, 250, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000,
  6000,
];

/** Fator de potência padrão quando não há valor de ensaio (CT-71). */
export const COS_PHI_PADRAO = 0.92;

/** Equação 1: impedância de fase (mΩ/m). */
export function impedancia(
  rMOhmM: number,
  xMOhmM: number,
  cosPhi = COS_PHI_PADRAO,
): number {
  if (cosPhi <= 0 || cosPhi > 1)
    throw new Error("Fator de potência deve estar entre 0 e 1.");
  return rMOhmM * cosPhi + xMOhmM * Math.sqrt(1 - cosPhi ** 2);
}

/** Equação 4: fator de queda de tensão k (V/100 m·A) a partir de R e X (mΩ/m). */
export function fatorK(
  rMOhmM: number,
  xMOhmM: number,
  cosPhi = COS_PHI_PADRAO,
): number {
  return (Math.sqrt(3) / 10) * impedancia(rMOhmM, xMOhmM, cosPhi);
}

/**
 * k de um circuito de cabos (um condutor por fase), com a resistência na
 * temperatura de operação. A reatância padrão de 0,10 Ω/km é típica de cabos
 * unipolares em duto; use o valor do fabricante quando houver.
 */
export function fatorKCabo(
  secao: number,
  material: MaterialCondutor = "cobre",
  cosPhi = COS_PHI_PADRAO,
  reatanciaOhmKm = 0.1,
  temperatura = 70,
): number {
  // Ω/km é o mesmo que mΩ/m.
  return fatorK(
    resistenciaOhmKm(secao, material, temperatura),
    reatanciaOhmKm,
    cosPhi,
  );
}

export type TipoTrecho = "cabos" | "barramento";

export interface TrechoBarramento {
  nome: string;
  tipo: TipoTrecho;
  /** Comprimento do trecho (m). */
  comprimento: number;
  /** Corrente de demanda máxima do trecho (A). */
  corrente: number;
  /** Fator de queda de tensão de um circuito (V/100 m·A). */
  k: number;
  /** Circuitos em paralelo (cabos). O k efetivo é k ÷ circuitos. Padrão 1. */
  circuitos?: number;
  /** Corrente nominal do barramento ou da proteção do trecho (A), para conferir In ≥ I. */
  correnteNominal?: number;
}

export interface CalculoBarramentoInput {
  /** Tensão nominal entre fases (V): 220 (127/220), 208 (120/208) ou 380 (220/380). */
  tensao: number;
  uso: UsoEdificacao;
  /** Substitui o limite da tabela 41, quando a distribuidora pedir outro (%). */
  limitePercentual?: number;
  /** Trechos em ordem, do ponto de conexão até a medição mais distante. */
  trechos: TrechoBarramento[];
}

export interface TrechoCalculado extends TrechoBarramento {
  kEfetivo: number;
  /** L × I (m·A). */
  momento: number;
  quedaVolts: number;
  quedaPercentual: number;
  quedaAcumuladaVolts: number;
  quedaAcumuladaPercentual: number;
  /** null quando a corrente nominal não foi informada. */
  nominalAtende: boolean | null;
}

export interface CalculoBarramentoResultado {
  trechos: TrechoCalculado[];
  quedaVolts: number;
  quedaPercentual: number;
  limitePercentual: number;
  atende: boolean;
  /** Queda só nos cabos e só no barramento (V). */
  quedaCabosVolts: number;
  quedaBarramentoVolts: number;
  /** Maior corrente de demanda entre os trechos de barramento (A). */
  correnteMaximaBarramento: number;
  /** Menor corrente nominal usual que atende à maior demanda do barramento (A), ou null acima de 6000 A. */
  correnteNominalSugerida: number | null;
  /**
   * Maior k que o barramento pode ter (mesmo k em todos os trechos de
   * barramento) para fechar no limite, mantida a queda nos cabos. Serve para
   * pedir ao fabricante. null se não há trecho de barramento; ≤ 0 se os cabos
   * sozinhos já passam do limite.
   */
  kMaximoBarramento: number | null;
  avisos: string[];
}

export function calcularBarramento(
  input: CalculoBarramentoInput,
): CalculoBarramentoResultado {
  const { tensao, uso, trechos } = input;
  if (!(tensao > 0)) throw new Error("Tensão deve ser maior que zero.");
  if (!trechos.length) throw new Error("Informe ao menos um trecho.");
  const limitePercentual =
    input.limitePercentual ?? LIMITE_QUEDA_BARRAMENTO[uso];

  let acum = 0;
  let quedaCabosVolts = 0;
  let quedaBarramentoVolts = 0;
  let momentoBarramento = 0;
  let correnteMaximaBarramento = 0;
  const avisos: string[] = [];

  const calculados = trechos.map((t, i): TrechoCalculado => {
    const nome = t.nome || `Trecho ${i + 1}`;
    if (t.comprimento < 0 || t.corrente < 0 || t.k < 0)
      throw new Error(
        `${nome}: comprimento, corrente e k não podem ser negativos.`,
      );
    const circuitos = t.circuitos ?? 1;
    if (!(circuitos >= 1))
      throw new Error(`${nome}: número de circuitos deve ser 1 ou mais.`);
    const kEfetivo = t.k / circuitos;
    const momento = t.comprimento * t.corrente;
    const quedaVolts = (kEfetivo * momento) / 100;
    acum += quedaVolts;
    if (t.tipo === "cabos") quedaCabosVolts += quedaVolts;
    else {
      quedaBarramentoVolts += quedaVolts;
      momentoBarramento += momento;
      correnteMaximaBarramento = Math.max(correnteMaximaBarramento, t.corrente);
    }
    const nominalAtende = t.correnteNominal
      ? t.correnteNominal >= t.corrente
      : null;
    if (nominalAtende === false)
      avisos.push(
        `${nome}: corrente nominal ${t.correnteNominal} A menor que a demanda de ${round(t.corrente)} A.`,
      );
    if (
      i > 0 &&
      t.corrente > trechos[i - 1].corrente &&
      t.tipo === "barramento" &&
      trechos[i - 1].tipo === "barramento"
    )
      avisos.push(
        `${nome}: demanda maior que a do trecho anterior; confira a ordem dos trechos.`,
      );
    return {
      ...t,
      nome,
      circuitos,
      kEfetivo,
      momento,
      quedaVolts,
      quedaPercentual: (quedaVolts / tensao) * 100,
      quedaAcumuladaVolts: acum,
      quedaAcumuladaPercentual: (acum / tensao) * 100,
      nominalAtende,
    };
  });

  const quedaPercentual = (acum / tensao) * 100;
  const atende = quedaPercentual <= limitePercentual + 1e-9;
  if (correnteMaximaBarramento > 0 && correnteMaximaBarramento < 160)
    avisos.push(
      "Demanda abaixo de 160 A: a norma prevê barramento blindado a partir de 160 A.",
    );
  const correnteNominalSugerida =
    correnteMaximaBarramento > 0
      ? (CORRENTES_NOMINAIS_BARRAMENTO.find(
          (c) => c >= correnteMaximaBarramento,
        ) ?? null)
      : null;
  const kMaximoBarramento =
    momentoBarramento > 0
      ? (((limitePercentual / 100) * tensao - quedaCabosVolts) * 100) /
        momentoBarramento
      : null;
  if (!atende)
    avisos.push(
      "Queda acima do limite: use barramento de menor k (maior seção), divida em nova prumada ou reduza com seccionamento e proteção.",
    );

  return {
    trechos: calculados,
    quedaVolts: acum,
    quedaPercentual,
    limitePercentual,
    atende,
    quedaCabosVolts,
    quedaBarramentoVolts,
    correnteMaximaBarramento,
    correnteNominalSugerida,
    kMaximoBarramento,
    avisos,
  };
}

/**
 * Monta os trechos de uma prumada: um ramal de cabos (opcional), o trecho de
 * barramento até a primeira derivação e um trecho por pavimento. `demandas`
 * é a corrente de demanda de cada trecho de barramento, do ponto de entrada
 * para cima (a primeira é a demanda total do barramento).
 */
export function trechosDaPrumada(opts: {
  ramal?: {
    comprimento: number;
    corrente: number;
    k: number;
    circuitos?: number;
  };
  kBarramento: number;
  correnteNominal?: number;
  /** Do início do barramento até a primeira derivação (m). */
  comprimentoInicial: number;
  /** Distância entre derivações, em geral o pé-direito (m). */
  peDireito: number;
  demandas: number[];
}): TrechoBarramento[] {
  const out: TrechoBarramento[] = [];
  if (opts.ramal)
    out.push({
      nome: "Ramal de entrada (cabos)",
      tipo: "cabos",
      ...opts.ramal,
    });
  opts.demandas.forEach((corrente, i) =>
    out.push({
      nome:
        i === 0
          ? "Barramento até a 1ª derivação"
          : `Barramento ${i}ª → ${i + 1}ª derivação`,
      tipo: "barramento",
      comprimento: i === 0 ? opts.comprimentoInicial : opts.peDireito,
      corrente,
      k: opts.kBarramento,
      correnteNominal: opts.correnteNominal,
    }),
  );
  return out;
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}
