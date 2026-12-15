// Simbologia em planta dos componentes da biblioteca.
//
// Elétrica: baseada na prática brasileira derivada da NBR 5444 (tomadas por
// triângulos vazio/meio/cheio conforme a altura, interruptores por círculo,
// quadro por retângulo meio preenchido, eletroduto contínuo no teto/parede e
// tracejado no piso). Demais disciplinas: símbolos simples com sigla. Confira
// com o padrão gráfico do escritório antes de emitir pranchas.
import type { ComponentDef } from "../library";
import { assemblyBoxes, assemblyText, heightLevel, MODULES, type DeviceAssembly, type HeightLevel, type ModuleKind } from "../devices";
import type { SymbolPrim } from "./drawing";
import type { P2 } from "./section";

export interface SymbolDef {
  /** Desenha o contorno real (em escala) do componente. */
  footprint: boolean;
  /**
   * Símbolo em mm de papel. Para itens de parede, a base fica em y = 0 (face
   * da parede) e o símbolo cresce para +y (para dentro do ambiente).
   */
  prims: SymbolPrim[];
  /** Distância (mm de papel) do ponto de inserção até onde vai o texto. */
  labelOffset: number;
  description: string;
}

const S = 3.6; // tamanho base dos símbolos (mm)
const tri = (side = S): P2[] => [
  [-side / 2, 0],
  [side / 2, 0],
  [0, (side * Math.sqrt(3)) / 2],
];
const circle = (r: number, fill = false, c: P2 = [0, 0]): SymbolPrim => ({ t: "circle", c, r, fill });
const text = (t: string, p: P2 = [0, 0], height = 1.6): SymbolPrim => ({ t: "text", p, text: t, height });
const box = (w: number, h: number, c: P2 = [0, 0], fill = false): SymbolPrim => ({
  t: "poly",
  pts: [
    [c[0] - w / 2, c[1] - h / 2],
    [c[0] + w / 2, c[1] - h / 2],
    [c[0] + w / 2, c[1] + h / 2],
    [c[0] - w / 2, c[1] + h / 2],
  ],
  closed: true,
  fill,
});
const x = (r: number): SymbolPrim[] => [
  { t: "line", a: [-r, -r], b: [r, r] },
  { t: "line", a: [-r, r], b: [r, -r] },
];

/** Triângulo de tomada: vazio (baixa), metade cheia junto à parede (média) ou cheio (alta). */
function outletTriangle(level: "baixa" | "media" | "alta"): SymbolPrim[] {
  const t = tri();
  const out: SymbolPrim[] = [{ t: "poly", pts: t, closed: true, fill: level === "alta" }];
  if (level === "media") {
    const h = t[2][1] / 2;
    out.push({ t: "poly", pts: [t[0], t[1], [S / 4, h], [-S / 4, h]], closed: true, fill: true });
  }
  return out;
}

