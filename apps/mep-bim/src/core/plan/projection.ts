// Projeção vista de cima com linhas ocultas removidas: um mapa de alturas (o que está por cima
// em cada ponto da planta) a partir das faces voltadas para cima de todos os elementos em
// projeção; das arestas do contorno de cada elemento, fica só o que está no topo (o tampo da
// mesa esconde os pés e a estrutura; a mesa esconde a parte da cadeira que fica embaixo dela).
// Coordenadas da cena (Y para cima); a conversão para a planta fica com quem chama.
import type { Vec3 } from "../types";
import { topOutline, type CutSegment } from "./section";

export interface ProjMesh {
  id: number;
  positions: Float32Array;
  indices: ArrayLike<number>;
}

/** Arestas visíveis de cima, por elemento. `top`: nada acima desta cota conta (plano de corte). */
export function visibleTopEdges(meshes: ProjMesh[], top = Infinity, outline: (positions: Float32Array, indices: ArrayLike<number>) => CutSegment[] = topOutline): Map<number, CutSegment[]> {
  const out = new Map<number, CutSegment[]>();
  if (!meshes.length) return out;
  // Limites em planta (x, z da cena).
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const m of meshes)
    for (let i = 0; i < m.positions.length; i += 3) {
      const x = m.positions[i], z = m.positions[i + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
  // Célula de 1,5 a 5 cm, limitada a ~4 milhões de células.
  const cell = Math.min(0.05, Math.max(0.015, Math.sqrt(((x1 - x0) * (z1 - z0)) / 4e6)));
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell) + 1);
  const nz = Math.max(1, Math.ceil((z1 - z0) / cell) + 1);
  const H = new Float32Array(nx * nz).fill(-1e9);

  // Rasteriza as faces voltadas para cima (altura interpolada no centro de cada célula).
  for (const m of meshes) {
    const p = m.positions;
    const idx = m.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ax = p[a], ay = Math.min(p[a + 1], top), az = p[a + 2];
      const bx = p[b], by = Math.min(p[b + 1], top), bz = p[b + 2];
      const cx = p[c], cy = Math.min(p[c + 1], top), cz = p[c + 2];
      // Face (quase) vertical não cobre nada de cima.
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-10) continue;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / cell));
      const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / cell));
      const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) - z0) / cell));
      for (let j = j0; j <= j1; j++) {
        const z = z0 + j * cell;
        for (let i = i0; i <= i1; i++) {
          const x = x0 + i * cell;
          const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
          const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
          const y = l1 * ay + l2 * by + l3 * cy;
          const k = j * nx + i;
          if (y > H[k]) H[k] = y;
        }
      }
    }
  }
  // Altura do topo perto de um ponto (máximo das células vizinhas: a aresta fica na borda da face).
  const topAt = (x: number, z: number) => {
    const i = Math.round((x - x0) / cell);
    const j = Math.round((z - z0) / cell);
    let h = -1e9;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < nz) h = Math.max(h, H[jj * nx + ii]);
      }
    return h;
  };
  const TOL = 0.025;
  for (const m of meshes) {
    const segs: CutSegment[] = [];
    for (const e of outline(m.positions, m.indices)) {
      const len = Math.hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]);
      if (len < 1e-4) continue;
      const n = Math.max(1, Math.ceil(len / (cell * 0.75)));
      let start: number | null = null;
      const at = (s: number): Vec3 => [e.a[0] + (e.b[0] - e.a[0]) * s, e.a[1] + (e.b[1] - e.a[1]) * s, e.a[2] + (e.b[2] - e.a[2]) * s];
      for (let k = 0; k <= n; k++) {
        const s = k / n;
        const q = at(s);
        // Visível se não houver nada mais alto em volta (a própria face fica na mesma altura).
        const vis = Math.min(q[1], top) >= topAt(q[0], q[2]) - TOL;
        if (vis && start == null) start = s;
        if ((!vis || k === n) && start != null) {
          const end = vis ? s : (k - 1) / n;
          if (end > start) segs.push({ a: at(start), b: at(end) });
          start = null;
        }
      }
    }
    out.set(m.id, segs);
  }
  return out;
}

/**
 * Contorno exato visto de cima de uma malha fechada: arestas entre uma face voltada para cima e
 * outra voltada para baixo (ou de lado), mais as bordas soltas. Num tubo, as geratrizes extremas
 * (no diâmetro real), não a borda da faixa de faces quase horizontais.
 */
export function topSilhouette(positions: Float32Array, indices: ArrayLike<number>): CutSegment[] {
  const key = (i: number) => `${Math.round(positions[i * 3] * 1e4)},${Math.round(positions[i * 3 + 1] * 1e4)},${Math.round(positions[i * 3 + 2] * 1e4)}`;
  const edges = new Map<string, { a: number; b: number; up: number; down: number }>();
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t], i1 = indices[t + 1], i2 = indices[t + 2];
    const ax = positions[i1 * 3] - positions[i0 * 3], ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1], az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3] - positions[i0 * 3], by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1], bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
    const ny = az * bx - ax * bz;
    const nx = ay * bz - az * by, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (!len) continue;
    const up = ny / len > 1e-3;
    for (const [p, q] of [[i0, i1], [i1, i2], [i2, i0]]) {
      const kp = key(p), kq = key(q);
      if (kp === kq) continue;
      const k = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
      let e = edges.get(k);
      if (!e) edges.set(k, (e = { a: p, b: q, up: 0, down: 0 }));
      if (up) e.up++;
      else e.down++;
    }
  }
  const v = (i: number): Vec3 => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  const out: CutSegment[] = [];
  for (const e of edges.values()) if ((e.up > 0 && e.down > 0) || (e.up === 1 && e.down === 0)) out.push({ a: v(e.a), b: v(e.b) });
  return out;
}

