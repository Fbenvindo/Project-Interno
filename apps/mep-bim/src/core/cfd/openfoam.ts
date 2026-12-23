// Caso OpenFOAM (linha openfoam.com, testado no v2412) para o escoamento de ar e a temperatura num
// ambiente: o volume de ar vem do IfcSpace (contorno extrudado), as paredes são separadas em
// internas (outro ambiente do outro lado) e externas por orientação, janelas e portas do IFC são
// recortadas das paredes, os difusores, grelhas, exaustores e evaporadoras da locação entram com as
// vazões do projeto e os obstáculos do modelo (pilares, vigas, mobiliário) viram paredes dentro do
// ar. Malha blockMesh + snappyHexMesh, recortes com topoSet + createPatch, buoyantSimpleFoam (regime
// permanente, empuxo, k-ε) e as cargas internas como fonte de calor no ar.
import { ShapeUtils, Vector2 } from "three";
import { HVAC_BY_ID, hvacSize } from "../hvac";
import { COMPONENT_BY_ID } from "../library";
import type { CoordinateSystem } from "../math";
import type { P2 } from "../plan/section";
import type { PlacedPoint } from "../points";
import {
  centroid,
  distanceToEdges,
  pointInPolygon,
  spaceLabel,
  type Space,
} from "../spaces";
import type { ElementInfo, Vec3 } from "../types";
import { janelasDoAmbiente, type Caixa } from "../luz/radiosidade";

export const PARAMETROS_CFD = {
  tamanhoCelula: 0.15, // m
  tExterna: 35, // °C
  tSolo: 25,
  tInicial: 24,
  tInsuflamento: 14,
  /** Renovações por hora: vazão dos terminais sem vazão informada (IFC). */
  trocasHora: 6,
  uParede: 2.5, // W/m²K, quando o IFC não informa
  uJanela: 5.7,
  uCobertura: 2.0,
  uPorta: 3.0,
  uPiso: 1.5,
  /** Cargas internas (calor sensível no ar). */
  pessoas: 0,
  wPessoa: 70,
  equipamentos: 0, // W
  iluminacao: 0, // W
  iteracoes: 3000,
};
export type ParametrosCfd = typeof PARAMETROS_CFD;

/** Vazão das evaporadoras sem vazão informada: m³/h por kW de capacidade (Daikin, ventilador alto). */
const M3H_POR_KW = 180;
const KELVIN = 273.15;
const BTU_KW = 0.00029307107;

export type TipoTerminal =
  | "difusor" // difusor de teto 4 vias
  | "retorno" // grelha de retorno
  | "exaustao" // exaustor de parede
  | "cassete" // evaporadora cassete (4, 2 ou 1 via) ou teto aparente 4 vias
  | "hiwall" // evaporadora de parede
  | "pisoTeto" // evaporadora piso-teto / teto aparente
  | "fora"; // não modelado (dutada: o ar sai pelos difusores; piso)

/** Terminal de ar ou evaporadora (coordenadas de planta do projeto, z = cota). */
export interface TerminalAr {
  id: number;
  tag: string;
  rotulo: string;
  tipo: TipoTerminal;
  vias: 1 | 2 | 4;
  /** Centro da caixa. */
  c: Vec3;
  /** Eixo local X (largura) e frente (profundidade), unitários na planta. */
  ex: P2;
  fr: P2;
  /** Largura (ao longo de ex), profundidade (ao longo de fr) e altura (m). */
  tam: Vec3;
  /** m³/h; null = pelas renovações de ar. */
  vazao: number | null;
}

/** Ambiente e o que há em volta dele, nas coordenadas de planta do projeto. */
export interface EntradaCfd {
  space: Space;
  /** Cota do piso e altura do volume de ar (m). */
  piso: number;
  alto: number;
  /** Outros ambientes do mesmo pavimento (paredes internas). */
  vizinhos: Space[];
  janelas: Caixa[];
  portas: Caixa[];
  obstaculos: Caixa[];
  terminais: TerminalAr[];
  teto: "interno" | "cobertura";
  pisoTipo: "interno" | "solo";
  /** Norte verdadeiro: graus, anti-horário a partir de +Y do projeto (null = +Y). */
  norteDeg: number | null;
}

type Termico =
  | { modo: "adiabatico" }
  | { modo: "insuflamento" }
  | {
      modo: "externo";
      ta: "T_externa" | "T_solo";
      valor: number;
      origem: string;
    };

export interface PatchCfd {
  nome: string;
  tipo: "parede" | "entrada" | "saida";
  termico: Termico;
  area: number;
  descricao: string;
  /** m³/s (entradas). */
  vazao: number;
  /** Velocidade imposta (entradas com direção), m/s, coordenadas do caso. */
  velocidade?: Vec3;
  porta?: boolean;
  externa?: boolean;
}

export interface Face {
  v: [Vec3, Vec3, Vec3];
}
export interface CaixaOF {
  min: Vec3;
  max: Vec3;
}
export interface Recorte {
  patch: PatchCfd;
  caixa: CaixaOF;
  origem: string;
}

export type CasoCfd = Caso;
interface Caso {
  rotulo: string;
  ambiente: string;
  storey: string | null;
  P: ParametrosCfd;
  volume: number;
  area: number;
  tamanho: Vec3;
  origem: Vec3;
  norteDeg: number | null;
  locationInMesh: Vec3;
  patches: PatchCfd[];
  regioes: Map<string, Face[]>;
  recortes: Recorte[];
  refino: { nome: string; caixa: CaixaOF; nivel: number }[];
  vazaoEntrada: number;
  carga: number;
  avisos: string[];
  terminais: {
    tag: string;
    rotulo: string;
    tipo: TipoTerminal;
    vazao: number;
  }[];
}

export interface ResumoCaso {
  ambiente: string;
  volume_m3: number;
  area_m2: number;
  celulas_estimadas: number;
  vazao_insuflamento_m3h: number;
  carga_w: number;
  patches: {
    nome: string;
    tipo: PatchCfd["tipo"];
    area_m2: number;
    termico: Termico;
    descricao: string;
  }[];
  terminais: Caso["terminais"];
  obstaculos: number;
  avisos: string[];
}

// ---------------------------------------------------------------- terminais

const num = (v: unknown) => {
  const n =
    typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

function tipoDoComponente(
  id: string,
  ifcType: string,
  predef: string | null,
  label: string,
): { tipo: TipoTerminal; vias: 1 | 2 | 4 } | null {
  const f = HVAC_BY_ID[id];
  if (f) {
    switch (f.kind) {
      case "cassete4":
      case "teto4":
        return { tipo: "cassete", vias: 4 };
      case "cassete2":
        return { tipo: "cassete", vias: 2 };
      case "cassete1":
        return { tipo: "cassete", vias: 1 };
      case "hiwall":
        return { tipo: "hiwall", vias: 1 };
      case "teto":
        return { tipo: "pisoTeto", vias: 1 };
      case "dutado":
      case "piso":
        return { tipo: "fora", vias: 1 };
      default:
        return null;
    }
  }
  const txt = `${label} ${predef ?? ""}`.toLowerCase();
  if (ifcType === "IFCFAN" && /exaust/.test(txt))
    return { tipo: "exaustao", vias: 1 };
  if (ifcType !== "IFCAIRTERMINAL") return null;
  if (/grille|grelha|retorno|return|exaust|extra/.test(txt))
    return { tipo: "retorno", vias: 1 };
  return { tipo: "difusor", vias: 4 };
}

/** Difusores, grelhas, exaustores e evaporadoras lançados no app. */
export function terminaisDaLocacao(
  points: PlacedPoint[],
  cs: CoordinateSystem,
): TerminalAr[] {
  const out: TerminalAr[] = [];
  for (const p of points) {
    const def = COMPONENT_BY_ID[p.componentId];
    if (!def) continue;
    const t = tipoDoComponente(
      def.id,
      def.ifcType,
      def.predefinedType ?? null,
      def.label,
    );
    if (!t) continue;
    const s = hvacSize(def.id, p.params) ?? def.size;
    const q = cs.worldToIfc(p.position);
    const dir = (dx: number, dz: number): P2 => {
      const w = cs.worldToIfc([
        p.position[0] + dx,
        p.position[1],
        p.position[2] + dz,
      ]);
      const x = w[0] - q[0];
      const y = w[1] - q[1];
      const n = Math.hypot(x, y) || 1;
      return [x / n, y / n];
    };
    // Eixos locais da locação na cena: X = (cos r, 0, −sen r); frente = (sen r, 0, cos r).
    const ex = dir(Math.cos(p.rotation), -Math.sin(p.rotation));
    const fr = dir(Math.sin(p.rotation), Math.cos(p.rotation));
    let vazao = num(p.params["Vazão"]);
    if ((vazao == null || vazao <= 0) && HVAC_BY_ID[def.id]) {
      const btu = num(p.params["Capacidade"]);
      vazao = btu && btu > 0 ? btu * BTU_KW * M3H_POR_KW : null;
    }
    out.push({
      id: p.id,
      tag: p.tag,
      rotulo: def.label,
      ...t,
      c: [q[0], q[1], q[2]],
      ex,
      fr,
      tam: [s[0] / 1000, s[1] / 1000, s[2] / 1000],
      vazao: vazao != null && vazao > 0 ? vazao : null,
    });
  }
  return out;
}

/** Difusores e grelhas que vieram no IFC (sem vazão: usam as renovações de ar). */
export function terminaisDoIfc(
  elements: ElementInfo[],
  cs: CoordinateSystem,
): TerminalAr[] {
  const out: TerminalAr[] = [];
  for (const e of elements) {
    if (!e.bbox || e.origin === "locacao" || e.ifcType !== "IFCAIRTERMINAL")
      continue;
    const t = tipoDoComponente(
      "",
      e.ifcType,
      e.predefinedType,
      `${e.name} ${e.objectType ?? ""} ${e.typeObjectName ?? ""}`,
    );
    if (!t) continue;
    const lo: Vec3 = [Infinity, Infinity, Infinity];
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const x of [e.bbox.min[0], e.bbox.max[0]])
      for (const y of [e.bbox.min[1], e.bbox.max[1]])
        for (const z of [e.bbox.min[2], e.bbox.max[2]]) {
          const q = cs.worldToIfc([x, y, z]);
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], q[k]);
            hi[k] = Math.max(hi[k], q[k]);
          }
        }
    out.push({
      id: e.expressID,
      tag: e.name,
      rotulo: e.typeObjectName || e.objectType || e.name || "Terminal de ar",
      ...t,
      c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
      ex: [1, 0],
      fr: [0, 1],
      tam: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
      vazao: null,
    });
  }
  return out;
}