const SYMBOLS: Record<string, Omit<SymbolDef, "description">> = {
  // Iluminação
  "lum-embutir-6060": { footprint: true, prims: [circle(1.2), ...x(0.85)], labelOffset: 3 },
  "lum-sobrepor-300": { footprint: true, prims: [circle(1.2), ...x(0.85)], labelOffset: 3 },
  "lum-linear-1200": { footprint: true, prims: [circle(1.2), ...x(0.85)], labelOffset: 3 },
  arandela: { footprint: false, prims: [{ t: "poly", pts: Array.from({ length: 9 }, (_, i): P2 => [2 * Math.cos((Math.PI * i) / 8), 2 * Math.sin((Math.PI * i) / 8)]), closed: true }], labelOffset: 4 },
  emergencia: { footprint: false, prims: [box(4.5, 1.8, [0, 0.9]), text("E", [0, 0.9], 1.3)], labelOffset: 4 },
  // Tomadas e comandos
  "tomada-baixa": { footprint: false, prims: outletTriangle("baixa"), labelOffset: 5 },
  "tomada-media": { footprint: false, prims: outletTriangle("media"), labelOffset: 5 },
  "tomada-alta": { footprint: false, prims: outletTriangle("alta"), labelOffset: 5 },
  "tomada-piso": { footprint: false, prims: [box(S, S), { t: "poly", pts: tri(2.6).map(([a, b]): P2 => [a, b - 1.1]), closed: true }], labelOffset: 4 },
  "tomada-industrial": { footprint: false, prims: [box(3.2, 3.2, [0, 1.6]), text("TI", [0, 1.6], 1.2)], labelOffset: 4.5 },
  "interruptor-simples": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("S", [0, 1.5], 1.4)], labelOffset: 4.5 },
  "interruptor-paralelo": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("Sp", [0, 1.5], 1.2)], labelOffset: 4.5 },
  "quadro-distribuicao": { footprint: true, prims: [], labelOffset: 4 },
  qgbt: { footprint: true, prims: [], labelOffset: 4 },
  "caixa-passagem-teto": { footprint: false, prims: [box(2.6, 2.6), ...x(1.3)], labelOffset: 3 },
  // Telecom e segurança
  "ponto-dados": { footprint: false, prims: [{ t: "poly", pts: tri(), closed: true }, text("D", [0, 1.05], 1.3)], labelOffset: 5 },
  "ponto-tv": { footprint: false, prims: [{ t: "poly", pts: tri(), closed: true }, text("TV", [0, 1.05], 1.0)], labelOffset: 5 },
  "access-point": { footprint: false, prims: [circle(2), text("AP", [0, 0], 1.3)], labelOffset: 3.5 },
  "camera-cftv": { footprint: false, prims: [circle(1.8), { t: "poly", pts: [[-0.9, -0.6], [1.2, 0], [-0.9, 0.6]], closed: true, fill: true }], labelOffset: 3.5 },
  // Incêndio
  "sprinkler-pendente": { footprint: false, prims: [circle(1.4), { t: "line", a: [-2, 0], b: [2, 0] }, { t: "line", a: [0, -2], b: [0, 2] }], labelOffset: 3 },
  "detector-fumaca": { footprint: false, prims: [circle(1.9), text("DF", [0, 0], 1.2)], labelOffset: 3.5 },
  "acionador-manual": { footprint: false, prims: [box(3, 3, [0, 1.5]), text("AM", [0, 1.5], 1.1)], labelOffset: 4.5 },
  sirene: { footprint: false, prims: [box(3, 3, [0, 1.5]), text("SI", [0, 1.5], 1.1)], labelOffset: 4.5 },
  "abrigo-hidrante": { footprint: true, prims: [text("H", [0, 0], 2)], labelOffset: 4 },
  // Hidráulica
  lavatorio: { footprint: true, prims: [text("LV", [0, 0], 1.4)], labelOffset: 4 },
  "bacia-sanitaria": { footprint: true, prims: [text("BS", [0, 0], 1.4)], labelOffset: 4 },
  chuveiro: { footprint: false, prims: [circle(1.6, false, [0, 1.6]), text("CH", [0, 1.6], 1.0)], labelOffset: 4.5 },
  "pia-cozinha": { footprint: true, prims: [text("PIA", [0, 0], 1.4)], labelOffset: 4 },
  "registro-gaveta": { footprint: false, prims: [{ t: "poly", pts: [[-1.4, 0.4], [1.4, 2.2], [1.4, 0.4], [-1.4, 2.2]], closed: true, fill: true }], labelOffset: 4 },
  "ponto-agua-fria": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("AF", [0, 1.5], 1.1)], labelOffset: 4.5 },
  "ponto-agua-quente": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("AQ", [0, 1.5], 1.1)], labelOffset: 4.5 },
  "ponto-esgoto": { footprint: false, prims: [circle(1.6, true), circle(2.2)], labelOffset: 3.5 },
  "saida-esgoto-parede": { footprint: false, prims: [circle(1.5, true, [0, 1.5])], labelOffset: 4.5 },
  "ponto-gas": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("G", [0, 1.5], 1.2)], labelOffset: 4.5 },
  "ralo-sifonado": { footprint: false, prims: [circle(1.5), ...x(1.05)], labelOffset: 3 },
  bomba: { footprint: true, prims: [circle(1.8), { t: "poly", pts: [[-1.1, -1.4], [1.8, 0], [-1.1, 1.4]], closed: true, fill: true }], labelOffset: 4 },
  "peca-tanque-coluna": { footprint: true, prims: [text("TQ", [0, 0], 1.4)], labelOffset: 4 },
  "peca-maquina-lavar-roupa": { footprint: true, prims: [circle(1.6), text("MLR", [0, 0], 0.9)], labelOffset: 4 },
  "peca-maquina-lavar-louca": { footprint: true, prims: [text("MLL", [0, 0], 1.2)], labelOffset: 4 },
  "peca-ducha-higienica": { footprint: false, prims: [circle(1.5, false, [0, 1.5]), text("DH", [0, 1.5], 1.0)], labelOffset: 4.5 },
  "peca-mictorio": { footprint: true, prims: [text("MIC", [0, 0], 1.2)], labelOffset: 4 },
  "redutora-bronze": { footprint: false, prims: [circle(1.6, false, [0, 1.6]), text("VRP", [0, 1.6], 0.8)], labelOffset: 4.5 },
  "redutora-caleffi-direta": { footprint: false, prims: [circle(1.6, false, [0, 1.6]), text("VRP", [0, 1.6], 0.8)], labelOffset: 4.5 },
  "redutora-caleffi-576": { footprint: true, prims: [text("VRP", [0, 0], 1.2)], labelOffset: 4 },
  "redutora-caleffi-578": { footprint: true, prims: [text("VRP", [0, 0], 1.2)], labelOffset: 4 },
  "conjunto-redutor-bermad": { footprint: true, prims: [text("CRP", [0, 0], 1.6)], labelOffset: 4 },
  "conjunto-redutor-bermad-solenoide": { footprint: true, prims: [text("CRP", [0, 0], 1.6), text("S", [0, -2], 1.0)], labelOffset: 4 },
  "ralo-linear-tigre": { footprint: true, prims: [{ t: "line", a: [-2, 0], b: [2, 0] }], labelOffset: 3 },
  // Climatização
  "difusor-6060": { footprint: true, prims: x(1.4), labelOffset: 3 },
  "grelha-retorno": { footprint: true, prims: [{ t: "line", a: [-1.5, -0.6], b: [1.5, -0.6] }, { t: "line", a: [-1.5, 0], b: [1.5, 0] }, { t: "line", a: [-1.5, 0.6], b: [1.5, 0.6] }], labelOffset: 3 },
  "evaporadora-hiwall": { footprint: true, prims: [text("EV", [0, 0], 1.4)], labelOffset: 4 },
  "evaporadora-cassete": { footprint: true, prims: [...x(2), text("EV", [0, 0], 1.2)], labelOffset: 4 },
  "evaporadora-cassete-2vias": { footprint: true, prims: [{ t: "line", a: [-2, -1.2], b: [2, -1.2] }, { t: "line", a: [-2, 1.2], b: [2, 1.2] }, text("EV", [0, 0], 1.2)], labelOffset: 4 },
  "evaporadora-cassete-1via": { footprint: true, prims: [{ t: "line", a: [-2, 1.2], b: [2, 1.2] }, text("EV", [0, 0], 1.2)], labelOffset: 4 },
  "evaporadora-dutada": { footprint: true, prims: [text("EV", [0, 0], 1.4)], labelOffset: 4 },
  "evaporadora-teto-4vias": { footprint: true, prims: [...x(2), text("EV", [0, 0], 1.2)], labelOffset: 4 },
  "evaporadora-piso-teto": { footprint: true, prims: [text("EV", [0, 0], 1.4)], labelOffset: 4 },
  "evaporadora-piso": { footprint: true, prims: [text("EV", [0, 0], 1.4)], labelOffset: 4 },
  "evaporadora-piso-duto": { footprint: true, prims: [text("EV", [0, 0], 1.4)], labelOffset: 4 },
  condensadora: { footprint: true, prims: [circle(1.6), text("CD", [0, 0], 1.0)], labelOffset: 4 },
  "condensadora-vrf": { footprint: true, prims: [circle(1.6), text("CD", [0, 0], 1.0)], labelOffset: 4 },
  "chiller-ar": { footprint: true, prims: [text("CH", [0, 0], 1.6)], labelOffset: 4 },
  "chiller-agua": { footprint: true, prims: [text("CH", [0, 0], 1.6)], labelOffset: 4 },
  "torre-resfriamento": { footprint: true, prims: [circle(2), text("TR", [0, 0], 1.2)], labelOffset: 4 },
  exaustor: { footprint: true, prims: [circle(1.4), ...x(1)], labelOffset: 4 },
};

