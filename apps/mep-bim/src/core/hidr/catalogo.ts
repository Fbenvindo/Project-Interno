// Catálogo hidráulico: registros Deca, esferas Tupy, válvulas de bronze, redutoras Caleffi, conjuntos
// redutores Bermad (configuráveis), caixas sifonadas e ralos Tigre e peças sanitárias com os pontos.
//
// Cada família tem um parâmetro "Modelo" (ou as opções do conjunto) e um desenho 3D próprio; o tamanho
// do ponto sai da caixa envolvente do desenho. Fontes: catálogos públicos Deca, Tupy (TupyValves),
// Caleffi (5330/5350/576/578), Bermad (720, 720-55, 72S-H, 72S-2B-H; folha predial BR Rev.01 jan/23)
// e Tigre. Onde a medida não está no catálogo, o desenho é representativo (ver comentários).
import type {
  ComponentDef,
  ComponentMesh,
  ComponentParam,
  Mounting,
} from "../library";
import { esfera, HBuilder, type Esf, type MB } from "./geo";
import { caixaSifonada, PV, raloLinear } from "./ralos";
import { desenharPontos, PECAS_3D, pontosComAQ, pontosPeca, type PontoPeca } from "./pecas";
import {
  c5330,
  c5350,
  c576,
  c578,
  estacao,
  temSolenoide,
  type Arranjo,
  type Conjunto,
} from "./redutoras";
import {
  acabamento,
  borboleta,
  filtroYBronze,
  globo,
  regGaveta,
  registroAngular,
  regPressao,
  retencaoHorizontal,
  retencaoVertical,
  redutoraBronze,
  socket,
  torneiraBoia,
  valvulaPe,
  ventosaBronze,
} from "./valvulas";
import { BOMBA_FAMILIES } from "./bombasCatalogo";

type Params = Record<string, string | number>;

export const HIDR_PARAM = {
  modelo: "Modelo",
  acabamento: "Acabamento",
  arranjo: "Arranjo",
  conjunto: "Conjunto",
  dn: "DN",
  filtro: "Filtro Y",
  ramais: "Ramais em paralelo",
  lp42: "Ramal de baixa vazão (42LP)",
  montagem: "Montagem",
  hidrometros: "Hidrômetros na prumada da zona",
} as const;

interface Modelo {
  label: string;
  build: (m: MB) => void;
}

export interface HidrFamily {
  id: string;
  label: string;
  /** Grupo da biblioteca ("Hidráulica"; bombas de incêndio em "Incêndio"). */
  group: string;
  /** Disciplina (padrão: hidráulica). */
  discipline?: "hidraulica" | "incendio";
  mounting: Mounting;
  ifcType: string;
  predefinedType: string;
  tagPrefix: string;
  system: string;
  systemType: string;
  brand?: string;
  /** Altura padrão (mm); sem valor, a peça fica com o desenho apoiado no piso. */
  defaultHeight?: number;
  /** Plano da face de montagem no desenho: parede em z = valor (o que fica atrás entra na parede), piso em y = valor. */
  face?: number;
  params: ComponentParam[];
  build: (m: MB, p: Params) => void;
  /** Parâmetros que mudam o desenho (chave do cache). */
  shapeKeys: string[];
  /** Pontos de ligação (peças sanitárias). */
  pontos?: PontoPeca[];
  /** Só os pontos (sem a peça): os pontos conforme os parâmetros (água quente). */
  pontosDe?: (p: Params) => PontoPeca[];
  /** Parâmetros do desenho que fixa a caixa do ponto (a caixa não muda ao tirar a água quente). */
  frameParams?: Params;
  /** Símbolo de planta reaproveitado de outro componente. */
  symbolOf?: string;
  /** Valores de outros parâmetros que acompanham a escolha de uma opção (ex.: Modelo → Potência). */
  vinculos?: Record<string, Record<string, Params>>;
}

const sel = (
  name: string,
  options: string[],
  def = options[0],
): ComponentParam => ({ name, default: def, options });
const modelo = (ms: Modelo[]) =>
  sel(
    HIDR_PARAM.modelo,
    ms.map((x) => x.label),
  );
const pick = (ms: Modelo[], p: Params) =>
  ms.find((x) => x.label === String(p[HIDR_PARAM.modelo] ?? "")) ?? ms[0];

/** Família de modelos fixos (escolha por "Modelo"). */
function porModelo(
  f: Omit<HidrFamily, "params" | "build" | "shapeKeys">,
  ms: Modelo[],
  extra: ComponentParam[] = [],
  deco?: (m: MB, p: Params) => void,
): HidrFamily {
  return {
    ...f,
    params: [modelo(ms), ...extra],
    shapeKeys: [
      HIDR_PARAM.modelo,
      ...extra.filter((x) => x.options).map((x) => x.name),
    ],
    build: (m, p) => {
      pick(ms, p).build(m);
      deco?.(m, p);
    },
  };
}

const AF = { system: "Água Fria", systemType: "DOMESTICCOLDWATER" };
const ESG = { system: "Esgoto", systemType: "SEWAGE" };
const G = "Hidráulica";

