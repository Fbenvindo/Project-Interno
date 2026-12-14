// Famílias de bombas na biblioteca (grupo Hidráulica / Incêndio): cada uma tem o parâmetro "Modelo",
// e a escolha do modelo atualiza os dados elétricos (Potência em VA, Tensão, potência do motor e
// corrente nominal) para os circuitos. Potência aparente: pela corrente nominal do catálogo quando há
// (√3·V·I no trifásico, V·I no monofásico) ou pela potência no eixo com η·cos φ ≈ 0,72.
import type { ComponentParam } from "../library";
import type { HidrFamily } from "./catalogo";
import { at, type MB } from "./geo";
import {
  alpha2,
  BC92,
  bc92,
  booster,
  conjuntoIncendio,
  CR_MODELOS,
  crBomba,
  drainLiftM2,
  megabloc,
  sanimat,
  SANIMAT,
  SP_POCO,
  spPoco,
  UNILIFT,
  unilift,
  xfpPoco,
  type BoosterTipo,
} from "./bombas";

type Params = Record<string, string | number>;

export const BOMBA_PARAM = {
  modelo: "Modelo",
  potencia: "Potência",
  tensao: "Tensão",
  circuito: "Circuito",
  motor: "Potência do motor",
  corrente: "Corrente nominal",
  profundidade: "Profundidade",
  boia: "Boia de nível",
} as const;

interface Eletrica {
  /** Potência no eixo (kW), soma das bombas que podem funcionar juntas. */
  kw: number;
  /** Corrente nominal (A) por bomba, quando o catálogo informa. */
  I?: number;
  /** Tensão de catálogo (V). */
  V: number;
  fases: 1 | 3;
  /** Bombas ligadas ao mesmo circuito. */
  n?: number;
  /** Sem dado de potência no catálogo (ver placa). */
  semDado?: boolean;
}
interface ModeloBomba {
  label: string;
  build: (m: MB, p: Params) => void;
  el: Eletrica;
}

/** Potência aparente (VA) para o circuito. */
export function vaBomba(e: Eletrica): number {
  if (e.semDado) return 0;
  const n = e.n ?? 1;
  const va = e.I
    ? (e.fases === 3 ? Math.sqrt(3) : 1) * e.V * e.I * n
    : (e.kw * 1000) / 0.72;
  return Math.round(va / 10) * 10;
}

const sel = (
  name: string,
  options: string[],
  def = options[0],
): ComponentParam => ({
  name,
  default: def,
  options,
});

/** Família por modelo com parâmetros elétricos vinculados ao modelo. */
function familia(
  f: Omit<HidrFamily, "params" | "build" | "shapeKeys" | "vinculos">,
  ms: ModeloBomba[],
  extra: ComponentParam[] = [],
): HidrFamily {
  const el = (x: ModeloBomba): Params => ({
    [BOMBA_PARAM.potencia]: vaBomba(x.el),
    [BOMBA_PARAM.tensao]: x.el.fases === 3 ? 380 : 220,
    [BOMBA_PARAM.motor]: x.el.kw,
    [BOMBA_PARAM.corrente]: x.el.I ? x.el.I * (x.el.n ?? 1) : "",
  });
  const d = el(ms[0]);
  return {
    ...f,
    params: [
      sel(
        BOMBA_PARAM.modelo,
        ms.map((x) => x.label),
      ),
      ...extra,
      {
        name: BOMBA_PARAM.potencia,
        unit: "VA",
        default: d[BOMBA_PARAM.potencia],
      },
      { name: BOMBA_PARAM.tensao, unit: "V", default: d[BOMBA_PARAM.tensao] },
      { name: BOMBA_PARAM.motor, unit: "kW", default: d[BOMBA_PARAM.motor] },
      {
        name: BOMBA_PARAM.corrente,
        unit: "A",
        default: d[BOMBA_PARAM.corrente],
      },
      { name: BOMBA_PARAM.circuito, default: "" },
    ],
    shapeKeys: [BOMBA_PARAM.modelo, ...extra.map((x) => x.name)],
    vinculos: {
      [BOMBA_PARAM.modelo]: Object.fromEntries(ms.map((x) => [x.label, el(x)])),
    },
    build: (m, p) => {
      const x =
        ms.find((y) => y.label === String(p[BOMBA_PARAM.modelo] ?? "")) ??
        ms[0];
      x.build(m, p);
    },
  };
}

const G = "Hidráulica";
const AF = { system: "Água Fria", systemType: "DOMESTICCOLDWATER" };
const DREN = { system: "Drenagem", systemType: "DRAINAGE" };
const ESG = { system: "Esgoto", systemType: "SEWAGE" };
const base = {
  group: G,
  mounting: "piso" as const,
  ifcType: "IFCPUMP",
  face: 0,
};
/** Profundidade (m) do parâmetro, como "2,5 m". */
const prof = (p: Params, def: number) => {
  const v = Number(
    String(p[BOMBA_PARAM.profundidade] ?? "")
      .replace(",", ".")
      .replace(/[^\d.]/g, ""),
  );
  return (Number.isFinite(v) && v > 0 ? v : def) * 1000;
};

