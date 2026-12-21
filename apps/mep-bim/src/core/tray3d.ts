// Modelo 3D de eletrocalhas e perfilados como ficam na obra: chapa em U com abas viradas para dentro,
// fundo perfurado, talas de emenda nas junções das barras, curvas com raio (eletrocalha) ou junções
// em meia-esquadria (perfilado), tês com raio e saída para eletroduto na parede da eletrocalha.
// Geometria própria em mm, relativa à posição de cada peça (m). Só exibição: o traçado não muda.
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import {
  add,
  coupling,
  cross,
  dot,
  hexRgb,
  len,
  mul,
  norm,
  perp,
  RUN_MATERIAL_COLOR,
  sub,
} from "./conduit3d";
import { RUN_TYPE_BY_ID, runFittings, type Run } from "./runs";
import { traySupports, type TraySupport } from "./traySupports";
import type { InstallSettings } from "./conduits";
import { LADDER_RUNG, TRAY_FINISH_COLOR, trayBendRadius, trayModelOf, trayNeck, trayPieceRadius, trayReducerLength, traySegments, type TrayModel } from "./bandejamento";
import { ductLayout, leftOf } from "./ductLayout";
import type { Vec3 } from "./types";

type RGB = [number, number, number];

/** Eletrocalha ou perfilado (segmento de bandeja/canaleta metálica). */
export const isTrayRun = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "CABLETRAYSEGMENT";

interface TraySpec {
  /** Leito: duas longarinas em C com travessas (sem fundo). */
  ladder?: { flange: number };
  /** Fundo furado (eletrocalha/perfilado perfurado). */
  holes: boolean;
  /** Aba virada para dentro no topo das paredes (mm). */
  lip: number;
  /** Retorno da aba para baixo (perfilado em C). */
  ret: number;
  /** Raio interno das curvas e tês (mm); null: junção em meia-esquadria. */
  radius: number | null;
  /** Comprimento da barra (m): uma emenda a cada junção. */
  bar: number;
  /** Furo oblongo do fundo: [largura, comprimento] (mm), passo e espaçamento entre colunas. */
  slot: [number, number];
  pitch: number;
  colPitch: number;
}

const ELETROCALHA: TraySpec = {
  holes: true,
  lip: 12,
  ret: 0,
  radius: 100,
  bar: 3,
  slot: [7, 25],
  pitch: 50,
  colPitch: 35,
};
const PERFILADO: TraySpec = {
  holes: true,
  lip: 9,
  ret: 6,
  radius: null,
  bar: 6,
  slot: [9, 20],
  pitch: 50,
  colPitch: 99,
};
export const traySpec = (typeId: string) =>
  typeId === "perfilado" ? PERFILADO : ELETROCALHA;

/**
 * Especificação 3D pelo modelo escolhido no trecho (linha, fundo, barra, aba do leito):
 * tipo U sem aba, tipo C com aba de 7 mm, estrutural com a virola no topo (aba e retorno de 6 mm),
 * perfilado em C com retorno; leito com longarinas de aba de 19 mm.
 */
export function traySpecOf(r: Pick<Run, "typeId" | "params">): TraySpec {
  const m: TrayModel = trayModelOf(r);
  if (m.kind === "perfilado") return { ...PERFILADO, holes: m.floor === "perfurada", bar: m.bar };
  if (m.kind === "leito")
    return { ...ELETROCALHA, holes: false, lip: 0, ret: 0, radius: trayBendRadius(r.typeId, 0), bar: m.bar, ladder: { flange: m.flange === "interna" ? -19 : 19 } };
  const lip = m.line === "u" ? 0 : m.line === "c" ? 7 : 6;
  const ret = m.line === "estrutural" ? 6 : 0;
  return { ...ELETROCALHA, holes: m.floor === "perfurada", lip, ret, bar: m.bar };
}
/** Junção do perfilado: trecho de cada lado do vértice que forma a peça (mm). */
const JOINT = 60;
const HOLE = hexRgb("#4b5056");

export interface TrayPiece {
  /** "reta": trecho `index`; "curva" e "te": conexão `index` do trecho (mesma ordem de `runFittings`). */
  kind: "reta" | "curva" | "te";
  index: number;
  /** Origem da malha (m, cena). */
  position: Vec3;
  mesh: ComponentMesh;
}

export interface TrayModels {
  /** Peças 3D por trecho (eletrocalhas, perfilados e saídas dos eletrodutos que chegam nelas). */
  pieces: Map<number, TrayPiece[]>;
  /** Eletrodutos encurtados até a parede/fundo da eletrocalha (só exibição). */
  conduits: Map<number, Run>;
  /** Conexões já desenhadas por estas peças: `${runId}:${index}`. */
  handled: Set<string>;
}

// ---- Geometria ---------------------------------------------------------------------------

