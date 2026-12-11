// Quadro terminal (quadro de distribuição de disjuntores DIN): linhas de quadros termoplásticos e
// metálicos, contagem de módulos DIN (geral, DR, DPS, circuitos e reserva) e escolha do menor
// tamanho de catálogo que comporta a montagem. Só dados e cálculo (sem geometria): points.ts
// importa este arquivo para o tamanho do ponto.

export const QD_ID = "quadro-distribuicao";
/** Largura de um módulo DIN (mm). */
export const MOD_DIN = 18;

export const QP = {
  linha: "Linha",
  instalacao: "Instalação",
  geral: "Disjuntor geral",
  c1: "Circuitos 1P",
  c2: "Circuitos 2P",
  c3: "Circuitos 3P",
  dr: "DR",
  dps: "DPS",
  reserva: "Reserva",
  contagem: "Contagem",
  portas: "Portas",
} as const;

export type Instalacao = "Embutir" | "Sobrepor";
export type Construcao = "Termoplástico" | "Metálico";
export const CONTAGEM = ["Estimada", "Circuitos do projeto"] as const;

/** Um tamanho de catálogo: módulos, fileiras e dimensões externas (mm). */
export interface Tamanho {
  modulos: number;
  fileiras: number;
  porFileira: number;
  /** Largura × altura × profundidade total (mm). */
  w: number;
  h: number;
  d: number;
  /** Embutir: profundidade da caixa dentro da alvenaria (o resto é o espelho/porta). */
  caixa?: number;
  /** Passo entre trilhos (mm). */
  passo: number;
  ref?: string;
}

export interface QdLinha {
  id: string;
  label: string;
  fabricante: string;
  construcao: Construcao;
  instalacoes: Instalacao[];
  /** Corrente máxima do barramento/geral (A). */
  maxIn: number;
  ip: Record<Instalacao, string>;
  /** Corpo e porta. */
  cor: string;
  porta: string;
  tamanhos: (inst: Instalacao, geral: number) => Tamanho[];
  assumidos: string;
  fonte: string;
}

const T = (
  modulos: number,
  fileiras: number,
  w: number,
  h: number,
  d: number,
  passo: number,
  caixa?: number,
  ref?: string,
): Tamanho => ({
  modulos,
  fileiras,
  porFileira: Math.ceil(modulos / fileiras),
  w,
  h,
  d,
  caixa,
  passo,
  ref,
});

/** Siemens SIMBOX XF (embutir, medidas do catálogo de 2017). */
const SIMBOX: Tamanho[] = [
  T(4, 1, 202, 286, 108, 0, 90),
  T(8, 1, 274, 286, 108, 0, 90),
  T(12, 1, 346, 286, 108, 0, 90),
  T(18, 1, 454, 286, 108, 0, 90),
  T(24, 2, 346, 436, 108, 150, 90),
  T(36, 2, 454, 436, 108, 150, 90),
  T(54, 3, 454, 626, 108, 150, 90),
];

/** WEG QDW (catálogo 50161036): embutir (externa com espelho) e sobrepor. */
const QDW: Record<Instalacao, Tamanho[]> = {
  Embutir: [
    T(4, 1, 136, 221, 90, 0, 56, "QDW02-4-BE"),
    T(6, 1, 172, 221, 90, 0, 56, "QDW02-6-BE"),
    T(8, 1, 207, 221, 90, 0, 56, "QDW02-8-BE"),
    T(12, 1, 279, 221, 90, 0, 56, "QDW02-12-BE"),
    T(18, 1, 397, 251, 100, 0, 66, "QDW02-18-BE"),
    T(24, 2, 305, 345, 98, 127, 64, "QDW02-24-BE"),
    T(36, 3, 341, 505, 98, 127, 65.5, "QDW02-36-BE"),
  ],
  Sobrepor: [
    T(4, 1, 112, 199, 94.5, 0, undefined, "QDW02-4-BS"),
    T(6, 1, 148, 199, 94.5, 0, undefined, "QDW02-6-BS"),
    T(8, 1, 183, 199, 94.5, 0, undefined, "QDW02-8-BS"),
    T(12, 1, 255, 199, 94.5, 0, undefined, "QDW02-12-BS"),
    T(18, 1, 362, 220, 99, 0, undefined, "QDW02-18-BS"),
    T(24, 2, 271, 326, 92, 127, undefined, "QDW02-24-BS"),
    T(36, 3, 306.3, 473.7, 97, 127, undefined, "QDW02-36-BS"),
  ],
};

