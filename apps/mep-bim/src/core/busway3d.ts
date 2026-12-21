// Modelo 3D do barramento blindado como fica na obra, pela construção da linha de catálogo
// (buswayCatalog): barra colada em carcaça única (Gimi BX-E) ou em perfil I (Schneider KTA), barra
// espaçada fechada ou ventilada (BBTec, Novemp). Junções no comprimento do elemento do fabricante,
// saídas plug-in nas posições e na face do catálogo nas prumadas, suportes a cada 1,5 m nos trechos
// horizontais, cotovelos e tês em bloco e tampa de fim de linha. Geometria própria em mm, relativa à posição de cada peça (m). Só
// exibição: o traçado não muda.
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import { add, cross, dot, hexRgb, len, mul, norm, sub } from "./conduit3d";
import { floorNormals } from "./tray3d";
import { buswayCurrent, RUN_TYPE_BY_ID, runFittings, type Run } from "./runs";
import {
  buswayLineOfRunType,
  findRating,
  type BuswayLine,
  type BuswayRating,
} from "./buswayCatalog";
import type { Vec3 } from "./types";

type RGB = [number, number, number];

export const isBuswayRun = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "BUSBARSEGMENT";

export interface BuswayPiece {
  /** "reta": trecho `index`; "curva" e "te": conexão `index` do trecho (mesma ordem de `runFittings`). */
  kind: "reta" | "curva" | "te";
  index: number;
  /** Origem da malha (m, cena). */
  position: Vec3;
  mesh: ComponentMesh;
}

export interface BuswayModels {
  pieces: Map<number, BuswayPiece[]>;
  /** Conexões já desenhadas: `${runId}:${index}`. */
  handled: Set<string>;
}

/** Paralelepípedo orientado: centro `c`, eixos unitários ortogonais e meias-dimensões. */
function obox(
  m: MeshBuilder,
  c: Vec3,
  ax: [Vec3, Vec3, Vec3],
  h: [number, number, number],
  col: RGB,
) {
  let [a, b, n] = ax;
  if (dot(cross(a, b), n) < 0) n = mul(n, -1);
  const P = (i: number, j: number, k: number): Vec3 =>
    add(
      c,
      add(
        mul(a, i ? h[0] : -h[0]),
        add(mul(b, j ? h[1] : -h[1]), mul(n, k ? h[2] : -h[2])),
      ),
    );
  m.quad(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), col);
  m.quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1), col);
  m.quad(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1), col);
  m.quad(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), col);
  m.quad(P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0), col);
  m.quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1), col);
}

/** Elemento reto usual (m) e espaçamento máximo dos suportes (Enel: ≤ 1,5 m em elementos de 3 m). */
export const BUSWAY_ELEMENT = 3;
export const BUSWAY_SUPPORT = 1.5;
/** Perna dos cotovelos e tês além da face da seção que chega (mm): a junção fica na ponta dela. */
export const BUSWAY_LEG = 250;

const C = {
  bolt: hexRgb("#3b4046"),
  zinc: hexRgb("#9aa0a6"),
  plug: hexRgb("#5c6670"),
  slot: hexRgb("#1f2226"),
  dark: hexRgb("#4a4e53"),
  orange: hexRgb("#e26b1a"),
  red: hexRgb("#c0392b"),
  yellow: hexRgb("#f2c230"),
  cobre: hexRgb("#c26a35"),
  aluminio: hexRgb("#d4d8dc"),
};

const shade = (c: RGB, f: number) => c.map((v) => Math.round(v * f)) as RGB;

/** Linha genérica (tipos sem catálogo): barra colada em carcaça única. */
const GENERIC: BuswayLine = {
  id: "generico",
  fabricante: "Genérico",
  linha: "",
  construcao: "colada-caixa",
  ip: 55,
  material: "cobre",
  involucro: "",
  cor: "#c9cdc8",
  elemento: BUSWAY_ELEMENT,
  elementoDoCatalogo: false,
  juncao: 220,
  saidas: [750, 1500, 2250],
  janela: 300,
  fonte: "",
  ratings: [],
};

/** Linha de catálogo e tamanho de um barramento (genérico quando o tipo não é de catálogo). */
export function buswaySpec(r: Pick<Run, "typeId" | "size">): {
  line: BuswayLine;
  rating?: BuswayRating;
} {
  const line = buswayLineOfRunType(r.typeId);
  if (line) return { line, rating: findRating(line, buswayCurrent(r.size)) };
  return {
    line: {
      ...GENERIC,
      material: r.typeId === "barramento-aluminio" ? "aluminio" : "cobre",
    },
  };
}