const HEIGHT_TEXT = (def: ComponentDef) => (def.mounting === "parede" ? ` (h = ${def.defaultHeight} mm)` : "");

export function symbolFor(def: ComponentDef): SymbolDef {
  const s = SYMBOLS[def.id] ?? (def.symbolOf ? SYMBOLS[def.symbolOf] : undefined) ?? { footprint: true, prims: [circle(1.5)], labelOffset: 4 };
  return { ...s, description: `${def.label}${HEIGHT_TEXT(def)}` };
}

/**
 * Só pontos da hidráulica (sem a peça): AF e AQ como os pontos avulsos (círculo com a sigla) e o
 * esgoto como a saída de esgoto (círculo cheio), lado a lado ao longo da parede.
 */
export function pontosSymbol(tipos: ("AF" | "AQ" | "ES")[], description: string): SymbolDef {
  const gap = 3.6;
  const x0 = (-(tipos.length - 1) * gap) / 2;
  const prims = tipos.flatMap((t, i): SymbolPrim[] => {
    const c: P2 = [x0 + i * gap, 1.5];
    return t === "ES" ? [circle(1.5, true, c)] : [circle(1.5, false, c), text(t, c, 1.1)];
  });
  return { footprint: false, prims, labelOffset: 4.5, description };
}

