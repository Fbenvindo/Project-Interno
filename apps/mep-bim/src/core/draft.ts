// Desenho 2D na planta (anotações): linhas, arcos, círculos, elipses, polígonos,
// textos, cotas e marcadores de coordenada. Coordenadas do projeto (IFC, m).
import { fmtDim } from "./lengthFormat";
import type { Prim } from "./plan/drawing";
import type { P2 } from "./plan/section";
import { RISER_TAG_PEN_MM, riserInfo, riserTagGeometry, type RiserDir, type RiserRef } from "./riserTag";
import type { Run } from "./runs";

interface Base {
  /** Id na cena: faixa −800.000 (fora de pontos, trechos e caixas). */
  id: number;
  storey: string;
  /** Vista dona da anotação (documentação, ampliação, corte). Ausente = planta de trabalho do pavimento. */
  view?: string;
}

export type DraftEntity = Base &
  (
    | { kind: "linha"; a: P2; b: P2 }
    | { kind: "arco"; c: P2; r: number; a0: number; a1: number }
    | { kind: "circulo"; c: P2; r: number }
    | { kind: "elipse"; c: P2; rx: number; ry: number; rot: number }
    | { kind: "poligono"; pts: P2[]; closed: boolean; shape?: "quadrado" | "retangulo" | "triangulo" | "poligonal" }
    | { kind: "texto"; p: P2; text: string; size: number; rot: number }
    /** Cota linear: horizontal/vertical (ortogonal) ou alinhada (inclinada); `at` é um ponto da linha de cota. */
    | { kind: "cota"; mode: "horizontal" | "vertical" | "alinhada"; a: P2; b: P2; at: P2; refs?: [DimRef | null, DimRef | null] }
    | { kind: "cota-angular"; c: P2; p1: P2; p2: P2; at: P2 }
    /** Marcador de coordenada: mostra X/Y do projeto ou E/N do mapa (texto calculado ao desenhar). */
    | { kind: "coordenada"; p: P2; at: P2; label: string }
    /**
     * TAG de equipamento (quadro, bomba, hidrante, condensadora…): texto sublinhado em `at` e linha
     * de chamada da ponta do sublinhado mais próxima até `p`, no equipamento. `ref` prende `p` ao
     * ponto locado (acompanha ao mover) e o texto à etiqueta dele. `size`: altura do texto (mm de papel).
     */
    | { kind: "tag"; p: P2; at: P2; label: string; size?: number; ref?: DimRef }
    /**
     * TAG de prumada: círculo em `at` com o nome (em cima) e o diâmetro (embaixo); chamada até a
     * prumada em `p`, com a seta de subida, descida ou passagem. `band`: faixa de cotas do pavimento
     * (cena), para refazer o sentido quando a prumada muda. `ref` prende à prumada do trecho.
     */
    | { kind: "tag-prumada"; p: P2; at: P2; name: string; diam: string; dir: RiserDir; band: [number, number]; ref?: RiserRef; /** Raio do tubo (m). */ pr?: number }
  );

export type DraftKind = DraftEntity["kind"];

/** Ponta de cota presa a um ponto locado (caixa, tomada…): `off` = ponta − posição do ponto, em planta. */
export interface DimRef {
  point: number;
  off: P2;
  /** GlobalId do ponto (no arquivo: os ids da sessão mudam ao reabrir o projeto). */
  guid?: string;
}

/** Ao salvar: guarda o GlobalId do ponto de cada vínculo (TAGs e cotas presas a pontos). */
export function refsToFile(drafts: DraftEntity[], points: { id: number; guid: string }[], runs: { id: number; guid: string }[] = []): DraftEntity[] {
  const guid = new Map(points.map((p) => [p.id, p.guid]));
  const runGuid = new Map(runs.map((r) => [r.id, r.guid]));
  const fix = (r: DimRef | null | undefined): DimRef | null => (r ? { ...r, guid: guid.get(r.point) ?? r.guid } : null);
  return drafts.map((d) =>
    d.kind === "tag" && d.ref
      ? { ...d, ref: fix(d.ref)! }
      : d.kind === "tag-prumada" && d.ref
        ? { ...d, ref: { ...d.ref, guid: runGuid.get(d.ref.run) ?? d.ref.guid } }
        : d.kind === "cota" && d.refs
          ? { ...d, refs: [fix(d.refs[0]), fix(d.refs[1])] }
          : d,
  );
}

