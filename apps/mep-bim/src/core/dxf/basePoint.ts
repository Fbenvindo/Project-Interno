// Ponto base do projeto: a referência comum que posiciona os fundos DWG/DXF de todos os pavimentos
// (e casa o DWG com o IFC). É definido por dois pontos do projeto — o ponto base e um segundo ponto
// que dá a direção (o mesmo ponto físico em todos os desenhos, ex.: eixos A-1 e A-5). Cada DWG
// guarda os mesmos dois pontos nas suas coordenadas; com isso o app calcula a rotação e o
// deslocamento de cada planta e confere a unidade pela distância entre os pontos.
import type { Prim } from "../plan/drawing";
import type { P2 } from "../plan/section";
import { underlayTransform, type Underlay } from "./underlay";

export interface BasePoint {
  /** Ponto base (coordenadas do projeto, m). */
  p: P2;
  /** Segundo ponto: dá a direção (e a distância de conferência da unidade). */
  q: P2;
}

/** Os dois pontos de referência no desenho (coordenadas do DWG já em m, antes do posicionamento). */
export interface UnderlayRef {
  a: P2;
  b: P2;
}

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const len = (v: P2) => Math.hypot(v[0], v[1]);
const ang = (v: P2) => Math.atan2(v[1], v[0]);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Inversa da transformação do fundo: ponto do projeto → coordenadas do desenho. */
export function underlayInverse(
  u: Pick<Underlay, "offset" | "rotation">,
): (p: P2) => P2 {
  const c = Math.cos(u.rotation);
  const s = Math.sin(u.rotation);
  return ([x, y]) => {
    const dx = x - u.offset[0];
    const dy = y - u.offset[1];
    return [c * dx + s * dy, -s * dx + c * dy];
  };
}

/** Posição do fundo que leva os pontos de referência do desenho aos do ponto base. */
export function alignToBase(
  u: Underlay,
  ref: UnderlayRef,
  base: BasePoint,
): Underlay {
  const rotation = r6(
    normAngle(ang(sub(base.q, base.p)) - ang(sub(ref.b, ref.a))),
  );
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const [ax, ay] = ref.a;
  const offset: P2 = [
    r4(base.p[0] - (c * ax - s * ay)),
    r4(base.p[1] - (s * ax + c * ay)),
  ];
  return { ...u, ref, rotation, offset };
}

/** Reposiciona todos os fundos que têm pontos de referência (ponto base novo ou alterado). */
export function realignAll(list: Underlay[], base: BasePoint): Underlay[] {
  return list.map((u) => (u.ref ? alignToBase(u, u.ref, base) : u));
}

/** Ponto base a partir de dois pontos de um fundo, sem movê-lo (o desenho já está no lugar). */
export function baseFromUnderlay(u: Underlay, ref: UnderlayRef): BasePoint {
  const T = underlayTransform(u);
  const p = T(ref.a[0], ref.a[1]);
  const q = T(ref.b[0], ref.b[1]);
  return { p: [r4(p[0]), r4(p[1])], q: [r4(q[0]), r4(q[1])] };
}

function normAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

// ---- Conferência da unidade -------------------------------------------------------------------

/** Fatores entre unidades comuns (m, cm, mm, pol., pé). */
const UNIT_RATIOS: { ratio: number; text: string }[] = [
  { ratio: 10, text: "10× menor" },
  { ratio: 100, text: "100× menor" },
  { ratio: 1000, text: "1000× menor" },
  { ratio: 0.1, text: "10× maior" },
  { ratio: 0.01, text: "100× maior" },
  { ratio: 0.001, text: "1000× maior" },
  { ratio: 25.4, text: "25,4× menor (polegada)" },
  { ratio: 1 / 25.4, text: "25,4× maior (polegada)" },
  { ratio: 0.3048, text: "3,28× maior (pé)" },
  { ratio: 1 / 0.3048, text: "3,28× menor (pé)" },
];

export interface UnitCheck {
  /** Distância no projeto ÷ distância no desenho (1 = unidade certa). */
  ratio: number;
  /** Unidade corrigida (m por unidade do desenho), quando a diferença é um fator de unidade. */
  unitToM: number | null;
  /** Diferença sem fator conhecido (pontos diferentes ou escala errada): % */
  mismatchPct: number | null;
  text: string;
}

/** Confere a unidade do desenho pela distância entre os pontos de referência. */
export function checkUnit(
  u: Pick<Underlay, "unitToM">,
  ref: UnderlayRef,
  base: BasePoint,
): UnitCheck | null {
  const dd = len(sub(ref.b, ref.a));
  const dp = len(sub(base.q, base.p));
  if (dd < 1e-6 || dp < 1e-6) return null;
  const ratio = dp / dd;
  if (Math.abs(ratio - 1) <= 0.02) return null;
  const hit = UNIT_RATIOS.find((x) => Math.abs(ratio / x.ratio - 1) <= 0.03);
  if (hit) {
    const unitToM = u.unitToM * hit.ratio;
    return {
      ratio,
      unitToM,
      mismatchPct: null,
      text: `A distância entre os pontos no desenho está ${hit.text} que a do ponto base: a unidade do DWG parece errada.`,
    };
  }
  const pct = Math.round(Math.abs(ratio - 1) * 1000) / 10;
  return {
    ratio,
    unitToM: null,
    mismatchPct: pct,
    text: `A distância entre os pontos difere ${String(pct).replace(".", ",")}% da do ponto base. Confira se são os mesmos pontos.`,
  };
}

