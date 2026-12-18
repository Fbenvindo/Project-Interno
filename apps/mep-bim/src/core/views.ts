// Vistas do projeto, separadas em duas seções:
// - Trabalho: tudo visível (modelo principal, vínculos e todas as disciplinas);
// - Documentação: só as disciplinas do projeto (as do IFC que este projeto entrega), com
//   a opção de trazer outras disciplinas em meio-tom como informação. É o que vai para as folhas.
// Tipos: planta do pavimento, ampliação (recorte de uma planta em escala maior), corte e vista 3D.
import type { FlowData } from "./flow";
import { DISCIPLINES, MEP_DISCIPLINES } from "./disciplines";
import type { LegendItem, Prim } from "./plan/drawing";
import { PRINT_COLOR, LAYER_PREFIX } from "./plan/drawing";
import type { PlanLabels } from "./plan/build";
import type { P2 } from "./plan/section";
import type { Discipline, Vec3 } from "./types";
import type { HideRules } from "./visibility";
import { storeyBase } from "./floors";
import type { IsoDef } from "./plan/isometric";

export type ViewSection = "trabalho" | "documentacao";
export type ViewKind = "planta" | "ampliacao" | "corte" | "3d" | "fluxograma" | "isometrico";

export const SECTION_LABEL: Record<ViewSection, string> = { trabalho: "Trabalho", documentacao: "Documentação" };
export const KIND_LABEL: Record<ViewKind, string> = { planta: "Plantas", ampliacao: "Ampliações", corte: "Cortes", "3d": "Vistas 3D", fluxograma: "Fluxogramas", isometrico: "Isométricos" };

export interface ClipPlaneDef {
  normal: Vec3;
  point: Vec3;
}

/** Corte vertical: linha a→b na planta (coordenadas do projeto); olha para o lado `side` da linha. */
export interface CutDef {
  a: P2;
  b: P2;
  /** +1: lado esquerdo de a→b; −1: lado direito. */
  side: 1 | -1;
  /** Profundidade de vista além do plano de corte (m). */
  depth: number;
}

