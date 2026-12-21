// Arranjo dos dutos para o desenho (planta e 3D): deslocamento do eixo nas reduções excêntricas e
// no trecho que segue da divisão tipo 1, recuo/avanço das pontas na divisão e a geometria dela.
// Vale também para as reduções à direita/esquerda das eletrocalhas (parede reta).
import { trayKindOf, trayModelOf } from "./bandejamento";
import { ductModelOf, isDuctRun, splitInnerRadius } from "./dutos";
import {
  distance,
  ductSplitAt,
  runFittings,
  runLocator,
  type Fitting,
  type Run,
} from "./runs";
import type { Vec3 } from "./types";

export interface DuctSplitGeom {
  fitting: Fitting;
  upstream: Run;
  through: Run;
  branch: Run;
  /** Ponto da divisão (m, cena) e direções (horizontais): do ar no principal e do ramal. */
  X: Vec3;
  dh: Vec3;
  n: Vec3;
  /** Larguras (m): principal, o que segue e o ramal; raio interno e externo da curva do ramal. */
  W1: number;
  W3: number;
  W4: number;
  ri: number;
  Ro: number;
}

export interface DuctLayout {
  /** Deslocamento do eixo do trecho (m): `u` para a esquerda do sentido do trecho, `v` para cima. */
  offset: Map<number, { u: number; v: number }>;
  /** Recuo das pontas (m) [início, fim]; negativo: a peça avança além da ponta. */
  trim: Map<number, [number, number]>;
  splits: DuctSplitGeom[];
  /** Conexões desenhadas pela divisão (`runId:index`). */
  splitFittings: Set<string>;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Esquerda (horizontal) de uma direção horizontal: cima × d. */
export const leftOf = (d: Vec3): Vec3 => norm([d[2], 0, -d[0]]);

/** Direção do trecho saindo da ponta em `p` e se a ponta é o início dele. */
function endInfo(r: Run, p: Vec3): { start: boolean; out: Vec3 } {
  const v = r.vertices;
  const start = distance(v[0], p) < 0.005;
  return {
    start,
    out: start
      ? norm(sub(v[1], v[0]))
      : norm(sub(v[v.length - 2], v[v.length - 1])),
  };
}

const cache = new WeakMap<Run[], DuctLayout>();

export function ductLayout(runs: Run[]): DuctLayout {
  const hit = cache.get(runs);
  if (hit) return hit;
  const out: DuctLayout = {
    offset: new Map(),
    trim: new Map(),
    splits: [],
    splitFittings: new Set(),
  };
  const addTrim = (r: Run, start: boolean, t: number) => {
    const cur = out.trim.get(r.id) ?? [0, 0];
    cur[start ? 0 : 1] += t;
    out.trim.set(r.id, cur);
  };
  const isTrayRed = (r: Run) => !!trayKindOf(r.typeId) && trayModelOf(r).reducer !== "concentrica";
  if (!runs.some((r) => isDuctRun(r) || isTrayRed(r))) {
    cache.set(runs, out);
    return out;
  }
  const byId = new Map(runs.map((r) => [r.id, r]));
  const loc = runLocator(runs);
  for (const f of runFittings(runs)) {
    const r = byId.get(f.runId);
    if (!r) continue;
    if (f.kind === "reducao" && isTrayRed(r)) {
      // Eletrocalha: redução com a parede reta à direita/esquerda (vendo do maior para o menor).
      const { start } = endInfo(r, f.position);
      const dW = Math.max(0, f.size.width - r.size.width) / 2000;
      const s = start ? 1 : -1;
      const right = trayModelOf(r).reducer === "direita";
      out.offset.set(r.id, { u: (right ? -s : s) * dW, v: 0 });
      continue;
    }
    if (!isDuctRun(r)) continue;
    if (f.kind === "reducao" && f.hostId != null) {
      // Excêntrica: o menor desloca para a face reta ficar alinhada com a do maior.
      const m = ductModelOf(r)!;
      if (m.reducao !== "excentrica") continue;
      const { start } = endInfo(r, f.position);
      const dW = Math.max(0, f.size.width - r.size.width) / 2000;
      const dH = Math.max(0, f.size.height - r.size.height) / 2000;
      // Esquerda do sentido do ar = esquerda do trecho se o ar entra pelo início dele.
      const s = start ? 1 : -1;
      const off =
        m.face === "topo"
          ? { u: 0, v: dH }
          : m.face === "fundo"
            ? { u: 0, v: -dH }
            : m.face === "esquerda"
              ? { u: s * dW, v: 0 }
              : { u: -s * dW, v: 0 };
      out.offset.set(r.id, off);
      continue;
    }
    if (f.kind !== "te" || f.hostId == null) continue;
    const sp = ductSplitAt(r, f.position, loc.endsAt(f.position, 0.005));
    if (!sp || sp.branch.id !== r.id) continue;
    const X = f.position;
    const up = endInfo(sp.upstream, X);
    const th = endInfo(sp.through, X);
    const br = endInfo(sp.branch, X);
    const dh: Vec3 = [-up.out[0], -up.out[1], -up.out[2]];
    const n = br.out;
    const W1 = sp.upstream.size.width / 1000;
    const W3 = sp.through.size.width / 1000;
    const W4 = sp.branch.size.width / 1000;
    const ri = splitInnerRadius(W4);
    const Ro = W4 + ri;
    out.splits.push({
      fitting: f,
      upstream: sp.upstream,
      through: sp.through,
      branch: sp.branch,
      X,
      dh,
      n,
      W1,
      W3,
      W4,
      ri,
      Ro,
    });
    out.splitFittings.add(`${f.runId}:${f.index}`);
    // O principal acaba no início da peça; o que segue começa nela (avança até lá), alinhado pela
    // parede oposta ao ramal; o ramal sai do fim da curva.
    addTrim(sp.upstream, up.start, W4 / 2 + ri);
    addTrim(sp.through, th.start, -(W4 / 2 + ri));
    addTrim(sp.branch, br.start, W1 / 2 + ri);
    const shift = -Math.max(0, W1 - W3) / 2; // para o lado oposto ao ramal
    const leftSign = dot(leftOf(th.out), n) > 0 ? 1 : -1;
    // `u` é para a esquerda do sentido do trecho (início → fim).
    const travelSign = th.start ? 1 : -1;
    out.offset.set(sp.through.id, { u: shift * leftSign * travelSign, v: 0 });
  }
  cache.set(runs, out);
  return out;
}
