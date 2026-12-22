// Pontos elétricos de arquivos externos (IFC ou DWG de outro escritório): tomadas, interruptores
// e pontos de força que viram pontos do app. Os elementos são agrupados — no IFC pela categoria e
// pelo tipo; no DWG pelo nome do bloco ou, em símbolos explodidos, por um símbolo recortado na
// planta e reconhecido pelas linhas — e cada grupo recebe o elemento do app que o substitui.
// O original fica oculto e ligado ao ponto novo, para que uma revisão mostre o que mudou.
import {
  componentForAssembly,
  defaultAssembly,
  supportsAssembly,
} from "./devices";
import {
  underlayTransform,
  type Underlay,
  type UnderlayInsert,
} from "./dxf/underlay";
import type { ComponentDef } from "./library";
import { DEFAULT_CEILING, elevationFor, type CeilingMount } from "./placement";
import type { CoordinateSystem } from "./math";
import type { P2 } from "./plan/section";
import {
  defaultParams,
  newGuid,
  newPointId,
  nextTag,
  storeyAt,
  type PlacedPoint,
  type StoreyLevel,
} from "./points";
import type { ElementInfo, Vec3 } from "./types";

export type OrigemExterna = "ifc" | "bloco" | "simbolo";

/** Símbolo recortado na planta: segmentos no sistema local (m, centrados), do desenho de origem. */
export interface SimboloRecortado {
  underlay: string;
  /** x1, y1, x2, y2 de cada segmento. */
  segs: number[];
}

export interface GrupoExterno {
  key: string;
  origem: OrigemExterna;
  nome: string;
  /** Elemento do app que substitui (null = não substituir). */
  componentId: string | null;
  /** Altura de montagem (mm); null = a do elemento no IFC ou a padrão do elemento do app. */
  altura: number | null;
  /** Potência de cada item do grupo (W); null = a da nota, do atributo, do nome ou a padrão. */
  potencia?: number | null;
  simbolo?: SimboloRecortado;
  /** Miniatura: polilinhas (x, y) locais em m, centradas. */
  miniatura?: number[][];
}

export interface VinculoExterno {
  /** GlobalId do ponto do app. */
  ponto: string;
  grupo: string;
  /** Centro do original na planta (m), para detectar mudanças na revisão. */
  centro: P2;
}

/** Estado gravado no projeto. */
export interface EletricaExterna {
  grupos: GrupoExterno[];
  /** Chave da ocorrência → vínculo. */
  vinculos: Record<string, VinculoExterno>;
}

export const ELETRICA_EXTERNA_VAZIA: EletricaExterna = {
  grupos: [],
  vinculos: {},
};

/** Um elemento do arquivo externo. */
export interface Ocorrencia {
  key: string;
  grupo: string;
  origem: OrigemExterna;
  /** Centro na planta (coordenadas do projeto, m). */
  centro: P2;
  /** Rotação do símbolo na planta (rad). */
  rot: number;
  storey: string | null;
  /** IFC: altura do centro acima do piso (mm) e o elemento. */
  alturaIfc?: number;
  elemento?: number;
  /** DWG: fundo, linhas e textos do símbolo. */
  underlay?: string;
  lines?: number[];
  texts?: number[];
  attribs?: Record<string, string>;
  /** Nota ligada ao símbolo por chamada (altura, potência, tensão). */
  nota?: NotaPonto;
}