/** Quadro metálico de chapa: fileiras de 24 módulos em 600 mm (36 em 900), passo de 200 mm. */
function metalico(
  maxFileiras: number,
  largos: boolean,
  geral: number,
  inst: Instalacao,
): Tamanho[] {
  const out: Tamanho[] = [];
  const fundo = geral > 125 ? 250 : 140;
  for (const [w, pf] of largos
    ? ([
        [600, 24],
        [900, 36],
      ] as const)
    : ([[600, 24]] as const))
    for (let f = 2; f <= maxFileiras; f++)
      out.push(
        T(
          f * pf,
          f,
          w,
          200 * f,
          fundo,
          200,
          inst === "Embutir" ? fundo - 25 : undefined,
        ),
      );
  return out;
}

/** Steck Platinnum Box: fileiras de 20 (475 mm) ou 24 (550 mm) módulos, passo de 125 mm. */
function platinnum(inst: Instalacao): Tamanho[] {
  const out: Tamanho[] = [];
  for (const [w, pf] of [
    [475, 20],
    [550, 24],
  ] as const)
    for (let f = 1; f <= 7; f++)
      out.push(
        T(
          f * pf,
          f,
          w,
          125 * (f + 1),
          120,
          125,
          inst === "Embutir" ? 95 : undefined,
        ),
      );
  return out;
}

/** Steck Ouro Box: medidas do site da Steck e de distribuidores (embutir); sobrepor do site. */
const OURO: Record<Instalacao, Tamanho[]> = {
  Embutir: [
    T(5, 1, 150, 210, 90, 0, 61, "SCM5"),
    T(8, 1, 205, 210, 90, 0, 61, "SCM8"),
    T(12, 1, 266, 197, 90, 0, 61, "SCM12"),
    T(16, 1, 335, 210, 90, 0, 68, "SCM16"),
    T(24, 2, 335, 277, 90, 125, 68, "SCM24"),
    T(36, 3, 335, 400, 90, 125, 68, "SCM36"),
    T(48, 3, 400, 420, 90, 125, 68, "SCM48"),
  ],
  Sobrepor: [
    T(4, 1, 130, 200, 95, 0, undefined, "SSCT4"),
    T(8, 1, 205, 230, 95, 0, undefined, "SCV8"),
    T(12, 1, 275, 230, 95, 0, undefined, "SCV12"),
    T(24, 2, 310, 382, 95, 125, undefined, "SCV24"),
  ],
};

