// Fundo em DWG/DXF de um pavimento: a planta de arquitetura (ou de qualquer disciplina) desenhada
// sob as instalações, como referência. Fica no projeto (.seb) já em metros, com as camadas que se
// pode ligar e desligar e as que valem como parede (para encaixar tomadas, interruptores…).
import { PEN, type Prim } from "../plan/drawing";
import type { P2 } from "../plan/section";
import { newGuid } from "../points";
import { num, str } from "../ifcExport";
import { aciHex, type DxfDrawing } from "./readDxf";
import type { UnderlayRef } from "./basePoint";

export interface UnderlayLayer {
  name: string;
  /** Cor da camada no DWG (hex). */
  color: string;
  visible: boolean;
  /** As linhas desta camada são faces de parede (encaixe dos itens de parede). */
  wall: boolean;
}

export interface Underlay {
  id: string;
  /** Pavimento (nome) em que o fundo aparece. */
  storey: string;
  /** Nome do arquivo de origem. */
  name: string;
  /** Fator usado na importação (unidade do desenho → m). */
  unitToM: number;
  /** Posição no projeto: p' = R(rotação)·p + deslocamento (m, rad). */
  offset: P2;
  rotation: number;
  /** Ponto base e ponto de direção no desenho: com eles a posição segue o ponto base do projeto. */
  ref?: UnderlayRef;
  /** Mostra com as cores do DWG; senão, em cinza (meio-tom). */
  colored: boolean;
  /**
   * Com o fundo, a planta do pavimento deixa de desenhar o modelo IFC (arquitetura, estrutura e
   * ambientes): o DWG é a referência. Padrão: sim; false volta a mostrar o modelo junto.
   */
  hideModel?: boolean;
  layers: UnderlayLayer[];
  /** Polilinhas: camada (índice) e coordenadas x,y em metros (no sistema do desenho). */
  lines: { l: number; p: number[] }[];
  texts: { l: number; p: P2; t: string; h: number; r: number; a: 0 | 1 | 2 }[];
  /** Blocos inseridos (símbolos): nome, posição no desenho (m) e as linhas/textos que geram. */
  inserts?: UnderlayInsert[];
  /** Linhas e textos ocultos (símbolos substituídos por pontos do app). */
  hiddenLines?: number[];
  hiddenTexts?: number[];
}

export interface UnderlayInsert {
  name: string;
  /** Camada (índice em `layers`). */
  l: number;
  p: P2;
  r: number;
  /** Espelhado (escala X negativa). */
  m?: boolean;
  attribs?: Record<string, string>;
  lines: number[];
  texts: number[];
}

/** Camadas que costumam ser paredes (padrões AIA/Revit e nomes em português). */
const WALL_LAYER = /(^|[-_ .])(A-WALL|WALL|WALLS|PAR|PARE|PAREDE|PAREDES|ALV|ALVEN|ALVENARIA|DRYWALL)([-_ .]|$)/i;
/** Camadas que por padrão ficam desligadas no fundo (cotas, hachuras, mobiliário, textos de layout). */
const HIDDEN_LAYER = /(^|[-_ .])(DEFPOINTS|VIEWPORT|VPORT|HATCH|HACH|HACHURA|PATT|ANNO-DIMS|DIM|DIMS|COTA|COTAS)([-_ .]|$)/i;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function guessWallLayer(name: string): boolean {
  return WALL_LAYER.test(name);
}