export interface ViewDef {
  id: string;
  name: string;
  kind: ViewKind;
  section: ViewSection;
  /** Pavimento (plantas e ampliações). */
  storey?: string;
  /** Escala (denominador) na folha. */
  scale: number;
  /** Altura do plano de corte da planta (m acima do piso). */
  cutHeight?: number;
  /** Ampliações e plantas avulsas: profundidade da vista abaixo do plano de corte (m; padrão: corte + 1 m, até 1 m abaixo do piso). */
  viewDepth?: number;
  /** Ampliações e plantas avulsas: limite superior da vista acima do piso (m; padrão: até o pavimento de cima). */
  viewTop?: number;
  /** Ampliação: retângulo da planta (coordenadas do projeto). */
  region?: { min: P2; max: P2 };
  cut?: CutDef;
  /** Isométrico: região da planta, sistemas e lado de onde se olha. */
  iso?: IsoDef;
  /** Vista 3D (coordenadas da cena) e planos de recorte. */
  eye?: Vec3;
  target?: Vec3;
  clip?: ClipPlaneDef[];
  /** Vista 3D sem câmera definida: enquadra esta caixa (cena). */
  frame?: { min: Vec3; max: Vec3 };
  /** Vista 3D: perspectiva (padrão, sem escala) ou axonométrica (sem perspectiva, na escala da vista). */
  projection?: "perspectiva" | "axonometrica";
  /** Vista 3D: exibição de cada modelo só nesta vista ("principal" ou o id do vínculo). */
  models?: Record<string, import("./view3d").ModelDisplay>;
  /** Vista 3D criada de uma ampliação: o id dela (o recorte segue a região). */
  fromView?: string;
  /** Documentação: outras disciplinas exibidas como informação (meio-tom). */
  refDisciplines?: Discipline[];
  /** Documentação: arquitetura/estrutura como fundo (padrão: sim, em meio-tom). */
  background?: boolean;
  halftoneBackground?: boolean;
  /** Textos da planta. */
  labels?: PlanLabels;
  /** Textos arrastados nesta vista: deslocamento (m, coordenadas do desenho) por chave do texto. */
  textOffsets?: import("./plan/textOffsets").TextOffsets;
  /** Documentação: inclui também as anotações feitas na planta de trabalho. */
  workNotes?: boolean;
  /** Instalações em símbolos (padrão) ou nas dimensões reais (faixa translúcida e linha de centro). */
  mepStyle?: "simbolica" | "real";
  /** Real: mostrar também os símbolos de tomadas, interruptores e demais pontos. */
  realSymbols?: boolean;
  /** Plantas: de piso (vigas da laje de baixo) ou de teto (vigas do pavimento de cima). */
  planType?: PlanType;
  /** Fluxograma: blocos, ligações, pavimentos e torres. */
  flow?: FlowData;
  /** Vigas em projeção e o texto de cada uma (podem ser ocultados separadamente). */
  showBeams?: boolean;
  showBeamText?: boolean;
  /**
   * Plantas de pavimento: faixa de visualização em relação ao nível base (m). Piso: base no piso
   * da arquitetura; abaixo só instalações, acima tudo. Teto: base na face inferior da laje de
   * teto; abaixo tudo, acima só instalações.
   */
  range?: { below: number; above: number };
  /** Visibilidade só nesta vista (modelos, tipos, sistemas e elementos ocultos). */
  hidden?: HideRules;
  /** Plantas: rotação na tela e na folha ("auto" ou ausente: maior eixo na horizontal; graus: anti-horário, 0 = norte do projeto). */
  rotation?: "auto" | number;
  /** Giros de 90° (anti-horário) somados à rotação: o botão "Girar 90°" da vista e da folha. */
  rotationTurns?: number;
  /** Recorte da vista (retângulo ou poligonal), nas coordenadas do desenho: só o interior aparece. */
  crop?: P2[];
}

export const DEFAULT_LABELS: PlanLabels = { tags: true, circuits: true, power: true, sizes: true };

