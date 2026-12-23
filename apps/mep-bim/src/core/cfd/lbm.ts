// Pré-cálculo rápido do CFD no próprio app: lattice Boltzmann D3Q19 (colisão regularizada com
// viscosidade turbulenta de Smagorinsky), empuxo de Boussinesq e temperatura por volumes finitos
// (upwind) na mesma grade. Usa a geometria do caso OpenFOAM (paredes, recortes de janelas,
// difusores e grelhas, evaporadoras e obstáculos) voxelizada em cubos de lado h.
// É uma prévia transitória (alguns minutos de ar), não substitui o cálculo do OpenFOAM.
import type { Vec3 } from "../types";
import type { CasoCfd, Face, PatchCfd } from "./openfoam";
import type { CampoCfd, MetaCaso } from "./resultado";

const CX = [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0];
const CY = [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1];
const CZ = [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1];
const W = [1 / 3, ...Array(6).fill(1 / 18), ...Array(12).fill(1 / 36)];
const OPP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17];
const Q = 19;
const FX = Float64Array.from(CX);
const FY = Float64Array.from(CY);
const FZ = Float64Array.from(CZ);
const FW = Float64Array.from(W);
const IOPP = Int32Array.from(OPP);

const RHO_CP = 1.2 * 1005;
const NU_AR = 1.5e-5;
const ALFA_AR = 2.2e-5;
const PR_T = 0.85;
const CS = 0.17;
/** Velocidade máxima na rede (estabilidade e compressibilidade). */
const U_REDE = 0.15;
/** Viscosidade mínima na rede (piso de estabilidade da colisão). */
const NU_MIN = 0.0008;

export interface OpcoesLbm {
  /** Lado do cubo, m. */
  h: number;
  /** Tempo de ar simulado, s. */
  tempo: number;
}
export const OPCOES_LBM: OpcoesLbm = { h: 0.2, tempo: 60 };

type Tipo = 0 | 1 | 2; // parede, entrada, saída
interface Contorno {
  patch: PatchCfd;
  tipo: Tipo;
  /** Velocidade de insuflamento (rede). */
  u: Vec3;
  T: number;
  /** Condutância térmica por face, na rede (fração de ΔT por passo), e temperatura do outro lado. */
  g: number;
  ta: number;
  faces: number;
}

export interface DominioLbm {
  n: [number, number, number];
  h: number;
  /** Índice compacto por voxel (−1 fora do ar). */
  idx: Int32Array;
  /** Voxel de cada célula de ar. */
  vox: Int32Array;
  N: number;
  contornos: Contorno[];
  /** Por célula e direção (1–18): código do contorno na direção c_i (−1 = ar). */
  cod: Int16Array;
  avisos: string[];
}

// ---------- Geometria ----------

const ehSuperficieDoAmbiente = (nome: string) =>
  /^(parede_|piso_|cobertura$|teto_interno$)/.test(nome);