interface Seg {
  /** Origem da peça (mm, cena). */
  o: Vec3;
  d: Vec3;
  u: Vec3;
  n: Vec3;
}

/** Contexto de desenho de um barramento: seção W (eixo u) × H (eixo n), linha e cores. */
interface Spec {
  W: number;
  H: number;
  line: BuswayLine;
  rating?: BuswayRating;
  body: RGB;
  mat: RGB;
}

/** Caixa alinhada ao trecho: de s0 a s1 em d, centro (cu, cn) e meias-dimensões (hu, hn). */
function sbox(
  m: MeshBuilder,
  g: Seg,
  s0: number,
  s1: number,
  cu: number,
  cn: number,
  hu: number,
  hn: number,
  col: RGB,
) {
  const c = add(
    g.o,
    add(mul(g.d, (s0 + s1) / 2), add(mul(g.u, cu), mul(g.n, cn))),
  );
  obox(m, c, [g.d, g.u, g.n], [(s1 - s0) / 2, hu, hn], col);
}

/** Carcaça retangular de barra colada (Gimi BX-E): frisos nas faces de H e divisão dos dutos. */
function housingColada(
  m: MeshBuilder,
  g: Seg,
  s0: number,
  s1: number,
  p: Spec,
) {
  const { W, H, body } = p;
  sbox(m, g, s0, s1, 0, 0, W / 2, H / 2, body);
  const rib = shade(body, 0.92);
  for (const sg of [-1, 1])
    for (const f of [-0.25, 0.25])
      sbox(m, g, s0, s1, sg * (W / 2 + 1), f * H, 1.2, 3, rib);
  const dutos = p.rating?.dutos ?? 1;
  for (let k = 1; k < dutos; k++)
    for (const sg of [-1, 1])
      sbox(
        m,
        g,
        s0,
        s1,
        sg * (W / 2 + 1),
        -H / 2 + (k * H) / dutos,
        1.4,
        4,
        shade(body, 0.8),
      );
}

/** Altura de cada perfil e vão do espaçador (Schneider KTA 5000 A: 2 × 244 + 130). */
function stacks(p: Spec) {
  const pilhas = p.rating?.pilhas ?? 1;
  const gap = pilhas > 1 ? 130 : 0;
  return { pilhas, gap, h: (p.H - gap * (pilhas - 1)) / pilhas };
}

/** Perfil I de barra colada (Schneider KTA): abas de W, alma estreita; pilhas unidas por espaçador. */
function housingPerfilI(
  m: MeshBuilder,
  g: Seg,
  s0: number,
  s1: number,
  p: Spec,
) {
  const { W, H, body } = p;
  const { pilhas, gap, h } = stacks(p);
  const web = 56;
  const tf = 2;
  const lip = 14;
  const webCol = shade(body, 0.9);
  for (let k = 0; k < pilhas; k++) {
    const cn = -H / 2 + h / 2 + k * (h + gap);
    for (const sn of [-1, 1]) {
      sbox(m, g, s0, s1, 0, cn + sn * (h / 2 - tf / 2), W / 2, tf / 2, body);
      for (const su of [-1, 1])
        sbox(
          m,
          g,
          s0,
          s1,
          su * (W / 2 - tf / 2),
          cn + sn * (h / 2 - tf - lip / 2),
          tf / 2,
          lip / 2,
          body,
        );
    }
    sbox(m, g, s0, s1, 0, cn, web / 2, h / 2 - tf, webCol);
  }
  for (let k = 1; k < pilhas; k++)
    sbox(
      m,
      g,
      s0,
      s1,
      0,
      -H / 2 + k * (h + gap) - gap / 2,
      26,
      gap / 2,
      C.zinc,
    );
}

