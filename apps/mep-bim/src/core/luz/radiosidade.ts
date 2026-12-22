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
import { centroid, pointInPolygon } from "../spaces";
import type { ElementInfo, Vec3 } from "../types";
import {
  intensidadeNaDirecao,
  prepararAmbiente,
  resumirAmbiente,
  type FonteLuz,
  type Luminotecnica,
  type ParametrosNatural,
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
  /** Janelas do ambiente: o vidro reflete pouco (a luz sai por ele). */
  janelas?: Janela[];
}

/** Abertura de janela na face interna de uma parede do ambiente (planta + cota). */
export interface Janela {
  id?: number;
  a: P2;
  b: P2;
  z0: number;
  z1: number;
  /** Normal para dentro do ambiente. */
  n: P2;
}

/** Refletância do vidro vista de dentro (a maior parte da luz atravessa). */
const RHO_VIDRO = 0.1;

function naJanela(c: Vec3, js: Janela[]): boolean {
  for (const j of js) {
    const ux = j.b[0] - j.a[0];
    const uy = j.b[1] - j.a[1];
    const L = Math.hypot(ux, uy) || 1;
    const rx = c[0] - j.a[0];
    const ry = c[1] - j.a[1];
    const s = (rx * ux + ry * uy) / L;
    const dist = Math.abs(rx * j.n[0] + ry * j.n[1]);
    if (dist < 0.06 && s > 0 && s < L && c[2] > j.z0 && c[2] < j.z1)
      return true;
  }
  return false;
}

/** Geometria do ambiente pronta para o cálculo: obstáculos que tocam o volume e visibilidade. */
function visibilidade(
  poly: P2[],
  piso: number,
  alto: number,
  obstaculos: Caixa[],
) {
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
  return (a: Vec3, b: Vec3) => {
    if (!conv && cruzaContorno([a[0], a[1]], [b[0], b[1]], poly)) return false;
    for (const k of obst) if (cruzaCaixa(a, b, k)) return false;
    return true;
  };
}

type Direta = (p: Vec3, n: Vec3) => number;

/**
 * Radiosidade do ambiente para uma luz direta qualquer (luminárias ou céu pelas janelas): devolve
 * a iluminância de cada parte e a da malha do plano de trabalho (sem fator de manutenção).
 */
function resolver(
  poly: P2[],
  piso: number,
  alto: number,
  zPlano: number,
  malha: P2[],
  refl: Luminotecnica["refl"],
  visivel: (a: Vec3, b: Vec3) => boolean,
  direta: Direta,
  op: OpcoesRadiosidade,
) {
  const patches = patchesDoAmbiente(
    poly,
    piso,
    alto,
    refl,
    op.maxPatches ?? 700,
  );
  if (op.janelas?.length)
    for (const p of patches)
      if (p.tipo === "parede" && naJanela(p.c, op.janelas)) p.rho = RHO_VIDRO;
  const N = patches.length;
  const ed = new Float64Array(N);
  for (let i = 0; i < N; i++) ed[i] = direta(patches[i].c, patches[i].n);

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

  // Um ponto qualquer (normal para cima): direta + o que chega das superfícies acima dele.
  const up: Vec3 = [0, 0, 1];
  const noPonto = (p: Vec3): { dir: number; ref: number } => {
    const dir = direta(p, up);
    let soma = 0;
    let ref = 0;
    for (let j = 0; j < N; j++) {
      const pj = patches[j];
      const dx = pj.c[0] - p[0];
      const dy = pj.c[1] - p[1];
      const dz = pj.c[2] - p[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const d = Math.sqrt(d2) || 1e-9;
      const ci = dz / d;
      const cj = -(dx * pj.n[0] + dy * pj.n[1] + dz * pj.n[2]) / d;
      if (ci <= 0 || cj <= 0) continue;
      const f = (ci * cj * pj.area) / (Math.PI * d2 + pj.area);
      soma += f;
      if (visivel(p, pj.c)) ref += f * pj.rho * e[j];
    }
    return { dir, ref: soma > 0 ? ref / soma : 0 };
  };
  const pontos = malha.map(([x, y]) => noPonto([x, y, zPlano]));
  return { patches, e, pontos, noPonto };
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
  const visivel = visibilidade(space.polygon, piso, alto, obstaculos);
  const { patches, e, pontos } = resolver(
    space.polygon,
    piso,
    alto,
    zPlano,
    pr.malha,
    cfg.refl,
    visivel,
    (p, n) => diretaNoPonto(p, n, dentro, visivel),
    op,
  );
  const valores = pontos.map((q) => (q.dir + q.ref) * cfg.fm);
  const eRefMedia = pontos.length
    ? (pontos.reduce((s, q) => s + q.ref, 0) / pontos.length) * cfg.fm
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

// ---------------------------------------------------------------------------------------------
// Luz natural: céu encoberto CIE pelas janelas, com reflexões, em fator de luz diurna (FLD, %).

/** Janelas do modelo (IfcWindow) como caixas na planta do projeto. */
export function janelasDoModelo(
  elements: ElementInfo[],
  cs: CoordinateSystem,
): Caixa[] {
  const out: Caixa[] = [];
  for (const e of elements) {
    if (!e.bbox || !/^IFCWINDOW/.test(e.ifcType)) continue;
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
    out.push({ min: lo, max: hi, id: e.expressID });
  }
  return out;
}

/** Janelas nas paredes do ambiente: a caixa da janela tem de estar na espessura da parede. */
export function janelasDoAmbiente(
  poly0: P2[],
  piso: number,
  alto: number,
  caixas: Caixa[],
): Janela[] {
  const poly = antiHorario(poly0);
  const out: Janela[] = [];
  for (const k of caixas) {
    if (k.max[2] < piso + 0.1 || k.min[2] > piso + alto + 0.3) continue;
    const c: P2 = [(k.min[0] + k.max[0]) / 2, (k.min[1] + k.max[1]) / 2];
    let melhor: Janela | null = null;
    let dMelhor = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.3) continue;
      const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n: P2 = [-u[1], u[0]];
      const dist = Math.abs((c[0] - a[0]) * n[0] + (c[1] - a[1]) * n[1]);
      if (dist > 0.45 || dist >= dMelhor) continue;
      // Trecho da parede coberto pela janela.
      const ss = [k.min[0], k.max[0]].flatMap((x) =>
        [k.min[1], k.max[1]].map((y) => (x - a[0]) * u[0] + (y - a[1]) * u[1]),
      );
      const s0 = Math.max(0, Math.min(...ss));
      const s1 = Math.min(L, Math.max(...ss));
      if (s1 - s0 < 0.15) continue;
      dMelhor = dist;
      melhor = {
        id: k.id,
        a: [a[0] + u[0] * s0, a[1] + u[1] * s0],
        b: [a[0] + u[0] * s1, a[1] + u[1] * s1],
        z0: Math.max(k.min[2], piso),
        z1: Math.min(k.max[2], piso + alto),
        n,
      };
    }
    if (melhor) out.push(melhor);
  }
  return out;
}