/** Caixas (planta do projeto) das portas do IFC. */
export function portasDoModelo(
  elements: ElementInfo[],
  cs: CoordinateSystem,
): Caixa[] {
  const out: Caixa[] = [];
  for (const e of elements) {
    if (!e.bbox || !/^IFCDOOR/.test(e.ifcType)) continue;
    const lo: Vec3 = [Infinity, Infinity, Infinity];
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const x of [e.bbox.min[0], e.bbox.max[0]])
      for (const y of [e.bbox.min[1], e.bbox.max[1]])
        for (const z of [e.bbox.min[2], e.bbox.max[2]]) {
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

/** Terminais sobre o ambiente (centro dentro do contorno, na faixa de altura do volume). */
export function terminaisDoAmbiente(
  space: Space,
  piso: number,
  alto: number,
  todos: TerminalAr[],
): TerminalAr[] {
  return todos.filter(
    (t) =>
      pointInPolygon([t.c[0], t.c[1]], space.polygon) &&
      t.c[2] > piso - 0.2 &&
      t.c[2] < piso + alto + 1.5,
  );
}

// ---------------------------------------------------------------- geometria

function antiHorario(poly: P2[]): P2[] {
  return areaComSinal(poly) < 0 ? [...poly].reverse() : poly;
}
function areaComSinal(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

const SETORES = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
/** Setor (8 rumos) da normal para fora, pelo norte verdadeiro. */
export function setorDaNormal(n: P2, norteDeg: number | null): string {
  const t = ((norteDeg ?? 0) * Math.PI) / 180;
  const N: P2 = [-Math.sin(t), Math.cos(t)];
  const E: P2 = [N[1], -N[0]];
  const az =
    ((Math.atan2(n[0] * E[0] + n[1] * E[1], n[0] * N[0] + n[1] * N[1]) * 180) /
      Math.PI +
      360) %
    360;
  return SETORES[Math.round(az / 45) % 8];
}

/**
 * Trechos da aresta a→b com outro ambiente do outro lado (parede interna), em [0, L]: arestas dos
 * vizinhos paralelas, em sentido contrário, a até `esp` m (espessura da parede).
 */
export function trechosInternos(
  a: P2,
  b: P2,
  vizinhos: Space[],
  esp = 0.45,
): [number, number][] {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 1e-6) return [];
  const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const n: P2 = [u[1], -u[0]]; // para fora (contorno anti-horário)
  const iv: [number, number][] = [];
  for (const s of vizinhos) {
    const p = s.polygon;
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      const d = p[(i + 1) % p.length];
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]);
      if (l < 1e-6) continue;
      const v: P2 = [(d[0] - c[0]) / l, (d[1] - c[1]) / l];
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 0.05) continue;
      // Distância (para fora) das duas pontas do vizinho até a linha da aresta.
      const dc = (c[0] - a[0]) * n[0] + (c[1] - a[1]) * n[1];
      const dd = (d[0] - a[0]) * n[0] + (d[1] - a[1]) * n[1];
      if (dc < -0.05 || dd < -0.05 || dc > esp || dd > esp) continue;
      const s0 = (c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1];
      const s1 = (d[0] - a[0]) * u[0] + (d[1] - a[1]) * u[1];
      const lo = Math.max(0, Math.min(s0, s1));
      const hi = Math.min(L, Math.max(s0, s1));
      if (hi - lo > 0.05) iv.push([lo, hi]);
    }
  }
  iv.sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const x of iv) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1] + 0.05) last[1] = Math.max(last[1], x[1]);
    else out.push([...x]);
  }
  return out;
}

/** Retângulo p0 + s·u + t·w (s ∈ [0, S], t ∈ [0, T]) em triângulos de lado ≤ maxA. */
function retangulo(
  p0: Vec3,
  u: Vec3,
  S: number,
  w: Vec3,
  T: number,
  maxA: number,
  out: Face[],
) {
  const ns = Math.max(1, Math.ceil(S / maxA));
  const nt = Math.max(1, Math.ceil(T / maxA));
  const P = (i: number, j: number): Vec3 => [
    p0[0] + (u[0] * S * i) / ns + (w[0] * T * j) / nt,
    p0[1] + (u[1] * S * i) / ns + (w[1] * T * j) / nt,
    p0[2] + (u[2] * S * i) / ns + (w[2] * T * j) / nt,
  ];
  for (let i = 0; i < ns; i++)
    for (let j = 0; j < nt; j++) {
      out.push({ v: [P(i, j), P(i + 1, j), P(i + 1, j + 1)] });
      out.push({ v: [P(i, j), P(i + 1, j + 1), P(i, j + 1)] });
    }
}

const meio = (a: Vec3, b: Vec3): Vec3 => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
  (a[2] + b[2]) / 2,
];
const dist = (a: Vec3, b: Vec3) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function subdividir(v: [Vec3, Vec3, Vec3], maxA: number, out: Face[]) {
  const [a, b, c] = v;
  if (Math.max(dist(a, b), dist(b, c), dist(c, a)) <= maxA) {
    out.push({ v });
    return;
  }
  const ab = meio(a, b);
  const bc = meio(b, c);
  const ca = meio(c, a);
  subdividir([a, ab, ca], maxA, out);
  subdividir([ab, b, bc], maxA, out);
  subdividir([ca, bc, c], maxA, out);
  subdividir([ab, bc, ca], maxA, out);
}

/** Caixa orientada (centro, eixos unitários e meias medidas) como 6 faces, cada uma numa região. */
function caixaOrientada(
  c: Vec3,
  ex: Vec3,
  ey: Vec3,
  ez: Vec3,
  h: Vec3,
  maxA: number,
  regiao: (face: "x+" | "x-" | "y+" | "y-" | "z+" | "z-") => Face[],
) {
  const canto = (sx: number, sy: number, sz: number): Vec3 => [
    c[0] + ex[0] * h[0] * sx + ey[0] * h[1] * sy + ez[0] * h[2] * sz,
    c[1] + ex[1] * h[0] * sx + ey[1] * h[1] * sy + ez[1] * h[2] * sz,
    c[2] + ex[2] * h[0] * sx + ey[2] * h[1] * sy + ez[2] * h[2] * sz,
  ];
  retangulo(canto(-1, -1, -1), ey, 2 * h[1], ez, 2 * h[2], maxA, regiao("x-"));
  retangulo(canto(1, -1, -1), ez, 2 * h[2], ey, 2 * h[1], maxA, regiao("x+"));
  retangulo(canto(-1, -1, -1), ez, 2 * h[2], ex, 2 * h[0], maxA, regiao("y-"));
  retangulo(canto(-1, 1, -1), ex, 2 * h[0], ez, 2 * h[2], maxA, regiao("y+"));
  retangulo(canto(-1, -1, -1), ex, 2 * h[0], ey, 2 * h[1], maxA, regiao("z-"));
  retangulo(canto(-1, -1, 1), ey, 2 * h[1], ex, 2 * h[0], maxA, regiao("z+"));
}

/** Caixa alinhada aos eixos que envolve um retângulo orientado (com folga). */
function caixaDeRetangulo(
  c: Vec3,
  a: Vec3,
  b: Vec3,
  ha: number,
  hb: number,
  hz: number,
  folga = 0.01,
): CaixaOF {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const sa of [-1, 1])
    for (const sb of [-1, 1])
      for (const sz of [-1, 1]) {
        const p: Vec3 = [
          c[0] + a[0] * ha * sa + b[0] * hb * sb,
          c[1] + a[1] * ha * sa + b[1] * hb * sb,
          c[2] + hz * sz,
        ];
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], p[k] - folga);
          max[k] = Math.max(max[k], p[k] + folga);
        }
      }
  return { min, max };
}

// ---------------------------------------------------------------- caso

/** Monta o caso (arquivos de texto) para um ambiente. */
export function gerarCasoOpenFOAM(
  e: EntradaCfd,
  parametros: Partial<ParametrosCfd> = {},
): { arquivos: Record<string, string>; resumo: ResumoCaso } {
  const { caso, nObst } = montarCaso(e, parametros);
  return { arquivos: montarArquivos(caso), resumo: resumoCaso(caso, nObst) };
}

