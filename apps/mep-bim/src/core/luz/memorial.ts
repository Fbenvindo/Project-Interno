// Memorial de cálculo luminotécnico em folhas A4 (SVG por página, em mm): parâmetros, luminárias e
// arquivos fotométricos (com a curva polar), resumo por ambiente e uma página por ambiente com o
// mapa de iluminâncias, as luminárias e os resultados (Em, Emín, Emáx, U0, UGR, W/m²); com a luz
// natural, o resumo do FLD (NBR 15575) e o mapa de cada ambiente com janelas.
import type { P2 } from "../plan/section";
import { polygonArea, spaceLabel } from "../spaces";
import {
  corFld,
  corLux,
  ESCALA_FLD,
  ESCALA_LUX,
  type FonteLuz,
  type Luminotecnica,
  type ResultadoAmbiente,
} from "./calculo";
import { eficiencia, intensidade, type Fotometria } from "./fotometria";
import type { ResultadoNatural } from "./radiosidade";
import type { ResultadoUgr } from "./ugr";

export interface DadosMemorial {
  projeto: string;
  pavimento: string;
  data: string;
  autor?: string;
  cfg: Luminotecnica;
  ambientes: {
    r: ResultadoAmbiente;
    ugr: ResultadoUgr | null;
    fontes: FonteLuz[];
  }[];
  /** Tipos de luminária do pavimento: rótulo, quantidade e fotometria. */
  tipos: { label: string; qtd: number; fot: Fotometria | null }[];
  /** Luz natural (FLD) dos ambientes do pavimento, quando calculada. */
  natural?: ResultadoNatural[];
}

const W = 210;
const H = 297;
const M = 15;
const F = `font-family="Arial, Helvetica, sans-serif"`;

const xml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const f0 = (v: number) => Math.round(v).toLocaleString("pt-BR");
const f1 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const f2 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

class Pagina {
  out: string[] = [];
  t(x: number, y: number, s: string, size = 3, extra = "") {
    this.out.push(
      `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${size}" ${F} ${extra}>${xml(s)}</text>`,
    );
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.2, cor = "#000") {
    this.out.push(
      `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${cor}" stroke-width="${w}"/>`,
    );
  }
  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    fill = "none",
    stroke = "none",
    sw = 0.2,
  ) {
    this.out.push(
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`,
    );
  }
  raw(s: string) {
    this.out.push(s);
  }
  svg(): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" style="page-break-after:always;background:#fff">${this.out.join("")}</svg>`;
  }
}

function cabecalho(
  p: Pagina,
  d: DadosMemorial,
  n: number,
  total: number,
  titulo: string,
) {
  p.rect(M, M, W - 2 * M, H - 2 * M, "none", "#000", 0.35);
  p.t(
    M + 4,
    M + 8,
    "MEMORIAL DE CÁLCULO LUMINOTÉCNICO",
    4.2,
    `font-weight="bold"`,
  );
  p.t(W - M - 4, M + 8, `${n}/${total}`, 3, `text-anchor="end"`);
  p.t(M + 4, M + 14, [d.projeto, d.pavimento].filter(Boolean).join(" · "), 3.2);
  p.t(W - M - 4, M + 14, d.data, 3, `text-anchor="end" fill="#555"`);
  p.line(M, M + 17, W - M, M + 17, 0.3);
  p.t(M + 4, M + 24, titulo, 3.8, `font-weight="bold"`);
}

function rodape(p: Pagina, d: DadosMemorial) {
  p.line(M, H - M - 9, W - M, H - M - 9, 0.2, "#999");
  p.t(
    M + 4,
    H - M - 4,
    "Luz direta pelas curvas fotométricas; reflexões por radiosidade; UGR pela CIE 117" +
      (d.natural?.length ? "; luz natural com céu encoberto CIE" : "") +
      ". Estimativa de projeto.",
    2.2,
    `fill="#555"`,
  );
  if (d.autor)
    p.t(W - M - 4, H - M - 4, d.autor, 2.4, `text-anchor="end" fill="#555"`);
}