/** Ao abrir: refaz os ids dos pontos pelos GlobalIds; vínculo sem ponto correspondente é solto. */
export function refsFromFile(drafts: DraftEntity[], points: { id: number; guid: string }[], runs: { id: number; guid: string }[] = []): DraftEntity[] {
  const byGuid = new Map(points.map((p) => [p.guid, p.id]));
  const runByGuid = new Map(runs.map((r) => [r.guid, r.id]));
  const fix = (r: DimRef | null | undefined): DimRef | null => {
    if (!r) return null;
    // Arquivos antigos (sem GlobalId): mantém o id salvo, como antes.
    if (!r.guid) return r;
    const id = byGuid.get(r.guid);
    return id === undefined ? null : { ...r, point: id };
  };
  return drafts.map((d) => {
    if (d.kind === "tag-prumada" && d.ref) {
      const id = d.ref.guid ? runByGuid.get(d.ref.guid) : undefined;
      if (id !== undefined) return { ...d, ref: { ...d.ref, run: id } };
      const { ref: _r, ...rest } = d;
      return rest;
    }
    if (d.kind === "tag" && d.ref) {
      const ref = fix(d.ref);
      if (ref) return { ...d, ref };
      const { ref: _r, ...rest } = d;
      return rest;
    }
    if (d.kind === "cota" && d.refs) {
      const refs: [DimRef | null, DimRef | null] = [fix(d.refs[0]), fix(d.refs[1])];
      if (refs[0] || refs[1]) return { ...d, refs };
      const { refs: _r, ...rest } = d;
      return rest;
    }
    return d;
  });
}

/**
 * Cotas presas a pontos: ao mover o ponto, a ponta da cota acompanha (a linha de cota anda com a
 * média do deslocamento das pontas). Ponto apagado: a ponta fica onde está, solta. `plan` leva a posição do ponto (cena) para a planta.
 */
/** Cota linear ou angular (some com a indicação "Cotas" oculta). */
export const isDimensionDraft = (e: DraftEntity) => e.kind === "cota" || e.kind === "cota-angular";

export function syncDims<V>(drafts: DraftEntity[], before: { id: number; position: V; tag?: string }[], after: { id: number; position: V; tag?: string }[], plan: (v: V) => P2): DraftEntity[] {
  if (before === after || !drafts.some((d) => (d.kind === "cota" && d.refs) || (d.kind === "tag" && d.ref))) return drafts;
  drafts = syncTags(drafts, after, plan);
  if (!drafts.some((d) => d.kind === "cota" && d.refs)) return drafts;
  const old = new Map(before.map((p) => [p.id, p.position]));
  const moved = new Map<number, P2>();
  for (const p of after) {
    const o = old.get(p.id);
    if (o !== undefined && o !== p.position) moved.set(p.id, plan(p.position));
  }
  const gone = new Set([...old.keys()].filter((id) => !after.some((p) => p.id === id)));
  if (!moved.size && !gone.size) return drafts;
  let changed = false;
  const out = drafts.map((d) => {
    if (d.kind !== "cota" || !d.refs) return d;
    const [ra, rb] = d.refs;
    const pa = ra && moved.get(ra.point);
    const pb = rb && moved.get(rb.point);
    const lostA = ra && gone.has(ra.point);
    const lostB = rb && gone.has(rb.point);
    if (!pa && !pb && !lostA && !lostB) return d;
    changed = true;
    const a: P2 = pa ? [pa[0] + ra!.off[0], pa[1] + ra!.off[1]] : d.a;
    const b: P2 = pb ? [pb[0] + rb!.off[0], pb[1] + rb!.off[1]] : d.b;
    // A linha de cota anda com a média do deslocamento das pontas.
    const at: P2 = [d.at[0] + (a[0] - d.a[0] + b[0] - d.b[0]) / 2, d.at[1] + (a[1] - d.a[1] + b[1] - d.b[1]) / 2];
    const refs: [DimRef | null, DimRef | null] = [lostA ? null : ra, lostB ? null : rb];
    return { ...d, a, b, at, refs: refs[0] || refs[1] ? refs : undefined };
  });
  return changed ? out : drafts;
}

/** TAGs presas a pontos: `p` acompanha o ponto e o texto segue a etiqueta dele; ponto apagado solta a TAG. */
export function syncTags<V>(drafts: DraftEntity[], points: { id: number; position: V; tag?: string }[], plan: (v: V) => P2): DraftEntity[] {
  if (!drafts.some((d) => d.kind === "tag" && d.ref)) return drafts;
  const byId = new Map(points.map((p) => [p.id, p]));
  let changed = false;
  const out = drafts.map((d) => {
    if (d.kind !== "tag" || !d.ref) return d;
    const pt = byId.get(d.ref.point);
    if (!pt) {
      changed = true;
      const { ref: _ref, ...rest } = d;
      return rest;
    }
    const c = plan(pt.position);
    const p: P2 = [c[0] + d.ref.off[0], c[1] + d.ref.off[1]];
    const label = pt.tag?.trim() ? pt.tag : d.label;
    if (Math.abs(p[0] - d.p[0]) < 1e-9 && Math.abs(p[1] - d.p[1]) < 1e-9 && label === d.label) return d;
    changed = true;
    return { ...d, p, label };
  });
  return changed ? out : drafts;
}

