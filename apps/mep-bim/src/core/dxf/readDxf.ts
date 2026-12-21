// Leitor de DXF (ASCII ou binário) para usar plantas de arquitetura como fundo do projeto. Lê o espaço do
// modelo: linhas, polilinhas (com arcos), círculos, arcos, elipses, splines, textos e blocos
// inseridos (aninhados, com escala e rotação, inclusive os blocos de cotas). Camadas com cor e
// situação (desligada/congelada) e a unidade do desenho ($INSUNITS).
//
// Saída: só geometria 2D (X, Y), em unidades do desenho; quem usa converte para metros.

export type V2 = [number, number];

export interface DxfLayer {
  name: string;
  /** Cor ACI (1–255); negativa no arquivo = camada desligada. */
  color: number;
  off: boolean;
  frozen: boolean;
}

/** Geometria já "explodida": polilinhas e textos, no sistema do desenho (espaço do modelo). */
export type DxfItem =
  | { k: "pl"; layer: string; color: number; pts: V2[]; closed: boolean }
  | { k: "tx"; layer: string; color: number; p: V2; text: string; h: number; rot: number; align: "start" | "middle" | "end" };

/** Bloco inserido no espaço do modelo (1º nível): símbolos de tomadas, interruptores etc. */
export interface DxfInsert {
  name: string;
  layer: string;
  /** Ponto de inserção e rotação (rad), no sistema do desenho. */
  p: V2;
  rot: number;
  /** Escala X (negativa = espelhado). */
  sx: number;
  /** Atributos visíveis e invisíveis (etiqueta → valor). */
  attribs: Record<string, string>;
  /** Itens gerados pelo bloco em `items` (índices [início, fim)). */
  from: number;
  to: number;
}

export interface DxfDrawing {
  /** Fator da unidade do desenho para metros (null = não informada). */
  unitToM: number | null;
  insunits: number;
  layers: DxfLayer[];
  items: DxfItem[];
  /** Blocos inseridos no espaço do modelo (1º nível). */
  inserts?: DxfInsert[];
  /** Entidades ignoradas, por tipo (hachuras, imagens, sólidos 3D…). */
  ignored: Record<string, number>;
}

/** $INSUNITS → metros. */
const UNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 2.54e-8, 9: 2.54e-5, 10: 0.9144, 14: 0.1, 15: 10 };

interface Group {
  code: number;
  value: string;
}

/**
 * Texto do arquivo: UTF-8 (R2007+) ou Windows-1252 (versões antigas). Arquivos convertidos às vezes
 * misturam os dois; aí cada linha é lida no formato que funciona para ela.
 */
export function decodeDxf(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  try {
    return utf8.decode(bytes);
  } catch {
    const ansi = new TextDecoder("windows-1252");
    const out: string[] = [];
    let start = 0;
    for (let i = 0; i <= bytes.length; i++) {
      if (i < bytes.length && bytes[i] !== 10) continue;
      const line = bytes.subarray(start, i);
      try {
        out.push(utf8.decode(line));
      } catch {
        out.push(ansi.decode(line));
      }
      start = i + 1;
    }
    return out.join("\n");
  }
}

// ---- DXF binário -------------------------------------------------------------------------------

const BINARY_SENTINEL = "AutoCAD Binary DXF\r\n\x1a\0";
export const isBinaryDxf = (bytes: Uint8Array) => bytes.length >= 22 && String.fromCharCode(...bytes.subarray(0, 22)) === BINARY_SENTINEL;

/** Tipo do valor de um grupo no DXF binário, pela faixa do código. */
function binaryKind(code: number): "str" | "f64" | "i16" | "i32" | "i64" | "u8" | "bin" {
  if (code <= 9 || code === 100 || code === 102 || code === 105 || code === 999) return "str";
  if (code <= 59) return "f64";
  if (code <= 79) return "i16";
  if (code <= 99) return "i32";
  if (code < 110) return "str";
  if (code <= 149) return "f64";
  if (code <= 159) return "f64";
  if (code <= 169) return "i64";
  if (code <= 179) return "i16";
  if (code <= 209) return "i16";
  if (code <= 239) return "f64";
  if (code <= 289) return "i16";
  if (code <= 299) return "u8";
  if (code <= 309) return "str";
  if (code <= 319) return "bin";
  if (code <= 369) return "str";
  if (code <= 389) return "i16";
  if (code <= 399) return "str";
  if (code <= 409) return "i16";
  if (code <= 419) return "str";
  if (code <= 429) return "i32";
  if (code <= 439) return "str";
  if (code <= 449) return "i32";
  if (code <= 459) return "i64";
  if (code <= 469) return "f64";
  if (code <= 481) return "str";
  if (code === 1004) return "bin";
  if (code >= 1000 && code <= 1009) return "str";
  if (code >= 1010 && code <= 1059) return "f64";
  if (code >= 1060 && code <= 1070) return "i16";
  if (code === 1071) return "i32";
  return "str";
}

