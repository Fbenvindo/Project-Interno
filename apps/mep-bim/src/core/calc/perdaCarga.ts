// Perda de carga das redes de dutos de ar (método trecho a trecho, ASHRAE Fundamentals cap. 21 /
// SMACNA): atrito pela equação de Darcy–Weisbach com o fator de Colebrook no diâmetro hidráulico,
// e as conexões por coeficientes de perda (curvas, derivações, reduções) sobre a pressão dinâmica.
// A rede é montada dos dutos traçados: a origem é o equipamento (evaporadora dutada, ventilador)
// e as pontas são os difusores, grelhas e exaustores, com as vazões do projeto.
import { COMPONENT_BY_ID } from "../library";
import {
  ductKindOf,
  ductModelOf,
  ductBendRadius,
  isDuctRun,
  type DuctBranch,
  type DuctKind,
} from "../dutos";
import { HVAC_BY_ID } from "../hvac";
import { pointOBB, type PlacedPoint } from "../points";
import {
  distanceAlongRun,
  nearestRun,
  pointAlongRun,
  runFittings,
  runSegments,
  RUN_TYPE_BY_ID,
  type Run,
  type RunSize,
} from "../runs";
import type { Vec3 } from "../types";

export const RHO_AR = 1.2;
const NU_AR = 1.5e-5;

/** Rugosidade absoluta (mm) por construção (ASHRAE: chapa galvanizada 0,09 mm). */
export const RUGOSIDADE_MM: Record<DuctKind, number> = {
  tdc: 0.09,
  soldado: 0.09,
  girotubo: 0.09,
  giroval: 0.09,
  mpu: 0.03,
};

export interface ParametrosPerda {
  /** Perda no terminal quando o ponto não informa (Pa). */
  difusorPa: number;
  grelhaPa: number;
  /** Perda de atrito alvo para a bitola sugerida (Pa/m). */
  atritoAlvo: number;
  /** Velocidade máxima: trechos principais e ramais finais (m/s). */
  vPrincipal: number;
  vRamal: number;
}
export const PARAMETROS_PERDA: ParametrosPerda = {
  difusorPa: 25,
  grelhaPa: 15,
  atritoAlvo: 1,
  vPrincipal: 6,
  vRamal: 4,
};

/** Parâmetros dos pontos lidos pelo cálculo. */
export const PARAM_PERDA = {
  terminal: "Perda de pressão",
  disponivel: "Pressão estática disponível",
} as const;

export const PARAM_RESULTADO = {
  vazao: "Vazão (m³/h)",
  velocidade: "Velocidade (m/s)",
  atrito: "Perda de carga (Pa/m)",
} as const;

// ---------- Geometria da seção e atrito ----------

export interface Secao {
  area: number;
  /** Diâmetro hidráulico (m). */
  dh: number;
}

export function secaoDuto(
  r: Pick<Run, "typeId" | "size">,
  size: RunSize = r.size,
): Secao {
  const w = size.width / 1000;
  const h = size.height / 1000;
  const t = RUN_TYPE_BY_ID[r.typeId];
  if (t?.profile === "circular") return { area: (Math.PI * w * w) / 4, dh: w };
  if (ductKindOf(r) === "giroval") {
    // Oval plano: semicírculos de diâmetro igual ao lado menor.
    const a = Math.max(w, h);
    const b = Math.min(w, h);
    const area = (Math.PI * b * b) / 4 + b * (a - b);
    return { area, dh: (4 * area) / (Math.PI * b + 2 * (a - b)) };
  }
  return { area: w * h, dh: (2 * w * h) / (w + h) };
}

/** Fator de atrito de Darcy (Colebrook, iterado; laminar abaixo de Re 2300). */
export function fatorAtrito(re: number, rugRel: number): number {
  if (re < 1) return 0;
  if (re < 2300) return 64 / re;
  // Partida de Swamee–Jain.
  let f = 0.25 / Math.log10(rugRel / 3.7 + 5.74 / re ** 0.9) ** 2;
  for (let i = 0; i < 20; i++) {
    const g = -2 * Math.log10(rugRel / 3.7 + 2.51 / (re * Math.sqrt(f)));
    const fn = 1 / (g * g);
    if (Math.abs(fn - f) < 1e-10) return fn;
    f = fn;
  }
  return f;
}