/** TAGs de prumada presas a trechos: posição, nome, diâmetro e sentido seguem o trecho; trecho apagado solta a TAG. */
export function syncRiserTags(drafts: DraftEntity[], runs: Run[], plan: (v: [number, number, number]) => P2): DraftEntity[] {
  if (!drafts.some((d) => d.kind === "tag-prumada" && d.ref)) return drafts;
  let changed = false;
  const out = drafts.map((d) => {
    if (d.kind !== "tag-prumada" || !d.ref) return d;
    const info = riserInfo(runs, d.ref, d.band, plan);
    if (!info) {
      changed = true;
      const { ref: _ref, ...rest } = d;
      return rest;
    }
    const same = Math.abs(info.p[0] - d.p[0]) < 1e-9 && Math.abs(info.p[1] - d.p[1]) < 1e-9 && info.name === d.name && info.diam === d.diam && info.dir === d.dir && info.index === d.ref.index && info.pr === d.pr;
    if (same) return d;
    changed = true;
    return { ...d, p: info.p, name: info.name, diam: info.diam, dir: info.dir, pr: info.pr, ref: { ...d.ref, index: info.index } };
  });
  return changed ? out : drafts;
}

/** Altura padrão do texto da TAG (mm de papel) e espessura das linhas (mm). */
export const TAG_TEXT_MM = 2.5;
export const TAG_PEN_MM = 0.25;

/**
 * Geometria da TAG (m de modelo): sublinhado de `at` para a direita com a largura do texto e a
 * linha de chamada saindo da ponta do sublinhado do lado do equipamento.
 */
export function tagLayout(e: { p: P2; at: P2; label: string; size?: number }, scale: number) {
  const m = scale / 1000;
  const h = (e.size ?? TAG_TEXT_MM) * m;
  const w = Math.max(e.label.length, 1) * h * 0.72 + 2 * m;
  const a: P2 = e.at;
  const b: P2 = [e.at[0] + w, e.at[1]];
  const mid = (a[0] + b[0]) / 2;
  const from: P2 = e.p[0] >= mid ? b : a;
  // Texto centrado sobre o sublinhado (o desenho usa a linha central do texto como referência).
  return { h, underline: [a, b] as [P2, P2], from, textAt: [mid, e.at[1] + 0.7 * m + h / 2] as P2 };
}

let projector: ((v: [number, number, number]) => P2) | null = null;
/** Projeção cena → planta do modelo aberto (as cotas presas a pontos usam ao mover os pontos). */
export const setDimProjector = (fn: ((v: [number, number, number]) => P2) | null) => {
  projector = fn;
};
export const dimProjector = () => projector;

export const DRAFT_BASE = 800_000;
let draftSeq = 1;
export const newDraftId = () => -(DRAFT_BASE + draftSeq++);
export const isDraftId = (id: number) => id <= -DRAFT_BASE && id > -(DRAFT_BASE + 99_999);
/** Ao abrir um projeto: continua a numeração depois do maior id existente. */
export function syncDraftIds(list: DraftEntity[]) {
  for (const e of list) draftSeq = Math.max(draftSeq, -e.id - DRAFT_BASE + 1);
}

// ---- Geometria ---------------------------------------------------------------------------
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const len = (a: P2) => Math.hypot(a[0], a[1]);
const scl = (a: P2, s: number): P2 => [a[0] * s, a[1] * s];
const norm = (a: P2): P2 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
export const dist = (a: P2, b: P2) => len(sub(a, b));

/** Arco por três pontos (início, ponto no arco, fim); null se colineares. */
export function arcFrom3(p1: P2, p2: P2, p3: P2): { c: P2; r: number; a0: number; a1: number } | null {
  const d = 2 * (p1[0] * (p2[1] - p3[1]) + p2[0] * (p3[1] - p1[1]) + p3[0] * (p1[1] - p2[1]));
  if (Math.abs(d) < 1e-12) return null;
  const s1 = p1[0] ** 2 + p1[1] ** 2;
  const s2 = p2[0] ** 2 + p2[1] ** 2;
  const s3 = p3[0] ** 2 + p3[1] ** 2;
  const c: P2 = [(s1 * (p2[1] - p3[1]) + s2 * (p3[1] - p1[1]) + s3 * (p1[1] - p2[1])) / d, (s1 * (p3[0] - p2[0]) + s2 * (p1[0] - p3[0]) + s3 * (p2[0] - p1[0])) / d];
  const ang = (p: P2) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  let a0 = ang(p1);
  let a1 = ang(p3);
  const am = ang(p2);
  // Sentido anti-horário de a0 a a1 passando por am; senão inverte.
  const ccwHas = (from: number, to: number, x: number) => {
    const n = (v: number) => ((v - from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    return n(x) <= n(to);
  };
  if (!ccwHas(a0, a1, am)) [a0, a1] = [a1, a0];
  return { c, r: dist(c, p1), a0, a1 };
}

const arcPts = (c: P2, r: number, a0: number, a1: number, n = 48): P2[] => {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const k = Math.max(4, Math.ceil((n * sweep) / (2 * Math.PI)));
  return Array.from({ length: k + 1 }, (_, i) => {
    const a = a0 + (sweep * i) / k;
    return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)] as P2;
  });
};