/**
 * Grupos de um DXF binário: após a sentinela, código do grupo (2 bytes a partir do R13; 1 byte nas
 * versões antigas, com 255 + 2 bytes para códigos maiores) e o valor no formato da faixa do código.
 * Os valores viram texto, como no DXF ASCII, para o resto da leitura ser a mesma.
 */
export function binaryGroups(bytes: Uint8Array): Group[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  const ansi = new TextDecoder("windows-1252");
  // R13+: o primeiro grupo (0, "SECTION") começa com dois bytes zero.
  const wide = bytes[22] === 0 && bytes[23] === 0;
  const out: Group[] = [];
  let i = 22;
  const n = bytes.length;
  const text = (start: number, end: number) => {
    const b = bytes.subarray(start, end);
    try {
      return utf8.decode(b);
    } catch {
      return ansi.decode(b);
    }
  };
  while (i < n) {
    let code: number;
    if (wide) {
      if (i + 2 > n) break;
      code = dv.getUint16(i, true);
      i += 2;
    } else {
      code = bytes[i++];
      if (code === 255) {
        if (i + 2 > n) break;
        code = dv.getUint16(i, true);
        i += 2;
      }
    }
    let value: string;
    switch (binaryKind(code)) {
      case "str": {
        let e = i;
        while (e < n && bytes[e] !== 0) e++;
        value = text(i, e);
        i = e + 1;
        break;
      }
      case "f64":
        if (i + 8 > n) return out;
        value = String(dv.getFloat64(i, true));
        i += 8;
        break;
      case "i16":
        if (i + 2 > n) return out;
        value = String(dv.getInt16(i, true));
        i += 2;
        break;
      case "i32":
        if (i + 4 > n) return out;
        value = String(dv.getInt32(i, true));
        i += 4;
        break;
      case "i64":
        if (i + 8 > n) return out;
        value = String(dv.getBigInt64(i, true));
        i += 8;
        break;
      case "u8":
        value = String(bytes[i++] ?? 0);
        break;
      case "bin": {
        // R13+: 1 byte de tamanho e os dados (descartados: só servem a objetos que não lemos).
        const len = bytes[i++] ?? 0;
        i += len;
        value = "";
        break;
      }
    }
    out.push({ code, value });
    if (code === 0 && value === "EOF") break;
  }
  return out;
}

function groupsOf(text: string): Group[] {
  const lines = text.split(/\r?\n/);
  const out: Group[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isFinite(code)) {
      i -= 1; // linha solta: ressincroniza
      continue;
    }
    out.push({ code, value: lines[i + 1] });
  }
  return out;
}

/** Entidade crua: tipo e os grupos (na ordem do arquivo). */
interface RawEnt {
  type: string;
  g: Group[];
}

const num = (e: RawEnt, code: number, d = 0) => {
  const x = e.g.find((q) => q.code === code);
  const v = x ? Number(x.value) : NaN;
  return Number.isFinite(v) ? v : d;
};
const str = (e: RawEnt, code: number, d = "") => e.g.find((q) => q.code === code)?.value.trim() ?? d;
const all = (e: RawEnt, code: number) => e.g.filter((q) => q.code === code).map((q) => Number(q.value));

/** Separa as seções e, nelas, as entidades (iniciadas por grupo 0). */
function sections(gs: Group[]) {
  const out: Record<string, RawEnt[]> = {};
  const header: Group[] = [];
  let i = 0;
  while (i < gs.length) {
    if (gs[i].code === 0 && gs[i].value.trim() === "SECTION" && gs[i + 1]?.code === 2) {
      const name = gs[i + 1].value.trim();
      i += 2;
      const ents: RawEnt[] = [];
      let cur: RawEnt | null = null;
      while (i < gs.length && !(gs[i].code === 0 && gs[i].value.trim() === "ENDSEC")) {
        const g = gs[i];
        if (name === "HEADER") header.push(g);
        else if (g.code === 0) {
          cur = { type: g.value.trim(), g: [] };
          ents.push(cur);
        } else cur?.g.push(g);
        i++;
      }
      out[name] = ents;
    }
    i++;
  }
  return { out, header };
}

