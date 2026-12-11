// Quadro geral de baixa tensão (QGBT) modular: estimativa no anteprojeto e atualização com os
// disjuntores definidos ao longo do projeto.
//
// O quadro é uma fila de colunas: entradas e saídas grandes em disjuntor aberto (coluna própria),
// e saídas em caixa moldada empilhadas em módulos de 50 mm numa coluna de altura útil fixa. A
// largura de cada coluna e a altura de cada saída vêm do perfil escolhido: o padrão SmartEasy
// (o melhor de cada catálogo) ou o perfil de um fabricante (Siemens SIVACON S8, Schneider
// PrismaSeT P, WEG TTW01). Dado que o catálogo do fabricante não publica fica marcado em
// `assumidos` e vem da regra do padrão.
// A malha 3D fica em qgbt3d.ts (este módulo não depende de geometria).

export const QGBT_ID = "qgbt";
/** Altura de referência do componente (mm): a maior entre os perfis (2200 + base de 100). */
export const QGBT_H = 2300;
/** Módulo vertical (mm). */
export const MODULO = 50;

export const PARAM = {
  linha: "Linha",
  forma: "Forma de separação",
  polos: "Polos",
  entrada: "Entrada",
  gerador: "Gerador",
  s160: "Saídas até 160 A",
  s250: "Saídas 250 A",
  s400: "Saídas 400 A",
  s630: "Saídas 630 A",
  sGrande: "Saídas acima de 630 A",
  reserva: "Reserva",
  definidos: "Disjuntores definidos",
  portas: "Portas",
} as const;

export const FORMAS = ["1", "2a", "2b", "3a", "3b", "4a", "4b"] as const;
export type Forma = (typeof FORMAS)[number];
/** Formas com compartimento por unidade funcional (3 e 4). */
export const compartimentada = (f: string) =>
  f.startsWith("3") || f.startsWith("4");

export type Polos = "3P" | "4P";

/** Faixas de corrente das saídas em caixa moldada (limite superior, A). */
export const FAIXAS = [160, 250, 400, 630] as const;
/** Corrente adotada para uma saída estimada acima de 630 A (coluna própria). */
export const GRANDE_ESTIMADA = 1600;

/**
 * Altura da saída em caixa moldada, em módulos de 50 mm: módulo fixo com porta de compartimento
 * da Siemens SIVACON S8 (3VA: 160 A 150/200 mm, 250 A 200/250 mm, 400 e 630 A 250/300 mm, 3P/4P).
 */
export function modulos(a: number, polos: Polos): number {
  const p4 = polos === "4P" ? 1 : 0;
  if (a <= 160) return 3 + p4;
  if (a <= 250) return 4 + p4;
  return 5 + p4;
}

/** Largura da coluna de disjuntor aberto com ligação por cabos (Siemens SIVACON S8, tab. 3/2). */
export function larguraAberto(a: number, polos: Polos): number {
  const k = a <= 2000 ? 0 : a <= 3200 ? 1 : a <= 4000 ? 2 : 3;
  return (polos === "4P" ? [600, 800, 1000, 1200] : [400, 600, 800, 1000])[k];
}

export interface QgbtSistema {
  id: string;
  label: string;
  fabricante: string;
  /** Altura da estrutura e da base (mm). */
  H: number;
  base: number;
  /** Profundidade (mm). */
  D: number;
  /** Módulos úteis por coluna e faixa superior (barramento principal) (mm). */
  modulos: number;
  faixaTopo: number;
  cor: string;
  formas: Forma[];
  /** Corrente máxima do conjunto (A). */
  maxIn: number;
  larguraAberto: (a: number, polos: Polos) => number;
  /** Coluna de saídas: equipamentos, compartimento de cabos, barramento lateral; cabos em coluna separada. */
  colunaSaidas: (forma: string) => {
    equip: number;
    cabos: number;
    barramento?: number;
    cabosEmColuna?: boolean;
  };
  assumidos: string[];
  fonte: string;
}