export const pressaoDinamica = (v: number) => (RHO_AR * v * v) / 2;

/** Velocidade (m/s) e perda por atrito (Pa/m) do duto com a vazão em m³/h. */
export function atritoDuto(
  r: Pick<Run, "typeId" | "size">,
  vazaoM3h: number,
  size: RunSize = r.size,
): { v: number; paM: number; re: number } {
  const s = secaoDuto(r, size);
  const v = vazaoM3h / 3600 / s.area;
  const re = (v * s.dh) / NU_AR;
  const eps = RUGOSIDADE_MM[ductKindOf(r) ?? "tdc"] / 1000;
  const f = fatorAtrito(re, eps / s.dh);
  return { v, re, paM: (f / s.dh) * pressaoDinamica(v) };
}

// ---------- Coeficientes das conexões ----------

const interp = (tab: [number, number][], x: number) => {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++)
    if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1];
      const [x1, y1] = tab[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  return tab[tab.length - 1][1];
};

/** Fator de ângulo das curvas (ASHRAE): 90° = 1. */
const FATOR_ANGULO: [number, number][] = [
  [0, 0],
  [30, 0.45],
  [45, 0.6],
  [60, 0.78],
  [90, 1],
  [180, 1.4],
];
/** Curva retangular com raio (raio no eixo / largura no plano da curva). */
const CURVA_RET: [number, number][] = [
  [0.5, 0.9],
  [0.75, 0.45],
  [1, 0.28],
  [1.5, 0.22],
  [2, 0.2],
];
/** Curva circular em gomos (raio no eixo / diâmetro). */
const CURVA_CIRC: [number, number][] = [
  [0.75, 0.45],
  [1, 0.33],
  [1.5, 0.24],
  [2, 0.19],
];
/** Cotovelo reto com veios defletores. */
const C_VEIOS = 0.25;

/** Coeficiente da curva (sobre a pressão dinâmica do duto). */
export function coefCurva(
  r: Pick<Run, "typeId" | "params" | "size">,
  anguloDeg: number,
  vertical: boolean,
): number {
  const m = ductModelOf(r);
  const fa = interp(FATOR_ANGULO, Math.abs(anguloDeg));
  if (!m) return 0.3 * fa;
  const redondo = m.kind === "girotubo";
  const w = redondo ? r.size.width : vertical ? r.size.height : r.size.width;
  const R = ductBendRadius(r, w);
  if (R <= 0) return C_VEIOS * fa;
  return interp(redondo ? CURVA_CIRC : CURVA_RET, R / w) * fa;
}

/** Derivação: coeficiente do ramal (sobre a pressão dinâmica do ramal) com Vb/Vc = 1. */
const C_RAMAL: Record<DuctBranch | "reto", number> = {
  "boca-de-lobo": 0.6,
  te: 0.45,
  divisao: 0.3,
  reto: 1,
};

/** Perda no ramal da derivação (Pa): cresce quando o ramal é mais lento que o tronco. */
export function perdaRamal(
  tipo: DuctBranch | "reto",
  vTronco: number,
  vRamal: number,
): number {
  const vb = Math.max(vRamal, 0.05);
  const k = C_RAMAL[tipo] * (0.5 + 0.5 * (vTronco / vb) ** 2);
  return k * pressaoDinamica(vb);
}

/** Perda na passagem reta da derivação (Pa): 0,4 · ρ(Vc − Vs)²/2. */
export const perdaPassagem = (vTronco: number, vSegue: number) =>
  0.4 * pressaoDinamica(vTronco - vSegue);

/** Redução no sentido do ar: contração 0,05 · pd(saída); expansão 0,7 · ρ(V1 − V2)²/2 (inclinação até 30°). */
export function perdaReducao(vEntra: number, vSai: number): number {
  return vSai >= vEntra
    ? 0.05 * pressaoDinamica(vSai)
    : 0.7 * pressaoDinamica(vEntra - vSai);
}

// ---------- Rede ----------

