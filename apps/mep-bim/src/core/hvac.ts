// Equipamentos de climatização: evaporadoras, condensadoras (split e VRF), chillers e torres.
//
// As medidas externas (A × L × P) vêm dos catálogos públicos dos fabricantes (Daikin VRV 2026,
// Daikin chillers TZ-D e VZ, Carrier 30RB, 30RBM/P e 30XW, Midea V8). Onde não há catálogo à mão,
// o modelo é marcado como referência genérica. O modelo 3D é representativo: só a caixa externa
// segue o catálogo (bocais, grelhas e ventiladores são indicativos).
import type { ComponentDef, ComponentParam, Mounting } from "./library";

export type HvacKind =
  | "hiwall"
  | "cassete4"
  | "cassete2"
  | "cassete1"
  | "dutado"
  | "teto4"
  | "teto"
  | "piso"
  | "pisoDuto"
  | "condSplit"
  | "condVrf"
  | "chillerAr"
  | "chillerAgua"
  | "torre"
  | "refnetColetor";

export interface HvacModel {
  /** Texto da opção no app (único na família). */
  label: string;
  /** Altura, largura (frente) e profundidade, mm. */
  a: number;
  l: number;
  p: number;
  /** Painel de acabamento dos cassetes (largura, profundidade, espessura), mm. */
  panel?: [number, number, number];
  /** Variante de forma: piso embutido (sem gabinete), condensadora de descarga frontal. */
  variant?: "embutido" | "frontal";
}

export interface HvacFamily {
  id: string;
  kind: HvacKind;
  label: string;
  mounting: Mounting;
  ifcType: string;
  predefinedType: string;
  tagPrefix: string;
  defaultHeight: number;
  models: HvacModel[];
  /** Parâmetros além do modelo. */
  extra: ComponentParam[];
}

export const HVAC_PARAM = { modelo: "Modelo" } as const;

const m = (
  label: string,
  a: number,
  l: number,
  p: number,
  more: Partial<HvacModel> = {},
): HvacModel => ({ label, a, l, p, ...more });
const dims = (a: number, l: number, p: number) => `${a}×${l}×${p}`;

/** Opção do catálogo: "Fabricante Série (faixa) · A×L×P". */
const opt = (
  name: string,
  a: number,
  l: number,
  p: number,
  more: Partial<HvacModel> = {},
) => m(`${name} · ${dims(a, l, p)}`, a, l, p, more);

const btu = (v: number): ComponentParam => ({
  name: "Capacidade",
  unit: "BTU/h",
  default: v,
});
const kw = (v: number): ComponentParam => ({
  name: "Capacidade",
  unit: "kW",
  default: v,
});
const elec = (va: number, v = 220): ComponentParam[] => [
  { name: "Potência", unit: "VA", default: va },
  { name: "Tensão", unit: "V", default: v },
  { name: "Circuito", default: "" },
];

// Painéis Daikin (L × P × espessura).
const P950: [number, number, number] = [950, 950, 50];
const P620: [number, number, number] = [620, 620, 46];