/** Geometria, patches e recortes do caso (base do OpenFOAM e do pré-cálculo LBM). */
export function montarCaso(
  e: EntradaCfd,
  parametros: Partial<ParametrosCfd> = {},
): { caso: CasoCfd; nObst: number } {
  const P: ParametrosCfd = { ...PARAMETROS_CFD, ...parametros };
  const avisos: string[] = [];
  const poly = antiHorario(e.space.polygon);
  if (poly.length < 3) throw new Error("O ambiente não tem contorno no IFC.");
  const alto = e.alto;
  if (!(alto > 0.5))
    throw new Error("O ambiente não tem altura (volume do IfcSpace).");
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const origem: Vec3 = [Math.min(...xs), Math.min(...ys), e.piso];
  const tamanho: Vec3 = [
    Math.max(...xs) - origem[0],
    Math.max(...ys) - origem[1],
    alto,
  ];
  const loc = (p: P2, z: number): Vec3 => [
    p[0] - origem[0],
    p[1] - origem[1],
    z,
  ];
  const maxA = Math.min(0.6, Math.max(0.3, 2 * P.tamanhoCelula));
  const regioes = new Map<string, Face[]>();
  const regiao = (nome: string) => {
    let r = regioes.get(nome);
    if (!r) regioes.set(nome, (r = []));
    return r;
  };
  if (e.norteDeg == null)
    avisos.push(
      "O arquivo não define o norte verdadeiro; as orientações usam o norte de projeto (+Y).",
    );

  // ---- Paredes: internas (com vizinho) e externas por orientação ----
  const externos: { a: P2; u: P2; s0: number; s1: number }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-4) continue;
    const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const nFora: P2 = [u[1], -u[0]];
    const internos = trechosInternos(a, b, e.vizinhos);
    const trechos: { s0: number; s1: number; interno: boolean }[] = [];
    let s = 0;
    for (const [i0, i1] of internos) {
      if (i0 > s + 1e-3) trechos.push({ s0: s, s1: i0, interno: false });
      trechos.push({ s0: i0, s1: i1, interno: true });
      s = i1;
    }
    if (L > s + 1e-3) trechos.push({ s0: s, s1: L, interno: false });
    for (const t of trechos) {
      const nome = t.interno
        ? "parede_interna"
        : `parede_externa_${setorDaNormal(nFora, e.norteDeg)}`;
      if (!t.interno) externos.push({ a, u, s0: t.s0, s1: t.s1 });
      retangulo(
        loc([a[0] + u[0] * t.s0, a[1] + u[1] * t.s0], 0),
        [u[0], u[1], 0],
        t.s1 - t.s0,
        [0, 0, 1],
        alto,
        maxA,
        regiao(nome),
      );
    }
  }

  // ---- Piso e teto ----
  const tri = ShapeUtils.triangulateShape(
    poly.map((p) => new Vector2(p[0], p[1])),
    [],
  );
  const nomePiso = e.pisoTipo === "solo" ? "piso_solo" : "piso_interno";
  const nomeTeto = e.teto === "cobertura" ? "cobertura" : "teto_interno";
  for (const [i, j, k] of tri) {
    subdividir(
      [loc(poly[i], 0), loc(poly[k], 0), loc(poly[j], 0)],
      maxA,
      regiao(nomePiso),
    );
    subdividir(
      [loc(poly[i], alto), loc(poly[j], alto), loc(poly[k], alto)],
      maxA,
      regiao(nomeTeto),
    );
  }

  const area = Math.abs(areaComSinal(poly));
  let volume = area * alto;
  const patches: PatchCfd[] = [];
  const areaRegiao = (nome: string) =>
    (regioes.get(nome) ?? []).reduce((s, f) => {
      const [a, b, c] = f.v;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      return (
        s +
        Math.hypot(
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ) /
          2
      );
    }, 0);
  for (const nome of regioes.keys()) {
    let termico: Termico = { modo: "adiabatico" };
    if (nome.startsWith("parede_externa"))
      termico = {
        modo: "externo",
        ta: "T_externa",
        valor: P.uParede,
        origem: "padrão",
      };
    else if (nome === "cobertura")
      termico = {
        modo: "externo",
        ta: "T_externa",
        valor: P.uCobertura,
        origem: "padrão",
      };
    else if (nome === "piso_solo")
      termico = {
        modo: "externo",
        ta: "T_solo",
        valor: P.uPiso,
        origem: "padrão",
      };
    const descricao = nome.startsWith("parede_externa")
      ? `Parede externa (${nome.slice("parede_externa_".length)})`
      : nome === "parede_interna"
        ? "Paredes com ambiente vizinho"
        : nome.startsWith("piso")
          ? e.pisoTipo === "solo"
            ? "Piso sobre o solo"
            : "Piso (ambiente abaixo)"
          : e.teto === "cobertura"
            ? "Cobertura"
            : "Teto (ambiente acima)";
    patches.push({
      nome,
      tipo: "parede",
      termico,
      area: areaRegiao(nome),
      descricao,
      vazao: 0,
    });
  }

  // ---- Janelas e portas recortadas das paredes ----
  const recortes: Recorte[] = [];
  const naExterna = (a: P2, b: P2) => {
    const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return externos.some((x) => {
      const s = (m[0] - x.a[0]) * x.u[0] + (m[1] - x.a[1]) * x.u[1];
      const d = Math.abs((m[0] - x.a[0]) * x.u[1] - (m[1] - x.a[1]) * x.u[0]);
      return d < 0.05 && s >= x.s0 - 0.05 && s <= x.s1 + 0.05;
    });
  };
  const abertura = (caixas: Caixa[], porta: boolean) => {
    let n = 0;
    for (const j of janelasDoAmbiente(poly, e.piso, alto, caixas)) {
      const largura = Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]);
      const z0 = j.z0 - e.piso;
      const z1 = j.z1 - e.piso;
      if (z1 - z0 < 0.1) continue;
      const externa = naExterna(j.a, j.b);
      const setor = setorDaNormal([-j.n[0], -j.n[1]], e.norteDeg);
      const nome = porta
        ? `porta_${++n}_${externa ? "externa" : "interna"}`
        : `janela_${++n}_${externa ? setor : "interna"}`;
      const termico: Termico = externa
        ? {
            modo: "externo",
            ta: "T_externa",
            valor: porta ? P.uPorta : P.uJanela,
            origem: "padrão",
          }
        : { modo: "adiabatico" };
      const patch: PatchCfd = {
        nome,
        tipo: "parede",
        termico,
        area: largura * (z1 - z0),
        descricao: `${porta ? "Porta" : "Janela"} ${largura.toFixed(2).replace(".", ",")} × ${(z1 - z0).toFixed(2).replace(".", ",")} m`,
        vazao: 0,
        porta,
        externa,
      };
      patches.push(patch);
      const a = loc(j.a, 0);
      const b = loc(j.b, 0);
      const min: Vec3 = [
        Math.min(a[0], b[0]) - 0.02,
        Math.min(a[1], b[1]) - 0.02,
        z0 - 0.02,
      ];
      const max: Vec3 = [
        Math.max(a[0], b[0]) + 0.02,
        Math.max(a[1], b[1]) + 0.02,
        z1 + 0.02,
      ];
      // Atravessa a face da parede (a caixa é fina na direção da normal).
      for (const k of [0, 1] as const)
        if (Math.abs(j.n[k]) > 0.3) {
          min[k] -= 0.3;
          max[k] += 0.3;
        }
      recortes.push({ patch, caixa: { min, max }, origem: "parede_.*" });
    }
  };
  abertura(e.janelas, false);
  abertura(e.portas, true);

  // ---- Obstáculos do modelo (paredes dentro do ar) ----
  const dentro = (x: number, y: number) => pointInPolygon([x, y], poly);
  const obst: CaixaOF[] = [];
  for (const k of e.obstaculos) {
    if (k.max[2] < e.piso + 0.05 || k.min[2] > e.piso + alto - 0.05) continue;
    const cx = (k.min[0] + k.max[0]) / 2;
    const cy = (k.min[1] + k.max[1]) / 2;
    const cantos: P2[] = [
      [k.min[0], k.min[1]],
      [k.max[0], k.min[1]],
      [k.max[0], k.max[1]],
      [k.min[0], k.max[1]],
    ];
    if (!dentro(cx, cy) && !cantos.some((c) => dentro(c[0], c[1]))) continue;
    // Quem encosta no piso ou no teto passa um pouco dele (superfícies que se cruzam malham melhor).
    const z0 = k.min[2] - e.piso < 0.03 ? -0.05 : k.min[2] - e.piso;
    const z1 =
      e.piso + alto - k.max[2] < 0.03 ? alto + 0.05 : k.max[2] - e.piso;
    const min: Vec3 = [k.min[0] - origem[0], k.min[1] - origem[1], z0];
    const max: Vec3 = [k.max[0] - origem[0], k.max[1] - origem[1], z1];
    if (Math.min(max[0] - min[0], max[1] - min[1], max[2] - min[2]) < 0.05)
      continue;
    // Peça que ocupa quase o ambiente todo (laje ou volume errado no IFC) não entra.
    if ((max[0] - min[0]) * (max[1] - min[1]) > 0.6 * area) continue;
    obst.push({ min, max });
  }
  obst.sort((a, b) => vol(b) - vol(a));
  if (obst.length > 80) {
    avisos.push(
      `${obst.length} obstáculos no ambiente; entraram os 80 maiores.`,
    );
    obst.length = 80;
  }
  for (const k of obst) {
    const c: Vec3 = meio(k.min, k.max);
    const h: Vec3 = [
      (k.max[0] - k.min[0]) / 2,
      (k.max[1] - k.min[1]) / 2,
      (k.max[2] - k.min[2]) / 2,
    ];
    caixaOrientada(c, [1, 0, 0], [0, 1, 0], [0, 0, 1], h, maxA, () =>
      regiao("obstaculos"),
    );
    const zIn = [Math.max(0, k.min[2]), Math.min(alto, k.max[2])];
    volume -=
      (k.max[0] - k.min[0]) *
      (k.max[1] - k.min[1]) *
      Math.max(0, zIn[1] - zIn[0]);
  }
  if (obst.length)
    patches.push({
      nome: "obstaculos",
      tipo: "parede",
      termico: { modo: "adiabatico" },
      area: areaRegiao("obstaculos"),
      descricao: `${obst.length} obstáculo(s) do modelo`,
      vazao: 0,
    });

  // ---- Terminais de ar e evaporadoras ----
  const refino: Caso["refino"] = [];
  const terms = terminaisDoAmbiente(e.space, e.piso, alto, e.terminais);
  const fora = terms.filter((t) => t.tipo === "fora");
  if (fora.length)
    avisos.push(
      `${fora.map((t) => t.tag || t.rotulo).join(", ")}: evaporadora dutada ou de piso não entra como terminal; o ar dela sai pelos difusores e volta pelas grelhas lançados no ambiente.`,
    );
  const ativos = terms.filter((t) => t.tipo !== "fora");
  const insufla = ativos.filter(
    (t) => t.tipo !== "retorno" && t.tipo !== "exaustao",
  );
  const vazaoTrocas = (area * alto * P.trocasHora) / 3600; // m³/s
  const semVazao = insufla.filter((t) => t.vazao == null);
  const comVazao = insufla.reduce((s, t) => s + (t.vazao ?? 0) / 3600, 0);
  const vazaoSem = semVazao.length
    ? Math.max(vazaoTrocas - comVazao, vazaoTrocas * 0.25) / semVazao.length
    : 0;
  if (semVazao.length)
    avisos.push(
      `${semVazao.length} terminal(is) sem vazão no modelo: ${((vazaoSem * 3600) | 0).toLocaleString("pt-BR")} m³/h cada (${P.trocasHora} renovações/h).`,
    );
  const vazaoDe = (t: TerminalAr) =>
    t.vazao != null ? t.vazao / 3600 : vazaoSem;

  const resumoTerm: Caso["terminais"] = [];
  const saidas: PatchCfd[] = [];
  const entradas: PatchCfd[] = [];
  let nTerm = 0;
  const DESCE = Math.tan((25 * Math.PI) / 180); // jato dos difusores/cassetes: 25° abaixo do teto
  for (const t of ativos) {
    const id = `${++nTerm}`;
    const Q = t.tipo === "retorno" || t.tipo === "exaustao" ? 0 : vazaoDe(t);
    resumoTerm.push({
      tag: t.tag,
      rotulo: t.rotulo,
      tipo: t.tipo,
      vazao: Q * 3600,
    });
    const ex3: Vec3 = [t.ex[0], t.ex[1], 0];
    const fr3: Vec3 = [t.fr[0], t.fr[1], 0];
    const cxy = loc([t.c[0], t.c[1]], 0);
    const descr = `${t.tag ? `${t.tag} · ` : ""}${t.rotulo}`;
    const tetoPatches = "(teto_interno|cobertura)";
    if (t.tipo === "retorno") {
      const patch: PatchCfd = {
        nome: `retorno_${id}`,
        tipo: "saida",
        termico: { modo: "adiabatico" },
        area: t.tam[0] * t.tam[1],
        descricao: descr,
        vazao: 0,
      };
      patches.push(patch);
      saidas.push(patch);
      const caixa = caixaDeRetangulo(
        [cxy[0], cxy[1], alto],
        ex3,
        fr3,
        t.tam[0] / 2,
        t.tam[1] / 2,
        0.3,
      );
      recortes.push({ patch, caixa, origem: tetoPatches });
      refino.push({ nome: `refino_${patch.nome}`, caixa, nivel: 2 });
      continue;
    }
    if (t.tipo === "exaustao") {
      // Exaustor de parede: recorte na parede mais próxima, na altura dele.
      const c2: P2 = [t.c[0], t.c[1]];
      let melhor: { a: P2; u: P2; d: number } | null = null;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.2) continue;
        const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        const s = (c2[0] - a[0]) * u[0] + (c2[1] - a[1]) * u[1];
        if (s < -0.1 || s > L + 0.1) continue;
        const d = Math.abs((c2[0] - a[0]) * u[1] - (c2[1] - a[1]) * u[0]);
        if (!melhor || d < melhor.d) melhor = { a, u, d };
      }
      if (!melhor || melhor.d > 0.6) {
        avisos.push(
          `${descr}: exaustor longe das paredes do ambiente; ficou de fora.`,
        );
        continue;
      }
      const patch: PatchCfd = {
        nome: `exaustao_${id}`,
        tipo: "saida",
        termico: { modo: "adiabatico" },
        area: t.tam[0] * t.tam[2],
        descricao: descr,
        vazao: 0,
      };
      patches.push(patch);
      saidas.push(patch);
      const s =
        (c2[0] - melhor.a[0]) * melhor.u[0] +
        (c2[1] - melhor.a[1]) * melhor.u[1];
      const pw = loc(
        [melhor.a[0] + melhor.u[0] * s, melhor.a[1] + melhor.u[1] * s],
        t.c[2] - e.piso,
      );
      const nrm: Vec3 = [melhor.u[1], -melhor.u[0], 0];
      const caixa = caixaDeRetangulo(
        pw,
        [melhor.u[0], melhor.u[1], 0],
        nrm,
        t.tam[0] / 2,
        0.3,
        t.tam[2] / 2,
      );
      recortes.push({ patch, caixa, origem: "parede_.*" });
      refino.push({ nome: `refino_${patch.nome}`, caixa, nivel: 2 });
      continue;
    }
    if (t.tipo === "difusor" || t.tipo === "cassete") {
      // Saídas em faixas junto às bordas do painel (4, 2 ou 1), jato para fora e um pouco para baixo.
      // Cassete: retorno no centro do painel.
      const W = t.tam[0] / 2;
      const D = t.tam[1] / 2;
      const faixa = Math.min(0.1, 0.18 * Math.min(W, D) * 2);
      const lados: {
        c: Vec3;
        a: Vec3;
        b: Vec3;
        ha: number;
        hb: number;
        out: Vec3;
      }[] = [];
      const lado = (sinal: number, eixo: "fr" | "ex", ha: number) => {
        const n = eixo === "fr" ? fr3 : ex3;
        const a = eixo === "fr" ? ex3 : fr3;
        const off = (eixo === "fr" ? D : W) - faixa / 2;
        lados.push({
          c: [cxy[0] + n[0] * off * sinal, cxy[1] + n[1] * off * sinal, alto],
          a,
          b: n,
          ha,
          hb: faixa / 2,
          out: [n[0] * sinal, n[1] * sinal, 0],
        });
      };
      if (t.vias === 4) {
        lado(1, "fr", W);
        lado(-1, "fr", W);
        lado(1, "ex", D - faixa);
        lado(-1, "ex", D - faixa);
      } else if (t.vias === 2) {
        lado(1, "fr", W * 0.85);
        lado(-1, "fr", W * 0.85);
      } else lado(1, "fr", W * 0.85);
      const Qf = Q / lados.length;
      lados.forEach((l, i) => {
        const areaF = 2 * l.ha * 2 * l.hb;
        const un = Qf / areaF; // componente para dentro do ambiente (para baixo)
        const ut = un / DESCE;
        const vel: Vec3 = [l.out[0] * ut, l.out[1] * ut, -un];
        const patch: PatchCfd = {
          nome: `insuflamento_${id}${lados.length > 1 ? String.fromCharCode(97 + i) : ""}`,
          tipo: "entrada",
          termico: { modo: "insuflamento" },
          area: areaF,
          descricao: descr,
          vazao: Qf,
          velocidade: vel,
        };
        patches.push(patch);
        entradas.push(patch);
        recortes.push({
          patch,
          caixa: caixaDeRetangulo(l.c, l.a, l.b, l.ha, l.hb, 0.3, 0.005),
          origem: tetoPatches,
        });
      });
      if (t.tipo === "cassete") {
        const r = Math.min(W, D) * 0.45;
        const patch: PatchCfd = {
          nome: `retorno_${id}`,
          tipo: "saida",
          termico: { modo: "adiabatico" },
          area: 4 * r * r,
          descricao: `${descr} (retorno)`,
          vazao: 0,
        };
        patches.push(patch);
        saidas.push(patch);
        recortes.push({
          patch,
          caixa: caixaDeRetangulo(
            [cxy[0], cxy[1], alto],
            ex3,
            fr3,
            r,
            r,
            0.3,
            0.005,
          ),
          origem: tetoPatches,
        });
      }
      refino.push({
        nome: `refino_t${id}`,
        caixa: caixaDeRetangulo(
          [cxy[0], cxy[1], alto],
          ex3,
          fr3,
          W + 0.15,
          D + 0.15,
          0.4,
        ),
        nivel: 2,
      });
      continue;
    }
    // Hi-wall e piso-teto: caixa dentro do ar, com as faces de insuflamento e retorno como regiões.
    const hz = t.tam[2] / 2;
    let zc = t.c[2] - e.piso;
    if (zc + hz > alto - 0.02) zc = alto - 0.02 - hz;
    const c: Vec3 = [cxy[0], cxy[1], zc];
    const h: Vec3 = [t.tam[0] / 2, t.tam[1] / 2, hz];
    const corpo = `evaporadora_${id}`;
    const nIns = `insuflamento_${id}`;
    const nRet = `retorno_${id}`;
    const faces = { ins: [] as Face[], ret: [] as Face[] };
    const z3: Vec3 = [0, 0, 1];
    let areaF: number;
    let vel: Vec3;
    if (t.tipo === "hiwall") {
      // Retorno: face de cima; insuflamento: faixa de baixo junto à frente (40% da profundidade).
      caixaOrientada(c, ex3, fr3, z3, h, Math.min(maxA, 0.15), (f) =>
        f === "z+" ? faces.ret : regiao(corpo),
      );
      const pIns = 0.4 * t.tam[1];
      const cIns: Vec3 = [
        c[0] + fr3[0] * (h[1] - pIns / 2),
        c[1] + fr3[1] * (h[1] - pIns / 2),
        c[2] - hz - 0.002,
      ];
      retangulo(
        [
          cIns[0] - ex3[0] * h[0] - fr3[0] * (pIns / 2),
          cIns[1] - ex3[1] * h[0] - fr3[1] * (pIns / 2),
          cIns[2],
        ],
        ex3,
        t.tam[0],
        fr3,
        pIns,
        0.1,
        faces.ins,
      );
      areaF = t.tam[0] * pIns;
      const un = Q / areaF;
      const ang = Math.tan((40 * Math.PI) / 180); // 40° abaixo da horizontal
      vel = [(fr3[0] * un) / ang, (fr3[1] * un) / ang, -un];
    } else {
      // Piso-teto: insuflamento pela frente (horizontal, leve para baixo), retorno embaixo, atrás.
      caixaOrientada(c, ex3, fr3, z3, h, Math.min(maxA, 0.15), (f) =>
        f === "y+" ? faces.ins : regiao(corpo),
      );
      const pRet = 0.5 * t.tam[1];
      const cRet: Vec3 = [
        c[0] - fr3[0] * (h[1] - pRet / 2),
        c[1] - fr3[1] * (h[1] - pRet / 2),
        c[2] - hz - 0.002,
      ];
      retangulo(
        [
          cRet[0] - ex3[0] * h[0] - fr3[0] * (pRet / 2),
          cRet[1] - ex3[1] * h[0] - fr3[1] * (pRet / 2),
          cRet[2],
        ],
        ex3,
        t.tam[0],
        fr3,
        pRet,
        0.1,
        faces.ret,
      );
      areaF = t.tam[0] * t.tam[2];
      const un = Q / areaF;
      vel = [fr3[0] * un, fr3[1] * un, -un * 0.15];
    }
    {
      regioes.set(nIns, faces.ins);
      regioes.set(nRet, faces.ret);
      const pi: PatchCfd = {
        nome: nIns,
        tipo: "entrada",
        termico: { modo: "insuflamento" },
        area: areaF,
        descricao: descr,
        vazao: Q,
        velocidade: vel,
      };
      const pr: PatchCfd = {
        nome: nRet,
        tipo: "saida",
        termico: { modo: "adiabatico" },
        area: areaRegiao(nRet),
        descricao: `${descr} (retorno)`,
        vazao: 0,
      };
      patches.push(pi, pr, {
        nome: corpo,
        tipo: "parede",
        termico: { modo: "adiabatico" },
        area: areaRegiao(corpo),
        descricao: `${descr} (gabinete)`,
        vazao: 0,
      });
      entradas.push(pi);
      saidas.push(pr);
      volume -= t.tam[0] * t.tam[1] * t.tam[2];
      refino.push({
        nome: `refino_t${id}`,
        caixa: caixaDeRetangulo(
          c,
          ex3,
          fr3,
          h[0] + 0.25,
          h[1] + 0.35,
          hz + 0.25,
        ),
        nivel: 2,
      });
    }
  }

  // Sem nenhuma saída de ar: o ar sai pelas portas internas; sem portas, o insuflamento é desligado.
  if (entradas.length && !saidas.length) {
    const portas = patches.filter((p) => p.porta && !p.externa);
    if (portas.length) {
      avisos.push(
        `Sem grelha de retorno no ambiente: o ar sai pela(s) porta(s) interna(s) (${portas.map((p) => p.nome).join(", ")}).`,
      );
      for (const p of portas) {
        p.tipo = "saida";
        p.termico = { modo: "adiabatico" };
      }
    } else {
      avisos.push(
        "Há insuflamento, mas nenhuma saída de ar (grelha, exaustor ou porta interna): o caso ficou só com convecção natural.",
      );
      for (const p of entradas) {
        p.tipo = "parede";
        p.termico = { modo: "adiabatico" };
        p.vazao = 0;
        delete p.velocidade;
      }
      entradas.length = 0;
    }
  }
  if (!ativos.length)
    avisos.push(
      "Nenhum difusor, grelha ou evaporadora no ambiente: o caso simula só convecção natural.",
    );
  const vazaoEntrada = entradas.reduce((s, p) => s + p.vazao, 0);

  // ---- Ponto dentro do ar (fora dos obstáculos e das evaporadoras) ----
  const bloqueios = [...obst];
  for (const [nome, fs] of regioes)
    if (nome.startsWith("evaporadora_")) {
      const min: Vec3 = [Infinity, Infinity, Infinity];
      const max: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (const f of fs)
        for (const v of f.v)
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], v[k] - 0.05);
            max[k] = Math.max(max[k], v[k] + 0.05);
          }
      bloqueios.push({ min, max });
    }
  const livre = (p: Vec3) =>
    !bloqueios.some(
      (k) =>
        p[0] > k.min[0] &&
        p[0] < k.max[0] &&
        p[1] > k.min[1] &&
        p[1] < k.max[1] &&
        p[2] > k.min[2] &&
        p[2] < k.max[2],
    );
  const cen = centroid(poly);
  const cand: P2[] = [cen];
  for (let i = 1; i <= 9; i++)
    for (let j = 1; j <= 9; j++)
      cand.push([
        origem[0] + (tamanho[0] * i) / 10,
        origem[1] + (tamanho[1] * j) / 10,
      ]);
  let pontoInterno: Vec3 | null = null;
  for (const zf of [0.47, 0.31, 0.63])
    for (const q of cand) {
      if (pontoInterno) break;
      if (!pointInPolygon(q, poly) || distanceToEdges(q, poly) < 0.15) continue;
      const p = loc(q, alto * zf);
      if (livre(p)) pontoInterno = p;
    }
  if (!pontoInterno)
    throw new Error(
      "Não foi possível achar um ponto livre dentro do ambiente para a malha.",
    );
  // Pequeno deslocamento para o ponto não cair numa face da malha de fundo.
  const locationInMesh: Vec3 = [
    pontoInterno[0] + 0.0137,
    pontoInterno[1] + 0.0274,
    pontoInterno[2] + 0.0411,
  ];

  const carga = P.pessoas * P.wPessoa + P.equipamentos + P.iluminacao;
  const caso: Caso = {
    rotulo: spaceLabel(e.space) || "Ambiente",
    ambiente: e.space.globalId,
    storey: e.space.storey,
    P,
    volume,
    area,
    tamanho,
    origem,
    norteDeg: e.norteDeg,
    locationInMesh,
    patches,
    regioes,
    recortes,
    refino,
    vazaoEntrada,
    carga,
    avisos,
    terminais: resumoTerm,
  };
  return { caso, nObst: obst.length };
}