/** Dados de uma nota de texto ligada ao ponto ("Elétrica P=2KW h=0,50m 220V - mono"). */
export interface NotaPonto {
  /** Altura de montagem (mm). */
  altura?: number;
  /** Potência (W ou VA, como escrita). */
  potencia?: number;
  tensao?: number;
  trifasico?: boolean;
  texto: string;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---- IFC ------------------------------------------------------------------------------------------

const IFC_ELETRICOS = new Set([
  "IFCOUTLET",
  "IFCSWITCHINGDEVICE",
  "IFCELECTRICAPPLIANCE",
  "IFCJUNCTIONBOX",
  "IFCELECTRICDISTRIBUTIONBOARD",
  "IFCLIGHTFIXTURE",
  "IFCLAMP",
]);
const IFC_GENERICOS = new Set([
  "IFCFLOWTERMINAL",
  "IFCFLOWCONTROLLER",
  "IFCBUILDINGELEMENTPROXY",
  "IFCFURNISHINGELEMENT",
  "IFCDISTRIBUTIONELEMENT",
  "IFCENERGYCONVERSIONDEVICE",
]);
const SEM_ENERGIA =
  /\bdados\b|rj ?45|telefon|\btv\b|antena|logica|\bdata\b|cftv|interfone|\bsom\b/;
/** Luminárias (nome do tipo no IFC ou do bloco no DWG). */
const PALAVRA_LUMINARIA =
  /lumin|\blum[_\s\d-]|light ?fixture|\blamp|lampada|down ?light|\bspots?\b|plafon|pendente|arandela|balizador|fita (de )?led|perfil (de )?led|\bled\b|refletor|projetor|emergencia|lustre|ponto de luz/;
const PALAVRA_ELETRICA = new RegExp(
  `tomada|interruptor|socket|outlet|receptacle|switch|\\btu[ge]\\b|ponto de forca|forca|quadro de distribuicao|\\bqd[a-z]?\\b|disjuntor|${PALAVRA_LUMINARIA.source}`,
);

/** Nome do tipo usado no agrupamento. */
const tipoDe = (
  e: Pick<ElementInfo, "typeObjectName" | "objectType" | "name">,
) => (e.typeObjectName || e.objectType || e.name || "").trim();

/** O elemento do IFC é um ponto elétrico (tomada, interruptor, força, quadro)? */
export function ehPontoEletricoIfc(
  e: Pick<
    ElementInfo,
    "ifcType" | "name" | "objectType" | "typeObjectName" | "origin"
  > & { predefinedType?: string | null },
): boolean {
  if (e.origin === "locacao") return false;
  // Só a elétrica: dados, telefone, TV e som ficam de fora.
  if (
    /DATA|TELEPHONE|AUDIOVISUAL|COMMUNICATION/.test(e.predefinedType ?? "") ||
    SEM_ENERGIA.test(norm(`${tipoDe(e)} ${e.name}`))
  )
    return false;
  if (IFC_ELETRICOS.has(e.ifcType)) return true;
  return (
    IFC_GENERICOS.has(e.ifcType) &&
    PALAVRA_ELETRICA.test(norm(`${tipoDe(e)} ${e.name}`))
  );
}

/** Pontos elétricos do IFC, agrupados por categoria e tipo. */
export function ocorrenciasIfc(
  elements: ElementInfo[],
  cs: CoordinateSystem,
  levels: StoreyLevel[],
): Ocorrencia[] {
  const out: Ocorrencia[] = [];
  for (const e of elements) {
    if (!e.bbox || !ehPontoEletricoIfc(e)) continue;
    const c: Vec3 = [
      (e.bbox.min[0] + e.bbox.max[0]) / 2,
      (e.bbox.min[1] + e.bbox.max[1]) / 2,
      (e.bbox.min[2] + e.bbox.max[2]) / 2,
    ];
    const q = cs.worldToIfc(c);
    const floor = levelBelow(levels, c[1]);
    // Peças alongadas (luminárias lineares): o eixo maior na planta dá a rotação.
    const q1 = cs.worldToIfc([e.bbox.max[0], c[1], c[2]]);
    const q2 = cs.worldToIfc([c[0], c[1], e.bbox.max[2]]);
    const ax = Math.hypot(q1[0] - q[0], q1[1] - q[1]);
    const az = Math.hypot(q2[0] - q[0], q2[1] - q[1]);
    const rot =
      az > ax * 1.5
        ? Math.atan2(q2[1] - q[1], q2[0] - q[0])
        : ax > az * 1.5
          ? Math.atan2(q1[1] - q[1], q1[0] - q[0])
          : 0;
    out.push({
      key: e.globalId,
      grupo: `ifc:${e.ifcType}|${tipoDe(e)}`,
      origem: "ifc",
      centro: [q[0], q[1]],
      rot: r3(rot),
      storey: storeyAt(floor + 0.01, levels) ?? e.storey,
      alturaIfc: Math.round(((c[1] - floor) * 1000) / 10) * 10,
      elemento: e.expressID,
    });
  }
  return out;
}

function levelBelow(levels: StoreyLevel[], y: number): number {
  const lv = [...levels]
    .filter((l) => l.level <= y + 0.05)
    .sort((a, b) => b.level - a.level)[0];
  return lv ? lv.level : 0;
}

const IFC_LABEL: Record<string, string> = {
  IFCOUTLET: "Tomada",
  IFCSWITCHINGDEVICE: "Interruptor",
  IFCELECTRICAPPLIANCE: "Equipamento elétrico",
  IFCJUNCTIONBOX: "Caixa de passagem",
  IFCELECTRICDISTRIBUTIONBOARD: "Quadro",
  IFCLIGHTFIXTURE: "Luminária",
  IFCLAMP: "Lâmpada",
};

/** Nome legível do grupo. */
export function nomeGrupo(key: string): string {
  if (key.startsWith("ifc:")) {
    const [t, tipo] = key.slice(4).split("|");
    return `${IFC_LABEL[t] ?? t.replace(/^IFC/, "")}${tipo ? ` · ${tipo}` : ""}`;
  }
  if (key.startsWith("blk:")) return key.slice(4);
  return "Símbolo recortado";
}

// ---- DWG: blocos ----------------------------------------------------------------------------------

/** Centro e limites de um conjunto de linhas do fundo (sistema do desenho). */
function boundsOfLines(
  u: Underlay,
  lines: number[],
): { min: P2; max: P2 } | null {
  let min: P2 = [Infinity, Infinity];
  let max: P2 = [-Infinity, -Infinity];
  for (const li of lines) {
    const p = u.lines[li]?.p;
    if (!p) continue;
    for (let i = 0; i < p.length; i += 2) {
      min = [Math.min(min[0], p[i]), Math.min(min[1], p[i + 1])];
      max = [Math.max(max[0], p[i]), Math.max(max[1], p[i + 1])];
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Nome do bloco sem o sufixo da exportação do Revit ("Família - Tipo-<id>-<vista>"): as cópias do
 * mesmo tipo viram um grupo só.
 */
export function nomeBloco(nome: string): string {
  const m = /^(.+ - .+?)-(?:\d{4,}|V\d+)-(.+)$/.exec(nome);
  return (m ? m[1] : nome).trim();
}

/** Maior lado de um bloco que ainda é símbolo de ponto ou luminária (m); maiores são xref, carimbo. */
const LADO_MAX_PONTO = 2.5;

const NAO_ELETRICO =
  /agua|esgoto|afria|aquente|agsto|hidr|sanit|\bgas\b|dreno|ralo|registro|cadeira|mesa|sofa|porta|janela|\bdoor|window|chair|table|guarda-corpo|parede/;

/** O nome (ou a camada) do bloco indica um ponto elétrico. */
export function blocoEletrico(nome: string, camada = ""): boolean {
  const t = norm(nome);
  if (NAO_ELETRICO.test(t) || SEM_ENERGIA.test(t)) return false;
  return (
    PALAVRA_ELETRICA.test(t) ||
    sugerirElemento(nome) !== null ||
    /eletric|electric/.test(norm(camada))
  );
}

/** Blocos do fundo que são símbolos de ponto (pequenos), com o nome limpo. */
function blocosDePonto(
  u: Underlay,
): { ins: UnderlayInsert; nome: string; b: { min: P2; max: P2 } }[] {
  const out: { ins: UnderlayInsert; nome: string; b: { min: P2; max: P2 } }[] =
    [];
  for (const ins of u.inserts ?? []) {
    const b = boundsOfLines(u, ins.lines);
    if (
      !b ||
      Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) > LADO_MAX_PONTO
    )
      continue;
    out.push({ ins, nome: nomeBloco(ins.name), b });
  }
  return out;
}

/**
 * Blocos inseridos nos fundos DWG: um grupo por nome de bloco (vale para todos os pavimentos). Sem
 * `todos`, só os de nome elétrico e os grupos em `manter` (já escolhidos).
 */
export function ocorrenciasBlocos(
  underlays: Underlay[],
  opts: { todos?: boolean; manter?: Set<string> } = {},
): Ocorrencia[] {
  const out: Ocorrencia[] = [];
  for (const u of underlays) {
    const T = underlayTransform(u);
    for (const { ins, nome, b } of blocosDePonto(u)) {
      const grupo = `blk:${nome}`;
      if (
        !opts.todos &&
        !opts.manter?.has(grupo) &&
        !blocoEletrico(nome, u.layers[ins.l]?.name)
      )
        continue;
      const c = T((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2);
      out.push({
        key: `blk:${u.id}:${nome}:${r3(ins.p[0])},${r3(ins.p[1])}`,
        grupo,
        origem: "bloco",
        centro: [r3(c[0]), r3(c[1])],
        rot: ins.r + u.rotation,
        storey: u.storey,
        underlay: u.id,
        lines: ins.lines,
        texts: ins.texts,
        ...(ins.attribs ? { attribs: ins.attribs } : {}),
      });
    }
  }
  return out;
}

/** Quantos blocos de ponto ficaram de fora por não terem nome elétrico. */
export function blocosNaoEletricos(underlays: Underlay[]): number {
  let n = 0;
  for (const u of underlays)
    for (const { ins, nome } of blocosDePonto(u))
      if (!blocoEletrico(nome, u.layers[ins.l]?.name)) n++;
  return n;
}

export function blocoEm(
  underlays: Underlay[],
  storey: string,
  p: P2,
  folga = 0.05,
): string | null {
  let best: { name: string; area: number } | null = null;
  for (const u of underlays) {
    if (u.storey !== storey) continue;
    const T = underlayTransform(u);
    for (const ins of u.inserts ?? []) {
      const b = boundsOfLines(u, ins.lines);
      if (!b) continue;
      const pts = [
        T(b.min[0], b.min[1]),
        T(b.max[0], b.min[1]),
        T(b.max[0], b.max[1]),
        T(b.min[0], b.max[1]),
      ];
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      if (
        p[0] < Math.min(...xs) - folga ||
        p[0] > Math.max(...xs) + folga ||
        p[1] < Math.min(...ys) - folga ||
        p[1] > Math.max(...ys) + folga
      )
        continue;
      if (Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) > LADO_MAX_PONTO)
        continue; // blocos grandes (mobiliário, xref, carimbo) não são pontos
      const area = (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]);
      if (!best || area < best.area) best = { name: nomeBloco(ins.name), area };
    }
  }
  return best?.name ?? null;
}

// ---- DWG: símbolos explodidos (reconhecimento pelas linhas) ---------------------------------------

/** Segmentos das linhas do fundo (sistema do desenho), com a linha de origem. */
function segmentsOf(
  u: Underlay,
  only?: (li: number) => boolean,
): { a: P2; b: P2; li: number }[] {
  const out: { a: P2; b: P2; li: number }[] = [];
  for (const [li, ln] of u.lines.entries()) {
    if (!u.layers[ln.l]?.visible || (only && !only(li))) continue;
    for (let i = 0; i + 3 < ln.p.length; i += 2)
      out.push({
        a: [ln.p[i], ln.p[i + 1]],
        b: [ln.p[i + 2], ln.p[i + 3]],
        li,
      });
  }
  return out;
}

/**
 * Recorta o símbolo dentro de uma janela da planta (coordenadas do projeto): as linhas inteiramente
 * dentro dela, em coordenadas locais centradas. Null se não houver linhas.
 */
export function recortarSimbolo(
  u: Underlay,
  a: P2,
  b: P2,
): { simbolo: SimboloRecortado; miniatura: number[][]; centro: P2 } | null {
  const T = underlayTransform(u);
  const lo: P2 = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  const hi: P2 = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const inside = (x: number, y: number) => {
    const [X, Y] = T(x, y);
    return X >= lo[0] && X <= hi[0] && Y >= lo[1] && Y <= hi[1];
  };
  const lines = u.lines
    .map((ln, li) => ({ ln, li }))
    .filter(
      ({ ln }) =>
        u.layers[ln.l]?.visible &&
        ln.p.every((_, i) => i % 2 || inside(ln.p[i], ln.p[i + 1])),
    );
  if (!lines.length) return null;
  let min: P2 = [Infinity, Infinity];
  let max: P2 = [-Infinity, -Infinity];
  for (const { ln } of lines)
    for (let i = 0; i < ln.p.length; i += 2) {
      min = [Math.min(min[0], ln.p[i]), Math.min(min[1], ln.p[i + 1])];
      max = [Math.max(max[0], ln.p[i]), Math.max(max[1], ln.p[i + 1])];
    }
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const segs: number[] = [];
  const miniatura: number[][] = [];
  for (const { ln } of lines) {
    const pl: number[] = [];
    for (let i = 0; i < ln.p.length; i += 2)
      pl.push(r4(ln.p[i] - cx), r4(ln.p[i + 1] - cy));
    miniatura.push(pl);
    for (let i = 0; i + 3 < pl.length; i += 2)
      segs.push(pl[i], pl[i + 1], pl[i + 2], pl[i + 3]);
  }
  return { simbolo: { underlay: u.id, segs }, miniatura, centro: T(cx, cy) };
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Distância de um ponto a um segmento. */
function distSeg(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  const t = L2
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Grade de segmentos para busca por vizinhança. */
class SegGrid {
  private cells = new Map<string, number[]>();
  constructor(
    readonly segs: { a: P2; b: P2; li: number }[],
    private cell: number,
  ) {
    segs.forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / cell);
      const x1 = Math.floor(Math.max(s.a[0], s.b[0]) / cell);
      const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / cell);
      const y1 = Math.floor(Math.max(s.a[1], s.b[1]) / cell);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return; // linhas muito longas (paredes): fora do símbolo
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const k = `${x},${y}`;
          const l = this.cells.get(k);
          if (l) l.push(i);
          else this.cells.set(k, [i]);
        }
    });
  }
  near(p: P2): number[] {
    const x = Math.floor(p[0] / this.cell);
    const y = Math.floor(p[1] / this.cell);
    const out: number[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        out.push(...(this.cells.get(`${x + i},${y + j}`) ?? []));
    return out;
  }
  /** Segmento mais próximo do ponto dentro da tolerância. */
  hit(p: P2, tol: number): number {
    let best = -1;
    let bd = tol;
    for (const i of this.near(p)) {
      const d = distSeg(p, this.segs[i].a, this.segs[i].b);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }
}

/**
 * Acha no fundo todas as ocorrências do símbolo recortado, em qualquer rotação e espelhadas.
 * Cada segmento do símbolo é conferido em três pontos (pontas e meio), o que tolera círculos e
 * arcos divididos de outro jeito; e o lugar não pode ter linhas a mais dentro do símbolo.
 */
export function acharSimbolo(
  u: Underlay,
  simbolo: SimboloRecortado,
  grupo: string,
  excluir?: Set<number>,
): Ocorrencia[] {
  const tpl: [P2, P2][] = [];
  for (let i = 0; i + 3 < simbolo.segs.length; i += 4)
    tpl.push([
      [simbolo.segs[i], simbolo.segs[i + 1]],
      [simbolo.segs[i + 2], simbolo.segs[i + 3]],
    ]);
  if (tpl.length < 2) return [];
  const xs = tpl.flatMap(([a, b]) => [a[0], b[0]]);
  const ys = tpl.flatMap(([a, b]) => [a[1], b[1]]);
  const size = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  );
  if (size <= 0) return [];
  const tol = Math.max(0.004, size * 0.03);
  const len = (s: [P2, P2]) => Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]);
  const anchor = tpl.reduce((m, s) => (len(s) > len(m) ? s : m), tpl[0]);
  const L = len(anchor);
  if (L < tol * 2) return [];
  const segs = segmentsOf(u, excluir ? (li) => !excluir.has(li) : undefined);
  const grid = new SegGrid(segs, Math.max(size, tol * 4));
  const T = underlayTransform(u);
  const found: { c: P2; rot: number; lines: Set<number> }[] = [];
  const tplMid = tpl.map(([a, b]): [P2, P2, P2] => [
    a,
    [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    b,
  ]);
  const angA = Math.atan2(
    anchor[1][1] - anchor[0][1],
    anchor[1][0] - anchor[0][0],
  );
  for (const s of segs) {
    const sl = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    if (Math.abs(sl - L) > tol) continue;
    for (const [p0, p1] of [
      [s.a, s.b],
      [s.b, s.a],
    ] as [P2, P2][]) {
      for (const mirror of [1, -1]) {
        // Transformação: espelho em X (local), rotação e translação que levam a âncora a (p0, p1).
        const aA =
          mirror === 1
            ? angA
            : Math.atan2(
                anchor[1][1] - anchor[0][1],
                -(anchor[1][0] - anchor[0][0]),
              );
        const rot = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) - aA;
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        const a0: P2 = [anchor[0][0] * mirror, anchor[0][1]];
        const tx = p0[0] - (c * a0[0] - sn * a0[1]);
        const ty = p0[1] - (sn * a0[0] + c * a0[1]);
        const map = (q: P2): P2 => {
          const x = q[0] * mirror;
          return [c * x - sn * q[1] + tx, sn * x + c * q[1] + ty];
        };
        const center = map([0, 0]);
        if (
          found.some(
            (f) => Math.hypot(f.c[0] - center[0], f.c[1] - center[1]) < tol * 3,
          )
        )
          continue;
        const used = new Set<number>();
        let ok = true;
        for (const pts of tplMid) {
          for (const q of pts) {
            const h = grid.hit(map(q), tol);
            if (h < 0) {
              ok = false;
              break;
            }
            used.add(h);
          }
          if (!ok) break;
        }
        if (!ok) continue;
        // Nada a mais dentro do símbolo (evita achar o símbolo dentro de outro maior).
        let extra = 0;
        for (const i of grid.near(center)) {
          if (used.has(i)) continue;
          const sg = segs[i];
          const mid: P2 = [(sg.a[0] + sg.b[0]) / 2, (sg.a[1] + sg.b[1]) / 2];
          if (Math.hypot(mid[0] - center[0], mid[1] - center[1]) > size * 0.45)
            continue;
          if (tplMid.some(([a, , b]) => distSeg(mid, map(a), map(b)) <= tol))
            continue;
          extra++;
        }
        if (extra > Math.max(1, tpl.length * 0.2)) continue;
        found.push({
          c: center,
          rot: rot * mirror,
          lines: new Set([...used].map((i) => segs[i].li)),
        });
      }
    }
  }
  return found.map((f) => {
    const c = T(f.c[0], f.c[1]);
    return {
      key: `sym:${u.id}:${r3(f.c[0])},${r3(f.c[1])}`,
      grupo,
      origem: "simbolo" as const,
      centro: [r3(c[0]), r3(c[1])] as P2,
      rot: f.rot + u.rotation,
      storey: u.storey,
      underlay: u.id,
      lines: [...f.lines],
      texts: [],
    };
  });
}