let seq = 0;
/** Vistas 3D fixas do navegador (geral e por pavimento) gravadas com propriedades: não entram na lista das criadas. */
export const BUILTIN_3D_PREFIX = "3d-builtin:";
export const newViewId = (kind: ViewKind) => `${kind}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Piso, teto ou geral (do piso até o teto, com o forro hachurado). */
export type PlanType = "piso" | "teto" | "geral";
export const PLAN_TYPES: PlanType[] = ["piso", "teto", "geral"];
export const PLAN_TYPE_LABEL: Record<PlanType, string> = { piso: "Planta de piso", teto: "Planta de teto", geral: "Planta geral" };

/** Valor da faixa calculado pelo modelo (face inferior da laje de piso / 20 cm acima do piso). */
export const RANGE_AUTO = -1;
/** Faixa do teto: o corte inferior automático fica esta altura acima do piso. */
export const CEILING_RANGE_ABOVE_FLOOR = 0.2;
/**
 * Alturas padrão da faixa de visualização (m abaixo e acima do nível base):
 * - piso: da face inferior da laje de piso (automático) até 2,3 m acima do piso;
 * - teto: de 20 cm acima do piso (automático) até a face inferior da laje de teto;
 * - geral: do piso até a face inferior da laje de teto (sem folgas).
 */
export const DEFAULT_RANGE: Record<PlanType, { below: number; above: number }> = {
  piso: { below: RANGE_AUTO, above: 2.3 },
  teto: { below: RANGE_AUTO, above: 0 },
  // Geral: base no piso; abaixo, instalações; acima, instalações até a face inferior da laje de
  // teto mais esta altura. O corte da arquitetura fica a 1,5 m do piso, como na planta de piso.
  geral: { below: 0, above: 0 },
};
/** Plano de corte da arquitetura na planta geral (m acima do piso). */
export const GENERAL_CUT = 1.5;
export const rangeOf = (v: Pick<ViewDef, "range"> | null, type: PlanType) => ({ ...DEFAULT_RANGE[type], ...(v?.range ?? {}) });

/**
 * Plantas de cada pavimento (e de cada nível de laje do pavimento), de piso e de teto, em
 * Trabalho e em Documentação: existem para todos os pavimentos sem precisar criá-las. Id:
 * prefixo + pavimento (+ "::n" para o n-ésimo nível de laje, a partir do segundo).
 */
const FLOOR_PREFIX = {
  trabalho: { piso: "trab-planta", teto: "trab-teto", geral: "trab-geral" },
  documentacao: { piso: "doc-planta", teto: "doc-teto", geral: "doc-geral" },
} as const;
export function floorPlanId(section: ViewSection, type: PlanType, storey: string, sub = 0): string {
  return `${FLOOR_PREFIX[section][type]}:${storey}${sub > 0 ? `::${sub}` : ""}`;
}
export function parseFloorPlanId(id: string): { section: ViewSection; type: PlanType; storey: string; sub: number } | null {
  const i = id.indexOf(":");
  if (i < 0) return null;
  const pre = id.slice(0, i);
  for (const section of ["trabalho", "documentacao"] as const)
    for (const type of PLAN_TYPES)
      if (FLOOR_PREFIX[section][type] === pre) {
        const rest = id.slice(i + 1);
        const m = /::(\d+)$/.exec(rest);
        return { section, type, storey: m ? rest.slice(0, m.index) : rest, sub: m ? Number(m[1]) : 0 };
      }
  return null;
}
export const isFloorPlanId = (id: string) => parseFloorPlanId(id) != null;
export const docPlanId = (storey: string, type: PlanType = "piso", sub = 0) => floorPlanId("documentacao", type, storey, sub);
/** Plantas de documentação de pavimento (piso ou teto) pelo id. */
export const isDocPlanId = (id: string) => parseFloorPlanId(id)?.section === "documentacao";

/** Planta de pavimento pelo id (com os valores padrão se ainda não foi alterada). */
export function floorPlanOfId(views: ViewDef[], id: string, levelLabel?: string): ViewDef | null {
  const p = parseFloorPlanId(id);
  return p ? floorPlanOf(views, p.section, p.type, p.storey, p.sub, levelLabel) : null;
}
export const docPlanOfId = (views: ViewDef[], id: string) => (isDocPlanId(id) ? floorPlanOfId(views, id) : null);

/** Planta de pavimento: id fixo, criada com valores padrão quando ainda não existe. */
export function floorPlanOf(views: ViewDef[], section: ViewSection, type: PlanType, storey: string, sub = 0, levelLabel?: string): ViewDef {
  const id = floorPlanId(section, type, storey, sub);
  const found = views.find((v) => v.id === id);
  if (found) return found;
  const name = `${type === "teto" ? "Planta de teto" : type === "geral" ? "Planta geral" : "Planta"} — ${storeyBase(storey).base}${levelLabel ? ` (${levelLabel})` : sub ? ` (nível ${sub + 1})` : ""}`;
  const base: ViewDef = { id, name, kind: "planta", section, storey, scale: 50, cutHeight: 1.2, labels: DEFAULT_LABELS, planType: type, range: { ...DEFAULT_RANGE[type] } };
  return section === "documentacao" ? { ...base, refDisciplines: [], background: true, halftoneBackground: true } : base;
}

/** Planta de documentação de um pavimento. */
export function docPlanOf(views: ViewDef[], storey: string, type: PlanType = "piso", sub = 0, levelLabel?: string): ViewDef {
  return floorPlanOf(views, "documentacao", type, storey, sub, levelLabel);
}

/** Lê vistas de arquivos antigos (vistas 3D sem tipo nem seção). */
export function migrateViews(raw: unknown): ViewDef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string")
    .map((v) => {
      const kind = (v.kind as ViewKind) ?? "3d";
      return { scale: kind === "ampliacao" ? 25 : kind === "fluxograma" ? 100 : 50, ...v, kind, section: (v.section as ViewSection) ?? "trabalho" } as ViewDef;
    });
}

// ---- Disciplinas exibidas -------------------------------------------------------------------

const BACKGROUND: Discipline[] = ["arquitetura", "estrutura", "outros"];

/**
 * Disciplinas do projeto (as que o IFC deste projeto entrega). Vazio = todas as de instalações.
 */
export function primaryDisciplines(project: Discipline[]): Discipline[] {
  return project.length ? project : MEP_DISCIPLINES;
}

export interface ViewFilter {
  /** Disciplinas desenhadas. */
  show: Set<Discipline>;
  /** Desenhadas em meio-tom (informação de outras disciplinas). */
  halftone: Set<Discipline>;
  /** Fundo (arquitetura/estrutura) em meio-tom. */
  halftoneBackground: boolean;
  /** Disciplinas principais (legenda). */
  primary: Set<Discipline>;
}

export function viewFilter(view: ViewDef | null, project: Discipline[]): ViewFilter {
  const all = new Set(DISCIPLINES.map((d) => d.id));
  if (!view || view.section === "trabalho") return { show: all, halftone: new Set(), halftoneBackground: false, primary: all };
  const primary = new Set(primaryDisciplines(project));
  const refs = new Set((view.refDisciplines ?? []).filter((d) => !primary.has(d)));
  const show = new Set<Discipline>([...primary, ...refs, ...(view.background === false ? [] : BACKGROUND)]);
  return { show, halftone: refs, halftoneBackground: view.background !== false && view.halftoneBackground !== false, primary };
}

const PREFIX_TO_DISC = new Map(Object.entries(LAYER_PREFIX).map(([d, p]) => [p, d as Discipline]));
export const disciplineOfLayer = (layer: string): Discipline | null => PREFIX_TO_DISC.get(layer.split("-")[0]) ?? null;

const HALF = "#9aa0a6";
const HALF_FILL = "#e3e3e3";
const HALF_BG = "#8c8c8c";

/** Aplica meio-tom às disciplinas de referência e, se pedido, ao fundo de arquitetura/estrutura. */
export function applyHalftone(prims: Prim[], f: ViewFilter): Prim[] {
  if (!f.halftone.size && !f.halftoneBackground) return prims;
  return prims.map((p) => {
    const d = disciplineOfLayer(p.layer);
    // Vigas têm cor própria; os vãos (máscara branca das portas) continuam brancos.
    if (!d || p.layer.includes("VIGAS") || p.layer.endsWith("-VAOS")) return p;
    if (f.halftone.has(d)) return { ...p, color: HALF, ...("fill" in p && p.fill ? { fill: HALF_FILL } : {}) } as Prim;
    if (f.halftoneBackground && BACKGROUND.includes(d)) return { ...p, color: HALF_BG, ...("fill" in p && p.fill ? { fill: HALF_FILL } : {}) } as Prim;
    return p;
  });
}

/** Legenda só das disciplinas principais (as de referência não entram). */
export function filterLegend(items: LegendItem[], f: ViewFilter): LegendItem[] {
  const refColors = new Set([...f.halftone].map((d) => PRINT_COLOR[d]));
  const primColors = new Set([...f.primary].map((d) => PRINT_COLOR[d]));
  return items.filter((i) => !refColors.has(i.color) || primColors.has(i.color));
}

// ---- Recorte em retângulo (ampliações) ---------------------------------------------------------

type Rect = { min: P2; max: P2 };

function clipSegment(a: P2, b: P2, r: Rect): [P2, P2] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const tests: [number, number][] = [
    [-dx, a[0] - r.min[0]],
    [dx, r.max[0] - a[0]],
    [-dy, a[1] - r.min[1]],
    [dy, r.max[1] - a[1]],
  ];
  for (const [p, q] of tests) {
    if (Math.abs(p) < 1e-15) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [
    [a[0] + dx * t0, a[1] + dy * t0],
    [a[0] + dx * t1, a[1] + dy * t1],
  ];
}

const inside = (p: P2, r: Rect) => p[0] >= r.min[0] && p[0] <= r.max[0] && p[1] >= r.min[1] && p[1] <= r.max[1];

/** Polígono fechado recortado pelo retângulo (Sutherland–Hodgman). */
function clipPolygon(pts: P2[], r: Rect): P2[] {
  let out = pts;
  const edges: [(p: P2) => boolean, (a: P2, b: P2) => P2][] = [
    [(p) => p[0] >= r.min[0], (a, b) => lerpX(a, b, r.min[0])],
    [(p) => p[0] <= r.max[0], (a, b) => lerpX(a, b, r.max[0])],
    [(p) => p[1] >= r.min[1], (a, b) => lerpY(a, b, r.min[1])],
    [(p) => p[1] <= r.max[1], (a, b) => lerpY(a, b, r.max[1])],
  ];
  for (const [ins, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i];
      const prev = src[(i + src.length - 1) % src.length];
      if (ins(cur)) {
        if (!ins(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (ins(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}
const lerpX = (a: P2, b: P2, x: number): P2 => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1e-12)];
const lerpY = (a: P2, b: P2, y: number): P2 => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1] || 1e-12), y];

/** Primitivas recortadas pelo retângulo (linhas e contornos cortados; símbolos e textos pelo ponto de inserção). */
export function clipPrims(prims: Prim[], r: Rect): Prim[] {
  const out: Prim[] = [];
  for (const p of prims) {
    if (p.t === "line") {
      const s = clipSegment(p.a, p.b, r);
      if (s) out.push({ ...p, a: s[0], b: s[1] });
    } else if (p.t === "poly") {
      if (p.pts.every((q) => inside(q, r))) out.push(p);
      else if (p.closed && p.fill) {
        const pts = clipPolygon(p.pts, r);
        if (pts.length >= 3) out.push({ ...p, pts });
      } else {
        const n = p.pts.length;
        for (let i = 0; i < (p.closed ? n : n - 1); i++) {
          const s = clipSegment(p.pts[i], p.pts[(i + 1) % n], r);
          if (s) out.push({ t: "line", a: s[0], b: s[1], weight: p.weight, layer: p.layer, color: p.color, id: p.id, dashed: p.dashed, dashdot: p.dashdot });
        }
      }
    } else if (p.t === "circle") {
      if (inside(p.c, r)) out.push(p);
    } else if (inside(p.p, r)) out.push(p);
  }
  return out;
}

// ---- Marcas de ampliação e de corte nas plantas ---------------------------------------------------

const MARK = "#111827";

/**
 * Indicações das ampliações (retângulo tracejado com o nome) e dos cortes (linha traço-ponto com,
 * em cada ponta, o círculo com a letra e a seta cheia para o lado visto) na planta do pavimento.
 * Os cortes aparecem em todas as plantas e ampliações (qualquer pavimento e seção); as ampliações e
 * isométricos, no pavimento deles (nas plantas de documentação, só os de documentação).
 */
export function viewMarkers(views: ViewDef[], storey: string, scale: number, opts: { all?: boolean; same?: (a: string, b: string) => boolean; exclude?: string } = {}): Prim[] {
  const m = scale / 1000;
  const out: Prim[] = [];
  const base = { layer: "ANOT-VISTAS", color: MARK };
  const same = opts.same ?? ((x: string, y: string) => x === y);
  for (const v of views) {
    // A ampliação não mostra a própria marca (só as das outras vistas).
    if (v.id === opts.exclude) continue;
    // Cortes: em qualquer vista (todos os pavimentos, trabalho e documentação), pois atravessam o edifício.
    if (!opts.all && v.section !== "documentacao" && v.kind !== "corte") continue;
    const region = v.kind === "ampliacao" ? v.region : v.kind === "isometrico" ? v.iso?.region : undefined;
    if (region && v.storey && same(v.storey, storey)) {
      const { min, max } = region;
      out.push({ t: "poly", pts: [min, [max[0], min[1]], max, [min[0], max[1]]], closed: true, weight: 0.25, dashed: true, ...base });
      out.push({ t: "text", p: [min[0], max[1] + 2.5 * m], text: v.name, height: 2.5 * m, anchor: "start", ...base });
    }
    if (v.kind === "corte" && v.cut) {
      const { a, b, side } = v.cut;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const n: P2 = [-u[1] * side, u[0] * side];
      const R = 4 * m;
      const ext = 3 * m;
      // Pontas: o círculo fica além da linha de corte; a linha vai até a borda dos círculos.
      const ca: P2 = [a[0] - u[0] * (ext + R), a[1] - u[1] * (ext + R)];
      const cb: P2 = [b[0] + u[0] * (ext + R), b[1] + u[1] * (ext + R)];
      out.push({ t: "line", a: [ca[0] + u[0] * R, ca[1] + u[1] * R], b: [cb[0] - u[0] * R, cb[1] - u[1] * R], weight: 0.35, dashdot: true, ...base });
      const label = shortName(v.name);
      for (const c of [ca, cb]) {
        // Seta cheia para o lado visto, saindo do círculo.
        const tip: P2 = [c[0] + n[0] * R * 2, c[1] + n[1] * R * 2];
        const t1: P2 = [c[0] + u[0] * R, c[1] + u[1] * R];
        const t2: P2 = [c[0] - u[0] * R, c[1] - u[1] * R];
        out.push({ t: "poly", pts: [t1, tip, t2], closed: true, weight: 0.18, fill: MARK, ...base });
        out.push({ t: "circle", c, r: R, weight: 0.35, fill: "#ffffff", ...base });
        out.push({ t: "text", p: c, text: label, height: 3 * m, anchor: "middle", ...base });
      }
    }
  }
  return out;
}

/** "Corte A — …" → "A". */
export const shortName = (name: string) => name.replace(/^corte\s+/i, "").split(/\s+[—-]\s+/)[0].slice(0, 6);

/** Próximo nome livre ("Corte A", "Corte B"…, "Ampliação 1"…). */
export function nextViewName(views: ViewDef[], kind: ViewKind, storey?: string): string {
  if (kind === "corte") {
    const used = new Set(views.filter((v) => v.kind === "corte").map((v) => shortName(v.name)));
    for (let i = 0; i < 26 * 27; i++) {
      const s = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
      if (!used.has(s)) return `Corte ${s}`;
    }
  }
  const label = kind === "ampliacao" ? "Ampliação" : kind === "3d" ? "Vista 3D" : kind === "isometrico" ? "Isométrico" : "Planta";
  const n = views.filter((v) => v.kind === kind).length + 1;
  return `${label} ${n}${storey ? ` — ${storey}` : ""}`;
}

/** Opções de vigas de uma planta (padrão: planta de piso, vigas e textos visíveis). */
export const beamOptions = (v: Pick<ViewDef, "planType" | "showBeams" | "showBeamText"> | null) => ({
  mode: v?.planType === "teto" ? ("teto" as const) : ("piso" as const),
  show: v?.showBeams !== false,
  text: v?.showBeamText !== false,
});

/**
 * Vista com o recorte novo. Na ampliação, a região acompanha o recorte (o retângulo que o
 * envolve): aumentar o recorte amplia a área mostrada na vista, na folha e na marca da planta.
 */
export function withCrop(v: ViewDef, crop: P2[] | undefined): ViewDef {
  if (v.kind !== "ampliacao" || !crop || crop.length < 3) return { ...v, crop };
  const xs = crop.map((p) => p[0]);
  const ys = crop.map((p) => p[1]);
  return { ...v, crop, region: { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] } };
}