export const SISTEMAS: QgbtSistema[] = [
  {
    id: "padrao",
    label: "Padrão SmartEasy",
    fabricante: "SmartEasy",
    H: 2200,
    base: 100,
    D: 800,
    modulos: 36,
    faixaTopo: 250,
    cor: "#d7d7d1",
    formas: [...FORMAS],
    maxIn: 6300,
    larguraAberto,
    colunaSaidas: (f) =>
      compartimentada(f)
        ? { equip: 600, cabos: 400 }
        : { equip: 600, cabos: 300 },
    assumidos: [],
    fonte:
      "Regras SmartEasy: módulos e larguras da Siemens SIVACON S8; canaleta de 300 mm nas formas 1 e 2 (coluna de cabos da WEG TTW01).",
  },
  {
    id: "siemens-s8",
    label: "Siemens SIVACON S8",
    fabricante: "Siemens",
    H: 2200,
    base: 100,
    D: 800,
    modulos: 36,
    faixaTopo: 250,
    cor: "#d9dadb",
    formas: ["1", "2b", "3a", "3b", "4a", "4b"],
    maxIn: 6300,
    larguraAberto,
    colunaSaidas: () => ({ equip: 600, cabos: 400 }),
    assumidos: [],
    fonte:
      "Siemens, SIVACON S8 Planning Manual (larguras por disjuntor aberto, módulos por disjuntor em caixa moldada).",
  },
  {
    id: "schneider-prismaset-p",
    label: "Schneider PrismaSeT P",
    fabricante: "Schneider Electric",
    H: 2000,
    base: 100,
    D: 600,
    modulos: 36,
    faixaTopo: 100,
    cor: "#e6e6e3",
    formas: ["1", "2b", "3b", "4a", "4b"],
    maxIn: 4000,
    larguraAberto: () => 650,
    colunaSaidas: (f) => ({
      equip: 650,
      barramento: 150,
      cabos: compartimentada(f) ? 400 : 0,
    }),
    assumidos: [
      "largura da coluna de disjuntor aberto (650 mm)",
      "compartimento de cabos de 400 mm nas formas 3 e 4",
      "altura das saídas pela tabela da Siemens",
    ],
    fonte:
      "Schneider, Prisma Plus sistema P até 4000 A (altura 2000, 36 módulos, larguras 300/400/650/800, barramento lateral de 150).",
  },
  {
    id: "weg-ttw01",
    label: "WEG TTW01",
    fabricante: "WEG",
    H: 2000,
    base: 200,
    D: 800,
    modulos: 33,
    faixaTopo: 200,
    cor: "#d4d6d6",
    formas: ["1", "2b", "3b"],
    maxIn: 5000,
    larguraAberto: () => 850,
    colunaSaidas: () => ({ equip: 850, cabos: 300, cabosEmColuna: true }),
    assumidos: [
      "altura da estrutura (2000 mm) e 33 módulos úteis",
      "disjuntor aberto na coluna de 850 mm",
      "altura das saídas pela tabela da Siemens",
    ],
    fonte:
      "WEG, catálogo Painéis Elétricos — TTW01 (colunas de 300, 700 e 850; profundidade 600/800; base 200; até 5000 A).",
  },
];

export const SISTEMA_BY_LABEL: Record<string, QgbtSistema> = Object.fromEntries(
  SISTEMAS.map((s) => [s.label, s]),
);

type Params = Record<string, string | number | undefined>;
const num = (v: unknown, d = 0) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : d;
};

export function sistemaDe(params: Params): QgbtSistema {
  return SISTEMA_BY_LABEL[String(params[PARAM.linha] ?? "")] ?? SISTEMAS[0];
}

/** "630; 2x400; 250" → [630, 400, 400, 250]. */
export function parseDefinidos(s: unknown): number[] {
  const out: number[] = [];
  for (const part of String(s ?? "").split(/[;,\n]+/)) {
    const m = part
      .trim()
      .match(/^(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*A?$/i);
    if (!m) continue;
    const n = m[1] ? Number(m[1]) : 1;
    const a = num(m[2]);
    if (a > 0) for (let i = 0; i < n; i++) out.push(a);
  }
  return out;
}

/** Lista compacta: [400, 400, 250] → "2x400; 250" (maiores primeiro). */
export function formatDefinidos(as: number[]): string {
  const counts = new Map<number, number>();
  for (const a of as) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts.entries()]
    .sort((p, q) => q[0] - p[0])
    .map(([a, n]) => (n > 1 ? `${n}x${a}` : `${a}`))
    .join("; ");
}

/** Faixa (limite superior) de uma corrente; null acima de 630 A. */
export const faixaDe = (a: number) => FAIXAS.find((f) => a <= f) ?? null;

const PARAM_FAIXA: Record<(typeof FAIXAS)[number], string> = {
  160: PARAM.s160,
  250: PARAM.s250,
  400: PARAM.s400,
  630: PARAM.s630,
};

export interface Saida {
  a: number;
  estado: "estimada" | "definida" | "reserva";
}

export interface Coluna {
  tipo: "aberto" | "saidas" | "cabos";
  /** Largura total da coluna (mm). */
  largura: number;
  /** Disjuntor aberto: corrente e função. */
  aberto?: {
    a: number;
    funcao: "entrada" | "gerador" | "saida";
    estado: Saida["estado"];
  };
  saidas?: Saida[];
  /** Módulos ocupados (coluna de saídas). */
  ocupados?: number;
}

export interface QgbtLayout {
  sistema: QgbtSistema;
  forma: string;
  polos: Polos;
  colunas: Coluna[];
  largura: number;
  altura: number;
  profundidade: number;
  modulosUsados: number;
  modulosTotais: number;
  contagem: { estimadas: number; definidas: number; reserva: number };
  problemas: string[];
}