const ellipsePts = (c: P2, rx: number, ry: number, rot: number, n = 72): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    const x = rx * Math.cos(t);
    const y = ry * Math.sin(t);
    return [c[0] + x * Math.cos(rot) - y * Math.sin(rot), c[1] + x * Math.sin(rot) + y * Math.cos(rot)] as P2;
  });

/** Quadrado a partir de um lado (a → b), para a esquerda do sentido do lado. */
export function squareFrom(a: P2, b: P2): P2[] {
  const v = sub(b, a);
  const n: P2 = [-v[1], v[0]];
  return [a, b, add(b, n), add(a, n)];
}

export const rectFrom = (a: P2, b: P2): P2[] => [a, [b[0], a[1]], b, [a[0], b[1]]];

/** Ângulo entre duas direções a partir do vértice (graus, 0..180). */
export function angleDeg(c: P2, p1: P2, p2: P2): number {
  const u = norm(sub(p1, c));
  const v = norm(sub(p2, c));
  return (Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) * 180) / Math.PI;
}

const fmtLen = (m: number) => fmtDim(m);

// ---- Desenho (primitivas da planta e da prancha) -------------------------------------------------

const COLOR = "#1f2937";
const PEN = 0.25;

/**
 * Primitivas de uma entidade. `scale` é o denominador da escala (50 = 1:50): textos e
 * marcas de cota são dimensionados em mm de papel.
 */