function headerInsunits(header: Group[]): number {
  for (let i = 0; i < header.length; i++) {
    if (header[i].code === 9 && header[i].value.trim() === "$INSUNITS") {
      const v = Number(header[i + 1]?.value);
      return Number.isFinite(v) ? v : 0;
    }
  }
  return 0;
}

// ---- Transformações (INSERT) --------------------------------------------------------------------

/** Matriz afim 2D: [a, b, c, d, e, f] → x' = a·x + c·y + e; y' = b·x + d·y + f. */
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m: M, [x, y]: V2): V2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
const angleOf = (m: M) => Math.atan2(m[1], m[0]);

/** Eixo de extrusão (0,0,-1): o desenho está espelhado em X (sistema do objeto). */
function ocsMirror(e: RawEnt): boolean {
  return num(e, 230, 1) < 0;
}

// ---- Geometria ------------------------------------------------------------------------------------

function arcPts(c: V2, r: number, a0: number, a1: number, seg?: number): V2[] {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += Math.PI * 2;
  const n = seg ?? Math.max(4, Math.min(64, Math.ceil((sweep / (Math.PI * 2)) * 48)));
  const out: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return out;
}

/** Trecho de polilinha com bojo (bulge) entre p e q. */
function bulgePts(p: V2, q: V2, bulge: number): V2[] {
  if (Math.abs(bulge) < 1e-9) return [q];
  const th = 4 * Math.atan(bulge);
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (d < 1e-12) return [q];
  const r = d / (2 * Math.sin(th / 2));
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const h = r * Math.cos(th / 2);
  const ux = (q[0] - p[0]) / d;
  const uy = (q[1] - p[1]) / d;
  const c: V2 = [mx - uy * h, my + ux * h];
  const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]);
  const n = Math.max(2, Math.min(32, Math.ceil(Math.abs(th) / (Math.PI / 12))));
  const out: V2[] = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (th * i) / n;
    out.push([c[0] + Math.abs(r) * Math.cos(a), c[1] + Math.abs(r) * Math.sin(a)]);
  }
  out[out.length - 1] = q;
  return out;
}

/** Pontos de uma B-spline pelos pontos de controle (de Boor), ou os pontos de ajuste. */
function splinePts(e: RawEnt): V2[] {
  const xs = all(e, 10);
  const ys = all(e, 20);
  const ctrl: V2[] = xs.map((x, i) => [x, ys[i] ?? 0]);
  const fx = all(e, 11);
  const fy = all(e, 21);
  const fit: V2[] = fx.map((x, i) => [x, fy[i] ?? 0]);
  const deg = num(e, 71, 3);
  const knots = all(e, 40);
  if (ctrl.length > deg && knots.length === ctrl.length + deg + 1) {
    const out: V2[] = [];
    const t0 = knots[deg];
    const t1 = knots[knots.length - deg - 1];
    const n = Math.min(200, ctrl.length * 8);
    for (let s = 0; s <= n; s++) {
      const t = s === n ? t1 - 1e-9 : t0 + ((t1 - t0) * s) / n;
      let k = deg;
      while (k < knots.length - deg - 2 && t >= knots[k + 1]) k++;
      const d: V2[] = [];
      for (let j = 0; j <= deg; j++) d.push([...ctrl[k - deg + j]] as V2);
      for (let r = 1; r <= deg; r++)
        for (let j = deg; j >= r; j--) {
          const i = k - deg + j;
          const den = knots[i + deg - r + 1] - knots[i];
          const a = den ? (t - knots[i]) / den : 0;
          d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1]];
        }
      out.push(d[deg]);
    }
    return out;
  }
  return fit.length >= 2 ? fit : ctrl;
}