type Papel = "equipamento" | "difusor" | "grelha" | "exaustor";
function papelDe(p: PlacedPoint): Papel | null {
  const def = COMPONENT_BY_ID[p.componentId];
  if (!def) return null;
  const f = HVAC_BY_ID[p.componentId];
  if (f)
    return f.kind === "dutado" ||
      f.kind === "pisoDuto" ||
      f.kind === "teto" ||
      f.kind === "teto4" ||
      f.kind === "piso"
      ? "equipamento"
      : null;
  if (def.ifcType === "IFCFAN") return "exaustor";
  if (
    def.ifcType === "IFCUNITARYEQUIPMENT" ||
    def.ifcType === "IFCAIRTOAIRHEATRECOVERY"
  )
    return "equipamento";
  if (def.ifcType !== "IFCAIRTERMINAL") return null;
  const txt = `${def.label} ${def.predefinedType ?? ""}`.toLowerCase();
  return /grille|grelha|retorno|return|exaust/.test(txt) ? "grelha" : "difusor";
}
const numParam = (p: PlacedPoint, nome: string): number | null => {
  const v = Number(String(p.params?.[nome] ?? "").replace(",", "."));
  return Number.isFinite(v) && v > 0 ? v : null;
};

/** A ponta do duto chega ao ponto: dentro dele, ou sobre ele (difusor no forro) a até 0,6 m. */
function chegaNoPonto(e: Vec3, p: PlacedPoint): boolean {
  const def = COMPONENT_BY_ID[p.componentId];
  if (!def) return false;
  const o = pointOBB(p, def);
  const q: Vec3 = [e[0] - o.center[0], e[1] - o.center[1], e[2] - o.center[2]];
  const lx = Math.abs(q[0] * o.axes[0][0] + q[2] * o.axes[0][2]);
  const lz = Math.abs(q[0] * o.axes[2][0] + q[2] * o.axes[2][2]);
  // Equipamento: o duto pode encostar na face (colarinho) a até 0,1 m.
  const tol = def.ifcType === "IFCAIRTERMINAL" ? 0.02 : 0.1;
  if (lx > o.half[0] + tol || lz > o.half[2] + tol) return false;
  return (
    Math.abs(q[1]) <= o.half[1] + (def.ifcType === "IFCAIRTERMINAL" ? 0.6 : tol)
  );
}

interface Aresta {
  id: number;
  run: Run;
  a: string;
  b: string;
  s0: number;
  s1: number;
}

export type SistemaAr = "insuflamento" | "retorno" | "exaustao";

export interface ConexaoPerda {
  tipo: "curva" | "derivacao" | "passagem" | "reducao" | "terminal";
  descricao: string;
  pa: number;
}

export interface TrechoPerda {
  runId: number;
  tag: string;
  rede: number;
  vazao: number;
  velocidade: number;
  /** Perda por atrito (Pa/m). */
  paM: number;
  comprimento: number;
  atrito: number;
  /** Curvas no trecho e conexões na saída dele (derivação, redução, terminal). */
  conexoes: ConexaoPerda[];
  /** Pressão estática do início do trecho até o fim dele (Pa). */
  total: number;
  /** No caminho crítico da rede. */
  critico: boolean;
  /** Termina num difusor ou grelha. */
  ramalFinal: boolean;
  bitola: string;
  sugerida: string | null;
  avisos: string[];
}

export interface TerminalPerda {
  pointId: number;
  tag: string;
  vazao: number;
  /** Perda do equipamento até o terminal, com ele (Pa). */
  perda: number;
  /** Pressão a dissipar no registro para equilibrar com o caminho crítico (Pa). */
  excesso: number;
}

export interface RedePerda {
  indice: number;
  sistema: SistemaAr;
  origem: string;
  origemId: number | null;
  vazao: number;
  /** Perda no caminho crítico (pressão estática externa necessária, Pa). */
  perda: number;
  critico: string;
  disponivel: number | null;
  terminais: TerminalPerda[];
  avisos: string[];
}

export interface ResultadoPerda {
  redes: RedePerda[];
  trechos: TrechoPerda[];
  avisos: string[];
}

const chave = (p: Vec3) => p.map((v) => Math.round(v * 100)).join(",");
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];