/** Componentes com símbolo próprio (os demais usam contorno + círculo). */
export const SYMBOL_IDS = Object.keys(SYMBOLS);

/** Riscos de legenda para trechos (linha de 8 mm) e marcas de subida/descida. */
export const LEGEND_LINE: SymbolPrim[] = [{ t: "line", a: [-8, 0], b: [8, 0] }];
export const RISER_UP: SymbolPrim[] = [circle(1.1, true)];
export const RISER_DOWN: SymbolPrim[] = [circle(1.1, false), { t: "circle", c: [0, 0], r: 0.35, fill: true }];
/** Prumada que passa pelo pavimento (vem de baixo e segue para cima): círculo com um X. */
export const RISER_PASS: SymbolPrim[] = [circle(1.1, false), { t: "line", a: [-0.78, -0.78], b: [0.78, 0.78] }, { t: "line", a: [-0.78, 0.78], b: [0.78, -0.78] }];
export const TEE_MARK: SymbolPrim[] = [circle(0.6, true)];

// ---- Pontos montados em caixa ------------------------------------------------------------------
//
// Padrão do escritório (mm de papel, base na face da parede, crescendo para o ambiente):
// caixa 4×2 = quadrado 5×5 com um risco de 3; caixa 4×4 = retângulo 10×5 com dois riscos;
// condulete (aparente) = a mesma caixa com uma diagonal. Os símbolos dos módulos partem da
// ponta de cada risco, empilhados:
// - tomada 10 A: triângulo; 20 A: triângulo dentro de um círculo;
// - altura: vazio (baixa), risco no meio (média), metade cheia (alta) — vale também para
//   telecom (triângulo invertido), força (quadrado com X: lados ou topo/base cheios) e TV
//   (círculo com círculo pequeno no centro);
// - interruptores: círculo com a letra (S simples, P paralelo, I intermediário, B bipolar,
//   C campainha).
export const BOX_SYMBOL = { lado: 5, haste: 3 } as const;
/** Altura da letra do interruptor em 1:50 (mm de papel): referência para os demais símbolos. */
export const SWITCH_TEXT_MM = 1.25;
/** Fator dos riscos e símbolos: tamanhos de desenho acima × este fator (em 1:50), proporcional à letra. */
export const SYMBOL_SIZE = SWITCH_TEXT_MM / 2.1;
/** Medidas reais da caixa/condulete em planta (mm). */
export const BOX_REAL_MM = { largura4x2: 50, largura4x4: 100, profundidade: 50 } as const;