/** Interseções do raio paralelo a X em (y, z) com os triângulos (coordenada x de cada uma). */
function cruzamentosX(tris: Face[], y: number, z: number, out: number[]) {
  out.length = 0;
  for (const { v } of tris) {
    const [a, b, c] = v;
    const d = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((b[1] - y) * (c[2] - z) - (c[1] - y) * (b[2] - z)) / d;
    const l2 = ((c[1] - y) * (a[2] - z) - (a[1] - y) * (c[2] - z)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    out.push(l1 * a[0] + l2 * b[0] + l3 * c[0]);
  }
  out.sort((p, q) => p - q);
}

function distTri(p: Vec3, [a, b, c]: [Vec3, Vec3, Vec3]): number {
  // Ponto mais próximo do triângulo (Ericson, Real-Time Collision Detection).
  const sub = (u: Vec3, w: Vec3): Vec3 => [
    u[0] - w[0],
    u[1] - w[1],
    u[2] - w[2],
  ];
  const dot = (u: Vec3, w: Vec3) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  let q: Vec3;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b);
    const d3 = dot(ab, bp);
    const d4 = dot(ac, bp);
    const cp = sub(p, c);
    const d5 = dot(ab, cp);
    const d6 = dot(ac, cp);
    const vc = d1 * d4 - d3 * d2;
    const vb = d5 * d2 - d1 * d6;
    const va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) q = b;
    else if (d6 >= 0 && d5 <= d6) q = c;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const t = d1 / (d1 - d3);
      q = [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]];
    } else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const t = d2 / (d2 - d6);
      q = [a[0] + t * ac[0], a[1] + t * ac[1], a[2] + t * ac[2]];
    } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const t = (d4 - d3) / (d4 - d3 + (d5 - d6));
      q = [
        b[0] + t * (c[0] - b[0]),
        b[1] + t * (c[1] - b[1]),
        b[2] + t * (c[2] - b[2]),
      ];
    } else {
      const den = 1 / (va + vb + vc);
      const v = vb * den;
      const w = vc * den;
      q = [
        a[0] + ab[0] * v + ac[0] * w,
        a[1] + ab[1] * v + ac[1] * w,
        a[2] + ab[2] * v + ac[2] * w,
      ];
    }
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Busca do triângulo mais próximo numa grade de baldes. */
class Baldes {
  private b = new Map<string, { f: [Vec3, Vec3, Vec3]; r: string }[]>();
  constructor(
    regioes: Map<string, Face[]>,
    private s: number,
  ) {
    for (const [r, faces] of regioes)
      for (const { v } of faces) {
        const lo = [0, 1, 2].map((k) =>
          Math.floor(Math.min(v[0][k], v[1][k], v[2][k]) / s),
        );
        const hi = [0, 1, 2].map((k) =>
          Math.floor(Math.max(v[0][k], v[1][k], v[2][k]) / s),
        );
        for (let i = lo[0]; i <= hi[0]; i++)
          for (let j = lo[1]; j <= hi[1]; j++)
            for (let k = lo[2]; k <= hi[2]; k++) {
              const key = `${i},${j},${k}`;
              let l = this.b.get(key);
              if (!l) this.b.set(key, (l = []));
              l.push({ f: v, r });
            }
      }
  }
  maisProxima(p: Vec3): string | null {
    const c = p.map((x) => Math.floor(x / this.s));
    let best = Infinity;
    let nome: string | null = null;
    for (let raio = 1; raio <= 3 && nome == null; raio++)
      for (let i = c[0] - raio; i <= c[0] + raio; i++)
        for (let j = c[1] - raio; j <= c[1] + raio; j++)
          for (let k = c[2] - raio; k <= c[2] + raio; k++)
            for (const t of this.b.get(`${i},${j},${k}`) ?? []) {
              const d = distTri(p, t.f);
              if (d < best) {
                best = d;
                nome = t.r;
              }
            }
    return nome;
  }
}

const dentroCaixa = (p: Vec3, k: { min: Vec3; max: Vec3 }) =>
  p[0] >= k.min[0] &&
  p[0] <= k.max[0] &&
  p[1] >= k.min[1] &&
  p[1] <= k.max[1] &&
  p[2] >= k.min[2] &&
  p[2] <= k.max[2];

