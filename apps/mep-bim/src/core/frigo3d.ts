// Modelo 3D da linha frigorífica: os dois tubos de cobre (líquido e gás) lado a lado, cada um no
// seu isolamento elastomérico, com curvas de raio longo, pontas de cobre aparentes nas extremidades
// e as juntas refnet nas derivações. A junta segue os desenhos dos kits Daikin KHRP26A (entrada com
// bocais escalonados, cone, bifurcação em Y, saída reta e saída do ramal desviada em paralelo),
// uma para o gás e outra para o líquido; o par isolado é interrompido no trecho da junta e o ramal
// sai da ponta desviada com uma curva até o trecho derivado. Geometria em mm, relativa à posição de
// cada peça (m). Só exibição: o traçado não muda.
import type { ComponentMesh } from "./library";
import { MeshBuilder } from "./boxModels";
import {
  add,
  arcRings,
  cross,
  dot,
  len,
  mul,
  norm,
  sub,
  tube,
  type Ring,
} from "./conduit3d";
import { floorNormals } from "./tray3d";
import {
  FRIGO_PARAM,
  refnetFlow,
  isFrigoRun,
  ISOLAMENTO,
  juntaGeo,
  parDe,
  type JuntaGeo,
} from "./frigoCatalog";
import { runFittings, type Run } from "./runs";
import type { Vec3 } from "./types";

type RGB = [number, number, number];
const FOAM: RGB = [52, 54, 58];
const CU: RGB = [196, 120, 62];
/** Cobre aparente nas pontas (mm). */
const PONTA = 30;

export interface FrigoPiece {
  kind: "reta" | "curva" | "te";
  index: number;
  position: Vec3;
  mesh: ComponentMesh;
}
export interface FrigoModels {
  pieces: Map<number, FrigoPiece[]>;
  handled: Set<string>;
}

interface Frame {
  v: Vec3[];
  dirs: Vec3[];
  lens: number[];
  us: Vec3[];
}
function frameOf(r: Run): Frame {
  const v = r.vertices.map((p) => mul(p, 1000));
  const dirs: Vec3[] = [];
  const lens: number[] = [];
  for (let i = 0; i + 1 < v.length; i++) {
    const d = sub(v[i + 1], v[i]);
    lens.push(len(d));
    dirs.push(norm(d));
  }
  const ns = floorNormals(dirs);
  return { v, dirs, lens, us: dirs.map((d, i) => norm(cross(d, ns[i]))) };
}

/** Tubos do par: deslocamento lateral (mm) e raio externo do isolamento e do cobre. */
function tubos(r: Run) {
  const par = parDe(r.size) ?? { liq: 9.5, gas: 15.9 };
  const rg = par.gas / 2 + ISOLAMENTO.gas;
  const rl = par.liq / 2 + ISOLAMENTO.liq;
  const W = r.size.width;
  return [
    { off: -(W / 2 - rg), r: rg, rc: par.gas / 2 },
    { off: W / 2 - rl, r: rl, rc: par.liq / 2 },
  ];
}

/** Vértice deslocado (esquadria) para o tubo com deslocamento lateral `off`. */
function offsetVertex(f: Frame, i: number, off: number): Vec3 {
  const ua = f.us[Math.max(0, i - 1)];
  const ub = f.us[Math.min(f.us.length - 1, i)];
  if (i === 0) return add(f.v[0], mul(ub, off));
  if (i === f.v.length - 1) return add(f.v[i], mul(ua, off));
  const m = add(ua, ub);
  const k = 1 + dot(ua, ub);
  return add(f.v[i], k > 0.2 ? mul(m, off / k) : mul(ub, off));
}

const straight = (a: Vec3, b: Vec3, r: number): Ring[] => {
  const d = norm(sub(b, a));
  const u =
    Math.abs(d[1]) < 0.9
      ? norm(cross(d, [0, 1, 0]))
      : norm(cross(d, [1, 0, 0]));
  const w = cross(d, u);
  return [a, b].map((p) => ({ p, a: u, b: w, r }));
};

/** Anéis ao longo de uma polilinha (tangente por vértice), raio por ponto. */
function sweep(pts: Vec3[], rs: number[]): Ring[] {
  const out: Ring[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let d = sub(b, a);
    if (len(d) < 1e-9) d = sub(pts[Math.min(pts.length - 1, i + 2)], a);
    d = norm(d);
    const u =
      Math.abs(d[1]) < 0.9
        ? norm(cross(d, [0, 1, 0]))
        : norm(cross(d, [1, 0, 0]));
    out.push({ p: pts[i], a: u, b: cross(d, u), r: rs[i] });
  }
  return out;
}

