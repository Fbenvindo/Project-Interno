// Arquivos fotométricos dos fabricantes: IES (IESNA LM-63, fotometria tipo C) e EULUMDAT (.ldt).
// Guarda a tabela de intensidades em candelas (absolutas) por plano C e ângulo γ (0° = nadir),
// com a simetria do arquivo, e dá a intensidade em qualquer direção por interpolação.

export type Simetria =
  /** Um plano só: igual em todas as direções. */
  | "rot"
  /** C0–C90, espelhado nos quatro quadrantes. */
  | "quad"
  /** C0–C180, espelhado no plano C0–C180. */
  | "c0"
  /** C270–C90 (−90…90), espelhado no plano C90–C270. */
  | "c90"
  /** C0–C360 completo. */
  | "full";

export interface Fotometria {
  id: string;
  /** Nome da luminária (do arquivo). */
  nome: string;
  fabricante: string;
  arquivo: string;
  /** Potência do conjunto (W). */
  potencia: number;
  /** Fluxo das lâmpadas (lm); 0 quando o arquivo é de fotometria absoluta (LED). */
  fluxoLampadas: number;
  /** Fluxo que sai da luminária (lm), integrado da tabela. */
  fluxo: number;
  simetria: Simetria;
  /** Planos C (graus, crescentes) e ângulos γ (graus, crescentes, 0 = para baixo). */
  c: number[];
  g: number[];
  /** Intensidade (cd) por plano C (linha) e ângulo γ (coluna). */
  cd: number[][];
  /**
   * Área luminosa (m): comprimento ao longo do plano C90, largura ao longo do C0 (0 = circular,
   * com diâmetro = comprimento) e altura. Ausente em arquivos sem as dimensões (UGR estimado).
   */
  area?: { comprimento: number; largura: number; altura: number };
}

const num = (s: string) => Number(s.replace(",", "."));

/** Lê um arquivo IES (LM-63-1995/2002/2019). Só fotometria tipo C (luminárias de interior). */
export function lerIes(texto: string, arquivo = "luminaria.ies"): Fotometria {
  const linhas = texto.replace(/\r/g, "").split("\n");
  const kw: Record<string, string> = {};
  let i = 0;
  for (; i < linhas.length; i++) {
    const l = linhas[i].trim();
    const m = /^\[([^\]]+)\]\s*(.*)$/.exec(l);
    if (m) kw[m[1].toUpperCase()] ??= m[2].trim();
    if (/^TILT\s*=/i.test(l)) break;
  }
  if (i >= linhas.length)
    throw new Error(`${arquivo}: não é um arquivo IES (falta TILT=).`);
  const tilt = linhas[i].split("=")[1].trim().toUpperCase();
  const tokens = linhas
    .slice(i + 1)
    .join(" ")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(num);
  let k = 0;
  const next = () => {
    if (k >= tokens.length)
      throw new Error(`${arquivo}: arquivo IES incompleto.`);
    return tokens[k++];
  };
  if (tilt === "INCLUDE") {
    next(); // geometria lâmpada-luminária
    const n = next();
    k += 2 * n; // ângulos e multiplicadores de inclinação
  }
  const nLamp = next();
  const lmLamp = next();
  const mult = next();
  const nV = next();
  const nH = next();
  const tipo = next();
  const unidade = next(); // 1 = pés, 2 = metros
  const larg = next();
  const comp = next();
  const alt = next();
  const fatorReator = next();
  next(); // fator fotométrico (reservado)
  const watts = next();
  if (tipo !== 1)
    throw new Error(
      `${arquivo}: fotometria tipo ${tipo === 2 ? "B" : "A"} (projetores e veículos); use um arquivo tipo C.`,
    );
  const g = Array.from({ length: nV }, next);
  const c = Array.from({ length: nH }, next);
  const f = mult * (fatorReator || 1);
  const cd = c.map(() => Array.from({ length: nV }, () => next() * f));
  const simetria = simetriaIes(c);
  const fot: Fotometria = {
    id: "",
    nome: kw.LUMINAIRE || kw.LUMCAT || arquivo.replace(/\.[^.]+$/, ""),
    fabricante: kw.MANUFAC || kw.MANUFACTURER || "",
    arquivo,
    potencia: watts,
    fluxoLampadas: lmLamp > 0 ? nLamp * lmLamp : 0,
    fluxo: 0,
    ...normalizar(simetria, c, g, cd),
    area: areaIes(unidade, larg, comp, alt),
  };
  fot.fluxo = Math.round(fluxoTotal(fot));
  fot.id = idDe(fot);
  return fot;
}

function areaLdt(comp: number, larg: number, alt: number): Fotometria["area"] {
  if (!(comp > 0)) return undefined;
  return {
    comprimento: comp / 1000,
    largura: Math.max(0, larg) / 1000,
    altura: Math.max(0, alt) / 1000,
  };
}