/** Barra espaçada (BBTec, Novemp): laterais, tampas com abas e, no ventilado, tampas perfuradas. */
function housingEspacada(
  m: MeshBuilder,
  g: Seg,
  s0: number,
  s1: number,
  p: Spec,
  vent: boolean,
) {
  const { W, H, body } = p;
  const cov = 14;
  const ov = 10;
  sbox(m, g, s0, s1, 0, 0, W / 2, H / 2 - cov, shade(body, 0.95));
  for (const sn of [-1, 1]) {
    sbox(m, g, s0, s1, 0, sn * (H / 2 - 0.75), W / 2 + ov, 0.75, body);
    for (const su of [-1, 1])
      sbox(
        m,
        g,
        s0,
        s1,
        su * (W / 2 + ov - 0.75),
        sn * (H / 2 - cov / 2),
        0.75,
        cov / 2,
        body,
      );
    if (vent) {
      const rowsN = Math.max(2, Math.floor((W - 40) / 45));
      const pitch = (W - 60) / (rowsN - 1);
      for (let s = s0 + 120; s < s1 - 120; s += 180)
        for (let r = 0; r < rowsN; r++)
          sbox(
            m,
            g,
            s - 25,
            s + 25,
            -W / 2 + 30 + r * pitch,
            (sn * H) / 2,
            9,
            0.6,
            C.slot,
          );
    }
  }
}

function housing(m: MeshBuilder, g: Seg, s0: number, s1: number, p: Spec) {
  switch (p.line.construcao) {
    case "colada-perfil-i":
      return housingPerfilI(m, g, s0, s1, p);
    case "espacada-fechada":
      return housingEspacada(m, g, s0, s1, p, false);
    case "espacada-ventilada":
      return housingEspacada(m, g, s0, s1, p, true);
    default:
      return housingColada(m, g, s0, s1, p);
  }
}

/** Junção entre elementos, no formato de cada fabricante. */
function joint(m: MeshBuilder, g: Seg, s: number, p: Spec) {
  const { W, H, line } = p;
  const J = line.juncao / 2;
  if (line.construcao === "colada-perfil-i") {
    sbox(m, g, s - J, s + J, 0, 0, W / 2 + 4, H / 2 + 6, C.dark);
    sbox(m, g, s - 18, s + 18, W / 2 + 13, 0, 9, 18, C.orange);
    return;
  }
  if (line.construcao === "colada-caixa") {
    sbox(m, g, s - J, s + J, 0, 0, W / 2 + 6, H / 2 + 8, shade(p.body, 0.88));
    // Parafuso único de cabeça de quebra, nas duas faces de H.
    for (const sg of [-1, 1]) {
      sbox(m, g, s - 20, s + 20, sg * (W / 2 + 7.5), 0, 1.5, 20, C.zinc);
      sbox(m, g, s - 12, s + 12, sg * (W / 2 + 17), 0, 8, 12, C.bolt);
    }
    sbox(m, g, s + 40, s + 95, W / 2 + 6.5, H / 4, 0.5, H / 10, C.yellow);
    sbox(m, g, s + 55, s + 80, W / 2 + 7.2, H / 4, 0.4, H / 16, p.mat);
    return;
  }
  // Barra espaçada: luva de emenda que cobre as abas, com parafusos nas tampas.
  sbox(m, g, s - J, s + J, 0, 0, W / 2 + 14, H / 2 + 4, shade(p.body, 0.86));
  for (const su of [-W / 4, W / 4])
    sbox(m, g, s - 10, s + 10, su, H / 2 + 12, 10, 8, C.bolt);
}

/** Saída de derivação plug-in, na face de cada fabricante. */
function tapOff(m: MeshBuilder, g: Seg, s: number, p: Spec) {
  const { W, H, line } = p;
  const L = line.janela / 2;
  if (line.construcao === "colada-caixa") {
    // Na face de 137 mm (+n): excede H em 28 mm; tampa articulada e lacre.
    sbox(m, g, s - L, s + L, 0, H / 2 + 14, W / 2 - 8, 14, shade(p.body, 0.95));
    for (const k of [-1, 0, 1])
      sbox(m, g, s - L + 45, s + L - 45, k * 34, H / 2 + 28.5, 6, 0.5, C.slot);
    sbox(m, g, s + L - 40, s + L - 15, 0, H / 2 + 30, 10, 2.5, C.red);
    return;
  }
  if (line.construcao === "colada-perfil-i") {
    const { pilhas, gap, h } = stacks(p);
    for (let k = 0; k < pilhas; k++) {
      const cn = -H / 2 + h / 2 + k * (h + gap);
      sbox(m, g, s - L, s + L, 31, cn, 3, h * 0.35, C.plug);
      for (let i = 0; i < 4; i++)
        sbox(
          m,
          g,
          s - L + 35 + i * 60,
          s - L + 70 + i * 60,
          34.5,
          cn,
          0.5,
          h * 0.1,
          C.slot,
        );
      sbox(m, g, s - L, s + L, W / 2 - 20, cn + h * 0.35, 16, 2, C.red);
    }
    return;
  }
  // Barra espaçada: janela do cofre de derivação na lateral (+u).
  sbox(m, g, s - L, s + L, W / 2 + 3, 0, 3, H * 0.3, C.plug);
  sbox(m, g, s - L + 40, s + L - 40, W / 2 + 6.5, 0, 0.5, H * 0.12, C.slot);
}

