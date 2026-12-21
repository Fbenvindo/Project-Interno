// Modelo do bandejamento (eletrocalha, perfilado e leito) como nos catálogos de fabricante:
// linha da eletrocalha (tipo U, tipo C com aba, estrutural com virola 360°), fundo liso ou
// perfurado, acabamento, série (leve/pesada, que define a chapa), barra e, no leito, a aba das
// longarinas. Guardado nos parâmetros do trecho; só dimensões e regras de mercado (sem códigos de
// fabricante, que ficam numa tabela importada por escritório).
import type { Run } from "./runs";

export type TrayLine = "u" | "c" | "estrutural";
export type TrayFloor = "perfurada" | "lisa";
export type TrayFinish = "pre-zincado" | "galvanizado-fogo" | "pintado";
export type TrayWeight = "leve" | "pesada";
export type LadderFlange = "externa" | "interna";
/** Raio das conexões: pela largura (tabela do catálogo, por peça) ou fixo (R 150, 200 ou 300). */
export type TrayRadius = "catalogo" | "150" | "200" | "300";
/** Construção das curvas, tês e cruzetas: curvilínea, em gomos (segmentada) ou reta (cotovelo). */
export type TrayBendBuild = "curvilinea" | "segmentada" | "reta";
/** Ponta reta das conexões (mm): automática (150 com raio fixo, sem com o raio do catálogo). */
export type TrayNeck = "auto" | "0" | "150";
/** Redução: concêntrica ou com uma parede reta (à direita/à esquerda, vendo do maior para o menor). */
export type TrayReducer = "concentrica" | "direita" | "esquerda";

/** Nomes dos parâmetros do trecho (aparecem nas propriedades e no IFC). */
export const TRAY_PARAM = {
  line: "Linha",
  floor: "Fundo",
  finish: "Acabamento",
  weight: "Série",
  bar: "Barra (m)",
  flange: "Aba",
  radius: "Raio das conexões",
  build: "Construção das conexões",
  neck: "Ponta reta",
  reducer: "Redução",
} as const;

export const TRAY_LINE_LABEL: Record<TrayLine, string> = {
  u: "Tipo U",
  c: "Tipo C (com aba)",
  estrutural: "Estrutural (virola 360°)",
};
export const TRAY_FLOOR_LABEL: Record<TrayFloor, string> = {
  perfurada: "Perfurado",
  lisa: "Liso",
};
export const TRAY_FINISH_LABEL: Record<TrayFinish, string> = {
  "pre-zincado": "Pré-zincado",
  "galvanizado-fogo": "Galvanizado a fogo",
  pintado: "Pintura eletrostática",
};
export const TRAY_WEIGHT_LABEL: Record<TrayWeight, string> = {
  leve: "Linha leve",
  pesada: "Linha pesada",
};
export const LADDER_FLANGE_LABEL: Record<LadderFlange, string> = {
  externa: "Aba externa",
  interna: "Aba interna",
};

export const TRAY_RADIUS_LABEL: Record<TrayRadius, string> = {
  catalogo: "Pela largura (catálogo)",
  "150": "R 150",
  "200": "R 200",
  "300": "R 300",
};
export const TRAY_BUILD_LABEL: Record<TrayBendBuild, string> = {
  curvilinea: "Curvilínea",
  segmentada: "Segmentada (gomos)",
  reta: "Reta (cotovelo, tê e cruzeta retos)",
};
export const TRAY_NECK_LABEL: Record<TrayNeck, string> = {
  auto: "Automática",
  "0": "Sem ponta reta",
  "150": "150 mm",
};
export const TRAY_REDUCER_LABEL: Record<TrayReducer, string> = {
  concentrica: "Concêntrica",
  direita: "À direita (parede reta)",
  esquerda: "À esquerda (parede reta)",
};

/** Espessura das chapas (bitola → mm). */
export const GAUGE_MM: Record<string, number> = {
  "#26": 0.5,
  "#24": 0.65,
  "#22": 0.8,
  "#20": 0.95,
  "#18": 1.25,
  "#16": 1.55,
  "#14": 1.95,
  "#12": 2.65,
};