/** Voxeliza o ambiente e classifica cada ligação de célula de ar com a superfície que ela cruza. */
export function dominioLbm(caso: CasoCfd, h: number): DominioLbm {
  const P = caso.P;
  const n = [0, 1, 2].map((k) =>
    Math.max(3, Math.ceil(caso.tamanho[k] / h - 1e-6)),
  ) as [number, number, number];
  const [nx, ny, nz] = n;
  const sala: Face[] = [];
  const solidos: Face[] = [];
  for (const [nome, faces] of caso.regioes)
    (ehSuperficieDoAmbiente(nome) ? sala : solidos).push(...faces);
  // Ar: dentro da superfície do ambiente (paridade do raio) e fora das peças sólidas.
  const ar = new Uint8Array(nx * ny * nz);
  const xa: number[] = [];
  const xs: number[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++) {
      const y = (j + 0.5) * h + 1.3e-5;
      const z = (k + 0.5) * h + 2.9e-5;
      cruzamentosX(sala, y, z, xa);
      cruzamentosX(solidos, y, z, xs);
      let pa = 0;
      let ps = 0;
      for (let i = 0; i < nx; i++) {
        const x = (i + 0.5) * h;
        while (pa < xa.length && xa[pa] < x) pa++;
        while (ps < xs.length && xs[ps] < x) ps++;
        if (pa % 2 === 1 && ps % 2 === 0) ar[i + nx * (j + ny * k)] = 1;
      }
    }
  const idx = new Int32Array(nx * ny * nz).fill(-1);
  const voxL: number[] = [];
  for (let v = 0; v < ar.length; v++)
    if (ar[v]) {
      idx[v] = voxL.length;
      voxL.push(v);
    }
  const N = voxL.length;
  if (N < 27)
    throw new Error(
      "O ambiente ficou sem células de ar: reduza o tamanho da célula.",
    );
  const vox = Int32Array.from(voxL);

  // Contornos: um por patch.
  const contornos: Contorno[] = caso.patches.map((patch) => {
    const t = patch.termico;
    return {
      patch,
      tipo: patch.tipo === "entrada" ? 1 : patch.tipo === "saida" ? 2 : 0,
      u: [0, 0, 0],
      T: P.tInsuflamento,
      g: t.modo === "externo" ? t.valor : 0,
      ta: t.modo === "externo" ? (t.ta === "T_solo" ? P.tSolo : P.tExterna) : 0,
      faces: 0,
    };
  });
  const porNome = new Map(caso.patches.map((p, i) => [p.nome, i]));
  let parede = porNome.get("parede_interna");
  if (parede == null) {
    contornos.push({
      patch: {
        nome: "parede",
        tipo: "parede",
        termico: { modo: "adiabatico" },
        area: 0,
        descricao: "",
        vazao: 0,
      },
      tipo: 0,
      u: [0, 0, 0],
      T: 0,
      g: 0,
      ta: 0,
      faces: 0,
    });
    parede = contornos.length - 1;
  }
  const recortes = caso.recortes.map((r) => ({
    ...r,
    re: new RegExp(`^(${r.origem})$`),
    ci: porNome.get(r.patch.nome)!,
  }));
  const baldes = new Baldes(caso.regioes, 0.4);

  const cod = new Int16Array(N * Q).fill(-1);
  /** Ligações (célula, direção) por região, para garantir faces às entradas/saídas pequenas. */
  const porRegiao = new Map<string, { c: number; i: number; p: Vec3 }[]>();
  for (let c = 0; c < N; c++) {
    const v = vox[c];
    const i0 = v % nx;
    const j0 = Math.floor(v / nx) % ny;
    const k0 = Math.floor(v / (nx * ny));
    for (let i = 1; i < Q; i++) {
      const a = i0 + CX[i];
      const b = j0 + CY[i];
      const d = k0 + CZ[i];
      if (
        a >= 0 &&
        b >= 0 &&
        d >= 0 &&
        a < nx &&
        b < ny &&
        d < nz &&
        ar[a + nx * (b + ny * d)]
      )
        continue;
      const p: Vec3 = [
        (i0 + 0.5 + CX[i] / 2) * h,
        (j0 + 0.5 + CY[i] / 2) * h,
        (k0 + 0.5 + CZ[i] / 2) * h,
      ];
      const reg = baldes.maisProxima(p) ?? "parede_interna";
      let ci = porNome.get(reg) ?? parede;
      for (const r of recortes)
        if (r.re.test(reg) && dentroCaixa(p, r.caixa)) {
          ci = r.ci;
          break;
        }
      cod[c * Q + i] = ci;
      if (i <= 6) {
        let l = porRegiao.get(reg);
        if (!l) porRegiao.set(reg, (l = []));
        l.push({ c, i, p });
      }
    }
  }
  const avisos: string[] = [];
  const contar = () => {
    for (const k of contornos) k.faces = 0;
    for (let c = 0; c < N; c++)
      for (let i = 1; i <= 6; i++) {
        const k = cod[c * Q + i];
        if (k >= 0) contornos[k].faces++;
      }
  };
  contar();
  // Entrada ou saída menor que a célula: recebe as faces mais próximas do centro do recorte.
  for (const r of recortes) {
    const k = contornos[r.ci];
    if (k.tipo === 0 || k.faces > 0) continue;
    const centro: Vec3 = [0, 1, 2].map(
      (q) => (r.caixa.min[q] + r.caixa.max[q]) / 2,
    ) as Vec3;
    const cand = [...porRegiao.entries()]
      .filter(([reg]) => r.re.test(reg))
      .flatMap(([, l]) => l);
    const quer = Math.max(1, Math.round(k.patch.area / (h * h)));
    cand.sort(
      (a, b) =>
        Math.hypot(a.p[0] - centro[0], a.p[1] - centro[1], a.p[2] - centro[2]) -
        Math.hypot(b.p[0] - centro[0], b.p[1] - centro[1], b.p[2] - centro[2]),
    );
    for (const l of cand.slice(0, quer)) {
      const atual = cod[l.c * Q + l.i];
      if (atual >= 0 && contornos[atual].tipo !== 0) continue;
      cod[l.c * Q + l.i] = r.ci;
      // Diagonais da mesma célula que cruzam a mesma superfície também viram abertura.
      for (let i = 7; i < Q; i++)
        if (
          cod[l.c * Q + i] === atual &&
          CX[i] * CX[l.i] + CY[i] * CY[l.i] + CZ[i] * CZ[l.i] > 0
        )
          cod[l.c * Q + i] = r.ci;
    }
  }
  // Faces de evaporadora (insuflamento/retorno do gabinete) menores que a célula: as ligações
  // mais próximas do centro da face, desde que cruzem o gabinete.
  contar();
  contornos.forEach((k, ci) => {
    const faces = caso.regioes.get(k.patch.nome);
    if (k.tipo === 0 || k.faces > 0 || !faces?.length) return;
    const centro: Vec3 = [0, 0, 0];
    for (const f of faces)
      for (const v of f.v)
        for (let q = 0; q < 3; q++) centro[q] += v[q] / (3 * faces.length);
    const corpo = new Set(
      [...caso.regioes.keys()].filter((r) => !ehSuperficieDoAmbiente(r)),
    );
    const cand = [...porRegiao.entries()]
      .filter(([reg]) => corpo.has(reg))
      .flatMap(([, l]) => l);
    const d = (p: Vec3) =>
      Math.hypot(p[0] - centro[0], p[1] - centro[1], p[2] - centro[2]);
    cand.sort((a, b) => d(a.p) - d(b.p));
    const quer = Math.max(1, Math.round(k.patch.area / (h * h)));
    for (const l of cand.slice(0, quer))
      if (d(l.p) < 1.5 * h) cod[l.c * Q + l.i] = ci;
  });
  contar();
  for (const k of contornos)
    if (k.tipo !== 0 && k.faces === 0)
      avisos.push(`${k.patch.nome} ficou sem faces na grade do pré-cálculo.`);
  return { n, h, idx, vox, N, contornos, cod, avisos };
}

