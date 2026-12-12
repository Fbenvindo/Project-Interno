// Substituição das peças hidráulicas da arquitetura (louças e metais do IFC) pelas peças
// do app com pontos AF/AQ/ES. O elemento do arquiteto não é apagado: fica oculto e ligado
// à peça nova pelo GlobalId, para que uma revisão do IFC mostre o que entrou, mudou ou saiu.
// A tabela de correspondência (tipo → família) fica nos dados do projeto, nunca no código.
import type { ComponentDef } from "../library";
import {
  newGuid,
  newPointId,
  nextTag,
  storeyAt,
  type PlacedPoint,
  type StoreyLevel,
} from "../points";
import type { ElementInfo, Vec3 } from "../types";

export type TipoPeca =
  | "bacia"
  | "bacia-valvula"
  | "lavatorio"
  | "pia"
  | "tanque"
  | "chuveiro"
  | "mlr"
  | "mll"
  | "ducha"
  | "mictorio";

export const TIPO_PECA_LABEL: Record<TipoPeca, string> = {
  bacia: "Bacia sanitária",
  "bacia-valvula": "Bacia com válvula de descarga",
  lavatorio: "Lavatório",
  pia: "Pia de cozinha",
  tanque: "Tanque",
  chuveiro: "Chuveiro",
  mlr: "Máquina de lavar roupa",
  mll: "Máquina de lavar louça",
  ducha: "Ducha higiênica",
  mictorio: "Mictório",
};

/** Família padrão do app para cada tipo (o projeto pode trocar). */
export const MAPA_PADRAO: Record<TipoPeca, string> = {
  bacia: "peca-bacia-caixa-acoplada",
  "bacia-valvula": "peca-bacia-valvula-descarga",
  lavatorio: "peca-lavatorio-suspenso",
  pia: "peca-pia-cozinha-bancada",
  tanque: "peca-tanque-coluna",
  chuveiro: "peca-chuveiro-registros",
  mlr: "peca-maquina-lavar-roupa",
  mll: "peca-maquina-lavar-louca",
  ducha: "peca-ducha-higienica",
  mictorio: "peca-mictorio",
};

/** Peça da arquitetura substituída: o que foi visto no IFC e a peça do app que a substitui. */
export interface VinculoPeca {
  /** GlobalId da peça locada no app. */
  ponto: string;
  tipo: TipoPeca;
  /** Nome do tipo/família no IFC (para a correspondência por tipo). */
  tipoIfc: string;
  /** Centro da caixa no IFC quando foi substituída (cena, m), para detectar mudanças. */
  centro: Vec3;
}

/** Estado gravado no projeto. */
export interface PecasArquitetura {
  /** Tipo → família do app (sobrepõe MAPA_PADRAO). */
  mapa: Partial<Record<TipoPeca, string>>;
  /** Nome do tipo no IFC → família do app (sobrepõe o mapa por tipo). "" = não substituir. */
  porTipoIfc: Record<string, string>;
  /** GlobalId da peça da arquitetura → vínculo. */
  vinculos: Record<string, VinculoPeca>;
}

export const PECAS_ARQ_VAZIO: PecasArquitetura = {
  mapa: {},
  porTipoIfc: {},
  vinculos: {},
};

/** Lê o que veio do arquivo, descartando o que estiver malformado. */
export function lerPecasArquitetura(v: unknown): PecasArquitetura {
  if (!v || typeof v !== "object") return PECAS_ARQ_VAZIO;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) =>
    (x && typeof x === "object"
      ? Object.fromEntries(
          Object.entries(x).filter(([, s]) => typeof s === "string"),
        )
      : {}) as Record<string, string>;
  const mapa = Object.fromEntries(
    Object.entries(str(o.mapa)).filter(([k]) => k in MAPA_PADRAO),
  ) as PecasArquitetura["mapa"];
  const vinculos: Record<string, VinculoPeca> = {};
  if (o.vinculos && typeof o.vinculos === "object")
    for (const [g, x] of Object.entries(
      o.vinculos as Record<string, unknown>,
    )) {
      const l = x as Partial<VinculoPeca> | null;
      if (
        l &&
        typeof l.ponto === "string" &&
        typeof l.tipo === "string" &&
        l.tipo in MAPA_PADRAO &&
        Array.isArray(l.centro) &&
        l.centro.length === 3 &&
        l.centro.every((n) => typeof n === "number")
      )
        vinculos[g] = {
          ponto: l.ponto,
          tipo: l.tipo,
          tipoIfc: typeof l.tipoIfc === "string" ? l.tipoIfc : "",
          centro: l.centro as Vec3,
        };
    }
  return { mapa, porTipoIfc: str(o.porTipoIfc), vinculos };
}