export type TrayKind = "eletrocalha" | "perfilado" | "leito";
export const trayKindOf = (typeId: string): TrayKind | null =>
  typeId === "eletrocalha"
    ? "eletrocalha"
    : typeId === "perfilado"
      ? "perfilado"
      : typeId === "leito"
        ? "leito"
        : null;

export interface TrayModel {
  kind: TrayKind;
  line: TrayLine;
  floor: TrayFloor;
  finish: TrayFinish;
  weight: TrayWeight;
  /** Comprimento da barra (m): uma emenda a cada barra. */
  bar: number;
  flange: LadderFlange;
  radius: TrayRadius;
  build: TrayBendBuild;
  neck: TrayNeck;
  reducer: TrayReducer;
}

/** Barras de cada tipo (m). */
export const TRAY_BARS: Record<TrayKind, number[]> = {
  eletrocalha: [3],
  perfilado: [3, 6],
  leito: [3],
};

const pick = <T extends string>(
  v: unknown,
  labels: Record<T, string>,
  def: T,
): T => {
  const s = String(v ?? "");
  if (s in labels) return s as T;
  // Aceita também o texto exibido (valor editado à mão ou vindo de outro arquivo).
  const hit = (Object.keys(labels) as T[]).find(
    (k) => labels[k].toLowerCase() === s.toLowerCase(),
  );
  return hit ?? def;
};

/** Modelo do trecho, com os padrões de mercado quando o parâmetro não foi escolhido. */
export function trayModelOf(run: Pick<Run, "typeId" | "params">): TrayModel {
  const kind = trayKindOf(run.typeId) ?? "eletrocalha";
  const p = run.params ?? {};
  const bars = TRAY_BARS[kind];
  const bar = Number(p[TRAY_PARAM.bar]);
  return {
    kind,
    line: pick(p[TRAY_PARAM.line], TRAY_LINE_LABEL, "u"),
    floor: pick(p[TRAY_PARAM.floor], TRAY_FLOOR_LABEL, "perfurada"),
    finish: pick(p[TRAY_PARAM.finish], TRAY_FINISH_LABEL, "pre-zincado"),
    weight: pick(p[TRAY_PARAM.weight], TRAY_WEIGHT_LABEL, "leve"),
    bar: bars.includes(bar) ? bar : kind === "perfilado" ? 6 : 3,
    flange: pick(p[TRAY_PARAM.flange], LADDER_FLANGE_LABEL, "externa"),
    radius: pick(p[TRAY_PARAM.radius], TRAY_RADIUS_LABEL, "catalogo"),
    build: pick(p[TRAY_PARAM.build], TRAY_BUILD_LABEL, "curvilinea"),
    neck: pick(p[TRAY_PARAM.neck], TRAY_NECK_LABEL, "auto"),
    reducer: pick(p[TRAY_PARAM.reducer], TRAY_REDUCER_LABEL, "concentrica"),
  };
}

/**
 * Chapa pela série: eletrocalha leve #20 até 300 mm de largura e #18 a partir de 400; pesada #16.
 * Perfilado: #18 (leve) e #16 (pesada). Leito: longarina/travessa #16/18 (leve) e #14/16 (pesada).
 */
export function trayGauge(m: TrayModel, width: number): string {
  if (m.kind === "perfilado") return m.weight === "pesada" ? "#16" : "#18";
  if (m.kind === "leito") return m.weight === "pesada" ? "#14/16" : "#16/18";
  if (m.weight === "pesada") return "#16";
  return width >= 400 ? "#18" : "#20";
}

/** Espessura (mm) da chapa principal. */
export const trayThickness = (m: TrayModel, width: number) =>
  GAUGE_MM[trayGauge(m, width).split("/")[0]] ?? 0.95;

/** Peças com raio (cada uma tem a sua tabela no catálogo). */
export type TrayBendPiece =
  | "curva-h"
  | "curva-v-ext"
  | "curva-v-int"
  | "te-h"
  | "cruzeta"
  | "te-subida"
  | "te-descida";

/**
 * Raio interno (mm) pela largura, como nas tabelas do catálogo (larguras 50, 100, 150, 200, 300,
 * 400 e 500; acima de 500, o da 500): curva horizontal 90°, curvas verticais externa e interna,
 * tê horizontal, cruzeta e tês verticais de subida e descida.
 */