/** Rotação de `v` em torno do eixo unitário `k` (Rodrigues). */
function rotate(v: Vec3, k: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

/** Leva a normal `n` da direção d1 para d2 sem torção (transporte paralelo). */
function transport(n: Vec3, d1: Vec3, d2: Vec3): Vec3 {
  const ax = cross(d1, d2);
  if (len(ax) < 1e-9) return n;
  const ang = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
  const r = rotate(n, norm(ax), ang);
  return norm(sub(r, mul(d2, dot(r, d2))));
}

/**
 * Normal do fundo de cada trecho: para cima nos horizontais; nas subidas/descidas, a que vem do
 * trecho horizontal vizinho pela curva vertical.
 */
export function floorNormals(dirs: Vec3[]): Vec3[] {
  const out: Vec3[] = new Array(dirs.length);
  const horiz = (d: Vec3) => Math.abs(d[1]) < 0.9;
  const level = (d: Vec3) => norm(sub([0, 1, 0], mul(d, d[1])));
  const k0 = dirs.findIndex(horiz);
  if (k0 < 0) return dirs.map((d) => perp(d));
  out[k0] = level(dirs[k0]);
  for (let i = k0 + 1; i < dirs.length; i++)
    out[i] = horiz(dirs[i])
      ? level(dirs[i])
      : transport(out[i - 1], dirs[i - 1], dirs[i]);
  for (let i = k0 - 1; i >= 0; i--)
    out[i] = horiz(dirs[i])
      ? level(dirs[i])
      : transport(out[i + 1], dirs[i + 1], dirs[i]);
  return out;
}

/** Lateral do perfil: u = d × n. */
const lateral = (d: Vec3, n: Vec3) => norm(cross(d, n));

interface Profile {
  pts: [number, number][];
  /** Lado de cada aresta (pts[i] → pts[i+1]): -1 parede esquerda, 0 fundo, +1 parede direita. */
  side: number[];
}

/**
 * Perfis da seção, centrados no eixo (x lateral, y normal ao fundo): uma polilinha em U/C
 * (eletrocalha, perfilado) ou as duas longarinas em C do leito.
 */
function profilesOf(w: number, h: number, s: TraySpec): Profile[] {
  const a = w / 2;
  const b = h / 2;
  if (s.ladder) {
    const f = s.ladder.flange;
    const rail = (sd: number): Profile => ({
      pts: [
        [sd * (a + f), b],
        [sd * a, b],
        [sd * a, -b],
        [sd * (a + f), -b],
      ],
      side: [sd, sd, sd],
    });
    return [rail(-1), rail(1)];
  }
  return [profileOf(w, h, s)];
}

/** Perfil em U (eletrocalha) ou C (perfilado), centrado no eixo: x lateral, y normal ao fundo. */
function profileOf(w: number, h: number, s: TraySpec): Profile {
  const a = w / 2;
  const b = h / 2;
  const L = Math.min(s.lip, a * 0.45);
  const pts: [number, number][] = [
    ...(s.ret && L ? ([[-a + L, b - s.ret]] as [number, number][]) : []),
    ...(L ? ([[-a + L, b]] as [number, number][]) : []),
    [-a, b],
    [-a, -b],
    [a, -b],
    [a, b],
    ...(L ? ([[a - L, b]] as [number, number][]) : []),
    ...(s.ret && L ? ([[a - L, b - s.ret]] as [number, number][]) : []),
  ];
  const side = pts.slice(1).map((p, i) => {
    const q = pts[i];
    if (q[1] === -b && p[1] === -b) return 0;
    return q[0] + p[0] < 0 ? -1 : 1;
  });
  return { pts, side };
}

const ringAt = (c: Vec3, u: Vec3, n: Vec3, pr: Profile): Vec3[] =>
  pr.pts.map(([x, y]) => add(c, add(mul(u, x), mul(n, y))));

/** Leva os pontos do anel, ao longo de d, até o plano de meia-esquadria (normal m) por v. */
const miter = (ring: Vec3[], v: Vec3, d: Vec3, m: Vec3): Vec3[] =>
  ring.map((p) => add(p, mul(d, -dot(sub(p, v), m) / dot(d, m))));

/** Chapa entre anéis consecutivos; `skip(i, side)` omite as paredes de um lado num intervalo. */
function sweep(
  m: MeshBuilder,
  rings: Vec3[][],
  pr: Profile,
  color: RGB,
  skip?: (i: number, side: number) => boolean,
) {
  for (let i = 0; i + 1 < rings.length; i++)
    for (let e = 0; e + 1 < pr.pts.length; e++) {
      if (skip?.(i, pr.side[e])) continue;
      m.quad(
        rings[i][e],
        rings[i + 1][e],
        rings[i + 1][e + 1],
        rings[i][e + 1],
        color,
      );
    }
}

/** Retângulo (centro c, semieixos ea·ha e eb·hb). */
function rect(
  m: MeshBuilder,
  c: Vec3,
  ea: Vec3,
  ha: number,
  eb: Vec3,
  hb: number,
  color: RGB,
) {
  const p = (i: number, j: number) =>
    add(c, add(mul(ea, i * ha), mul(eb, j * hb)));
  m.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), color);
}

interface Opening {
  s0: number;
  s1: number;
  side: number;
}

interface SegCtx {
  a: Vec3; // início (mm, cena)
  b: Vec3; // fim
  d: Vec3;
  n: Vec3;
  u: Vec3;
  /** Emendas nas pontas (junto a curvas/tês). */
  jointStart: boolean;
  jointEnd: boolean;
  /** Meia-esquadria nas pontas (perfilado): [vértice, normal do plano]. */
  miterStart?: [Vec3, Vec3];
  miterEnd?: [Vec3, Vec3];
  openings: Opening[];
}