// ---------- Solver ----------

export interface ProgressoLbm {
  passo: number;
  passos: number;
  t: number;
  tFim: number;
  vMedia: number;
  tMedia: number;
}

export class LbmCfd {
  readonly dom: DominioLbm;
  readonly dt: number;
  readonly passos: number;
  passo = 0;
  private fA: Float32Array;
  private fB: Float32Array;
  private nb: Int32Array;
  private rho: Float32Array;
  private ux: Float32Array;
  private uy: Float32Array;
  private uz: Float32Array;
  private nu: Float32Array;
  private T: Float32Array;
  private Tn: Float32Array;
  /** Vizinhos para a temperatura (6 direções): célula ≥ 0, ou −2 − contorno. */
  private tv: Int32Array;
  private uIn: Float32Array;
  private tipo: Uint8Array;
  private gT: Float32Array;
  private taT: Float32Array;
  private tau0: number;
  private off: Int32Array;
  private kB: number;
  private tRef: number;
  private fonte: number;
  private tIns: number;
  private alfa0: number;

  constructor(
    private caso: CasoCfd,
    opcoes: Partial<OpcoesLbm> = {},
  ) {
    const o = { ...OPCOES_LBM, ...opcoes };
    const P = caso.P;
    const dom = dominioLbm(caso, o.h);
    this.dom = dom;
    const { N, h, contornos, cod } = dom;
    // Velocidade de cada entrada: vazão do projeto sobre a área das faces na grade, na direção do jato.
    let vMax = 0.5;
    for (const k of contornos) {
      if (k.tipo !== 1 || !k.faces) continue;
      const nIn: Vec3 = [0, 0, 0];
      for (let c = 0; c < N; c++)
        for (let i = 1; i <= 6; i++)
          if (contornos[cod[c * Q + i]] === k) {
            nIn[0] -= CX[i];
            nIn[1] -= CY[i];
            nIn[2] -= CZ[i];
          }
      const m = Math.hypot(...nIn) || 1;
      const nU: Vec3 = [nIn[0] / m, nIn[1] / m, nIn[2] / m];
      const A = k.faces * h * h;
      const v = k.patch.velocidade;
      if (v && Math.hypot(...v) > 1e-6) {
        const vn = v[0] * nU[0] + v[1] * nU[1] + v[2] * nU[2];
        const s = k.patch.vazao / (A * Math.max(vn, 0.3 * Math.hypot(...v)));
        k.u = [v[0] * s, v[1] * s, v[2] * s];
      } else {
        const s = k.patch.vazao / A;
        k.u = [nU[0] * s, nU[1] * s, nU[2] * s];
      }
      vMax = Math.max(vMax, Math.hypot(...k.u));
    }
    this.dt = (U_REDE * h) / vMax;
    this.passos = Math.max(10, Math.round(o.tempo / this.dt));
    const dt = this.dt;
    this.tau0 = 0.5 + 3 * Math.max(NU_MIN, (NU_AR * dt) / (h * h));
    this.alfa0 = (ALFA_AR * dt) / (h * h);
    this.tRef = P.tInicial;
    this.kB = ((9.81 * dt * dt) / h) * (1 / (P.tInicial + 273.15));
    this.tIns = P.tInsuflamento;
    // Cargas internas: aquecimento uniforme do ar.
    this.fonte = (caso.carga / (RHO_CP * N * h * h * h)) * dt;

    this.uIn = new Float32Array(contornos.length * 3);
    this.tipo = new Uint8Array(contornos.length);
    this.gT = new Float32Array(contornos.length);
    this.taT = new Float32Array(contornos.length);
    contornos.forEach((k, j) => {
      for (let q = 0; q < 3; q++) this.uIn[3 * j + q] = (k.u[q] * dt) / h;
      this.tipo[j] = k.tipo;
      this.gT[j] = (k.g * dt) / (RHO_CP * h);
      this.taT[j] = k.ta;
    });

    // Vizinho de onde vem cada população (x − c_i): célula, ou −2 − contorno.
    const { n, idx, vox } = dom;
    const [nx, ny] = n;
    this.nb = new Int32Array(N * Q);
    this.tv = new Int32Array(N * 6);
    for (let c = 0; c < N; c++) {
      const v = vox[c];
      const i0 = v % nx;
      const j0 = Math.floor(v / nx) % ny;
      const k0 = Math.floor(v / (nx * ny));
      this.nb[c * Q] = c;
      for (let i = 1; i < Q; i++) {
        const o2 = OPP[i];
        const k = cod[c * Q + o2];
        this.nb[c * Q + i] =
          k >= 0
            ? -2 - k
            : idx[i0 - CX[i] + nx * (j0 - CY[i] + ny * (k0 - CZ[i]))];
      }
      for (let d = 0; d < 6; d++) {
        const i = d + 1;
        const k = cod[c * Q + i];
        this.tv[c * 6 + d] =
          k >= 0
            ? -2 - k
            : idx[i0 + CX[i] + nx * (j0 + CY[i] + ny * (k0 + CZ[i]))];
      }
    }
    this.off = Int32Array.from({ length: Q }, (_, i) => i * N);
    this.fA = new Float32Array(N * Q);
    this.fB = new Float32Array(N * Q);
    for (let c = 0; c < N; c++)
      for (let i = 0; i < Q; i++) this.fA[i * N + c] = W[i];
    this.rho = new Float32Array(N).fill(1);
    this.ux = new Float32Array(N);
    this.uy = new Float32Array(N);
    this.uz = new Float32Array(N);
    this.nu = new Float32Array(N).fill((this.tau0 - 0.5) / 3);
    this.T = new Float32Array(N).fill(P.tInicial);
    this.Tn = new Float32Array(N);
  }