export function draftPrims(e: DraftEntity, scale: number): Prim[] {
  const m = scale / 1000; // metros de modelo por mm de papel
  const layer = e.kind === "cota" || e.kind === "cota-angular" ? "ANOT-COTAS" : e.kind === "tag" ? "ANOT-TAGS" : e.kind === "tag-prumada" ? "ANOT-PRUMADAS" : e.kind === "texto" || e.kind === "coordenada" ? "ANOT-TEXTOS" : "ANOT-DESENHO";
  const base = { layer, color: COLOR, id: e.id };
  const line = (a: P2, b: P2, weight = PEN): Prim => ({ t: "line", a, b, weight, ...base });
  const text = (p: P2, s: string, angle = 0, anchor: "start" | "middle" | "end" = "middle", size = 2.5): Prim => ({ t: "text", p, text: s, height: size * m, anchor, angle, ...base });
  switch (e.kind) {
    case "linha":
      return [line(e.a, e.b)];
    case "arco":
      return [{ t: "poly", pts: arcPts(e.c, e.r, e.a0, e.a1), closed: false, weight: PEN, ...base }];
    case "circulo":
      return [{ t: "circle", c: e.c, r: e.r, weight: PEN, ...base }];
    case "elipse":
      return [{ t: "poly", pts: ellipsePts(e.c, e.rx, e.ry, e.rot), closed: true, weight: PEN, ...base }];
    case "poligono":
      return [{ t: "poly", pts: e.pts, closed: e.closed, weight: PEN, ...base }];
    case "texto":
      return [text(e.p, e.text, e.rot, "start", e.size)];
    case "coordenada": {
      const out: Prim[] = [line(e.p, e.at, 0.18), { t: "circle", c: e.p, r: 0.8 * m, weight: 0.18, ...base }];
      const lines = e.label.split("\n");
      lines.forEach((l, i) => out.push(text([e.at[0] + 1 * m, e.at[1] - i * 3.2 * m], l, 0, "start", 2.2)));
      out.push(line(e.at, [e.at[0] + Math.max(...lines.map((l) => l.length)) * 1.4 * m, e.at[1]], 0.18));
      return out;
    }
    case "tag": {
      const L = tagLayout(e, scale);
      return [
        { t: "text", p: L.textAt, text: e.label, height: L.h, anchor: "middle", angle: 0, ...base },
        line(L.underline[0], L.underline[1], TAG_PEN_MM),
        line(L.from, e.p, TAG_PEN_MM),
        { t: "circle", c: e.p, r: 0.6 * m, weight: TAG_PEN_MM, fill: COLOR, ...base },
      ];
    }
    case "tag-prumada": {
      const g = riserTagGeometry(e, scale);
      const W = RISER_TAG_PEN_MM;
      return [
        { t: "circle", c: g.center, r: g.r, weight: W, ...base },
        line(g.mid[0], g.mid[1], W),
        { t: "text", p: g.nameAt, text: e.name, height: g.h, anchor: "middle", angle: 0, ...base },
        { t: "text", p: g.diamAt, text: e.diam, height: g.h, anchor: "middle", angle: 0, ...base },
        line(g.leader[0], g.leader[1], W),
        ...g.arrows.map((pts): Prim => ({ t: "poly", pts, closed: true, weight: W, fill: COLOR, ...base })),
      ];
    }
    case "cota": {
      // Direção da cota: horizontal/vertical (ortogonal) ou ao longo de a→b (alinhada).
      const dir: P2 = e.mode === "horizontal" ? [1, 0] : e.mode === "vertical" ? [0, 1] : norm(sub(e.b, e.a));
      const nrm: P2 = [-dir[1], dir[0]];
      const off = (e.at[0] - e.a[0]) * nrm[0] + (e.at[1] - e.a[1]) * nrm[1];
      const proj = (p: P2): P2 => {
        const along = (p[0] - e.a[0]) * dir[0] + (p[1] - e.a[1]) * dir[1];
        return add(e.a, add(scl(dir, along), scl(nrm, off)));
      };
      const da = proj(e.a);
      const db = proj(e.b);
      const value = Math.abs((e.b[0] - e.a[0]) * dir[0] + (e.b[1] - e.a[1]) * dir[1]);
      const ext = (p: P2, q: P2): Prim => {
        const v = sub(q, p);
        const l = len(v);
        const u = l > 1e-9 ? scl(v, 1 / l) : nrm;
        return line(add(p, scl(u, 1 * m)), add(q, scl(u, 1.5 * m)), 0.13);
      };
      const tick = (p: P2): Prim => line(add(p, scl(add(dir, nrm), -1.2 * m)), add(p, scl(add(dir, nrm), 1.2 * m)), 0.35);
      let angle = Math.atan2(dir[1], dir[0]);
      if (angle > Math.PI / 2 + 1e-6) angle -= Math.PI;
      if (angle <= -Math.PI / 2 + 1e-6) angle += Math.PI;
      const mid = scl(add(da, db), 0.5);
      const up: P2 = [-Math.sin(angle), Math.cos(angle)];
      return [ext(e.a, da), ext(e.b, db), line(da, db, 0.18), tick(da), tick(db), text(add(mid, scl(up, 1.8 * m)), fmtLen(value), angle, "middle", 2.5)];
    }
    case "cota-angular": {
      const r = dist(e.c, e.at);
      const a1 = Math.atan2(e.p1[1] - e.c[1], e.p1[0] - e.c[0]);
      const a2 = Math.atan2(e.p2[1] - e.c[1], e.p2[0] - e.c[0]);
      // Arco pelo lado menor (≤ 180°).
      let from = a1;
      let to = a2;
      let sweep = to - from;
      while (sweep <= -Math.PI) sweep += 2 * Math.PI;
      while (sweep > Math.PI) sweep -= 2 * Math.PI;
      if (sweep < 0) [from, to] = [to, from];
      const pts = arcPts(e.c, r, from, from + Math.abs(sweep));
      const midA = from + Math.abs(sweep) / 2;
      const tp: P2 = [e.c[0] + (r + 3 * m) * Math.cos(midA), e.c[1] + (r + 3 * m) * Math.sin(midA)];
      const deg = angleDeg(e.c, e.p1, e.p2);
      return [
        line(e.c, add(e.c, scl(norm(sub(e.p1, e.c)), r + 1.5 * m)), 0.13),
        line(e.c, add(e.c, scl(norm(sub(e.p2, e.c)), r + 1.5 * m)), 0.13),
        { t: "poly", pts, closed: false, weight: 0.18, ...base },
        text(tp, `${deg.toFixed(1).replace(".", ",")}°`, 0, "middle", 2.5),
      ];
    }
  }
}

// ---- Seleção e encaixe ------------------------------------------------------------------------

function segDist(p: P2, a: P2, b: P2): number {
  const ab = sub(b, a);
  const l2 = ab[0] ** 2 + ab[1] ** 2;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2)) : 0;
  return dist(p, add(a, scl(ab, t)));
}