// ---- Registros Deca (base de embutir; haste para fora da parede) ---------------------------------
// [modelo, escala, corpo, Ø castelo, altura da haste] — 4509.402 1¼": Ø63, altura 163 (medido no catálogo).
const DECA_GAVETA: [string, number, number, number, number][] = [
  ['Base gaveta rosca ½" DN15 (4509.102)', 0.85, 40, 41, 95],
  ['Base gaveta rosca ¾" DN20 (4509.202)', 1, 46, 45, 104],
  ['Base gaveta rosca 1" DN25 (4509.302)', 1.2, 50, 52, 120],
  ['Base gaveta rosca 1¼" DN32 (4509.402)', 1.45, 56, 63, 138],
  ['Base gaveta rosca 1½" DN40 (4509.502)', 1.65, 62, 70, 155],
];
const ACAB = sel(HIDR_PARAM.acabamento, [
  "Com acabamento (canopla e volante)",
  "Sem acabamento (só a base)",
]);
const comAcab = (p: Params) =>
  !String(p[HIDR_PARAM.acabamento] ?? ACAB.default).startsWith("Sem");
/** Face acabada da parede no desenho dos registros (o corpo fica embutido atrás dela). */
const FACE_REG = 80;

const registroGaveta = porModelo(
  {
    id: "registro-gaveta-deca",
    label: "Registro de gaveta Deca (base + acabamento)",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "ISOLATING",
    tagPrefix: "RG",
    ...AF,
    brand: "Deca",
    defaultHeight: 1100,
    face: FACE_REG,
  },
  [
    ...DECA_GAVETA.map(([label, k, L, d, h]) => ({
      label,
      build: (m: MB) => regGaveta(m, k, L, d, h),
    })),
    {
      label: "Base gaveta para PVC DE 20 (4509.102.PVC)",
      build: (m: MB) => regGaveta(m, 0.9, 36, 41, 100, 20),
    },
    {
      label: "Base gaveta para PVC DE 25 (4509.202.PVC)",
      build: (m: MB) => regGaveta(m, 1, 40, 41, 104, 25),
    },
  ],
  [ACAB],
  (m, p) => {
    if (comAcab(p)) acabamento(m, FACE_REG, "gaveta");
  },
);

const registroPressao = porModelo(
  {
    id: "registro-pressao-deca",
    label: "Registro de pressão Deca (base + acabamento)",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "REGULATING",
    tagPrefix: "RP",
    ...AF,
    brand: "Deca",
    defaultHeight: 1100,
    face: FACE_REG,
  },
  [
    {
      label: 'Base pressão rosca ½" DN15 (4416.102)',
      build: (m) => regPressao(m, 0.88),
    },
    {
      label: 'Base pressão rosca ¾" DN20 (4416.202)',
      build: (m) => regPressao(m, 1),
    },
    {
      label: "Base pressão para PVC DE 25 (4416.202.PVC)",
      build: (m) => {
        regPressao(m, 1);
        for (const s of [-1, 1])
          socket(m, [s * 28, 0, 0], [s, 0, 0], 25, [242, 236, 222]);
      },
    },
  ],
  [ACAB],
  (m, p) => {
    if (comAcab(p)) acabamento(m, FACE_REG, "pressao");
  },
);

// ---- Esferas Tupy (latão niquelado CW617N, rosca BSP, EN 13828) ----------------------------------
const TUPY: [string, Esf, boolean?][] = [
  [
    'Standard PN25 ½" (TVPS01)',
    { d: 20.9, L: 52, S: 26, rb: 15.5, H: 38, lev: 95 },
  ],
  [
    'Plena PN30 1" (TVPP02)',
    { d: 33.2, L: 80, S: 41, rb: 24.5, H: 50, lev: 128 },
  ],
  [
    'Plena reforçada PN40 2" (TVPPH03)',
    { d: 59.6, L: 114, S: 72, rb: 44, H: 74, lev: 185 },
    true,
  ],
  [
    'Plena PN30 4" (TVPP02)',
    { d: 113.9, L: 195, S: 132, rb: 80, H: 120, lev: 300 },
  ],
];
const esferaTupy = porModelo(
  {
    id: "valvula-esfera-tupy",
    label: "Válvula de esfera Tupy",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "ISOLATING",
    tagPrefix: "VE",
    ...AF,
    brand: "Tupy",
    defaultHeight: 1800,
  },
  TUPY.map(([label, s, heavy]) => ({
    label,
    build: (m: MB) => esfera(m, s, heavy),
  })),
);

// ---- Válvulas de bronze (representativas) ---------------------------------------------------------
const bronze = (
  id: string,
  label: string,
  predefinedType: string,
  tagPrefix: string,
  build: (m: MB) => void,
  defaultHeight = 1800,
): HidrFamily =>
  porModelo(
    {
      id,
      label,
      group: G,
      mounting: "parede",
      ifcType: "IFCVALVE",
      predefinedType,
      tagPrefix,
      ...AF,
      defaultHeight,
    },
    [{ label: label.replace(/^.*? — /, ""), build }],
  );