/** Tabela simples: devolve o y final. */
function tabela(
  p: Pagina,
  x: number,
  y: number,
  cols: { h: string; w: number; a?: "start" | "end" | "middle" }[],
  linhas: { v: string[]; cor?: string[] }[],
  alt = 5.2,
): number {
  let cx = x;
  const tw = cols.reduce((s, c) => s + c.w, 0);
  p.rect(x, y, tw, alt, "#e9eef3");
  for (const c of cols) {
    const tx =
      c.a === "end"
        ? cx + c.w - 1.2
        : c.a === "middle"
          ? cx + c.w / 2
          : cx + 1.2;
    p.t(
      tx,
      y + alt - 1.6,
      c.h,
      2.5,
      `font-weight="bold" text-anchor="${c.a ?? "start"}"`,
    );
    cx += c.w;
  }
  y += alt;
  for (const l of linhas) {
    cx = x;
    cols.forEach((c, i) => {
      const tx =
        c.a === "end"
          ? cx + c.w - 1.2
          : c.a === "middle"
            ? cx + c.w / 2
            : cx + 1.2;
      p.t(
        tx,
        y + alt - 1.6,
        l.v[i] ?? "",
        2.5,
        `text-anchor="${c.a ?? "start"}"${l.cor?.[i] ? ` fill="${l.cor[i]}"` : ""}`,
      );
      cx += c.w;
    });
    p.line(x, y + alt, x + tw, y + alt, 0.1, "#bbb");
    y += alt;
  }
  return y;
}

/** Curva polar em mm (C0–C180 contínua, C90–C270 tracejada). */
function polar(p: Pagina, cx: number, cy: number, r: number, f: Fotometria) {
  const max = Math.max(1, ...f.cd.flat());
  const curva = (c: number) => {
    const pts: string[] = [];
    for (let g = 0; g <= 180; g += 2.5) {
      const i = (intensidade(f, c, g) / max) * r;
      const a = (g * Math.PI) / 180;
      pts.push(
        `${(cx + i * Math.sin(a)).toFixed(2)},${(cy + i * Math.cos(a)).toFixed(2)}`,
      );
    }
    for (let g = 180; g >= 0; g -= 2.5) {
      const i = (intensidade(f, c + 180, g) / max) * r;
      const a = (g * Math.PI) / 180;
      pts.push(
        `${(cx - i * Math.sin(a)).toFixed(2)},${(cy + i * Math.cos(a)).toFixed(2)}`,
      );
    }
    return pts.join(" ");
  };
  p.raw(
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#bbb" stroke-width="0.15"/>`,
  );
  p.raw(
    `<circle cx="${cx}" cy="${cy}" r="${r / 2}" fill="none" stroke="#ddd" stroke-width="0.15"/>`,
  );
  p.line(cx - r, cy, cx + r, cy, 0.1, "#bbb");
  p.line(cx, cy - r, cx, cy + r, 0.1, "#bbb");
  p.raw(
    `<polygon points="${curva(0)}" fill="rgba(242,164,31,0.25)" stroke="#e8590c" stroke-width="0.3"/>`,
  );
  p.raw(
    `<polygon points="${curva(90)}" fill="none" stroke="#2166d1" stroke-width="0.3" stroke-dasharray="0.8 0.5"/>`,
  );
  p.t(
    cx,
    cy + r + 3,
    `${f0(max)} cd máx.`,
    2,
    `text-anchor="middle" fill="#555"`,
  );
}

function situacao(a: DadosMemorial["ambientes"][number]): {
  txt: string;
  ok: boolean;
} {
  const { r, ugr } = a;
  if (!r.luminarias) return { txt: "Sem luminárias", ok: false };
  const falhas: string[] = [];
  if (r.eMed < r.req.lux) falhas.push("Em");
  if (r.u0 < r.req.u0 - 1e-9) falhas.push("U0");
  if (r.req.ugr != null && ugr?.max != null && ugr.max > r.req.ugr + 1e-9)
    falhas.push("UGR");
  return falhas.length
    ? { txt: `Não atende (${falhas.join(", ")})`, ok: false }
    : { txt: "Atende", ok: true };
}

/** Mapa de iluminâncias do ambiente numa caixa (x, y, w, h) em mm. */
interface MapaDados {
  space: ResultadoAmbiente["space"];
  malha: P2[];
  passo: number;
  valores: number[];
  zPlano: number;
  piso: number;
}
interface MapaEscala {
  valores: number[];
  cor: (v: number) => string;
  fmt: (v: number) => string;
  unidade: string;
}
const ESC_LUX: MapaEscala = {
  valores: ESCALA_LUX,
  cor: corLux,
  fmt: f0,
  unidade: "valores em lx",
};
const ESC_FLD: MapaEscala = {
  valores: ESCALA_FLD,
  cor: corFld,
  fmt: f1,
  unidade: "FLD em %",
};