export function perdaDeCarga(
  runs: Run[],
  points: PlacedPoint[],
  parametros: Partial<ParametrosPerda> = {},
): ResultadoPerda {
  const P = { ...PARAMETROS_PERDA, ...parametros };
  const dutos = runs.filter((r) => isDuctRun(r) && r.vertices.length >= 2);
  const avisos: string[] = [];
  const pontos = points.filter((p) => papelDe(p));
  const noPonto = new Map<string, PlacedPoint>();
  const posNo = new Map<string, Vec3>();
  const noDaPonta = (e: Vec3): string => {
    const pt = pontos.find((p) => chegaNoPonto(e, p));
    if (pt) {
      const n = `P${pt.id}`;
      noPonto.set(n, pt);
      posNo.set(n, pt.position);
      return n;
    }
    const k = chave(e);
    if (!posNo.has(k)) posNo.set(k, e);
    return k;
  };
  // Derivações: ponta de um trecho no meio de outro.
  const cortes = new Map<number, Vec3[]>();
  for (const r of dutos)
    for (const e of [r.vertices[0], r.vertices[r.vertices.length - 1]]) {
      const hit = nearestRun(e, dutos, 0.01, r.id);
      if (!hit) continue;
      const host = dutos.find((x) => x.id === hit.runId)!;
      const pontas = [
        host.vertices[0],
        host.vertices[host.vertices.length - 1],
      ];
      if (pontas.some((x) => Math.hypot(...sub(x, hit.point)) < 0.01)) continue;
      cortes.set(host.id, [...(cortes.get(host.id) ?? []), hit.point]);
    }
  const arestas: Aresta[] = [];
  const compr = (r: Run) => runSegments(r).reduce((s, x) => s + x.length, 0);
  for (const r of dutos) {
    const L = compr(r);
    const cs = (cortes.get(r.id) ?? [])
      .map((p) => ({ p, s: distanceAlongRun(r, p) }))
      .sort((x, y) => x.s - y.s);
    const paradas = [
      { n: noDaPonta(r.vertices[0]), s: 0 },
      ...cs.map((c) => ({ n: noDaPonta(c.p), s: c.s })),
      { n: noDaPonta(r.vertices[r.vertices.length - 1]), s: L },
    ];
    for (let i = 0; i + 1 < paradas.length; i++)
      if (
        paradas[i].n !== paradas[i + 1].n &&
        paradas[i + 1].s - paradas[i].s > 1e-4
      )
        arestas.push({
          id: arestas.length,
          run: r,
          a: paradas[i].n,
          b: paradas[i + 1].n,
          s0: paradas[i].s,
          s1: paradas[i + 1].s,
        });
  }
  const adj = new Map<string, Aresta[]>();
  for (const e of arestas)
    for (const n of [e.a, e.b]) {
      let l = adj.get(n);
      if (!l) adj.set(n, (l = []));
      l.push(e);
    }
  const outro = (e: Aresta, n: string) => (e.a === n ? e.b : e.a);
  /** Direção do ar saindo do nó `n` pela aresta. */
  const dirSaindo = (e: Aresta, n: string): Vec3 => {
    if (e.a === n) return pointAlongRun(e.run, Math.min(e.s1, e.s0 + 0.02)).dir;
    return neg(pointAlongRun(e.run, Math.max(e.s0, e.s1 - 0.02)).dir);
  };
  // Curvas de cada trecho, pela posição ao longo dele.
  const curvas = new Map<
    number,
    { s: number; angulo: number; vertical: boolean }[]
  >();
  for (const f of runFittings(runs)) {
    if (f.kind !== "curva" || f.secondary) continue;
    const r = dutos.find((x) => x.id === f.runId);
    if (!r) continue;
    const s = distanceAlongRun(r, f.position);
    const antes = pointAlongRun(r, Math.max(0, s - 0.05)).dir;
    const depois = pointAlongRun(r, s + 0.05).dir;
    const vertical = Math.abs(antes[1]) > 0.5 || Math.abs(depois[1]) > 0.5;
    let l = curvas.get(r.id);
    if (!l) curvas.set(r.id, (l = []));
    l.push({ s, angulo: f.angle, vertical });
  }

  const redes: RedePerda[] = [];
  const trechos = new Map<number, TrechoPerda>();
  const usadas = new Set<number>();
  // Origens: equipamentos e exaustores ligados aos dutos; sem eles, a ponta livre do maior duto.
  const origens: string[] = [...noPonto.entries()]
    .filter(
      ([n, p]) =>
        adj.has(n) &&
        (papelDe(p) === "equipamento" || papelDe(p) === "exaustor"),
    )
    .map(([n]) => n);
  for (;;) {
    const restantes = arestas.filter((e) => !usadas.has(e.id));
    if (!restantes.length) break;
    // Componentes sem equipamento: começa pela ponta livre do maior duto.
    if (
      !origens.some((n) => (adj.get(n) ?? []).some((e) => !usadas.has(e.id)))
    ) {
      const maior = restantes.reduce((a, b) =>
        secaoDuto(b.run).area > secaoDuto(a.run).area ? b : a,
      );
      const livre =
        [maior.a, maior.b].find(
          (n) => (adj.get(n) ?? []).length === 1 && !noPonto.has(n),
        ) ?? maior.a;
      origens.push(livre);
      avisos.push(
        `Rede do duto ${maior.run.tag} sem evaporadora ou ventilador ligado: a origem é a ponta livre do maior duto.`,
      );
    }
    const raiz = origens.find((n) =>
      (adj.get(n) ?? []).some((e) => !usadas.has(e.id)),
    )!;
    // Uma rede por saída da origem (a dutada tem insuflamento e retorno).
    for (const e0 of (adj.get(raiz) ?? []).filter((e) => !usadas.has(e.id))) {
      if (usadas.has(e0.id)) continue;
      const pai = new Map<string, Aresta | null>([[raiz, null]]);
      const ordem: string[] = [];
      const primeiro = outro(e0, raiz);
      pai.set(primeiro, e0);
      usadas.add(e0.id);
      ordem.push(primeiro);
      let anel = false;
      for (let i = 0; i < ordem.length; i++) {
        const n = ordem[i];
        if (
          noPonto.has(n) &&
          papelDe(noPonto.get(n)!) !== "difusor" &&
          papelDe(noPonto.get(n)!) !== "grelha"
        )
          continue;
        for (const e of adj.get(n) ?? []) {
          if (usadas.has(e.id)) continue;
          const m = outro(e, n);
          usadas.add(e.id);
          if (pai.has(m)) {
            anel = true;
            continue;
          }
          pai.set(m, e);
          ordem.push(m);
        }
      }
      const indice = redes.length;
      const rAvisos: string[] = [];
      if (anel)
        rAvisos.push(
          "A rede tem um anel fechado; o cálculo considera só um caminho até cada ponto.",
        );
      // Vazão a jusante de cada nó (pós-ordem) e terminais.
      const vaz = new Map<string, number>();
      const filhos = (n: string) =>
        (adj.get(n) ?? []).filter(
          (e) => pai.get(outro(e, n)) === e && outro(e, n) !== raiz,
        );
      let nDif = 0;
      let nGre = 0;
      for (let i = ordem.length - 1; i >= 0; i--) {
        const n = ordem[i];
        const pt = noPonto.get(n);
        let v = 0;
        if (pt) {
          const pp = papelDe(pt);
          if (pp === "difusor" || pp === "grelha") {
            const q = numParam(pt, "Vazão");
            if (!q) rAvisos.push(`${pt.tag}: informe a vazão.`);
            v = q ?? 0;
            if (pp === "difusor") nDif++;
            else nGre++;
          }
        }
        for (const e of filhos(n)) v += vaz.get(outro(e, n)) ?? 0;
        vaz.set(n, v);
      }
      const ptRaiz = noPonto.get(raiz) ?? null;
      const sistema: SistemaAr =
        ptRaiz && papelDe(ptRaiz) === "exaustor"
          ? "exaustao"
          : nGre > nDif
            ? "retorno"
            : "insuflamento";
      const supply = sistema === "insuflamento";
      const vel = (e: Aresta) => {
        const n = pai.get(e.a) === e ? e.a : e.b;
        return atritoDuto(e.run, vaz.get(n) ?? 0).v;
      };
      // Perda acumulada da origem até cada nó (pressão estática perdida).
      const acum = new Map<string, number>([[raiz, 0]]);
      const terminais: TerminalPerda[] = [];
      for (const n of ordem) {
        const e = pai.get(n)!;
        const cima = outro(e, n);
        const q = vaz.get(n) ?? 0;
        const at = atritoDuto(e.run, q);
        const L = e.s1 - e.s0;
        const conexoes: ConexaoPerda[] = [];
        for (const c of curvas.get(e.run.id) ?? [])
          if (c.s > e.s0 + 1e-3 && c.s < e.s1 - 1e-3) {
            const k = coefCurva(e.run, c.angulo, c.vertical);
            conexoes.push({
              tipo: "curva",
              descricao: `Curva ${Math.round(c.angulo)}° (C ${k.toFixed(2)})`,
              pa: k * pressaoDinamica(at.v),
            });
          }
        // Conexão na entrada do trecho (no nó de cima): derivação ou redução.
        const pe = pai.get(cima);
        if (pe) {
          const irmaos = filhos(cima);
          const vC = vel(pe);
          const dC = neg(dirSaindo(pe, cima));
          if (irmaos.length >= 2) {
            // O que segue é o mais alinhado com o tronco; os outros são ramais.
            const segue = irmaos.reduce((a, b) =>
              dot(dirSaindo(b, cima), dC) > dot(dirSaindo(a, cima), dC) ? b : a,
            );
            const alinhado = dot(dirSaindo(segue, cima), dC) > 0.7;
            if (alinhado && segue === e)
              conexoes.push({
                tipo: "passagem",
                descricao: "Derivação, passagem reta",
                pa: perdaPassagem(vC, at.v),
              });
            else {
              const m = ductModelOf(e.run);
              const tipo: DuctBranch | "reto" = m?.derivacao ?? "reto";
              const rot =
                tipo === "boca-de-lobo"
                  ? "boca de lobo"
                  : tipo === "te"
                    ? "tê com raio"
                    : tipo === "divisao"
                      ? "divisão"
                      : "tê reto";
              conexoes.push({
                tipo: "derivacao",
                descricao: `Derivação, ramal (${rot})`,
                pa: perdaRamal(tipo, vC, at.v),
              });
            }
          } else if (
            Math.abs(secaoDuto(pe.run).area - secaoDuto(e.run).area) > 1e-4
          ) {
            const [v1, v2] = supply ? [vC, at.v] : [at.v, vC];
            conexoes.push({
              tipo: "reducao",
              descricao:
                v2 > v1 ? "Redução (contração)" : "Ampliação (expansão)",
              pa: perdaReducao(v1, v2),
            });
          }
        }
        const pt = noPonto.get(n);
        const pp = pt ? papelDe(pt) : null;
        const ramalFinal = pp === "difusor" || pp === "grelha";
        if (pt && ramalFinal) {
          const t =
            numParam(pt, PARAM_PERDA.terminal) ??
            (pp === "difusor" ? P.difusorPa : P.grelhaPa);
          conexoes.push({
            tipo: "terminal",
            descricao: `${pt.tag} (${pp === "difusor" ? "difusor" : "grelha"})`,
            pa: t,
          });
        }
        const atrito = at.paM * L;
        const total = atrito + conexoes.reduce((s, c) => s + c.pa, 0);
        acum.set(n, (acum.get(cima) ?? 0) + total);
        if (pt && ramalFinal)
          terminais.push({
            pointId: pt.id,
            tag: pt.tag,
            vazao: q,
            perda: acum.get(n)!,
            excesso: 0,
          });
        const tAvisos: string[] = [];
        const vMax = ramalFinal ? P.vRamal : P.vPrincipal;
        if (at.v > vMax) tAvisos.push(`velocidade acima de ${vMax} m/s`);
        // Um trecho pode ter várias arestas (derivações no meio): soma o comprimento e as perdas.
        const ant = trechos.get(e.run.id);
        if (ant && ant.rede === indice) {
          ant.comprimento += L;
          ant.atrito += atrito;
          ant.conexoes.push(...conexoes);
          ant.total += total;
          if (q > ant.vazao) {
            ant.vazao = q;
            ant.velocidade = at.v;
            ant.paM = at.paM;
          }
          ant.ramalFinal ||= ramalFinal;
          for (const a of tAvisos)
            if (!ant.avisos.includes(a)) ant.avisos.push(a);
        } else
          trechos.set(e.run.id, {
            runId: e.run.id,
            tag: e.run.tag,
            rede: indice,
            vazao: q,
            velocidade: at.v,
            paM: at.paM,
            comprimento: L,
            atrito,
            conexoes,
            total,
            critico: false,
            ramalFinal,
            bitola: e.run.size.label,
            sugerida: null,
            avisos: tAvisos,
          });
      }
      if (!terminais.length) {
        rAvisos.push("Nenhum difusor ou grelha ligado a esta rede.");
      }
      const critico = terminais.reduce<TerminalPerda | null>(
        (a, b) => (!a || b.perda > a.perda ? b : a),
        null,
      );
      for (const t of terminais) t.excesso = (critico?.perda ?? 0) - t.perda;
      // Caminho crítico: sobe do terminal crítico até a origem.
      if (critico)
        for (
          let n: string | undefined = `P${critico.pointId}`;
          n && n !== raiz;
        ) {
          const e: Aresta | null | undefined = pai.get(n);
          if (!e) break;
          const t = trechos.get(e.run.id);
          if (t) t.critico = true;
          n = outro(e, n);
        }
      const disp = ptRaiz ? numParam(ptRaiz, PARAM_PERDA.disponivel) : null;
      if (critico && disp != null && critico.perda > disp)
        rAvisos.push(
          `A perda no caminho crítico (${Math.round(critico.perda)} Pa) passa da pressão disponível de ${ptRaiz!.tag} (${Math.round(disp)} Pa).`,
        );
      redes.push({
        indice,
        sistema,
        origem: ptRaiz?.tag ?? "ponta livre",
        origemId: ptRaiz?.id ?? null,
        vazao: vaz.get(primeiro) ?? 0,
        perda: critico?.perda ?? 0,
        critico: critico?.tag ?? "",
        disponivel: disp,
        terminais: terminais.sort((a, b) => b.perda - a.perda),
        avisos: rAvisos,
      });
    }
  }
  // Bitola sugerida: atrito alvo e velocidade máxima, mantendo a altura disponível (retangular).
  for (const t of trechos.values()) {
    const r = dutos.find((x) => x.id === t.runId)!;
    t.sugerida = bitolaSugerida(
      r,
      t.vazao,
      t.ramalFinal ? P.vRamal : P.vPrincipal,
      P.atritoAlvo,
    );
    if (t.sugerida === t.bitola) t.sugerida = null;
  }
  return { redes, trechos: [...trechos.values()], avisos };
}