/** Trecho reto com degraus de diâmetro: [comprimento, diâmetro][] a partir de `o` na direção `d`. */
function stepped(o: Vec3, d: Vec3, steps: [number, number][]): Ring[] {
  const u =
    Math.abs(d[1]) < 0.9
      ? norm(cross(d, [0, 1, 0]))
      : norm(cross(d, [1, 0, 0]));
  const w = cross(d, u);
  const out: Ring[] = [];
  let s = 0;
  for (const [l, dia] of steps) {
    out.push({ p: add(o, mul(d, s)), a: u, b: w, r: dia / 2 });
    out.push({ p: add(o, mul(d, s + l)), a: u, b: w, r: dia / 2 });
    s += l;
  }
  return out;
}

/** Parte da junta antes da bifurcação (entrada) e depois (saídas), mm. */
const entradaDe = (g: JuntaGeo) => Math.round(g.comp * 0.42);
const saidaDe = (g: JuntaGeo) => g.comp - entradaDe(g);

/**
 * Junta refnet (um tubo) com a bifurcação em `F`, entrada no sentido −hd, saída reta em +hd e
 * saída do ramal desviada de `g.desvio` na direção `a` (paralela à reta). Cobre aparente.
 */
function juntaY(m: MeshBuilder, F: Vec3, hd: Vec3, a: Vec3, g: JuntaGeo) {
  const Li = entradaDe(g);
  const Lo = saidaDe(g);
  const e = g.entrada;
  const corpo = e * 1.12 + 2;
  // Entrada: bocais escalonados (corta-se no diâmetro da obra), cone e corpo.
  const s0 = add(F, mul(hd, -Li));
  tube(
    m,
    stepped(s0, hd, [
      [Li * 0.2, e * 0.7 + 1.6],
      [Li * 0.2, e * 0.85 + 1.6],
      [Li * 0.28, e + 1.6],
    ]),
    16,
    CU,
    true,
    false,
  );
  const c0 = add(s0, mul(hd, Li * 0.68));
  tube(
    m,
    sweep(
      [c0, add(c0, mul(hd, Li * 0.2)), F],
      [(e + 1.6) / 2, corpo / 2, corpo / 2],
    ),
    16,
    CU,
    false,
    false,
  );
  // Saída reta: redução e bocais escalonados.
  const sd = g.saida;
  tube(
    m,
    stepped(F, hd, [
      [Lo * 0.12, corpo * 0.92],
      [Lo * 0.4, sd + 1.6],
      [Lo * 0.48, sd * 0.8 + 1.6],
    ]),
    16,
    CU,
    false,
    true,
  );
  // Saída do ramal: curva em S até o desvio, depois paralela à saída reta.
  const rd = g.ramal;
  const Ls = Math.min(Lo * 0.45, g.desvio * 1.6);
  const pts: Vec3[] = [];
  const rs: number[] = [];
  const N = 10;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    pts.push(
      add(
        F,
        add(
          mul(hd, Ls * t),
          mul(a, (g.desvio * (1 - Math.cos(Math.PI * t))) / 2),
        ),
      ),
    );
    rs.push((rd + 1.6) / 2);
  }
  const o1 = add(F, add(mul(hd, Ls), mul(a, g.desvio)));
  const rest = Lo - Ls;
  for (const [s, dia] of [
    [rest * 0.45, rd + 1.6],
    [rest * 0.45, rd * 0.8 + 1.6],
    [rest, rd * 0.8 + 1.6],
  ] as [number, number][]) {
    pts.push(add(o1, mul(hd, s)));
    rs.push(dia / 2);
  }
  // Degrau: repete o ponto com o diâmetro novo.
  const P2: Vec3[] = [];
  const R2: number[] = [];
  pts.forEach((p, i) => {
    if (i === N + 2) {
      P2.push(p);
      R2.push(rs[i - 1]);
    }
    P2.push(p);
    R2.push(rs[i]);
  });
  tube(m, sweep(P2, R2), 14, CU, false, true);
  return add(o1, mul(hd, rest));
}

const cache = new WeakMap<Run[], FrigoModels>();

