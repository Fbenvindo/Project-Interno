// Linhas tracejadas e traço-ponto desenhadas como pedaços de linha cheia, com o padrão ajustado ao
// comprimento: a linha começa e termina sempre com um traço cheio, e o padrão segue contínuo nas
// curvas e cantos (como o "ajustar ao comprimento" dos programas de CAD).
import type { P2 } from "./section";

/** Padrões em mm de papel: traço, espaço, (ponto, espaço). */
export const DASH_PATTERN = [2, 1];
export const DASHDOT_PATTERN = [6, 1.5, 0.5, 1.5];

export function dashPatternOf(p: {
  dashed?: boolean;
  dashdot?: boolean;
}): number[] | null {
  return p.dashdot ? DASHDOT_PATTERN : p.dashed ? DASH_PATTERN : null;
}

/**
 * Pedaços cheios de uma polilinha com o padrão dado (mesma unidade dos pontos). O padrão é
 * esticado ou encolhido (até ~±40%) para caber um número inteiro de repetições mais o traço final.
 * Linha curta demais para um traço, espaço e traço: sai cheia.
 */
export function dashPieces(
  pts: P2[],
  closed: boolean,
  pattern: number[],
): P2[][] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const seg: number[] = [];
  let L = 0;
  for (let i = 1; i < path.length; i++) {
    const l = Math.hypot(
      path[i][0] - path[i - 1][0],
      path[i][1] - path[i - 1][1],
    );
    seg.push(l);
    L += l;
  }
  const P = pattern.reduce((s, v) => s + v, 0);
  const first = pattern[0];
  if (!(L > 0) || !(P > 0)) return path.length > 1 ? [path] : [];
  if (L < first * 2 + pattern[1]) return [path];
  const n = Math.max(1, Math.round((L - first) / P));
  const k = L / (n * P + first);
  // Intervalos cheios [a, b] ao longo do comprimento.
  const on: [number, number][] = [];
  let s = 0;
  for (let r = 0; r < n; r++)
    for (let j = 0; j < pattern.length; j++) {
      const len = pattern[j] * k;
      if (j % 2 === 0) on.push([s, s + len]);
      s += len;
    }
  on.push([s, L]);
  // Ponto à distância d e os vértices entre a e b.
  const out: P2[][] = [];
  let i = 0;
  let acc = 0;
  const at = (d: number): P2 => {
    while (i < seg.length - 1 && acc + seg[i] < d) acc += seg[i++];
    const t = seg[i] > 0 ? Math.min(1, Math.max(0, (d - acc) / seg[i])) : 0;
    const a = path[i];
    const b = path[i + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  for (const [a, b] of on) {
    if (b - a <= 0) continue;
    const piece: P2[] = [at(a)];
    while (i < seg.length - 1 && acc + seg[i] < b) {
      acc += seg[i++];
      piece.push(path[i]);
    }
    piece.push(at(b));
    out.push(piece);
  }
  return out;
}