/** Distância (m) do ponto à entidade desenhada. */
export function draftDistance(e: DraftEntity, p: P2, scale: number): number {
  let best = Infinity;
  for (const pr of draftPrims(e, scale)) {
    if (pr.t === "line") best = Math.min(best, segDist(p, pr.a, pr.b));
    else if (pr.t === "poly") {
      const n = pr.pts.length;
      for (let i = 0; i < (pr.closed ? n : n - 1); i++) best = Math.min(best, segDist(p, pr.pts[i], pr.pts[(i + 1) % n]));
    } else if (pr.t === "circle") best = Math.min(best, Math.abs(dist(p, pr.c) - pr.r));
    else best = Math.min(best, dist(p, pr.p) - pr.height * 0.8);
  }
  return Math.max(0, best);
}

/** Pontos de encaixe: extremidades, meios, centros e vértices. */
export function draftSnapPoints(e: DraftEntity): P2[] {
  switch (e.kind) {
    case "linha":
      return [e.a, e.b, scl(add(e.a, e.b), 0.5)];
    case "arco":
      return [e.c, [e.c[0] + e.r * Math.cos(e.a0), e.c[1] + e.r * Math.sin(e.a0)], [e.c[0] + e.r * Math.cos(e.a1), e.c[1] + e.r * Math.sin(e.a1)]];
    case "circulo":
      return [e.c, [e.c[0] + e.r, e.c[1]], [e.c[0] - e.r, e.c[1]], [e.c[0], e.c[1] + e.r], [e.c[0], e.c[1] - e.r]];
    case "elipse":
      return [e.c];
    case "poligono": {
      const mids = e.pts.slice(0, e.closed ? e.pts.length : e.pts.length - 1).map((p, i) => scl(add(p, e.pts[(i + 1) % e.pts.length]), 0.5));
      return [...e.pts, ...mids];
    }
    case "texto":
      return [e.p];
    case "cota":
      return [e.a, e.b];
    case "cota-angular":
      return [e.c];
    case "coordenada":
      return [e.p];
    case "tag":
    case "tag-prumada":
      return [e.p, e.at];
  }
}

/** Entidade deslocada (mover, copiar, colar). */
export function translateDraft(e: DraftEntity, d: P2): DraftEntity {
  const t = (p: P2): P2 => add(p, d);
  switch (e.kind) {
    case "linha":
      return { ...e, a: t(e.a), b: t(e.b) };
    case "arco":
    case "circulo":
    case "elipse":
      return { ...e, c: t(e.c) };
    case "poligono":
      return { ...e, pts: e.pts.map(t) };
    case "texto":
      return { ...e, p: t(e.p) };
    case "cota":
      return { ...e, a: t(e.a), b: t(e.b), at: t(e.at) };
    case "cota-angular":
      return { ...e, c: t(e.c), p1: t(e.p1), p2: t(e.p2), at: t(e.at) };
    case "coordenada":
      return { ...e, p: t(e.p), at: t(e.at) };
    case "tag":
      // Presa a um equipamento: só o texto anda (a chamada continua no equipamento).
      return e.ref ? { ...e, at: t(e.at) } : { ...e, p: t(e.p), at: t(e.at) };
    case "tag-prumada":
      return e.ref ? { ...e, at: t(e.at) } : { ...e, p: t(e.p), at: t(e.at) };
  }
}

/** Reflexão em planta pelo eixo a→b. */
export function reflectPoint([a, b]: [P2, P2], p: P2): P2 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  const f: P2 = [a[0] + dx * t, a[1] + dy * t];
  return [2 * f[0] - p[0], 2 * f[1] - p[1]];
}

/** Ângulo (rad) refletido pelo eixo. */
export function reflectAngle(axis: [P2, P2], ang: number): number {
  const al = Math.atan2(axis[1][1] - axis[0][1], axis[1][0] - axis[0][0]);
  return 2 * al - ang;
}

/** Texto espelhado continua legível (da esquerda para a direita, nunca de cabeça para baixo). */
function readable(ang: number): number {
  let a = Math.atan2(Math.sin(ang), Math.cos(ang));
  if (a > Math.PI / 2 + 1e-9) a -= Math.PI;
  if (a <= -Math.PI / 2 + 1e-9) a += Math.PI;
  return a;
}

