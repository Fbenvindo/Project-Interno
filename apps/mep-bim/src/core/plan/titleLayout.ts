// Carimbo padronizado: o app desenha o carimbo do zero a partir de um modelo (células em mm,
// rótulos, campos, áreas dos logos e a tabela de revisões). A imagem ou o DXF do escritório servem
// só de referência para montar o modelo; os dados vêm do projeto (globais) e da folha.

/** Campos do carimbo. Globais: do projeto (um modelo = uma disciplina). Por folha: de cada documento. */
export const PROJECT_FIELDS = [
  { key: "cliente", label: "Cliente" },
  { key: "empreendimento", label: "Empreendimento" },
  { key: "endereco", label: "Endereço" },
  { key: "codigo", label: "Código do empreendimento (COD)" },
  { key: "instalacoes", label: "Instalações (ex.: INSTALAÇÕES ELÉTRICAS)" },
  { key: "fase", label: "Fase" },
] as const;
export const SHEET_FIELDS = [
  { key: "titulo1", label: "Título 1" },
  { key: "titulo2", label: "Título 2" },
  { key: "titulo3", label: "Título 3" },
  { key: "folha", label: "Folha" },
  { key: "arquivo", label: "Nome do arquivo" },
  { key: "responsavel", label: "Responsável" },
  { key: "coordenador", label: "Coordenador" },
  { key: "desenhista", label: "Desenhista" },
] as const;
/** Preenchidos pelo app: revisão (a última da tabela) e escala (das vistas da folha). */
export const AUTO_FIELDS = [
  { key: "revisao", label: "Revisão" },
  { key: "escala", label: "Escala" },
] as const;

export type ProjectFieldKey = (typeof PROJECT_FIELDS)[number]["key"];
export type SheetFieldKey = (typeof SHEET_FIELDS)[number]["key"];
export type StampFieldKey = ProjectFieldKey | SheetFieldKey | (typeof AUTO_FIELDS)[number]["key"];

export const PHASES = ["ESTUDO PRELIMINAR", "ANTEPROJETO", "PROJETO LEGAL", "PROJETO BÁSICO", "PROJETO EXECUTIVO", "EXECUTIVO", "AS BUILT"];

/** Dados globais do carimbo (projeto). Responsável, coordenador e desenhista são o padrão das folhas. */
export type ProjectStamp = Partial<Record<ProjectFieldKey | "responsavel" | "coordenador" | "desenhista", string>> & {
  /** Logo do cliente (data URL). */
  logoCliente?: string;
};

export interface StampRevision {
  rev: string;
  data: string;
  descricao: string;
}

/** Dados do carimbo de uma folha. */
export type SheetStamp = Partial<Record<SheetFieldKey, string>> & { revisoes?: StampRevision[] };

export type LogoKey = "logoCliente" | "logoEscritorio";
type Anchor = "start" | "middle" | "end";

/** Modelo de carimbo (mm, origem no canto superior esquerdo, Y para baixo). */
export interface TitleLayout {
  width: number;
  height: number;
  /** Linhas: x1, y1, x2, y2 e espessura (mm; padrão 0,18). */
  lines: [number, number, number, number, number?][];
  /** Textos fixos (rótulos das células). */
  labels: { x: number; y: number; text: string; size: number; anchor?: Anchor }[];
  /** Campos: base do texto em (x, y); `maxW` reduz o texto que não couber. */
  fields: { key: StampFieldKey; x: number; y: number; size: number; anchor?: Anchor; maxW?: number }[];
  /** Áreas dos logos (a imagem entra inteira, centrada, sem distorcer). */
  logos: { key: LogoKey; x: number; y: number; w: number; h: number }[];
  /** Tabela de revisões: linhas de baixo para cima a partir de `bottom` (a revisão mais antiga embaixo). */
  revisions?: { bottom: number; rowH: number; rows: number; size: number; cols: { key: keyof StampRevision; x: number; anchor?: Anchor; maxW?: number }[] };
}

