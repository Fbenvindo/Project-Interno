// Lista de materiais do bandejamento: barras, conexões, junções e parafusos, terminais, suportes e
// fixação (tirantes, chumbadores, porcas, arruelas). Descrições genéricas; o código de cada item vem
// de uma tabela importada pelo escritório (Descrição; Código), nunca do repositório.
import {
  trayBars,
  trayDescription,
  trayGauge,
  trayKindOf,
  trayModelOf,
  TRAY_FINISH_LABEL,
} from "./bandejamento";
import type { InstallSettings } from "./conduits";
import { RUN_TYPE_BY_ID, runFittings, runSegments, type Run } from "./runs";
import { supportLabel, traySupports } from "./traySupports";

export type BomGroup =
  | "Bandejas"
  | "Conexões"
  | "Acessórios"
  | "Suportes"
  | "Fixação";
export const BOM_GROUPS: BomGroup[] = [
  "Bandejas",
  "Conexões",
  "Acessórios",
  "Suportes",
  "Fixação",
];

export interface BomLine {
  group: BomGroup;
  description: string;
  unit: "pç" | "barra" | "m";
  qty: number;
  /** Bandejas e tirantes: metros (as barras saem do comprimento). */
  meters?: number;
  /** Quantidade com parte estimada (tirantes sem laje conhecida). */
  estimated?: boolean;
  /** Código e preço unitário da tabela importada. */
  code?: string;
  price?: number;
}

const isTray = (r: Run) =>
  RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined === "CABLETRAYSEGMENT" &&
  !!trayKindOf(r.typeId);
const finishOf = (r: Pick<Run, "typeId" | "params">) =>
  TRAY_FINISH_LABEL[trayModelOf(r).finish].toLowerCase();
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Bocas de uma conexão (cada uma leva uma emenda com o trecho reto). */
const MOUTHS = { curva: 2, te: 3, reducao: 2, terminal: 0 } as const;

/** Emenda entre barras/peças: junções (peças) e parafusos de cada emenda. */
function splice(r: Run): { item: string; per: number; bolts: number } {
  const kind = trayKindOf(r.typeId)!;
  const h = r.size.height;
  const finish = finishOf(r);
  if (kind === "perfilado")
    return {
      item: `Tala de emenda para perfilado 38 mm, ${finish}`,
      per: 1,
      bolts: 2,
    };
  const holes = h >= 100 ? 8 : 4;
  const what = kind === "leito" ? "para leito " : "";
  // Uma junção em cada parede (ou longarina).
  return {
    item: `Junção simples ${what}${holes} furos, altura ${h} mm, ${finish}`,
    per: 2,
    bolts: 2 * holes,
  };
}