export const QD_LINHAS: QdLinha[] = [
  {
    id: "padrao-termo",
    label: "Padrão SmartEasy — termoplástico",
    fabricante: "SmartEasy",
    construcao: "Termoplástico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 100,
    ip: { Embutir: "IP40", Sobrepor: "IP40" },
    cor: "#f1f1ee",
    porta: "#f6f6f4",
    tamanhos: () => SIMBOX,
    assumidos:
      "Grade do Simbox XF (4 a 54 módulos, fileiras de até 18); barramento até 100 A.",
    fonte:
      "Siemens SIMBOX XF 2017; WEG QDW; Steck Ouro Box (melhor de cada: grade de 18 por fileira, 54 módulos, IP40).",
  },
  {
    id: "padrao-metal",
    label: "Padrão SmartEasy — metálico",
    fabricante: "SmartEasy",
    construcao: "Metálico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 250,
    ip: { Embutir: "IP31", Sobrepor: "IP43" },
    cor: "#cfd1cc",
    porta: "#d6d8d3",
    tamanhos: (inst, geral) => metalico(6, true, geral, inst),
    assumidos:
      "Fileiras de 24 (600 mm) ou 36 (900 mm) a cada 200 mm; profundidade 140 mm até 125 A e 250 mm acima.",
    fonte:
      "Siemens ALPHA NF 125/630 (fev/2017): 600 × 400–1200, 24 módulos por trilho, 140/250 mm.",
  },
  {
    id: "steck-ouro",
    label: "Steck Ouro Box",
    fabricante: "Steck",
    construcao: "Termoplástico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 125,
    ip: { Embutir: "IP40", Sobrepor: "IP40" },
    cor: "#f4f4f1",
    porta: "#f8f8f6",
    tamanhos: (inst) => OURO[inst],
    assumidos:
      "Larguras de 5, 8, 36 e 48 módulos e as profundidades estimadas; confirmar no catálogo Steck.",
    fonte:
      "steck.com.br (SCV24PO 310 × 382; SCM8 alt. 210) e distribuidores (SCM12, SCM16, SCM24); até 125 A, IP40.",
  },
  {
    id: "steck-platinnum",
    label: "Steck Platinnum Box",
    fabricante: "Steck",
    construcao: "Termoplástico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 125,
    ip: { Embutir: "IP40", Sobrepor: "IP40" },
    cor: "#ecece8",
    porta: "#b9bcbf",
    tamanhos: (inst) => platinnum(inst),
    assumidos:
      "Fileiras iguais (o catálogo também tem 2 fileiras de 12 no topo); profundidade 120 mm estimada.",
    fonte:
      "steck.com.br: PCM02120520 (124 DIN) 475 × 1000; PCM02160524 (152 DIN) 550 × 1000; passo P125; portas de alumínio.",
  },
  {
    id: "siemens-simbox",
    label: "Siemens SIMBOX XF",
    fabricante: "Siemens",
    construcao: "Termoplástico",
    instalacoes: ["Embutir"],
    maxIn: 100,
    ip: { Embutir: "IP40", Sobrepor: "IP40" },
    cor: "#f2f2f0",
    porta: "#f2f2f0",
    tamanhos: () => SIMBOX,
    assumidos: "Corrente do barramento 5ST3 (100 A).",
    fonte:
      "Siemens SIMBOX XF (catálogo de maio/2017): dimensionais de 4 a 54 módulos.",
  },
  {
    id: "siemens-alpha",
    label: "Siemens ALPHA NF 125",
    fabricante: "Siemens",
    construcao: "Metálico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 125,
    ip: { Embutir: "IP31", Sobrepor: "IP43" },
    cor: "#cfd1cc",
    porta: "#cfd1cc",
    tamanhos: (inst) => metalico(6, false, 0, inst),
    assumidos: "Profundidade da caixa embutida (115 mm).",
    fonte:
      "Siemens ALPHA NF 125 (fev/2017): 600 × 400–1200 × 140, 48–144 módulos, 125 A, 10 kA, RAL 7035.",
  },
  {
    id: "weg-qdw",
    label: "WEG QDW",
    fabricante: "WEG",
    construcao: "Termoplástico",
    instalacoes: ["Embutir", "Sobrepor"],
    maxIn: 125,
    ip: { Embutir: "IP31", Sobrepor: "IP31" },
    cor: "#f3f3f1",
    porta: "#f3f3f1",
    tamanhos: (inst) => QDW[inst],
    assumidos: "—",
    fonte:
      "WEG QDW (brochure 50161036): 4 a 36 polos, 125 A, 10 kA, IP31, IK05.",
  },
];

export const QD_LINHA_BY_LABEL = new Map(QD_LINHAS.map((l) => [l.label, l]));
export const qdLinhaDe = (label: unknown) =>
  QD_LINHA_BY_LABEL.get(String(label ?? "")) ?? QD_LINHAS[0];

