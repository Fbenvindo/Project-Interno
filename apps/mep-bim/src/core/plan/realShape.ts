// Representação real das instalações em planta: a tubulação como uma faixa da largura real
// (um contorno só por trecho contínuo, sem sobreposição nos cantos), preenchida a 50% na cor da
// rede, com a linha de centro fina em traço-ponto.
import type { P2 } from "./section";

/** Opacidade do preenchimento das tubulações e equipamentos na representação real. */
export const REAL_FILL_OPACITY = 0.5;
export const REAL_EQUIP_OPACITY = 0.3;

/**
 * Contorno da faixa de largura `w` em torno da polilinha `pts` (cantos em meia-esquadria,
 * limitados para ângulos fechados). Devolve o polígono fechado: lado esquerdo e lado direito.
 */
export function bandOutline(pts: P2[], w: number): P2[] {
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 1e-9);
  if (p.length < 2) return [];
  const h = w / 2;
  const dir = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const left: P2[] = [];
  const right: P2[] = [];
  for (let i = 0; i < p.length; i++) {
    const dIn = i > 0 ? dir(p[i - 1], p[i]) : null;
    const dOut = i < p.length - 1 ? dir(p[i], p[i + 1]) : null;
    const n = (d: P2): P2 => [-d[1], d[0]];
    let off: P2;
    if (dIn && dOut) {
      // Meia-esquadria: normal média, alongada para manter a largura (limite de 4×).
      const a = n(dIn);
      const b = n(dOut);
      const m: P2 = [a[0] + b[0], a[1] + b[1]];
      const ml = Math.hypot(m[0], m[1]);
      if (ml < 1e-9) off = [a[0] * h, a[1] * h];
      else {
        const u: P2 = [m[0] / ml, m[1] / ml];
        const k = Math.min(4, 1 / Math.max(1e-6, u[0] * a[0] + u[1] * a[1]));
        off = [u[0] * h * k, u[1] * h * k];
      }
    } else {
      const v = n((dIn ?? dOut)!);
      off = [v[0] * h, v[1] * h];
    }
    left.push([p[i][0] + off[0], p[i][1] + off[1]]);
    right.push([p[i][0] - off[0], p[i][1] - off[1]]);
  }
  return [...left, ...right.reverse()];
}

/** Retângulo (centro, eixos r/f, largura × profundidade em m) como polígono. */
export function rectAt(c: P2, r: P2, f: P2, w: number, d: number): P2[] {
  const at = (su: number, sv: number): P2 => [c[0] + (r[0] * su * w + f[0] * sv * d) / 2, c[1] + (r[1] * su * w + f[1] * sv * d) / 2];
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}