/**
 * Luz direta do céu encoberto CIE (Moon-Spencer) pelas janelas num ponto, para iluminância
 * externa horizontal `eExt`: L(θ) = Lz·(1 + 2 sen θ)/3, Lz = 9·Eext/(7π); abaixo do horizonte,
 * o solo com luminância ρsolo·Eext/π.
 */
function diretaDoCeu(
  p: Vec3,
  n: Vec3,
  janelas: Janela[],
  par: ParametrosNatural,
  eExt: number,
  visivel: (a: Vec3, b: Vec3) => boolean,
): number {
  const lz = (9 * eExt) / (7 * Math.PI);
  const lSolo = (par.solo * eExt) / Math.PI;
  const t = par.tau * par.vidro * par.sujeira;
  let e = 0;
  for (const j of janelas) {
    const L = Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]);
    const H = j.z1 - j.z0;
    if (L <= 0 || H <= 0) continue;
    const nu = Math.min(16, Math.max(2, Math.ceil(L / 0.2)));
    const nv = Math.min(16, Math.max(2, Math.ceil(H / 0.2)));
    const dA = (L / nu) * (H / nv);
    for (let iu = 0; iu < nu; iu++)
      for (let iv = 0; iv < nv; iv++) {
        const s = (iu + 0.5) / nu;
        const q: Vec3 = [
          j.a[0] + (j.b[0] - j.a[0]) * s + j.n[0] * 0.01,
          j.a[1] + (j.b[1] - j.a[1]) * s + j.n[1] * 0.01,
          j.z0 + ((iv + 0.5) * H) / nv,
        ];
        const vx = q[0] - p[0];
        const vy = q[1] - p[1];
        const vz = q[2] - p[2];
        const d2 = vx * vx + vy * vy + vz * vz;
        if (d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const cp = (vx * n[0] + vy * n[1] + vz * n[2]) / d;
        const cw = -(vx * j.n[0] + vy * j.n[1]) / d;
        if (cp <= 0 || cw <= 0) continue;
        const sen = vz / d;
        const lum = sen > 0 ? (lz * (1 + 2 * sen)) / 3 : lSolo;
        if (!visivel(p, q)) continue;
        e += (t * lum * cp * cw * dA) / d2;
      }
  }
  return e;
}

