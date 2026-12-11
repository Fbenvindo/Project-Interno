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
