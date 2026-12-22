// Cálculo luminotécnico por ambiente: iluminância no plano de trabalho ponto a ponto (luz direta das
// luminárias do ambiente, pela curva do arquivo fotométrico) mais a parcela refletida estimada
// pelo método do fluxo dividido (refletâncias de teto, paredes e piso), com fator de manutenção.
// Dá Emédia, Emín, U0, W/m² e quantas luminárias do mesmo tipo atenderiam a iluminância pedida.
// É uma estimativa de projeto: confira com o DIALux/Relux antes de emitir.
import type { CoordinateSystem } from "../math";
import type { P2 } from "../plan/section";
import type { PlacedPoint } from "../points";
import {
  perimeter as perimetro,
  pointInPolygon,
  polygonArea,
  type Space,
} from "../spaces";
import type { Vec3 } from "../types";
import { intensidade, type Fotometria } from "./fotometria";

export interface Refletancias {
  teto: number;
  paredes: number;
  piso: number;
}

export interface AmbienteLuz {
  /** Iluminância mantida pedida (lx); ausente = a sugerida pelo nome. */
  lux?: number;
  /** Uniformidade pedida (Emín/Emédia). */
  u0?: number;
  /** Limite de UGR (null = sem exigência). */
  ugr?: number | null;
  /** Altura do plano de trabalho (m). */
  plano?: number;
}

/** Estado gravado no projeto. */
export interface Luminotecnica {
  fotometrias: Fotometria[];
  /** Fator de manutenção (0–1). */
  fm: number;
  refl: Refletancias;
  /** Plano de trabalho padrão (m acima do piso). */
  plano: number;
  /** Por ambiente (GlobalId do IfcSpace). */
  ambientes: Record<string, AmbienteLuz>;
  /** Luz natural (céu encoberto CIE). */
  natural: ParametrosNatural;
}

export interface ParametrosNatural {
  /** Transmissão luminosa do vidro (0–1). */
  tau: number;
  /** Fração de vidro na janela (o resto é caixilho). */
  vidro: number;
  /** Fator de manutenção do vidro (sujeira). */
  sujeira: number;
  /** Refletância do solo externo. */
  solo: number;
  /** Iluminância externa de projeto, céu encoberto (lx). */
  eExt: number;
}

export const NATURAL_PADRAO: ParametrosNatural = {
  tau: 0.7,
  vidro: 0.8,
  sujeira: 0.9,
  solo: 0.2,
  eExt: 10000,
};

export const LUMINOTECNICA_PADRAO: Luminotecnica = {
  fotometrias: [],
  fm: 0.8,
  refl: { teto: 0.7, paredes: 0.5, piso: 0.2 },
  plano: 0.75,
  ambientes: {},
  natural: NATURAL_PADRAO,
};

/** Parâmetro do ponto com o id da fotometria. */
export const PARAM_FOTOMETRIA = "Fotometria";

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Iluminância mantida e uniformidade sugeridas pelo nome do ambiente (NBR ISO/CIE 8995-1 e
 * valores usuais em residências). O usuário confirma ou troca.
 */
