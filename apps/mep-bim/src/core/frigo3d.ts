// Modelo 3D da linha frigorífica: os dois tubos de cobre (líquido e gás) lado a lado, cada um no
// seu isolamento elastomérico, com curvas de raio longo, pontas de cobre aparentes nas extremidades
// e as juntas refnet (capas isolantes) nas derivações. Geometria em mm, relativa à posição de cada
// peça (m). Só exibição: o traçado não muda.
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
import { isFrigoRun, ISOLAMENTO, parDe } from "./frigoCatalog";
import { runFittings, type Run } from "./runs";
import type { Vec3 } from "./types";

type RGB = [number, number, number];
const FOAM: RGB = [52, 54, 58];
const CAPA: RGB = [118, 122, 128];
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
    let fit = 0;
    for (let k = 0; k + 1 < n; k++) {
      const m = new MeshBuilder();
      const o = f.v[k];
      const d = f.dirs[k];
      for (const t of ts) {
        let a = sub(add(offsetVertex(f, k, t.off), mul(d, trim[k])), o);
        let b = sub(sub(offsetVertex(f, k + 1, t.off), mul(d, trim[k + 1])), o);
        // Pontas livres do trecho: cobre aparente.
        if (k === 0) {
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
        if (k + 1 === n - 1) {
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
        if (len(sub(b, a)) > 1)
          tube(m, straight(a, b, t.r), 20, FOAM, true, true);
      }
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

  // Juntas refnet nas derivações: capa isolante no principal e saída para o ramal.
  for (const ft of fits) {
    if (ft.kind !== "te") continue;
    const branch = fr.find((r) => r.id === ft.runId);
    if (!branch) continue;
    const p = mul(ft.position, 1000);
    let host: Run | null = null;
    let hk = 0;
    let best = Infinity;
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
        }
      });
    }
    if (!host || best > 5) continue;
    const hf = frames.get((host as Run).id)!;
    const bf = frames.get(branch.id)!;
    const atStart = len(sub(bf.v[0], p)) <= len(sub(bf.v[bf.v.length - 1], p));
    const away = atStart ? bf.dirs[0] : mul(bf.dirs[bf.dirs.length - 1], -1);
    const hd = hf.dirs[hk];
    const m = new MeshBuilder();
    const hts = tubos(host);
    hts.forEach((t, j) => {
      const c = mul(hf.us[hk], t.off);
      const L = t.r * 7;
      const rr = t.r * 1.3;
      tube(
        m,
        straight(sub(c, mul(hd, L / 2)), add(c, mul(hd, L / 2)), rr),
        20,
        CAPA,
        true,
        true,
      );
      // Saída do ramal (mesma lateral do tubo no ramal).
      const bt = tubos(branch)[j];
      const ub = atStart ? bf.us[0] : bf.us[bf.us.length - 1];
      const cb = mul(ub, bt.off);
      tube(
        m,
        straight(
          add(cb, mul(away, rr * 0.5)),
          add(cb, mul(away, rr + 60)),
          bt.r * 1.25,
        ),
        16,
        CAPA,
        false,
        true,
      );
    });
    push(branch.id, {
      kind: "te",
      index: ft.index,
      position: ft.position,
      mesh: m.build(),
    });
    out.handled.add(`${branch.id}:${ft.index}`);
  }
  cache.set(runs, out);
  return out;
}