type Params = Record<string, string | number | undefined>;
const num = (v: unknown, d = 0) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/** Fases do sistema do quadro ("1F-127", "2F-220", "3F-127/220"...). */
export const fasesDe = (sistema: unknown) => {
  const m = /^(\d)F/.exec(String(sistema ?? ""));
  return m ? Math.min(3, Math.max(1, Number(m[1]))) : 3;
};

/** Espaço de reserva mínimo da NBR 5410 (6.5.4.7), em circuitos, para N circuitos efetivos. */
export function reservaNbr(n: number): number {
  if (n <= 0) return 0;
  if (n <= 6) return 2;
  if (n <= 12) return 3;
  if (n <= 30) return 4;
  return Math.ceil(0.15 * n);
}

export type ItemTipo = "geral" | "dr" | "dps" | "circuito" | "reserva";
export interface Item {
  tipo: ItemTipo;
  polos: number;
}

export interface QdLayout {
  linha: QdLinha;
  instalacao: Instalacao;
  tamanho: Tamanho;
  /** Módulos necessários (com reserva). */
  necessarios: number;
  contagem: {
    geral: number;
    dr: number;
    dps: number;
    circuitos: number;
    polosCircuitos: number;
    reserva: number;
    reservaNbr: number;
  };
  /** Itens por fileira, de cima para baixo. */
  fileiras: Item[][];
  /** Nicho na alvenaria (embutir). */
  nicho?: [number, number, number];
  problemas: string[];
}

/** Valores usados quando o parâmetro falta (quadros locados antes destes parâmetros existirem). */
export const QD_PADRAO: Params = {
  [QP.geral]: 63,
  [QP.c1]: 12,
  [QP.c2]: 2,
  [QP.c3]: 0,
  [QP.dr]: 2,
  [QP.dps]: "Sim",
  [QP.reserva]: 20,
  [QP.instalacao]: "Embutir",
};

export function qdLayout(raw: Params): QdLayout {
  const params: Params = { ...QD_PADRAO };
  for (const [k, v] of Object.entries(raw))
    if (v !== undefined && v !== "") params[k] = v;
  const linha = qdLinhaDe(params[QP.linha]);
  const pedida = String(params[QP.instalacao] ?? "Embutir") as Instalacao;
  const instalacao = linha.instalacoes.includes(pedida)
    ? pedida
    : linha.instalacoes[0];
  const fases = fasesDe(params.Sistema);
  const geralA = num(params[QP.geral], 63);
  const problemas: string[] = [];
  if (instalacao !== pedida)
    problemas.push(`${linha.label} não tem versão de ${pedida.toLowerCase()}.`);
  if (geralA > linha.maxIn)
    problemas.push(
      `Disjuntor geral de ${geralA} A acima do máximo da linha (${linha.maxIn} A).`,
    );

  const polosGeral = fases === 1 ? 2 : fases === 2 ? 2 : 3;
  const n1 = Math.round(num(params[QP.c1]));
  const n2 = Math.round(num(params[QP.c2]));
  const n3 = Math.round(num(params[QP.c3]));
  const nDr = Math.round(num(params[QP.dr]));
  const polosDr = fases === 1 ? 2 : 4;
  const dps = String(params[QP.dps] ?? "Sim") !== "Não";
  const polosDps = dps ? fases + 1 : 0;
  const circuitos = n1 + n2 + n3;
  const polosCircuitos = n1 + 2 * n2 + 3 * n3;
  const nbr = reservaNbr(circuitos);
  const pct = num(params[QP.reserva], 20);
  const reserva = Math.max(nbr, Math.ceil((polosCircuitos * pct) / 100));
  const necessarios =
    polosGeral + nDr * polosDr + polosDps + polosCircuitos + reserva;

  const tams = [...linha.tamanhos(instalacao, geralA)].sort(
    (a, b) => a.modulos - b.modulos || a.w * a.h - b.w * b.h,
  );
  let tamanho = tams.find((t) => t.modulos >= necessarios);
  if (!tamanho) {
    tamanho = tams[tams.length - 1];
    problemas.push(
      `${necessarios} módulos não cabem no maior ${linha.label} (${tamanho.modulos}); divida em dois quadros ou use outra linha.`,
    );
  }

  // Montagem: geral, DPS e DR na primeira fileira; circuitos (maiores primeiro) e reserva depois.
  const itens: Item[] = [
    { tipo: "geral", polos: polosGeral },
    ...(dps ? [{ tipo: "dps" as const, polos: polosDps }] : []),
    ...Array.from({ length: nDr }, () => ({
      tipo: "dr" as const,
      polos: polosDr,
    })),
    ...Array.from({ length: n3 }, () => ({
      tipo: "circuito" as const,
      polos: 3,
    })),
    ...Array.from({ length: n2 }, () => ({
      tipo: "circuito" as const,
      polos: 2,
    })),
    ...Array.from({ length: n1 }, () => ({
      tipo: "circuito" as const,
      polos: 1,
    })),
    ...Array.from({ length: reserva }, () => ({
      tipo: "reserva" as const,
      polos: 1,
    })),
  ];
  const fileiras: Item[][] = Array.from({ length: tamanho.fileiras }, () => []);
  const uso = new Array(tamanho.fileiras).fill(0);
  for (const it of itens) {
    const i = uso.findIndex((u) => u + it.polos <= tamanho!.porFileira);
    if (i < 0) break;
    fileiras[i].push(it);
    uso[i] += it.polos;
  }
  const nicho: [number, number, number] | undefined =
    instalacao === "Embutir" && tamanho.caixa
      ? [
          Math.round(tamanho.w - 20),
          Math.round(tamanho.h - 20),
          Math.ceil(tamanho.caixa + 5),
        ]
      : undefined;
  return {
    linha,
    instalacao,
    tamanho,
    necessarios,
    contagem: {
      geral: polosGeral,
      dr: nDr * polosDr,
      dps: polosDps,
      circuitos,
      polosCircuitos,
      reserva,
      reservaNbr: nbr,
    },
    fileiras,
    nicho,
    problemas,
  };
}

