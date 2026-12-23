// Resultado do caso OpenFOAM no app: lê os campos da última iteração (U, T e os centros e volumes
// das células, gravados pelo Allrun), passa para uma grade regular e tira dela os cortes
// (velocidade ou temperatura), as setas da direção do ar e os indicadores da zona ocupada.
import type { Vec3 } from "../types";

/** Dados do ambiente gravados no caso (smarteasybim.json): levam o resultado de volta ao projeto. */
export interface MetaCaso {
  versao: 1;
  ambiente: string;
  rotulo: string;
  storey: string | null;
  /** Canto do caso nas coordenadas de planta do projeto (x, y) e cota do piso. */
  origem: Vec3;
  tamanho: Vec3;
  tamanhoCelula: number;
  tInsuflamento: number;
  tExterna: number;
}

/** Campo numa grade regular, nas coordenadas do caso (origem no canto do ambiente, no piso). */
export interface CampoCfd {
  meta: MetaCaso;
  iteracao: number;
  h: number;
  n: [number, number, number];
  /** Canto da grade (coordenadas do caso). */
  o: Vec3;
  /** |U|, componentes de U e T (°C) por voxel; NaN fora do ar. */
  vel: Float32Array;
  ux: Float32Array;
  uy: Float32Array;
  uz: Float32Array;
  temp: Float32Array;
  nCelulas: number;
  /** Pré-cálculo LBM do app (iteracao = segundos de ar simulados). */
  fonte?: "openfoam" | "lbm";
}