// ---- Todas as ocorrências -----------------------------------------------------------------------

/** Todas as ocorrências: IFC, blocos e símbolos recortados (um elemento entra num grupo só). */
export function todasOcorrencias(
  elements: ElementInfo[],
  underlays: Underlay[],
  estado: EletricaExterna,
  cs: CoordinateSystem,
  levels: StoreyLevel[],
  opts: { todosBlocos?: boolean } = {},
): Ocorrencia[] {
  const manter = new Set(
    estado.grupos.filter((g) => g.componentId).map((g) => g.key),
  );
  const blocos = ocorrenciasBlocos(underlays, {
    todos: opts.todosBlocos,
    manter,
  });
  const out = [...ocorrenciasIfc(elements, cs, levels), ...blocos];
  // Linhas que já são de blocos de ponto não entram nos símbolos explodidos (as de blocos grandes,
  // como a base de cozinha vinda por xref, entram).
  const emBloco = new Map<string, Set<number>>();
  for (const u of underlays)
    emBloco.set(
      u.id,
      new Set(blocosDePonto(u).flatMap(({ ins }) => ins.lines)),
    );
  const vistos = new Map<string, Set<number>>();
  for (const g of estado.grupos) {
    if (g.origem !== "simbolo" || !g.simbolo) continue;
    for (const u of underlays) {
      const ex = new Set([
        ...(emBloco.get(u.id) ?? []),
        ...(vistos.get(u.id) ?? []),
      ]);
      // Símbolo desenhado embaixo de um bloco de ponto (mesmo lugar): fica o bloco.
      const occ = acharSimbolo(u, g.simbolo, g.key, ex).filter(
        (o) =>
          !blocos.some(
            (b) =>
              b.underlay === u.id &&
              Math.hypot(b.centro[0] - o.centro[0], b.centro[1] - o.centro[1]) <
                0.15,
          ),
      );
      const v = vistos.get(u.id) ?? new Set<number>();
      for (const o of occ) for (const li of o.lines ?? []) v.add(li);
      vistos.set(u.id, v);
      out.push(...occ);
    }
  }
  for (const u of underlays) {
    const notas = notasDosPontos(
      u,
      out.filter((o) => o.underlay === u.id),
    );
    for (const o of out) {
      const n = notas.get(o.key);
      if (n) o.nota = n;
    }
  }
  return out;
}