/** Entidade espelhada pelo eixo (os textos continuam legíveis; as cotas perdem o vínculo com os pontos). */
export function mirrorDraft(e: DraftEntity, axis: [P2, P2]): DraftEntity {
  const t = (p: P2): P2 => reflectPoint(axis, p);
  switch (e.kind) {
    case "linha":
      return { ...e, a: t(e.a), b: t(e.b) };
    case "arco":
      // A reflexão inverte o sentido: o arco vai do reflexo do fim ao reflexo do início.
      return { ...e, c: t(e.c), a0: reflectAngle(axis, e.a1), a1: reflectAngle(axis, e.a0) };
    case "circulo":
      return { ...e, c: t(e.c) };
    case "elipse":
      return { ...e, c: t(e.c), rot: reflectAngle(axis, e.rot) };
    case "poligono":
      return { ...e, pts: e.pts.map(t) };
    case "texto":
      return { ...e, p: t(e.p), rot: readable(reflectAngle(axis, e.rot)) };
    case "cota": {
      const [a, b] = axis;
      const ortho = Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9;
      const { refs: _refs, ...rest } = e;
      return { ...rest, a: t(e.a), b: t(e.b), at: t(e.at), mode: ortho ? e.mode : "alinhada" };
    }
    case "cota-angular":
      return { ...e, c: t(e.c), p1: t(e.p2), p2: t(e.p1), at: t(e.at) };
    case "coordenada":
      return { ...e, p: t(e.p), at: t(e.at) };
    case "tag": {
      // O texto continua da esquerda para a direita: `at` é a ponta esquerda do sublinhado refletido.
      const L = tagLayout(e, 50);
      const a = t(L.underline[0]);
      const b = t(L.underline[1]);
      const { ref: _ref, ...rest } = e;
      return { ...rest, p: t(e.p), at: [Math.min(a[0], b[0]), Math.min(a[1], b[1])] };
    }
    case "tag-prumada": {
      const { ref: _ref, ...rest } = e;
      return { ...rest, p: t(e.p), at: t(e.at) };
    }
  }
}

/** Gira um ponto da planta em torno de `c` (ângulo em radianos, anti-horário). */
export function rotatePoint(c: P2, ang: number, p: P2): P2 {
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  const x = p[0] - c[0];
  const y = p[1] - c[1];
  return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs];
}

/** Gira uma entidade 2D em torno de `c`. Textos continuam legíveis; cotas ortogonais giradas de 90° trocam de direção. */
export function rotateDraft(e: DraftEntity, c: P2, ang: number): DraftEntity {
  const t = (p: P2): P2 => rotatePoint(c, ang, p);
  switch (e.kind) {
    case "linha":
      return { ...e, a: t(e.a), b: t(e.b) };
    case "arco":
      return { ...e, c: t(e.c), a0: e.a0 + ang, a1: e.a1 + ang };
    case "circulo":
      return { ...e, c: t(e.c) };
    case "elipse":
      return { ...e, c: t(e.c), rot: e.rot + ang };
    case "poligono":
      return { ...e, pts: e.pts.map(t) };
    case "texto":
      return { ...e, p: t(e.p), rot: readable(e.rot + ang) };
    case "cota": {
      const q = Math.round(ang / (Math.PI / 2));
      const right = Math.abs(ang - q * (Math.PI / 2)) < 1e-6;
      const mode = e.mode === "alinhada" || !right ? "alinhada" : q % 2 === 0 ? e.mode : e.mode === "horizontal" ? "vertical" : "horizontal";
      const { refs: _refs, ...rest } = e;
      return { ...rest, a: t(e.a), b: t(e.b), at: t(e.at), mode };
    }
    case "cota-angular":
      return { ...e, c: t(e.c), p1: t(e.p1), p2: t(e.p2), at: t(e.at) };
    case "coordenada":
      return { ...e, p: t(e.p), at: t(e.at) };
    case "tag": {
      const { ref: _ref, ...rest } = e;
      return { ...rest, p: t(e.p), at: t(e.at) };
    }
    case "tag-prumada": {
      const { ref: _ref, ...rest } = e;
      return { ...rest, p: t(e.p), at: t(e.at) };
    }
  }
}

/** Segmentos de uma entidade (para estender até ela e para conectar). */
export function draftSegments(e: DraftEntity): [P2, P2][] {
  if (e.kind === "linha") return [[e.a, e.b]];
  if (e.kind === "poligono") {
    const out: [P2, P2][] = [];
    for (let i = 0; i < (e.closed ? e.pts.length : e.pts.length - 1); i++) out.push([e.pts[i], e.pts[(i + 1) % e.pts.length]]);
    return out;
  }
  if (e.kind === "arco") {
    const p = arcPts(e.c, e.r, e.a0, e.a1);
    return p.slice(0, -1).map((q, i) => [q, p[i + 1]]);
  }
  if (e.kind === "circulo" || e.kind === "elipse") {
    const p = e.kind === "circulo" ? ellipsePts(e.c, e.r, e.r, 0) : ellipsePts(e.c, e.rx, e.ry, e.rot);
    return p.map((q, i) => [q, p[(i + 1) % p.length]]);
  }
  return [];
}