export function requisitoDoAmbiente(nome: string): {
  lux: number;
  u0: number;
  fonte: string;
  /** Limite de UGR (EN 12464-1); null = sem exigência (residências). */
  ugr: number | null;
} {
  const t = norm(nome);
  const r = (lux: number, u0: number, fonte: string, ugr: number | null) => ({
    lux,
    u0,
    fonte,
    ugr,
  });
  if (/reuniao|meeting|escritorio|office|estacao de trabalho|coworking/.test(t))
    return r(500, 0.6, "Escritórios", 19);
  if (/sala de aula|\baula\b|classe/.test(t))
    return r(300, 0.6, "Salas de aula", 19);
  if (/laborat/.test(t)) return r(500, 0.6, "Laboratórios", 19);
  if (/cozinha industrial|cozinha restaurante|cocção|coccao|preparo/.test(t))
    return r(500, 0.6, "Cozinhas (restaurante)", 22);
  if (/recepcao|atendimento|balcao/.test(t)) return r(300, 0.6, "Recepção", 22);
  if (/loja|venda|varejo|showroom/.test(t)) return r(300, 0.4, "Lojas", 22);
  if (/restaurante|refeit|salao|cantina/.test(t))
    return r(200, 0.4, "Restaurantes e refeitórios", 22);
  if (/circula|corredor|\bhall\b|passagem|galeria/.test(t))
    return r(100, 0.4, "Circulação", 28);
  if (/escada/.test(t)) return r(150, 0.4, "Escadas", 25);
  if (/banh|\bwc\b|sanit|lavabo|vestiar|ducha/.test(t))
    return r(200, 0.4, "Sanitários e vestiários", 25);
  if (/garagem|estaciona/.test(t)) return r(75, 0.4, "Garagens", 25);
  if (/deposito|almox|\bdml\b|estoque|arquivo morto/.test(t))
    return r(100, 0.4, "Depósitos", 25);
  if (/tecnica|maquinas|\bqgbt\b|\bshaft\b|gerador/.test(t))
    return r(200, 0.4, "Salas técnicas", 25);
  if (/cozinha|copa/.test(t)) return r(300, 0.4, "Cozinhas (residência)", null);
  if (/area de servico|lavanderia/.test(t)) return r(200, 0.4, "Serviço", null);
  if (/quarto|dormit|suite/.test(t)) return r(150, 0.4, "Dormitórios", null);
  if (/sala|estar|jantar|living|home/.test(t))
    return r(150, 0.4, "Salas (residência)", null);
  return r(300, 0.4, "Geral", 22);
}

/** Luminária pronta para o cálculo: posição e eixos na planta do projeto (m). */
export interface FonteLuz {
  id: number;
  /** Posição: x, y na planta e z = cota (cena). */
  p: Vec3;
  /** Eixo C0 da luminária na planta (unitário). */
  eixo: P2;
  fot: Fotometria;
  storey: string | null;
}

/** Luminárias do projeto que têm fotometria, na planta. */
export function fontesDeLuz(
  points: PlacedPoint[],
  fotometrias: Fotometria[],
  cs: CoordinateSystem,
): FonteLuz[] {
  const byId = new Map(fotometrias.map((f) => [f.id, f]));
  const out: FonteLuz[] = [];
  for (const p of points) {
    const fot = byId.get(String(p.params[PARAM_FOTOMETRIA] ?? ""));
    if (!fot) continue;
    const q = cs.worldToIfc(p.position);
    // Eixo local X do ponto na cena (como na locação): (cos r, 0, −sin r).
    const w: Vec3 = [
      p.position[0] + Math.cos(p.rotation),
      p.position[1],
      p.position[2] - Math.sin(p.rotation),
    ];
    const q2 = cs.worldToIfc(w);
    const ex = q2[0] - q[0];
    const ey = q2[1] - q[1];
    const n = Math.hypot(ex, ey) || 1;
    out.push({
      id: p.id,
      p: [q[0], q[1], q[2]],
      eixo: [ex / n, ey / n],
      fot,
      storey: p.storey ?? null,
    });
  }
  return out;
}

/** Intensidade (cd) da fonte na direção (dx, dy, dz) que sai dela. */
export function intensidadeNaDirecao(
  f: FonteLuz,
  dx: number,
  dy: number,
  dz: number,
): number {
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const gama = (Math.acos(Math.max(-1, Math.min(1, -dz / d))) * 180) / Math.PI;
  // Plano C: ângulo a partir do eixo da luminária, anti-horário visto de cima.
  const lx = dx * f.eixo[0] + dy * f.eixo[1];
  const ly = -dx * f.eixo[1] + dy * f.eixo[0];
  const C =
    Math.hypot(lx, ly) < 1e-9 ? 0 : (Math.atan2(ly, lx) * 180) / Math.PI;
  return intensidade(f.fot, C, gama);
}

/** Iluminância direta (lx) num ponto do plano horizontal voltado para cima. */
export function iluminanciaDireta(
  fontes: FonteLuz[],
  x: number,
  y: number,
  z: number,
): number {
  let e = 0;
  for (const f of fontes) {
    const dx = x - f.p[0];
    const dy = y - f.p[1];
    const dz = z - f.p[2];
    if (dz >= -1e-6) continue; // luminária abaixo do plano
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);
    const cosG = -dz / d;
    const gama = (Math.acos(Math.min(1, cosG)) * 180) / Math.PI;
    // Plano C: ângulo a partir do eixo da luminária, anti-horário visto de cima.
    const lx = dx * f.eixo[0] + dy * f.eixo[1];
    const ly = -dx * f.eixo[1] + dy * f.eixo[0];
    const C =
      Math.hypot(lx, ly) < 1e-9 ? 0 : (Math.atan2(ly, lx) * 180) / Math.PI;
    e += (intensidade(f.fot, C, gama) * cosG) / d2;
  }
  return e;
}