function vol(k: CaixaOF) {
  return (k.max[0] - k.min[0]) * (k.max[1] - k.min[1]) * (k.max[2] - k.min[2]);
}

function resumoCaso(caso: Caso, nObst: number): ResumoCaso {
  return {
    ambiente: caso.rotulo,
    volume_m3: caso.volume,
    area_m2: caso.area,
    celulas_estimadas: Math.round(caso.volume / caso.P.tamanhoCelula ** 3),
    vazao_insuflamento_m3h: caso.vazaoEntrada * 3600,
    carga_w: caso.carga,
    patches: caso.patches.map((p) => ({
      nome: p.nome,
      tipo: p.tipo,
      area_m2: p.area,
      termico: p.termico,
      descricao: p.descricao,
    })),
    terminais: caso.terminais,
    obstaculos: nObst,
    avisos: caso.avisos,
  };
}

// ---------------------------------------------------------------- dicionários

const n6 = (v: number) => {
  const r = Number(v.toFixed(6));
  return Object.is(r, -0) ? 0 : r;
};
const fmtVec = (v: number[]) => `(${n6(v[0])} ${n6(v[1])} ${n6(v[2])})`;
const br = (v: number, c = 2) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: c,
    maximumFractionDigits: c,
  });

function cabecalho(classe: string, objeto: string, local?: string) {
  return `/*--------------------------------*- C++ -*----------------------------------*\\
  Caso gerado pelo SmartEasyBIM a partir do modelo do projeto
\\*---------------------------------------------------------------------------*/
FoamFile
{
    version     2.0;
    format      ascii;
    class       ${classe};${local ? `\n    location    "${local}";` : ""}
    object      ${objeto};
}
// * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * //

`;
}
const rodape =
  "\n// ************************************************************************* //\n";