const valvulasBronze: HidrFamily[] = [
  bronze(
    "retencao-horizontal",
    'Válvula de retenção horizontal — portinhola, bronze 1"',
    "CHECK",
    "VR",
    retencaoHorizontal,
  ),
  bronze(
    "retencao-vertical",
    'Válvula de retenção vertical — mola, bronze 1"',
    "CHECK",
    "VR",
    retencaoVertical,
  ),
  bronze(
    "valvula-pe",
    'Válvula de pé com crivo — bronze 1½"',
    "CHECK",
    "VP",
    valvulaPe,
    300,
  ),
  bronze(
    "valvula-globo",
    'Válvula globo — bronze 1" com volante',
    "REGULATING",
    "VG",
    globo,
  ),
  bronze(
    "registro-angular",
    'Registro angular — bronze ¾" com volante',
    "ISOLATING",
    "RA",
    registroAngular,
  ),
  bronze(
    "valvula-borboleta",
    'Válvula borboleta — wafer 4" com alavanca',
    "ISOLATING",
    "VB",
    borboleta,
  ),
  bronze(
    "redutora-bronze",
    'Válvula redutora de pressão — bronze 1" com manômetro',
    "PRESSUREREDUCING",
    "VRP",
    redutoraBronze,
  ),
  bronze(
    "filtro-y-bronze",
    'Filtro Y — bronze 1"',
    "NOTDEFINED",
    "FY",
    filtroYBronze,
  ),
  bronze(
    "ventosa-bronze",
    'Ventosa — eliminadora de ar ¾"',
    "AIRRELEASE",
    "VT",
    ventosaBronze,
    2400,
  ),
  bronze(
    "torneira-boia",
    'Torneira de boia — ¾"',
    "REGULATING",
    "TB",
    torneiraBoia,
    1500,
  ),
];

// ---- Redutoras Caleffi ------------------------------------------------------------------------------
const caleffiDireta = porModelo(
  {
    id: "redutora-caleffi-direta",
    label: "Redutora de pressão de ação direta Caleffi",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "PRESSUREREDUCING",
    tagPrefix: "VRP",
    ...AF,
    brand: "Caleffi",
    defaultHeight: 1200,
  },
  [
    {
      label: '5330 inclinada ½" (533041) — 1–6 bar',
      build: (m) => c5330(m, 20.9, 64),
    },
    { label: '5330 inclinada ¾" (533051)', build: (m) => c5330(m, 26.4, 66) },
    {
      label: '5332 inclinada ¾" com manômetro (533251)',
      build: (m) => c5330(m, 26.4, 72, true),
    },
    {
      label: '5350 cartucho ½" (535040)',
      build: (m) => c5350(m, 20.9, 140, 76, 20.5, 112, 54),
    },
    {
      label: '5350 cartucho ¾" (535050)',
      build: (m) => c5350(m, 26.4, 160, 90, 20.5, 112, 54),
    },
    {
      label: '5350 cartucho 1" (535060)',
      build: (m) => c5350(m, 33.2, 180, 95, 20.5, 112, 54),
    },
    {
      label: '5350 cartucho 1¼" (535070)',
      build: (m) => c5350(m, 42, 200, 110, 40, 178, 73),
    },
    {
      label: '5350 cartucho 1½" (535080)',
      build: (m) => c5350(m, 48.8, 220, 120, 40, 178, 73),
    },
    {
      label: '5350 cartucho 2" (535090)',
      build: (m) => c5350(m, 59.6, 250, 130, 40, 178, 73),
    },
    {
      label: '5351 com filtro ½" (535140)',
      build: (m) => c5350(m, 20.9, 169, 105, 86.5, 100.5, 54, 58),
    },
    {
      label: '5351 com filtro 1" (535160)',
      build: (m) => c5350(m, 33.2, 205, 120, 88.5, 99.5, 54, 58),
    },
  ],
);
// 576 (ação direta, flangeada, ferro dúctil): DN, L, H máx, Ø flange PN16.
const C576: [number, number, number, number][] = [
  [50, 230, 325, 165],
  [65, 240, 400, 185],
  [80, 260, 460, 200],
  [100, 280, 575, 220],
  [125, 320, 815, 250],
  [150, 350, 815, 285],
];
const caleffi576 = porModelo(
  {
    id: "redutora-caleffi-576",
    label: "Redutora de pressão flangeada Caleffi 576 (ação direta)",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "PRESSUREREDUCING",
    tagPrefix: "VRP",
    ...AF,
    brand: "Caleffi",
    defaultHeight: 600,
  },
  C576.map(([dn, L, H, Df]) => ({
    label: `DN ${dn} PN16 (576${String(dn).padStart(3, "0").slice(0, 2)}2) — L ${L}`,
    build: (m: MB) => c576(m, dn, L, H, Df),
  })),
);
// 578 (pilotada, Cla-Val 100-01 + piloto CRD): DN, L, F, H, H1, Hm, A, B.
const C578: [number, number, number, number, number, number, number, number][] =
  [
    [50, 230, 145, 195, 82.5, 255, 190, 145],
    [65, 290, 170, 225, 93, 295, 200, 150],
    [80, 310, 170, 230, 100, 300, 200, 150],
    [100, 350, 235, 305, 110, 390, 200, 160],
    [125, 400, 295, 365, 125, 470, 235, 160],
    [150, 480, 295, 375, 142.5, 480, 250, 165],
    [200, 600, 400, 460, 170, 585, 270, 200],
  ];
const caleffi578 = porModelo(
  {
    id: "redutora-caleffi-578",
    label: "Redutora de pressão pilotada Caleffi 578",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "PRESSUREREDUCING",
    tagPrefix: "VRP",
    ...AF,
    brand: "Caleffi",
    defaultHeight: 600,
  },
  C578.map(([dn, L, F, H, H1, Hm, A, B]) => ({
    label: `DN ${dn} — L ${L} · H ${H}`,
    build: (m: MB) => c578(m, dn, L, F, H, H1, Hm, A, B),
  })),
);