function mapa(
  p: Pagina,
  r: MapaDados,
  esc0: MapaEscala,
  marcas: {
    fontes?: FonteLuz[];
    ugr?: ResultadoUgr | null;
    janelas?: { a: P2; b: P2 }[];
  },
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const poly = r.space.polygon;
  const xs = poly.map((q) => q[0]);
  const ys = poly.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const dx = Math.max(...xs) - x0 || 1;
  const dy = Math.max(...ys) - y0 || 1;
  // Escala "redonda" (1:50, 1:75, 1:100…) que caiba.
  const esc =
    [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000].find(
      (e) => (dx * 1000) / e <= w && (dy * 1000) / e <= h,
    ) ?? Math.ceil(Math.max((dx * 1000) / w, (dy * 1000) / h));
  const k = 1000 / esc;
  const ox = x + (w - dx * k) / 2;
  const oy = y + (h + dy * k) / 2;
  const P = ([px, py]: P2): [number, number] => [
    ox + (px - x0) * k,
    oy - (py - y0) * k,
  ];
  const hp = (r.passo / 2) * k;
  r.malha.forEach((q, i) => {
    const [cx, cy] = P(q);
    p.rect(cx - hp, cy - hp, 2 * hp, 2 * hp, esc0.cor(r.valores[i]));
  });
  p.raw(
    `<polygon points="${poly
      .map((q) =>
        P(q)
          .map((v) => v.toFixed(2))
          .join(","),
      )
      .join(" ")}" fill="none" stroke="#000" stroke-width="0.4"/>`,
  );
  if (r.malha.length <= 160 && hp >= 2.2)
    r.malha.forEach((q, i) => {
      const [cx, cy] = P(q);
      p.t(
        cx,
        cy + 0.7,
        esc0.fmt(r.valores[i]),
        Math.min(2, hp * 0.7),
        `text-anchor="middle" fill="#111"`,
      );
    });
  for (const j of marcas.janelas ?? []) {
    const [ax, ay] = P(j.a);
    const [bx, by] = P(j.b);
    p.line(ax, ay, bx, by, 1.2, "#1971c2");
  }
  for (const f of marcas.fontes ?? []) {
    const [cx, cy] = P([f.p[0], f.p[1]]);
    p.raw(
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.1" fill="#fff" stroke="#000" stroke-width="0.25"/>`,
    );
    p.line(cx - 0.8, cy - 0.8, cx + 0.8, cy + 0.8, 0.2);
    p.line(cx - 0.8, cy + 0.8, cx + 0.8, cy - 0.8, 0.2);
  }
  for (const o of marcas.ugr?.observadores ?? []) {
    const [cx, cy] = P([o.p[0], o.p[1]]);
    p.raw(
      `<path d="M ${(cx + o.d[0] * 2.4).toFixed(2)} ${(cy - o.d[1] * 2.4).toFixed(2)} L ${(cx - o.d[1] * 1).toFixed(2)} ${(cy - o.d[0] * 1).toFixed(2)} L ${(cx + o.d[1] * 1).toFixed(2)} ${(cy + o.d[0] * 1).toFixed(2)} Z" fill="#7048e8"/>`,
    );
  }
  p.t(
    x + w,
    y + h + 10,
    `Escala 1:${esc} · plano de trabalho a ${f2(r.zPlano - r.piso)} m · ${esc0.unidade}`,
    2.3,
    `text-anchor="end" fill="#555"`,
  );
  // Legenda de cores.
  esc0.valores.forEach((v, i) => {
    const lx = x + i * 13;
    p.rect(lx, y + h + 1.5, 3.5, 3.5, esc0.cor(v), "#888", 0.1);
    p.t(lx + 4.5, y + h + 4.4, v.toLocaleString("pt-BR"), 2.2);
  });
}

const NIVEL_15575 = {
  M: "mínimo (≥ 0,5 %)",
  I: "intermediário (≥ 1 %)",
  S: "superior (≥ 1,5 %)",
  "-": "não atende (< 0,5 %)",
} as const;