function stl(caso: Caso) {
  const out: string[] = [];
  for (const [nome, faces] of caso.regioes) {
    if (!faces.length) continue;
    out.push(`solid ${nome}`);
    for (const f of faces) {
      const [a, b, c] = f.v;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      ];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      out.push(
        ` facet normal ${n6(n[0] / l)} ${n6(n[1] / l)} ${n6(n[2] / l)}`,
        "  outer loop",
      );
      for (const v of f.v)
        out.push(`   vertex ${n6(v[0])} ${n6(v[1])} ${n6(v[2])}`);
      out.push("  endloop", " endfacet");
    }
    out.push(`endsolid ${nome}`);
  }
  return `${out.join("\n")}\n`;
}

function blockMeshDict(caso: Caso) {
  const h = caso.P.tamanhoCelula;
  const margem = 2 * h;
  const min: Vec3 = [-margem, -margem, -margem];
  const max = caso.tamanho.map((t) => t + margem) as Vec3;
  const n = [0, 1, 2].map((i) => Math.max(1, Math.ceil((max[i] - min[i]) / h)));
  const v: Vec3[] = [
    [min[0], min[1], min[2]],
    [max[0], min[1], min[2]],
    [max[0], max[1], min[2]],
    [min[0], max[1], min[2]],
    [min[0], min[1], max[2]],
    [max[0], min[1], max[2]],
    [max[0], max[1], max[2]],
    [min[0], max[1], max[2]],
  ];
  return `${cabecalho("dictionary", "blockMeshDict", "system")}// Malha de fundo: caixa envolvente do ambiente com células de ${h} m
scale 1;

vertices
(
${v.map((p) => `    ${fmtVec(p)}`).join("\n")}
);

blocks
(
    hex (0 1 2 3 4 5 6 7) (${n.join(" ")}) simpleGrading (1 1 1)
);

edges
(
);

boundary
(
    fundo
    {
        type wall;
        faces
        (
            (3 7 6 2)
            (0 4 7 3)
            (2 6 5 1)
            (1 5 4 0)
            (0 3 2 1)
            (4 5 6 7)
        );
    }
);

mergePatchPairs
(
);
${rodape}`;
}

