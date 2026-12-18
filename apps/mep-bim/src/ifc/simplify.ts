// Versão leve das peças muito detalhadas (famílias de portas, louças, mobiliário…): os vértices
// são agrupados numa grade (vertex clustering) e os triângulos que se degeneram saem. A forma e
// as dimensões ficam; somem os detalhes menores que a célula. Paredes, lajes e demais elementos
// construtivos nunca são simplificados (são leves e definem a planta).

/** Tipos que ficam sempre completos. */
const KEEP =
  /^IFC(WALL|SLAB|COLUMN|BEAM|STAIR|ROOF|COVERING|PLATE|MEMBER|RAILING|CURTAINWALL|FOOTING|PILE|RAMP|SPACE|OPENINGELEMENT|BUILDINGSTOREY|SITE|GRID)/;
export const keepsFullGeometry = (ifcType: string) =>
  KEEP.test(ifcType.toUpperCase());

export interface SimplifyOptions {
  /** Triângulos acima dos quais a peça é simplificada. */
  maxTris: number;
  /** Maior célula da grade (m): limite do desvio de forma. */
  maxCell: number;
  /** Menor célula (m). */
  minCell: number;
}
export const SIMPLIFY_DEFAULT: SimplifyOptions = {
  maxTris: 800,
  maxCell: 0.02,
  minCell: 0.004,
};

export interface SimpleMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Agrupa os vértices numa grade de lado `cell`; devolve a malha nova (índices sem triângulos degenerados ou repetidos). */
function cluster(
  pos: ArrayLike<number>,
  idx: ArrayLike<number>,
  cell: number,
  min: [number, number, number],
): SimpleMesh {
  const nv = pos.length / 3;
  const map = new Map<number, number>();
  const remap = new Uint32Array(nv);
  const sums: number[] = [];
  const counts: number[] = [];
  const K = 1 << 20;
  for (let i = 0; i < nv; i++) {
    const ix = Math.floor((pos[i * 3] - min[0]) / cell);
    const iy = Math.floor((pos[i * 3 + 1] - min[1]) / cell);
    const iz = Math.floor((pos[i * 3 + 2] - min[2]) / cell);
    const key = (ix * K + iy) * K + iz; // até 2^60: perde precisão só em peças de km
    let v = map.get(key);
    if (v === undefined) {
      v = counts.length;
      map.set(key, v);
      sums.push(0, 0, 0);
      counts.push(0);
    }
    sums[v * 3] += pos[i * 3];
    sums[v * 3 + 1] += pos[i * 3 + 1];
    sums[v * 3 + 2] += pos[i * 3 + 2];
    counts[v]++;
    remap[i] = v;
  }
  const n = counts.length;
  const positions = new Float32Array(n * 3);
  for (let v = 0; v < n; v++)
    for (let k = 0; k < 3; k++)
      positions[v * 3 + k] = sums[v * 3 + k] / counts[v];
  const tris: number[] = [];
  // Chave numérica da face enquanto cabe (n³ < 2^53); texto nas peças enormes.
  const numeric = n < 200_000;
  const seen = new Set<number | string>();
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]];
    const b = remap[idx[t + 1]];
    const c = remap[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    // Mesma face com a mesma orientação: uma só (faces opostas ficam, são os dois lados de chapas finas).
    const [x, y, z] =
      a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b];
    const r = numeric ? (x * n + y) * n + z : `${x},${y},${z}`;
    if (seen.has(r)) continue;
    seen.add(r);
    tris.push(a, b, c);
  }
  const indices = Uint32Array.from(tris);
  // Normais por vértice: média das faces pela área.
  const normals = new Float32Array(n * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      normals[o] += nx;
      normals[o + 1] += ny;
      normals[o + 2] += nz;
    }
  }
  for (let v = 0; v < n; v++) {
    const l =
      Math.hypot(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]) || 1;
    normals[v * 3] /= l;
    normals[v * 3 + 1] /= l;
    normals[v * 3 + 2] /= l;
  }
  return { positions, normals, indices };
}

/**
 * Malha simplificada, ou null se a peça já é leve. A célula começa em `minCell` e cresce até a
 * peça caber em `maxTris`, sem passar de `maxCell` (nem de um terço da menor dimensão da peça,
 * para chapas e folhas de porta não virarem um plano só).
 */
export function simplifyMesh(
  pos: ArrayLike<number>,
  idx: ArrayLike<number>,
  o: SimplifyOptions = SIMPLIFY_DEFAULT,
): SimpleMesh | null {
  if (idx.length / 3 <= o.maxTris) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      if (pos[i + k] < min[k]) min[k] = pos[i + k];
      if (pos[i + k] > max[k]) max[k] = pos[i + k];
    }
  const dims = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].sort(
    (a, b) => a - b,
  );
  const top = Math.max(
    o.minCell,
    Math.min(o.maxCell, dims[0] > 1e-4 ? dims[0] / 3 : o.maxCell),
  );
  let cell = o.minCell;
  let best: SimpleMesh | null = null;
  for (;;) {
    const m = cluster(pos, idx, cell, min);
    if (!best || m.indices.length < best.indices.length) best = m;
    if (m.indices.length / 3 <= o.maxTris || cell >= top) break;
    cell = Math.min(top, cell * 1.6);
  }
  return best && best.indices.length < idx.length ? best : null;
}