export function trayBom(
  allRuns: Run[],
  opts: {
    settings?: InstallSettings;
    ceilingAt?: (x: number, z: number, y: number) => number | null;
  } = {},
): BomLine[] {
  const runs = allRuns.filter(isTray);
  const lines = new Map<string, BomLine>();
  const add = (
    group: BomGroup,
    description: string,
    unit: BomLine["unit"],
    qty: number,
    meters?: number,
    estimated?: boolean,
  ) => {
    if (qty <= 0) return;
    const k = `${group}|${description}|${unit}`;
    const l = lines.get(k) ?? { group, description, unit, qty: 0 };
    l.qty += qty;
    if (meters != null) l.meters = r2((l.meters ?? 0) + meters);
    if (estimated) l.estimated = true;
    lines.set(k, l);
  };
  const byId = new Map(allRuns.map((r) => [r.id, r]));
  const bolt = (n: number) => {
    add("Acessórios", 'Parafuso lentilha autotravante 1/4" x 5/8"', "pç", n);
    add("Acessórios", 'Porca sextavada 1/4"', "pç", n);
  };

  // Barras e emendas entre barras.
  for (const r of runs) {
    const desc = trayDescription(r);
    const sp = splice(r);
    for (const sg of runSegments(r)) {
      if (sg.length < 1e-3) continue;
      const b = trayBars(r, sg.length);
      add("Bandejas", desc, "barra", b.bars, sg.length);
      add("Acessórios", sp.item, "pç", b.joints * sp.per);
      bolt(b.joints * sp.bolts);
    }
  }

  // Conexões (nomes do catálogo) e as emendas nas bocas delas.
  for (const f of runFittings(allRuns)) {
    if (!f.tray || f.secondary) continue;
    const r = byId.get(f.runId)!;
    const host = (f.hostId != null ? byId.get(f.hostId) : null) ?? r;
    if (!isTray(host)) continue;
    const m = trayModelOf(host);
    const gauge = trayGauge(m, f.size.width);
    const size =
      f.kind === "reducao" ? f.size.label : `${f.size.width}x${f.size.height}`;
    const detail =
      f.kind === "terminal"
        ? finishOf(host)
        : `chapa ${gauge}, ${finishOf(host)}`;
    add("Conexões", `${f.label} ${size} mm, ${detail}`, "pç", 1);
    const mouths =
      f.kind === "te" && f.tray.kind === "te" && f.tray.cross
        ? 4
        : MOUTHS[f.kind];
    const sp = splice(host);
    add("Acessórios", sp.item, "pç", mouths * sp.per);
    bolt(mouths * sp.bolts + (f.kind === "terminal" ? 4 : 0));
  }

  // Suportes e fixação.
  for (const s of traySupports(runs, opts)) {
    const r = byId.get(s.runId)!;
    add("Suportes", supportLabel(r, s), "pç", 1);
    if (s.kind === "suspenso") {
      const m = s.rods * s.rod;
      add(
        "Fixação",
        `Vergalhão rosca total ${s.rodSize} (barra de 3 m)`,
        "m",
        r2(m),
        m,
        s.estimated,
      );
      add("Fixação", `Chumbador CB ${s.rodSize}`, "pç", s.rods);
      add("Fixação", `Porca sextavada ${s.rodSize}`, "pç", 2 * s.rods);
      add("Fixação", `Arruela lisa ${s.rodSize}`, "pç", 2 * s.rods);
    } else {
      add("Fixação", 'Parafuso sextavado 5/16" com bucha S10', "pç", 2);
    }
  }

  const out = [...lines.values()];
  for (const l of out) {
    if (l.unit === "m") {
      // Vergalhão: metros arredondados e barras de 3 m.
      l.qty = r2(l.qty);
      l.meters = r2(l.meters ?? l.qty);
    }
  }
  return out.sort(
    (a, b) =>
      BOM_GROUPS.indexOf(a.group) - BOM_GROUPS.indexOf(b.group) ||
      a.description.localeCompare(b.description, "pt-BR"),
  );
}

// ---- Tabela de códigos ---------------------------------------------------------------------

export interface CodeEntry {
  code: string;
  price?: number;
}
export type CodeTable = Record<string, CodeEntry>;

/** Chave de comparação: sem acentos, caixa, aspas tipográficas e espaços repetidos. */
export function codeKey(description: string): string {
  return description
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[″”“]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Lê um CSV (; , ou tabulação) com colunas Descrição e Código (Preço opcional). */
export function parseCodeTable(text: string): {
  table: CodeTable;
  count: number;
  error?: string;
} {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","]
    .map((c) => [c, first.split(c).length] as const)
    .sort((a, b) => b[1] - a[1])[0][0];
  const rows = parseCsv(src, sep);
  if (!rows.length) return { table: {}, count: 0, error: "Arquivo vazio." };
  const head = rows[0].map((h) => codeKey(h));
  const di = head.findIndex((h) => h.startsWith("descri"));
  const ci = head.findIndex((h) => h.startsWith("cod"));
  const pi = head.findIndex(
    (h) => h.startsWith("preco") || h.startsWith("valor"),
  );
  if (di < 0 || ci < 0)
    return {
      table: {},
      count: 0,
      error: "A tabela precisa das colunas Descrição e Código.",
    };
  const table: CodeTable = {};
  let count = 0;
  for (const row of rows.slice(1)) {
    const d = (row[di] ?? "").trim();
    const c = (row[ci] ?? "").trim();
    if (!d || !c) continue;
    const pr =
      pi >= 0
        ? Number(
            (row[pi] ?? "")
              .replace(/[^\d,.-]/g, "")
              .replace(/\.(?=\d{3}(\D|$))/g, "")
              .replace(",", "."),
          )
        : NaN;
    table[codeKey(d)] = {
      code: c,
      ...(Number.isFinite(pr) && pr > 0 ? { price: pr } : {}),
    };
    count++;
  }
  return { table, count };
}

function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && !cell) q = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** Aplica os códigos (e preços) da tabela às linhas da lista. */
export function withCodes(lines: BomLine[], table: CodeTable): BomLine[] {
  return lines.map((l) => {
    const e = table[codeKey(l.description)];
    return e ? { ...l, code: e.code, price: e.price } : l;
  });
}
