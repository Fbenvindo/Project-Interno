// Rede frigorífica de VRF: topologia (condensadora → refnets → evaporadoras), dimensionamento
// pelo índice de capacidade a jusante e verificação dos limites (tabelas em frigoCatalog.ts).
import { HVAC_BY_ID, hvacPortWorld } from "./hvac";
import { COMPONENT_BY_ID } from "./library";
import { endInPoint, type PlacedPoint } from "./points";
import { distance, nearestRun, runSegments, type Run } from "./runs";
import type { Vec3 } from "./types";
import {
  EQUIVALENTE,
  indiceDeBtu,
  indiceDeHp,
  isFrigoRun,
  LIMITES,
  parEntreRefnets,
  parEvaporadora,
  parLabel,
  parPrincipal,
  parSize,
  refnetColetor,
  refnetJunta,
  refnetPrimeira,
  type FuncaoTrecho,
  FUNCAO_LABEL,
  FRIGO_PARAM,
  type Par,
} from "./frigoCatalog";

export * from "./frigoCatalog";

// ---- Topologia e dimensionamento -------------------------------------------------------

export interface TrechoFrigo {
  runId: number;
  tag: string;
  funcao: FuncaoTrecho;
  indice: number;
  par: Par;
  atual: string;
  comprimento: number;
  /** Junta refnet na derivação em que este trecho nasce (tê no meio de outro trecho). */
  refnet?: string;
}

export interface SistemaFrigo {
  condensadora: string;
  hp: number;
  indiceInstalado: number;
  razao: number;
  evaporadoras: number;
  total: number;
  maiorReal: number;
  /** Maior comprimento equivalente (real + juntas refnet 0,5 m + coletores 1 m). */
  maiorEquivalente: number;
  aposPrimeiroRefnet: number;
  desnivelAcima: number;
  desnivelAbaixo: number;
  entreEvaporadoras: number;
  refnets: { local: string; modelo: string; indice: number }[];
  coletores: { pointId: number; tag: string; modelo: string; indice: number }[];
  avisos: string[];
}

export interface ResultadoFrigo {
  sistemas: SistemaFrigo[];
  trechos: TrechoFrigo[];
  avisos: string[];
}