/** Trecho reto: chapa, furos do fundo, talas de emenda (eletrocalha) ou chapa sob o fundo (perfilado). */
function straight(
  m: MeshBuilder,
  o: Vec3,
  c: SegCtx,
  prs: Profile[],
  w: number,
  h: number,
  s: TraySpec,
  color: RGB,
) {
  const L = len(sub(c.b, c.a));
  if (L < 1e-3) return;
  const at = (t: number) => sub(add(c.a, mul(c.d, t)), o);
  const cuts = [0, L];
  for (const op of c.openings)
    cuts.push(Math.max(0, Math.min(L, op.s0)), Math.max(0, Math.min(L, op.s1)));
  const ss = [...new Set(cuts.map((x) => Math.round(x * 100) / 100))].sort(
    (x, y) => x - y,
  );
  for (const pr of prs) {
    const rings = ss.map((t) => ringAt(at(t), c.u, c.n, pr));
    if (c.miterStart)
      rings[0] = miter(rings[0], sub(c.miterStart[0], o), c.d, c.miterStart[1]);
    if (c.miterEnd)
      rings[rings.length - 1] = miter(
        rings[rings.length - 1],
        sub(c.miterEnd[0], o),
        c.d,
        c.miterEnd[1],
      );
    sweep(m, rings, pr, color, (i, side) => {
      if (!side) return false;
      const mid = (ss[i] + ss[i + 1]) / 2;
      return c.openings.some(
        (op) => op.side === side && mid > op.s0 && mid < op.s1,
      );
    });
  }
  const a = w / 2;
  const b = h / 2;
  // Leito: travessas em C (38 x 19) apoiadas na aba de baixo das longarinas.
  if (s.ladder) {
    const rw = LADDER_RUNG.width / 2;
    const rh = LADDER_RUNG.height;
    const dark: RGB = color.map((k) => Math.round(k * 0.9)) as RGB;
    for (let t = LADDER_RUNG.pitch / 2; t <= L - rw; t += LADDER_RUNG.pitch) {
      if (c.openings.some((op) => t > op.s0 - rw && t < op.s1 + rw)) continue;
      const base = add(at(t), mul(c.n, -b));
      rect(m, add(base, mul(c.n, rh)), c.d, rw, c.u, a, dark);
      for (const sd of [-1, 1]) rect(m, add(base, add(mul(c.n, rh / 2), mul(c.d, sd * rw))), c.u, a, c.n, rh / 2, dark);
    }
  }
  // Furos oblongos do fundo (os dois lados da chapa).
  const cols = Math.max(1, Math.floor((w - 30) / s.colPitch));
  const margin = 30;
  for (let t = margin; s.holes && t <= L - margin; t += s.pitch) {
    if (c.openings.some((op) => t > op.s0 - 20 && t < op.s1 + 20)) continue;
    for (let j = 0; j < cols; j++) {
      const x = (j - (cols - 1) / 2) * s.colPitch;
      for (const y of [-b + 0.6, -b - 0.6])
        rect(
          m,
          add(at(t), add(mul(c.u, x), mul(c.n, y))),
          c.d,
          s.slot[1] / 2,
          c.u,
          s.slot[0] / 2,
          HOLE,
        );
    }
  }
  // Emendas: nas pontas junto às conexões e a cada barra.
  const joints: number[] = [];
  if (c.jointStart) joints.push(0);
  if (c.jointEnd) joints.push(L);
  for (let t = s.bar * 1000; t < L - 100; t += s.bar * 1000) joints.push(t);
  const dark: RGB = color.map((k) => Math.round(k * 0.82)) as RGB;
  for (const t of joints) {
    if (s.radius === null) {
      // Perfilado: chapa de emenda sob o fundo.
      rect(m, add(at(t), mul(c.n, -b - 1.2)), c.d, 60, c.u, a - 2, dark);
      continue;
    }
    for (const sd of [-1, 1]) {
      if (
        c.openings.some(
          (op) => op.side === sd && t > op.s0 - 50 && t < op.s1 + 50,
        )
      )
        continue;
      const p = add(at(t), add(mul(c.u, sd * (a + 1.2)), mul(c.n, -2)));
      rect(m, p, c.d, 50, c.n, b - 8, dark);
      // Rasgos 25 x 7 da emenda: a 18,75 e 37,5 mm de cada ponta de barra, em duas linhas.
      const rows = b > 30 ? [-(b - 18), b - 18] : [0];
      for (const dx of [-37.5, -18.75, 18.75, 37.5])
        for (const dy of rows)
          rect(
            m,
            add(add(p, mul(c.u, sd * 0.8)), add(mul(c.d, dx), mul(c.n, dy))),
            c.d,
            3.5,
            c.n,
            12.5,
            HOLE,
          );
    }
  }
}

/** Curva com raio entre d1 e d2, de p1 (mm, relativo): normal do fundo de n1 para n2, com torção se preciso. */
function bend(
  m: MeshBuilder,
  p1: Vec3,
  d1: Vec3,
  d2: Vec3,
  n1: Vec3,
  n2: Vec3,
  R: number,
  prs: Profile[],
  color: RGB,
  segs = 0,
) {
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
  const nIn = norm(sub(d2, mul(d1, dot(d1, d2))));
  const ax = norm(cross(d1, d2));
  const c = add(p1, mul(nIn, R));
  const ntEnd = rotate(n1, ax, theta);
  const phi = Math.atan2(dot(cross(ntEnd, n2), d2), dot(ntEnd, n2));
  // Segmentada: gomos retos (as seções nos cantos dos gomos); curvilínea: arco fino.
  const steps = segs > 0 ? segs : Math.max(4, Math.ceil(theta / (Math.PI / 24)));
  for (const pr of prs) {
    const rings: Vec3[][] = [];
    for (let i = 0; i <= steps; i++) {
      const f = (theta * i) / steps;
      const p = add(c, mul(add(mul(nIn, -Math.cos(f)), mul(d1, Math.sin(f))), R));
      const d = rotate(d1, ax, f);
      const n = rotate(rotate(n1, ax, f), d, (phi * f) / theta);
      rings.push(ringAt(p, lateral(d, n), n, pr));
    }
    sweep(m, rings, pr, color);
  }
}