export interface ResultadoAmbiente {
  space: Space;
  /** Pontos da malha (x, y) e iluminância de cada um (lx, mantida). */
  malha: P2[];
  e: number[];
  passo: number;
  eMed: number;
  eMin: number;
  eMax: number;
  u0: number;
  /** Cota do plano de trabalho e do piso (cena) e pé-direito usado (m). */
  zPlano: number;
  piso: number;
  alto: number;
  /** Parcela refletida (lx): média na malha. */
  eRefletida: number;
  luminarias: number;
  potencia: number;
  wm2: number;
  req: { lux: number; u0: number; fonte: string; ugr: number | null };
  atende: boolean;
  /** Luminárias do tipo mais usado que dariam a iluminância pedida (null = sem luminárias). */
  sugeridas: number | null;
  /** rapido: reflexão média; radiosidade: reflexões entre as superfícies e obstáculos. */
  metodo: "rapido" | "radiosidade";
  /** Superfícies do ambiente com a iluminância de cada parte (só na radiosidade). */
  patches?: {
    tipo: "piso" | "teto" | "parede";
    cantos: Vec3[];
    /** Centro e normal para dentro do ambiente, refletância. */
    c: Vec3;
    n: Vec3;
    rho: number;
    area: number;
    e: number;
  }[];
}

/** Passo da malha pela maior dimensão do ambiente (EN 12464-1): p = 0,2 · 5^log10(d). */
export function passoMalha(d: number): number {
  const p = 0.2 * Math.pow(5, Math.log10(Math.max(d, 0.1)));
  return Math.min(Math.max(p, 0.15), 2);
}

function distSeg(p: P2, a: P2, b: P2): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy || 1;
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2),
  );
  return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vy * t);
}

/** Malha do plano de trabalho: dentro do ambiente, sem a faixa junto às paredes (0,5 m se couber). */
export function malhaDoAmbiente(poly: P2[]): { pts: P2[]; passo: number } {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  let passo = passoMalha(Math.max(x1 - x0, y1 - y0));
  const faixa = Math.min(x1 - x0, y1 - y0) > 2 ? 0.5 : 0;
  const longe = (p: P2) =>
    !faixa ||
    poly.every((a, i) => distSeg(p, a, poly[(i + 1) % poly.length]) >= faixa);
  for (;;) {
    const pts: P2[] = [];
    for (let x = x0 + passo / 2; x < x1; x += passo)
      for (let y = y0 + passo / 2; y < y1; y += passo) {
        const p: P2 = [x, y];
        if (pointInPolygon(p, poly) && longe(p)) pts.push(p);
      }
    if (pts.length <= 2500 || passo > 2)
      return pts.length || !faixa
        ? { pts, passo }
        : { pts: semFaixa(poly, passo), passo };
    passo *= 1.4;
  }
}

function semFaixa(poly: P2[], passo: number): P2[] {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const pts: P2[] = [];
  for (let x = Math.min(...xs) + passo / 2; x < Math.max(...xs); x += passo)
    for (let y = Math.min(...ys) + passo / 2; y < Math.max(...ys); y += passo)
      if (pointInPolygon([x, y], poly)) pts.push([x, y]);
  return pts;
}

/** Calcula um ambiente. `fontes`: todas as luminárias com fotometria do projeto. */
/** Dados comuns do cálculo de um ambiente: pedido, plano de trabalho, luminárias e malha. */
export interface PreparoAmbiente {
  space: Space;
  req: { lux: number; u0: number; fonte: string; ugr: number | null };
  piso: number;
  alto: number;
  zPlano: number;
  dentro: FonteLuz[];
  malha: P2[];
  passo: number;
  area: number;
}