/** Menor bitola do tipo com atrito ≤ alvo e velocidade ≤ máxima (retangular: até a altura atual, razão ≤ 4). */
export function bitolaSugerida(
  r: Run,
  vazao: number,
  vMax: number,
  alvo: number,
): string | null {
  const t = RUN_TYPE_BY_ID[r.typeId];
  if (!t || vazao <= 0) return null;
  const cand = t.sizes.filter((s) => {
    if (t.profile === "circular") return true;
    const a = Math.max(s.width, s.height) / Math.min(s.width, s.height);
    return s.height <= r.size.height && a <= 4;
  });
  let best: RunSize | null = null;
  let bestA = Infinity;
  for (const s of cand) {
    const at = atritoDuto(r, vazao, s);
    if (at.v > vMax || at.paM > alvo) continue;
    const A = secaoDuto(r, s).area;
    if (A < bestA) {
      bestA = A;
      best = s;
    }
  }
  return best?.label ?? null;
}

/** Mudanças nos trechos: resultados nos parâmetros e, se pedido, as bitolas sugeridas. */
export function aplicarPerda(
  res: ResultadoPerda,
  runs: Run[],
  bitolas: boolean,
): Map<number, { size?: RunSize; params: Record<string, string | number> }> {
  const out = new Map<
    number,
    { size?: RunSize; params: Record<string, string | number> }
  >();
  for (const t of res.trechos) {
    const r = runs.find((x) => x.id === t.runId);
    if (!r) continue;
    const size =
      bitolas && t.sugerida
        ? RUN_TYPE_BY_ID[r.typeId]?.sizes.find((s) => s.label === t.sugerida)
        : undefined;
    const at = size
      ? atritoDuto(r, t.vazao, size)
      : { v: t.velocidade, paM: t.paM };
    out.set(t.runId, {
      size,
      params: {
        [PARAM_RESULTADO.vazao]: Math.round(t.vazao),
        [PARAM_RESULTADO.velocidade]: Math.round(at.v * 100) / 100,
        [PARAM_RESULTADO.atrito]: Math.round(at.paM * 100) / 100,
      },
    });
  }
  return out;
}