// ---- Montagem -----------------------------------------------------------------------------

interface Frame {
  v: Vec3[]; // vértices (mm)
  dirs: Vec3[];
  lens: number[];
  ns: Vec3[];
}

function frameOf(r: Run): Frame {
  const v = r.vertices.map((p) => mul(p, 1000));
  const dirs: Vec3[] = [];
  const lens: number[] = [];
  for (let i = 0; i + 1 < v.length; i++) {
    dirs.push(norm(sub(v[i + 1], v[i])));
    lens.push(len(sub(v[i + 1], v[i])));
  }
  return { v, dirs, lens, ns: floorNormals(dirs) };
}

/** Trecho com o eixo deslocado `u` (m) para a esquerda do sentido dele, no plano (cantos em meia-esquadria). */
function shiftRun(r: Run, u: number): Run {
  const v = r.vertices;
  const hl = (i: number): Vec3 | null => {
    if (i < 0 || i + 1 >= v.length) return null;
    const d = sub(v[i + 1], v[i]);
    const h = Math.hypot(d[0], d[2]);
    return h < 1e-6 ? null : leftOf([d[0] / h, 0, d[2] / h]);
  };
  const vertices = v.map((p, i) => {
    let a: Vec3 | null = null;
    for (let k = i - 1; k >= 0 && !a; k--) a = hl(k);
    let b: Vec3 | null = null;
    for (let k = i; k + 1 < v.length && !b; k++) b = hl(k);
    const n1 = a ?? b;
    const n2 = b ?? a;
    if (!n1 || !n2) return p;
    const m = norm(add(n1, n2));
    const c = Math.max(0.25, dot(m, n1));
    return add(p, mul(m, u / c));
  });
  return { ...r, vertices };
}

interface EndCut {
  /** Recuo da ponta (mm). */
  trim: number;
}

/** Ponto mais próximo do eixo de `r`: segmento e distância ao longo dele (mm). */
function onRun(f: Frame, p: Vec3): { k: number; s: number; dist: number } {
  let best = { k: 0, s: 0, dist: Infinity };
  for (let k = 0; k < f.dirs.length; k++) {
    const s = Math.max(0, Math.min(f.lens[k], dot(sub(p, f.v[k]), f.dirs[k])));
    const dist = len(sub(p, add(f.v[k], mul(f.dirs[k], s))));
    if (dist < best.dist) best = { k, s, dist };
  }
  return best;
}

const cache = new WeakMap<Run[], { S?: InstallSettings; out: TrayModels }>();

const ZINC = hexRgb("#9aa0a6");

/** Caixa orientada (centro c, eixos unitários ortogonais, meias-medidas h). */
function box(m: MeshBuilder, c: Vec3, ax: [Vec3, Vec3, Vec3], h: [number, number, number], color: RGB) {
  const P = (i: number, j: number, k: number) => add(c, add(mul(ax[0], i * h[0]), add(mul(ax[1], j * h[1]), mul(ax[2], k * h[2]))));
  for (const s of [-1, 1]) {
    m.quad(P(s, -1, -1), P(s, 1, -1), P(s, 1, 1), P(s, -1, 1), color);
    m.quad(P(-1, s, -1), P(1, s, -1), P(1, s, 1), P(-1, s, 1), color);
    m.quad(P(-1, -1, s), P(1, -1, s), P(1, 1, s), P(-1, 1, s), color);
  }
}

/** Suporte no ponto `p` (mm, relativo à origem da peça) de uma bandeja w × h com eixos d, u, n. */
function drawSupport(m: MeshBuilder, sp: TraySupport, p: Vec3, d: Vec3, u: Vec3, n: Vec3, w: number, h: number) {
  const bottom = add(p, mul(n, -h / 2));
  if (sp.kind === "vertical") {
    // Cantoneira atrás do fundo, presa na parede.
    box(m, add(p, mul(n, -h / 2 - 12)), [u, d, n], [w / 2 + 35, 20, 10], ZINC);
    return;
  }
  if (sp.kind === "mao-francesa") {
    const wall = -(w / 2 + 60);
    box(m, add(bottom, add(mul(n, -10), mul(u, (wall + w / 2 + 10) / 2))), [u, d, n], [(w / 2 + 10 - wall) / 2, 19, 10], ZINC);
    box(m, add(bottom, add(mul(n, -135), mul(u, wall - 5))), [u, d, n], [5, 19, 135], ZINC);
    // Braço inclinado da mão-francesa.
    const a = add(bottom, add(mul(n, -250), mul(u, wall)));
    const b = add(bottom, add(mul(n, -20), mul(u, w / 4)));
    const ax = norm(sub(b, a));
    box(m, mul(add(a, b), 0.5), [ax, d, norm(cross(ax, d))], [len(sub(b, a)) / 2, 12, 5], ZINC);
    return;
  }
  // Suspenso: travessa sob o fundo e tirantes até a laje.
  box(m, add(bottom, mul(n, -10)), [u, d, n], [w / 2 + 40, 19, 10], ZINC);
  const rodLen = sp.rod * 1000;
  const r = sp.rodSize === '3/8"' ? 5 : 3.5;
  const xs = sp.rods === 1 ? [0] : [-(w / 2 + 25), w / 2 + 25];
  for (const x of xs) {
    const from = add(bottom, add(mul(n, -20), mul(u, x)));
    const toY = h + 20 + rodLen;
    box(m, add(from, mul(n, toY / 2)), [u, d, n], [r, r, toY / 2], ZINC);
  }
}