export function prepararAmbiente(
  space: Space,
  fontes: FonteLuz[],
  cfg: Luminotecnica,
  /** Cota do piso (cena); ausente = a do IfcSpace. */
  piso = space.floorY,
): PreparoAmbiente {
  const amb = cfg.ambientes[space.globalId] ?? {};
  const sug = requisitoDoAmbiente(space.name || space.number);
  const req = {
    lux: amb.lux ?? sug.lux,
    u0: amb.u0 ?? sug.u0,
    fonte: amb.lux != null ? "Informada" : sug.fonte,
    ugr: amb.ugr !== undefined ? amb.ugr : sug.ugr,
  };
  const zPlano = piso + (amb.plano ?? cfg.plano);
  // Só as luminárias do ambiente (as paredes barram as de fora): pelo pavimento quando os dois
  // têm, senão pela cota.
  const alto = Math.max(space.topY - space.floorY, 2.4);
  const dentro = fontes.filter(
    (f) =>
      (f.storey && space.storey
        ? f.storey === space.storey
        : f.p[2] > piso + 0.3 && f.p[2] < piso + alto + 0.5) &&
      pointInPolygon([f.p[0], f.p[1]], space.polygon),
  );
  const { pts, passo } = malhaDoAmbiente(space.polygon);
  const area = space.area || polygonArea(space.polygon);
  return { space, req, piso, alto, zPlano, dentro, malha: pts, passo, area };
}

/** Estatísticas do ambiente a partir das iluminâncias da malha. */
export function resumirAmbiente(
  pr: PreparoAmbiente,
  e: number[],
  eRefletida: number,
  metodo: ResultadoAmbiente["metodo"],
  patches?: ResultadoAmbiente["patches"],
): ResultadoAmbiente {
  const { dentro, req, area } = pr;
  const n = e.length || 1;
  const eMed = e.reduce((s, v) => s + v, 0) / n;
  const eMin = e.length ? Math.min(...e) : 0;
  const eMax = e.length ? Math.max(...e) : 0;
  const u0 = eMed > 0 ? eMin / eMed : 0;
  const potencia = dentro.reduce((s, f) => s + f.fot.potencia, 0);
  const atende = dentro.length > 0 && eMed >= req.lux && u0 >= req.u0 - 1e-9;
  const sugeridas =
    dentro.length && eMed > 0
      ? Math.max(1, Math.ceil((dentro.length * req.lux) / eMed))
      : null;
  return {
    space: pr.space,
    malha: pr.malha,
    e,
    passo: pr.passo,
    zPlano: pr.zPlano,
    piso: pr.piso,
    alto: pr.alto,
    eMed,
    eMin,
    eMax,
    u0,
    eRefletida,
    luminarias: dentro.length,
    potencia,
    wm2: area > 0 ? potencia / area : 0,
    req,
    atende,
    sugeridas,
    metodo,
    patches,
  };
}

/**
 * Cálculo rápido: luz direta ponto a ponto e parcela refletida média (fluxo dividido, igual em
 * toda a sala). O cálculo completo (reflexões por radiosidade e obstáculos) está em radiosidade.ts.
 */
export function calcularAmbiente(
  space: Space,
  fontes: FonteLuz[],
  cfg: Luminotecnica,
  piso = space.floorY,
): ResultadoAmbiente {
  const pr = prepararAmbiente(space, fontes, cfg, piso);
  const { area, alto, dentro, zPlano } = pr;
  // Parcela refletida: fluxo dividido (Sumpner) com as refletâncias médias da sala.
  const paredes = perimetro(space.polygon) * alto;
  const sup = 2 * area + paredes;
  const rho =
    (cfg.refl.teto * area + cfg.refl.piso * area + cfg.refl.paredes * paredes) /
    (sup || 1);
  const fluxo = dentro.reduce((s, f) => s + f.fot.fluxo, 0);
  const eRefletida =
    sup > 0 && rho < 1 ? ((fluxo * rho) / (sup * (1 - rho))) * cfg.fm : 0;
  const e = pr.malha.map(
    (p) => iluminanciaDireta(dentro, p[0], p[1], zPlano) * cfg.fm + eRefletida,
  );
  return resumirAmbiente(pr, e, eRefletida, "rapido");
}