/** Área projetada (m²) da abertura luminosa vista na direção (C, γ) em graus. */
export function areaProjetada(f: Fotometria, C: number, gama: number): number {
  const a = f.area ?? { comprimento: 0.3, largura: 0.3, altura: 0 };
  const g = (gama * Math.PI) / 180;
  const c = (C * Math.PI) / 180;
  const cg = Math.abs(Math.cos(g));
  const sg = Math.abs(Math.sin(g));
  if (!a.largura) {
    const d = a.comprimento;
    return (Math.PI * d * d * cg) / 4 + d * a.altura * sg;
  }
  // Base l × w; faces laterais l × h (normal no plano C0) e w × h (normal no plano C90).
  return (
    a.comprimento * a.largura * cg +
    a.comprimento * a.altura * sg * Math.abs(Math.cos(c)) +
    a.largura * a.altura * sg * Math.abs(Math.sin(c))
  );
}

/** Abertura luminosa do IES: medida negativa = circular (LM-63-2002). */
function areaIes(
  unidade: number,
  larg: number,
  comp: number,
  alt: number,
): Fotometria["area"] {
  const k = unidade === 1 ? 0.3048 : 1;
  const w = Math.abs(larg) * k;
  const l = Math.abs(comp) * k;
  const h = Math.abs(alt) * k;
  if (!(w > 0 || l > 0)) return undefined;
  if (larg < 0 || comp < 0 || !w || !l)
    return { comprimento: Math.max(w, l), largura: 0, altura: h };
  return { comprimento: l, largura: w, altura: h };
}

function simetriaIes(c: number[]): Simetria {
  const a = c[0];
  const b = c[c.length - 1];
  if (c.length === 1 || b === a) return "rot";
  if (a === 0 && b === 90) return "quad";
  if (a === 0 && b === 180) return "c0";
  if (a === 90 && b === 270) return "c90";
  return "full";
}

/** Lê um arquivo EULUMDAT (.ldt). */
export function lerLdt(texto: string, arquivo = "luminaria.ldt"): Fotometria {
  const l = texto.replace(/\r/g, "").split("\n");
  const at = (n: number) => (l[n - 1] ?? "").trim();
  const isym = num(at(3));
  const mc = num(at(4));
  const ng = num(at(6));
  if (!(mc > 0 && ng > 0) || isym < 0 || isym > 4)
    throw new Error(`${arquivo}: não é um arquivo EULUMDAT válido.`);
  const conv = num(at(24)) || 1;
  // Área luminosa (mm): comprimento/diâmetro, largura (0 = circular), alturas C0/C90/C180/C270.
  const l16 = () => num(at(16)) || 0;
  const l17 = () => num(at(17)) || 0;
  const alturasLdt = () =>
    [18, 19, 20, 21].map((k) => num(at(k)) || 0).reduce((a, b) => a + b, 0) / 4;
  const n = num(at(26));
  let linha = 27;
  const lampadas: { fluxo: number; w: number }[] = [];
  const bloco = (j: number) => at(linha + j * n);
  for (let s = 0; s < n; s++) {
    linha = 27 + s;
    lampadas.push({ fluxo: Math.abs(num(bloco(2))), w: num(bloco(5)) });
  }
  linha = 27 + 6 * n + 10; // + razões diretas
  const cAll = Array.from({ length: mc }, (_, j) => num(at(linha + j)));
  linha += mc;
  const g = Array.from({ length: ng }, (_, j) => num(at(linha + j)));
  linha += ng;
  const planos =
    isym === 0 ? mc : isym === 1 ? 1 : isym === 4 ? mc / 4 + 1 : mc / 2 + 1;
  const phi = lampadas.reduce((s, x) => s + x.fluxo, 0);
  const fator = (phi / 1000) * conv;
  const vals: number[][] = [];
  for (let p = 0; p < planos; p++) {
    vals.push(
      Array.from({ length: ng }, (_, j) => num(at(linha + p * ng + j)) * fator),
    );
  }
  let simetria: Simetria;
  let c: number[];
  if (isym === 1) {
    simetria = "rot";
    c = [0];
  } else if (isym === 2) {
    simetria = "c0";
    c = cAll.slice(0, planos);
  } else if (isym === 3) {
    // Planos de C270 a C90, passando por C0 (guardados com ângulo negativo).
    simetria = "c90";
    const i270 = cAll.findIndex((x) => x >= 270);
    const seq = [...cAll.slice(i270), ...cAll.slice(0, i270)].slice(0, planos);
    c = seq.map((x) => (x >= 180 ? x - 360 : x));
  } else if (isym === 4) {
    simetria = "quad";
    c = cAll.slice(0, planos);
  } else {
    simetria = "full";
    c = cAll;
  }
  const fot: Fotometria = {
    id: "",
    nome: at(9) || arquivo.replace(/\.[^.]+$/, ""),
    fabricante: at(1),
    arquivo,
    potencia: lampadas.reduce((s, x) => s + x.w, 0),
    fluxoLampadas: phi,
    fluxo: 0,
    ...normalizar(simetria, c, g, vals),
    area: areaLdt(l16(), l17(), alturasLdt()),
  };
  fot.fluxo = Math.round(fluxoTotal(fot));
  fot.id = idDe(fot);
  return fot;
}

