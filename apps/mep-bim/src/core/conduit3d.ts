// Modelo 3D dos eletrodutos como ficam na obra: trechos retos, curvas com raio nas mudanças de
// direção, luvas (rígidos: nas emendas das barras de 3 m e nas pontas das curvas) e superfície
// corrugada nos flexíveis. Geometria própria em mm, relativa à posição de cada peça (m).
import { DUCT_MATERIAL_COLOR } from "./dutos";
import { pipeBendFactor } from "./juntas";
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import { RUN_TYPE_BY_ID, type Run } from "./runs";
import { BUSWAY_LINES } from "./buswayCatalog";
import type { Vec3 } from "./types";

type RGB = [number, number, number];

/** Cor do material dos eletrodutos no 3D (modo de cor original). */
export const RUN_MATERIAL_COLOR: Record<string, string> = {
  "eletroduto-pvc": "#2a2a2a",
  "eletroduto-aco-eletrolitico": "#cfd4d9",
  "eletroduto-aco": "#9ea4a6",
  "eletroduto-flexivel": "#f4c20d",
  "eletroduto-flexivel-reforcado": "#ef7a12",
  "eletroduto-pead": "#1c1c1c",
  eletrocalha: "#b5bbc0",
  "frigorifica-cobre": "#3c3f44",
  "dreno-condensado": "#e6e8ea",
  perfilado: "#c6cbcf",
  leito: "#b9bec2",
  "barramento-cobre": "#c9cdc8",
  "barramento-aluminio": "#c9cdc8",
  ...DUCT_MATERIAL_COLOR,
  // Tubulações (cor do tubo do fabricante).
  "agua-fria": "#c9a46b",
  "agua-fria-roscavel": "#f0f0ee",
  "agua-quente": "#e1cda0",
  "agua-quente-aquatherm": "#e1cda0",
  "agua-fria-ppr": "#508c5f",
  "agua-quente-ppr": "#508c5f",
  "agua-fria-pex": "#c83c37",
  "agua-quente-pex": "#c83c37",
  esgoto: "#eeeeee",
  "esgoto-reforcado": "#dac8a0",
  ventilacao: "#eeeeee",
  pluvial: "#e2e4e6",
  "incendio-cpvc": "#e46e28",
  // Linhas de catálogo: cor do invólucro do fabricante.
  ...Object.fromEntries(BUSWAY_LINES.filter((l) => l.runTypeId).map((l) => [l.runTypeId!, l.cor])),
};

/** Raio de curvatura (em diâmetros): curva comercial do rígido e curvatura livre do flexível. */
export const BEND_RADIUS = { rigido: 1.5, flexivel: 6 };
/** Comprimento da barra do eletroduto rígido (m): uma luva a cada emenda. */
export const BAR_LENGTH = 3;

export const hexRgb = (h: string): RGB =>
  [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16) || 0) as RGB;
export const sub = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const add = (a: Vec3, b: Vec3): Vec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0];
};
/** Um vetor perpendicular a `d` (estável). */
export function perp(d: Vec3): Vec3 {
  const ref: Vec3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return norm(cross(d, ref));
}

export interface Ring {
  /** Centro (mm, relativo à peça). */
  p: Vec3;
  a: Vec3;
  b: Vec3;
  r: number;
}

/** Tubo por anéis (quads entre anéis consecutivos), com tampas opcionais nas pontas. */
export function tube(
  m: MeshBuilder,
  rings: Ring[],
  sides: number,
  color: RGB,
  capStart: boolean,
  capEnd: boolean,
) {
  const at = (g: Ring, k: number): Vec3 => {
    const t = (k / sides) * Math.PI * 2;
    return add(
      g.p,
      add(mul(g.a, Math.cos(t) * g.r), mul(g.b, Math.sin(t) * g.r)),
    );
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let k = 0; k < sides; k++)
      m.quad(
        at(rings[i], k),
        at(rings[i + 1], k),
        at(rings[i + 1], k + 1),
        at(rings[i], k + 1),
        color,
      );
  }
  if (capStart)
    for (let k = 0; k < sides; k++)
      m.tri(rings[0].p, at(rings[0], k + 1), at(rings[0], k), color);
  const e = rings[rings.length - 1];
  if (capEnd)
    for (let k = 0; k < sides; k++) m.tri(e.p, at(e, k), at(e, k + 1), color);
}

/** Corrugado: raio alternando ±6 % a cada meio passo. */
const corrugate = (r: number, i: number) => r * (i % 2 ? 0.94 : 1.06);

/** Anéis de um trecho reto de `a` a `b` (mm), corrugado ou não. */
function straightRings(
  a: Vec3,
  b: Vec3,
  r: number,
  pitch: number | null,
): Ring[] {
  const d = norm(sub(b, a));
  const u = perp(d);
  const w = cross(d, u);
  const L = len(sub(b, a));
  if (!pitch) return [a, b].map((p) => ({ p, a: u, b: w, r }));
  const n = Math.max(2, Math.round(L / (pitch / 2)));
  return Array.from({ length: n + 1 }, (_, i) => ({
    p: add(a, mul(d, (L * i) / n)),
    a: u,
    b: w,
    r: corrugate(r, i),
  }));
}