export const pecasArquiteturaVazia = (
  p: PecasArquitetura | null | undefined,
): boolean =>
  !p ||
  (!Object.keys(p.mapa).length &&
    !Object.keys(p.porTipoIfc).length &&
    !Object.keys(p.vinculos).length);

const TIPOS_IFC = new Set([
  "IFCSANITARYTERMINAL",
  "IFCFLOWTERMINAL",
  "IFCFURNISHINGELEMENT",
  "IFCFURNITURE",
  "IFCBUILDINGELEMENTPROXY",
  "IFCELECTRICAPPLIANCE",
  "IFCWASTETERMINAL",
]);

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Palavras-chave (sem acento, minúsculas) em ordem de prioridade. */
const PALAVRAS: [TipoPeca, RegExp][] = [
  ["mictorio", /mictorio|urinal|urinol/],
  ["ducha", /ducha\s*hig|bide|bidet/],
  ["bacia-valvula", /bacia.*(valvula|vd\b|hydra)|valvula de descarga/],
  ["bacia", /bacia|vaso\s*sanit|toilet|\bwc\b|water\s*closet|\bbs\b/],
  [
    "lavatorio",
    /lavatorio|cuba\s*(de\s*)?(apoio|embutir|sobrepor)|wash\s*basin|washbasin|lavabo|\blv\b/,
  ],
  ["tanque", /tanque|laundry\s*(sink|tub)|\btq\b/],
  ["mll", /lava\s*-?\s*lou[cç]a|lavar\s*lou[cç]a|dishwasher|\bmll\b/],
  [
    "mlr",
    /lava\s*-?\s*roupa|lavar\s*roupa|washing\s*machine|washer|\bmlr\b|lavadora/,
  ],
  ["pia", /\bpia\b|cuba|sink|kitchen/],
  ["chuveiro", /chuveiro|ducha|shower/],
];

const PREDEF: Record<string, TipoPeca> = {
  TOILETPAN: "bacia",
  WCSEAT: "bacia",
  WASHHANDBASIN: "lavatorio",
  SINK: "pia",
  SHOWER: "chuveiro",
  URINAL: "mictorio",
  BIDET: "ducha",
};

/** Reconhece uma louça/metal da arquitetura pelo tipo IFC, PredefinedType e nomes. */
export function reconhecerPeca(
  e: Pick<
    ElementInfo,
    "ifcType" | "name" | "objectType" | "predefinedType" | "typeObjectName"
  >,
): TipoPeca | null {
  if (!TIPOS_IFC.has(e.ifcType)) return null;
  const txt = sem(
    [e.typeObjectName, e.objectType, e.name].filter(Boolean).join(" | "),
  );
  for (const [t, re] of PALAVRAS) if (re.test(txt)) return t;
  if (
    e.ifcType === "IFCSANITARYTERMINAL" &&
    e.predefinedType &&
    PREDEF[e.predefinedType]
  )
    return PREDEF[e.predefinedType];
  return null;
}

/** Nome do tipo usado na correspondência por tipo. */
export const tipoIfcDe = (
  e: Pick<ElementInfo, "typeObjectName" | "objectType" | "name">,
): string => (e.typeObjectName || e.objectType || e.name || "").trim();

/** Família do app para a peça (ou null se o projeto pediu para não substituir). */
export function familiaPara(
  estado: PecasArquitetura,
  tipo: TipoPeca,
  tipoIfc: string,
): string | null {
  if (tipoIfc in estado.porTipoIfc) return estado.porTipoIfc[tipoIfc] || null;
  return estado.mapa[tipo] ?? MAPA_PADRAO[tipo];
}