/** Escala de cores falsas (lx): azul (pouco) → verde → amarelo → vermelho (muito). */
export const ESCALA_LUX = [0, 50, 100, 150, 200, 300, 500, 750, 1000];
const CORES = [
  "#1d3b8f",
  "#2166d1",
  "#1fa2d6",
  "#25b67d",
  "#7cc63c",
  "#d8d12a",
  "#f2a41f",
  "#e8590c",
  "#c92a2a",
];
/** Escala de cores do fator de luz diurna (%). */
export const ESCALA_FLD = [0, 0.5, 1, 1.5, 2, 3, 5, 7.5, 10];

function rgbNaEscala(v: number, escala: number[]): [number, number, number] {
  const hex = (h: string) =>
    [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
  if (v <= escala[0]) return hex(CORES[0]);
  for (let i = 0; i < escala.length - 1; i++)
    if (v < escala[i + 1]) {
      const t = (v - escala[i]) / (escala[i + 1] - escala[i]);
      const a = hex(CORES[i]);
      const b = hex(CORES[i + 1]);
      return a.map((x, j) => x + (b[j] - x) * t) as [number, number, number];
    }
  return hex(CORES[CORES.length - 1]);
}
function corNaEscala(v: number, escala: number[]): string {
  let i = 0;
  while (i < escala.length - 1 && v >= escala[i + 1]) i++;
  return CORES[i];
}

/** Cor contínua (r, g, b em 0–1) na mesma escala, para os mapas em 3D. */
export const corLuxRgb = (e: number) => rgbNaEscala(e, ESCALA_LUX);
export const corLux = (e: number) => corNaEscala(e, ESCALA_LUX);
export const corFldRgb = (v: number) => rgbNaEscala(v, ESCALA_FLD);
export const corFld = (v: number) => corNaEscala(v, ESCALA_FLD);

/** Leitura do estado gravado no projeto (tolerante a campos ausentes). */
export function lerLuminotecnica(v: unknown): Luminotecnica {
  if (!v || typeof v !== "object") return LUMINOTECNICA_PADRAO;
  const o = v as Partial<Luminotecnica>;
  const n = (x: unknown, d: number) =>
    typeof x === "number" && Number.isFinite(x) ? x : d;
  return {
    fotometrias: Array.isArray(o.fotometrias)
      ? o.fotometrias.filter(
          (f): f is Fotometria =>
            !!f &&
            typeof f.id === "string" &&
            Array.isArray(f.cd) &&
            Array.isArray(f.c),
        )
      : [],
    fm: n(o.fm, LUMINOTECNICA_PADRAO.fm),
    refl: {
      teto: n(o.refl?.teto, LUMINOTECNICA_PADRAO.refl.teto),
      paredes: n(o.refl?.paredes, LUMINOTECNICA_PADRAO.refl.paredes),
      piso: n(o.refl?.piso, LUMINOTECNICA_PADRAO.refl.piso),
    },
    plano: n(o.plano, LUMINOTECNICA_PADRAO.plano),
    ambientes:
      o.ambientes && typeof o.ambientes === "object" ? o.ambientes : {},
    natural: {
      tau: n(o.natural?.tau, NATURAL_PADRAO.tau),
      vidro: n(o.natural?.vidro, NATURAL_PADRAO.vidro),
      sujeira: n(o.natural?.sujeira, NATURAL_PADRAO.sujeira),
      solo: n(o.natural?.solo, NATURAL_PADRAO.solo),
      eExt: n(o.natural?.eExt, NATURAL_PADRAO.eExt),
    },
  };
}

/** Nada configurado: não grava no arquivo. */
export const luminotecnicaVazia = (l: Luminotecnica | null | undefined) =>
  !l ||
  (!l.fotometrias.length &&
    !Object.keys(l.ambientes).length &&
    l.fm === LUMINOTECNICA_PADRAO.fm &&
    l.plano === LUMINOTECNICA_PADRAO.plano &&
    l.refl.teto === LUMINOTECNICA_PADRAO.refl.teto &&
    l.refl.paredes === LUMINOTECNICA_PADRAO.refl.paredes &&
    l.refl.piso === LUMINOTECNICA_PADRAO.refl.piso &&
    (Object.keys(NATURAL_PADRAO) as (keyof ParametrosNatural)[]).every(
      (k) => (l.natural?.[k] ?? NATURAL_PADRAO[k]) === NATURAL_PADRAO[k],
    ));