  /** Avança n passos; devolve false se terminou. Lança erro se divergir. */
  avancar(nPassos: number): boolean {
    const fim = Math.min(this.passos, this.passo + nPassos);
    while (this.passo < fim) {
      this.passoLbm();
      // Temperatura a cada dois passos (passo duplo, ainda estável).
      if (this.passo % 2 === 1) this.passoTermico(2);
      this.passo++;
    }
    if (!Number.isFinite(this.ux[0]) || !Number.isFinite(this.T[0]))
      throw new Error(
        "O pré-cálculo divergiu: aumente o tamanho da célula ou reduza as vazões.",
      );
    return this.passo < this.passos;
  }

  private passoLbm() {
    const { N } = this.dom;
    const fA = this.fA;
    const fB = this.fB;
    const nb = this.nb;
    const tau0 = this.tau0;
    const smag = 18 * Math.SQRT2 * CS * CS;
    const kB = this.kB;
    const tRef = this.tRef;
    const tipo = this.tipo;
    const uIn = this.uIn;
    const rhoA = this.rho;
    const uxA = this.ux;
    const uyA = this.uy;
    const uzA = this.uz;
    const nuA = this.nu;
    const TA = this.T;
    const cx = FX;
    const cy = FY;
    const cz = FZ;
    const w = FW;
    const opp = IOPP;
    const off = this.off;
    for (let c = 0; c < N; c++) {
      const base = c * Q;
      let rho = 0;
      let jx = 0;
      let jy = 0;
      let jz = 0;
      let mxx = 0;
      let myy = 0;
      let mzz = 0;
      let mxy = 0;
      let mxz = 0;
      let myz = 0;
      for (let i = 0; i < Q; i++) {
        const s = nb[base + i];
        let v: number;
        if (s >= 0) v = fA[off[i] + s];
        else {
          const k = -2 - s;
          const t = tipo[k];
          if (t === 0) v = fA[off[opp[i]] + c];
          else {
            // Entrada: equilíbrio com a velocidade do insuflamento; saída: pressão fixa.
            const ex = t === 1 ? uIn[3 * k] : uxA[c];
            const ey = t === 1 ? uIn[3 * k + 1] : uyA[c];
            const ez = t === 1 ? uIn[3 * k + 2] : uzA[c];
            const rr = t === 1 ? rhoA[c] : 1;
            const cu = cx[i] * ex + cy[i] * ey + cz[i] * ez;
            v =
              w[i] *
              rr *
              (1 +
                3 * cu +
                4.5 * cu * cu -
                1.5 * (ex * ex + ey * ey + ez * ez));
          }
        }
        const ax = cx[i];
        const ay = cy[i];
        const az = cz[i];
        rho += v;
        jx += v * ax;
        jy += v * ay;
        jz += v * az;
        mxx += v * ax * ax;
        myy += v * ay * ay;
        mzz += v * az * az;
        mxy += v * ax * ay;
        mxz += v * ax * az;
        myz += v * ay * az;
      }
      const ir = 1 / rho;
      const ux = jx * ir;
      const uy = jy * ir;
      const uz = jz * ir;
      // Tensor de não equilíbrio: Π − ρ(I/3 + uu).
      const pxx = mxx - rho * (1 / 3 + ux * ux);
      const pyy = myy - rho * (1 / 3 + uy * uy);
      const pzz = mzz - rho * (1 / 3 + uz * uz);
      const pxy = mxy - rho * ux * uy;
      const pxz = mxz - rho * ux * uz;
      const pyz = myz - rho * uy * uz;
      const qn = Math.sqrt(
        pxx * pxx +
          pyy * pyy +
          pzz * pzz +
          2 * (pxy * pxy + pxz * pxz + pyz * pyz),
      );
      const tau = 0.5 * (tau0 + Math.sqrt(tau0 * tau0 + smag * qn * ir));
      const om45 = 4.5 * (1 - 1 / tau);
      nuA[c] = (tau - 0.5) / 3;
      // Empuxo (diferença exata no equilíbrio).
      const dz = kB * (TA[c] - tRef);
      const uz2 = uz + dz;
      const usq2 = 1.5 * (ux * ux + uy * uy + uz2 * uz2);
      const tr = (pxx + pyy + pzz) / 3;
      for (let i = 0; i < Q; i++) {
        const ax = cx[i];
        const ay = cy[i];
        const az = cz[i];
        const cu2 = ax * ux + ay * uy + az * uz2;
        const qp =
          ax * ax * pxx +
          ay * ay * pyy +
          az * az * pzz -
          tr +
          2 * (ax * ay * pxy + ax * az * pxz + ay * az * pyz);
        fB[off[i] + c] =
          w[i] * (rho * (1 + 3 * cu2 + 4.5 * cu2 * cu2 - usq2) + om45 * qp);
      }
      rhoA[c] = rho;
      uxA[c] = ux;
      uyA[c] = uy;
      uzA[c] = uz + dz / 2;
    }
    this.fA = fB;
    this.fB = fA;
  }