export interface StampData {
  values: Partial<Record<StampFieldKey, string>>;
  revisions: StampRevision[];
  logos: Partial<Record<LogoKey, string>>;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
const FONT = `font-family="Arial, Helvetica, sans-serif" fill="#000"`;
/** Largura aproximada de um texto em Arial (mm). */
export const textWidth = (s: string, size: number) => s.length * size * 0.6;

function text(x: number, y: number, s: string, size: number, anchor: Anchor = "start", maxW?: number): string {
  if (!s) return "";
  // Texto maior que a célula: comprimido na largura (as letras ficam mais estreitas, a altura se mantém).
  const fit = maxW && textWidth(s, size) > maxW ? ` textLength="${n(maxW)}" lengthAdjust="spacingAndGlyphs"` : "";
  return `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" text-anchor="${anchor}" ${FONT}${fit}>${esc(s)}</text>`;
}

/** As revisões que cabem: as mais recentes, de baixo (mais antiga) para cima. */
export function visibleRevisions(revs: StampRevision[], rows: number): StampRevision[] {
  return revs.slice(Math.max(0, revs.length - rows));
}

/** SVG do carimbo (sem a tag <svg>), em mm. */
export function renderTitleLayout(L: TitleLayout, d: StampData): string {
  const out: string[] = [];
  for (const [x1, y1, x2, y2, w] of L.lines) out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="#000" stroke-width="${n(w ?? 0.18)}" stroke-linecap="square"/>`);
  for (const l of L.labels) out.push(text(l.x, l.y, l.text, l.size, l.anchor));
  for (const f of L.fields) out.push(text(f.x, f.y, d.values[f.key] ?? "", f.size, f.anchor, f.maxW));
  for (const g of L.logos) {
    const href = d.logos[g.key];
    if (href) out.push(`<image x="${n(g.x)}" y="${n(g.y)}" width="${n(g.w)}" height="${n(g.h)}" href="${esc(href)}" preserveAspectRatio="xMidYMid meet"/>`);
  }
  if (L.revisions) {
    const R = L.revisions;
    visibleRevisions(d.revisions, R.rows).forEach((r, i) => {
      const y = R.bottom - i * R.rowH - (R.rowH - R.size * 0.7) / 2;
      for (const c of R.cols) out.push(text(c.x, y, r[c.key] ?? "", R.size, c.anchor, c.maxW));
    });
  }
  return out.join("");
}

/** Próxima revisão (R00 → R01 …), mantendo o prefixo e o número de dígitos da última. */
export function nextRevision(revs: StampRevision[]): string {
  const last = revs[revs.length - 1]?.rev;
  if (!last) return "R00";
  const m = /^(.*?)(\d+)$/.exec(last);
  if (!m) return `${last}1`;
  return `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length, "0")}`;
}

/** Valores do carimbo de uma folha: os globais do projeto, os da folha (com o padrão do projeto) e os automáticos. */
export function stampValues(p: ProjectStamp, s: SheetStamp, auto: { escala: string; arquivo?: string }): StampData["values"] {
  const revs = s.revisoes ?? [];
  return {
    cliente: p.cliente,
    empreendimento: p.empreendimento,
    endereco: p.endereco,
    codigo: p.codigo,
    instalacoes: p.instalacoes,
    fase: p.fase,
    titulo1: s.titulo1,
    titulo2: s.titulo2,
    titulo3: s.titulo3,
    folha: s.folha,
    arquivo: s.arquivo || auto.arquivo,
    responsavel: s.responsavel || p.responsavel,
    coordenador: s.coordenador || p.coordenador,
    desenhista: s.desenhista || p.desenhista,
    revisao: revs[revs.length - 1]?.rev ?? "",
    escala: auto.escala,
  };
}

/** Lê um modelo de carimbo (.json) e confere o formato. */
export function parseTitleLayout(text: string): { name: string; layout: TitleLayout } {
  const j = JSON.parse(text) as { nome?: string; name?: string; layout?: TitleLayout } & Partial<TitleLayout>;
  const L = (j.layout ?? j) as TitleLayout;
  if (!(L.width > 0 && L.height > 0) || !Array.isArray(L.lines) || !Array.isArray(L.fields)) throw new Error("Modelo de carimbo inválido (faltam largura, altura, linhas ou campos).");
  return { name: j.nome ?? j.name ?? "Carimbo", layout: { ...L, labels: L.labels ?? [], logos: L.logos ?? [] } };
}

// ---- Carimbo padronizado a partir de um DXF/SVG desenhado com os textos de exemplo ----------
// O escritório desenha o carimbo no CAD escrevendo o nome do campo no lugar do valor (CLIENTE,
// TÍTULO 1, FOLHA, REVISÃO…), "LOGO DO CLIENTE"/"LOGO DA …" no lugar dos logos e uma linha de
// exemplo na tabela de revisões (R00, data, descrição). O app reconhece esses textos e monta o
// modelo: os rótulos (textos menores com o mesmo nome) continuam fixos.

const FIELD_NAMES: [StampFieldKey, string[]][] = [
  ["cliente", ["CLIENTE"]],
  ["empreendimento", ["EMPREENDIMENTO"]],
  ["endereco", ["ENDERECO"]],
  ["codigo", ["CODIGO", "COD"]],
  ["instalacoes", ["INSTALACOES", "DISCIPLINA"]],
  ["fase", ["FASE"]],
  ["titulo1", ["TITULO 1", "TITULO1"]],
  ["titulo2", ["TITULO 2", "TITULO2"]],
  ["titulo3", ["TITULO 3", "TITULO3"]],
  ["folha", ["FOLHA"]],
  ["arquivo", ["ARQUIVO", "NOME DO ARQUIVO"]],
  ["responsavel", ["RESPONSAVEL"]],
  ["coordenador", ["COORDENADOR"]],
  ["desenhista", ["DESENHISTA"]],
  ["revisao", ["REVISAO", "REV"]],
  ["escala", ["ESCALA"]],
];
const normName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[.:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
const unescXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

interface SvgText {
  x: number;
  y: number;
  size: number;
  anchor: Anchor;
  text: string;
}

/**
 * Monta o carimbo padronizado a partir do SVG de um carimbo importado (DXF convertido ou SVG),
 * reconhecendo os textos de exemplo. Null se não houver campos reconhecíveis (fica como desenho).
 */
export function layoutFromSvgTemplate(content: string, viewBox: [number, number, number, number]): TitleLayout | null {
  const [ox, oy, W, H] = viewBox;
  const num = (s: string | undefined) => Number(s ?? 0);
  const lines: [number, number, number, number, number?][] = [];
  for (const m of content.matchAll(/<line x1="([-\d.e]+)" y1="([-\d.e]+)" x2="([-\d.e]+)" y2="([-\d.e]+)"[^>]*stroke-width="([\d.e]+)"/g))
    lines.push([num(m[1]) - ox, num(m[2]) - oy, num(m[3]) - ox, num(m[4]) - oy, num(m[5])]);
  for (const m of content.matchAll(/<(polyline|polygon) points="([^"]+)"[^>]*stroke-width="([\d.e]+)"/g)) {
    const pts = m[2].split(" ").map((p) => p.split(",").map(Number) as [number, number]);
    if (m[1] === "polygon") pts.push(pts[0]);
    for (let i = 0; i + 1 < pts.length; i++) lines.push([pts[i][0] - ox, pts[i][1] - oy, pts[i + 1][0] - ox, pts[i + 1][1] - oy, num(m[3])]);
  }
  const texts: SvgText[] = [];
  for (const m of content.matchAll(/<text x="([-\d.e]+)" y="([-\d.e]+)" font-size="([\d.e]+)" text-anchor="(\w+)" dominant-baseline="(\w+)"[^>]*>([\s\S]*?)<\/text>/g)) {
    if (/transform=/.test(m[0].slice(0, m[0].indexOf(">")))) continue; // texto girado: fica como desenho
    const size = num(m[3]);
    const cap = size / 1.4;
    const y = num(m[2]) - oy + (m[5] === "hanging" ? cap : m[5] === "central" ? cap / 2 : 0);
    const text = unescXml([...m[6].matchAll(/<tspan[^>]*>([\s\S]*?)<\/tspan>/g)].map((t) => t[1]).join(" ") || m[6]).trim();
    if (text) texts.push({ x: num(m[1]) - ox, y, size, anchor: m[4] as Anchor, text });
  }
  if (!lines.length || !texts.length) return null;

  const horiz = lines.filter((l) => Math.abs(l[1] - l[3]) < 0.01).map((l) => ({ y: l[1], x0: Math.min(l[0], l[2]), x1: Math.max(l[0], l[2]) }));
  const vert = lines.filter((l) => Math.abs(l[0] - l[2]) < 0.01).map((l) => ({ x: l[0], y0: Math.min(l[1], l[3]), y1: Math.max(l[1], l[3]) }));
  /** Célula que contém o ponto: linhas mais próximas em volta. */
  const cell = (x: number, y: number) => {
    const up = Math.max(0, ...horiz.filter((h) => h.y < y - 0.01 && h.x0 <= x && h.x1 >= x).map((h) => h.y));
    const down = Math.min(H, ...horiz.filter((h) => h.y > y + 0.01 && h.x0 <= x && h.x1 >= x).map((h) => h.y));
    const left = Math.max(0, ...vert.filter((v) => v.x < x - 0.01 && v.y0 <= y && v.y1 >= y).map((v) => v.x));
    const right = Math.min(W, ...vert.filter((v) => v.x > x + 0.01 && v.y0 <= y && v.y1 >= y).map((v) => v.x));
    return { up, down, left, right };
  };
  const tw = (t: SvgText) => textWidth(t.text, t.size);
  const center = (t: SvgText) => t.x + (t.anchor === "start" ? tw(t) / 2 : t.anchor === "end" ? -tw(t) / 2 : 0);

  const used = new Set<SvgText>();
  const fields: TitleLayout["fields"] = [];
  const logos: TitleLayout["logos"] = [];
  // Logos.
  for (const t of texts) {
    const k = normName(t.text);
    if (!k.startsWith("LOGO")) continue;
    used.add(t);
    const cx = center(t);
    const cy = t.y - t.size / 2.8;
    const c = cell(cx, cy);
    const half = Math.min(cx - c.left, c.right - cx) - 2;
    const h = c.down - c.up - 4;
    logos.push({ key: /CLIENTE/.test(k) ? "logoCliente" : "logoEscritorio", x: cx - half, y: c.up + 2, w: 2 * half, h });
  }
  // Campos: entre os textos com o nome do campo, o maior é o valor (os menores, rótulos).
  for (const [key, names] of FIELD_NAMES) {
    const hits = texts.filter((t) => !used.has(t) && names.includes(normName(t.text)));
    if (!hits.length) continue;
    const big = hits.reduce((a, b) => (b.size > a.size ? b : a));
    if (hits.length > 1 && hits.every((h) => Math.abs(h.size - big.size) < 0.05)) continue; // ambíguo: só rótulos
    used.add(big);
    const c = cell(center(big), big.y - big.size / 2.8);
    const maxW = big.anchor === "start" ? c.right - big.x - 1 : big.anchor === "end" ? big.x - c.left - 1 : 2 * Math.min(big.x - c.left, c.right - big.x) - 2;
    fields.push({ key, x: big.x, y: big.y, size: big.size, anchor: big.anchor, maxW: Math.max(5, maxW) });
  }
  if (fields.length < 3) return null;
  // Tabela de revisões: linha de exemplo (R00, data, descrição).
  let revisions: TitleLayout["revisions"];
  const r0 = texts.find((t) => !used.has(t) && /^R\d{1,3}$/.test(t.text.trim()));
  if (r0) {
    const row = texts.filter((t) => !used.has(t) && Math.abs(t.y - r0.y) < r0.size * 0.6);
    const c = cell(center(r0), r0.y - r0.size / 2.8);
    const rowH = c.down - c.up;
    if (rowH > 1) {
      // Linhas iguais acima da de exemplo (o mesmo passo) até a borda da tabela.
      let rows = 1;
      const ys = [...new Set(horiz.filter((h) => h.x0 <= center(r0) && h.x1 >= center(r0)).map((h) => Math.round(h.y * 100) / 100))].sort((a, b) => b - a);
      let y = c.up;
      while (ys.some((v) => Math.abs(v - (y - rowH)) < rowH * 0.15)) {
        rows++;
        y -= rowH;
      }
      const cols: NonNullable<TitleLayout["revisions"]>["cols"] = [];
      for (const t of row) {
        used.add(t);
        const key: keyof StampRevision = t === r0 ? "rev" : /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(t.text.trim()) ? "data" : "descricao";
        const cc = cell(center(t), t.y - t.size / 2.8);
        const maxW = t.anchor === "start" ? cc.right - t.x - 1 : t.anchor === "end" ? t.x - cc.left - 1 : cc.right - cc.left - 2;
        cols.push({ key, x: t.x, anchor: t.anchor, maxW });
      }
      revisions = { bottom: c.down, rowH, rows, size: r0.size, cols };
    }
  }
  const labels = texts.filter((t) => !used.has(t)).map((t) => ({ x: t.x, y: t.y, text: t.text, size: t.size, anchor: t.anchor }));
  return { width: W, height: H, lines, labels, fields, logos, revisions };
}