function snappyHexMeshDict(caso: Caso) {
  const regioes = [...caso.regioes.entries()]
    .filter(([, f]) => f.length)
    .map(([n]) => n);
  const caixas = caso.refino
    .map(
      (r) => `    ${r.nome}
    {
        type searchableBox;
        min ${fmtVec(r.caixa.min)};
        max ${fmtVec(r.caixa.max)};
    }`,
    )
    .join("\n");
  const refino = caso.refino
    .map(
      (r) => `        ${r.nome}
        {
            mode inside;
            levels ((1e15 ${r.nivel}));
        }`,
    )
    .join("\n");
  // Regiões pequenas (faces das evaporadoras) com um nível a mais.
  const nivelRegiao = (r: string) =>
    r.startsWith("insuflamento_") ||
    r.startsWith("retorno_") ||
    r.startsWith("evaporadora_")
      ? "(2 2)"
      : "(1 1)";
  return `${cabecalho("dictionary", "snappyHexMeshDict", "system")}castellatedMesh true;
snap            true;
addLayers       false;

geometry
{
    ambiente.stl
    {
        type triSurfaceMesh;
        name ambiente;
        regions
        {
${regioes.map((r) => `            ${r} { name ${r}; }`).join("\n")}
        }
    }
${caixas}
}

castellatedMeshControls
{
    maxLocalCells       2000000;
    maxGlobalCells      10000000;
    minRefinementCells  10;
    maxLoadUnbalance    0.10;
    nCellsBetweenLevels 3;

    features
    (
        {
            file "ambiente.eMesh";
            level 1;
        }
    );

    refinementSurfaces
    {
        ambiente
        {
            level (1 1);
            regions
            {
${regioes.map((r) => `                ${r} { level ${nivelRegiao(r)}; patchInfo { type ${caso.patches.find((p) => p.nome === r)?.tipo === "parede" ? "wall" : "patch"}; } }`).join("\n")}
            }
        }
    }

    resolveFeatureAngle 30;

    refinementRegions
    {
${refino}
    }

    // Ponto dentro do volume de ar do ambiente
    locationInMesh ${fmtVec(caso.locationInMesh)};
    allowFreeStandingZoneFaces true;
}

snapControls
{
    nSmoothPatch 3;
    tolerance 2.0;
    nSolveIter 50;
    nRelaxIter 5;
    nFeatureSnapIter 10;
    implicitFeatureSnap false;
    explicitFeatureSnap true;
    multiRegionFeatureSnap true;
}

addLayersControls
{
    relativeSizes true;
    layers
    {
    }
    expansionRatio 1.2;
    finalLayerThickness 0.5;
    minThickness 0.1;
    nGrow 0;
    featureAngle 60;
    slipFeatureAngle 30;
    nRelaxIter 3;
    nSmoothSurfaceNormals 1;
    nSmoothNormals 3;
    nSmoothThickness 10;
    maxFaceThicknessRatio 0.5;
    maxThicknessToMedialRatio 0.3;
    minMedialAxisAngle 90;
    nBufferCellsNoExtrude 0;
    nLayerIter 50;
}

meshQualityControls
{
    maxNonOrtho 65;
    maxBoundarySkewness 20;
    maxInternalSkewness 4;
    maxConcave 80;
    minVol 1e-13;
    minTetQuality 1e-15;
    minArea -1;
    minTwist 0.02;
    minDeterminant 0.001;
    minFaceWeight 0.05;
    minVolRatio 0.01;
    minTriangleTwist -1;
    nSmoothScale 4;
    errorReduction 0.75;
    relaxed
    {
        maxNonOrtho 75;
    }
}

mergeTolerance 1e-6;
${rodape}`;
}

function surfaceFeatureExtractDict() {
  return `${cabecalho("dictionary", "surfaceFeatureExtractDict", "system")}ambiente.stl
{
    extractionMethod    extractFromSurface;

    extractFromSurfaceCoeffs
    {
        includedAngle   150;
    }

    subsetFeatures
    {
        nonManifoldEdges    no;
        openEdges           yes;
    }

    writeObj            no;
}
${rodape}`;
}

function topoSetDict(caso: Caso) {
  const cruza = (a: CaixaOF, b: CaixaOF) =>
    [0, 1, 2].every((k) => a.min[k] < b.max[k] && b.min[k] < a.max[k]);
  const acoes = caso.recortes
    .map(
      (r, i) => `    // ${r.patch.descricao}
    {
        name    ${r.patch.nome};
        type    faceSet;
        action  new;
        source  patchToFace;
        patch   "${r.origem}";
    }
    {
        name    ${r.patch.nome};
        type    faceSet;
        action  subset;
        source  boxToFace;
        box     ${fmtVec(r.caixa.min)} ${fmtVec(r.caixa.max)};
    }${caso.recortes
      .slice(0, i)
      .filter((o) => cruza(o.caixa, r.caixa))
      .map(
        (o) => `
    {
        // Cada face vai para um patch só.
        name    ${r.patch.nome};
        type    faceSet;
        action  subtract;
        source  faceToFace;
        set     ${o.patch.nome};
    }`,
      )
      .join("")}`,
    )
    .join("\n");
  return `${cabecalho("dictionary", "topoSetDict", "system")}// Faces das paredes e do teto dentro da caixa de cada janela, porta, difusor e grelha
actions
(
${acoes}
);
${rodape}`;
}

function createPatchDict(caso: Caso) {
  const itens = caso.recortes
    .map(
      (r) => `    {
        name ${r.patch.nome};
        patchInfo
        {
            type ${r.patch.tipo === "parede" ? "wall" : "patch"};
        }
        constructFrom set;
        set ${r.patch.nome};
    }`,
    )
    .join("\n");
  return `${cabecalho("dictionary", "createPatchDict", "system")}pointSync false;

patches
(
${itens}
);
${rodape}`;
}

function parametrosInclude(caso: Caso) {
  const P = caso.P;
  return `${cabecalho("dictionary", "parametros", "0/include")}// Parâmetros do caso. Edite aqui e rode novamente o solver.
T_externa       ${n6(P.tExterna + KELVIN)};   // ${P.tExterna} °C
T_solo          ${n6(P.tSolo + KELVIN)};   // ${P.tSolo} °C
T_inicial       ${n6(P.tInicial + KELVIN)};   // ${P.tInicial} °C
T_insuflamento  ${n6(P.tInsuflamento + KELVIN)};   // ${P.tInsuflamento} °C
p_ref           1e5;
k_inicial       1e-3;
epsilon_inicial 1e-4;
${rodape}`;
}

function campoU(caso: Caso) {
  const linhas = caso.patches.map((p) => {
    if (p.tipo === "entrada") {
      if (p.velocidade)
        return `    ${p.nome}
    {
        // ${n6(p.vazao * 3600)} m³/h numa área de ${n6(p.area)} m², jato com direção
        type    fixedValue;
        value   uniform ${fmtVec(p.velocidade)};
    }`;
      return `    ${p.nome}
    {
        // ${n6(p.vazao)} m³/s (${n6(p.vazao * 3600)} m³/h)
        type                flowRateInletVelocity;
        volumetricFlowRate  constant ${n6(p.vazao)};
        value               uniform (0 0 0);
    }`;
    }
    if (p.tipo === "saida")
      return `    ${p.nome}
    {
        type        inletOutlet;
        inletValue  uniform (0 0 0);
        value       uniform (0 0 0);
    }`;
    return `    ${p.nome}
    {
        type noSlip;
    }`;
  });
  return `${cabecalho("volVectorField", "U", "0")}dimensions      [0 1 -1 0 0 0 0];

internalField   uniform (0 0 0);

boundaryField
{
    fundo
    {
        type noSlip;
    }
${linhas.join("\n")}
}
${rodape}`;
}

function campoT(caso: Caso) {
  const linhas = caso.patches.map((p) => {
    const t = p.termico;
    if (p.tipo === "entrada")
      return `    ${p.nome}
    {
        type    fixedValue;
        value   uniform $T_insuflamento;
    }`;
    if (p.tipo === "saida")
      return `    ${p.nome}
    {
        type        inletOutlet;
        inletValue  $internalField;
        value       $internalField;
    }`;
    if (t.modo === "externo")
      return `    ${p.nome}
    {
        // U = ${n6(t.valor)} W/m²K (${t.origem}), ambiente externo a $${t.ta}
        type            externalWallHeatFluxTemperature;
        mode            coefficient;
        Ta              constant $${t.ta};
        h               uniform ${n6(t.valor)};
        kappaMethod     fluidThermo;
        value           $internalField;
    }`;
    return `    ${p.nome}
    {
        type zeroGradient;
    }`;
  });
  return `${cabecalho("volScalarField", "T", "0")}#include "include/parametros"

dimensions      [0 0 0 1 0 0 0];

internalField   uniform $T_inicial;

boundaryField
{
    fundo
    {
        type zeroGradient;
    }
${linhas.join("\n")}
}
${rodape}`;
}

interface OpcoesCampo {
  classe: string;
  objeto: string;
  dimensoes: string;
  interno: string;
  parede: string[];
  entrada: string[];
  saida: string[];
  include?: boolean;
}

