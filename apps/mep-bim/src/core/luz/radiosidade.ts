// Cálculo completo de um ambiente: piso, teto e paredes divididos em partes (patches) que trocam
// luz entre si por radiosidade (superfícies foscas, várias reflexões), com a luz direta de cada
// luminária pela curva fotométrica e os obstáculos do modelo (pilares, vigas, mobiliário) barrando
// a luz direta e a refletida. Dá a iluminância na malha do plano de trabalho e em cada superfície
// (para os mapas em 3D).
//
// Coordenadas: x, y na planta do projeto (m) e z = cota na cena (m), as mesmas de FonteLuz.
import type { CoordinateSystem } from "../math";
import type { P2 } from "../plan/section";
import type { Space } from "../spaces";
import { pointInPolygon } from "../spaces";
import type { ElementInfo, Vec3 } from "../types";
import {
  intensidadeNaDirecao,
  prepararAmbiente,
  resumirAmbiente,
  type FonteLuz,
  type Luminotecnica,
  type ResultadoAmbiente,
} from "./calculo";

/** Caixa alinhada aos eixos (planta + cota) que barra a luz. */
export interface Caixa {
  min: Vec3;
  max: Vec3;
  id?: number;
}

export interface Patch {
  tipo: "piso" | "teto" | "parede";
  /** Centro (um pouco para dentro do ambiente), normal para dentro e área (m²). */
  c: Vec3;
  n: Vec3;
  area: number;
  rho: number;
  /** Cantos (4) para desenhar em 3D. */
  cantos: Vec3[];
}

/** Tipos IFC que barram a luz dentro dos ambientes. */
const OBSTACULOS =
  /^IFC(COLUMN|BEAM|MEMBER|FURNISHINGELEMENT|FURNITURE|SYSTEMFURNITUREELEMENT|BUILDINGELEMENTPROXY|STAIR|STAIRFLIGHT|RAMP|RAILING|PLATE|FOOTING|CHIMNEY|SHADINGDEVICE)/;

/** Obstáculos do modelo (caixas na planta do projeto). */
export function obstaculosDoModelo(
  elements: ElementInfo[],
  cs: CoordinateSystem,
): Caixa[] {
  const out: Caixa[] = [];
  for (const e of elements) {
    if (!e.bbox || e.origin === "locacao" || !OBSTACULOS.test(e.ifcType))
      continue;
    const { min, max } = e.bbox;
    const lo: Vec3 = [Infinity, Infinity, Infinity];
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const x of [min[0], max[0]])
      for (const y of [min[1], max[1]])
        for (const z of [min[2], max[2]]) {
          const q = cs.worldToIfc([x, y, z]);
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], q[k]);
            hi[k] = Math.max(hi[k], q[k]);
          }
        }
    // Peças muito finas não fazem sombra que importe.
    const dims = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].sort(
      (a, b) => a - b,
    );
    if (dims[1] < 0.04) continue;
    out.push({ min: lo, max: hi, id: e.expressID });
  }
  return out;
}

/** Segmento a→b atravessa a caixa (ignora caixas que contêm uma das pontas). */
function cruzaCaixa(a: Vec3, b: Vec3, k: Caixa): boolean {
  const dentro = (p: Vec3) =>
    p[0] > k.min[0] - 1e-3 &&
    p[0] < k.max[0] + 1e-3 &&
    p[1] > k.min[1] - 1e-3 &&
    p[1] < k.max[1] + 1e-3 &&
    p[2] > k.min[2] - 1e-3 &&
    p[2] < k.max[2] + 1e-3;
  if (dentro(a) || dentro(b)) return false;
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-12) {
      if (a[i] < k.min[i] || a[i] > k.max[i]) return false;
      continue;
    }
    let ta = (k.min[i] - a[i]) / d;
    let tb = (k.max[i] - a[i]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** O segmento (em planta) cruza o contorno do ambiente (ambientes côncavos: L, U…). */
function cruzaContorno(a: P2, b: P2, poly: P2[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const d1x = b[0] - a[0];
    const d1y = b[1] - a[1];
    const d2x = q[0] - p[0];
    const d2y = q[1] - p[1];
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p[0] - a[0]) * d2y - (p[1] - a[1]) * d2x) / den;
    const u = ((p[0] - a[0]) * d1y - (p[1] - a[1]) * d1x) / den;
    if (t > 1e-4 && t < 1 - 1e-4 && u > 1e-6 && u < 1 - 1e-6) return true;
  }
  return false;
}