// ---- Conjuntos redutores Bermad (configuráveis) ---------------------------------------------------
export const BERMAD_DN = [50, 65, 80, 100, 150, 200];
export const ARRANJOS: Arranjo[] = [
  "Ramal",
  "Horizontal",
  "Vertical",
  "Ascendente",
  "Descendente",
];
export const ARRANJO_LABEL: Record<Arranjo, string> = {
  Ramal: "Só o ramal (gaveta + filtro + redutora + gaveta)",
  Horizontal: "Estação horizontal",
  Vertical: "Estação vertical",
  Ascendente: "Independente ascendente (prumada da zona)",
  Descendente: "Independente descendente (prumada da zona)",
};
export const CONJ_HIDRAULICO: Conjunto[] = ["720", "72S-H", "72S-2B-H"];
export const CONJ_SOLENOIDE: Conjunto[] = ["720-55", "720 + 720-55"];
export const CONJ_LABEL: Record<Conjunto, string> = {
  "720": "720 (redutora pilotada)",
  "72S-H": "72S-H (720 + Watchdog em série)",
  "72S-2B-H": "72S-2B-H (720 + Watchdog + by-pass de baixa vazão)",
  "720-55": "720-55 (com solenoide)",
  "720 + 720-55": "720 + 720-55 em série (composição; consultar a Bermad)",
};
const SIM_NAO = ["Sim", "Não"];

export interface OpcoesConjunto {
  arranjo: Arranjo;
  conj: Conjunto;
  dn: number;
  filtro: boolean;
  ramais: 1 | 2;
  lp42: boolean;
  padrao: boolean;
  hidrometros: number;
}

/** Lê as opções do conjunto nos parâmetros do ponto. */
export function opcoesConjunto(p: Params, solenoide: boolean): OpcoesConjunto {
  const s = (k: string) => String(p[k] ?? "");
  const arranjo = (ARRANJOS.find(
    (a) => ARRANJO_LABEL[a] === s(HIDR_PARAM.arranjo),
  ) ?? "Ascendente") as Arranjo;
  const lista = solenoide ? CONJ_SOLENOIDE : CONJ_HIDRAULICO;
  const conj =
    lista.find((c) => CONJ_LABEL[c] === s(HIDR_PARAM.conjunto)) ?? lista[0];
  const dn = BERMAD_DN.find((d) => `DN ${d}` === s(HIDR_PARAM.dn)) ?? 65;
  return {
    arranjo,
    conj,
    dn,
    filtro: s(HIDR_PARAM.filtro) !== "Não",
    ramais: s(HIDR_PARAM.ramais) === "1" ? 1 : 2,
    lp42: s(HIDR_PARAM.lp42) === "Sim",
    padrao: !s(HIDR_PARAM.montagem).startsWith("Opcional"),
    hidrometros: Math.max(
      0,
      Math.min(12, Math.round(Number(p[HIDR_PARAM.hidrometros] ?? 4) || 0)),
    ),
  };
}

function conjuntoBermad(solenoide: boolean): HidrFamily {
  const lista = solenoide ? CONJ_SOLENOIDE : CONJ_HIDRAULICO;
  const params: ComponentParam[] = [
    sel(
      HIDR_PARAM.arranjo,
      ARRANJOS.map((a) => ARRANJO_LABEL[a]),
      ARRANJO_LABEL.Ascendente,
    ),
    sel(
      HIDR_PARAM.conjunto,
      lista.map((c) => CONJ_LABEL[c]),
    ),
    sel(
      HIDR_PARAM.dn,
      BERMAD_DN.map((d) => `DN ${d}`),
      "DN 65",
    ),
    sel(HIDR_PARAM.filtro, SIM_NAO),
    sel(HIDR_PARAM.ramais, ["2", "1"]),
    sel(HIDR_PARAM.lp42, ["Não", "Sim"]),
    sel(HIDR_PARAM.montagem, [
      "Padrão (fluxo da direita para a esquerda)",
      "Opcional (fluxo da esquerda para a direita)",
    ]),
    { name: HIDR_PARAM.hidrometros, default: 4 },
    { name: "Pressão de entrada", unit: "mca", default: 60 },
    { name: "Pressão de saída", unit: "mca", default: 30 },
    { name: "Vazão", unit: "m³/h", default: 10 },
  ];
  if (solenoide)
    params.push(
      { name: "Potência", unit: "W", default: 8 },
      { name: "Tensão", unit: "V", default: 220 },
      { name: "Circuito", default: "" },
    );
  return {
    id: solenoide
      ? "conjunto-redutor-bermad-solenoide"
      : "conjunto-redutor-bermad",
    label: solenoide
      ? "Conjunto redutor Bermad com solenoide (720-55)"
      : "Conjunto redutor Bermad (720 / 72S)",
    group: G,
    mounting: "parede",
    ifcType: "IFCVALVE",
    predefinedType: "PRESSUREREDUCING",
    tagPrefix: "CRP",
    ...AF,
    brand: "Bermad",
    params,
    shapeKeys: Object.values(HIDR_PARAM).filter(
      (k) => k !== HIDR_PARAM.modelo && k !== HIDR_PARAM.acabamento,
    ),
    build: (m, p) => estacao(m, opcoesConjunto(p, solenoide)),
  };
}
export const isConjuntoRedutor = (id: string) =>
  id === "conjunto-redutor-bermad" ||
  id === "conjunto-redutor-bermad-solenoide";