/** Suporte de trecho horizontal: perfil sob o invólucro e dois tirantes até 300 mm acima dele. */
function hanger(m: MeshBuilder, g: Seg, s: number, W: number, H: number) {
  sbox(m, g, s - 22, s + 22, 0, -H / 2 - 26, W / 2 + 90, 18, C.zinc);
  for (const sg of [-1, 1])
    sbox(m, g, s - 5, s + 5, sg * (W / 2 + 65), 141, 5, H / 2 + 185, C.zinc);
}

/** Meias-extensões do perfil (W × H, eixos u e n) projetadas na direção `a`. */
const ext = (a: Vec3, u: Vec3, n: Vec3, W: number, H: number) =>
  Math.abs(dot(a, u)) * (W / 2) + Math.abs(dot(a, n)) * (H / 2);

/** Bloco de cotovelo/tê nos eixos (d1, u1, n1), cobrindo os perfis dos trechos que chegam. */
function block(
  m: MeshBuilder,
  c: Vec3,
  ax: [Vec3, Vec3, Vec3],
  legs: { d: Vec3; u: Vec3; n: Vec3 }[],
  W: number,
  H: number,
  body: RGB,
): [number, number, number] {
  const h = ax.map(
    (a) => Math.max(...legs.map((l) => ext(a, l.u, l.n, W, H))) + 6,
  ) as [number, number, number];
  obox(m, c, ax, h, body);
  // Frisos de reforço nas faces do bloco.
  obox(m, c, ax, [h[0] + 1, h[1] * 0.5, h[2] + 1], shade(body, 0.92));
  return h;
}

/** Recuo de um trecho que chega ao bloco, na direção `d` (meia-extensão do bloco). */
const reach = (d: Vec3, ax: [Vec3, Vec3, Vec3], h: [number, number, number]) =>
  ax.reduce((s, a, i) => s + Math.abs(dot(d, a)) * h[i], 0);

function specOf(r: Run): Spec {
  const { line, rating } = buswaySpec(r);
  return {
    W: r.size.width,
    H: r.size.height,
    line,
    rating,
    body: hexRgb(line.cor),
    mat: line.material === "aluminio" ? C.aluminio : C.cobre,
  };
}

const cache = new WeakMap<Run[], BuswayModels>();