function convexo(poly: P2[]): boolean {
  let sinal = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const c = poly[(i + 2) % n];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-9) continue;
    const s = Math.sign(z);
    if (sinal && s !== sinal) return false;
    sinal = s;
  }
  return true;
}

function antiHorario(poly: P2[]): P2[] {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a < 0 ? [...poly].reverse() : poly;
}

/** Divide piso, teto e paredes em partes de até ~`lado` m (limite de partes para o tempo). */
export function patchesDoAmbiente(
  polygon: P2[],
  piso: number,
  alto: number,
  refl: Luminotecnica["refl"],
  maxPatches = 700,
): Patch[] {
  const poly = antiHorario(polygon);
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...xs);
  const y1 = Math.max(...ys);
  let area = 0;
  let perim = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += (p[0] * q[1] - q[0] * p[1]) / 2;
    perim += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  const total = 2 * Math.abs(area) + perim * alto;
  const lado = Math.min(1, Math.max(0.2, Math.sqrt(total / maxPatches)));
  const out: Patch[] = [];
  const teto = piso + alto;
  const E = 0.01; // afasta os centros da superfície
  // Piso e teto: células da grade, com a área da parte dentro do contorno (amostras 4×4).
  for (let x = x0; x < x1 - 1e-9; x += lado)
    for (let y = y0; y < y1 - 1e-9; y += lado) {
      const xa = Math.min(x + lado, x1);
      const ya = Math.min(y + lado, y1);
      let n = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const p: P2 = [
            x + ((i + 0.5) * (xa - x)) / 4,
            y + ((j + 0.5) * (ya - y)) / 4,
          ];
          if (pointInPolygon(p, poly)) {
            n++;
            cx += p[0];
            cy += p[1];
          }
        }
      if (!n) continue;
      const a = ((xa - x) * (ya - y) * n) / 16;
      const c: P2 = [cx / n, cy / n];
      const canto = (z: number): Vec3[] => [
        [x, y, z],
        [xa, y, z],
        [xa, ya, z],
        [x, ya, z],
      ];
      out.push({
        tipo: "piso",
        c: [c[0], c[1], piso + E],
        n: [0, 0, 1],
        area: a,
        rho: refl.piso,
        cantos: canto(piso),
      });
      out.push({
        tipo: "teto",
        c: [c[0], c[1], teto - E],
        n: [0, 0, -1],
        area: a,
        rho: refl.teto,
        cantos: canto(teto),
      });
    }
  // Paredes: cada lado do contorno em faixas; normal para dentro (contorno anti-horário).
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-3) continue;
    const ux = (b[0] - a[0]) / L;
    const uy = (b[1] - a[1]) / L;
    const nx = -uy;
    const ny = ux;
    const nu = Math.max(1, Math.ceil(L / lado - 1e-6));
    const nv = Math.max(1, Math.ceil(alto / lado - 1e-6));
    const du = L / nu;
    const dv = alto / nv;
    for (let iu = 0; iu < nu; iu++)
      for (let iv = 0; iv < nv; iv++) {
        const s0 = iu * du;
        const s1 = s0 + du;
        const z0 = piso + iv * dv;
        const z1 = z0 + dv;
        const sm = (s0 + s1) / 2;
        out.push({
          tipo: "parede",
          c: [a[0] + ux * sm + nx * E, a[1] + uy * sm + ny * E, (z0 + z1) / 2],
          n: [nx, ny, 0],
          area: du * dv,
          rho: refl.paredes,
          cantos: [
            [a[0] + ux * s0, a[1] + uy * s0, z0],
            [a[0] + ux * s1, a[1] + uy * s1, z0],
            [a[0] + ux * s1, a[1] + uy * s1, z1],
            [a[0] + ux * s0, a[1] + uy * s0, z1],
          ],
        });
      }
  }
  return out;
}