// ---- DWG: notas ligadas aos pontos ----------------------------------------------------------------

const NUM = "(\\d+(?:[.,]\\d+)?)";

/** Lê altura, potência e tensão do texto de uma nota. */
export function lerNota(texto: string): NotaPonto {
  const t = texto.replace(/\s+/g, " ");
  const n = (v: string) => Number(v.replace(",", "."));
  const out: NotaPonto = { texto: t.trim() };
  const h = new RegExp(`\\bh\\s*=\\s*${NUM}\\s*(mm|cm|m)?\\b`, "i").exec(t);
  if (h) {
    const v = n(h[1]);
    const u = (h[2] ?? (v < 10 ? "m" : "cm")).toLowerCase();
    out.altura = Math.round(v * (u === "m" ? 1000 : u === "cm" ? 10 : 1));
  }
  const p = new RegExp(`\\bP\\s*=\\s*${NUM}\\s*(k?)(W|VA)\\b`, "i").exec(t);
  if (p) out.potencia = Math.round(n(p[1]) * (p[2] ? 1000 : 1));
  const v = /\b(110|115|127|220|230|380|440)\s*V\b/i.exec(t);
  if (v) out.tensao = Number(v[1]);
  if (/trif|\b3f\b|\b3~|3p\+/i.test(norm(t))) out.trifasico = true;
  return out;
}