/**
 * Arestas visíveis de cima com teste exato (sem grade): um trecho da aresta some só onde algum
 * triângulo passa por cima dele. Para as peças das instalações (tubos finos encostados em caixas),
 * em que a grade de alturas esconderia as pontas junto das peças mais altas.
 */
export function visibleTopEdgesExact(meshes: ProjMesh[], outline: (positions: Float32Array, indices: ArrayLike<number>) => CutSegment[] = topSilhouette): Map<number, CutSegment[]> {
  const out = new Map<number, CutSegment[]>();
  if (!meshes.length) return out;
  // Triângulos (x, y, z) em baldes de 10 cm (chave numérica), com a cota mais alta de cada balde.
  const B = 0.1;
  const tris: number[] = [];
  const buckets = new Map<number, number[]>();
  const bucketTop = new Map<number, number>();
  const bkey = (i: number, j: number) => i * 1048576 + j;
  for (const m of meshes) {
    const p = m.positions;
    const idx = m.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const den = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
      if (Math.abs(den) < 1e-12) continue; // face vertical
      const k = tris.length / 9;
      tris.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
      const ymax = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      const i0 = Math.floor(Math.min(p[a], p[b], p[c]) / B), i1 = Math.floor(Math.max(p[a], p[b], p[c]) / B);
      const j0 = Math.floor(Math.min(p[a + 2], p[b + 2], p[c + 2]) / B), j1 = Math.floor(Math.max(p[a + 2], p[b + 2], p[c + 2]) / B);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = bkey(i, j);
          const l = buckets.get(key);
          if (l) l.push(k);
          else buckets.set(key, [k]);
          if (!(ymax <= (bucketTop.get(key) ?? -Infinity))) bucketTop.set(key, ymax);
        }
    }
  }
  const T = Float64Array.from(tris);
  const TOL = 0.002;
  /** Há face mais alta que `y` sobre (x, z)? */
  const covered = (x: number, y: number, z: number) => {
    const key = bkey(Math.floor(x / B), Math.floor(z / B));
    if (!((bucketTop.get(key) ?? -Infinity) > y + TOL)) return false;
    const l = buckets.get(key)!;
    for (let n = 0; n < l.length; n++) {
      const o = l[n] * 9;
      const ay = T[o + 1], by = T[o + 4], cy = T[o + 7];
      if (ay <= y + TOL && by <= y + TOL && cy <= y + TOL) continue;
      const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
      if (l1 <= 1e-4) continue;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
      if (l2 <= 1e-4) continue;
      const l3 = 1 - l1 - l2;
      // Por dentro do triângulo (a borda não esconde: a aresta da própria peça fica nela).
      if (l3 <= 1e-4) continue;
      if (l1 * ay + l2 * by + l3 * cy > y + TOL) return true;
    }
    return false;
  };
  /** Nada nos baldes que a aresta atravessa passa da cota mais baixa dela: a aresta toda fica. */
  const clear = (e: CutSegment) => {
    const y = Math.min(e.a[1], e.b[1]) + TOL;
    const i0 = Math.floor(Math.min(e.a[0], e.b[0]) / B), i1 = Math.floor(Math.max(e.a[0], e.b[0]) / B);
    const j0 = Math.floor(Math.min(e.a[2], e.b[2]) / B), j1 = Math.floor(Math.max(e.a[2], e.b[2]) / B);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return false;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if ((bucketTop.get(bkey(i, j)) ?? -Infinity) > y) return false;
    return true;
  };
  for (const m of meshes) {
    const segs: CutSegment[] = [];
    for (const e of outline(m.positions, m.indices)) {
      const len = Math.hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]);
      if (len < 1e-5) {
        // Aresta vertical: um ponto em planta; fica se o topo dela não estiver coberto.
        continue;
      }
      if (clear(e)) {
        segs.push({ a: e.a, b: e.b });
        continue;
      }
      const n = Math.max(1, Math.ceil(len / 0.004));
      const at = (s: number): Vec3 => [e.a[0] + (e.b[0] - e.a[0]) * s, e.a[1] + (e.b[1] - e.a[1]) * s, e.a[2] + (e.b[2] - e.a[2]) * s];
      let start: number | null = null;
      for (let k = 0; k <= n; k++) {
        const s = k / n;
        const q = at(s);
        const vis = !covered(q[0], q[1], q[2]);
        if (vis && start == null) start = s;
        if ((!vis || k === n) && start != null) {
          const end = vis ? s : Math.max(start, (k - 0.5) / n);
          if (end > start) segs.push({ a: at(start), b: at(end) });
          start = null;
        }
      }
    }
    out.set(m.id, segs);
  }
  return out;
}