/** Anéis do arco tangente às direções d1 → d2, de p1 (raio R, mm). */
export function arcRings(
  p1: Vec3,
  d1: Vec3,
  d2: Vec3,
  R: number,
  r: number,
  pitch: number | null,
): Ring[] {
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
  const nIn = norm(sub(d2, mul(d1, dot(d1, d2)))); // para o centro da curva
  const c = add(p1, mul(nIn, R));
  const bin = norm(cross(d1, nIn));
  const arcLen = R * theta;
  const steps = pitch
    ? Math.max(2, Math.round(arcLen / (pitch / 2)))
    : Math.max(3, Math.ceil(theta / (Math.PI / 16)));
  const out: Ring[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = (theta * i) / steps;
    // Posição no arco: a partir de p1, girando em torno de c no plano (d1, nIn).
    const radial = add(mul(nIn, -Math.cos(f)), mul(d1, Math.sin(f))); // de c para o ponto
    const p = add(c, mul(radial, R));
    out.push({ p, a: norm(radial), b: bin, r: pitch ? corrugate(r, i) : r });
  }
  return out;
}

/** Luva: anel discreto (1,08 × D) com 0,7 × D de comprimento, centrado em `c` na direção `d`. */
export function coupling(
  m: MeshBuilder,
  c: Vec3,
  d: Vec3,
  D: number,
  color: RGB,
) {
  const h = 0.35 * D;
  const u = perp(d);
  const w = cross(d, u);
  const r = 0.54 * D;
  tube(
    m,
    [
      { p: sub(c, mul(d, h)), a: u, b: w, r },
      { p: add(c, mul(d, h)), a: u, b: w, r },
    ],
    16,
    color,
    true,
    true,
  );
}

export interface ConduitPiece {
  /** "reta": trecho `index` (com as curvas livres do flexível no fim); "curva": conexão `index` do trecho. */
  kind: "reta" | "curva";
  index: number;
  /** Origem da malha (m, cena). */
  position: Vec3;
  mesh: ComponentMesh;
}

/** É um eletroduto ou tubo circular (com modelo 3D próprio: curvas com raio e luvas/bolsas)? */
export const hasConduitModel = (run: Pick<Run, "typeId">) => {
  const t = RUN_TYPE_BY_ID[run.typeId];
  return !!t && t.profile === "circular" && (!!t.conduitMaterial || (t.segmentType === "IFCPIPESEGMENT" && !t.refnet));
};

/** Raio da curva em diâmetros: eletroduto (rígido e flexível) ou a conexão do tubo (fabricante). */
export function bendFactor(run: Pick<Run, "typeId">): number {
  const t = RUN_TYPE_BY_ID[run.typeId];
  if (t?.flexible) return BEND_RADIUS.flexivel;
  if (t?.conduitMaterial) return BEND_RADIUS.rigido;
  return pipeBendFactor(run);
}

/** Barra comercial (m): eletroduto 3 m; tubos de PVC, CPVC, PPR, cobre e aço, 6 m. */
const barLength = (run: Pick<Run, "typeId">) => (RUN_TYPE_BY_ID[run.typeId]?.conduitMaterial ? BAR_LENGTH : 6);

/**
 * Curvas do eletroduto (mm): direção de cada trecho e, em cada vértice interno, o recuo das
 * pontas retas, o raio efetivo e se a curva é conexão (peça própria). Usado no 3D e na planta.
 */
export function conduitBends(run: Pick<Run, "typeId" | "vertices" | "size">) {
  const t = RUN_TYPE_BY_ID[run.typeId];
  const v = run.vertices;
  const D = run.size.width;
  const flexible = !!t?.flexible;
  const n = v.length;
  const dirs: Vec3[] = [];
  const lens: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    dirs.push(norm(sub(v[i + 1], v[i])));
    lens.push(len(sub(v[i + 1], v[i])) * 1000);
  }
  // Recuo de cada vértice interno (mm) e raio efetivo da curva.
  const trim: number[] = new Array(n).fill(0);
  const radius: number[] = new Array(n).fill(0);
  const isFitting: boolean[] = new Array(n).fill(false);
  for (let i = 1; i < n - 1; i++) {
    const c = dot(dirs[i - 1], dirs[i]);
    const theta = Math.acos(Math.max(-1, Math.min(1, c)));
    if (theta < Math.PI / 180) continue;
    let R = bendFactor(run) * D;
    let tr = R * Math.tan(theta / 2);
    // Cada trecho cede até metade do comprimento a cada curva; o da ponta pode ceder quase tudo.
    const cap = Math.min(
      lens[i - 1] * (i - 1 === 0 ? 0.9 : 0.5),
      lens[i] * (i + 1 === n - 1 ? 0.9 : 0.5),
    );
    if (tr > cap) {
      tr = cap;
      R = tr / Math.tan(theta / 2);
    }
    trim[i] = tr;
    radius[i] = R;
    isFitting[i] =
      !flexible ||
      Math.abs(dirs[i - 1][1]) >= 0.7 ||
      Math.abs(dirs[i][1]) >= 0.7;
  }
  return { dirs, trim, radius, isFitting };
}