/** Lê o internalField de um campo OpenFOAM em ASCII (uniforme ou lista). */
export function lerCampoOpenFOAM(
  txt: string,
  nEsperado?: number,
): { vetor: boolean; dados: Float64Array } {
  const i = txt.indexOf("internalField");
  if (i < 0) throw new Error("Campo sem internalField.");
  const resto = txt.slice(i + "internalField".length, i + 200);
  if (/^\s*uniform/.test(resto)) {
    const v = txt
      .slice(i + "internalField".length, txt.indexOf(";", i))
      .replace("uniform", "")
      .trim();
    const vetor = v.startsWith("(");
    const nums = v.replace(/[()]/g, " ").trim().split(/\s+/).map(Number);
    const n = nEsperado ?? 1;
    const dados = new Float64Array(n * nums.length);
    for (let k = 0; k < n; k++) dados.set(nums, k * nums.length);
    return { vetor, dados };
  }
  const vetor = /^\s*nonuniform\s+List<vector>/.test(resto);
  // Depois de "nonuniform List<...>": o número de itens e a lista entre parênteses.
  const m = /nonuniform\s+List<\w+>\s*(\d+)\s*\(/.exec(txt.slice(i));
  if (!m)
    throw new Error(
      "Formato do campo não reconhecido (use writeFormat ascii).",
    );
  const n = Number(m[1]);
  const ini = i + m.index + m[0].length;
  const dados = new Float64Array(n * (vetor ? 3 : 1));
  let k = 0;
  let p = ini;
  const L = txt.length;
  // Leitura manual (rápida) dos números, ignorando os parênteses dos vetores.
  while (k < dados.length && p < L) {
    let c = txt.charCodeAt(p);
    if (c === 40 || c === 32 || c === 10 || c === 13 || c === 9 || c === 41) {
      p++;
      continue;
    }
    const s = p;
    while (p < L) {
      c = txt.charCodeAt(p);
      if (c === 32 || c === 10 || c === 13 || c === 9 || c === 41 || c === 40)
        break;
      p++;
    }
    dados[k++] = Number(txt.slice(s, p));
  }
  if (k !== dados.length) throw new Error("Campo incompleto.");
  return { vetor, dados };
}

/**
 * Grade regular a partir das células (centros C, volumes V): cada célula preenche os voxels do
 * cubo dela (lado ∛V), as menores por último (prevalecem). Passo da grade: metade da célula base.
 */
export function montarCampo(
  meta: MetaCaso,
  iteracao: number,
  C: Float64Array,
  V: Float64Array,
  U: Float64Array,
  T: Float64Array,
): CampoCfd {
  const nc = V.length;
  const h = Math.max(0.03, meta.tamanhoCelula / 2);
  const o: Vec3 = [-h, -h, -h];
  const n: [number, number, number] = [0, 1, 2].map(
    (k) => Math.ceil((meta.tamanho[k] + 2 * h) / h) + 1,
  ) as [number, number, number];
  const tot = n[0] * n[1] * n[2];
  const idx = new Int32Array(tot).fill(-1);
  const ordem = Array.from({ length: nc }, (_, i) => i).sort(
    (a, b) => V[b] - V[a],
  );
  for (const c of ordem) {
    const s = Math.cbrt(V[c]) / 2;
    const lo = [0, 1, 2].map((k) =>
      Math.max(0, Math.round((C[3 * c + k] - s - o[k]) / h)),
    );
    const hi = [0, 1, 2].map((k) =>
      Math.min(n[k] - 1, Math.round((C[3 * c + k] + s - o[k]) / h) - 1),
    );
    for (let k = 0; k < 3; k++)
      if (hi[k] < lo[k])
        hi[k] = lo[k] = Math.min(
          n[k] - 1,
          Math.max(0, Math.floor((C[3 * c + k] - o[k]) / h)),
        );
    for (let z = lo[2]; z <= hi[2]; z++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let x = lo[0]; x <= hi[0]; x++) idx[x + n[0] * (y + n[1] * z)] = c;
  }
  const vel = new Float32Array(tot);
  const ux = new Float32Array(tot);
  const uy = new Float32Array(tot);
  const uz = new Float32Array(tot);
  const temp = new Float32Array(tot);
  for (let v = 0; v < tot; v++) {
    const c = idx[v];
    if (c < 0) {
      vel[v] = ux[v] = uy[v] = uz[v] = temp[v] = NaN;
      continue;
    }
    ux[v] = U[3 * c];
    uy[v] = U[3 * c + 1];
    uz[v] = U[3 * c + 2];
    vel[v] = Math.hypot(ux[v], uy[v], uz[v]);
    temp[v] = T[c] - 273.15;
  }
  return { meta, iteracao, h, n, o, vel, ux, uy, uz, temp, nCelulas: nc };
}

export type Grandeza = "vel" | "temp";
export type EixoCorte = "z" | "x" | "y";

/** Corte: células (retângulos no plano, coordenadas do caso) com o valor da grandeza. */
export interface CorteCfd {
  eixo: EixoCorte;
  pos: number;
  /** Cantos de cada célula (4 pontos) e o valor. */
  celulas: { p: [Vec3, Vec3, Vec3, Vec3]; v: number }[];
  setas: { a: Vec3; b: Vec3; v: number }[];
}

export function corte(
  c: CampoCfd,
  eixo: EixoCorte,
  pos: number,
  g: Grandeza,
  passoSeta = 0.4,
): CorteCfd {
  const k = eixo === "x" ? 0 : eixo === "y" ? 1 : 2;
  const [a, b] = eixo === "x" ? [1, 2] : eixo === "y" ? [0, 2] : [0, 1];
  const i = Math.min(c.n[k] - 1, Math.max(0, Math.round((pos - c.o[k]) / c.h)));
  const cel: CorteCfd["celulas"] = [];
  const setas: CorteCfd["setas"] = [];
  const campo = g === "vel" ? c.vel : c.temp;
  const at = (ia: number, ib: number) => {
    const ijk = [0, 0, 0];
    ijk[k] = i;
    ijk[a] = ia;
    ijk[b] = ib;
    return ijk[0] + c.n[0] * (ijk[1] + c.n[1] * ijk[2]);
  };
  const ponto = (va: number, vb: number): Vec3 => {
    const p: Vec3 = [0, 0, 0];
    p[k] = c.o[k] + i * c.h;
    p[a] = va;
    p[b] = vb;
    return p;
  };
  for (let ib = 0; ib < c.n[b]; ib++)
    for (let ia = 0; ia < c.n[a]; ia++) {
      const v = campo[at(ia, ib)];
      if (!Number.isFinite(v)) continue;
      const xa = c.o[a] + ia * c.h - c.h / 2;
      const xb = c.o[b] + ib * c.h - c.h / 2;
      cel.push({
        p: [
          ponto(xa, xb),
          ponto(xa + c.h, xb),
          ponto(xa + c.h, xb + c.h),
          ponto(xa, xb + c.h),
        ],
        v,
      });
    }
  // Setas da direção do ar (componentes no plano do corte), numa malha mais aberta.
  const salto = Math.max(1, Math.round(passoSeta / c.h));
  const comp = [c.ux, c.uy, c.uz];
  for (let ib = Math.floor(salto / 2); ib < c.n[b]; ib += salto)
    for (let ia = Math.floor(salto / 2); ia < c.n[a]; ia += salto) {
      const v = at(ia, ib);
      if (!Number.isFinite(c.vel[v])) continue;
      const da = comp[a][v];
      const db = comp[b][v];
      const m = Math.hypot(da, db);
      if (m < 0.02) continue;
      // Comprimento proporcional à velocidade, até 90% do passo das setas.
      const L = Math.min(1, m / 0.5) * passoSeta * 0.9;
      const p0 = ponto(c.o[a] + ia * c.h, c.o[b] + ib * c.h);
      const p1 = ponto(
        c.o[a] + ia * c.h + (da / m) * L,
        c.o[b] + ib * c.h + (db / m) * L,
      );
      setas.push({ a: p0, b: p1, v: c.vel[v] });
    }
  return { eixo, pos: c.o[k] + i * c.h, celulas: cel, setas };
}

/** Indicadores da zona ocupada (0,1–1,8 m do piso, a 0,5 m das paredes não é recortado). */
export interface IndicadoresCfd {
  tMedia: number;
  tMin: number;
  tMax: number;
  vMedia: number;
  vMax: number;
  /** Fração da zona ocupada com velocidade acima de 0,25 m/s (risco de corrente de ar). */
  acima025: number;
  /** Diferença de temperatura entre 1,1 m (cabeça sentada) e 0,1 m (tornozelo). */
  estratificacao: number;
}

export function indicadores(c: CampoCfd): IndicadoresCfd {
  let n = 0;
  let st = 0;
  let sv = 0;
  let acima = 0;
  let tMin = Infinity;
  let tMax = -Infinity;
  let vMax = 0;
  const camada = (z: number) => {
    const iz = Math.round((z - c.o[2]) / c.h);
    let s = 0;
    let m = 0;
    for (let y = 0; y < c.n[1]; y++)
      for (let x = 0; x < c.n[0]; x++) {
        const t = c.temp[x + c.n[0] * (y + c.n[1] * iz)];
        if (Number.isFinite(t)) {
          s += t;
          m++;
        }
      }
    return m ? s / m : NaN;
  };
  for (let z = 0; z < c.n[2]; z++) {
    const zc = c.o[2] + z * c.h;
    if (zc < 0.1 || zc > 1.8) continue;
    for (let y = 0; y < c.n[1]; y++)
      for (let x = 0; x < c.n[0]; x++) {
        const v = x + c.n[0] * (y + c.n[1] * z);
        const t = c.temp[v];
        if (!Number.isFinite(t)) continue;
        n++;
        st += t;
        sv += c.vel[v];
        if (c.vel[v] > 0.25) acima++;
        tMin = Math.min(tMin, t);
        tMax = Math.max(tMax, t);
        vMax = Math.max(vMax, c.vel[v]);
      }
  }
  return {
    tMedia: n ? st / n : NaN,
    tMin,
    tMax,
    vMedia: n ? sv / n : NaN,
    vMax,
    acima025: n ? acima / n : NaN,
    estratificacao: camada(1.1) - camada(0.1),
  };
}

/** Faixa da escala de cores: velocidade de 0 a 1 m/s (ou o máximo, se menor); temperatura min–max. */
export function faixa(c: CampoCfd, g: Grandeza): [number, number] {
  const arr = g === "vel" ? c.vel : c.temp;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of arr)
    if (Number.isFinite(v)) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  if (g === "vel") return [0, Math.max(0.2, Math.min(1, hi))];
  if (hi - lo < 1) return [lo - 0.5, lo + 0.5];
  return [Math.floor(lo), Math.ceil(hi)];
}