/** Peças 3D dos barramentos blindados de `runs`. Índices das conexões iguais aos de `runFittings(runs)`. */
export function buswayModels(runs: Run[]): BuswayModels {
  const hit = cache.get(runs);
  if (hit) return hit;
  const out: BuswayModels = { pieces: new Map(), handled: new Set() };
  const bus = runs.filter(isBuswayRun);
  if (!bus.length) {
    cache.set(runs, out);
    return out;
  }
  const push = (id: number, p: BuswayPiece) =>
    out.pieces.set(id, [...(out.pieces.get(id) ?? []), p]);
  const byId = new Map(runs.map((r) => [r.id, r]));
  const frame = (r: Run) => {
    const v = r.vertices.map((p) => mul(p, 1000));
    const dirs: Vec3[] = [];
    const lens: number[] = [];
    for (let i = 0; i + 1 < v.length; i++) {
      dirs.push(norm(sub(v[i + 1], v[i])));
      lens.push(len(sub(v[i + 1], v[i])));
    }
    const ns = floorNormals(dirs);
    return { v, dirs, lens, ns, us: dirs.map((d, i) => norm(cross(d, ns[i]))) };
  };
  const frames = new Map(bus.map((r) => [r.id, frame(r)]));
  // Recuo extra nas pontas (ramais de tês) e pontas ligadas a outro barramento (sem tampa).
  const endTrim = new Map<number, [number, number]>();
  const joined = new Map<number, [boolean, boolean]>();

  // Tês entre barramentos: bloco no ponto do principal; o ramal recua até a face do bloco.
  for (const fit of runFittings(runs)) {
    if (fit.kind !== "te") continue;
    const branch = byId.get(fit.runId)!;
    if (!isBuswayRun(branch)) continue;
    const p = mul(fit.position, 1000);
    const host = bus.find((t) => {
      if (t.id === branch.id) return false;
      const f = frames.get(t.id)!;
      return f.dirs.some((d, k) => {
        const s = Math.max(0, Math.min(f.lens[k], dot(sub(p, f.v[k]), d)));
        return len(sub(p, add(f.v[k], mul(d, s)))) < 5;
      });
    });
    if (!host) continue;
    const hf = frames.get(host.id)!;
    let k = 0;
    let best = Infinity;
    hf.dirs.forEach((d, i) => {
      const s = Math.max(0, Math.min(hf.lens[i], dot(sub(p, hf.v[i]), d)));
      const dist = len(sub(p, add(hf.v[i], mul(d, s))));
      if (dist < best) {
        best = dist;
        k = i;
      }
    });
    const bf = frames.get(branch.id)!;
    const atStart = len(sub(bf.v[0], p)) <= len(sub(bf.v[bf.v.length - 1], p));
    const bi = atStart ? 0 : bf.dirs.length - 1;
    const away = atStart ? bf.dirs[0] : mul(bf.dirs[bi], -1);
    const W = Math.max(host.size.width, branch.size.width);
    const H = Math.max(host.size.height, branch.size.height);
    const ax: [Vec3, Vec3, Vec3] = [hf.dirs[k], hf.us[k], hf.ns[k]];
    const mb = new MeshBuilder();
    const h = block(
      mb,
      [0, 0, 0],
      ax,
      [
        { d: hf.dirs[k], u: hf.us[k], n: hf.ns[k] },
        { d: away, u: bf.us[bi], n: bf.ns[bi] },
      ],
      W,
      H,
      hexRgb(buswaySpec(host).line.cor),
    );
    // Perna do ramal até a junção (W/2 da principal + 250), e as junções da peça na principal.
    const bSpec = specOf(branch);
    const hSpec = specOf(host);
    const r0 = reach(away, ax, h);
    const tr = r0 - 6 + BUSWAY_LEG;
    housing(mb, { o: [0, 0, 0], d: away, u: bf.us[bi], n: bf.ns[bi] }, r0, tr, bSpec);
    const alongHost = reach(hf.dirs[k], ax, h) - 6 + BUSWAY_LEG;
    const hg: Seg = { o: [0, 0, 0], d: hf.dirs[k], u: hf.us[k], n: hf.ns[k] };
    for (const sg of [-1, 1]) joint(mb, hg, sg * alongHost, hSpec);
    const et = endTrim.get(branch.id) ?? [0, 0];
    et[atStart ? 0 : 1] = tr;
    endTrim.set(branch.id, et);
    const jn = joined.get(branch.id) ?? [false, false];
    jn[atStart ? 0 : 1] = true;
    joined.set(branch.id, jn);
    push(branch.id, {
      kind: "te",
      index: fit.index,
      position: mul(p, 1 / 1000),
      mesh: mb.build(),
    });
    out.handled.add(`${branch.id}:${fit.index}`);
  }

  // Pontas que encostam na ponta de outro barramento: emenda, sem tampa.
  for (const r of bus) {
    const f = frames.get(r.id)!;
    const jn = joined.get(r.id) ?? [false, false];
    [f.v[0], f.v[f.v.length - 1]].forEach((e, i) => {
      if (
        bus.some(
          (o) =>
            o.id !== r.id &&
            [o.vertices[0], o.vertices[o.vertices.length - 1]].some(
              (q) => len(sub(mul(q, 1000), e)) < 5,
            ),
        )
      )
        jn[i] = true;
    });
    joined.set(r.id, jn);
  }

  for (const r of bus) {
    const f = frames.get(r.id)!;
    const W = r.size.width;
    const H = r.size.height;
    const spec = specOf(r);
    const { line } = spec;
    const E = line.elemento * 1000;
    const n = f.v.length;
    const trim: number[] = new Array(n).fill(0);
    const et = endTrim.get(r.id);
    if (et) {
      trim[0] = et[0];
      trim[n - 1] = et[1];
    }
    let fit = 0;
    // Cotovelos: bloco no vértice; os trechos recuam até as faces dele.
    const elbows: { i: number; mesh: ComponentMesh }[] = [];
    for (let i = 1; i < n - 1; i++) {
      const d1 = f.dirs[i - 1];
      const d2 = f.dirs[i];
      const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
      if (theta < Math.PI / 180) continue;
      const ax: [Vec3, Vec3, Vec3] = [d1, f.us[i - 1], f.ns[i - 1]];
      const mb = new MeshBuilder();
      const h = block(
        mb,
        [0, 0, 0],
        ax,
        [
          { d: d1, u: f.us[i - 1], n: f.ns[i - 1] },
          { d: d2, u: f.us[i], n: f.ns[i] },
        ],
        W,
        H,
        spec.body,
      );
      // Pernas do cotovelo: da face do bloco até a junção (meia seção + 250 mm do vértice).
      const r1 = reach(d1, ax, h);
      const r2 = reach(d2, ax, h);
      const leg = Math.max(r1, r2) - 6 + BUSWAY_LEG;
      housing(mb, { o: [0, 0, 0], d: mul(d1, -1), u: mul(f.us[i - 1], -1), n: f.ns[i - 1] }, r1, leg, spec);
      housing(mb, { o: [0, 0, 0], d: d2, u: f.us[i], n: f.ns[i] }, r2, leg, spec);
      trim[i] = leg;
      elbows.push({ i, mesh: mb.build() });
    }
    // Distância acumulada ao longo do eixo, para as junções a cada 3 m.
    let acc = 0;
    for (let k = 0; k + 1 < n; k++) {
      const d = f.dirs[k];
      const t0 = Math.min(trim[k], f.lens[k] * 0.5);
      const t1 = Math.min(trim[k + 1], f.lens[k] * 0.5);
      const a = add(f.v[k], mul(d, t0));
      const Ls = f.lens[k] - t0 - t1;
      const g: Seg = { o: a, d, u: f.us[k], n: f.ns[k] };
      const local: Seg = { ...g, o: [0, 0, 0] };
      const m = new MeshBuilder();
      if (Ls > 1) {
        housing(m, local, 0, Ls, spec);
        // Junções a cada elemento (contando desde o início do barramento) e nas faces dos blocos.
        const J = line.juncao / 2 + 10;
        for (
          let s = Math.ceil((acc + t0 + 1) / E) * E;
          s < acc + t0 + Ls - J;
          s += E
        )
          if (s - acc - t0 > J) joint(m, local, s - acc - t0, spec);
        if (trim[k] > 0 && k > 0) joint(m, local, line.juncao / 2, spec);
        if (trim[k + 1] > 0 && k + 1 < n - 1)
          joint(m, local, Ls - line.juncao / 2, spec);
        const vertical = Math.abs(d[1]) > 0.9;
        if (vertical) {
          // Prumada: saídas plug-in nas posições do catálogo em cada elemento.
          const first = acc + t0;
          for (let e = Math.floor(first / E) * E; e < first + Ls; e += E)
            for (const so of line.saidas) {
              const s = e + so - first;
              if (s > line.janela / 2 + J && s < Ls - line.janela / 2 - J)
                tapOff(m, local, s, spec);
            }
        } else {
          const S = BUSWAY_SUPPORT * 1000;
          const nS = Math.max(1, Math.ceil(Ls / S));
          for (let j = 0; j < nS; j++)
            hanger(m, local, ((j + 0.5) * Ls) / nS, W, H);
        }
        // Tampa de fim de linha nas pontas livres.
        const jn = joined.get(r.id)!;
        const cap = (s: number) =>
          obox(
            m,
            add(local.o, mul(d, s)),
            [d, local.u, local.n],
            [10, W / 2 + 10, H / 2 + 10],
            shade(spec.body, 0.85),
          );
        if (k === 0 && !jn[0] && !trim[0]) cap(-10);
        if (k + 1 === n - 1 && !jn[1] && !trim[n - 1]) cap(Ls + 10);
      }
      push(r.id, {
        kind: "reta",
        index: k,
        position: mul(a, 1 / 1000),
        mesh: m.build(),
      });
      acc += f.lens[k];
      const el = elbows.find((e) => e.i === k + 1);
      if (el) {
        push(r.id, {
          kind: "curva",
          index: fit,
          position: mul(f.v[k + 1], 1 / 1000),
          mesh: el.mesh,
        });
        out.handled.add(`${r.id}:${fit}`);
        fit++;
      }
    }
  }
  cache.set(runs, out);
  return out;
}
