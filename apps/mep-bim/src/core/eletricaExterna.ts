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
import { underlayTransform, type Underlay } from "./dxf/underlay";
import type { ComponentDef } from "./library";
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
const PALAVRA_ELETRICA =
  /tomada|interruptor|socket|outlet|receptacle|switch|\btu[ge]\b|ponto de forca|forca|quadro de distribuicao|\bqd[a-z]?\b|disjuntor/;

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
    out.push({
      key: e.globalId,
      grupo: `ifc:${e.ifcType}|${tipoDe(e)}`,
      origem: "ifc",
      centro: [q[0], q[1]],
      rot: 0,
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
};

/** Nome legível do grupo. */
export function nomeGrupo(key: string): string {
  if (key.startsWith("ifc:")) {
    const [t, tipo] = key.slice(4).split("|");
    return `${IFC_LABEL[t] ?? t.replace(/^IFC/, "")}${tipo ? ` · ${tipo}` : ""}`;
  }
  if (key.startsWith("blk:")) return `Bloco ${key.slice(4)}`;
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

/** Blocos inseridos nos fundos DWG: um grupo por nome de bloco (vale para todos os pavimentos). */
export function ocorrenciasBlocos(underlays: Underlay[]): Ocorrencia[] {
  const out: Ocorrencia[] = [];
  for (const u of underlays) {
    const T = underlayTransform(u);
    for (const ins of u.inserts ?? []) {
      const b = boundsOfLines(u, ins.lines);
      const c = b
        ? T((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2)
        : T(ins.p[0], ins.p[1]);
      out.push({
        key: `blk:${u.id}:${ins.name}:${r3(ins.p[0])},${r3(ins.p[1])}`,
        grupo: `blk:${ins.name}`,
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

/** Bloco sob o ponto clicado na planta (o de menor tamanho que contém o ponto, com folga). */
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
      const area = (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]);
      if (area > 4) continue; // blocos grandes (mobiliário, carimbo) não são pontos
      if (!best || area < best.area) best = { name: ins.name, area };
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
): Ocorrencia[] {
  const out = [
    ...ocorrenciasIfc(elements, cs, levels),
    ...ocorrenciasBlocos(underlays),
  ];
  // Linhas que já são de blocos não entram nos símbolos explodidos.
  const emBloco = new Map<string, Set<number>>();
  for (const u of underlays)
    emBloco.set(u.id, new Set((u.inserts ?? []).flatMap((i) => i.lines)));
  const vistos = new Map<string, Set<number>>();
  for (const g of estado.grupos) {
    if (g.origem !== "simbolo" || !g.simbolo) continue;
    for (const u of underlays) {
      const ex = new Set([
        ...(emBloco.get(u.id) ?? []),
        ...(vistos.get(u.id) ?? []),
      ]);
      const occ = acharSimbolo(u, g.simbolo, g.key, ex);
      const v = vistos.get(u.id) ?? new Set<number>();
      for (const o of occ) for (const li of o.lines ?? []) v.add(li);
      vistos.set(u.id, v);
      out.push(...occ);
    }
  }
  return out;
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

export interface PlanoExterno {
  ocorrencia: Ocorrencia;
  def: ComponentDef;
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
    const y = def.mounting === "teto" ? refLevel : refLevel + h / 1000;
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
      height: def.mounting === "parede" ? h : def.defaultHeight,
      refLevel,
      storey: o.storey,
      naParede,
    });
  }
  const removidas = Object.entries(estado.vinculos)
    .filter(([k]) => !vistos.has(k))
    .map(([key, vinculo]) => ({ key, vinculo }));
  return { planos, removidas };
}

export const PARAM_ORIGEM_EXTERNA = "Origem externa";

/** Cria os pontos do app para os planos e devolve os vínculos novos. */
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
        ...(extra?.(pl) ?? {}),
        [PARAM_ORIGEM_EXTERNA]: pl.ocorrencia.key,
      },
      ...(asm ? { assembly: asm } : {}),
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