/** Saídas do quadro: as definidas substituem as estimadas da mesma faixa; reserva sobre o total. */
export function qgbtSaidas(params: Params): {
  pequenas: Saida[];
  grandes: Saida[];
} {
  const def = parseDefinidos(params[PARAM.definidos]);
  const pequenas: Saida[] = [];
  const grandes: Saida[] = [];
  for (const a of def)
    (a > 630 ? grandes : pequenas).push({ a, estado: "definida" });
  for (const f of FAIXAS) {
    const est = Math.max(0, Math.round(num(params[PARAM_FAIXA[f]])));
    const ja = def.filter((a) => faixaDe(a) === f).length;
    for (let i = ja; i < est; i++) pequenas.push({ a: f, estado: "estimada" });
  }
  const estG = Math.max(0, Math.round(num(params[PARAM.sGrande])));
  for (let i = grandes.length; i < estG; i++)
    grandes.push({ a: GRANDE_ESTIMADA, estado: "estimada" });
  const pct = Math.max(0, num(params[PARAM.reserva]));
  const nRes = Math.ceil((pequenas.length * pct) / 100 - 1e-9);
  for (let i = 0; i < nRes; i++) pequenas.push({ a: 250, estado: "reserva" });
  return { pequenas, grandes };
}

/** Empacota as saídas em colunas de `cap` módulos (maiores primeiro; definidas antes das estimadas). */
function empacotar(saidas: Saida[], cap: number, polos: Polos): Saida[][] {
  const ordem = { definida: 0, estimada: 1, reserva: 2 };
  const cols: { s: Saida[]; usado: number }[] = [];
  const lista = [...saidas].sort(
    (p, q) => ordem[p.estado] - ordem[q.estado] || q.a - p.a,
  );
  for (const s of lista) {
    const k = modulos(s.a, polos);
    let c = cols.find((c) => c.usado + k <= cap);
    if (!c) cols.push((c = { s: [], usado: 0 }));
    c.s.push(s);
    c.usado += k;
  }
  return cols.map((c) => c.s);
}

export function qgbtLayout(params: Params): QgbtLayout {
  const sis = sistemaDe(params);
  const forma = String(params[PARAM.forma] ?? "4b");
  const polos: Polos =
    String(params[PARAM.polos] ?? "4P") === "3P" ? "3P" : "4P";
  const entrada = num(params[PARAM.entrada], 0);
  const gerador = num(params[PARAM.gerador], 0);
  const problemas: string[] = [];
  const colunas: Coluna[] = [];
  const aberto = (
    a: number,
    funcao: "entrada" | "gerador" | "saida",
    estado: Saida["estado"],
  ) =>
    colunas.push({
      tipo: "aberto",
      largura: sis.larguraAberto(a, polos),
      aberto: { a, funcao, estado },
    });
  if (entrada > 0) aberto(entrada, "entrada", "definida");
  else problemas.push("Informe a corrente da entrada.");
  if (gerador > 0) aberto(gerador, "gerador", "definida");
  const { pequenas, grandes } = qgbtSaidas(params);
  for (const g of grandes) aberto(g.a, "saida", g.estado);
  const cs = sis.colunaSaidas(forma);
  let usados = 0;
  const grupos = empacotar(pequenas, sis.modulos, polos);
  for (const g of grupos) {
    const ocupados = g.reduce((t, s) => t + modulos(s.a, polos), 0);
    usados += ocupados;
    colunas.push({
      tipo: "saidas",
      largura:
        cs.equip + (cs.barramento ?? 0) + (cs.cabosEmColuna ? 0 : cs.cabos),
      saidas: g,
      ocupados,
    });
    if (cs.cabosEmColuna && cs.cabos)
      colunas.push({ tipo: "cabos", largura: cs.cabos });
  }
  if (!sis.formas.includes(forma as Forma))
    problemas.push(
      `${sis.label} não oferece a forma ${forma} no catálogo (formas: ${sis.formas.join(", ")}).`,
    );
  if (entrada > sis.maxIn)
    problemas.push(
      `Entrada de ${entrada} A acima do máximo da linha (${sis.maxIn} A).`,
    );
  if (gerador > entrada && entrada > 0)
    problemas.push("Gerador maior que a entrada: confira a transferência.");
  const all = [...pequenas, ...grandes];
  const D = sis.id === "padrao" && entrada > 4000 ? 1000 : sis.D;
  return {
    sistema: sis,
    forma,
    polos,
    colunas,
    largura: colunas.reduce((t, c) => t + c.largura, 0),
    altura: sis.H + sis.base,
    profundidade: D,
    modulosUsados: usados,
    modulosTotais: grupos.length * sis.modulos,
    contagem: {
      estimadas: all.filter((s) => s.estado === "estimada").length,
      definidas: all.filter((s) => s.estado === "definida").length,
      reserva: all.filter((s) => s.estado === "reserva").length,
    },
    problemas,
  };
}

/** Tamanho do componente (mm): largura, profundidade e altura de referência. */
export function qgbtSize(params: Params): [number, number, number] {
  const l = qgbtLayout(params);
  return [Math.max(400, l.largura), l.profundidade, QGBT_H];
}