const EH_NOTA = /\bh\s*=\s*\d|\bP\s*=\s*\d|\b\d{3}\s*V\b|trif|monof|bifas/i;
const NOTA_ELETRICA = /eletric|electric|\d\s*k?(w|va)\b|\b\d{3}\s*v\b/i;

/**
 * Notas de texto ligadas aos pontos por uma chamada (linha da caixa da nota até o símbolo), como
 * nas plantas de pontos de cozinha: "Elétrica P=2KW / h=0,50m / 220V - mono".
 */
export function notasDosPontos(
  u: Underlay,
  ocorrencias: Ocorrencia[],
): Map<string, NotaPonto> {
  const res = new Map<string, NotaPonto>();
  if (!ocorrencias.length) return res;
  const T = underlayTransform(u);
  const tx = u.texts;
  // 1) Agrupa os textos em notas: mesma camada, empilhados.
  const usado = new Set<number>();
  const notas: { idx: number[]; min: P2; max: P2; l: number }[] = [];
  for (let i = 0; i < tx.length; i++) {
    if (usado.has(i) || !EH_NOTA.test(tx[i].t)) continue;
    const idx = [i];
    usado.add(i);
    for (let k = 0; k < idx.length; k++) {
      const a = tx[idx[k]];
      for (let j = 0; j < tx.length; j++) {
        if (usado.has(j) || tx[j].l !== a.l) continue;
        const b = tx[j];
        const h = Math.max(a.h, b.h);
        if (
          Math.abs(b.p[0] - a.p[0]) <= 3 * h &&
          Math.abs(b.p[1] - a.p[1]) <= 2.2 * h
        ) {
          idx.push(j);
          usado.add(j);
        }
      }
    }
    idx.sort((a, b) => tx[b].p[1] - tx[a].p[1] || tx[a].p[0] - tx[b].p[0]);
    const texto = idx.map((j) => tx[j].t).join(" ");
    if (!NOTA_ELETRICA.test(norm(texto))) continue;
    let min: P2 = [Infinity, Infinity];
    let max: P2 = [-Infinity, -Infinity];
    for (const j of idx) {
      const t = tx[j];
      const w = t.t.length * t.h * 0.6;
      const x0 = t.a === 1 ? t.p[0] - w / 2 : t.a === 2 ? t.p[0] - w : t.p[0];
      min = [Math.min(min[0], x0), Math.min(min[1], t.p[1])];
      max = [Math.max(max[0], x0 + w), Math.max(max[1], t.p[1] + t.h)];
    }
    notas.push({ idx, min, max, l: tx[i].l });
  }
  if (!notas.length) return res;
  // 2) Caixa da nota (a menor polilinha que contém os textos) e chamadas que saem dela.
  const ends = (p: number[]): [P2, P2] => [
    [p[0], p[1]],
    [p[p.length - 2], p[p.length - 1]],
  ];
  const dentro = (q: P2, min: P2, max: P2, f: number) =>
    q[0] >= min[0] - f &&
    q[0] <= max[0] + f &&
    q[1] >= min[1] - f &&
    q[1] <= max[1] + f;
  // Limites de cada linha, para olhar só as que estão perto de cada nota.
  const bb = new Float64Array(u.lines.length * 4);
  u.lines.forEach((ln, li) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i < ln.p.length; i += 2) {
      x0 = Math.min(x0, ln.p[i]);
      y0 = Math.min(y0, ln.p[i + 1]);
      x1 = Math.max(x1, ln.p[i]);
      y1 = Math.max(y1, ln.p[i + 1]);
    }
    bb.set([x0, y0, x1, y1], li * 4);
  });
  let linhas: { ln: Underlay["lines"][number]; li: number }[] = [];
  const proximas = (q: P2, f: number) =>
    linhas.filter(({ ln }) =>
      ends(ln.p).some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) <= f),
    );
  const ALCANCE = 4; // m: caixa da nota e chamadas ficam perto dela
  for (const nota of notas) {
    const h = tx[nota.idx[0]].h;
    linhas = [];
    for (let li = 0; li < u.lines.length; li++)
      if (
        u.layers[u.lines[li].l]?.visible &&
        bb[li * 4 + 2] >= nota.min[0] - ALCANCE &&
        bb[li * 4] <= nota.max[0] + ALCANCE &&
        bb[li * 4 + 3] >= nota.min[1] - ALCANCE &&
        bb[li * 4 + 1] <= nota.max[1] + ALCANCE
      )
        linhas.push({ ln: u.lines[li], li });
    let caixa: { min: P2; max: P2; li: number } | null = null;
    for (const { ln, li } of linhas) {
      if (ln.p.length < 6) continue;
      let min: P2 = [Infinity, Infinity];
      let max: P2 = [-Infinity, -Infinity];
      for (let i = 0; i < ln.p.length; i += 2) {
        min = [Math.min(min[0], ln.p[i]), Math.min(min[1], ln.p[i + 1])];
        max = [Math.max(max[0], ln.p[i]), Math.max(max[1], ln.p[i + 1])];
      }
      if (max[0] - min[0] > 3 || max[1] - min[1] > 3) continue;
      if (!dentro(nota.min, min, max, h) || !dentro(nota.max, min, max, 2 * h))
        continue;
      const area = (max[0] - min[0]) * (max[1] - min[1]);
      if (
        !caixa ||
        area < (caixa.max[0] - caixa.min[0]) * (caixa.max[1] - caixa.min[1])
      )
        caixa = { min, max, li };
    }
    const min = caixa?.min ?? [nota.min[0] - h, nota.min[1] - h];
    const max = caixa?.max ?? [nota.max[0] + h, nota.max[1] + h];
    const tol = Math.max(h * 0.6, 0.01);
    const naBorda = (q: P2) =>
      dentro(q, min, max, tol) && !dentro(q, min, max, -tol);
    const dados = lerNota(nota.idx.map((j) => tx[j].t).join(" "));
    for (const { ln, li } of linhas) {
      if (li === caixa?.li || ln.p.length > 8) continue;
      const [e0, e1] = ends(ln.p);
      let far: P2 | null =
        naBorda(e0) && !dentro(e1, min, max, tol)
          ? e1
          : naBorda(e1) && !dentro(e0, min, max, tol)
            ? e0
            : null;
      if (!far) continue;
      // Segue a chamada por até 4 trechos encadeados.
      let prev = li;
      for (let hop = 0; hop < 4 && far; hop++) {
        const P = T(far[0], far[1]);
        let best: Ocorrencia | null = null;
        let bd = 0.3;
        for (const o of ocorrencias) {
          const d = Math.hypot(o.centro[0] - P[0], o.centro[1] - P[1]);
          if (d < bd) {
            bd = d;
            best = o;
          }
        }
        if (best) {
          if (!res.has(best.key)) res.set(best.key, dados);
          break;
        }
        const f: P2 = far;
        const next = proximas(f, 0.005).find(
          ({ li: k, ln: l2 }) => k !== prev && l2.p.length <= 8,
        );
        if (!next) break;
        const [a, b] = ends(next.ln.p);
        far = Math.hypot(a[0] - f[0], a[1] - f[1]) <= 0.005 ? b : a;
        prev = next.li;
      }
    }
  }
  return res;
}