const centroDe = (e: ElementInfo): Vec3 | null =>
  e.bbox
    ? [
        (e.bbox.min[0] + e.bbox.max[0]) / 2,
        (e.bbox.min[1] + e.bbox.max[1]) / 2,
        (e.bbox.min[2] + e.bbox.max[2]) / 2,
      ]
    : null;

/** Face de parede mais próxima: direção (planta x, z) da parede para a peça e a coordenada da face. */
export interface FaceParede {
  /** Direção unitária (x, z) que sai da parede para a peça. */
  dir: [number, number];
  /** Ponto da face (x, z) na projeção do centro da peça. */
  ponto: [number, number];
  dist: number;
}

const WALLS = new Set([
  "IFCWALL",
  "IFCWALLSTANDARDCASE",
  "IFCWALLELEMENTEDCASE",
  "IFCCURTAINWALL",
]);

/**
 * Parede mais próxima de um ponto (planta), pelas caixas das paredes do IFC: as paredes
 * ortogonais têm caixa fina num dos eixos. Paredes inclinadas são ignoradas (caixa larga).
 */
export function paredeMaisProxima(
  c: Vec3,
  paredes: ElementInfo[],
  maxDist = 1.2,
): FaceParede | null {
  let best: FaceParede | null = null;
  for (const w of paredes) {
    const b = w.bbox;
    if (!b || b.min[1] > c[1] + 0.2 || b.max[1] < c[1] - 0.2) continue;
    const dx = b.max[0] - b.min[0];
    const dz = b.max[2] - b.min[2];
    const fina = Math.min(dx, dz);
    if (fina > 0.5 || Math.max(dx, dz) < 0.3) continue;
    // Eixo da espessura: X se a parede corre ao longo de Z.
    const ax = dx < dz ? 0 : 2;
    const along = ax === 0 ? 2 : 0;
    const t = c[along];
    if (t < b.min[along] - 0.1 || t > b.max[along] + 0.1) continue;
    const mid = (b.min[ax] + b.max[ax]) / 2;
    const s = c[ax] >= mid ? 1 : -1;
    const face = s > 0 ? b.max[ax] : b.min[ax];
    const dist = (c[ax] - face) * s;
    if (dist < -0.05 || dist > maxDist) continue;
    if (best && best.dist <= dist) continue;
    const dir: [number, number] = ax === 0 ? [s, 0] : [0, s];
    const ponto: [number, number] = ax === 0 ? [face, c[2]] : [c[0], face];
    best = { dir, ponto, dist };
  }
  return best;
}

/** Rotação (em torno de Y) que leva o +Z local da peça para a direção (x, z). */
export const rotacaoPara = ([x, z]: [number, number]): number =>
  Math.atan2(x, z);

export interface PlanoPeca {
  elemento: ElementInfo;
  tipo: TipoPeca;
  tipoIfc: string;
  /** Família escolhida (null = não substituir). */
  familia: string | null;
  situacao: "nova" | "mantida" | "movida";
  /** Encostada numa parede encontrada; senão no centro da caixa, sem rotação. */
  naParede: boolean;
  position: Vec3;
  rotation: number;
  refLevel: number;
  storey: string | null;
}

export interface RelatorioRevisao {
  planos: PlanoPeca[];
  /** Vínculos cuja peça da arquitetura não existe mais no IFC. */
  removidas: { guid: string; vinculo: VinculoPeca }[];
}

/**
 * Planeja a substituição de todas as peças reconhecidas e compara com os vínculos gravados
 * (revisão do IFC): novas, mantidas, movidas (> 5 cm) e removidas.
 */