export function frigoModels(runs: Run[]): FrigoModels {
  const hit = cache.get(runs);
  if (hit) return hit;
  const out: FrigoModels = { pieces: new Map(), handled: new Set() };
  const push = (id: number, p: FrigoPiece) =>
    out.pieces.set(id, [...(out.pieces.get(id) ?? []), p]);
  const fr = runs.filter(isFrigoRun).filter((r) => r.vertices.length >= 2);
  const frames = new Map(fr.map((r) => [r.id, frameOf(r)]));
  const fits = runFittings(runs);
  /** Intervalos (mm ao longo do segmento) sem o tubo isolado: `${runId}:${k}:${tubo}`. */
  const cuts = new Map<string, [number, number][]>();
  /** Recuo do tubo isolado na ponta do ramal (mm), por ponta (0 início, 1 fim). */
  const recuo = new Map<string, number>();

  // Juntas refnet nas derivações (antes dos tubos, que são interrompidos nelas).
  for (const ft of fits) {
    if (ft.kind !== "te") continue;
    const branch = fr.find((r) => r.id === ft.runId);
    if (!branch) continue;
    const p = mul(ft.position, 1000);
    let host: Run | null = null;
    let hk = 0;
    let best = Infinity;
    let hs = 0;
    for (const r of fr) {
      if (r.id === branch.id) continue;
      const f = frames.get(r.id)!;
      f.dirs.forEach((d, k) => {
        const s = Math.max(0, Math.min(f.lens[k], dot(sub(p, f.v[k]), d)));
        const dist = len(sub(p, add(f.v[k], mul(d, s))));
        if (dist < best) {
          best = dist;
          host = r;
          hk = k;
          hs = s;
        }
      });
    }
    if (!host || best > 5) continue;
    const H = host as Run;
    const hf = frames.get(H.id)!;
    const bf = frames.get(branch.id)!;
    const atStart = len(sub(bf.v[0], p)) <= len(sub(bf.v[bf.v.length - 1], p));
    const away = atStart ? bf.dirs[0] : mul(bf.dirs[bf.dirs.length - 1], -1);
    const ub = atStart ? bf.us[0] : bf.us[bf.us.length - 1];
    const blen = atStart ? bf.lens[0] : bf.lens[bf.lens.length - 1];
    // Sentido do escoamento no principal: o do desenho do trecho (da condensadora para frente).
    // Entrada escolhida pelo usuário (rede chegando por cima, por baixo, pelo início ou pelo fim).
    const hd = refnetFlow(hf.dirs[hk], branch.params?.[FRIGO_PARAM.entrada]);
    // Direção do desvio: a do ramal, sem a componente ao longo do principal.
    let a = sub(away, mul(hd, dot(away, hd)));
    if (len(a) < 1e-6) continue;
    a = norm(a);
    const modelo = String(branch.params?.[FRIGO_PARAM.refnet] ?? "");
    const hts = tubos(H);
    const bts = tubos(branch);
    const par = parDe(H.size) ?? { liq: 9.5, gas: 15.9 };
    const geo = juntaGeo(modelo || undefined, par.gas);
    const m = new MeshBuilder();
    const Rb = Math.max(60, bts[0].r * 3);
    // Recuo do ramal: além do desvio e da curva de ligação.
    const tb = Math.min(
      Math.max(geo.gas.desvio, geo.liq.desvio) + Rb + 60,
      blen * 0.8,
    );
    let ok = true;
    hts.forEach((t, j) => {
      if (!ok) return;
      const g = j === 0 ? geo.gas : geo.liq;
      const cj = mul(hf.us[hk], t.off);
      const T = add(mul(ub, bts[j].off), mul(away, tb));
      // Bifurcação recuada para que a saída desviada chegue ao ramal com uma curva.
      const s = dot(sub(T, cj), hd) - saidaDe(g) - Rb - 10;
      const F = add(cj, mul(hd, s));
      // Ramal voltado para o outro tubo do par: junta inclinada 30° (o manual admite até ±30°)
      // para a saída desviada passar por cima dele.
      const ck = mul(hf.us[hk], hts[1 - j].off);
      let aj = a;
      if (Math.abs(a[1]) < 0.5 && dot(a, sub(ck, cj)) > 0) {
        let w = norm(cross(hd, a));
        if (w[1] < 0) w = mul(w, -1);
        aj = norm(
          add(mul(a, Math.cos(Math.PI / 6)), mul(w, Math.sin(Math.PI / 6))),
        );
      }
      const O = juntaY(m, F, hd, aj, g);
      // Ligação isolada: segue o principal até a curva e vira para o ramal.
      const K = add(O, mul(hd, dot(sub(T, O), hd)));
      const d2 = norm(sub(T, K));
      const r = bts[j].r;
      const lk = len(sub(K, O));
      if (lk > Rb + 1 && len(sub(T, K)) > Rb + 1) {
        tube(
          m,
          straight(O, add(O, mul(hd, lk - Rb)), r),
          18,
          FOAM,
          true,
          false,
        );
        tube(
          m,
          arcRings(add(O, mul(hd, lk - Rb)), hd, d2, Rb, r, null),
          18,
          FOAM,
          false,
          false,
        );
        tube(m, straight(add(K, mul(d2, Rb)), T, r), 18, FOAM, false, false);
      } else tube(m, straight(O, T, r), 18, FOAM, true, false);
      // Interrompe o tubo isolado do principal na região da junta.
      const k0 = hs + s - entradaDe(g);
      const k1 = hs + s + saidaDe(g);
      const key = `${H.id}:${hk}:${j}`;
      cuts.set(key, [...(cuts.get(key) ?? []), [k0, k1]]);
    });
    recuo.set(`${branch.id}:${atStart ? 0 : 1}`, tb);
    push(branch.id, {
      kind: "te",
      index: ft.index,
      position: ft.position,
      mesh: m.build(),
    });
    out.handled.add(`${branch.id}:${ft.index}`);
  }

  for (const r of fr) {
    const f = frames.get(r.id)!;
    const ts = tubos(r);
    const n = f.v.length;
    // Recuo de cada curva (mm) por vértice interno.
    const R = Math.max(80, 3 * ts[0].r * 2);
    const trim: number[] = new Array(n).fill(0);
    const ang: number[] = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const th = Math.acos(
        Math.max(-1, Math.min(1, dot(f.dirs[i - 1], f.dirs[i]))),
      );
      ang[i] = th;
      if (th < Math.PI / 180) continue;
      trim[i] = Math.min(
        R * Math.tan(th / 2),
        f.lens[i - 1] * 0.45,
        f.lens[i] * 0.45,
      );
    }
    const r0 = recuo.get(`${r.id}:0`) ?? 0;
    const r1 = recuo.get(`${r.id}:1`) ?? 0;
    trim[0] = r0;
    trim[n - 1] = r1;
    let fit = 0;
    for (let k = 0; k + 1 < n; k++) {
      const m = new MeshBuilder();
      const o = f.v[k];
      const d = f.dirs[k];
      ts.forEach((t, j) => {
        let a = sub(add(offsetVertex(f, k, t.off), mul(d, trim[k])), o);
        let b = sub(sub(offsetVertex(f, k + 1, t.off), mul(d, trim[k + 1])), o);
        // Pontas livres do trecho: cobre aparente (no ramal da junta, a ligação já chega isolada).
        if (k === 0 && !r0) {
          tube(
            m,
            straight(a, add(a, mul(d, PONTA)), t.rc),
            12,
            CU,
            true,
            false,
          );
          a = add(a, mul(d, PONTA));
        }
        if (k + 1 === n - 1 && !r1) {
          tube(
            m,
            straight(sub(b, mul(d, PONTA)), b, t.rc),
            12,
            CU,
            false,
            true,
          );
          b = sub(b, mul(d, PONTA));
        }
        // Partes do tubo fora das juntas refnet.
        const sa = dot(a, d);
        const sb = dot(b, d);
        const base = sub(a, mul(d, sa));
        let parts: [number, number][] = [[sa, sb]];
        for (const [c0, c1] of cuts.get(`${r.id}:${k}:${j}`) ?? [])
          parts = parts.flatMap(([x, y]) =>
            c1 <= x || c0 >= y
              ? [[x, y] as [number, number]]
              : ([
                  [x, Math.max(x, c0)],
                  [Math.min(y, c1), y],
                ] as [number, number][]),
          );
        for (const [x, y] of parts)
          if (y - x > 1)
            tube(
              m,
              straight(add(base, mul(d, x)), add(base, mul(d, y)), t.r),
              20,
              FOAM,
              true,
              true,
            );
      });
      push(r.id, {
        kind: "reta",
        index: k,
        position: mul(o, 1 / 1000),
        mesh: m.build(),
      });
      const i = k + 1;
      if (i < n - 1 && ang[i] >= Math.PI / 180) {
        const c = new MeshBuilder();
        const d1 = f.dirs[i - 1];
        const d2 = f.dirs[i];
        const Ri = trim[i] / Math.tan(ang[i] / 2);
        for (const t of ts) {
          const p1 = sub(
            sub(offsetVertex(f, i, t.off), mul(d1, trim[i])),
            f.v[i],
          );
          tube(c, arcRings(p1, d1, d2, Ri, t.r, null), 20, FOAM, false, false);
        }
        push(r.id, {
          kind: "curva",
          index: fit,
          position: mul(f.v[i], 1 / 1000),
          mesh: c.build(),
        });
        out.handled.add(`${r.id}:${fit}`);
        fit++;
      }
    }
  }
  cache.set(runs, out);
  return out;
}