/** Grupos encontrados (com os que já estão no projeto) e as quantidades. */
export function gruposComContagem(
  ocorrencias: Ocorrencia[],
  estado: EletricaExterna,
  sugerir: (nome: string, origem: OrigemExterna) => string | null,
): (GrupoExterno & { n: number })[] {
  const n = new Map<string, number>();
  for (const o of ocorrencias) n.set(o.grupo, (n.get(o.grupo) ?? 0) + 1);
  const byKey = new Map(estado.grupos.map((g) => [g.key, g]));
  const out: (GrupoExterno & { n: number })[] = [];
  for (const [key, count] of n) {
    const g = byKey.get(key);
    const origem: OrigemExterna = key.startsWith("ifc:")
      ? "ifc"
      : key.startsWith("blk:")
        ? "bloco"
        : "simbolo";
    const nome = g?.nome ?? nomeGrupo(key);
    out.push({
      ...(g ?? {
        key,
        origem,
        nome,
        componentId: sugerir(nome, origem),
        altura: null,
      }),
      n: count,
    });
  }
  for (const g of estado.grupos)
    if (!n.has(g.key) && g.origem === "simbolo") out.push({ ...g, n: 0 });
  return out.sort(
    (a, b) =>
      a.origem.localeCompare(b.origem) ||
      b.n - a.n ||
      a.nome.localeCompare(b.nome, "pt-BR"),
  );
}

/** Sugestão do elemento do app pelo nome do grupo/bloco. */
export function sugerirElemento(nome: string): string | null {
  const t = norm(nome);
  if (/interruptor|switch|\bint[_\s-]|\bint\d|\binterr/.test(t)) {
    if (/paralel|three|3[\s-]?way|\b3w\b/.test(t))
      return "interruptor-paralelo";
    if (/intermedi|four|4[\s-]?way|\b4w\b/.test(t))
      return "interruptor-intermediario";
    if (/bipolar/.test(t)) return "interruptor-bipolar";
    return "interruptor-simples";
  }
  if (/^ifc:ifc(lightfixture|lamp)/.test(t) || PALAVRA_LUMINARIA.test(t)) {
    if (/emergencia|emergency|\bbloco autonomo/.test(t)) return "emergencia";
    if (/arandela|wall ?light|balizador/.test(t)) return "arandela";
    if (/linear|perfil|fita|tubular|calha|\b1[,.]?2\s?m\b|1200/.test(t))
      return "lum-linear-1200";
    if (/embutir|recessed|painel|panel|600\s?x\s?600|60\s?x\s?60|625/.test(t))
      return "lum-embutir-6060";
    return "lum-sobrepor-300";
  }
  if (
    /\btue\b|forca|\bpf\b|ar[\s-]?cond|chuveiro|industrial|20\s?a\b|32\s?a\b/.test(
      t,
    )
  )
    return /industrial|3p|trifas/.test(t) ? "tomada-industrial" : "ponto-forca";
  if (/piso|floor/.test(t) && /tomada|socket|outlet|tug/.test(t))
    return "tomada-piso";
  if (/tomada|socket|outlet|receptacle|\btug\b|2p\+?t/.test(t)) {
    if (/alta|high/.test(t)) return "tomada-alta";
    if (/media|medium/.test(t)) return "tomada-media";
    return "tomada-baixa";
  }
  if (/quadro|\bqd|board|panel/.test(t)) return "quadro-distribuicao";
  if (/^ifc:ifcoutlet|^tomada\b/.test(t)) return "tomada-baixa";
  if (/^interruptor\b/.test(t)) return "interruptor-simples";
  return null;
}

// ---- Plano e criação dos pontos -----------------------------------------------------------------

/** Potência escrita no nome do tipo ("Downlight LED 12W", "Painel 40 W"), em W. */
export function potenciaDoNome(nome: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(k?)w\b/i.exec(nome);
  if (!m) return null;
  const v = Number(m[1].replace(",", ".")) * (m[2] ? 1000 : 1);
  return v > 0 ? Math.round(v * 10) / 10 : null;
}

/** Potência num atributo do bloco (POT, POTENCIA, POWER, W). */
export function potenciaDosAtributos(
  attribs: Record<string, string> | undefined,
): number | null {
  if (!attribs) return null;
  for (const [k, v] of Object.entries(attribs)) {
    if (!/^(pot|potencia|potência|power|w|watts?)$/i.test(k.trim())) continue;
    const p = potenciaDoNome(/w\b/i.test(v) ? v : `${v} W`);
    if (p) return p;
  }
  return null;
}

/** Potência do item: a do grupo, da nota, do atributo ou do nome do tipo (W); null = a padrão. */
export function potenciaDe(
  o: Ocorrencia,
  g: Pick<GrupoExterno, "potencia" | "nome">,
): number | null {
  return (
    g.potencia ??
    o.nota?.potencia ??
    potenciaDosAtributos(o.attribs) ??
    potenciaDoNome(g.nome)
  );
}

export interface PlanoExterno {
  ocorrencia: Ocorrencia;
  def: ComponentDef;
  /** Potência do item (W), quando vier do grupo, da nota, do atributo ou do nome. */
  potencia?: number;
  /** Itens de teto: referência no forro. */
  ceiling?: CeilingMount;
  situacao: "nova" | "mantida" | "movida";
  position: Vec3;
  rotation: number;
  height: number;
  refLevel: number;
  storey: string | null;
  naParede: boolean;
}

/** Altura lida dos atributos do bloco (ALTURA, ALT, H, HEIGHT): em m ou mm. */
export function alturaDosAtributos(
  attribs: Record<string, string> | undefined,
): number | null {
  if (!attribs) return null;
  for (const [k, v] of Object.entries(attribs)) {
    if (!/^(h|alt|altura|height|hm|h_?montagem)$/i.test(k.trim())) continue;
    const n = Number(v.replace(/[^\d.,-]/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) continue;
    return Math.round(n < 10 ? n * 1000 : n);
  }
  return null;
}

/** Face de parede mais próxima na planta: ponto na face e normal (da parede para o símbolo). */
export function faceMaisProxima(
  c: P2,
  paredes: [P2, P2][],
  maxDist = 0.4,
): { ponto: P2; dir: P2; dist: number } | null {
  let best: { ponto: P2; dir: P2; dist: number } | null = null;
  for (const [a, b] of paredes) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    if (L2 < 0.04) continue; // menos de 20 cm: não é face de parede
    const t = ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / L2;
    if (t < -0.02 || t > 1.02) continue;
    const q: P2 = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(c[0] - q[0], c[1] - q[1]);
    if (d > maxDist || (best && best.dist <= d)) continue;
    const L = Math.sqrt(L2);
    let n: P2 = [-dy / L, dx / L];
    if ((c[0] - q[0]) * n[0] + (c[1] - q[1]) * n[1] < 0) n = [-n[0], -n[1]];
    best = { ponto: q, dir: n, dist: d };
  }
  return best;
}