export const HVAC_FAMILIES: HvacFamily[] = [
  {
    id: "evaporadora-hiwall",
    kind: "hiwall",
    label: "Evaporadora hi-wall",
    mounting: "parede",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 2200,
    models: [
      opt("Daikin FXAQ20–63ARVM (7.500–24.200 BTU/h)", 298, 929, 258),
      opt("Daikin FXAQ20–40BVM (7.500–15.400 BTU/h)", 295, 858, 245),
      opt("Daikin FXAQ50–63BVM (19.100–24.200 BTU/h)", 295, 1120, 245),
      opt("Daikin FXAQ71–100BVM (27.300–38.200 BTU/h)", 325, 1260, 260),
      opt("Genérica split 9.000–12.000 BTU/h", 300, 900, 220),
      opt("Genérica split 18.000–24.000 BTU/h", 330, 1100, 250),
    ],
    extra: [btu(12000), ...elec(100)],
  },
  {
    id: "evaporadora-cassete",
    kind: "cassete4",
    label: "Evaporadora cassete 4 vias",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin Round Flow FXFQ25–100 (9.600–38.200 BTU/h)", 256, 840, 840, {
        panel: P950,
      }),
      opt(
        "Daikin Round Flow FXFQ125–140 (47.800–54.600 BTU/h)",
        298,
        840,
        840,
        { panel: P950 },
      ),
      opt("Daikin compacto FXZQ20–50 (7.500–19.100 BTU/h)", 260, 575, 575, {
        panel: P620,
      }),
    ],
    extra: [btu(24000), ...elec(100)],
  },
  {
    id: "evaporadora-cassete-2vias",
    kind: "cassete2",
    label: "Evaporadora cassete 2 vias",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin FXCQ20–40 (7.500–15.400 BTU/h)", 305, 775, 620, {
        panel: [1070, 700, 55],
      }),
      opt("Daikin FXCQ50–63 (19.100–24.200 BTU/h)", 305, 990, 620, {
        panel: [1285, 700, 55],
      }),
      opt("Daikin FXCQ80–125 (30.700–47.800 BTU/h)", 305, 1445, 620, {
        panel: [1740, 700, 55],
      }),
    ],
    extra: [btu(18000), ...elec(100)],
  },
  {
    id: "evaporadora-cassete-1via",
    kind: "cassete1",
    label: "Evaporadora cassete 1 via",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin FXEQ20–40 (7.500–15.400 BTU/h)", 200, 840, 470, {
        panel: [950, 550, 80],
      }),
      opt("Daikin FXEQ50–63 (19.100–24.200 BTU/h)", 200, 1240, 470, {
        panel: [1350, 550, 80],
      }),
      opt("Daikin FXKQ32–63 (12.300–24.200 BTU/h)", 145, 1210, 523, {
        panel: [1390, 595, 41],
      }),
    ],
    extra: [btu(12000), ...elec(100)],
  },
  {
    id: "evaporadora-dutada",
    kind: "dutado",
    label: "Evaporadora dutada (built-in)",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin Duto FXSQ20–32 (7.500–12.300 BTU/h)", 245, 550, 800),
      opt("Daikin Duto FXSQ40 (15.400 BTU/h)", 245, 700, 800),
      opt("Daikin Duto FXSQ50–63 (19.100–24.200 BTU/h)", 245, 1000, 800),
      opt("Daikin Duto FXSQ80–125 (30.700–47.800 BTU/h)", 245, 1400, 800),
      opt("Daikin Duto FXSQ140 (54.600 BTU/h)", 245, 1550, 800),
      opt("Daikin Duto Slim FXDQ20–32 (7.500–12.300 BTU/h)", 200, 700, 620),
      opt("Daikin Duto Slim FXDQ40–50 (15.400–19.100 BTU/h)", 200, 900, 620),
      opt("Daikin Duto Slim FXDQ63 (24.200 BTU/h)", 200, 1100, 620),
      opt(
        "Daikin Duto Slim Sensing FXDSQ20–32 (7.500–12.300 BTU/h)",
        200,
        700,
        450,
      ),
      opt(
        "Daikin Duto Slim Sensing FXDSQ40–50 (15.400–19.100 BTU/h)",
        200,
        900,
        450,
      ),
      opt("Daikin Duto Slim Sensing FXDSQ63 (24.200 BTU/h)", 200, 1100, 450),
      opt(
        "Daikin Duto alta pressão FXMQ200–250 (76.400–95.500 BTU/h)",
        470,
        1490,
        1100,
      ),
      opt("Daikin Clean FXBQ40–50 (15.400–19.100 BTU/h)", 492, 1788, 1000),
      opt("Daikin Clean FXBQ63 (24.200 BTU/h)", 492, 1788, 1300),
    ],
    extra: [btu(24000), ...elec(150)],
  },
  {
    id: "evaporadora-teto-4vias",
    kind: "teto4",
    label: "Evaporadora teto aparente 4 vias",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [opt("Daikin FXUQ71–100 (27.300–38.200 BTU/h)", 198, 950, 950)],
    extra: [btu(36000), ...elec(150)],
  },
  {
    id: "evaporadora-piso-teto",
    kind: "teto",
    label: "Evaporadora piso-teto / teto aparente",
    mounting: "teto",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin Teto FXHQ32 (12.300 BTU/h)", 195, 960, 680),
      opt("Daikin Teto FXHQ63 (24.200 BTU/h)", 195, 1160, 680),
      opt("Daikin Teto FXHQ100 (38.200 BTU/h)", 195, 1400, 680),
      opt("Daikin Teto FXHQ125–140 (48.000–52.900 BTU/h)", 235, 1590, 690),
    ],
    extra: [btu(24000), ...elec(150)],
  },
  {
    id: "evaporadora-piso",
    kind: "piso",
    label: "Evaporadora de piso (aparente / embutida)",
    mounting: "piso",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin Piso aparente FXLQ20–25 (7.500–9.600 BTU/h)", 600, 1000, 222),
      opt(
        "Daikin Piso aparente FXLQ32–40 (12.300–15.400 BTU/h)",
        600,
        1140,
        222,
      ),
      opt(
        "Daikin Piso aparente FXLQ50–63 (19.100–24.200 BTU/h)",
        600,
        1420,
        222,
      ),
      opt("Daikin Piso embutido FXNQ20–25 (7.500–9.600 BTU/h)", 610, 930, 220, {
        variant: "embutido",
      }),
      opt(
        "Daikin Piso embutido FXNQ32–40 (12.300–15.400 BTU/h)",
        610,
        1070,
        220,
        { variant: "embutido" },
      ),
      opt(
        "Daikin Piso embutido FXNQ50–63 (19.100–24.200 BTU/h)",
        610,
        1350,
        220,
        { variant: "embutido" },
      ),
    ],
    extra: [btu(12000), ...elec(100)],
  },
  {
    id: "evaporadora-piso-duto",
    kind: "pisoDuto",
    label: "Evaporadora piso duto (vertical)",
    mounting: "piso",
    ifcType: "IFCUNITARYEQUIPMENT",
    predefinedType: "SPLITSYSTEM",
    tagPrefix: "EV",
    defaultHeight: 0,
    models: [
      opt("Daikin FXVQ125 (47.800 BTU/h)", 1670, 750, 510),
      opt("Daikin FXVQ200 (76.400 BTU/h)", 1670, 950, 510),
      opt("Daikin FXVQ250 (95.500 BTU/h)", 1670, 1170, 510),
      opt("Daikin FXVQ400 (154.000 BTU/h)", 1900, 1170, 720),
      opt("Daikin FXVQ500 (191.000 BTU/h)", 1900, 1470, 720),
    ],
    extra: [btu(76400), ...elec(1500)],
  },
  {
    id: "condensadora",
    kind: "condSplit",
    label: "Condensadora split",
    mounting: "piso",
    ifcType: "IFCCONDENSER",
    predefinedType: "AIRCOOLED",
    tagPrefix: "CD",
    defaultHeight: 0,
    models: [
      opt("Genérica 9.000–12.000 BTU/h", 550, 780, 290),
      opt("Genérica 18.000–24.000 BTU/h", 700, 890, 340),
      opt("Genérica 30.000–36.000 BTU/h", 840, 950, 370),
    ],
    extra: [btu(12000), ...elec(1500)],
  },
  {
    id: "condensadora-vrf",
    kind: "condVrf",
    label: "Condensadora VRF (módulo)",
    mounting: "piso",
    ifcType: "IFCCONDENSER",
    predefinedType: "AIRCOOLED",
    tagPrefix: "CD",
    defaultHeight: 0,
    models: [
      opt("Daikin VRV RXYQ 8–12 HP", 1660, 930, 765),
      opt("Daikin VRV RXYQ 14–20 HP", 1660, 1240, 765),
      opt("Daikin VRV RXYQ módulo 1.750 (combinações)", 1660, 1750, 765),
      opt("Daikin VRV FIT (menor)", 990, 940, 320, { variant: "frontal" }),
      opt("Daikin VRV FIT (médio)", 1430, 940, 320, { variant: "frontal" }),
      opt("Daikin VRV FIT (maior)", 1615, 940, 460, { variant: "frontal" }),
      opt("Daikin Mini VRV", 870, 1100, 460, { variant: "frontal" }),
      opt("Midea V8 8–18 HP", 1760, 940, 825),
      opt("Midea V8 20–24 HP", 1760, 1340, 825),
      opt("Midea V8 26–32 HP", 1760, 1880, 825),
    ],
    extra: [
      { name: "Capacidade", unit: "HP", default: 10 },
      ...elec(12000, 380),
    ],
  },
  {
    id: "chiller-ar",
    kind: "chillerAr",
    label: "Chiller condensação a ar",
    mounting: "piso",
    ifcType: "IFCCHILLER",
    predefinedType: "AIRCOOLED",
    tagPrefix: "CH",
    defaultHeight: 0,
    models: [
      opt("Carrier 30RB R32 040–080 (42–80 kW)", 1330, 2109, 1090),
      opt("Carrier 30RB R32 090–160 (90–160 kW)", 1330, 2275, 2125),
      opt("Carrier 30RBM/P 160–300", 2297, 2410, 2253),
      opt("Carrier 30RBM/P 330–430", 2297, 3604, 2253),
      opt("Carrier 30RBM/P 470–520", 2297, 4797, 2253),
      opt("Daikin EWAD TZ-D (235–302 kW)", 2553, 2528, 2238),
      opt("Daikin EWAD TZ-D (360–450 kW)", 2553, 3608, 2238),
      opt("Daikin EWAD TZ-D (417–540 kW)", 2553, 4686, 2238),
      opt("Daikin EWAD TZ-D (576–633 kW)", 2553, 5765, 2238),
      opt("Daikin EWAD TZ-D (743–843 kW)", 2553, 6943, 2238),
    ],
    extra: [kw(160), ...elec(80000, 380)],
  },
  {
    id: "chiller-agua",
    kind: "chillerAgua",
    label: "Chiller condensação a água",
    mounting: "piso",
    ifcType: "IFCCHILLER",
    predefinedType: "WATERCOOLED",
    tagPrefix: "CH",
    defaultHeight: 0,
    models: [
      opt("Carrier 30XW 254–354", 1567, 2724, 928),
      opt("Carrier 30XW 402–602", 1692, 2741, 936),
      opt("Carrier 30XW 652–802", 1848, 3059, 1040),
      opt("Carrier 30XW 852", 1898, 2780, 1042),
      opt("Carrier 30XW 1002–1052", 1870, 4025, 1036),
      opt("Carrier 30XW 1154", 1925, 4025, 1036),
      opt("Carrier 30XW 1252–1552", 2051, 4730, 1156),
      opt("Carrier 30XW 1652–1702", 1515, 4790, 1902),
      ...(
        [
          ["EWWD450–500VZXS", 1178, 3722, 2135],
          ["EWWD600VZSS", 1178, 3722, 2123],
          ["EWWD610VZXS / 700–760VZSS / 505VZPS", 1179, 3750, 2123],
          ["EWWD710–800VZXS", 1189, 3690, 2235],
          ["EWWD890VZSS", 1233, 3690, 2292],
          ["EWWD900VZXS / C10VZSS / C11VZXS", 1303, 3822, 2487],
          ["EWWD715VZPS", 1287, 3822, 2430],
          ["EWWDC12–C16VZSS / C12VZXS", 1484, 4792, 2296],
          ["EWWDC13VZXS", 1639, 4792, 2296],
          ["EWWDC14VZXS / C12VZPS", 1579, 4508, 2302],
          ["EWWDC17VZSS / C16VZXS", 1580, 4508, 2350],
          ["EWWDC19VZSS", 1627, 4508, 2338],
          ["EWWDC21VZSS", 1753, 4750, 2498],
          ["EWWDC17VZXS / C16VZPS", 1610, 4750, 2500],
          ["EWWDC19–C21VZXS / C18VZPS", 1769, 4874, 2493],
        ] as [string, number, number, number][]
      ).map(([n, w, l, h]) => opt(`Daikin ${n}`, h, l, w)),
    ],
    extra: [kw(600), ...elec(150000, 380)],
  },
  {
    id: "torre-resfriamento",
    kind: "torre",
    label: "Torre de resfriamento (tiragem induzida)",
    mounting: "piso",
    ifcType: "IFCCOOLINGTOWER",
    predefinedType: "MECHANICALINDUCEDDRAFT",
    tagPrefix: "TR",
    defaultHeight: 0,
    models: [
      opt("Genérica ~50 m³/h", 2700, 1800, 1800),
      opt("Genérica ~100 m³/h", 3300, 2500, 2500),
      opt("Genérica ~200 m³/h", 4200, 3350, 3350),
      opt("Genérica ~300 m³/h (2 células)", 4700, 4900, 2500),
    ],
    extra: [{ name: "Vazão", unit: "m³/h", default: 100 }, ...elec(7500, 380)],
  },
  {
    id: "refnet-coletor",
    kind: "refnetColetor",
    label: "Coletor refnet (VRF)",
    mounting: "teto",
    ifcType: "IFCPIPEFITTING",
    predefinedType: "JUNCTION",
    tagPrefix: "RF",
    defaultHeight: 0,
    // Envoltória do par de coletores (gás e líquido) com o isolamento, até 8 saídas.
    models: [
      opt("Daikin KHRQ22M29H (índice < 200)", 120, 420, 170),
      opt("Daikin KHRQ22M64H (índice 200–639)", 130, 470, 180),
      opt("Daikin KHRQ22M75H (índice ≥ 640)", 150, 540, 200),
    ],
    extra: [{ name: "Saídas", default: 8 }],
  },
];