/** Luz direta (lx) numa superfície com normal n no ponto p, com sombra dos obstáculos. */
function diretaNoPonto(
  p: Vec3,
  n: Vec3,
  fontes: FonteLuz[],
  visivel: (a: Vec3, b: Vec3) => boolean,
): number {
  let e = 0;
  for (const f of fontes) {
    const dx = p[0] - f.p[0];
    const dy = p[1] - f.p[1];
    const dz = p[2] - f.p[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < 1e-6) continue;
    const d = Math.sqrt(d2);
    const cosInc = -(dx * n[0] + dy * n[1] + dz * n[2]) / d;
    if (cosInc <= 0) continue;
    const I = intensidadeNaDirecao(f, dx, dy, dz);
    if (I <= 0) continue;
    if (!visivel(f.p, p)) continue;
    e += (I * cosInc) / d2;
  }
  return e;
}

export interface OpcoesRadiosidade {
  maxPatches?: number;
  iteracoes?: number;
}

/**
 * Cálculo completo do ambiente. `obstaculos`: caixas do modelo (todas; o cálculo usa só as que
 * tocam o volume do ambiente).
 */
export function calcularRadiosidade(
  space: Space,
  fontes: FonteLuz[],
  cfg: Luminotecnica,
  piso = space.floorY,
  obstaculos: Caixa[] = [],
  op: OpcoesRadiosidade = {},
): ResultadoAmbiente {
  const pr = prepararAmbiente(space, fontes, cfg, piso);
  const { alto, dentro, zPlano } = pr;
  const poly = space.polygon;
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const lo: Vec3 = [Math.min(...xs), Math.min(...ys), piso];
  const hi: Vec3 = [Math.max(...xs), Math.max(...ys), piso + alto];
  const obst = obstaculos.filter(
    (k) =>
      k.max[0] > lo[0] &&
      k.min[0] < hi[0] &&
      k.max[1] > lo[1] &&
      k.min[1] < hi[1] &&
      k.max[2] > lo[2] &&
      k.min[2] < hi[2],
  );
  const conv = convexo(poly);
  const visivel = (a: Vec3, b: Vec3) => {
    if (!conv && cruzaContorno([a[0], a[1]], [b[0], b[1]], poly)) return false;
    for (const k of obst) if (cruzaCaixa(a, b, k)) return false;
    return true;
  };

  const patches = patchesDoAmbiente(
    poly,
    piso,
    alto,
    cfg.refl,
    op.maxPatches ?? 700,
  );
  const N = patches.length;
  const ed = new Float64Array(N);
  for (let i = 0; i < N; i++)
    ed[i] = diretaNoPonto(patches[i].c, patches[i].n, dentro, visivel);

  // Fatores de forma (ponto → área): F_ij = cos_i cos_j A_j / (π d² + A_j), normalizados pela soma
  // sem obstáculos (num ambiente fechado a soma tem de ser 1).
  const F = new Float32Array(N * N);
  for (let i = 0; i < N; i++) {
    const pi = patches[i];
    let soma = 0;
    for (let j = 0; j < N; j++) {
      if (i === j) continue;
      const pj = patches[j];
      const dx = pj.c[0] - pi.c[0];
      const dy = pj.c[1] - pi.c[1];
      const dz = pj.c[2] - pi.c[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const d = Math.sqrt(d2) || 1e-9;
      const ci = (dx * pi.n[0] + dy * pi.n[1] + dz * pi.n[2]) / d;
      const cj = -(dx * pj.n[0] + dy * pj.n[1] + dz * pj.n[2]) / d;
      if (ci <= 0 || cj <= 0) continue;
      const f = (ci * cj * pj.area) / (Math.PI * d2 + pj.area);
      soma += f;
      if (visivel(pi.c, pj.c)) F[i * N + j] = f;
    }
    if (soma > 0) for (let j = 0; j < N; j++) F[i * N + j] /= soma;
  }

  // Gauss-Seidel: E_i = Ed_i + Σ F_ij ρ_j E_j.
  const e = Float64Array.from(ed);
  const it = op.iteracoes ?? 60;
  for (let k = 0; k < it; k++) {
    let mud = 0;
    for (let i = 0; i < N; i++) {
      let s = ed[i];
      const row = i * N;
      for (let j = 0; j < N; j++) {
        const f = F[row + j];
        if (f) s += f * patches[j].rho * e[j];
      }
      mud = Math.max(mud, Math.abs(s - e[i]) / (Math.abs(s) + 1));
      e[i] = s;
    }
    if (mud < 1e-4) break;
  }

  // Plano de trabalho: direta + o que chega das superfícies acima dele.
  const up: Vec3 = [0, 0, 1];
  const eRef: number[] = [];
  const valores = pr.malha.map(([x, y]) => {
    const p: Vec3 = [x, y, zPlano];
    const dir = diretaNoPonto(p, up, dentro, visivel);
    let soma = 0;
    let ref = 0;
    for (let j = 0; j < N; j++) {
      const pj = patches[j];
      const dx = pj.c[0] - x;
      const dy = pj.c[1] - y;
      const dz = pj.c[2] - zPlano;
      const d2 = dx * dx + dy * dy + dz * dz;
      const d = Math.sqrt(d2) || 1e-9;
      const ci = dz / d;
      const cj = -(dx * pj.n[0] + dy * pj.n[1] + dz * pj.n[2]) / d;
      if (ci <= 0 || cj <= 0) continue;
      const f = (ci * cj * pj.area) / (Math.PI * d2 + pj.area);
      soma += f;
      if (visivel(p, pj.c)) ref += f * pj.rho * e[j];
    }
    const r = soma > 0 ? ref / soma : 0;
    eRef.push(r * cfg.fm);
    return (dir + r) * cfg.fm;
  });
  const eRefMedia = eRef.length
    ? eRef.reduce((s, v) => s + v, 0) / eRef.length
    : 0;
  return resumirAmbiente(
    pr,
    valores,
    eRefMedia,
    "radiosidade",
    patches.map((p, i) => ({
      tipo: p.tipo,
      cantos: p.cantos,
      c: p.c,
      n: p.n,
      rho: p.rho,
      area: p.area,
      e: e[i] * cfg.fm,
    })),
  );
}

export interface SuperficiesMapa {
  plano: boolean;
  piso: boolean;
  paredes: boolean;
  teto: boolean;
}

/**
 * Quadriláteros do mapa em 3D (planta + cota), com a iluminância em cada canto: média das partes
 * vizinhas, para o mapa sair em degradê.
 */
export function quadsDoMapa(
  rs: ResultadoAmbiente[],
  sup: SuperficiesMapa,
): { p: Vec3[]; e: number[] }[] {
  const out: { p: Vec3[]; e: number[] }[] = [];
  const k = (p: Vec3) =>
    `${p[0].toFixed(3)}|${p[1].toFixed(3)}|${p[2].toFixed(3)}`;
  const suavizar = (itens: { p: Vec3[]; e: number }[]) => {
    const acc = new Map<string, [number, number]>();
    for (const it of itens)
      for (const c of it.p) {
        const a = acc.get(k(c)) ?? [0, 0];
        a[0] += it.e;
        a[1]++;
        acc.set(k(c), a);
      }
    for (const it of itens)
      out.push({
        p: it.p,
        e: it.p.map((c) => {
          const a = acc.get(k(c))!;
          return a[0] / a[1];
        }),
      });
  };
  for (const r of rs) {
    if (!r.luminarias) continue;
    if (sup.plano) {
      const h = r.passo / 2;
      const z = r.zPlano;
      suavizar(
        r.malha.map(([x, y], i) => ({
          p: [
            [x - h, y - h, z],
            [x + h, y - h, z],
            [x + h, y + h, z],
            [x - h, y + h, z],
          ] as Vec3[],
          e: r.e[i],
        })),
      );
    }
    if (!r.patches) continue;
    for (const tipo of ["piso", "parede", "teto"] as const) {
      if (!(tipo === "parede" ? sup.paredes : sup[tipo])) continue;
      const dz = tipo === "piso" ? 0.01 : tipo === "teto" ? -0.01 : 0;
      suavizar(
        r.patches
          .filter((p) => p.tipo === tipo)
          .map((p) => ({
            p: p.cantos.map((c) => [c[0], c[1], c[2] + dz] as Vec3),
            e: p.e,
          })),
      );
    }
  }
  return out;
}
