// Modelo 3D do barramento blindado como fica na obra: invólucro com nervuras, junções a cada
// elemento de 3 m (monobloco com parafuso de torque e etiqueta do material), janelas de derivação
// plug-in nas prumadas, suportes a cada 1,5 m nos trechos horizontais, cotovelos e tês em bloco e
// tampa de fim de linha. Geometria própria em mm, relativa à posição de cada peça (m). Só
// exibição: o traçado não muda.
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import { add, cross, dot, hexRgb, len, mul, norm, sub } from "./conduit3d";
import { floorNormals } from "./tray3d";
import { RUN_TYPE_BY_ID, runFittings, type Run } from "./runs";
import type { Vec3 } from "./types";

type RGB = [number, number, number];

export const isBuswayRun = (r: Pick<Run, "typeId">) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "BUSBARSEGMENT";

/** Comprimento do elemento reto (m) e espaçamento máximo dos suportes (Enel: ≤ 1,5 m em elementos de 3 m). */
export const BUSWAY_ELEMENT = 3;
export const BUSWAY_SUPPORT = 1.5;

const C = {
  housing: hexRgb("#c9cdc8"),
  rib: hexRgb("#b4b8b3"),
  joint: hexRgb("#7d858c"),
  bolt: hexRgb("#3b4046"),
  zinc: hexRgb("#9aa0a6"),
  plug: hexRgb("#5c6670"),
  slot: hexRgb("#1f2226"),
  yellow: hexRgb("#f2c230"),
  cobre: hexRgb("#c26a35"),
  aluminio: hexRgb("#d4d8dc"),
};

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

/** Pacotes lado a lado (largura total → número de invólucros de 130 mm). */
export const buswayPacks = (width: number) =>
  Math.max(1, Math.round((width + 20) / 150));

interface Seg {
  /** Origem da peça (mm, cena). */
  o: Vec3;
  d: Vec3;
  u: Vec3;
  n: Vec3;
}

/** Invólucro reto de s0 a s1 (mm ao longo de d, a partir de o). */
function housing(
  m: MeshBuilder,
  g: Seg,
  s0: number,
  s1: number,
  W: number,
  H: number,
) {
  const packs = buswayPacks(W);
  const pw = packs > 1 ? (W - 20 * (packs - 1)) / packs : W;
  const L = (s1 - s0) / 2;
  const mid = add(g.o, mul(g.d, (s0 + s1) / 2));
  for (let k = 0; k < packs; k++) {
    const c = add(mid, mul(g.u, (k - (packs - 1) / 2) * (pw + 20)));
    obox(m, c, [g.d, g.u, g.n], [L, pw / 2, H / 2], C.housing);
    // Nervuras nas faces laterais e abas nas faces de cima e de baixo.
    for (const sg of [-1, 1]) {
      for (const t of [-H / 4, 0, H / 4])
        obox(
          m,
          add(c, add(mul(g.u, sg * (pw / 2 + 2)), mul(g.n, t))),
          [g.d, g.u, g.n],
          [L, 2, 3],
          C.rib,
        );
      obox(
        m,
        add(c, mul(g.n, sg * (H / 2 - 1.5))),
        [g.d, g.u, g.n],
        [L, pw / 2 + 6, 1.5],
        C.rib,
      );
    }
  }
}

/** Junção monobloco entre elementos: bloco, parafuso de torque e etiqueta do material. */
function joint(
  m: MeshBuilder,
  g: Seg,
  s: number,
  W: number,
  H: number,
  mat: RGB,
) {
  const c = add(g.o, mul(g.d, s));
  const ax: [Vec3, Vec3, Vec3] = [g.d, g.u, g.n];
  obox(m, c, ax, [110, W / 2 + 12, H / 2 + 8], C.joint);
  obox(m, add(c, mul(g.n, H / 2 + 10)), ax, [22, 22, 2], C.zinc);
  obox(m, add(c, mul(g.n, H / 2 + 23)), ax, [13, 13, 11], C.bolt);
  obox(m, add(c, mul(g.u, W / 2 + 12.5)), ax, [55, 0.5, H / 5], C.yellow);
  obox(
    m,
    add(c, add(mul(g.u, W / 2 + 13.2), mul(g.d, 30))),
    ax,
    [14, 0.4, H / 8],
    mat,
  );
}