  private passoTermico(m = 1) {
    const { N } = this.dom;
    const T = this.T;
    const Tn = this.Tn;
    const tv = this.tv;
    const U = [this.ux, this.uy, this.uz];
    const alfa0 = this.alfa0;
    for (let c = 0; c < N; c++) {
      const t = T[c];
      let d = this.fonte;
      const ac = this.nu[c] / PR_T + alfa0;
      for (let q = 0; q < 6; q++) {
        const s = tv[c * 6 + q];
        const eix = q >> 1;
        const sg = q & 1 ? -1 : 1;
        if (s >= 0) {
          // Fluxo pela face (velocidade média) com upwind, e difusão turbulenta.
          const fo = 0.5 * (U[eix][c] + U[eix][s]) * sg;
          if (fo < 0) d += -fo * (T[s] - t);
          d += 0.5 * (ac + this.nu[s] / PR_T + alfa0) * (T[s] - t);
        } else {
          const k = -2 - s;
          const tp = this.tipo[k];
          if (tp === 1) {
            const fo = this.uIn[3 * k + eix] * sg;
            if (fo < 0) d += -fo * (this.tIns - t);
          } else if (tp === 0) d += this.gT[k] * (this.taT[k] - t);
        }
      }
      Tn[c] = t + m * d;
    }
    this.T = Tn;
    this.Tn = T;
  }

