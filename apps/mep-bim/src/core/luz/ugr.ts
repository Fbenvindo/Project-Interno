// Ofuscamento desconfortável (UGR, CIE 117 / EN 12464-1): observadores sentados (olho a 1,20 m) no
// meio de cada parede olhando para dentro do ambiente e no centro olhando nas quatro direções.
//   UGR = 8 · log10( 0,25 / Lb · Σ L² · ω / p² )
// L: luminância da luminária vista do olho (intensidade / área luminosa projetada), ω: ângulo sólido
// da área luminosa, p: índice de posição de Guth, Lb: luminância de fundo = iluminância indireta
// vertical no olho / π. Valores iniciais (sem o fator de manutenção), como pede a CIE 117.
import type { P2 } from "../plan/section";
import { centroid, pointInPolygon } from "../spaces";
import type { Vec3 } from "../types";
import {
  intensidadeNaDirecao,
  type FonteLuz,
  type Luminotecnica,
  type ResultadoAmbiente,
} from "./calculo";
import { areaProjetada } from "./fotometria";

export const ALTURA_OLHO = 1.2;

export interface Observador {
  p: Vec3;
  /** Direção de visada (horizontal, unitária). */
  d: Vec3;
  ugr: number;
}

export interface ResultadoUgr {
  /** Maior UGR entre os observadores (null = nenhuma luminária à vista). */
  max: number | null;
  observadores: Observador[];
  /** Alguma luminária sem as dimensões da área luminosa no arquivo (área estimada). */
  estimado: boolean;
}

/** Índice de posição de Guth (aproximação usual da tabela da CIE 117). α, β em graus. */
export function indicePosicao(alfa: number, beta: number): number {
  const lnp =
    (35.2 - 0.31889 * alfa - 1.22 * Math.exp((-2 * alfa) / 9)) * 1e-3 * beta +
    (21 + 0.26667 * alfa - 0.002963 * alfa * alfa) * 1e-5 * beta * beta;
  return Math.exp(lnp);
}

/** Soma Σ L²·ω/p² das luminárias à vista do observador. */
function somaGlare(fontes: FonteLuz[], olho: Vec3, d: Vec3): number {
  let s = 0;
  for (const f of fontes) {
    const v: Vec3 = [f.p[0] - olho[0], f.p[1] - olho[1], f.p[2] - olho[2]];
    const r = Math.hypot(v[0], v[1], v[2]);
    if (r < 0.1) continue;
    const u: Vec3 = [v[0] / r, v[1] / r, v[2] / r];
    const cosb = u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
    // Só as luminárias à frente e acima da linha de visada.
    if (cosb <= 0 || u[2] <= 0) continue;
    const beta = (Math.acos(Math.min(1, cosb)) * 180) / Math.PI;
    // α: ângulo entre o plano (visada, luminária) e a vertical.
    const w: Vec3 = [
      u[0] - cosb * d[0],
      u[1] - cosb * d[1],
      u[2] - cosb * d[2],
    ];
    const wn = Math.hypot(w[0], w[1], w[2]);
    const alfa =
      wn < 1e-9 ? 0 : (Math.acos(Math.min(1, w[2] / wn)) * 180) / Math.PI;
    // Direção da luminária para o olho.
    const dx = -v[0];
    const dy = -v[1];
    const dz = -v[2];
    const I = intensidadeNaDirecao(f, dx, dy, dz);
    if (I <= 0) continue;
    const gama =
      (Math.acos(Math.max(-1, Math.min(1, -dz / r))) * 180) / Math.PI;
    const lx = dx * f.eixo[0] + dy * f.eixo[1];
    const ly = -dx * f.eixo[1] + dy * f.eixo[0];
    const C =
      Math.hypot(lx, ly) < 1e-9 ? 0 : (Math.atan2(ly, lx) * 180) / Math.PI;
    const ap = Math.max(areaProjetada(f.fot, C, gama), 1e-4);
    const L = I / ap;
    const omega = ap / (r * r);
    const p = indicePosicao(alfa, beta);
    s += (L * L * omega) / (p * p);
  }
  return s;
}

/** Iluminância indireta vertical (lx, inicial) no olho, olhando na direção d. */
function indiretaVertical(
  r: ResultadoAmbiente,
  olho: Vec3,
  d: Vec3,
  fm: number,
): number {
  if (!r.patches?.length) return r.eRefletida / (fm || 1);
  let soma = 0;
  let ind = 0;
  for (const pj of r.patches) {
    const dx = pj.c[0] - olho[0];
    const dy = pj.c[1] - olho[1];
    const dz = pj.c[2] - olho[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    const dist = Math.sqrt(d2) || 1e-9;
    const ci = (dx * d[0] + dy * d[1] + dz * d[2]) / dist;
    const cj = -(dx * pj.n[0] + dy * pj.n[1] + dz * pj.n[2]) / dist;
    if (ci <= 0 || cj <= 0) continue;
    const f = (ci * cj * pj.area) / (Math.PI * d2 + pj.area);
    soma += f;
    ind += f * pj.rho * pj.e;
  }
  return soma > 0 ? ind / soma / (fm || 1) : 0;
}

/** Observadores do ambiente: meio de cada parede (≥ 1 m) olhando para dentro e o centro nas 4 direções. */
export function observadores(poly: P2[], piso: number): { p: Vec3; d: Vec3 }[] {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  const ccw = a >= 0;
  const z = piso + ALTURA_OLHO;
  const out: { p: Vec3; d: Vec3 }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 1) continue;
    const ux = (q[0] - p[0]) / L;
    const uy = (q[1] - p[1]) / L;
    const n: P2 = ccw ? [-uy, ux] : [uy, -ux];
    // Meio da parede, 0,5 m para dentro (observador sentado junto à parede).
    const m: P2 = [
      (p[0] + q[0]) / 2 + n[0] * 0.5,
      (p[1] + q[1]) / 2 + n[1] * 0.5,
    ];
    if (pointInPolygon(m, poly))
      out.push({ p: [m[0], m[1], z], d: [n[0] || 0, n[1] || 0, 0] });
  }
  const c = centroid(poly);
  if (pointInPolygon(c, poly))
    for (const d of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as P2[])
      out.push({ p: [c[0], c[1], z], d: [d[0], d[1], 0] });
  return out;
}

/** UGR do ambiente com as luminárias dele (`fontes` já filtradas). */
export function calcularUgr(
  r: ResultadoAmbiente,
  fontes: FonteLuz[],
  cfg: Luminotecnica,
): ResultadoUgr {
  const estimado = fontes.some((f) => !f.fot.area);
  const obs: Observador[] = [];
  for (const o of observadores(r.space.polygon, r.piso)) {
    const s = somaGlare(fontes, o.p, o.d);
    if (s <= 0) continue;
    const lb = Math.max(indiretaVertical(r, o.p, o.d, cfg.fm) / Math.PI, 1);
    const ugr = 8 * Math.log10((0.25 / lb) * s);
    obs.push({ ...o, ugr: Math.max(ugr, 0) });
  }
  return {
    max: obs.length ? Math.max(...obs.map((o) => o.ugr)) : null,
    observadores: obs,
    estimado,
  };
}