/**
 * Peças 3D das eletrocalhas e perfilados de `runs` (já na posição de exibição), com os tês entre
 * eles e as saídas dos eletrodutos que chegam numa eletrocalha. Índices das conexões iguais aos
 * de `runFittings(runs)`.
 */
export function trayModels(runs: Run[], S?: InstallSettings): TrayModels {
  const hit = cache.get(runs);
  if (hit && hit.S === S) return hit.out;
  const out: TrayModels = {
    pieces: new Map(),
    conduits: new Map(),
    handled: new Set(),
  };
  const trays = runs.filter(isTrayRun);
  if (!trays.length) {
    cache.set(runs, { S, out });
    return out;
  }
  const byId = new Map(runs.map((r) => [r.id, r]));
  // Redução à direita/esquerda: o trecho menor desloca para alinhar a parede reta com a do maior.
  const lay = ductLayout(runs);
  const offU = (r: Run) => lay.offset.get(r.id)?.u ?? 0;
  const frames = new Map<number, Frame>(trays.map((r) => [r.id, frameOf(offU(r) ? shiftRun(r, offU(r)) : r)]));
  const cuts = new Map<number, [EndCut, EndCut]>();
  const openings = new Map<number, Map<number, Opening[]>>();
  const extra: { runId: number; piece: TrayPiece }[] = [];
  const color = (r: Run) => (isTrayRun(r) ? hexRgb(TRAY_FINISH_COLOR[trayModelOf(r).finish]) : hexRgb(RUN_MATERIAL_COLOR[r.typeId] ?? "#b5bbc0"));

  const fittings = runFittings(runs);
  // Redução (concêntrica) na ponta do trecho menor e terminal de fechamento na ponta livre.
  for (const fit of fittings) {
    if (fit.kind !== "reducao" && fit.kind !== "terminal") continue;
    const r = byId.get(fit.runId);
    if (!r || !isTrayRun(r)) continue;
    const f = frames.get(r.id)!;
    const p = mul(fit.position, 1000);
    const last = f.v.length - 1;
    const atStart = len(sub(f.v[0], p)) <= len(sub(f.v[last], p));
    const d = atStart ? f.dirs[0] : mul(f.dirs[f.dirs.length - 1], -1);
    const n = atStart ? f.ns[0] : f.ns[f.ns.length - 1];
    const u = lateral(d, n);
    const segLen = atStart ? f.lens[0] : f.lens[f.lens.length - 1];
    const spec = traySpecOf(r);
    const w = r.size.width;
    const h = r.size.height;
    const col = color(r);
    const mb = new MeshBuilder();
    if (fit.kind === "terminal") {
      // Tampa na ponta, um pouco para fora para não brigar com a chapa.
      rect(mb, mul(d, -1), u, w / 2, n, h / 2, col.map((k) => Math.round(k * 0.88)) as RGB);
    } else {
      const W = fit.size.width;
      const H = fit.size.height;
      const Lr = Math.min(trayReducerLength(r, W, w), segLen * 0.8);
      const big = profilesOf(W, H, spec);
      const small = profilesOf(w, h, spec);
      // Ponta menor deslocada na redução com parede reta (u: esquerda do sentido do trecho).
      const shift = mul(leftOf(d), offU(r) * 1000 * (atStart ? 1 : -1));
      big.forEach((pb, i) => {
        const ps = small[i];
        if (!ps || ps.pts.length !== pb.pts.length) return;
        sweep(mb, [ringAt([0, 0, 0], u, n, pb), ringAt(add(mul(d, Lr), shift), u, n, ps)], ps, col);
      });
      const c = cuts.get(r.id) ?? [{ trim: 0 }, { trim: 0 }];
      c[atStart ? 0 : 1] = { trim: Lr };
      cuts.set(r.id, c);
    }
    extra.push({ runId: r.id, piece: { kind: "te", index: fit.index, position: fit.position, mesh: mb.build() } });
    out.handled.add(`${r.id}:${fit.index}`);
  }

  for (const fit of fittings) {
    if (fit.kind !== "te") continue;
    const branch = byId.get(fit.runId)!;
    const p = mul(fit.position, 1000);
    const host = trays.find((t) => {
      const f = frames.get(t.id)!;
      return t.id !== branch.id && onRun(f, p).dist < 5;
    });
    if (!host) continue;
    const hf = frames.get(host.id)!;
    const { k, s } = onRun(hf, p);
    const e = hf.dirs[k];
    const n = hf.ns[k];
    const u = lateral(e, n);
    const W = host.size.width;
    const H = host.size.height;
    const bv = branch.vertices.map((q) => mul(q, 1000));
    const atStart = len(sub(bv[0], p)) <= len(sub(bv[bv.length - 1], p));
    const away = atStart
      ? norm(sub(bv[1], bv[0]))
      : norm(sub(bv[bv.length - 2], bv[bv.length - 1]));
    const firstLen = atStart
      ? len(sub(bv[1], bv[0]))
      : len(sub(bv[bv.length - 2], bv[bv.length - 1]));
    const spec = traySpecOf(host);
    const key = `${branch.id}:${fit.index}`;
    const hc = color(host);

    if (isTrayRun(branch)) {
      // Junção 45°: o ramal inclinado termina na parede da principal (sem raio), com a peça cobrindo
      // o encontro (fundo e paredes) e a ponta reta.
      if (Math.abs(dot(away, e)) > 0.3 && Math.abs(dot(away, n)) < 0.3 && Math.abs(dot(away, e)) < 0.9) {
        const side = Math.sign(dot(away, u)) || 1;
        const us = mul(u, side);
        const ca = dot(away, us);
        if (ca < 0.3) continue;
        const wb = branch.size.width;
        const hb = branch.size.height;
        const ub = lateral(away, n);
        // Onde as bordas do ramal tocam a parede da principal (distância ao longo do ramal).
        const ts = [-1, 1].map((sg) => (W / 2 - dot(mul(ub, (sg * wb) / 2), us)) / ca);
        const nk = trayNeck(host);
        const trim = Math.max(...ts) + Math.max(nk, 50);
        if (firstLen < trim + 20) continue;
        const c = cuts.get(branch.id) ?? [{ trim: 0 }, { trim: 0 }];
        c[atStart ? 0 : 1] = { trim };
        cuts.set(branch.id, c);
        const E = [-1, 1].map((sg, i) => add(mul(ub, (sg * wb) / 2), mul(away, ts[i])));
        const T = [-1, 1].map((sg) => add(mul(ub, (sg * wb) / 2), mul(away, trim)));
        const along = E.map((q) => dot(q, e));
        const ho = openings.get(host.id) ?? new Map<number, Opening[]>();
        ho.set(k, [...(ho.get(k) ?? []), { s0: s + Math.min(...along), s1: s + Math.max(...along), side }]);
        openings.set(host.id, ho);
        const mb = new MeshBuilder();
        const fl = mul(n, -H / 2);
        const bc = color(branch);
        const up = mul(n, hb);
        if (!spec.ladder) mb.quad(add(fl, E[0]), add(fl, T[0]), add(fl, T[1]), add(fl, E[1]), bc);
        for (let i = 0; i < 2; i++) mb.quad(add(fl, E[i]), add(fl, T[i]), add(add(fl, T[i]), up), add(add(fl, E[i]), up), bc);
        extra.push({ runId: branch.id, piece: { kind: "te", index: fit.index, position: mul(p, 1 / 1000), mesh: mb.build() } });
        out.handled.add(key);
        continue;
      }
      if (Math.abs(dot(away, e)) > 0.3) continue;
      // Tê vertical de subida/descida: o ramal nasce no topo (ou sob o fundo) da principal.
      if (Math.abs(dot(away, n)) > 0.7) {
        const depth = H / 2;
        if (firstLen < depth + 20) continue;
        const c = cuts.get(branch.id) ?? [{ trim: 0 }, { trim: 0 }];
        c[atStart ? 0 : 1] = { trim: depth };
        cuts.set(branch.id, c);
        out.handled.add(key);
        continue;
      }
      // Tê horizontal entre bandejas: abre a parede da principal; cantos com raio na eletrocalha.
      if (Math.abs(dot(away, n)) > 0.3) continue;
      const wb = branch.size.width;
      const hb = branch.size.height;
      // Raio do tê (ou da cruzeta) pela largura da principal, ou o fixo; tê/cruzeta retos sem raio.
      const cross = fit.tray?.kind === "te" && fit.tray.cross;
      const R = spec.radius === null ? 0 : (trayPieceRadius(host, cross ? "cruzeta" : "te-h", W) ?? 0);
      const nk = spec.radius === null ? 0 : trayNeck(host);
      const trim = W / 2 + R + nk;
      if (firstLen < trim + 20) continue;
      const side = Math.sign(dot(away, u)) || 1;
      const c = cuts.get(branch.id) ?? [{ trim: 0 }, { trim: 0 }];
      c[atStart ? 0 : 1] = { trim };
      cuts.set(branch.id, c);
      const ho = openings.get(host.id) ?? new Map<number, Opening[]>();
      ho.set(k, [
        ...(ho.get(k) ?? []),
        { s0: s - wb / 2 - R, s1: s + wb / 2 + R, side },
      ]);
      openings.set(host.id, ho);
      const mb = new MeshBuilder();
      const fl = mul(n, -H / 2);
      const bc = color(branch);
      if (R > 0) {
        const steps = 8;
        for (const tau of [-1, 1]) {
          const C = add(fl, add(mul(e, (tau * wb) / 2), mul(away, W / 2)));
          const Q = add(
            fl,
            add(mul(e, tau * (wb / 2 + R)), mul(away, W / 2 + R)),
          );
          const P = (i: number) => {
            const ph = ((Math.PI / 2) * i) / steps;
            return add(
              Q,
              add(
                mul(away, -R * Math.cos(ph)),
                mul(e, -tau * R * Math.sin(ph)),
              ),
            );
          };
          for (let i = 0; i < steps; i++) {
            const p0 = P(i);
            const p1 = P(i + 1);
            if (!spec.ladder) mb.tri(C, p0, p1, bc);
            const up = mul(n, hb);
            mb.quad(p0, p1, add(p1, up), add(p0, up), bc);
            const r0 = mul(norm(sub(p0, Q)), spec.lip);
            const r1 = mul(norm(sub(p1, Q)), spec.lip);
            mb.quad(
              add(p0, up),
              add(p1, up),
              add(add(p1, up), r1),
              add(add(p0, up), r0),
              bc,
            );
          }
        }
        // Fundo entre a parede da principal e o início do ramal (o leito não tem fundo: uma travessa).
        if (spec.ladder) {
          const rw = LADDER_RUNG.width / 2;
          rect(mb, add(fl, add(mul(n, LADDER_RUNG.height), mul(away, W / 2 + R - rw))), e, wb / 2, away, rw, bc);
        } else rect(mb, add(fl, mul(away, W / 2 + R / 2)), e, wb / 2, away, R / 2, bc);
      }
      if (spec.radius !== null && nk > 0) {
        // Ponta reta da peça no ramal.
        const a0 = add(p, mul(away, W / 2 + R));
        straight(mb, p, { a: a0, b: add(a0, mul(away, nk)), d: away, n, u: lateral(away, n), jointStart: false, jointEnd: false, openings: [] }, profilesOf(wb, hb, traySpecOf(branch)), wb, hb, { ...traySpecOf(branch), pitch: 1e9 }, bc);
      }
      if (R <= 0 && spec.radius === null) {
        // Perfilado: junção T sob o fundo.
        rect(
          mb,
          add(mul(n, -H / 2 - 1.2), mul(away, W / 4 + 20)),
          e,
          wb / 2 + 40,
          away,
          W / 4 + 20,
          hc.map((x) => Math.round(x * 0.82)) as RGB,
        );
      }
      extra.push({
        runId: branch.id,
        piece: {
          kind: "te",
          index: fit.index,
          position: mul(p, 1 / 1000),
          mesh: mb.build(),
        },
      });
      out.handled.add(key);
      continue;
    }

    // Eletroduto chegando na eletrocalha: termina na parede (ou no fundo/topo), com saída.
    const t = RUN_TYPE_BY_ID[branch.typeId];
    if (t.profile !== "circular") continue;
    const into = mul(away, -1);
    const depth =
      Math.abs(dot(into, n)) > 0.7
        ? H / 2
        : Math.abs(dot(into, u)) > 0.7
          ? W / 2
          : null;
    if (depth === null || firstLen < depth + 20) continue;
    const verts = branch.vertices.slice();
    const end = add(p, mul(away, depth));
    verts[atStart ? 0 : verts.length - 1] = mul(end, 1 / 1000);
    out.conduits.set(branch.id, { ...branch, vertices: verts });
    const D = branch.size.width;
    const mb = new MeshBuilder();
    const q1 = perp(away);
    const q2 = cross(away, q1);
    rect(mb, mul(away, 1.5), q1, 0.9 * D, q2, 0.9 * D, hc);
    coupling(mb, mul(away, 0.75 * D + 1.5), away, D, hc);
    extra.push({
      runId: branch.id,
      piece: {
        kind: "te",
        index: fit.index,
        position: mul(end, 1 / 1000),
        mesh: mb.build(),
      },
    });
    out.handled.add(key);
  }

  const supports = new Map<string, TraySupport[]>();
  for (const sp of traySupports(trays, { settings: S })) {
    const k = `${sp.runId}:${sp.segment}`;
    supports.set(k, [...(supports.get(k) ?? []), sp]);
  }
  for (const r of trays) {
    const f = frames.get(r.id)!;
    const spec = traySpecOf(r);
    const w = r.size.width;
    const h = r.size.height;
    const pr = profilesOf(w, h, spec);
    const col = color(r);
    const n = f.v.length;
    const tm = trayModelOf(r);
    // Cotovelo (perfilado e construção reta): meia-esquadria.
    const mitered = spec.radius === null || tm.build === "reta";
    const neck = trayNeck(r);
    /** Recuo do trecho reto em cada vértice: `trim` antes (fim do trecho que chega), `trimOut` depois. */
    const trim = new Array(n).fill(0);
    const trimOut = new Array(n).fill(0);
    const arcT = new Array(n).fill(0);
    const radius = new Array(n).fill(0);
    const segsAt = new Array(n).fill(0);
    // Desvio: duas curvas horizontais de 45° opostas e próximas (≤ 0,6 m) formam uma peça.
    const turnAt = (i: number) => {
      if (i < 1 || i >= n - 1) return 0;
      const a = f.dirs[i - 1];
      const b = f.dirs[i];
      if (Math.abs(a[1]) > 0.1 || Math.abs(b[1]) > 0.1) return 0;
      const ang = (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
      if (Math.abs(ang - 45) > 3) return 0;
      return a[2] * b[0] - a[0] * b[2] > 0 ? 1 : -1;
    };
    const offFirst = new Set<number>();
    if (!mitered || spec.radius !== null)
      for (let k = 1; k < n - 2; k++) {
        const t = turnAt(k);
        if (t !== 0 && turnAt(k + 1) === -t && f.lens[k] <= 600 + 1e-3) {
          offFirst.add(k);
          k++;
        }
      }
    for (let i = 1; i < n - 1; i++) {
      const d1 = f.dirs[i - 1];
      const d2 = f.dirs[i];
      const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
      if (theta < Math.PI / 180) continue;
      // Cada trecho cede até metade do comprimento a cada curva; o da ponta pode ceder quase tudo.
      const cap = Math.min(
        f.lens[i - 1] * (i - 1 === 0 ? 0.9 : 0.5),
        f.lens[i] * (i + 1 === n - 1 ? 0.9 : 0.5),
      );
      const nIn = norm(sub(d2, mul(d1, dot(d1, d2))));
      const vertical = Math.abs(nIn[1]) > 0.5 || Math.abs(d1[1]) > 0.5 || Math.abs(d2[1]) > 0.5;
      if (spec.radius === null || (mitered && !vertical)) {
        // Perfilado: junção curta; cotovelo reto da eletrocalha: a peça vai até a ponta reta.
        const leg = spec.radius === null ? JOINT : (w / 2) * Math.tan(theta / 2) + Math.max(neck, 50);
        trim[i] = trimOut[i] = Math.min(leg, cap);
        continue;
      }
      const u1 = lateral(d1, f.ns[i - 1]);
      const ext =
        Math.abs(dot(nIn, u1)) * (w / 2) +
        Math.abs(dot(nIn, f.ns[i - 1])) * (h / 2);
      // Raio da peça pela largura e pelo tipo (horizontal; vertical interna: fundo do lado de dentro,
      // subindo a partir do horizontal; externa), como no catálogo, ou o raio fixo.
      const inner = Math.abs(d1[1]) <= 0.5 ? nIn[1] > 0 : d1[1] < 0;
      const piece = !vertical ? "curva-h" : inner ? "curva-v-int" : "curva-v-ext";
      const ri = trayPieceRadius(r, piece, w) ?? (tm.build === "reta" ? 0 : trayBendRadius(r.typeId, w, vertical) ?? spec.radius);
      let R = ext + ri;
      let tr = R * Math.tan(theta / 2);
      if (tr > cap) {
        tr = cap;
        R = tr / Math.tan(theta / 2);
      }
      arcT[i] = tr;
      radius[i] = R;
      segsAt[i] = traySegments(r, (theta * 180) / Math.PI);
      const nk = Math.max(0, Math.min(neck, cap - tr));
      trim[i] = tr + (offFirst.has(i - 1) ? 0 : nk);
      trimOut[i] = tr + (offFirst.has(i) ? 0 : nk);
    }
    const endCut = cuts.get(r.id);
    if (endCut) {
      trim[0] = trimOut[0] = endCut[0].trim;
      trim[n - 1] = trimOut[n - 1] = endCut[1].trim;
    }
    const pieces: TrayPiece[] = [];
    let fit = 0;
    const ho = openings.get(r.id);
    for (let k = 0; k + 1 < n; k++) {
      const d = f.dirs[k];
      const a = add(f.v[k], mul(d, trimOut[k]));
      const b = sub(f.v[k + 1], mul(d, trim[k + 1]));
      const nn = f.ns[k];
      const m = new MeshBuilder();
      const miterAt = (i: number): [Vec3, Vec3] | undefined =>
        i > 0 && i < n - 1 && trim[i] > 0 && arcT[i] === 0
          ? [f.v[i], norm(add(f.dirs[i - 1], f.dirs[i]))]
          : undefined;
      // Trecho dentro do desvio: faz parte da peça (sem emendas).
      const inOffset = offFirst.has(k);
      straight(
        m,
        a,
        {
          a,
          b,
          d,
          n: nn,
          u: lateral(d, nn),
          jointStart: trimOut[k] > 0 && !inOffset,
          jointEnd: trim[k + 1] > 0 && !inOffset,
          openings: (ho?.get(k) ?? []).map((o) => ({
            ...o,
            s0: o.s0 - trimOut[k],
            s1: o.s1 - trimOut[k],
          })),
        },
        pr,
        w,
        h,
        spec,
        col,
      );
      for (const sp of supports.get(`${r.id}:${k}`) ?? [])
        drawSupport(m, sp, sub(mul(sp.position, 1000), a), d, lateral(d, nn), nn, w, h);
      pieces.push({
        kind: "reta",
        index: k,
        position: mul(a, 1 / 1000),
        mesh: m.build(),
      });
      const j = k + 1;
      if (j < n - 1 && trim[j] > 0) {
        const cm = new MeshBuilder();
        if (arcT[j] > 0) {
          // Ponta reta antes e depois do arco (peças com pescoço).
          const d1 = f.dirs[j - 1];
          const d2 = f.dirs[j];
          const n1 = trim[j] - arcT[j];
          const n2 = trimOut[j] - arcT[j];
          const flat = { ...spec, pitch: 1e9 };
          if (n1 > 0.5)
            straight(cm, b, { a: b, b: add(b, mul(d1, n1)), d: d1, n: f.ns[j - 1], u: lateral(d1, f.ns[j - 1]), jointStart: false, jointEnd: false, openings: [] }, pr, w, h, flat, col);
          bend(
            cm,
            mul(d1, n1),
            d1,
            d2,
            f.ns[j - 1],
            f.ns[j],
            radius[j],
            pr,
            col,
            segsAt[j],
          );
          if (n2 > 0.5) {
            const e0 = add(f.v[j], mul(d2, arcT[j]));
            straight(cm, b, { a: e0, b: add(e0, mul(d2, n2)), d: d2, n: f.ns[j], u: lateral(d2, f.ns[j]), jointStart: false, jointEnd: false, openings: [] }, pr, w, h, flat, col);
          }
        } else {
          // Perfilado: dois toquinhos em meia-esquadria formando a junção.
          const mi = miterAt(j)!;
          const d1 = f.dirs[j - 1];
          const d2 = f.dirs[j];
          const st = (
            from: Vec3,
            to: Vec3,
            dd: Vec3,
            ns: Vec3,
            mStart?: [Vec3, Vec3],
            mEnd?: [Vec3, Vec3],
          ) =>
            straight(
              cm,
              b,
              {
                a: from,
                b: to,
                d: dd,
                n: ns,
                u: lateral(dd, ns),
                jointStart: false,
                jointEnd: false,
                miterStart: mStart,
                miterEnd: mEnd,
                openings: [],
              },
              pr,
              w,
              h,
              { ...spec, pitch: 1e9 },
              col,
            );
          st(b, f.v[j], d1, f.ns[j - 1], undefined, mi);
          st(f.v[j], add(f.v[j], mul(d2, trimOut[j])), d2, f.ns[j], mi, undefined);
        }
        pieces.push({
          kind: "curva",
          index: fit,
          position: mul(b, 1 / 1000),
          mesh: cm.build(),
        });
        out.handled.add(`${r.id}:${fit}`);
        fit++;
      }
    }
    out.pieces.set(r.id, pieces);
  }
  for (const { runId, piece } of extra) {
    const list = out.pieces.get(runId) ?? [];
    list.push(piece);
    out.pieces.set(runId, list);
  }
  cache.set(runs, { S, out });
  return out;
}