/** Ambientes de permanência prolongada da NBR 15575 (iluminação natural). */
export function aplica15575(nome: string): boolean {
  const n = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (
    /dormit|quarto|suite|estar|jantar|living|cozinha|copa|lavanderia|servico/.test(
      n,
    )
  )
    return !/tecnic|maquina|lixo|gas|medic|medid/.test(n);
  // "Sala", "Sala de TV"… (não sala técnica, de reunião, de aula etc.).
  return (
    /\bsala\b/.test(n) &&
    !/tecnic|reuni|aula|maquina|bomba|medid|gerador|espera|condomin|ginast|jogos/.test(
      n,
    )
  );
}

export interface ResultadoNatural {
  space: Space;
  malha: P2[];
  /** FLD (%) em cada ponto da malha. */
  fld: number[];
  passo: number;
  piso: number;
  alto: number;
  zPlano: number;
  janelas: Janela[];
  /** Área das janelas (vãos, m²). */
  areaJanelas: number;
  fldMed: number;
  fldMin: number;
  fldMax: number;
  /** FLD no centro do ambiente (NBR 15575-1). */
  fldCentro: number | null;
  /** Fração da malha com FLD ≥ 2 %. */
  acima2: number;
  /** NBR 15575: nível atingido no centro (M ≥ 0,5 %, I ≥ 1 %, S ≥ 1,5 %); "-" = não atende; null = não se aplica. */
  nivel: "M" | "I" | "S" | "-" | null;
  patches: NonNullable<ResultadoAmbiente["patches"]>;
}

/** Luz natural no ambiente (céu encoberto), em FLD (%). */
export function calcularLuzNatural(
  space: Space,
  cfg: Luminotecnica,
  janelasModelo: Caixa[],
  piso = space.floorY,
  obstaculos: Caixa[] = [],
  op: OpcoesRadiosidade = {},
): ResultadoNatural {
  const par = cfg.natural;
  const pr = prepararAmbiente(space, [], cfg, piso);
  const { alto, zPlano } = pr;
  const janelas = janelasDoAmbiente(space.polygon, piso, alto, janelasModelo);
  const visivel = visibilidade(space.polygon, piso, alto, obstaculos);
  // Com Eext = 100 lx a iluminância interna já sai em % (FLD).
  const direta: Direta = (p, n) =>
    diretaDoCeu(p, n, janelas, par, 100, visivel);
  const { patches, e, pontos, noPonto } = resolver(
    space.polygon,
    piso,
    alto,
    zPlano,
    pr.malha,
    cfg.refl,
    visivel,
    direta,
    { ...op, janelas },
  );
  const fld = pontos.map((q) => q.dir + q.ref);
  const n = fld.length || 1;
  const fldMed = fld.reduce((s, v) => s + v, 0) / n;
  const c = centroid(space.polygon);
  let fldCentro: number | null = null;
  if (pointInPolygon(c, space.polygon)) {
    const q = noPonto([c[0], c[1], zPlano]);
    fldCentro = q.dir + q.ref;
  }
  const aplica = aplica15575(space.name || space.number);
  const nivel = !aplica
    ? null
    : fldCentro == null
      ? "-"
      : fldCentro >= 1.5
        ? "S"
        : fldCentro >= 1
          ? "I"
          : fldCentro >= 0.5
            ? "M"
            : "-";
  return {
    space,
    malha: pr.malha,
    fld,
    passo: pr.passo,
    piso,
    alto,
    zPlano,
    janelas,
    areaJanelas: janelas.reduce(
      (s, j) =>
        s + Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]) * (j.z1 - j.z0),
      0,
    ),
    fldMed,
    fldMin: fld.length ? Math.min(...fld) : 0,
    fldMax: fld.length ? Math.max(...fld) : 0,
    fldCentro,
    acima2: fld.length ? fld.filter((v) => v >= 2).length / fld.length : 0,
    nivel,
    patches: patches.map((p, i) => ({
      tipo: p.tipo,
      cantos: p.cantos,
      c: p.c,
      n: p.n,
      rho: p.rho,
      area: p.area,
      e: e[i],
    })),
  };
}

/**
 * Iluminância externa horizontal com céu encoberto (Krochmann: 300 + 21 000·sen h) na latitude,
 * dia do ano e hora solar dados; 0 com o sol abaixo do horizonte.
 */
export function iluminanciaExterna(
  latitude: number,
  diaDoAno: number,
  horaSolar: number,
): number {
  const rad = Math.PI / 180;
  const dec = 23.45 * Math.sin(rad * ((360 * (284 + diaDoAno)) / 365));
  const w = 15 * (horaSolar - 12);
  const senh =
    Math.sin(rad * latitude) * Math.sin(rad * dec) +
    Math.cos(rad * latitude) * Math.cos(rad * dec) * Math.cos(rad * w);
  return senh > 0 ? 300 + 21000 * senh : 0;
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