export { temSolenoide };

// ---- Ralos e caixas sifonadas Tigre (grelha no piso acabado, y = 0) -------------------------------
const INX: [number, number, number] = [206, 210, 216];
const CRM: [number, number, number] = [222, 226, 232];
const CINZA: [number, number, number] = [120, 124, 130];
// Linha Tigre de caixas sifonadas e ralos (site Tigre, 2026): o corpo, o fechamento (grelha ou tampa
// cega, com o porta-grelha do mesmo formato) e o prolongamento de 200 mm são escolhidos à parte.
interface CorpoTigre {
  label: string;
  d: number;
  h: number;
  out: number;
  ins: number;
  gira?: boolean;
  seca?: boolean;
  conico?: boolean;
  /** Aceita prolongamento (caixas sifonadas DN 100, 150 e 250). */
  prolonga?: boolean;
}
const CORPOS_TIGRE: CorpoTigre[] = [
  { label: "Caixa sifonada DN 100×100×50 (3 entradas)", d: 100, h: 100, out: 50, ins: 3, prolonga: true },
  { label: "Caixa sifonada DN 100×150×50 (3 entradas)", d: 100, h: 150, out: 50, ins: 3, prolonga: true },
  { label: "Caixa sifonada DN 150×150×50 (7 entradas)", d: 150, h: 150, out: 50, ins: 7, prolonga: true },
  { label: "Caixa sifonada DN 150×150×50 Série R (7 entradas)", d: 150, h: 150, out: 50, ins: 7, prolonga: true },
  { label: "Caixa sifonada DN 150×185×75 (5 entradas)", d: 150, h: 185, out: 75, ins: 5, prolonga: true },
  { label: "Caixa sifonada DN 250×172×50 (3 entradas)", d: 250, h: 172, out: 50, ins: 3, prolonga: true },
  { label: "Caixa sifonada DN 250×230×75 (3 entradas)", d: 250, h: 230, out: 75, ins: 3, prolonga: true },
  { label: "Caixa sifonada Girafácil DN 100×140×50 (5 entradas)", d: 100, h: 140, out: 50, ins: 5, gira: true },
  { label: "Caixa sifonada Girafácil DN 150×170×75 (5 entradas)", d: 150, h: 170, out: 75, ins: 5, gira: true },
  { label: "Caixa seca DN 100×100×40", d: 100, h: 100, out: 40, ins: 0, seca: true },
  { label: "Caixa seca DN 100×100×50/40", d: 100, h: 100, out: 50, ins: 0, seca: true },
  { label: "Ralo quadrado 100×53×40", d: 100, h: 53, out: 40, ins: 0 },
  { label: "Ralo cilíndrico 100×40", d: 100, h: 70, out: 40, ins: 0 },
  { label: "Ralo com saída articulada 100×40", d: 100, h: 70, out: 40, ins: 0 },
  { label: "Ralo cônico 100×40", d: 100, h: 70, out: 40, ins: 0, conico: true },
];
const TITANIO: [number, number, number] = [148, 150, 156];
const AREIA: [number, number, number] = [214, 200, 170];
interface Fechamento {
  label: string;
  cor: [number, number, number];
  quadrada: boolean;
  tampa?: boolean;
  abreFecha?: boolean;
  ecologica?: boolean;
  semGrelha?: boolean;
}
const FECHAMENTOS: Fechamento[] = [
  { label: "Grelha quadrada branca", cor: PV, quadrada: true },
  { label: "Grelha quadrada cromada", cor: CRM, quadrada: true },
  { label: "Grelha quadrada inox", cor: INX, quadrada: true },
  { label: "Grelha ecológica quadrada branca", cor: PV, quadrada: true, ecologica: true },
  { label: "Grelha redonda branca", cor: PV, quadrada: false },
  { label: "Grelha redonda cromada", cor: CRM, quadrada: false },
  { label: "Grelha redonda inox", cor: INX, quadrada: false },
  { label: "Grelha redonda areia", cor: AREIA, quadrada: false },
  { label: "Grelha abre e fecha quadrada branca", cor: PV, quadrada: true, abreFecha: true },
  { label: "Grelha abre e fecha quadrada cromada", cor: CRM, quadrada: true, abreFecha: true },
  { label: "Grelha abre e fecha quadrada titânio", cor: TITANIO, quadrada: true, abreFecha: true },
  { label: "Grelha abre e fecha redonda branca", cor: PV, quadrada: false, abreFecha: true },
  { label: "Grelha abre e fecha redonda cromada", cor: CRM, quadrada: false, abreFecha: true },
  { label: "Grelha abre e fecha redonda titânio", cor: TITANIO, quadrada: false, abreFecha: true },
  { label: "Tampa cega quadrada branca", cor: PV, quadrada: true, tampa: true },
  { label: "Tampa cega redonda branca", cor: PV, quadrada: false, tampa: true },
  { label: "Sem grelha (só o corpo)", cor: PV, quadrada: false, semGrelha: true },
];
export const TIGRE_PARAM = { fechamento: "Grelha / tampa", portaGrelha: "Porta-grelha", prolongamento: "Prolongamento" } as const;
const PORTA_GRELHA = ["Do formato da grelha", "Quadrado"];
const PROLONGAMENTO = ["Sem", "200 mm"];
/** Modelos das versões anteriores (corpo e grelha juntos) → corpo + fechamento. */
const TIGRE_ANTIGOS: Record<string, [string, string]> = {
  "Caixa sifonada 100×100×50 (grelha quadrada branca)": [CORPOS_TIGRE[0].label, "Grelha quadrada branca"],
  "Caixa sifonada Girafácil 100×140×50 (giratória, 5 entradas)": [CORPOS_TIGRE[7].label, "Grelha redonda branca"],
  "Caixa sifonada 100×150×50 (grelha redonda inox)": [CORPOS_TIGRE[1].label, "Grelha redonda inox"],
  "Caixa sifonada 150×150×50 (grelha quadrada inox)": [CORPOS_TIGRE[2].label, "Grelha quadrada inox"],
  "Caixa sifonada 150×185×75": [CORPOS_TIGRE[4].label, "Grelha quadrada branca"],
  "Caixa sifonada DN 250×230×75 com tampa cega": [CORPOS_TIGRE[6].label, "Tampa cega redonda branca"],
  "Caixa seca 100×100×40": [CORPOS_TIGRE[9].label, "Grelha quadrada branca"],
  "Ralo quadrado 100×53×40 (sifonado)": [CORPOS_TIGRE[11].label, "Grelha quadrada inox"],
  "Ralo cilíndrico 100×40 (saída articulada)": [CORPOS_TIGRE[13].label, "Grelha redonda cromada"],
};
/** Parâmetros de um ponto salvo numa versão anterior, no formato atual (corpo + grelha separados). */
export function migrarParamsHidr(componentId: string, params: Params): Params {
  if (componentId !== "caixa-sifonada-tigre") return params;
  const old = TIGRE_ANTIGOS[String(params[HIDR_PARAM.modelo] ?? "")];
  return old ? { ...params, [HIDR_PARAM.modelo]: old[0], [TIGRE_PARAM.fechamento]: params[TIGRE_PARAM.fechamento] ?? old[1] } : params;
}
const ralosTigre: HidrFamily = {
  id: "caixa-sifonada-tigre",
  label: "Caixa sifonada / ralo Tigre",
  group: G,
  mounting: "piso",
  ifcType: "IFCWASTETERMINAL",
  predefinedType: "FLOORTRAP",
  tagPrefix: "CS",
  ...ESG,
  brand: "Tigre",
  face: 0,
  params: [
    sel(HIDR_PARAM.modelo, CORPOS_TIGRE.map((c) => c.label)),
    sel(TIGRE_PARAM.fechamento, FECHAMENTOS.map((f) => f.label)),
    sel(TIGRE_PARAM.portaGrelha, PORTA_GRELHA),
    sel(TIGRE_PARAM.prolongamento, PROLONGAMENTO),
  ],
  shapeKeys: [HIDR_PARAM.modelo, TIGRE_PARAM.fechamento, TIGRE_PARAM.portaGrelha, TIGRE_PARAM.prolongamento],
  build: (m, p0) => {
    const p = migrarParamsHidr("caixa-sifonada-tigre", p0);
    const c = CORPOS_TIGRE.find((x) => x.label === String(p[HIDR_PARAM.modelo])) ?? CORPOS_TIGRE[0];
    // DN 250: só tampa cega redonda (porta-tampa); grelhas existem em DN 100 e 150.
    let f = FECHAMENTOS.find((x) => x.label === String(p[TIGRE_PARAM.fechamento])) ?? FECHAMENTOS[0];
    if (c.d >= 250 && !f.tampa && !f.semGrelha) f = FECHAMENTOS.find((x) => x.label === "Tampa cega redonda branca")!;
    const sq = f.quadrada || String(p[TIGRE_PARAM.portaGrelha]) === "Quadrado";
    caixaSifonada(m, {
      d: c.d,
      h: c.h,
      out: c.out,
      ins: c.ins,
      gira: c.gira,
      seca: c.seca,
      conico: c.conico,
      sq,
      grelha: f.cor,
      tampa: f.tampa,
      grelhaRedonda: !f.quadrada,
      abreFecha: f.abreFecha,
      ecologica: f.ecologica,
      semGrelha: f.semGrelha,
      prolong: c.prolonga && String(p[TIGRE_PARAM.prolongamento]) === "200 mm" ? 200 : 0,
    });
  },
};
// Ralo linear: comprimentos do catálogo (50/70/90 cm); largura (70) e saída (DN 50) estimadas.
const raloLinearTigre = porModelo(
  {
    id: "ralo-linear-tigre",
    label: "Ralo linear Tigre",
    group: G,
    mounting: "piso",
    ifcType: "IFCWASTETERMINAL",
    predefinedType: "GULLYTRAP",
    tagPrefix: "RL",
    ...ESG,
    brand: "Tigre",
    face: 0,
  },
  [
    ...[500, 700, 900].flatMap((L) =>
      (
        [
          ["branco", PV],
          ["cinza", CINZA],
          ["inox", INX],
          ["cromado", CRM],
        ] as [string, [number, number, number]][]
      ).map(([cor, c]) => ({
        label: `Linear Flat ${L / 10} cm — ${cor}`,
        build: (m: MB) => raloLinear(m, L, 70, c),
      })),
    ),
    ...[500, 700, 900].map((L) => ({
      label: `Linear Invisível ${L / 10} cm (porcelanato)`,
      build: (m: MB) => raloLinear(m, L, 70, INX, true),
    })),
  ],
);