/** Limpa os códigos de formatação do MTEXT (\P, \f…;, {}, %%c…). */
export function cleanMText(raw: string): string {
  return raw
    .replace(/\\P/g, "\n")
    .replace(/\\[ACcFfHhQqTtWw][^;]*;/g, "")
    .replace(/\\[LlOoKk]/g, "")
    .replace(/\\S([^;]*);/g, (_, s: string) => s.replace(/[#^]/g, "/"))
    .replace(/\\~/g, " ")
    .replace(/[{}]/g, "")
    .replace(/%%[cC]/g, "Ø")
    .replace(/%%[dD]/g, "°")
    .replace(/%%[pP]/g, "±")
    .replace(/%%[uUoO]/g, "")
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

// ---- Leitura ---------------------------------------------------------------------------------------

export function readDxf(input: Uint8Array | string): DxfDrawing {
  const gs = typeof input !== "string" && isBinaryDxf(input) ? binaryGroups(input) : groupsOf(typeof input === "string" ? input : decodeDxf(input));
  if (!gs.some((g) => g.code === 0 && g.value.trim() === "SECTION")) throw new Error("O arquivo não parece um DXF.");
  const { out: sec, header } = sections(gs);
  const insunits = headerInsunits(header);

  // Camadas
  const layers = new Map<string, DxfLayer>();
  for (const e of sec.TABLES ?? []) {
    if (e.type !== "LAYER") continue;
    const name = str(e, 2);
    if (!name) continue;
    const c = num(e, 62, 7);
    const flags = num(e, 70, 0);
    layers.set(name, { name, color: Math.abs(c) || 7, off: c < 0, frozen: (flags & 1) === 1 });
  }

  // Blocos: entidades entre BLOCK e ENDBLK, com o ponto base.
  const blocks = new Map<string, { base: V2; ents: RawEnt[] }>();
  let curBlock: { name: string; base: V2; ents: RawEnt[] } | null = null;
  for (const e of sec.BLOCKS ?? []) {
    if (e.type === "BLOCK") curBlock = { name: str(e, 2), base: [num(e, 10), num(e, 20)], ents: [] };
    else if (e.type === "ENDBLK") {
      if (curBlock) blocks.set(curBlock.name, { base: curBlock.base, ents: curBlock.ents });
      curBlock = null;
    } else curBlock?.ents.push(e);
  }

  const items: DxfItem[] = [];
  const inserts: DxfInsert[] = [];
  const ignored: Record<string, number> = {};
  const skip = (t: string) => (ignored[t] = (ignored[t] ?? 0) + 1);

  /** Junta VERTEX/SEQEND ao POLYLINE anterior (formato antigo). */
  function withVertices(list: RawEnt[]): (RawEnt & { verts?: RawEnt[]; attribs?: RawEnt[] })[] {
    const res: (RawEnt & { verts?: RawEnt[]; attribs?: RawEnt[] })[] = [];
    for (const e of list) {
      const last = res[res.length - 1];
      if (e.type === "VERTEX" && last?.type === "POLYLINE") (last.verts ??= []).push(e);
      else if (e.type === "ATTRIB" && last?.type === "INSERT") (last.attribs ??= []).push(e);
      else if (e.type === "SEQEND") continue;
      else res.push(e);
    }
    return res;
  }
  const blockEnts = new Map<string, ReturnType<typeof withVertices>>();

  /** Camada efetiva: entidades na camada "0" de um bloco herdam a camada do INSERT. */
  const effLayer = (e: RawEnt, parent: string) => {
    const l = str(e, 8, "0");
    return l === "0" && parent ? parent : l;
  };
  /** Cor: 256 = da camada; 0 = do bloco. */
  const effColor = (e: RawEnt, layer: string, parentColor: number) => {
    const c = num(e, 62, 256);
    if (c === 0) return parentColor;
    if (c === 256 || c < 0) return layers.get(layer)?.color ?? 7;
    return c;
  };

  function emit(list: ReturnType<typeof withVertices>, m: M, parentLayer: string, parentColor: number, depth: number) {
    for (const e of list) {
      if (num(e, 67, 0) === 1) continue; // espaço do papel
      const layer = effLayer(e, parentLayer);
      const color = effColor(e, layer, parentColor);
      const mirror = ocsMirror(e);
      const em: M = mirror ? mul(m, [-1, 0, 0, 1, 0, 0]) : m;
      const pl = (pts: V2[], closed = false) => {
        if (pts.length >= 2) items.push({ k: "pl", layer, color, pts: pts.map((p) => ap(em, p)), closed });
      };
      switch (e.type) {
        case "LINE":
          pl([
            [num(e, 10), num(e, 20)],
            [num(e, 11), num(e, 21)],
          ]);
          break;
        case "LWPOLYLINE": {
          const xs = all(e, 10);
          const ys = all(e, 20);
          // Bojo por vértice: o grupo 42 vem depois do 20 do vértice a que pertence.
          const bulges: number[] = xs.map(() => 0);
          let vi = -1;
          for (const g of e.g) {
            if (g.code === 10) vi++;
            else if (g.code === 42 && vi >= 0) bulges[vi] = Number(g.value) || 0;
          }
          const closed = (num(e, 70, 0) & 1) === 1;
          const vs: V2[] = xs.map((x, i) => [x, ys[i] ?? 0]);
          const pts: V2[] = vs.length ? [vs[0]] : [];
          for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) pts.push(...bulgePts(vs[i], vs[(i + 1) % vs.length], bulges[i]));
          pl(pts, false);
          break;
        }
        case "POLYLINE": {
          const flags = num(e, 70, 0);
          if (flags & (16 | 64)) {
            skip("POLYLINE 3D/malha");
            break;
          }
          const vs = (e as { verts?: RawEnt[] }).verts ?? [];
          const pts: V2[] = vs.length ? [[num(vs[0], 10), num(vs[0], 20)]] : [];
          const closed = (flags & 1) === 1;
          for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) {
            const a: V2 = [num(vs[i], 10), num(vs[i], 20)];
            const b = vs[(i + 1) % vs.length];
            pts.push(...bulgePts(a, [num(b, 10), num(b, 20)], num(vs[i], 42)));
          }
          pl(pts);
          break;
        }
        case "CIRCLE":
          pl(arcPts([num(e, 10), num(e, 20)], num(e, 40), 0, Math.PI * 2, 48));
          break;
        case "ARC":
          pl(arcPts([num(e, 10), num(e, 20)], num(e, 40), (num(e, 50) * Math.PI) / 180, (num(e, 51) * Math.PI) / 180));
          break;
        case "ELLIPSE": {
          const c: V2 = [num(e, 10), num(e, 20)];
          const mj: V2 = [num(e, 11), num(e, 21)];
          const ratio = num(e, 40, 1);
          const t0 = num(e, 41, 0);
          let t1 = num(e, 42, Math.PI * 2);
          if (t1 <= t0) t1 += Math.PI * 2;
          const mn: V2 = [-mj[1] * ratio, mj[0] * ratio];
          const n = 48;
          const pts: V2[] = [];
          for (let i = 0; i <= n; i++) {
            const t = t0 + ((t1 - t0) * i) / n;
            pts.push([c[0] + mj[0] * Math.cos(t) + mn[0] * Math.sin(t), c[1] + mj[1] * Math.cos(t) + mn[1] * Math.sin(t)]);
          }
          pl(pts);
          break;
        }
        case "SPLINE":
          pl(splinePts(e));
          break;
        case "SOLID":
        case "TRACE": {
          const p: V2[] = [
            [num(e, 10), num(e, 20)],
            [num(e, 11), num(e, 21)],
            [num(e, 13), num(e, 23)],
            [num(e, 12), num(e, 22)],
          ];
          pl([...p, p[0]]);
          break;
        }
        case "TEXT":
        case "ATTRIB":
        case "MTEXT": {
          const isM = e.type === "MTEXT";
          let raw = isM ? e.g.filter((g) => g.code === 3).map((g) => g.value).join("") + str(e, 1) : str(e, 1);
          if (!raw) break;
          raw = isM ? cleanMText(raw) : cleanMText(raw.replace(/\\P/g, " "));
          if (!raw) break;
          const h = num(e, 40, 1);
          let p: V2 = [num(e, 10), num(e, 20)];
          let rot = (num(e, 50, 0) * Math.PI) / 180;
          let align: "start" | "middle" | "end" = "start";
          if (isM) {
            const dx = num(e, 11, NaN);
            if (Number.isFinite(dx)) rot = Math.atan2(num(e, 21, 0), dx);
            const ap71 = num(e, 71, 1);
            align = [2, 5, 8].includes(ap71) ? "middle" : [3, 6, 9].includes(ap71) ? "end" : "start";
          } else {
            const hj = num(e, 72, 0);
            if (hj === 1 || hj === 4 || hj === 2) {
              p = [num(e, 11, p[0]), num(e, 21, p[1])];
              align = hj === 2 ? "end" : "middle";
            }
          }
          const s = scaleOf(em);
          for (const [i, line] of raw.split("\n").entries()) {
            const q = ap(em, [p[0] + Math.sin(rot) * h * 1.6 * i, p[1] - Math.cos(rot) * h * 1.6 * i]);
            items.push({ k: "tx", layer, color, p: q, text: line, h: h * s, rot: rot + angleOf(em), align });
          }
          break;
        }
        case "INSERT":
        case "DIMENSION": {
          const name = str(e, 2);
          const b = blocks.get(name);
          if (!b || depth > 12) break;
          if (!blockEnts.has(name)) blockEnts.set(name, withVertices(b.ents));
          const sx = e.type === "DIMENSION" ? 1 : num(e, 41, 1);
          const sy = e.type === "DIMENSION" ? 1 : num(e, 42, sx);
          const rot = e.type === "DIMENSION" ? 0 : (num(e, 50, 0) * Math.PI) / 180;
          const ins: V2 = e.type === "DIMENSION" ? [0, 0] : [num(e, 10), num(e, 20)];
          const cols = Math.max(1, Math.min(100, num(e, 70, 1)));
          const rows = Math.max(1, Math.min(100, num(e, 71, 1)));
          const from = items.length;
          const cs = num(e, 44, 0);
          const rs = num(e, 45, 0);
          for (let r = 0; r < rows; r++)
            for (let c = 0; c < cols; c++) {
              const [co, si] = [Math.cos(rot), Math.sin(rot)];
              const off: V2 = [ins[0] + co * c * cs - si * r * rs, ins[1] + si * c * cs + co * r * rs];
              const local: M = mul([co * sx, si * sx, -si * sy, co * sy, off[0], off[1]], [1, 0, 0, 1, -b.base[0], -b.base[1]]);
              emit(blockEnts.get(name)!, mul(em, local), layer === "0" ? parentLayer : layer, color, depth + 1);
            }
          for (const a of (e as { attribs?: RawEnt[] }).attribs ?? []) {
            if ((num(a, 70, 0) & 1) === 1) continue; // atributo invisível
            emit([a], em, layer, color, depth + 1);
          }
          if (depth === 0 && e.type === "INSERT") {
            const attribs: Record<string, string> = {};
            for (const a of (e as { attribs?: RawEnt[] }).attribs ?? []) attribs[str(a, 2)] = str(a, 1);
            inserts.push({ name, layer, p: ap(em, ins), rot: rot + angleOf(em), sx, attribs, from, to: items.length });
          }
          break;
        }
        case "POINT":
        case "VIEWPORT":
        case "ATTDEF":
          break;
        default:
          skip(e.type);
      }
    }
  }

  emit(withVertices(sec.ENTITIES ?? []), I, "", 7, 0);
  // Camadas usadas que não estão na tabela.
  for (const it of items) if (!layers.has(it.layer)) layers.set(it.layer, { name: it.layer, color: 7, off: false, frozen: false });
  return { unitToM: UNITS[insunits] ?? null, insunits, layers: [...layers.values()], items, inserts, ignored };
}

/** Cor ACI básica → hex (1–9 e cinzas; as demais, aproximadas pela roda de cores). */
export function aciHex(c: number): string {
  const base: Record<number, string> = { 1: "#ff0000", 2: "#ffff00", 3: "#00ff00", 4: "#00ffff", 5: "#0000ff", 6: "#ff00ff", 7: "#000000", 8: "#808080", 9: "#c0c0c0", 250: "#333333", 251: "#505050", 252: "#696969", 253: "#828282", 254: "#bebebe", 255: "#ffffff" };
  if (base[c]) return base[c];
  if (c >= 10 && c <= 249) {
    const hue = ((Math.floor((c - 10) / 10) * 15) % 360) / 360;
    const sub = (c - 10) % 10;
    const l = sub % 2 === 0 ? 0.5 : 0.65;
    const s = sub < 2 ? 1 : sub < 4 ? 0.8 : sub < 6 ? 0.6 : sub < 8 ? 0.45 : 0.3;
    const f = (n: number) => {
      const k = (n + hue * 12) % 12;
      const a = s * Math.min(l, 1 - l);
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
        .toString(16)
        .padStart(2, "0");
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }
  return "#000000";
}