function campoPorTipo(caso: Caso, o: OpcoesCampo) {
  const bloco = (nome: string, corpo: string[]) =>
    `    ${nome}\n    {\n${corpo.map((l) => `        ${l}`).join("\n")}\n    }`;
  const linhas = caso.patches.map((p) =>
    bloco(
      p.nome,
      p.tipo === "entrada"
        ? o.entrada
        : p.tipo === "saida"
          ? o.saida
          : o.parede,
    ),
  );
  return `${cabecalho(o.classe, o.objeto, "0")}${o.include ? '#include "include/parametros"\n\n' : ""}dimensions      ${o.dimensoes};

internalField   ${o.interno};

boundaryField
{
${bloco("fundo", o.parede)}
${linhas.join("\n")}
}
${rodape}`;
}

function controlDict(caso: Caso) {
  // Iterações em centenas, gravando no fim (o intervalo divide o total).
  const fim = Math.max(100, Math.round(caso.P.iteracoes / 100) * 100);
  const intervalo = fim % 500 === 0 ? 500 : 100;
  return `${cabecalho("dictionary", "controlDict", "system")}application     buoyantSimpleFoam;

startFrom       latestTime;
startTime       0;
stopAt          endTime;
endTime         ${fim};
deltaT          1;

writeControl    timeStep;
writeInterval   ${intervalo};
purgeWrite      2;
writeFormat     ascii;
writePrecision  7;
writeCompression off;
timeFormat      general;
timePrecision   6;
runTimeModifiable true;

functions
{
    // Média da temperatura e da velocidade no ar a cada iteração (postProcessing/)
    mediaAr
    {
        type            volFieldValue;
        libs            (fieldFunctionObjects);
        fields          (T U);
        operation       volAverage;
        regionType      all;
        writeControl    timeStep;
        writeInterval   50;
        writeFields     false;
        log             false;
    }
}
${rodape}`;
}

function fvSchemes() {
  return `${cabecalho("dictionary", "fvSchemes", "system")}ddtSchemes
{
    default         steadyState;
}

gradSchemes
{
    default         Gauss linear;
}

// Primeira ordem (upwind) para robustez. Depois de convergir, troque por
// "bounded Gauss linearUpwind grad(U)" etc. para mais precisão.
divSchemes
{
    default         none;
    div(phi,U)      bounded Gauss upwind;
    div(phi,h)      bounded Gauss upwind;
    div(phi,K)      bounded Gauss upwind;
    div(phi,Ekp)    bounded Gauss upwind;
    div(phi,k)      bounded Gauss upwind;
    div(phi,epsilon) bounded Gauss upwind;
    div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear;
}

laplacianSchemes
{
    default         Gauss linear limited corrected 0.33;
}

interpolationSchemes
{
    default         linear;
}

snGradSchemes
{
    default         limited corrected 0.33;
}

wallDist
{
    method          meshWave;
}
${rodape}`;
}

function fvSolution() {
  return `${cabecalho("dictionary", "fvSolution", "system")}solvers
{
    "rho.*"
    {
        solver          PCG;
        preconditioner  DIC;
        tolerance       0;
        relTol          0;
    }

    p_rgh
    {
        solver          GAMG;
        smoother        GaussSeidel;
        tolerance       1e-7;
        relTol          0.01;
    }

    "(U|h|e|k|epsilon)"
    {
        solver          PBiCGStab;
        preconditioner  DILU;
        tolerance       1e-7;
        relTol          0.1;
    }
}

SIMPLE
{
    momentumPredictor no;
    nNonOrthogonalCorrectors 1;
    pRefCell        0;
    pRefValue       1e5;

    residualControl
    {
        p_rgh           1e-4;
        U               1e-4;
        h               1e-5;
        "(k|epsilon)"   1e-4;
    }
}

relaxationFactors
{
    fields
    {
        rho             1.0;
        p_rgh           0.7;
    }
    equations
    {
        U               0.3;
        h               0.3;
        "(k|epsilon)"   0.5;
    }
}
${rodape}`;
}

function fvOptions(caso: Caso) {
  return `${cabecalho("dictionary", "fvOptions", "constant")}// Cargas internas (pessoas, equipamentos e iluminação) como calor sensível distribuído no ar
cargasInternas
{
    type            scalarSemiImplicitSource;
    active          ${caso.carga > 0 ? "yes" : "no"};
    selectionMode   all;
    volumeMode      absolute;
    injectionRateSuSp
    {
        h           (${n6(caso.carga)} 0);   // W
    }
}
${rodape}`;
}

const constantes = {
  g: () => `${cabecalho("uniformDimensionedVectorField", "g", "constant")}dimensions      [0 1 -2 0 0 0 0];
value           (0 0 -9.81);
${rodape}`,
  thermophysicalProperties:
    () => `${cabecalho("dictionary", "thermophysicalProperties", "constant")}thermoType
{
    type            heRhoThermo;
    mixture         pureMixture;
    transport       const;
    thermo          hConst;
    equationOfState incompressiblePerfectGas;
    specie          specie;
    energy          sensibleEnthalpy;
}

// Ar. incompressiblePerfectGas: densidade varia só com a temperatura (rho = pRef/(R T)),
// adequado para ventilação de ambientes
mixture
{
    specie
    {
        molWeight       28.96;
    }
    equationOfState
    {
        pRef            1e5;
    }
    thermodynamics
    {
        Cp              1004.4;
        Hf              0;
    }
    transport
    {
        mu              1.831e-05;
        Pr              0.705;
    }
}
${rodape}`,
  turbulenceProperties:
    () => `${cabecalho("dictionary", "turbulenceProperties", "constant")}simulationType  RAS;

RAS
{
    RASModel        kEpsilon;
    turbulence      on;
    printCoeffs     on;
}
${rodape}`,
  radiationProperties:
    () => `${cabecalho("dictionary", "radiationProperties", "constant")}radiation       off;
radiationModel  none;
${rodape}`,
};

function allrun() {
  return `#!/bin/sh
# Malha + simulação. Rode num terminal com o ambiente do OpenFOAM carregado
# (ex.: source /usr/lib/openfoam/openfoam2412/etc/bashrc).
cd "\${0%/*}" || exit 1

rodar() {
    app="$1"
    if [ -f "log.$app" ]; then
        echo "$app já rodou (log.$app); pulando. Use ./Allclean para recomeçar."
        return 0
    fi
    echo "Rodando $app..."
    "$@" > "log.$app" 2>&1 || { echo "Falhou: $app. Veja log.$app"; exit 1; }
}

rodar surfaceFeatureExtract
rodar blockMesh
rodar snappyHexMesh -overwrite
rodar topoSet
rodar createPatch -overwrite
rodar checkMesh
[ -d 0 ] || cp -r 0.orig 0
rodar buoyantSimpleFoam
# Centros e volumes das células da última iteração (para o SmartEasyBIM ler o resultado).
rodar postProcess -funcs "(writeCellCentres writeCellVolumes)" -latestTime
echo "Concluído. Abra caso.foam no ParaView ou importe a pasta do caso no SmartEasyBIM."
`;
}

function allclean() {
  return `#!/bin/sh
cd "\${0%/*}" || exit 1
rm -rf 0 [1-9]* constant/polyMesh constant/extendedFeatureEdgeMesh constant/triSurface/*.eMesh
rm -rf processor* postProcessing log.*
`;
}