type Glyph = { h: number; draw: (cx: number, y0: number) => SymbolPrim[] };
// Tamanhos pensados para caber lado a lado nos dois riscos da 4×4 (5 mm entre eixos) sem encostar.
const TRI = 4.7; // lado do triângulo das tomadas e da telecom
const triH = (side: number) => (side * Math.sqrt(3)) / 2;
const arc = (c: P2, r: number, a0: number, a1: number, n = 12): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => {
  const a = a0 + ((a1 - a0) * i) / n;
  return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
});

/** Triângulo (ápice para cima ou para baixo) com o preenchimento da altura. */
function levelTriangle(cx: number, yBase: number, side: number, level: HeightLevel, down = false): SymbolPrim[] {
  const h = triH(side);
  const yb = down ? yBase + h : yBase; // y da base
  const ya = down ? yBase : yBase + h; // y do ápice
  const out: SymbolPrim[] = [{ t: "poly", pts: [[cx - side / 2, yb], [cx + side / 2, yb], [cx, ya]], closed: true }];
  if (level === "media") out.push({ t: "line", a: [cx, yb], b: [cx, ya] });
  if (level === "alta") out.push({ t: "poly", pts: [[cx, yb], [cx + side / 2, yb], [cx, ya]], closed: true, fill: true });
  return out;
}

function moduleGlyph(m: ModuleKind, level: HeightLevel): Glyph {
  const def = MODULES[m];
  switch (def.kind) {
    case "tomada":
      if (m === "tomada-20a") {
        const r = 2.45;
        const side = 3.3;
        return {
          h: 2 * r,
          draw: (cx, y0) => [circle(r, false, [cx, y0 + r]), ...levelTriangle(cx, y0 + r - triH(side) / 3, side, level)],
        };
      }
      return { h: triH(TRI), draw: (cx, y0) => levelTriangle(cx, y0, TRI, level) };
    case "dados":
      return { h: triH(TRI), draw: (cx, y0) => levelTriangle(cx, y0, TRI, level, true) };
    case "interruptor":
      return { h: 4.4, draw: (cx, y0) => [circle(2.2, false, [cx, y0 + 2.2]), text(def.code, [cx, y0 + 2.2], 2.1)] };
    case "forca": {
      const a = 4.4;
      return {
        h: a,
        draw: (cx, y0) => {
          const [l, r, b, t] = [cx - a / 2, cx + a / 2, y0, y0 + a];
          const c: P2 = [cx, y0 + a / 2];
          const out: SymbolPrim[] = [box(a, a, c), { t: "line", a: [l, b], b: [r, t] }, { t: "line", a: [l, t], b: [r, b] }];
          const tri = (p: P2, q: P2): SymbolPrim => ({ t: "poly", pts: [p, q, c], closed: true, fill: true });
          if (level === "media") out.push(tri([l, b], [l, t]), tri([r, b], [r, t]));
          if (level === "alta") out.push(tri([l, t], [r, t]), tri([l, b], [r, b]));
          return out;
        },
      };
    }
    case "tv": {
      const R = 2.4;
      const ri = 0.65;
      return {
        h: 2 * R,
        draw: (cx, y0) => {
          const c: P2 = [cx, y0 + R];
          const out: SymbolPrim[] = [circle(R, false, c), circle(ri, false, c)];
          if (level === "media") out.push({ t: "line", a: [cx, c[1] + ri], b: [cx, c[1] + R] }, { t: "line", a: [cx, c[1] - R], b: [cx, c[1] - ri] });
          if (level === "alta") out.push({ t: "poly", pts: [...arc(c, R, -Math.PI / 2, Math.PI / 2), ...arc(c, ri, Math.PI / 2, -Math.PI / 2, 6)], closed: true, fill: true });
          return out;
        },
      };
    }
    default:
      return { h: 1.4, draw: (cx, y0) => [box(2.6, 1.4, [cx, y0 + 0.7])] };
  }
}