/** Faces de parede dos fundos (camadas de parede) e das paredes do IFC, na planta, por pavimento. */
export function paredesDaPlanta(
  underlays: Underlay[],
  storey: string | null,
  ifcWalls: [P2, P2][] = [],
): [P2, P2][] {
  const out: [P2, P2][] = [...ifcWalls];
  for (const u of underlays) {
    if (u.storey !== storey) continue;
    const T = underlayTransform(u);
    for (const ln of u.lines) {
      if (!u.layers[ln.l]?.wall) continue;
      for (let i = 0; i + 3 < ln.p.length; i += 2)
        out.push([T(ln.p[i], ln.p[i + 1]), T(ln.p[i + 2], ln.p[i + 3])]);
    }
  }
  return out;
}

/** Faces das paredes do IFC (caixas finas) na planta, para um pavimento (nível em Y da cena). */
export function facesParedesIfc(
  walls: ElementInfo[],
  cs: CoordinateSystem,
  floorY: number,
): [P2, P2][] {
  const out: [P2, P2][] = [];
  for (const w of walls) {
    const b = w.bbox;
    if (!b || b.min[1] > floorY + 1.5 || b.max[1] < floorY + 0.5) continue;
    const dx = b.max[0] - b.min[0];
    const dz = b.max[2] - b.min[2];
    if (Math.min(dx, dz) > 0.5 || Math.max(dx, dz) < 0.3) continue;
    const pl = (x: number, z: number): P2 => {
      const q = cs.worldToIfc([x, floorY, z]);
      return [q[0], q[1]];
    };
    if (dx < dz) {
      out.push(
        [pl(b.min[0], b.min[2]), pl(b.min[0], b.max[2])],
        [pl(b.max[0], b.min[2]), pl(b.max[0], b.max[2])],
      );
    } else {
      out.push(
        [pl(b.min[0], b.min[2]), pl(b.max[0], b.min[2])],
        [pl(b.min[0], b.max[2]), pl(b.max[0], b.max[2])],
      );
    }
  }
  return out;
}

/** Rotação do ponto (em torno de Y) para a normal da parede, a partir da direção na planta. */
function rotacaoDaPlanta(cs: CoordinateSystem, c: P2, dir: P2): number {
  const w0 = cs.ifcToWorld([c[0], c[1], 0]);
  const w1 = cs.ifcToWorld([c[0] + dir[0], c[1] + dir[1], 0]);
  return Math.atan2(w1[0] - w0[0], w1[2] - w0[2]);
}

/**
 * Planeja os pontos para as ocorrências dos grupos com elemento escolhido, comparando com os
 * vínculos gravados (revisão): novas, mantidas e movidas (> 5 cm); e as removidas.
 */
export function planejarExternos(
  ocorrencias: Ocorrencia[],
  estado: EletricaExterna,
  grupos: GrupoExterno[],
  defs: (id: string) => ComponentDef | undefined,
  levels: StoreyLevel[],
  cs: CoordinateSystem,
  paredes: (storey: string | null) => [P2, P2][],
  /** Plano de referência (Y da cena) de um item de teto: face do forro ou da laje no modelo. */
  teto?: (def: ComponentDef, x: number, z: number, floorY: number) => number,
): {
  planos: PlanoExterno[];
  removidas: { key: string; vinculo: VinculoExterno }[];
} {
  const byKey = new Map(grupos.map((g) => [g.key, g]));
  const planos: PlanoExterno[] = [];
  const vistos = new Set<string>();
  const facesCache = new Map<string | null, [P2, P2][]>();
  for (const o of ocorrencias) {
    vistos.add(o.key);
    const g = byKey.get(o.grupo);
    const base = g?.componentId ? defs(g.componentId) : undefined;
    if (!g || !base) continue;
    const h =
      g.altura ??
      (o.origem === "ifc" ? o.alturaIfc : alturaDosAtributos(o.attribs)) ??
      o.nota?.altura ??
      base.defaultHeight;
    const asm = supportsAssembly(base) ? defaultAssembly(base) : null;
    const def =
      (asm && base.mounting === "parede"
        ? defs(componentForAssembly(asm, h))
        : undefined) ?? base;
    const refLevel = levels.find((l) => l.name === o.storey)?.level ?? 0;
    let centro = o.centro;
    let rotation = rotacaoDaPlanta(cs, o.centro, [
      -Math.sin(o.rot),
      Math.cos(o.rot),
    ]);
    let naParede = false;
    if (def.mounting === "parede") {
      if (!facesCache.has(o.storey))
        facesCache.set(o.storey, paredes(o.storey));
      const f = faceMaisProxima(o.centro, facesCache.get(o.storey)!);
      if (f) {
        const prof = (def.size[1] ?? 50) / 2000;
        centro = [f.ponto[0] + f.dir[0] * prof, f.ponto[1] + f.dir[1] * prof];
        rotation = rotacaoDaPlanta(cs, f.ponto, f.dir);
        naParede = true;
      }
    }
    const w = cs.ifcToWorld([centro[0], centro[1], 0]);
    let y = refLevel + h / 1000;
    let height = def.mounting === "parede" ? h : def.defaultHeight;
    let ref = refLevel;
    let ceiling: CeilingMount | undefined;
    if (def.mounting === "teto") {
      // Teto: no forro (ou laje) do modelo; a altura da tabela é o afastamento abaixo dele.
      ceiling = { ...DEFAULT_CEILING };
      ref =
        teto?.(def, w[0], w[2], refLevel) ??
        refLevel + DEFAULT_CEILING.level / 1000;
      const doIfc =
        o.origem === "ifc" && o.alturaIfc != null
          ? Math.max(
              0,
              Math.round(
                (ref - refLevel - o.alturaIfc / 1000 - def.size[2] / 2000) *
                  100,
              ) * 10,
            )
          : null;
      height = g.altura ?? doIfc ?? def.defaultHeight;
      y = elevationFor(def, ref, height);
    } else if (def.mounting === "piso") y = refLevel + h / 1000;
    const potencia = potenciaDe(o, g);
    const old = estado.vinculos[o.key];
    planos.push({
      ocorrencia: o,
      def,
      situacao: !old
        ? "nova"
        : Math.hypot(old.centro[0] - o.centro[0], old.centro[1] - o.centro[1]) >
              0.05 || old.grupo !== o.grupo
          ? "movida"
          : "mantida",
      position: [w[0], y, w[2]],
      rotation,
      height,
      refLevel: ref,
      storey: o.storey,
      naParede,
      ...(potencia ? { potencia } : {}),
      ...(ceiling ? { ceiling } : {}),
    });
  }
  const removidas = Object.entries(estado.vinculos)
    .filter(([k]) => !vistos.has(k))
    .map(([key, vinculo]) => ({ key, vinculo }));
  return { planos, removidas };
}