function readme(caso: Caso) {
  const P = caso.P;
  const linhas = caso.patches
    .map((p) => {
      const t = p.termico;
      const cond =
        p.tipo === "entrada"
          ? `insuflamento ${br(p.vazao * 3600, 0)} m³/h a ${P.tInsuflamento} °C${p.velocidade ? " (jato com direção)" : ""}`
          : p.tipo === "saida"
            ? "saída de ar (pressão)"
            : t.modo === "externo"
              ? `troca com ${t.ta === "T_solo" ? "o solo" : "o exterior"}, U ${br(t.valor)} W/m²K (${t.origem})`
              : "adiabática";
      return `| \`${p.nome}\` | ${p.area ? br(p.area) : "—"} | ${cond} | ${p.descricao} |`;
    })
    .join("\n");
  return `# Caso OpenFOAM — ${caso.rotulo}

Gerado pelo SmartEasyBIM a partir do modelo do projeto: escoamento de ar e temperatura dentro do
ambiente, em regime permanente, com empuxo (\`buoyantSimpleFoam\`, k-epsilon).

Feito para a linha **openfoam.com (ESI)** e testado no **v2412**; use uma versão recente dessa linha
(\`openfoam2312\`, \`openfoam2406\`, \`openfoam2412\`...). Na linha openfoam.org (v10+), os nomes de solver e de
alguns dicionários são diferentes e o caso precisa de adaptação.

Atenção: o pacote \`openfoam\` (v1912) dos repositórios do Ubuntu/Debian tem um defeito nos solvers com empuxo
em malhas não ortogonais, e o caso diverge nele. Instale pelo repositório oficial (dl.openfoam.com), Docker ou
conda-forge. No Windows, use o WSL (Ubuntu) ou o Docker.

## Como rodar

\`\`\`sh
chmod +x Allrun Allclean
./Allrun             # malha (snappyHexMesh) + simulação
paraFoam             # ou abra caso.foam no ParaView
\`\`\`

Os logs ficam em \`log.*\`; as médias de temperatura e velocidade do ar, a cada 50 iterações, em
\`postProcessing/mediaAr\`. Para recomeçar do zero: \`./Allclean\`.

## Ambiente

- Área ${br(caso.area)} m², volume de ar ${br(caso.volume)} m³; caixa envolvente ${caso.tamanho.map((t) => br(t)).join(" × ")} m
- Células de ${P.tamanhoCelula} m (≈ ${Math.round(caso.volume / P.tamanhoCelula ** 3).toLocaleString("pt-BR")} células), refinadas junto às superfícies e aos terminais
- Insuflamento: ${caso.vazaoEntrada > 0 ? `${br(caso.vazaoEntrada * 3600, 0)} m³/h a ${P.tInsuflamento} °C` : "nenhum (só convecção natural)"}
- Cargas internas: ${caso.carga > 0 ? `${br(caso.carga, 0)} W (${P.pessoas} pessoa(s) × ${P.wPessoa} W, equipamentos ${P.equipamentos} W, iluminação ${P.iluminacao} W), distribuídas no ar (\`constant/fvOptions\`)` : "nenhuma"}

## Terminais

${caso.terminais.length ? `| Terminal | Tipo | Vazão (m³/h) |\n|---|---|---|\n${caso.terminais.map((t) => `| ${t.tag ? `${t.tag} · ` : ""}${t.rotulo} | ${t.tipo} | ${t.vazao ? br(t.vazao, 0) : "—"} |`).join("\n")}` : "Nenhum."}

- Difusores de teto: insuflamento em faixas junto às bordas (4 vias), com o jato 25° abaixo do forro.
- Cassetes: faixas de insuflamento (4, 2 ou 1 via) e retorno no centro do painel.
- Hi-wall: gabinete dentro do ar; retorno pela face de cima, insuflamento pela faixa da frente embaixo, 40° abaixo da horizontal.
- Piso-teto: insuflamento pela frente, retorno embaixo, atrás.
- Vazões das evaporadoras sem vazão informada: ${M3H_POR_KW} m³/h por kW da capacidade.

## Patches

| Patch | Área (m²) | Condição | Origem |
|---|---|---|---|
${linhas}

Paredes, piso e teto vêm do contorno do ambiente (IfcSpace) extrudado na altura do volume. Trecho de parede
com outro ambiente do outro lado (até 45 cm) é interno e adiabático; o resto é externo, separado por orientação
(\`parede_externa_N\`, \`_NE\`, \`_L\`, \`_SE\`, \`_S\`, \`_SO\`, \`_O\`, \`_NO\`). Janelas, portas e terminais de teto são
recortados das paredes e do teto pelo \`topoSet\`.

## Coordenadas

- X e Y são os eixos de planta do projeto; Z para cima; gravidade (0 0 -9.81).
- A origem foi deslocada para o canto da caixa do ambiente, no piso: some (${caso.origem.map((v) => v.toFixed(3)).join(", ")}) m
  para voltar às coordenadas do projeto.
- Norte verdadeiro: ${caso.norteDeg != null ? `${caso.norteDeg.toFixed(1)}° (anti-horário a partir de +Y)` : "não definido; foi usado o eixo +Y"}.

## Parâmetros

Temperaturas em \`0.orig/include/parametros\` (copiado para \`0/\` pelo Allrun): externa ${P.tExterna} °C, solo ${P.tSolo} °C,
inicial ${P.tInicial} °C, insuflamento ${P.tInsuflamento} °C.

## Simplificações

- Paredes, vidros e cobertura externos usam \`externalWallHeatFluxTemperature\` com h = U do fechamento (o U inclui
  a película interna, que o CFD também resolve; a troca fica um pouco subestimada).
- Sem ganho solar pelos vidros nem radiação; as cargas internas entram distribuídas no volume de ar.
- Paredes sem outro ambiente do outro lado contam como externas (corredores sem IfcSpace, por exemplo).
- Com mais de uma saída de ar, a divisão da vazão entre elas sai do campo de pressão.
- Sem insuflamento (só convecção natural), o equilíbrio de uma sala fechada é lento em regime permanente:
  acompanhe o resíduo de \`h\` e aumente \`endTime\` em \`system/controlDict\` se necessário.
${caso.avisos.length ? `\n## Avisos\n\n${caso.avisos.map((a) => `- ${a}`).join("\n")}\n` : ""}`;
}

function montarArquivos(caso: Caso): Record<string, string> {
  return {
    Allrun: allrun(),
    Allclean: allclean(),
    "README.md": readme(caso),
    "constant/triSurface/ambiente.stl": stl(caso),
    "constant/g": constantes.g(),
    "constant/thermophysicalProperties": constantes.thermophysicalProperties(),
    "constant/turbulenceProperties": constantes.turbulenceProperties(),
    "constant/radiationProperties": constantes.radiationProperties(),
    "constant/fvOptions": fvOptions(caso),
    "system/controlDict": controlDict(caso),
    "system/fvSchemes": fvSchemes(),
    "system/fvSolution": fvSolution(),
    "system/blockMeshDict": blockMeshDict(caso),
    "system/snappyHexMeshDict": snappyHexMeshDict(caso),
    "system/surfaceFeatureExtractDict": surfaceFeatureExtractDict(),
    "system/topoSetDict": topoSetDict(caso),
    "system/createPatchDict": createPatchDict(caso),
    "0.orig/include/parametros": parametrosInclude(caso),
    "0.orig/U": campoU(caso),
    "0.orig/T": campoT(caso),
    "0.orig/p": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "p",
      dimensoes: "[1 -1 -2 0 0 0 0]",
      interno: "uniform $p_ref",
      include: true,
      parede: ["type calculated;", "value $internalField;"],
      entrada: ["type calculated;", "value $internalField;"],
      saida: ["type calculated;", "value $internalField;"],
    }),
    "0.orig/p_rgh": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "p_rgh",
      dimensoes: "[1 -1 -2 0 0 0 0]",
      interno: "uniform $p_ref",
      include: true,
      parede: ["type fixedFluxPressure;", "value $internalField;"],
      entrada: ["type fixedFluxPressure;", "value $internalField;"],
      // p_rgh fixo = pressão hidrostática do lado de fora (prghPressure criaria fluxo artificial nas aberturas).
      saida: ["type fixedValue;", "value $internalField;"],
    }),
    "0.orig/k": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "k",
      dimensoes: "[0 2 -2 0 0 0 0]",
      interno: "uniform $k_inicial",
      include: true,
      parede: ["type kqRWallFunction;", "value $internalField;"],
      entrada: [
        "type turbulentIntensityKineticEnergyInlet;",
        "intensity 0.05;",
        "value $internalField;",
      ],
      saida: [
        "type inletOutlet;",
        "inletValue $internalField;",
        "value $internalField;",
      ],
    }),
    "0.orig/epsilon": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "epsilon",
      dimensoes: "[0 2 -3 0 0 0 0]",
      interno: "uniform $epsilon_inicial",
      include: true,
      parede: ["type epsilonWallFunction;", "value $internalField;"],
      entrada: [
        "type turbulentMixingLengthDissipationRateInlet;",
        "mixingLength 0.01;",
        "value $internalField;",
      ],
      saida: [
        "type inletOutlet;",
        "inletValue $internalField;",
        "value $internalField;",
      ],
    }),
    "0.orig/nut": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "nut",
      dimensoes: "[0 2 -1 0 0 0 0]",
      interno: "uniform 0",
      parede: ["type nutkWallFunction;", "value uniform 0;"],
      entrada: ["type calculated;", "value uniform 0;"],
      saida: ["type calculated;", "value uniform 0;"],
    }),
    "0.orig/alphat": campoPorTipo(caso, {
      classe: "volScalarField",
      objeto: "alphat",
      dimensoes: "[1 -1 -1 0 0 0 0]",
      interno: "uniform 0",
      parede: [
        "type compressible::alphatWallFunction;",
        "Prt 0.85;",
        "value uniform 0;",
      ],
      entrada: ["type calculated;", "value uniform 0;"],
      saida: ["type calculated;", "value uniform 0;"],
    }),
    "caso.foam": "",
    "smarteasybim.json": `${JSON.stringify(
      {
        versao: 1,
        ambiente: caso.ambiente,
        rotulo: caso.rotulo,
        storey: caso.storey,
        origem: caso.origem,
        tamanho: caso.tamanho,
        tamanhoCelula: caso.P.tamanhoCelula,
        tInsuflamento: caso.P.tInsuflamento,
        tExterna: caso.P.tExterna,
      },
      null,
      2,
    )}\n`,
  };
}

// ---------------------------------------------------------------- zip

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(d: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Zip sem compressão (store), com nomes UTF-8 e permissões Unix (Allrun executável). */
export function zipArquivos(
  arquivos: Record<string, string>,
  pasta: string,
  executaveis = new Set(["Allrun", "Allclean"]),
): Uint8Array {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  const entradas = Object.entries(arquivos);
  for (const [caminho, conteudo] of entradas) {
    const nome = enc.encode(`${pasta}/${caminho}`);
    const dados = enc.encode(conteudo);
    const crc = crc32(dados);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true);
    loc.setUint16(4, 20, true);
    loc.setUint16(6, 0x0800, true); // nomes em UTF-8
    loc.setUint16(8, 0, true);
    loc.setUint32(14, crc, true);
    loc.setUint32(18, dados.length, true);
    loc.setUint32(22, dados.length, true);
    loc.setUint16(26, nome.length, true);
    partes.push(new Uint8Array(loc.buffer), nome, dados);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, (3 << 8) | 20, true); // feito em Unix
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, dados.length, true);
    cen.setUint32(24, dados.length, true);
    cen.setUint16(28, nome.length, true);
    const modo = executaveis.has(caminho) ? 0o100755 : 0o100644;
    cen.setUint32(38, (modo << 16) >>> 0, true);
    cen.setUint32(42, off, true);
    central.push(new Uint8Array(cen.buffer), nome);
    off += 30 + nome.length + dados.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, entradas.length, true);
  fim.setUint16(10, entradas.length, true);
  fim.setUint32(12, tamCentral, true);
  fim.setUint32(16, off, true);
  const todas = [...partes, ...central, new Uint8Array(fim.buffer)];
  const out = new Uint8Array(todas.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of todas) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Nome de pasta/arquivo sem acentos nem espaços. */
export const nomeSeguro = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "ambiente";