/** Páginas do memorial (cada uma um SVG A4). */
export function memorialSvg(d: DadosMemorial): string[] {
  const ambientes = d.ambientes.filter((a) => a.r.luminarias > 0);
  const resumoPorPagina = 24;
  const nResumo = Math.max(1, Math.ceil(d.ambientes.length / resumoPorPagina));
  const nat = d.natural ?? [];
  const comJanela = nat.filter((r) => r.janelas.length);
  const nNat = nat.length
    ? Math.max(1, Math.ceil(nat.length / 30)) + comJanela.length
    : 0;
  const total = 1 + (nResumo - 1) + ambientes.length + nNat;
  const pages: string[] = [];

  // Página 1: parâmetros, luminárias e resumo.
  const p = new Pagina();
  cabecalho(p, d, 1, total, "Parâmetros e luminárias");
  let y = M + 32;
  const par: [string, string][] = [
    ["Fator de manutenção", f2(d.cfg.fm)],
    ["Plano de trabalho", `${f2(d.cfg.plano)} m acima do piso`],
    [
      "Refletâncias",
      `teto ${f0(d.cfg.refl.teto * 100)}% · paredes ${f0(d.cfg.refl.paredes * 100)}% · piso ${f0(d.cfg.refl.piso * 100)}%`,
    ],
    [
      "Malha",
      "EN 12464-1 (p = 0,2·5^log d), sem a faixa de 0,5 m junto às paredes",
    ],
    [
      "UGR",
      "CIE 117; observadores sentados (olho a 1,20 m) junto às paredes e no centro",
    ],
  ];
  for (const [k, v] of par) {
    p.t(M + 4, y, `${k}:`, 2.8, `fill="#555"`);
    p.t(M + 44, y, v, 2.8);
    y += 5;
  }
  y += 3;
  p.t(M + 4, y, "Luminárias", 3.2, `font-weight="bold"`);
  y += 3;
  const usadas = d.tipos.filter((t) => t.fot);
  for (const t of usadas) {
    const f = t.fot!;
    polar(p, M + 14, y + 10, 9, f);
    p.t(M + 28, y + 4, `${t.label} — ${t.qtd} un.`, 2.8, `font-weight="bold"`);
    p.t(
      M + 28,
      y + 9,
      `${f.nome}${f.fabricante ? ` · ${f.fabricante}` : ""} · ${f.arquivo}`,
      2.5,
    );
    p.t(
      M + 28,
      y + 14,
      `${f1(f.potencia)} W · ${f0(f.fluxo)} lm · ${f0(eficiencia(f))} lm/W` +
        (f.area
          ? ` · área luminosa ${f.area.largura ? `${f0(f.area.comprimento * 1000)} × ${f0(f.area.largura * 1000)}` : `Ø ${f0(f.area.comprimento * 1000)}`} mm`
          : " · área luminosa não informada (UGR com área estimada)"),
      2.5,
      `fill="#333"`,
    );
    y += 24;
    if (y > 150) break;
  }
  const semFot = d.tipos.filter((t) => !t.fot);
  if (semFot.length) {
    p.t(
      M + 4,
      y + 2,
      `Sem arquivo fotométrico (fora do cálculo): ${semFot.map((t) => `${t.label} (${t.qtd})`).join(", ")}`,
      2.4,
      `fill="#c92a2a"`,
    );
    y += 6;
  }
  y += 4;
  p.t(M + 4, y, "Resumo por ambiente", 3.2, `font-weight="bold"`);
  y += 2;
  const cols = [
    { h: "Ambiente", w: 42 },
    { h: "Área m²", w: 13, a: "end" as const },
    { h: "Lum.", w: 9, a: "end" as const },
    { h: "W/m²", w: 11, a: "end" as const },
    { h: "Em pedida", w: 15, a: "end" as const },
    { h: "Em", w: 11, a: "end" as const },
    { h: "Emín", w: 11, a: "end" as const },
    { h: "U0", w: 10, a: "end" as const },
    { h: "UGR (lim.)", w: 17, a: "end" as const },
    { h: "Situação", w: 33 },
  ];
  const linha = (a: DadosMemorial["ambientes"][number]) => {
    const r = a.r;
    const s = situacao(a);
    const area = r.space.area || polygonArea(r.space.polygon);
    const tem = r.luminarias > 0;
    return {
      v: [
        spaceLabel(r.space).slice(0, 30),
        f1(area),
        String(r.luminarias),
        tem ? f2(r.wm2) : "—",
        `${f0(r.req.lux)} lx`,
        tem ? f0(r.eMed) : "—",
        tem ? f0(r.eMin) : "—",
        tem ? f2(r.u0) : "—",
        `${a.ugr?.max != null ? f1(a.ugr.max) : "—"} (${r.req.ugr ?? "—"})`,
        s.txt,
      ],
      cor: [, , , , , , , , , s.ok ? "#0b7a3e" : "#c92a2a"] as string[],
    };
  };
  const linhas = d.ambientes.map(linha);
  const caben = Math.max(4, Math.floor((H - M - 14 - y) / 5.2) - 1);
  tabela(p, M + 4, y, cols, linhas.slice(0, caben));
  rodape(p, d);
  pages.push(p.svg());
  // Resumo que não coube.
  let resto = linhas.slice(caben);
  let n = 2;
  while (resto.length) {
    const q = new Pagina();
    cabecalho(q, d, n++, total, "Resumo por ambiente (continuação)");
    tabela(q, M + 4, M + 30, cols, resto.slice(0, 40));
    resto = resto.slice(40);
    rodape(q, d);
    pages.push(q.svg());
  }

  // Uma página por ambiente com luminárias.
  for (const a of ambientes) {
    const q = new Pagina();
    const r = a.r;
    cabecalho(q, d, n++, total, spaceLabel(r.space));
    mapa(
      q,
      { ...r, valores: r.e },
      ESC_LUX,
      { fontes: a.fontes, ugr: a.ugr },
      M + 6,
      M + 30,
      W - 2 * M - 12,
      150,
    );
    const s = situacao(a);
    let yy = M + 30 + 150 + 16;
    const area = r.space.area || polygonArea(r.space.polygon);
    const linhasR: { v: string[]; cor?: string[] }[] = [
      {
        v: [
          "Iluminância média (Em)",
          `${f0(r.eMed)} lx`,
          `pedida ${f0(r.req.lux)} lx (${r.req.fonte})`,
        ],
      },
      {
        v: [
          "Iluminância mínima / máxima",
          `${f0(r.eMin)} / ${f0(r.eMax)} lx`,
          "",
        ],
      },
      {
        v: ["Uniformidade (U0 = Emín/Em)", f2(r.u0), `pedida ${f2(r.req.u0)}`],
      },
      {
        v: [
          "UGR (máximo entre os observadores)",
          a.ugr?.max != null ? f1(a.ugr.max) : "—",
          r.req.ugr != null
            ? `limite ${r.req.ugr}${a.ugr?.estimado ? " · área luminosa estimada" : ""}`
            : "sem exigência",
        ],
      },
      {
        v: [
          "Parcela refletida (média)",
          `${f0(r.eRefletida)} lx`,
          r.metodo === "radiosidade" ? "radiosidade" : "estimativa média",
        ],
      },
      {
        v: [
          "Luminárias / potência",
          `${r.luminarias} · ${f0(r.potencia)} W`,
          `${f2(r.wm2)} W/m² · área ${f1(area)} m²`,
        ],
      },
      {
        v: ["Situação", s.txt, ""],
        cor: ["", s.ok ? "#0b7a3e" : "#c92a2a", ""],
      },
    ];
    yy = tabela(
      q,
      M + 4,
      yy,
      [
        { h: "Resultado", w: 62 },
        { h: "Valor", w: 38 },
        { h: "Observação", w: 72 },
      ],
      linhasR,
    );
    q.t(
      M + 4,
      yy + 5,
      "⊗ luminária · ▲ observador do UGR (olhando na direção da ponta)",
      2.3,
      `fill="#555"`,
    );
    rodape(q, d);
    pages.push(q.svg());
  }

  // Luz natural: resumo e uma página por ambiente com janelas.
  if (nat.length) {
    const pn = d.cfg.natural;
    const colsN = [
      { h: "Ambiente", w: 44 },
      { h: "Janelas m²", w: 17, a: "end" as const },
      { h: "% piso", w: 12, a: "end" as const },
      { h: "FLD méd.", w: 15, a: "end" as const },
      { h: "FLD mín.", w: 15, a: "end" as const },
      { h: "Centro", w: 13, a: "end" as const },
      { h: "≥ 2 %", w: 12, a: "end" as const },
      { h: "Em ≈", w: 15, a: "end" as const },
      { h: "NBR 15575", w: 29 },
    ];
    const linhasN = nat.map((r) => {
      const area = r.space.area || polygonArea(r.space.polygon);
      const tem = r.janelas.length > 0;
      return {
        v: [
          spaceLabel(r.space).slice(0, 30),
          tem ? f2(r.areaJanelas) : "—",
          tem ? f0((r.areaJanelas / (area || 1)) * 100) : "—",
          tem ? `${f1(r.fldMed)} %` : "—",
          tem ? `${f1(r.fldMin)} %` : "—",
          r.fldCentro != null && tem ? `${f1(r.fldCentro)} %` : "—",
          tem ? `${f0(r.acima2 * 100)} %` : "—",
          tem ? `${f0((r.fldMed * pn.eExt) / 100)} lx` : "—",
          r.nivel ? NIVEL_15575[r.nivel].split(" (")[0] : "não se aplica",
        ],
        cor: [
          ,
          ,
          ,
          ,
          ,
          ,
          ,
          ,
          r.nivel === "-" ? "#c92a2a" : r.nivel ? "#0b7a3e" : "#555",
        ] as string[],
      };
    });
    let resto = linhasN;
    let primeira = true;
    while (resto.length) {
      const q = new Pagina();
      cabecalho(q, d, n++, total, "Luz natural");
      let yy = M + 32;
      if (primeira) {
        const parN: [string, string][] = [
          [
            "Céu",
            `encoberto CIE (luminância 1:3 do horizonte ao zênite); externo de projeto ${f0(pn.eExt)} lx`,
          ],
          [
            "Janelas",
            `vãos dos IfcWindow; vidro ${f0(pn.vidro * 100)}% do vão · transmissão ${f0(pn.tau * 100)}% · manutenção ${f0(pn.sujeira * 100)}%`,
          ],
          ["Solo externo", `refletância ${f0(pn.solo * 100)}%`],
          [
            "Método",
            "luz direta do céu por elemento de janela + reflexões internas por radiosidade",
          ],
          [
            "NBR 15575-1",
            "FLD no centro do ambiente, a 0,75 m: M ≥ 0,5 %, I ≥ 1 %, S ≥ 1,5 %",
          ],
        ];
        for (const [k, v] of parN) {
          q.t(M + 4, yy, `${k}:`, 2.8, `fill="#555"`);
          q.t(M + 34, yy, v, 2.8);
          yy += 5;
        }
        yy += 4;
      }
      const cabe = primeira ? 30 : 40;
      tabela(q, M + 4, yy, colsN, resto.slice(0, cabe));
      resto = resto.slice(cabe);
      primeira = false;
      rodape(q, d);
      pages.push(q.svg());
    }
    for (const r of comJanela) {
      const q = new Pagina();
      cabecalho(q, d, n++, total, `${spaceLabel(r.space)} — luz natural`);
      mapa(
        q,
        { ...r, valores: r.fld },
        ESC_FLD,
        { janelas: r.janelas },
        M + 6,
        M + 30,
        W - 2 * M - 12,
        150,
      );
      const area = r.space.area || polygonArea(r.space.polygon);
      const yy = tabela(
        q,
        M + 4,
        M + 30 + 150 + 16,
        [
          { h: "Resultado", w: 62 },
          { h: "Valor", w: 38 },
          { h: "Observação", w: 72 },
        ],
        [
          {
            v: [
              "Janelas",
              `${r.janelas.length} · ${f2(r.areaJanelas)} m²`,
              `${f0((r.areaJanelas / (area || 1)) * 100)} % da área do piso`,
            ],
          },
          {
            v: [
              "FLD médio / mínimo / máximo",
              `${f1(r.fldMed)} / ${f1(r.fldMin)} / ${f1(r.fldMax)} %`,
              "",
            ],
          },
          {
            v: [
              "FLD no centro",
              r.fldCentro != null ? `${f1(r.fldCentro)} %` : "—",
              r.nivel
                ? `NBR 15575: ${NIVEL_15575[r.nivel]}`
                : "NBR 15575 não se aplica",
            ],
            cor: [
              "",
              "",
              r.nivel === "-" ? "#c92a2a" : r.nivel ? "#0b7a3e" : "#555",
            ],
          },
          {
            v: [
              "Área com FLD ≥ 2 %",
              `${f0(r.acima2 * 100)} %`,
              "da malha do plano de trabalho",
            ],
          },
          {
            v: [
              "Iluminância média",
              `≈ ${f0((r.fldMed * pn.eExt) / 100)} lx`,
              `com ${f0(pn.eExt)} lx externos (céu encoberto)`,
            ],
          },
        ],
      );
      q.t(M + 4, yy + 5, "▬ janela", 2.3, `fill="#1971c2"`);
      rodape(q, d);
      pages.push(q.svg());
    }
  }
  return pages;
}