/** Saliência do espelho/porta do quadro embutido (mm). */
export const qdSaliencia = (t: Tamanho) =>
  t.caixa ? Math.max(15, t.d - t.caixa) : t.d;

/** Tamanho do ponto [largura, profundidade para fora da parede, altura] (mm). */
export function qdSize(params: Params | undefined): [number, number, number] {
  const l = qdLayout(params ?? {});
  const t = l.tamanho;
  return [t.w, l.instalacao === "Embutir" ? qdSaliencia(t) : t.d, t.h];
}

/** Contagem dos circuitos do projeto ligados ao quadro (por número de polos). */
export function contarCircuitos(circuitos: { poles: number }[]): {
  c1: number;
  c2: number;
  c3: number;
} {
  return {
    c1: circuitos.filter((c) => c.poles === 1).length,
    c2: circuitos.filter((c) => c.poles === 2).length,
    c3: circuitos.filter((c) => c.poles === 3).length,
  };
}

/**
 * Quadros com "Contagem" = "Circuitos do projeto": copia para os parâmetros o número de circuitos
 * 1P/2P/3P ligados a cada um. Devolve a mesma lista quando nada muda.
 */
export function syncQdCounts<
  P extends {
    componentId: string;
    guid: string;
    params: Record<string, string | number>;
  },
>(points: P[], circuits: { panel: string; poles: number }[]): P[] {
  let changed = false;
  const next = points.map((p) => {
    if (p.componentId !== QD_ID || p.params[QP.contagem] !== CONTAGEM[1])
      return p;
    const c = contarCircuitos(circuits.filter((x) => x.panel === p.guid));
    if (
      p.params[QP.c1] === c.c1 &&
      p.params[QP.c2] === c.c2 &&
      p.params[QP.c3] === c.c3
    )
      return p;
    changed = true;
    return {
      ...p,
      params: { ...p.params, [QP.c1]: c.c1, [QP.c2]: c.c2, [QP.c3]: c.c3 },
    };
  });
  return changed ? next : points;
}