export const HVAC_BY_ID: Record<string, HvacFamily> = Object.fromEntries(
  HVAC_FAMILIES.map((f) => [f.id, f]),
);

export const isHvac = (componentId: string) => componentId in HVAC_BY_ID;

/** Modelo escolhido (o primeiro da família se o parâmetro faltar ou não existir mais). */
export function hvacModel(
  componentId: string,
  params?: Record<string, string | number>,
): HvacModel | null {
  const f = HVAC_BY_ID[componentId];
  if (!f) return null;
  const v = params ? String(params[HVAC_PARAM.modelo] ?? "") : "";
  return f.models.find((x) => x.label === v) ?? f.models[0];
}

/** Caixa do ponto (mm: largura, profundidade, altura). Cassetes: o painel, rente ao forro (o corpo fica acima). */
export function hvacSize(
  componentId: string,
  params?: Record<string, string | number>,
): [number, number, number] | null {
  const md = hvacModel(componentId, params);
  if (!md) return null;
  if (md.panel) return [md.panel[0], md.panel[1], md.panel[2]];
  return [md.l, md.p, md.a];
}

export function hvacDefs(): ComponentDef[] {
  return HVAC_FAMILIES.map((f) => {
    const params: ComponentParam[] = [
      {
        name: HVAC_PARAM.modelo,
        default: f.models[0].label,
        options: f.models.map((x) => x.label),
      },
      ...f.extra,
    ];
    return {
      id: f.id,
      group: "Climatização",
      label: f.label,
      discipline: "hvac",
      ifcType: f.ifcType,
      predefinedType: f.predefinedType,
      mounting: f.mounting,
      defaultHeight: f.defaultHeight,
      size: hvacSize(f.id)!,
      shape: "caixa",
      system: "Climatização",
      systemType: "AIRCONDITIONING",
      tagPrefix: f.tagPrefix,
      params,
    };
  });
}