/** Interseção da reta (a→b, infinita) com o segmento [c, d]: parâmetro t na reta, ou null. */
export function lineSegmentHit(a: P2, b: P2, c: P2, d: P2): number | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const q = sub(c, a);
  const t = (q[0] * s[1] - q[1] * s[0]) / den;
  const u = (q[0] * r[1] - q[1] * r[0]) / den;
  return u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
}

/**
 * Estende a linha até o limite: a extremidade mais próxima da interseção avança (ou recua)
 * até o primeiro segmento do limite. null se a reta não encontra o limite.
 */
export function extendLine(e: Extract<DraftEntity, { kind: "linha" }>, boundary: [P2, P2][]): Extract<DraftEntity, { kind: "linha" }> | null {
  const ts = boundary.map(([c, d]) => lineSegmentHit(e.a, e.b, c, d)).filter((t): t is number => t != null);
  // t > 1: além de b; t < 0: antes de a.
  const beyond = ts.filter((t) => t > 1 + 1e-9).sort((x, y) => x - y)[0];
  const before = ts.filter((t) => t < -1e-9).sort((x, y) => y - x)[0];
  if (beyond == null && before == null) return null;
  const at = (t: number): P2 => add(e.a, scl(sub(e.b, e.a), t));
  // Estende pela extremidade cujo alcance é menor.
  if (beyond != null && (before == null || beyond - 1 <= -before)) return { ...e, b: at(beyond) };
  return { ...e, a: at(before!) };
}

/**
 * Conectar: duas linhas → canto (concordância de raio zero: as duas vão até a interseção);
 * linhas e poligonais que se tocam nas pontas → uma poligonal única.
 */
export function connectEntities(list: DraftEntity[]): { remove: number[]; add: DraftEntity[] } | null {
  const lines = list.filter((e): e is Extract<DraftEntity, { kind: "linha" }> => e.kind === "linha");
  if (list.length === 2 && lines.length === 2) {
    const [l1, l2] = lines;
    const r = sub(l1.b, l1.a);
    const s = sub(l2.b, l2.a);
    const den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) > 1e-12) {
      const q = sub(l2.a, l1.a);
      const t = (q[0] * s[1] - q[1] * s[0]) / den;
      const x = add(l1.a, scl(r, t));
      const near = (l: typeof l1): typeof l1 => (dist(l.a, x) < dist(l.b, x) ? { ...l, a: x } : { ...l, b: x });
      return { remove: [l1.id, l2.id], add: [near(l1), near(l2)] };
    }
  }
  // União de cadeias abertas que se tocam.
  const chains = list
    .map((e) => (e.kind === "linha" ? { id: e.id, pts: [e.a, e.b], storey: e.storey } : e.kind === "poligono" && !e.closed ? { id: e.id, pts: [...e.pts], storey: e.storey } : null))
    .filter((c): c is { id: number; pts: P2[]; storey: string } => c != null);
  if (chains.length < 2) return null;
  const tol = 1e-3;
  let cur = chains.shift()!;
  const used = [cur.id];
  let progress = true;
  while (progress && chains.length) {
    progress = false;
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i];
      const [h, t] = [cur.pts[0], cur.pts[cur.pts.length - 1]];
      const [ch, ct] = [c.pts[0], c.pts[c.pts.length - 1]];
      let merged: P2[] | null = null;
      if (dist(t, ch) < tol) merged = [...cur.pts, ...c.pts.slice(1)];
      else if (dist(t, ct) < tol) merged = [...cur.pts, ...c.pts.slice(0, -1).reverse()];
      else if (dist(h, ct) < tol) merged = [...c.pts, ...cur.pts.slice(1)];
      else if (dist(h, ch) < tol) merged = [...c.pts.slice().reverse(), ...cur.pts.slice(1)];
      if (merged) {
        cur = { ...cur, pts: merged };
        used.push(c.id);
        chains.splice(i, 1);
        progress = true;
        break;
      }
    }
  }
  if (used.length < 2) return null;
  const closed = dist(cur.pts[0], cur.pts[cur.pts.length - 1]) < tol;
  const pts = closed ? cur.pts.slice(0, -1) : cur.pts;
  return { remove: used, add: [{ id: newDraftId(), storey: cur.storey, kind: "poligono", pts, closed, shape: "poligonal" }] };
}

export const DRAFT_LABEL: Record<DraftKind, string> = {
  linha: "Linha",
  arco: "Arco",
  circulo: "Círculo",
  elipse: "Elipse",
  poligono: "Polígono",
  texto: "Texto",
  cota: "Cota",
  "cota-angular": "Cota angular",
  coordenada: "Coordenada",
  tag: "TAG de equipamento",
  "tag-prumada": "TAG de prumada",
};