type Papel = "condensadora" | "evaporadora" | "coletor" | "caixa";
function papelDe(p: PlacedPoint): Papel | null {
  const f = HVAC_BY_ID[p.componentId];
  if (!f) return null;
  if (f.kind === "condVrf" || f.kind === "condSplit") return "condensadora";
  if (f.kind === "refnetColetor") return "coletor";
  if (f.kind === "caixaSplit") return "caixa";
  if (f.ifcType === "IFCUNITARYEQUIPMENT") return "evaporadora";
  return null;
}
const numParam = (p: PlacedPoint, name: string, def: number) => {
  const v = Number(p.params?.[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};
export const indiceDoPonto = (p: PlacedPoint) => {
  const btu = numParam(p, "Capacidade", 0);
  return btu ? indiceDeBtu(btu) : 0;
};

interface Aresta {
  runId: number;
  a: string;
  b: string;
  len: number;
  /** Posição ao longo do trecho (m) do início da aresta, para ordenar. */
  s0: number;
}

/** Comprimento ao longo do trecho até o ponto mais próximo de `p`. */
function along(run: Run, p: Vec3): number {
  let acc = 0;
  let best = Infinity;
  let at = 0;
  for (const sg of runSegments(run)) {
    const d: Vec3 = [
      sg.end[0] - sg.start[0],
      sg.end[1] - sg.start[1],
      sg.end[2] - sg.start[2],
    ];
    const L = sg.length || 1e-9;
    let t =
      ((p[0] - sg.start[0]) * d[0] +
        (p[1] - sg.start[1]) * d[1] +
        (p[2] - sg.start[2]) * d[2]) /
      (L * L);
    t = Math.max(0, Math.min(1, t));
    const q: Vec3 = [
      sg.start[0] + d[0] * t,
      sg.start[1] + d[1] * t,
      sg.start[2] + d[2] * t,
    ];
    const dist = distance(p, q);
    if (dist < best) {
      best = dist;
      at = acc + t * sg.length;
    }
    acc += sg.length;
  }
  return at;
}
const key = (p: Vec3) => p.map((v) => Math.round(v * 100)).join(",");

/**
 * Dimensiona as redes frigoríficas: monta a árvore a partir de cada condensadora, soma os índices
 * das evaporadoras a jusante de cada trecho e escolhe o par de tubos e as juntas refnet.
 */
export function dimensionarFrigo(
  runs: Run[],
  points: PlacedPoint[],
): ResultadoFrigo {
  const fr = runs.filter(isFrigoRun);
  const avisos: string[] = [];
  const nodePoint = new Map<string, PlacedPoint>();
  const nodePos = new Map<string, Vec3>();
  const pointNode = (p: PlacedPoint) => `P${p.id}`;
  const equip = points.filter((p) => papelDe(p));
  const portas = new Map(
    equip.map((p) => [p.id, hvacPortWorld(p)?.point ?? null]),
  );
  const nodeOfEnd = (e: Vec3): string => {
    const pt =
      equip.find((p) => endInPoint(e, p, COMPONENT_BY_ID[p.componentId])) ??
      equip.find((p) => {
        const q = portas.get(p.id);
        return q != null && distance(q, e) < 0.05;
      });
    if (pt) {
      nodePoint.set(pointNode(pt), pt);
      nodePos.set(pointNode(pt), pt.position);
      return pointNode(pt);
    }
    const k = key(e);
    if (!nodePos.has(k)) nodePos.set(k, e);
    return k;
  };
  // Derivações: ponta de um trecho no meio de outro.
  const breaks = new Map<number, Vec3[]>();
  for (const r of fr)
    for (const e of [r.vertices[0], r.vertices[r.vertices.length - 1]]) {
      if (!e) continue;
      const hit = nearestRun(e, fr, 0.005, r.id);
      if (!hit) continue;
      const host = fr.find((x) => x.id === hit.runId)!;
      const ends = [host.vertices[0], host.vertices[host.vertices.length - 1]];
      if (ends.some((x) => distance(x, hit.point) < 0.005)) continue;
      breaks.set(host.id, [...(breaks.get(host.id) ?? []), e]);
    }
  const arestas: Aresta[] = [];
  const runLen = new Map<number, number>();
  for (const r of fr) {
    if (r.vertices.length < 2) continue;
    const total = runSegments(r).reduce((s, x) => s + x.length, 0);
    runLen.set(r.id, total);
    const cuts = (breaks.get(r.id) ?? [])
      .map((p) => ({ p, s: along(r, p) }))
      .sort((x, y) => x.s - y.s);
    const first = r.vertices[0];
    const last = r.vertices[r.vertices.length - 1];
    const stops = [
      { n: nodeOfEnd(first), s: 0 },
      ...cuts.map((c) => ({ n: nodeOfEnd(c.p), s: c.s })),
      { n: nodeOfEnd(last), s: total },
    ];
    for (let i = 0; i + 1 < stops.length; i++)
      if (stops[i].n !== stops[i + 1].n)
        arestas.push({
          runId: r.id,
          a: stops[i].n,
          b: stops[i + 1].n,
          len: stops[i + 1].s - stops[i].s,
          s0: stops[i].s,
        });
  }
  // Caixa de ligação do split: ligada à evaporadora mais próxima (até 2,5 m), pelo trecho curto
  // que sai da parede atrás da unidade.
  for (const cx of equip.filter((p) => papelDe(p) === "caixa")) {
    const n = pointNode(cx);
    if (!nodePos.has(n)) continue;
    let best: PlacedPoint | null = null;
    let bd = 2.5;
    for (const ev of equip.filter((p) => papelDe(p) === "evaporadora")) {
      const d = distance(ev.position, cx.position);
      if (d < bd) {
        bd = d;
        best = ev;
      }
    }
    if (!best) continue;
    const m = pointNode(best);
    nodePoint.set(m, best);
    nodePos.set(m, best.position);
    arestas.push({ runId: -cx.id - 1e6, a: n, b: m, len: bd, s0: 0 });
  }
  const adj = new Map<string, Aresta[]>();
  for (const e of arestas) {
    adj.set(e.a, [...(adj.get(e.a) ?? []), e]);
    adj.set(e.b, [...(adj.get(e.b) ?? []), e]);
  }
  const other = (e: Aresta, n: string) => (e.a === n ? e.b : e.a);

  const sistemas: SistemaFrigo[] = [];
  const trechoMap = new Map<number, TrechoFrigo>();
  const runById = new Map(fr.map((r) => [r.id, r]));

  for (const cond of equip.filter((p) => papelDe(p) === "condensadora")) {
    const root = pointNode(cond);
    if (!adj.has(root)) continue;
    const hp = numParam(cond, "Capacidade", 10);
    const sysAvisos: string[] = [];
    // Árvore (BFS) a partir da condensadora.
    const parent = new Map<string, Aresta | null>([[root, null]]);
    const dist = new Map<string, number>([[root, 0]]);
    const order: string[] = [root];
    for (let i = 0; i < order.length; i++) {
      const n = order[i];
      for (const e of adj.get(n) ?? []) {
        const m = other(e, n);
        if (parent.has(m)) continue;
        parent.set(m, e);
        dist.set(m, dist.get(n)! + e.len);
        order.push(m);
      }
    }
    const naComp = new Set(order);
    if (arestas.filter((e) => naComp.has(e.a)).length > order.length - 1)
      sysAvisos.push(
        "A rede tem um anel fechado: a rede frigorífica deve ser em árvore.",
      );
    // Índice a jusante de cada nó (pós-ordem).
    const idx = new Map<string, number>();
    const evaps: PlacedPoint[] = [];
    for (let i = order.length - 1; i >= 0; i--) {
      const n = order[i];
      const pt = nodePoint.get(n);
      let v = 0;
      if (pt && papelDe(pt) === "evaporadora") {
        v = indiceDoPonto(pt);
        if (!v)
          sysAvisos.push(
            `${pt.tag}: informe a capacidade (BTU/h) para obter o índice.`,
          );
        evaps.push(pt);
      }
      if (pt && papelDe(pt) === "condensadora" && n !== root)
        sysAvisos.push(`${pt.tag}: duas condensadoras na mesma rede.`);
      for (const e of adj.get(n) ?? [])
        if (parent.get(other(e, n)) === e) v += idx.get(other(e, n)) ?? 0;
      idx.set(n, v);
    }
    const filhos = (n: string) =>
      (adj.get(n) ?? []).filter((e) => parent.get(other(e, n)) === e);
    // Primeiro refnet: o primeiro nó com mais de um filho descendo pela linha principal.
    let primeiro: string | null = null;
    for (let n = root; ; ) {
      const f = filhos(n);
      if (f.length !== 1) {
        primeiro = f.length > 1 && n !== root ? n : null;
        break;
      }
      n = other(f[0], n);
    }
    // Refnets (nós de derivação que não são equipamento) e coletores.
    const refnets: SistemaFrigo["refnets"] = [];
    const coletores: SistemaFrigo["coletores"] = [];
    const refnetNoNo = new Map<string, string>();
    for (const n of order) {
      const f = filhos(n);
      const pt = nodePoint.get(n);
      if (pt && papelDe(pt) === "coletor") {
        coletores.push({
          pointId: pt.id,
          tag: pt.tag,
          modelo: refnetColetor(idx.get(n)!, f.length),
          indice: idx.get(n)!,
        });
        if (f.length > 8)
          sysAvisos.push(`${pt.tag}: o coletor tem no máximo 8 saídas.`);
        continue;
      }
      if (pt || f.length < 2) continue;
      if (f.length > 2)
        sysAvisos.push(
          "Derivação com mais de dois ramais no mesmo ponto: use um coletor refnet.",
        );
      const modelo =
        n === primeiro
          ? (() => {
              const a = refnetPrimeira(hp);
              const b = refnetJunta(idx.get(n)!);
              return a > b ? a : b;
            })()
          : refnetJunta(idx.get(n)!);
      refnetNoNo.set(n, modelo);
      refnets.push({ local: n, modelo, indice: idx.get(n)! });
    }
    // Pares por aresta; o trecho fica com a maior exigência (a parte de montante).
    const principal = parPrincipal(hp);
    const porTrecho = new Map<
      number,
      {
        e: Aresta;
        up: string;
        down: string;
        par: Par;
        funcao: FuncaoTrecho;
        indice: number;
      }[]
    >();
    for (const n of order) {
      const e = parent.get(n);
      if (!e) continue;
      const up = other(e, n);
      const pt = nodePoint.get(n);
      const indice = idx.get(n)!;
      // Linha principal: da condensadora até o primeiro refnet.
      let ehPrincipal = true;
      for (let m = up; m !== root; m = other(parent.get(m)!, m))
        if (filhos(m).length > 1 || nodePoint.has(m)) {
          ehPrincipal = false;
          break;
        }
      if (!runById.has(e.runId)) continue;
      const funcao: FuncaoTrecho = ehPrincipal
        ? "principal"
        : pt && (papelDe(pt) === "evaporadora" || papelDe(pt) === "caixa")
          ? "evaporadora"
          : "entre-refnets";
      let par =
        funcao === "principal"
          ? principal
          : funcao === "evaporadora"
            ? parEvaporadora(indice)
            : parEntreRefnets(indice);
      // Entre refnets nunca maior que a linha principal.
      if (funcao === "entre-refnets" && par.gas > principal.gas)
        par = principal;
      porTrecho.set(e.runId, [
        ...(porTrecho.get(e.runId) ?? []),
        { e, up, down: n, par, funcao, indice },
      ]);
    }
    for (const [runId, partes] of porTrecho) {
      const r = runById.get(runId)!;
      partes.sort((x, y) => y.indice - x.indice || y.par.gas - x.par.gas);
      const top = partes[0];
      const distintos = new Set(partes.map((x) => parLabel(x.par)));
      if (distintos.size > 1)
        sysAvisos.push(
          `${r.tag}: passa por refnet(s) e pede bitolas diferentes (${[...distintos].join(", ")}); divida o trecho nos refnets para reduzir a bitola a jusante.`,
        );
      // Refnet onde o trecho nasce: a ponta de montante cai no meio de outro trecho.
      const upEnd = top.up;
      const ramal = refnetNoNo.get(upEnd);
      const comeca = [r.vertices[0], r.vertices[r.vertices.length - 1]].some(
        (v) => key(v) === upEnd,
      );
      trechoMap.set(runId, {
        runId,
        tag: r.tag,
        funcao: top.funcao,
        indice: top.indice,
        par: top.par,
        atual: r.size.label,
        comprimento: runLen.get(runId) ?? 0,
        refnet:
          ramal && comeca && nearestRun(nodePos.get(upEnd)!, fr, 0.005, r.id)
            ? ramal
            : undefined,
      });
    }
    // Comprimento equivalente: soma 0,5 m por junta refnet e 1 m por coletor no caminho.
    const eq = new Map<string, number>([[root, 0]]);
    const coletorNo = new Set(
      order.filter((n) => {
        const q = nodePoint.get(n);
        return q && papelDe(q) === "coletor";
      }),
    );
    for (const n of order.slice(1)) {
      const e = parent.get(n)!;
      const up = other(e, n);
      const extra = refnetNoNo.has(up)
        ? EQUIVALENTE.junta
        : coletorNo.has(up)
          ? EQUIVALENTE.coletor
          : 0;
      eq.set(n, eq.get(up)! + e.len + extra);
    }
    // Comprimentos e desníveis.
    const total = [...porTrecho.keys()].reduce(
      (s, id) => s + (runLen.get(id) ?? 0),
      0,
    );
    const ds = evaps.map((p) => dist.get(pointNode(p)) ?? 0);
    const maiorReal = Math.max(0, ...ds);
    const maiorEquivalente = Math.max(
      0,
      ...evaps.map((p) => eq.get(pointNode(p)) ?? 0),
    );
    const aposPrimeiro = primeiro
      ? Math.max(
          0,
          ...evaps.map(
            (p) => (dist.get(pointNode(p)) ?? 0) - dist.get(primeiro!)!,
          ),
        )
      : 0;
    const ys = evaps.map((p) => p.position[1]);
    const yc = cond.position[1];
    const desnivelAcima = Math.max(0, ...ys.map((y) => yc - y));
    const desnivelAbaixo = Math.max(0, ...ys.map((y) => y - yc));
    const entreEvap = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
    const indiceInstalado = evaps.reduce((s, p) => s + indiceDoPonto(p), 0);
    const razao = indiceInstalado / indiceDeHp(hp);
    const L = LIMITES;
    const lim = (v: number, max: number, txt: string) =>
      v > max && sysAvisos.push(`${txt}: ${v.toFixed(1)} m (máx. ${max} m).`);
    lim(maiorReal, L.maiorReal, "Maior comprimento real até uma evaporadora");
    lim(
      maiorEquivalente,
      L.maiorEquivalente,
      "Maior comprimento equivalente até uma evaporadora",
    );
    if (maiorEquivalente >= 90)
      sysAvisos.push(
        `Comprimento equivalente ${maiorEquivalente.toFixed(1)} m ≥ 90 m: aumente a bitola da linha principal (gás) conforme o manual da condensadora.`,
      );
    lim(total, L.total, "Comprimento total da rede");
    lim(
      aposPrimeiro,
      L.aposPrimeiroRefnet,
      "Maior comprimento após o primeiro refnet",
    );
    lim(desnivelAcima, L.desnivelAcima, "Desnível com a condensadora acima");
    lim(desnivelAbaixo, L.desnivelAbaixo, "Desnível com a condensadora abaixo");
    lim(entreEvap, L.entreEvaporadoras, "Desnível entre evaporadoras");
    if (evaps.length && (razao < L.razaoMin || razao > L.razaoMax))
      sysAvisos.push(
        `Razão de conexão ${(razao * 100).toFixed(0)}% fora de ${L.razaoMin * 100}–${L.razaoMax * 100}%.`,
      );
    if (!evaps.length) sysAvisos.push("Nenhuma evaporadora ligada à rede.");
    sistemas.push({
      condensadora: cond.tag,
      hp,
      indiceInstalado,
      razao,
      evaporadoras: evaps.length,
      total,
      maiorReal,
      maiorEquivalente,
      aposPrimeiroRefnet: aposPrimeiro,
      desnivelAcima,
      desnivelAbaixo,
      entreEvaporadoras: entreEvap,
      refnets,
      coletores,
      avisos: [...new Set(sysAvisos)],
    });
  }
  const soltos = fr.filter((r) => !trechoMap.has(r.id));
  if (soltos.length)
    avisos.push(
      `Trechos sem ligação a uma condensadora: ${soltos.map((r) => r.tag).join(", ")}.`,
    );
  return { sistemas, trechos: [...trechoMap.values()], avisos };
}

/** Alterações a aplicar nos trechos (tamanho e parâmetros) a partir do dimensionamento. */
export function aplicarFrigo(
  res: ResultadoFrigo,
): Map<number, Partial<Run> & { params: Record<string, string | number> }> {
  const out = new Map<
    number,
    Partial<Run> & { params: Record<string, string | number> }
  >();
  for (const t of res.trechos)
    out.set(t.runId, {
      size: parSize(t.par),
      params: {
        [FRIGO_PARAM.funcao]: FUNCAO_LABEL[t.funcao],
        [FRIGO_PARAM.indice]: t.indice,
        [FRIGO_PARAM.refnet]: t.refnet ?? "",
      },
    });
  return out;
}