  progresso(): ProgressoLbm {
    const { N, h } = this.dom;
    let sv = 0;
    let st = 0;
    for (let c = 0; c < N; c++) {
      sv += Math.hypot(this.ux[c], this.uy[c], this.uz[c]);
      st += this.T[c];
    }
    return {
      passo: this.passo,
      passos: this.passos,
      t: this.passo * this.dt,
      tFim: this.passos * this.dt,
      vMedia: ((sv / N) * h) / this.dt,
      tMedia: st / N,
    };
  }

  /** Campo no formato do resultado do OpenFOAM (mesmos cortes e indicadores). */
  campo(): CampoCfd {
    const { n, h, idx, N } = this.dom;
    const tot = n[0] * n[1] * n[2];
    const k = h / this.dt;
    const vel = new Float32Array(tot).fill(NaN);
    const ux = new Float32Array(tot).fill(NaN);
    const uy = new Float32Array(tot).fill(NaN);
    const uz = new Float32Array(tot).fill(NaN);
    const temp = new Float32Array(tot).fill(NaN);
    for (let v = 0; v < tot; v++) {
      const c = idx[v];
      if (c < 0) continue;
      ux[v] = this.ux[c] * k;
      uy[v] = this.uy[c] * k;
      uz[v] = this.uz[c] * k;
      vel[v] = Math.hypot(ux[v], uy[v], uz[v]);
      temp[v] = this.T[c];
    }
    const P = this.caso.P;
    const meta: MetaCaso = {
      versao: 1,
      ambiente: this.caso.ambiente,
      rotulo: this.caso.rotulo,
      storey: this.caso.storey,
      origem: this.caso.origem,
      tamanho: this.caso.tamanho,
      tamanhoCelula: h,
      tInsuflamento: P.tInsuflamento,
      tExterna: P.tExterna,
    };
    return {
      meta,
      iteracao: Math.round(this.passo * this.dt),
      fonte: "lbm",
      h,
      n: [...n],
      o: [h / 2, h / 2, h / 2],
      vel,
      ux,
      uy,
      uz,
      temp,
      nCelulas: N,
    };
  }
}