/** Lê IES ou LDT pela extensão (ou pelo conteúdo). */
export function lerFotometria(texto: string, arquivo: string): Fotometria {
  if (/\.ldt$/i.test(arquivo)) return lerLdt(texto, arquivo);
  if (/\.ies$/i.test(arquivo) || /TILT\s*=/i.test(texto))
    return lerIes(texto, arquivo);
  return lerLdt(texto, arquivo);
}

/** Planos e ângulos em ordem crescente (a tabela segue a ordem). */
function normalizar(
  simetria: Simetria,
  c: number[],
  g: number[],
  cd: number[][],
): Pick<Fotometria, "simetria" | "c" | "g" | "cd"> {
  const oc = c.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const og = g.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  return {
    simetria,
    c: oc.map(([v]) => v),
    g: og.map(([v]) => v),
    cd: oc.map(([, i]) => og.map(([, j]) => cd[i][j])),
  };
}

function idDe(f: Fotometria): string {
  let h = 2166136261;
  const s = `${f.arquivo}|${f.nome}|${f.potencia}|${f.cd.flat().join(",")}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fot-${(h >>> 0).toString(36)}`;
}

/** Plano C (graus) levado ao trecho que o arquivo guarda, pela simetria. */
function dobrarC(f: Fotometria, C: number): number {
  let c = ((C % 360) + 360) % 360;
  switch (f.simetria) {
    case "rot":
      return f.c[0];
    case "quad":
      if (c > 180) c = 360 - c;
      return c > 90 ? 180 - c : c;
    case "c0":
      return c > 180 ? 360 - c : c;
    case "c90":
      if (c > 90 && c < 270) c = 180 - c;
      return c >= 270 ? c - 360 : c;
    default:
      return c;
  }
}

/** Índice e fração para interpolar `v` em `xs` (crescente); null fora da faixa. */
function entre(xs: number[], v: number): [number, number] | null {
  if (xs.length === 1) return Math.abs(v - xs[0]) < 1e-9 ? [0, 0] : null;
  if (v < xs[0] - 1e-9 || v > xs[xs.length - 1] + 1e-9) return null;
  let i = 0;
  while (i < xs.length - 2 && v > xs[i + 1]) i++;
  const t = (v - xs[i]) / (xs[i + 1] - xs[i] || 1);
  return [i, Math.min(1, Math.max(0, t))];
}

/** Intensidade (cd) no plano C (graus) e ângulo γ (graus, 0 = nadir). */
export function intensidade(f: Fotometria, C: number, gama: number): number {
  const gi = entre(f.g, gama);
  if (!gi) return 0;
  let c = dobrarC(f, C);
  // Tabela completa que não fecha em 360: o último plano liga ao primeiro.
  if (f.simetria === "full" && c > f.c[f.c.length - 1]) {
    const c0 = f.c[f.c.length - 1];
    const t = (c - c0) / (360 + f.c[0] - c0);
    return lerp(
      linhaG(f, f.c.length - 1, gi),
      linhaG(f, 0, gi),
      Math.min(1, Math.max(0, t)),
    );
  }
  if (f.c.length === 1) return linhaG(f, 0, gi);
  const ci = entre(f.c, c);
  if (!ci) {
    c = c < f.c[0] ? f.c[0] : f.c[f.c.length - 1];
    return linhaG(f, f.c.indexOf(c), gi);
  }
  return lerp(linhaG(f, ci[0], gi), linhaG(f, ci[0] + 1, gi), ci[1]);
}

function linhaG(f: Fotometria, ic: number, [ig, t]: [number, number]): number {
  const row = f.cd[ic];
  if (!row) return 0;
  return ig + 1 < row.length ? lerp(row[ig], row[ig + 1], t) : row[ig];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Fluxo da luminária (lm): integral da intensidade na esfera. */
export function fluxoTotal(f: Fotometria): number {
  const dC = 5;
  const dG = 1;
  let s = 0;
  for (let C = dC / 2; C < 360; C += dC)
    for (let G = dG / 2; G < 180; G += dG)
      s += intensidade(f, C, G) * Math.sin((G * Math.PI) / 180);
  return s * ((dC * Math.PI) / 180) * ((dG * Math.PI) / 180);
}

/** Eficiência luminosa (lm/W). */
export const eficiencia = (f: Fotometria) =>
  f.potencia > 0 ? f.fluxo / f.potencia : 0;