// ---- Recalque ----------------------------------------------------------------------------------------
const bc92Fam = familia(
  {
    ...base,
    id: "bomba-bc92-schneider",
    label: "Bomba centrífuga Schneider BC-92 S",
    predefinedType: "ENDSUCTION",
    tagPrefix: "MB",
    ...AF,
    brand: "Schneider",
  },
  Object.entries(BC92).map(([cv, r]) => ({
    label: `BC-92 S 1 — ${cv} cv (${r.kw} kW)`,
    build: (m) => bc92(m, cv),
    el: { kw: r.kw, V: 380, fases: 3 },
  })),
);
const crFam = familia(
  {
    ...base,
    id: "bomba-cr-grundfos",
    label: "Bomba multiestágio vertical Grundfos CR",
    predefinedType: "VERTICALINLINE",
    tagPrefix: "MB",
    ...AF,
    brand: "Grundfos",
  },
  Object.entries(CR_MODELOS).map(([mod, r]) => ({
    label: `${mod} — ${r.kw} kW`,
    build: (m) => crBomba(m, mod),
    el: { kw: r.kw, V: 380, fases: 3 },
  })),
);
const MB_MOD: [string, number][] = [
  ["32-160", 3],
  ["32-200", 5.5],
  ["50-160", 5.5],
  ["50-200", 11],
  ["65-200", 22],
  ["80-250", 37],
];
const megablocFam = familia(
  {
    ...base,
    id: "bomba-megabloc-ksb",
    label: "Bomba monobloco KSB Megabloc (EN 733)",
    predefinedType: "ENDSUCTION",
    tagPrefix: "MB",
    ...AF,
    brand: "KSB",
  },
  MB_MOD.map(([tam, kw]) => ({
    label: `Megabloc ${tam} — ${kw} kW`,
    build: (m) => megabloc(m, tam, kw),
    el: { kw, V: 380, fases: 3 },
  })),
);

// ---- Pressurização -----------------------------------------------------------------------------------
const BOOST: [BoosterTipo, 2 | 3 | 4, Eletrica][] = [
  ["Hydro Multi-B (CM)", 2, { kw: 2.2, V: 380, fases: 3 }],
  ["Hydro Multi-B (CM)", 3, { kw: 3.3, V: 380, fases: 3 }],
  ["Hydro Multi-B (CM)", 4, { kw: 4.4, V: 380, fases: 3 }],
  ["SiBoost Smart Helix V", 2, { kw: 2.2, I: 2.5, V: 400, fases: 3, n: 2 }],
  ["SiBoost Smart Helix V", 3, { kw: 3.3, I: 2.5, V: 400, fases: 3, n: 3 }],
  ["SiBoost Smart Helix V", 4, { kw: 4.4, I: 2.5, V: 400, fases: 3, n: 4 }],
];
const boosterFam = familia(
  {
    ...base,
    id: "bomba-booster",
    label: "Conjunto pressurizador (booster)",
    predefinedType: "VERTICALINLINE",
    tagPrefix: "CP",
    ...AF,
  },
  BOOST.map(([t, n, el]) => ({
    label: `${t.startsWith("Hydro") ? "Grundfos" : "Wilo"} ${t} — ${n} bombas`,
    build: (m) => booster(m, t, n),
    el,
  })),
);