/** Escala de cores azul → ciano → verde → amarelo → vermelho (t em 0–1). */
export function corEscala(t: number): [number, number, number] {
  const s = Math.max(0, Math.min(1, t));
  const paradas: [number, number, number, number][] = [
    [0, 0.13, 0.3, 0.75],
    [0.25, 0.1, 0.65, 0.9],
    [0.5, 0.2, 0.75, 0.35],
    [0.75, 0.98, 0.8, 0.15],
    [1, 0.85, 0.15, 0.12],
  ];
  for (let i = 1; i < paradas.length; i++) {
    const [t1, r1, g1, b1] = paradas[i];
    const [t0, r0, g0, b0] = paradas[i - 1];
    if (s <= t1) {
      const f = (s - t0) / (t1 - t0);
      return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f];
    }
  }
  return [0.85, 0.15, 0.12];
}
export const corHex = (rgb: [number, number, number]) =>
  `#${rgb
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** Arquivos que o app precisa da pasta do caso: o smarteasybim.json e os campos da última iteração. */
export function escolherArquivos(caminhos: string[]): {
  meta: string;
  tempo: string;
  arquivos: Record<"C" | "V" | "U" | "T", string>;
} | null {
  const norm = caminhos.map((c) => c.replace(/\\/g, "/"));
  const meta = norm.find(
    (c) => c.endsWith("/smarteasybim.json") || c === "smarteasybim.json",
  );
  if (!meta) return null;
  const base = meta.slice(0, meta.length - "smarteasybim.json".length);
  const tempos = new Map<string, Set<string>>();
  for (const c of norm) {
    if (!c.startsWith(base)) continue;
    const rel = c.slice(base.length).split("/");
    if (rel.length !== 2 || !/^\d+(\.\d+)?$/.test(rel[0]) || rel[0] === "0")
      continue;
    if (!tempos.has(rel[0])) tempos.set(rel[0], new Set());
    tempos.get(rel[0])!.add(rel[1]);
  }
  const ok = [...tempos.entries()]
    .filter(([, f]) => ["C", "V", "U", "T"].every((x) => f.has(x)))
    .sort((a, b) => Number(b[0]) - Number(a[0]));
  if (!ok.length) return null;
  const t = ok[0][0];
  const arquivos = Object.fromEntries(
    (["C", "V", "U", "T"] as const).map((x) => [x, `${base}${t}/${x}`]),
  ) as Record<"C" | "V" | "U" | "T", string>;
  return { meta, tempo: t, arquivos };
}

/** Monta o campo a partir dos textos dos arquivos. */
export function campoDosArquivos(
  meta: string,
  tempo: string,
  txt: Record<"C" | "V" | "U" | "T", string>,
): CampoCfd {
  const m = JSON.parse(meta) as MetaCaso;
  if (m.versao !== 1) throw new Error("smarteasybim.json de outra versão.");
  const V = lerCampoOpenFOAM(txt.V).dados;
  const n = V.length;
  const C = lerCampoOpenFOAM(txt.C, n).dados;
  const U = lerCampoOpenFOAM(txt.U, n).dados;
  const T = lerCampoOpenFOAM(txt.T, n).dados;
  if (C.length !== 3 * n || U.length !== 3 * n || T.length !== n)
    throw new Error("Campos com números de células diferentes.");
  return montarCampo(m, Number(tempo), C, V, U, T);
}

/**
 * Volume para o 3D (textura RG de 8 bits, x mais rápido): R = valor normalizado na faixa,
 * G = 255 no ar e 0 fora dele.
 */
export function volumeNormalizado(
  c: CampoCfd,
  g: Grandeza,
  lim: [number, number],
): Uint8Array {
  const arr = g === "vel" ? c.vel : c.temp;
  const out = new Uint8Array(arr.length * 2);
  const k = 255 / Math.max(1e-9, lim[1] - lim[0]);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (!Number.isFinite(v)) continue;
    out[2 * i] = Math.max(0, Math.min(255, Math.round((v - lim[0]) * k)));
    out[2 * i + 1] = 255;
  }
  return out;
}