/** Empilha os módulos de um risco: cada símbolo apoiado no de baixo, sem folga e sem invadir. */
function stack(mods: ModuleKind[], level: HeightLevel, cx: number, y0: number): { prims: SymbolPrim[]; top: number } {
  const prims: SymbolPrim[] = [];
  let y = y0;
  let top = y0;
  for (const m of mods) {
    const g = moduleGlyph(m, level);
    prims.push(...g.draw(cx, y));
    top = y + g.h;
    y = top;
  }
  return { prims, top };
}

/**
 * Símbolo de um ponto montado em caixa (ver o padrão acima). Na 4×4 os módulos se dividem
 * entre os dois riscos (a primeira metade no da esquerda).
 */
/**
 * Fator de ampliação dos símbolos de ponto em caixa por escala da planta. Os tamanhos-base valem
 * para 1:50; nas escalas menores o símbolo cresce no modelo nestas proporções (o tamanho no papel
 * é base × fator × 50/escala). Entre escalas da tabela, interpolação linear.
 */
const ASSEMBLY_SCALE_FACTORS: [number, number][] = [
  [50, 1],
  [75, 1.5],
  [100, 2],
  [125, 2.25],
  [200, 3],
  [250, 4],
  [500, 8],
];

export function assemblyScaleFactor(scale: number): number {
  const t = ASSEMBLY_SCALE_FACTORS;
  // Mais detalhado que 1:50: mantém o tamanho no papel de 1:50.
  if (scale <= t[0][0]) return scale / t[0][0];
  const last = t[t.length - 1];
  if (scale >= last[0]) return (last[1] * scale) / last[0];
  for (let i = 1; i < t.length; i++) {
    const [s1, f1] = t[i];
    if (scale <= s1) {
      const [s0, f0] = t[i - 1];
      return f0 + ((f1 - f0) * (scale - s0)) / (s1 - s0);
    }
  }
  return 1;
}

/** Multiplicador do tamanho no papel (mm) dos símbolos de ponto em caixa na escala dada. */
export const assemblyPaperFactor = (scale: number) => (assemblyScaleFactor(scale) * 50) / scale;

const shiftPrims = (prims: SymbolPrim[], dy: number): SymbolPrim[] => {
  const sh = (p: P2): P2 => [p[0], p[1] + dy];
  return prims.map((s) => (s.t === "line" ? { ...s, a: sh(s.a), b: sh(s.b) } : s.t === "poly" ? { ...s, pts: s.pts.map(sh) } : s.t === "circle" ? { ...s, c: sh(s.c) } : { ...s, p: sh(s.p) }));
};

export function scalePrims(prims: SymbolPrim[], k: number): SymbolPrim[] {
  const sc = (p: P2): P2 => [p[0] * k, p[1] * k];
  return prims.map((s) =>
    s.t === "line"
      ? { ...s, a: sc(s.a), b: sc(s.b) }
      : s.t === "poly"
        ? { ...s, pts: s.pts.map(sc) }
        : s.t === "circle"
          ? { ...s, c: sc(s.c), r: s.r * k }
          : { ...s, p: sc(s.p), height: s.height * k },
  );
}

/**
 * Símbolo de ponto em caixa, em mm de papel na escala da planta (1:`scale`).
 * - A caixa/condulete tem a medida real (4×2: 5×5 cm; 4×4: 10×5 cm) em qualquer escala.
 * - Riscos e símbolos dos módulos: tamanho-base de 1:50, ampliados por `assemblyScaleFactor`.
 * - 4×2: um risco do meio da caixa. 4×4: risco único que se abre em dois.
 */