export function planejarSubstituicao(
  elements: ElementInfo[],
  estado: PecasArquitetura,
  defs: (id: string) => ComponentDef | undefined,
  levels: StoreyLevel[],
): RelatorioRevisao {
  const paredes = elements.filter((e) => WALLS.has(e.ifcType));
  const vistos = new Set<string>();
  const planos: PlanoPeca[] = [];
  for (const e of elements) {
    const tipo = reconhecerPeca(e);
    const c = centroDe(e);
    if (!tipo || !c || !e.bbox) continue;
    vistos.add(e.globalId);
    const tipoIfc = tipoIfcDe(e);
    const familia = familiaPara(estado, tipo, tipoIfc);
    const piso = e.bbox.min[1];
    const lv = levels.length
      ? [...levels]
          .filter((l) => l.level <= piso + 0.1)
          .sort((a, b) => b.level - a.level)[0]
      : undefined;
    const refLevel = lv ? lv.level : piso;
    const def = familia ? defs(familia) : undefined;
    const prof = (def?.size[1] ?? 400) / 1000;
    const altura = def?.defaultHeight ?? 0;
    const face = paredeMaisProxima(c, paredes);
    const position: Vec3 = face
      ? [
          face.ponto[0] + face.dir[0] * (prof / 2),
          refLevel + altura / 1000,
          face.ponto[1] + face.dir[1] * (prof / 2),
        ]
      : [c[0], refLevel + altura / 1000, c[2]];
    const old = estado.vinculos[e.globalId];
    const situacao = !old
      ? "nova"
      : Math.hypot(
            old.centro[0] - c[0],
            old.centro[1] - c[1],
            old.centro[2] - c[2],
          ) > 0.05 || old.tipo !== tipo
        ? "movida"
        : "mantida";
    planos.push({
      elemento: e,
      tipo,
      tipoIfc,
      familia,
      situacao,
      naParede: !!face,
      position,
      rotation: face ? rotacaoPara(face.dir) : 0,
      refLevel,
      storey: storeyAt(refLevel, levels) ?? e.storey,
    });
  }
  const removidas = Object.entries(estado.vinculos)
    .filter(([g]) => !vistos.has(g))
    .map(([guid, vinculo]) => ({ guid, vinculo }));
  return { planos, removidas };
}

export const PARAM_PECA_ARQ = "Peça da arquitetura";

/** Cria as peças do app para os planos escolhidos e devolve os vínculos novos. */
export function criarPecas(
  planos: PlanoPeca[],
  existentes: PlacedPoint[],
  defs: (id: string) => ComponentDef | undefined,
  params: (def: ComponentDef) => Record<string, string | number>,
): { pontos: PlacedPoint[]; vinculos: Record<string, VinculoPeca> } {
  const all = [...existentes];
  const pontos: PlacedPoint[] = [];
  const vinculos: Record<string, VinculoPeca> = {};
  for (const pl of planos) {
    const def = pl.familia ? defs(pl.familia) : undefined;
    if (!def) continue;
    const c = centroDe(pl.elemento)!;
    const p: PlacedPoint = {
      id: newPointId(),
      guid: newGuid(),
      componentId: def.id,
      tag: nextTag(all, def.tagPrefix),
      position: pl.position,
      rotation: pl.rotation,
      height: def.defaultHeight,
      refLevel: pl.refLevel,
      storey: pl.storey,
      system: def.system,
      params: { ...params(def), [PARAM_PECA_ARQ]: pl.elemento.globalId },
    };
    all.push(p);
    pontos.push(p);
    vinculos[pl.elemento.globalId] = {
      ponto: p.guid,
      tipo: pl.tipo,
      tipoIfc: pl.tipoIfc,
      centro: c,
    };
  }
  return { pontos, vinculos };
}

/**
 * Peças da arquitetura ocultas por estarem substituídas: as vinculadas cuja peça do app
 * ainda existe (apagar a peça do app faz a do arquiteto reaparecer). Pelo GlobalId, então
 * vale também depois de uma revisão do IFC (os ids internos mudam).
 */
export function idsSubstituidos(
  elements: Pick<ElementInfo, "expressID" | "globalId">[],
  estado: PecasArquitetura | null | undefined,
  points: Pick<PlacedPoint, "guid">[],
): number[] {
  if (!estado || !Object.keys(estado.vinculos).length) return [];
  const vivos = new Set(points.map((p) => p.guid));
  return elements
    .filter((e) => vivos.has(estado.vinculos[e.globalId]?.ponto ?? ""))
    .map((e) => e.expressID);
}