/**
 * Eixo do eletroduto como no 3D (m, cena): cada trecho reto recuado nas curvas e, no fim dele,
 * os pontos do arco até o trecho seguinte. A planta desenha este eixo para ficar igual ao 3D.
 */
export function conduitAxis(run: Pick<Run, "typeId" | "vertices" | "size">): { a: Vec3; b: Vec3; arc: Vec3[] }[] {
  const v = run.vertices;
  const n = v.length;
  const { dirs, trim, radius } = conduitBends(run);
  const out: { a: Vec3; b: Vec3; arc: Vec3[] }[] = [];
  for (let k = 0; k + 1 < n; k++) {
    const d = dirs[k];
    const a = add(v[k], mul(d, trim[k] / 1000));
    const b = sub(v[k + 1], mul(d, trim[k + 1] / 1000));
    const j = k + 1;
    const arc = j < n - 1 && trim[j] > 0 ? arcRings(b, dirs[j - 1], dirs[j], radius[j] / 1000, 0, null).map((r) => r.p).slice(1) : [];
    out.push({ a, b, arc });
  }
  return out;
}

const pieceCache = new WeakMap<Run, ConduitPiece[]>();

/**
 * Peças 3D de um eletroduto. As curvas que são conexões (rígido; flexível na subida/descida) são
 * peças próprias, na mesma ordem de `runFittings`; as curvas livres do flexível vão junto do trecho.
 */
export function conduitPieces(run: Run): ConduitPiece[] {
  const hit = pieceCache.get(run);
  if (hit) return hit;
  const t = RUN_TYPE_BY_ID[run.typeId];
  const v = run.vertices;
  const D = run.size.width;
  const r = D / 2;
  const flexible = !!t.flexible;
  const color = hexRgb(RUN_MATERIAL_COLOR[run.typeId] ?? "#8a8f96");
  const pitch = flexible ? 0.9 * D : null;
  const sides = flexible ? 10 : 16;
  const n = v.length;
  const mm = (p: Vec3): Vec3 => mul(p, 1000);
  const { dirs, trim, radius, isFitting } = conduitBends(run);
  const pieces: ConduitPiece[] = [];
  let fit = 0;
  for (let k = 0; k + 1 < n; k++) {
    const d = dirs[k];
    const a = add(mm(v[k]), mul(d, trim[k]));
    const b = sub(mm(v[k + 1]), mul(d, trim[k + 1]));
    const origin = mul(a, 1 / 1000);
    const rel = (p: Vec3) => sub(p, a);
    const m = new MeshBuilder();
    if (len(sub(b, a)) > 1e-3)
      tube(
        m,
        straightRings(rel(a), rel(b), r, pitch),
        sides,
        color,
        k === 0,
        k === n - 2 && !trim[k + 1],
      );
    if (!flexible) {
      // Luvas (bolsas, nos tubos): nas pontas junto às curvas e a cada barra.
      const L = len(sub(b, a));
      const bar = barLength(run) * 1000;
      if (trim[k] > 0) coupling(m, [0, 0, 0], d, D, color);
      if (trim[k + 1] > 0) coupling(m, rel(b), d, D, color);
      for (let s = bar; s < L - 100; s += bar)
        coupling(m, mul(d, s), d, D, color);
    }
    // Curva livre (flexível) no fim do trecho: na mesma peça.
    const j = k + 1;
    if (j < n - 1 && trim[j] > 0 && !isFitting[j])
      tube(
        m,
        arcRings(rel(b), dirs[j - 1], dirs[j], radius[j], r, pitch),
        sides,
        color,
        false,
        false,
      );
    pieces.push({ kind: "reta", index: k, position: origin, mesh: m.build() });
    if (j < n - 1 && trim[j] > 0 && isFitting[j]) {
      const cm = new MeshBuilder();
      tube(
        cm,
        arcRings([0, 0, 0], dirs[j - 1], dirs[j], radius[j], r, pitch),
        sides,
        color,
        false,
        false,
      );
      pieces.push({
        kind: "curva",
        index: fit,
        position: mul(b, 1 / 1000),
        mesh: cm.build(),
      });
    }
    if (j < n - 1 && trim[j] > 0 && isFitting[j]) fit++;
  }
  pieceCache.set(run, pieces);
  return pieces;
}