// ---- Peças sanitárias com pontos ---------------------------------------------------------------------
const PREDEF: Record<string, [string, string]> = {
  "bacia-caixa-acoplada": ["TOILETPAN", "BS"],
  "bacia-valvula-descarga": ["TOILETPAN", "BS"],
  "lavatorio-suspenso": ["WASHHANDBASIN", "LV"],
  "pia-cozinha-bancada": ["SINK", "PI"],
  "tanque-coluna": ["SINK", "TQ"],
  "chuveiro-registros": ["SHOWER", "CH"],
  "maquina-lavar-roupa": ["NOTDEFINED", "MLR"],
  "maquina-lavar-louca": ["NOTDEFINED", "MLL"],
  "ducha-higienica": ["SHOWER", "DH"],
  mictorio: ["URINAL", "MC"],
};
const pecas: HidrFamily[] = PECAS_3D.map((pc) => ({
  ...porModelo(
    {
      id: `peca-${pc.id}`,
      label: `${pc.label} (com pontos)`,
      group: G,
      mounting: "parede",
      ifcType: "IFCSANITARYTERMINAL",
      predefinedType: PREDEF[pc.id][0],
      tagPrefix: PREDEF[pc.id][1],
      ...AF,
      face: 0,
    },
    [{ label: pc.name, build: pc.build }],
  ),
  pontos: pontosPeca(pc),
}));