export const PARAM_ORIGEM_EXTERNA = "Origem externa";

/** Cria os pontos do app para os planos e devolve os vínculos novos. */
/** Potência, tensão e polos da nota, nos parâmetros que o elemento do app tem. */
function paramsDaNota(
  def: ComponentDef,
  nota: NotaPonto | undefined,
): Record<string, string | number> {
  if (!nota) return {};
  const tem = (n: string) => def.params.some((p) => p.name === n);
  const out: Record<string, string | number> = {};
  if (nota.potencia && tem("Potência")) out["Potência"] = nota.potencia;
  if (nota.tensao && tem("Tensão")) out["Tensão"] = nota.tensao;
  if (nota.trifasico && tem("Polos")) out["Polos"] = "3P+N+T";
  return out;
}

export function criarPontosExternos(
  planos: PlanoExterno[],
  existentes: PlacedPoint[],
  extra?: (p: PlanoExterno) => Record<string, string | number>,
): { pontos: PlacedPoint[]; vinculos: Record<string, VinculoExterno> } {
  const all = [...existentes];
  const pontos: PlacedPoint[] = [];
  const vinculos: Record<string, VinculoExterno> = {};
  for (const pl of planos) {
    const def = pl.def;
    const asm = supportsAssembly(def) ? defaultAssembly(def) : null;
    const p: PlacedPoint = {
      id: newPointId(),
      guid: newGuid(),
      componentId: def.id,
      tag: nextTag(all, def.tagPrefix),
      position: pl.position,
      rotation: pl.rotation,
      height: pl.height,
      refLevel: pl.refLevel,
      storey: pl.storey,
      system: def.system,
      params: {
        ...defaultParams(def),
        ...paramsDaNota(def, pl.ocorrencia.nota),
        ...(pl.potencia && def.params.some((x) => x.name === "Potência")
          ? { Potência: pl.potencia }
          : {}),
        ...(extra?.(pl) ?? {}),
        [PARAM_ORIGEM_EXTERNA]: pl.ocorrencia.key,
      },
      ...(asm ? { assembly: asm } : {}),
      ...(pl.ceiling ? { ceiling: pl.ceiling } : {}),
    };
    all.push(p);
    pontos.push(p);
    vinculos[pl.ocorrencia.key] = {
      ponto: p.guid,
      grupo: pl.ocorrencia.grupo,
      centro: pl.ocorrencia.centro,
    };
  }
  return { pontos, vinculos };
}

// ---- Originais ocultos --------------------------------------------------------------------------

/** Vínculos cujo ponto do app ainda existe (apagar o ponto faz o original reaparecer). */
const vivos = (
  estado: EletricaExterna,
  points: Pick<PlacedPoint, "guid">[],
) => {
  const g = new Set(points.map((p) => p.guid));
  return new Set(
    Object.entries(estado.vinculos)
      .filter(([, v]) => g.has(v.ponto))
      .map(([k]) => k),
  );
};

/** Elementos do IFC substituídos (pelo GlobalId). */
export function ifcSubstituidos(
  elements: Pick<ElementInfo, "expressID" | "globalId">[],
  estado: EletricaExterna | null | undefined,
  points: Pick<PlacedPoint, "guid">[],
): number[] {
  if (!estado || !Object.keys(estado.vinculos).length) return [];
  const v = vivos(estado, points);
  return elements.filter((e) => v.has(e.globalId)).map((e) => e.expressID);
}

/** Fundos com as linhas e textos dos símbolos substituídos ocultos (os demais voltam a aparecer). */
export function ocultarNosFundos(
  underlays: Underlay[],
  ocorrencias: Ocorrencia[],
  estado: EletricaExterna,
  points: Pick<PlacedPoint, "guid">[],
): Underlay[] {
  const v = vivos(estado, points);
  return underlays.map((u) => {
    const lines = new Set<number>();
    const texts = new Set<number>();
    for (const o of ocorrencias) {
      if (o.underlay !== u.id || !v.has(o.key)) continue;
      for (const li of o.lines ?? []) lines.add(li);
      for (const ti of o.texts ?? []) texts.add(ti);
    }
    const hl = [...lines].sort((a, b) => a - b);
    const ht = [...texts].sort((a, b) => a - b);
    const same = (a: number[] | undefined, b: number[]) =>
      (a ?? []).length === b.length && (a ?? []).every((x, i) => x === b[i]);
    if (same(u.hiddenLines, hl) && same(u.hiddenTexts, ht)) return u;
    const { hiddenLines: _l, hiddenTexts: _t, ...rest } = u;
    return {
      ...rest,
      ...(hl.length ? { hiddenLines: hl } : {}),
      ...(ht.length ? { hiddenTexts: ht } : {}),
    };
  });
}

/** Lê o que veio do arquivo, descartando o que estiver malformado. */
export function lerEletricaExterna(v: unknown): EletricaExterna {
  if (!v || typeof v !== "object") return ELETRICA_EXTERNA_VAZIA;
  const o = v as Partial<EletricaExterna>;
  const isP2 = (p: unknown): p is P2 =>
    Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number");
  const grupos = Array.isArray(o.grupos)
    ? o.grupos.filter(
        (g): g is GrupoExterno =>
          !!g &&
          typeof g.key === "string" &&
          typeof g.nome === "string" &&
          (g.origem === "ifc" ||
            g.origem === "bloco" ||
            g.origem === "simbolo") &&
          (g.componentId === null || typeof g.componentId === "string"),
      )
    : [];
  const vinculos: Record<string, VinculoExterno> = {};
  for (const [k, x] of Object.entries(o.vinculos ?? {}))
    if (
      x &&
      typeof x.ponto === "string" &&
      typeof x.grupo === "string" &&
      isP2(x.centro)
    )
      vinculos[k] = x;
  return {
    grupos: grupos.map((g) => ({
      ...g,
      altura: typeof g.altura === "number" ? g.altura : null,
    })),
    vinculos,
  };
}

export const eletricaExternaVazia = (e: EletricaExterna | null | undefined) =>
  !e || (!e.grupos.length && !Object.keys(e.vinculos).length);