/** Reescala a geometria do fundo (troca de unidade), com os pontos de referência. */
export function rescaleUnderlay(u: Underlay, unitToM: number): Underlay {
  const k = unitToM / u.unitToM;
  const r = (v: number) => Math.round(v * k * 1000) / 1000;
  const rp = (p: P2): P2 => [r(p[0]), r(p[1])];
  return {
    ...u,
    unitToM,
    lines: u.lines.map((ln) => ({ ...ln, p: ln.p.map(r) })),
    texts: u.texts.map((t) => ({ ...t, p: rp(t.p), h: r(t.h) })),
    ...(u.ref ? { ref: { a: rp(u.ref.a), b: rp(u.ref.b) } } : {}),
    ...(u.inserts ? { inserts: u.inserts.map((i) => ({ ...i, p: rp(i.p) })) } : {}),
  };
}

// ---- Posição em relação ao modelo -------------------------------------------------------------

export interface Bounds2 {
  min: P2;
  max: P2;
}

/**
 * O fundo está sobre o modelo? Fração da área do desenho que cai dentro do modelo e distância
 * entre os centros (m).
 */
export function overlapWithModel(
  dwg: Bounds2,
  model: Bounds2,
): { overlap: number; distance: number } {
  const w = Math.max(
    0,
    Math.min(dwg.max[0], model.max[0]) - Math.max(dwg.min[0], model.min[0]),
  );
  const h = Math.max(
    0,
    Math.min(dwg.max[1], model.max[1]) - Math.max(dwg.min[1], model.min[1]),
  );
  const area = Math.max(
    1e-9,
    (dwg.max[0] - dwg.min[0]) * (dwg.max[1] - dwg.min[1]),
  );
  const ca: P2 = [(dwg.min[0] + dwg.max[0]) / 2, (dwg.min[1] + dwg.max[1]) / 2];
  const cb: P2 = [
    (model.min[0] + model.max[0]) / 2,
    (model.min[1] + model.max[1]) / 2,
  ];
  return { overlap: Math.min(1, (w * h) / area), distance: len(sub(ca, cb)) };
}

// ---- Cotas de nível no desenho ----------------------------------------------------------------

/** Lê uma cota de nível de um texto ("+3,06", "NÍVEL +3.06", "N.A. -0,15", "EL. +12,24", "▽ +6,12"). */
export function parseLevelText(t: string): number | null {
  const s = t.replace(/\\[A-Za-z][^;]*;|[{}]/g, " ").trim();
  // Só textos curtos (marca de nível), com sinal explícito ou precedidos de "nível", "N.", "EL".
  if (s.length > 24) return null;
  const m =
    /^(?:(?:n[íi]vel|niv\.?|n\.?\s*a\.?|n\.?|el\.?|cota|▽|▼|∇)\s*[:=]?\s*)?([+\-±])\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*(m)?$/i.exec(
      s,
    ) ??
    /^(?:n[íi]vel|niv\.?|n\.?\s*a\.?|el\.?|cota)\s*[:=]?\s*(\+|-|±)?\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*(m)?$/i.exec(
      s,
    );
  if (!m) return null;
  const v = Number(m[2].replace(",", "."));
  if (!Number.isFinite(v)) return null;
  return m[1] === "-" ? -v : v;
}

/**
 * Cota sugerida para o pavimento pelos textos de nível da planta: o valor mais frequente (as áreas
 * molhadas costumam ficar 1–2 cm abaixo; o piso principal é o que mais aparece). Em empate, o maior.
 */
export function suggestLevel(
  texts: string[],
): { level: number; count: number; total: number } | null {
  const counts = new Map<number, number>();
  let total = 0;
  for (const t of texts) {
    const v = parseLevelText(t);
    if (v == null || Math.abs(v) > 300) continue;
    const k = Math.round(v * 1000) / 1000;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    total++;
  }
  let best: { level: number; count: number } | null = null;
  for (const [level, count] of counts)
    if (
      !best ||
      count > best.count ||
      (count === best.count && level > best.level)
    )
      best = { level, count };
  return best ? { ...best, total } : null;
}

// ---- Marca na planta ------------------------------------------------------------------------------

/** Cor da marca do ponto base. */
export const BASE_POINT_COLOR = "#d9480f";
/** Camada da marca (DXF). */
export const BASE_POINT_LAYER = "PONTO-BASE";

/** Marca do ponto base: círculo com cruz, a direção até o segundo ponto e "PB" (tamanho em mm de papel). */
export function baseMarker(b: BasePoint, scale = 50, color = BASE_POINT_COLOR): Prim[] {
  const k = scale / 1000;
  const r = 3 * k;
  const [x, y] = b.p;
  const L = BASE_POINT_LAYER;
  return [
    { t: "circle", c: b.p, r, weight: 0.35, color, layer: L },
    { t: "line", a: [x - r * 1.6, y], b: [x + r * 1.6, y], weight: 0.25, color, layer: L },
    { t: "line", a: [x, y - r * 1.6], b: [x, y + r * 1.6], weight: 0.25, color, layer: L },
    { t: "line", a: b.p, b: b.q, weight: 0.18, dashed: true, color, layer: L },
    { t: "circle", c: b.q, r: r * 0.5, weight: 0.25, color, layer: L },
    { t: "text", p: [x + r * 1.2, y + r * 1.2], text: "PB", height: 2.5 * k, anchor: "start", color, layer: L },
  ];
}