/** Janela de derivação plug-in na face lateral +u (tampa articulada com as aberturas das fases). */
function plugWindow(m: MeshBuilder, g: Seg, s: number, W: number, H: number) {
  const ax: [Vec3, Vec3, Vec3] = [g.d, g.u, g.n];
  const c = add(g.o, mul(g.d, s));
  obox(m, add(c, mul(g.u, W / 2 + 3)), ax, [70, 3, H * 0.36], C.plug);
  for (const k of [-1, 0, 1])
    obox(
      m,
      add(c, add(mul(g.u, W / 2 + 6.5), mul(g.n, k * H * 0.2))),
      ax,
      [50, 0.5, 4],
      C.slot,
    );
}

/** Suporte de trecho horizontal: perfil sob o invólucro e dois tirantes subindo 300 mm. */
function hanger(m: MeshBuilder, g: Seg, s: number, W: number, H: number) {
  const ax: [Vec3, Vec3, Vec3] = [g.d, g.u, g.n];
  const c = add(g.o, mul(g.d, s));
  obox(m, add(c, mul(g.n, -H / 2 - 26)), ax, [22, W / 2 + 90, 18], C.zinc);
  for (const sg of [-1, 1])
    obox(
      m,
      add(c, add(mul(g.u, sg * (W / 2 + 65)), mul(g.n, -H / 2 + 120))),
      ax,
      [5, 5, 165],
      C.zinc,
    );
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
): [number, number, number] {
  const h = ax.map(
    (a) => Math.max(...legs.map((l) => ext(a, l.u, l.n, W, H))) + 6,
  ) as [number, number, number];
  obox(m, c, ax, h, C.housing);
  // Frisos de reforço nas faces do bloco.
  obox(m, c, ax, [h[0] + 1, h[1] * 0.5, h[2] + 1], C.rib);
  return h;
}

/** Recuo de um trecho que chega ao bloco, na direção `d` (meia-extensão do bloco). */
const reach = (d: Vec3, ax: [Vec3, Vec3, Vec3], h: [number, number, number]) =>
  ax.reduce((s, a, i) => s + Math.abs(dot(d, a)) * h[i], 0);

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
    );
    const tr = reach(away, ax, h);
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
    const mat = r.typeId === "barramento-aluminio" ? C.aluminio : C.cobre;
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
      );
      trim[i] = Math.max(reach(d1, ax, h), reach(d2, ax, h));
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
        housing(m, local, 0, Ls, W, H);
        // Junções a cada elemento de 3 m (contando desde o início do barramento) e nas faces dos blocos.
        const E = BUSWAY_ELEMENT * 1000;
        for (
          let s = Math.ceil((acc + t0 + 1) / E) * E;
          s < acc + t0 + Ls - 120;
          s += E
        )
          if (s - acc - t0 > 120) joint(m, local, s - acc - t0, W, H, mat);
        if (trim[k] > 0 && k > 0) joint(m, local, 110, W, H, mat);
        if (trim[k + 1] > 0 && k + 1 < n - 1)
          joint(m, local, Ls - 110, W, H, mat);
        const vertical = Math.abs(d[1]) > 0.9;
        if (vertical) {
          // Prumada: janelas plug-in a 0,75 m, 1,5 m e 2,25 m de cada elemento.
          for (let s = 750; s < Ls - 300; s += 750)
            if (s % 3000 !== 0) plugWindow(m, local, s, W, H);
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
            C.joint,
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