const RADIUS_TABLE: Record<TrayBendPiece, number[]> = {
  "curva-h": [120, 135, 125, 195, 195, 195, 195],
  "curva-v-ext": [125, 125, 125, 195, 195, 195, 195],
  "curva-v-int": [140, 140, 90, 205, 205, 205, 155],
  "te-h": [120, 120, 110, 180, 185, 190, 195],
  cruzeta: [112, 112, 112, 185, 185, 185, 185],
  "te-subida": [125, 125, 120, 220, 220, 220, 230],
  "te-descida": [120, 120, 115, 215, 230, 230, 250],
};
const RADIUS_WIDTHS = [50, 100, 150, 200, 300, 400, 500];

/**
 * Raio interno das curvas (mm) pela largura, como na tabela de curvas do catálogo; `vertical`:
 * curva vertical externa. Leito: 300 mm. Perfilado: sem raio (junção em meia-esquadria).
 */
export function trayBendRadius(
  typeId: string,
  width: number,
  vertical = false,
): number | null {
  const kind = trayKindOf(typeId);
  if (kind === "perfilado") return null;
  if (kind === "leito") return 300;
  return catalogRadius(vertical ? "curva-v-ext" : "curva-h", width);
}

function catalogRadius(piece: TrayBendPiece, width: number): number {
  const t = RADIUS_TABLE[piece];
  let k = 0;
  for (let i = 0; i < RADIUS_WIDTHS.length; i++) if (width >= RADIUS_WIDTHS[i] - 1e-6) k = i;
  return t[k];
}

/**
 * Raio interno (mm) da peça no trecho, pelo modelo escolhido: tabela do catálogo por peça e
 * largura, ou o raio fixo (R 150/200/300); `null` sem raio (perfilado e construção reta: cotovelo,
 * tê e cruzeta retos, em meia-esquadria). Leito: 300 mm (ou o raio fixo escolhido).
 */
export function trayPieceRadius(
  run: Pick<Run, "typeId" | "params">,
  piece: TrayBendPiece,
  width: number,
): number | null {
  const m = trayModelOf(run);
  if (m.kind === "perfilado" || m.build === "reta") return null;
  if (m.radius !== "catalogo") return Number(m.radius);
  if (m.kind === "leito") return 300;
  return catalogRadius(piece, width);
}

/** Ponta reta das conexões (mm): 150 com raio fixo (peças com pescoço), sem no raio do catálogo. */
export function trayNeck(run: Pick<Run, "typeId" | "params">): number {
  const m = trayModelOf(run);
  if (m.kind === "perfilado") return 0;
  if (m.neck !== "auto") return Number(m.neck);
  return m.radius === "catalogo" ? 0 : 150;
}

/** Gomos de uma curva segmentada de ângulo `deg` (0: curvilínea ou sem raio). */
export function traySegments(run: Pick<Run, "typeId" | "params">, deg: number): number {
  const m = trayModelOf(run);
  if (m.build !== "segmentada" || m.kind === "perfilado") return 0;
  return Math.max(2, Math.round(deg / 30));
}

/**
 * Comprimento da redução (mm) entre as larguras `W` (maior) e `w`: peça de 440 mm na linha com
 * ponta reta; sem ela, a transição a 45° (meia diferença de largura), no mínimo 100 mm.
 */
export function trayReducerLength(
  run: Pick<Run, "typeId" | "params">,
  W: number,
  w: number,
): number {
  if (trayNeck(run) > 0) return 440;
  return Math.max(100, (W - w) / 2);
}

/** Descrição do trecho (lista de materiais, propriedades). */
export function trayDescription(
  run: Pick<Run, "typeId" | "params" | "size">,
): string {
  const m = trayModelOf(run);
  const size = `${run.size.width}x${run.size.height}`;
  const gauge = `chapa ${trayGauge(m, run.size.width)}`;
  const finish = TRAY_FINISH_LABEL[m.finish].toLowerCase();
  if (m.kind === "perfilado")
    return `Perfilado ${TRAY_FLOOR_LABEL[m.floor].toLowerCase()} ${size} mm, ${gauge}, ${finish}, barra ${m.bar} m`;
  if (m.kind === "leito")
    return `Leito para cabos ${size} mm, ${LADDER_FLANGE_LABEL[m.flange].toLowerCase()}, ${gauge}, ${finish}, barra ${m.bar} m`;
  const floor = m.floor === "lisa" ? "lisa" : "perfurada";
  const line =
    m.line === "u"
      ? "tipo U"
      : m.line === "c"
        ? "tipo C"
        : "estrutural virola 360°";
  return `Eletrocalha ${line} ${floor} ${size} mm, ${gauge}, ${finish}, barra ${m.bar} m`;
}