/** Fundo a partir do DXF lido, em metros (unidade do arquivo ou a informada). */
export function underlayFromDxf(d: DxfDrawing, opts: { name: string; storey: string; unitToM: number }): Underlay {
  const k = opts.unitToM;
  const used = new Set(d.items.map((i) => i.layer));
  const layerList = d.layers.filter((l) => used.has(l.name));
  const index = new Map(layerList.map((l, i) => [l.name, i]));
  // Todas (ou quase todas) "desligadas" não faz sentido num desenho: acontece em DXF convertido do
  // DWG (exportações do Revit vêm com cor negativa em quase toda camada). Ignora o "desligada".
  const offNames = new Set(layerList.filter((l) => l.off).map((l) => l.name));
  const offItems = d.items.reduce((n, i) => n + (offNames.has(i.layer) ? 1 : 0), 0);
  const allOff = layerList.length > 0 && offItems >= d.items.length * 0.95;
  const layers: UnderlayLayer[] = layerList.map((l) => ({
    name: l.name,
    color: aciHex(l.color),
    visible: (allOff || !l.off) && !l.frozen && !HIDDEN_LAYER.test(l.name),
    wall: guessWallLayer(l.name),
  }));
  const lines: Underlay["lines"] = [];
  const texts: Underlay["texts"] = [];
  const lineOf = new Map<number, number>();
  const textOf = new Map<number, number>();
  for (const [ii, it] of d.items.entries()) {
    const l = index.get(it.layer) ?? 0;
    if (it.k === "pl") {
      const p: number[] = [];
      let lx = NaN;
      let ly = NaN;
      for (const [x, y] of it.pts) {
        const X = r3(x * k);
        const Y = r3(y * k);
        if (X === lx && Y === ly) continue;
        p.push(X, Y);
        lx = X;
        ly = Y;
      }
      if (p.length >= 4) {
        lineOf.set(ii, lines.length);
        lines.push({ l, p });
      }
    } else {
      const h = it.h * k;
      if (h > 0) textOf.set(ii, texts.length);
      if (h > 0) texts.push({ l, p: [r3(it.p[0] * k), r3(it.p[1] * k)], t: it.text, h: r3(h), r: Math.round(it.rot * 1e4) / 1e4, a: it.align === "middle" ? 1 : it.align === "end" ? 2 : 0 });
    }
  }
  const inserts: UnderlayInsert[] = [];
  for (const ins of d.inserts ?? []) {
    const ls: number[] = [];
    const ts: number[] = [];
    for (let i = ins.from; i < ins.to; i++) {
      if (lineOf.has(i)) ls.push(lineOf.get(i)!);
      if (textOf.has(i)) ts.push(textOf.get(i)!);
    }
    if (!ls.length && !ts.length) continue;
    inserts.push({
      name: ins.name,
      l: index.get(ins.layer) ?? 0,
      p: [r3(ins.p[0] * k), r3(ins.p[1] * k)],
      r: Math.round(ins.rot * 1e4) / 1e4,
      ...(ins.sx < 0 ? { m: true } : {}),
      ...(Object.keys(ins.attribs).length ? { attribs: ins.attribs } : {}),
      lines: ls,
      texts: ts,
    });
  }
  return {
    id: `fd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    storey: opts.storey,
    name: opts.name,
    unitToM: k,
    offset: [0, 0],
    rotation: 0,
    colored: false,
    layers,
    lines,
    texts,
    ...(inserts.length ? { inserts } : {}),
  };
}

/** Transformação do desenho para o projeto. */
export function underlayTransform(u: Pick<Underlay, "offset" | "rotation">): (x: number, y: number) => P2 {
  const c = Math.cos(u.rotation);
  const s = Math.sin(u.rotation);
  return (x, y) => [c * x - s * y + u.offset[0], s * x + c * y + u.offset[1]];
}

/** Limites do fundo já posicionado (m), só das camadas visíveis. */
export function underlayBounds(u: Underlay): { min: P2; max: P2 } | null {
  const T = underlayTransform(u);
  let min: P2 = [Infinity, Infinity];
  let max: P2 = [-Infinity, -Infinity];
  for (const ln of u.lines) {
    if (!u.layers[ln.l]?.visible) continue;
    for (let i = 0; i < ln.p.length; i += 2) {
      const [x, y] = T(ln.p[i], ln.p[i + 1]);
      min = [Math.min(min[0], x), Math.min(min[1], y)];
      max = [Math.max(max[0], x), Math.max(max[1], y)];
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

/** Cor do fundo em meio-tom (cinza claro, como referência). */
export const UNDERLAY_GRAY = "#9aa3ad";
/** Prefixo das camadas do fundo no desenho/DXF; paredes usam DWGP- (encaixe). */
export const UNDERLAY_LAYER = "DWG-";
export const UNDERLAY_WALL_LAYER = "DWGP-";

/** O pavimento tem fundo DWG que substitui o modelo IFC na planta? */
export const underlayHidesModel = (list: Underlay[] | undefined, storey: string) => !!list?.some((u) => u.storey === storey && u.hideModel !== false);

/** Primitivas do fundo para a planta (os textos mantêm a altura real do desenho). */
export function underlayPrims(list: Underlay[], storey: string, _scale = 50): Prim[] {
  const out: Prim[] = [];
  for (const u of list) {
    if (u.storey !== storey) continue;
    const T = underlayTransform(u);
    const lay = u.layers;
    const hl = u.hiddenLines?.length ? new Set(u.hiddenLines) : null;
    const ht = u.hiddenTexts?.length ? new Set(u.hiddenTexts) : null;
    for (const [li, ln] of u.lines.entries()) {
      const L = lay[ln.l];
      if (!L?.visible || hl?.has(li)) continue;
      const pts: P2[] = [];
      for (let i = 0; i < ln.p.length; i += 2) pts.push(T(ln.p[i], ln.p[i + 1]));
      const layer = (L.wall ? UNDERLAY_WALL_LAYER : UNDERLAY_LAYER) + L.name;
      const color = u.colored ? L.color : L.wall ? "#6b7580" : UNDERLAY_GRAY;
      out.push(pts.length === 2 ? { t: "line", a: pts[0], b: pts[1], weight: L.wall ? PEN.porta : PEN.fino, color, layer } : { t: "poly", pts, closed: false, weight: L.wall ? PEN.porta : PEN.fino, color, layer });
    }
    for (const [ti, tx] of u.texts.entries()) {
      const L = lay[tx.l];
      if (!L?.visible || ht?.has(ti)) continue;
      out.push({
        t: "text",
        p: T(tx.p[0], tx.p[1]),
        text: tx.t,
        height: tx.h, // altura em metros do modelo (como os demais textos da planta)
        anchor: tx.a === 1 ? "middle" : tx.a === 2 ? "end" : "start",
        angle: tx.r + u.rotation,
        color: u.colored ? L.color : UNDERLAY_GRAY,
        layer: UNDERLAY_LAYER + L.name,
      });
    }
  }
  return out;
}

// ---- Modelo base para projetos só com DWG ----------------------------------------------------------

export interface BaseStorey {
  name: string;
  /** Cota do piso (m). */
  elevation: number;
}

/** Projeto sem IFC: os pavimentos (nome e cota) geram o modelo base. */
export interface DwgBase {
  tipo: "dwg";
  nome: string;
  pavimentos: BaseStorey[];
}

/**
 * IFC4 só com projeto, terreno, edifício e pavimentos (sem geometria): é o "modelo base" de um
 * projeto feito sobre DWG. Os pavimentos dão os níveis às plantas, à locação e ao traçado.
 */
export function baseIfc(base: DwgBase): string {
  const lines: string[] = [];
  let n = 0;
  const add = (e: string) => {
    lines.push(`#${++n}=${e};`);
    return `#${n}`;
  };
  const pt = (x: number, y: number, z: number) => add(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
  const placement = (z: number, rel: string | null) => add(`IFCLOCALPLACEMENT(${rel ?? "$"},${add(`IFCAXIS2PLACEMENT3D(${pt(0, 0, z)},$,$)`)})`);
  const units = add(`IFCUNITASSIGNMENT((${add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)")},${add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")}))`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${add(`IFCAXIS2PLACEMENT3D(${pt(0, 0, 0)},$,$)`)},$)`);
  const project = add(`IFCPROJECT('${newGuid()}',$,${str(base.nome)},$,$,$,$,(${ctx}),${units})`);
  const sitePl = placement(0, null);
  const site = add(`IFCSITE('${newGuid()}',$,'Terreno',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bPl = placement(0, sitePl);
  const building = add(`IFCBUILDING('${newGuid()}',$,'Edifício',$,$,${bPl},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,${site},(${building}))`);
  const storeys = base.pavimentos.map((s) => add(`IFCBUILDINGSTOREY('${newGuid()}',$,${str(s.name)},$,$,${placement(s.elevation, bPl)},$,$,.ELEMENT.,${num(s.elevation)})`));
  if (storeys.length) add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,${building},(${storeys.join(",")}))`);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
    `FILE_NAME(${str(base.nome)},'${new Date().toISOString().slice(0, 19)}',(''),(''),'SmartEasyBIM','SmartEasyBIM','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    ...lines,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

/** Nome do "arquivo" do modelo base de um projeto DWG. */
export const baseIfcName = (base: DwgBase) => `${base.nome.replace(/[\\/:*?"<>|]+/g, "_") || "Projeto"} (DWG).ifc`;