const SIMBOLO: Record<string, string> = {
  "registro-gaveta-deca": "registro-gaveta",
  "registro-pressao-deca": "registro-gaveta",
  "valvula-esfera-tupy": "registro-gaveta",
  "caixa-sifonada-tigre": "ralo-sifonado",
  "peca-bacia-caixa-acoplada": "bacia-sanitaria",
  "peca-bacia-valvula-descarga": "bacia-sanitaria",
  "peca-lavatorio-suspenso": "lavatorio",
  "peca-pia-cozinha-bancada": "pia-cozinha",
  "peca-chuveiro-registros": "chuveiro",
};
for (const f of valvulasBronze)
  if (f.id !== "redutora-bronze") SIMBOLO[f.id] = "registro-gaveta";

// ---- Só os pontos (menu "Pontos"): AF, AQ (se aplicável) e esgoto, sem a peça --------------------------
export const PARAM_AQ = "Água quente";
const PONTOS_NOME: Record<string, string> = {
  "bacia-caixa-acoplada": "da bacia com caixa acoplada",
  "bacia-valvula-descarga": "da bacia com válvula de descarga",
  "lavatorio-suspenso": "do lavatório",
  "pia-cozinha-bancada": "da pia de cozinha",
  "tanque-coluna": "do tanque",
  "chuveiro-registros": "do chuveiro",
  "maquina-lavar-roupa": "da máquina de lavar roupa",
  "maquina-lavar-louca": "da máquina de lavar louça",
  "ducha-higienica": "da ducha higiênica",
  mictorio: "do mictório",
};
/** Peças que podem ter água quente (as demais: só água fria e esgoto). */
const COM_AQ = new Set(["lavatorio-suspenso", "pia-cozinha-bancada", "tanque-coluna", "chuveiro-registros", "maquina-lavar-louca", "ducha-higienica"]);
const soPontos: HidrFamily[] = PECAS_3D.map((pc) => {
  const base = pontosPeca(pc);
  const temAQ = COM_AQ.has(pc.id);
  const lista = (p: Params) => pontosComAQ(base, temAQ && String(p[PARAM_AQ] ?? "") === "Sim");
  const def: Params = temAQ ? { [PARAM_AQ]: base.some((q) => q.tipo === "AQ") ? "Sim" : "Não" } : {};
  return {
    id: `pontos-${pc.id}`,
    label: `Pontos ${PONTOS_NOME[pc.id]}`,
    group: G,
    mounting: "parede",
    ifcType: "IFCPIPEFITTING",
    predefinedType: "CONNECTOR",
    tagPrefix: PREDEF[pc.id][1],
    ...AF,
    face: 0,
    params: temAQ ? [sel(PARAM_AQ, ["Sim", "Não"], String(def[PARAM_AQ]))] : [],
    shapeKeys: temAQ ? [PARAM_AQ] : [],
    build: (m, p) => desenharPontos(m, lista(p)),
    pontos: lista(def),
    pontosDe: (p) => lista({ ...def, ...p }),
    frameParams: temAQ ? { [PARAM_AQ]: "Sim" } : undefined,
  };
});

/** Pontos de uma família "só pontos" conforme os parâmetros do ponto locado (null nas demais). */
export function pontosAtivos(componentId: string, params?: Params): PontoPeca[] | null {
  const f = HIDR_BY_ID[componentId];
  return f?.pontosDe ? f.pontosDe(params ?? {}) : null;
}

