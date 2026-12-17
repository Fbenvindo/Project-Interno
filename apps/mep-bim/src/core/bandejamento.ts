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

/** Nomes dos parâmetros do trecho (aparecem nas propriedades e no IFC). */
export const TRAY_PARAM = {
  line: "Linha",
  floor: "Fundo",
  finish: "Acabamento",
  weight: "Série",
  bar: "Barra (m)",
  flange: "Aba",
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

/**
 * Raio interno das curvas (mm), como nas tabelas de curvas dos catálogos: horizontais 120 mm
 * (largura 50), 135 (100), 125 (150) e 195 (200 ou mais); verticais 125 mm até 150 e 195 a partir
 * de 200. Leito: 300 mm. Perfilado: sem raio (junção em meia-esquadria).
 */
export function trayBendRadius(
  typeId: string,
  width: number,
  vertical = false,
): number | null {
  const kind = trayKindOf(typeId);
  if (kind === "perfilado") return null;
  if (kind === "leito") return 300;
  if (vertical) return width >= 200 ? 195 : 125;
  if (width >= 200) return 195;
  if (width >= 150) return 125;
  if (width >= 100) return 135;
  return 120;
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
  | { kind: "curva"; angle: number; vertical: boolean; inner: boolean }
  | {
      kind: "te";
      tee: "horizontal" | "subida" | "descida" | "derivacao";
      cross: boolean;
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
      return fem(
        f.vertical
          ? `Curva vertical ${f.inner ? "interna" : "externa"} ${a}`
          : `Curva horizontal ${a}`,
      );
    }
    case "te":
      if (m.kind === "perfilado")
        return f.cross ? "Junção em X" : "Junção em T";
      if (f.cross) return fem("Cruzeta horizontal 90°");
      if (f.tee === "horizontal") return masc("Tê horizontal 90°");
      return masc(
        `Tê vertical de ${f.tee === "derivacao" ? "derivação" : f.tee}`,
      );
    case "reducao":
      return fem("Redução concêntrica");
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