export function assemblySymbol(
  asm: DeviceAssembly,
  heightMm: number,
  scale = 50,
): Omit<SymbolDef, "description"> & {
  description: string;
  /** Centro (ao longo do risco) e meia largura dos símbolos de cada caixa, mm de papel, da mais baixa à mais alta. */
  boxSpans: { mid: number; half: number }[];
} {
  const { lado, haste } = BOX_SYMBOL;
  const k = SYMBOL_SIZE * assemblyPaperFactor(scale);
  const boxes = assemblyBoxes(asm, heightMm);
  // Caixa em tamanho real: mm do modelo / escala = mm de papel (a mais larga, se houver mais de uma na prumada).
  const bh = BOX_REAL_MM.profundidade / scale;
  const bw = (boxes.some((b) => b.box !== "4x2") ? BOX_REAL_MM.largura4x4 : BOX_REAL_MM.largura4x2) / scale;
  // Embutida: a caixa fica dentro da parede (atrás da face, y < 0); condulete aparente: fora, no ambiente.
  const out = asm.install === "aparente" ? bh : 0;
  const prims: SymbolPrim[] = [box(bw, bh, [0, out - bh / 2])];
  if (asm.install === "aparente") prims.push({ t: "line", a: [-bw / 2, 0], b: [bw / 2, bh] });

  // Riscos e módulos no tamanho-base, com origem no topo da caixa; depois ampliados e deslocados.
  // Várias caixas no mesmo ponto (alturas diferentes): da mais baixa (junto à parede) para a mais
  // alta, em sequência no mesmo risco. A 4×2 fica no risco; a 4×4 abre em dois e, se houver caixa
  // depois dela, o risco segue pelo meio até a próxima.
  const sym: SymbolPrim[] = [];
  let y = 0;
  /** Faixa de cada caixa ao longo do risco (início e fim, tamanho-base) e meia largura dos símbolos. */
  const spans: { a: number; b: number; half: number }[] = [];
  boxes.forEach((b, i) => {
    const y0 = y;
    const level = heightLevel(b.height);
    const mods = b.modules.length ? b.modules : (["cego"] as ModuleKind[]);
    if (b.box !== "4x4") {
      sym.push({ t: "line", a: [0, y], b: [0, y + haste] });
      const st = stack(mods, level, 0, y + haste);
      sym.push(...st.prims);
      y = st.top;
      spans.push({ a: y0 + haste, b: y, half: 2.4 });
      return;
    }
    const yb = y + haste / 2;
    const cols = [
      { x: -lado / 2, mods: mods.slice(0, Math.ceil(mods.length / 2)) },
      { x: lado / 2, mods: mods.slice(Math.ceil(mods.length / 2)) },
    ];
    sym.push({ t: "line", a: [0, y], b: [0, yb] }, { t: "line", a: [cols[0].x, yb], b: [cols[1].x, yb] });
    let top = y + haste;
    for (const c of cols) {
      sym.push({ t: "line", a: [c.x, yb], b: [c.x, y + haste] });
      const st = stack(c.mods, level, c.x, y + haste);
      sym.push(...st.prims);
      top = Math.max(top, st.top);
    }
    // Caixa seguinte: o risco sai do meio dos símbolos da 4×4 (sem o trecho entre a barra e eles).
    if (i < boxes.length - 1) sym.push({ t: "line", a: [0, y + haste], b: [0, top] });
    spans.push({ a: y0 + haste, b: top, half: lado / 2 + 2.4 });
    y = top;
  });
  prims.push(...shiftPrims(scalePrims(sym, k), out));

  return {
    footprint: false,
    prims,
    labelOffset: out + (y + 1.8) * k,
    description: assemblyText(asm, heightMm),
    boxSpans: spans.map((sp) => ({ mid: out + ((sp.a + sp.b) / 2) * k, half: sp.half * k })),
  };
}