export const HIDR_FAMILIES: HidrFamily[] = [
  registroGaveta,
  registroPressao,
  esferaTupy,
  ...valvulasBronze,
  caleffiDireta,
  caleffi576,
  caleffi578,
  conjuntoBermad(false),
  conjuntoBermad(true),
  ralosTigre,
  raloLinearTigre,
  ...pecas,
  ...soPontos,
  ...BOMBA_FAMILIES,
];
for (const f of HIDR_FAMILIES) f.symbolOf ??= SIMBOLO[f.id];
export const HIDR_BY_ID: Record<string, HidrFamily> = Object.fromEntries(
  HIDR_FAMILIES.map((f) => [f.id, f]),
);
export const isHidr = (componentId: string) => componentId in HIDR_BY_ID;

// ---- Malha e tamanho ----------------------------------------------------------------------------------
interface Built {
  mesh: ComponentMesh;
  /** mm: largura (x), profundidade (z), altura (y). */
  size: [number, number, number];
  /** Centro da caixa do ponto no desenho original (mm). */
  center: [number, number, number];
}

const defaults = (f: HidrFamily): Params =>
  Object.fromEntries(f.params.map((x) => [x.name, x.default]));
const cacheKey = (f: HidrFamily, p: Params | undefined) => {
  const all = { ...defaults(f), ...(p ?? {}) };
  return `${f.id}|${f.shapeKeys.map((k) => String(all[k] ?? "")).join("|")}`;
};

const cache = new Map<string, Built>();

function build(f: HidrFamily, p: Params | undefined): Built {
  const key = cacheKey(f, p);
  const hit = cache.get(key);
  if (hit) return hit;
  const b = new HBuilder();
  f.build(b, { ...defaults(f), ...(p ?? {}) });
  const mesh = b.build();
  const pos = mesh.positions;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[i + k]);
      hi[k] = Math.max(hi[k], pos[i + k]);
    }
  if (!pos.length) for (let k = 0; k < 3; k++) ((lo[k] = -50), (hi[k] = 50));
  // Caixa fixa (só pontos): a do desenho completo, para os pontos não andarem ao mudar um parâmetro.
  if (f.frameParams) {
    const full = new HBuilder();
    f.build(full, { ...defaults(f), ...f.frameParams });
    const fp = full.build().positions;
    for (let i = 0; i < fp.length; i += 3)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], fp[i + k]);
        hi[k] = Math.max(hi[k], fp[i + k]);
      }
  }
  // A face de montagem limita a caixa do ponto (parede: z; piso: y); o resto do desenho fica atrás.
  if (f.face !== undefined && f.mounting === "parede") lo[2] = f.face;
  if (f.face !== undefined && f.mounting === "piso") lo[1] = f.face;
  const center: [number, number, number] = [
    (lo[0] + hi[0]) / 2,
    (lo[1] + hi[1]) / 2,
    (lo[2] + hi[2]) / 2,
  ];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) pos[i + k] -= center[k];
  const size: [number, number, number] = [
    Math.max(hi[0] - lo[0], 1),
    Math.max(hi[2] - lo[2], 1),
    Math.max(hi[1] - lo[1], 1),
  ];
  const out = { mesh, size, center };
  cache.set(key, out);
  return out;
}

/** Tamanho do ponto (mm: largura, profundidade, altura), ou null se não é peça do catálogo hidráulico. */
export function hidrSize(
  componentId: string,
  params?: Params,
): [number, number, number] | null {
  const f = HIDR_BY_ID[componentId];
  return f ? build(f, params).size : null;
}

/** Malha centrada na caixa do ponto (mm; X largura, Y altura, Z para fora). */
export function cachedHidrMesh(
  componentId: string,
  params?: Params,
): ComponentMesh | undefined {
  const f = HIDR_BY_ID[componentId];
  return f ? build(f, params).mesh : undefined;
}

/** Pontos de ligação da peça no referencial do ponto (mm, relativos ao centro da caixa). */
export function hidrPontos(componentId: string): PontoPeca[] {
  const f = HIDR_BY_ID[componentId];
  if (!f?.pontos) return [];
  const c = build(f, undefined).center;
  return f.pontos.map((x) => ({
    ...x,
    pos: [x.pos[0] - c[0], x.pos[1] - c[1], x.pos[2] - c[2]],
  }));
}

export function hidrDefs(): ComponentDef[] {
  return HIDR_FAMILIES.map((f) => {
    const b = build(f, undefined);
    // Altura padrão: a do catálogo ou, se não houver, a que deixa o desenho no piso (peças sanitárias:
    // o piso do desenho, y = 0; conjuntos: a parte mais baixa).
    const h =
      f.defaultHeight ??
      (f.mounting === "piso"
        ? (f.face ?? 0)
        : Math.round(f.pontos ? b.center[1] : b.size[2] / 2));
    return {
      id: f.id,
      group: f.group,
      label: f.label,
      discipline: f.discipline ?? "hidraulica",
      ifcType: f.ifcType,
      predefinedType: f.predefinedType,
      mounting: f.mounting,
      defaultHeight: h,
      size: b.size,
      shape: "caixa",
      system: f.system,
      systemType: f.systemType,
      tagPrefix: f.tagPrefix,
      params: f.params,
      brand: f.brand,
      symbolOf: f.symbolOf,
      linked: f.vinculos,
    } satisfies ComponentDef;
  });
}