// ---- Esgoto e drenagem -------------------------------------------------------------------------------
const XFP_MOD: [string, string, number, number][] = [
  ["XFP 80C", "PE22/4", 2.2, 4.6],
  ["XFP 100E", "PE60/4", 6, 13.6],
  ["XFP 150E", "PE110/4", 11, 23.4],
];
const PROF_POCO = sel(
  BOMBA_PARAM.profundidade,
  ["1,5 m", "2,0 m", "2,5 m", "3,0 m"],
  "2,0 m",
);
const xfpFam = familia(
  {
    ...base,
    id: "bomba-xfp-sulzer",
    label: "Bomba submersível de esgoto Sulzer ABS XFP (pé de acoplamento)",
    predefinedType: "SUBMERSIBLEPUMP",
    tagPrefix: "BS",
    ...ESG,
    brand: "Sulzer",
  },
  XFP_MOD.map(([mod, mot, kw, I]) => ({
    label: `${mod} ${mot} — ${kw} kW`,
    build: (m, p) => {
      const h = prof(p, 2);
      xfpPoco(at(m, [0, -h, 0]), mod, h, h);
    },
    el: { kw, I, V: 400, fases: 3 },
  })),
  [PROF_POCO],
);
const uniliftFam = familia(
  {
    ...base,
    id: "bomba-unilift-grundfos",
    label: "Bomba submersível de drenagem Grundfos Unilift",
    predefinedType: "SUMPPUMP",
    tagPrefix: "BD",
    ...DREN,
    brand: "Grundfos",
  },
  Object.entries(UNILIFT).map(([mod, u]) => ({
    label: `Unilift ${mod} — ${u.kw} kW (P1)`,
    build: (m, p) =>
      unilift(m, mod, String(p[BOMBA_PARAM.boia] ?? "Sim") === "Sim"),
    el: { kw: u.kw, I: u.I, V: 230, fases: 1 },
  })),
  [sel(BOMBA_PARAM.boia, ["Sim", "Não"])],
);
const SAN_MOD: [string, string][] = [
  ["XFP 80C", "PE22/4"],
  ["XFP 100E", "PE60/4"],
];
const sanimatFam = familia(
  {
    ...base,
    id: "estacao-sanimat-sulzer",
    label: "Estação elevatória compacta Sulzer ABS Sanimat 4002",
    predefinedType: "SUMPPUMP",
    tagPrefix: "EE",
    ...ESG,
    brand: "Sulzer",
  },
  SAN_MOD.map(([mod, mot]) => ({
    label: `Sanimat 4002 — 2 × ${mod} ${mot}`,
    build: (m) => sanimat(m, mod),
    el: { kw: SANIMAT[mod].kw * 2, I: SANIMAT[mod].I, V: 400, fases: 3, n: 2 },
  })),
);
const drainLiftFam = familia(
  {
    ...base,
    id: "estacao-drainlift-wilo",
    label: "Estação elevatória compacta Wilo DrainLift M2",
    predefinedType: "SUMPPUMP",
    tagPrefix: "EE",
    ...ESG,
    brand: "Wilo",
  },
  [
    {
      label: "DrainLift M2/8 (3~) — potência: ver placa",
      build: (m) => drainLiftM2(m),
      el: { kw: 0, V: 400, fases: 3, semDado: true },
    },
  ],
);

// ---- Poço --------------------------------------------------------------------------------------------
const spFam = familia(
  {
    ...base,
    id: "bomba-sp-grundfos",
    label: 'Bomba submersa de poço Grundfos SP (4")',
    predefinedType: "SUBMERSIBLEPUMP",
    tagPrefix: "BP",
    ...AF,
    brand: "Grundfos",
  },
  Object.entries(SP_POCO).map(([mod, s]) => ({
    label: `${mod} — ${s.kw} kW`,
    build: (m, p) => {
      const h = prof(p, 10);
      spPoco(at(m, [0, -h, 0]), mod, h);
    },
    el: { kw: s.kw, I: s.I, V: 400, fases: 3 },
  })),
  [sel(BOMBA_PARAM.profundidade, ["6 m", "10 m", "20 m", "40 m"], "10 m")],
);

// ---- Incêndio e recirculação -------------------------------------------------------------------------
const INC: [string, number, string][] = [
  ["50-200", 11, "CR 3-10"],
  ["65-200", 22, "CR 3-23"],
  ["80-250", 37, "CR 5-22"],
];
const incendioFam = familia(
  {
    ...base,
    group: "Incêndio",
    discipline: "incendio",
    id: "bomba-incendio-conjunto",
    label: "Conjunto de bombas de incêndio (principal + jockey)",
    predefinedType: "ENDSUCTION",
    tagPrefix: "BI",
    system: "Incêndio",
    systemType: "FIREPROTECTION",
  },
  INC.map(([tam, kw, jockey]) => ({
    label: `Megabloc ${tam} ${kw} kW + jockey ${jockey}`,
    build: (m) => conjuntoIncendio(m, tam, kw, jockey),
    el: { kw: kw + CR_MODELOS[jockey].kw, V: 380, fases: 3 },
  })),
);
const alpha2Fam = familia(
  {
    ...base,
    id: "bomba-alpha2-grundfos",
    label: "Circulador Grundfos ALPHA2 (recirculação)",
    predefinedType: "CIRCULATOR",
    tagPrefix: "BR",
    system: "Água Quente",
    systemType: "DOMESTICHOTWATER",
    brand: "Grundfos",
  },
  [
    {
      label: "ALPHA2 25-60 — G 1½",
      build: (m) => alpha2(m),
      el: { kw: 0.034, I: 0.32, V: 230, fases: 1 },
    },
    {
      label: "ALPHA2 25-40 — G 1½",
      build: (m) => alpha2(m),
      el: { kw: 0.022, I: 0.2, V: 230, fases: 1 },
    },
  ],
);

export const BOMBA_FAMILIES: HidrFamily[] = [
  bc92Fam,
  crFam,
  megablocFam,
  boosterFam,
  xfpFam,
  uniliftFam,
  sanimatFam,
  drainLiftFam,
  spFam,
  incendioFam,
  alpha2Fam,
];
for (const f of BOMBA_FAMILIES) f.symbolOf ??= "bomba";