/** Cor do material no 3D pelo acabamento. */
export const TRAY_FINISH_COLOR: Record<TrayFinish, string> = {
  "pre-zincado": "#c3c8cc",
  "galvanizado-fogo": "#a3a9ad",
  pintado: "#8e979f",
};

/** Travessas do leito: passo (mm) e seção (mm). 10 travessas por barra de 3 m. */
export const LADDER_RUNG = { pitch: 300, width: 38, height: 19 };

// ---- Conexões (nomes do catálogo) -------------------------------------------------------

/** Forma da conexão, tirada da geometria do traçado. */
export type TrayFittingShape =
  | {
      kind: "curva";
      angle: number;
      vertical: boolean;
      inner: boolean;
      /** Par de curvas de 45° em sentidos opostos e próximas: desvio (uma peça). */
      offset?: "direita" | "esquerda";
    }
  | {
      kind: "te";
      tee: "horizontal" | "subida" | "descida" | "derivacao";
      cross: boolean;
      /** Ramal a 45° do principal: junção (à direita/esquerda do sentido do principal). */
      junction?: "direita" | "esquerda";
    }
  | { kind: "reducao" }
  | { kind: "terminal" };

/**
 * Nome da conexão como no catálogo: curvas horizontais e verticais (interna: fundo do lado de
 * dentro da curva, como na subida de um trecho horizontal; externa: na descida), tês horizontal
 * e verticais de subida, descida e derivação, cruzeta, redução concêntrica e terminal de
 * fechamento. Eletrocalha leva o fundo (perfurada/lisa); perfilado chama tê e cruzeta de junção.
 */
export function trayFittingLabel(
  run: Pick<Run, "typeId" | "params">,
  f: TrayFittingShape,
): string {
  const m = trayModelOf(run);
  const fem = (s: string) =>
    m.kind !== "eletrocalha"
      ? s
      : `${s} ${m.floor === "lisa" ? "lisa" : "perfurada"}`;
  const masc = (s: string) =>
    m.kind !== "eletrocalha"
      ? s
      : `${s} ${m.floor === "lisa" ? "liso" : "perfurado"}`;
  switch (f.kind) {
    case "curva": {
      const a = `${f.angle}°`;
      if (f.offset) return masc(`Desvio à ${f.offset} 45°`);
      if (m.build === "reta" && !f.vertical && m.kind !== "perfilado")
        return masc(f.angle === 90 ? "Cotovelo reto" : `Cotovelo reto ${a}`);
      return fem(
        f.vertical
          ? `Curva vertical ${f.inner ? "interna" : "externa"} ${a}`
          : `Curva horizontal ${a}`,
      );
    }
    case "te":
      if (m.kind === "perfilado")
        return f.cross ? "Junção em X" : "Junção em T";
      if (f.junction) return fem(`Junção à ${f.junction} 45°`);
      if (f.cross)
        return fem(m.build === "reta" ? "Cruzeta reta" : "Cruzeta horizontal 90°");
      if (f.tee === "horizontal")
        return masc(m.build === "reta" ? "Tê reto" : "Tê horizontal 90°");
      return masc(
        `Tê vertical de ${f.tee === "derivacao" ? "derivação" : f.tee}`,
      );
    case "reducao":
      return fem(
        m.reducer === "concentrica"
          ? "Redução concêntrica"
          : `Redução à ${m.reducer}`,
      );
    case "terminal":
      return "Terminal de fechamento";
  }
}

/** Barras e junções simples (emendas entre barras) de um trecho reto, pelo comprimento da barra. */
export function trayBars(
  run: Pick<Run, "typeId" | "params">,
  length: number,
): { bars: number; joints: number } {
  const bar = trayModelOf(run).bar;
  const bars = Math.max(1, Math.ceil(length / bar - 1e-6));
  return { bars, joints: bars - 1 };
}
