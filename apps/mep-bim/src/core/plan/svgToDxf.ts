// Folha inteira em DXF (R12, ASCII, mm 1:1): converte o SVG da folha gerado pelo app (quadro,
// vistas, legenda, carimbo, marcas de dobra) em LINE, LWPOLYLINE→POLYLINE, CIRCLE, SOLID e TEXT.
// Só entende o SVG que o próprio app gera (sem <path>); imagens (vistas 3D e logos) ficam só com o
// contorno, na camada IMAGENS.

type M = [number, number, number, number, number, number]; // a b c d e f (SVG)
type P = [number, number];

const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: M, [x, y]: P): P => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function parseTransform(t: string | undefined): M {
  let m = I;
  if (!t) return m;
  for (const [, fn, args] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    if (fn === "translate") m = mul(m, [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]);
    else if (fn === "scale") m = mul(m, [a[0], 0, 0, a[1] ?? a[0], 0, 0]);
    else if (fn === "matrix" && a.length === 6) m = mul(m, a as M);
    else if (fn === "rotate") {
      const r = ((a[0] ?? 0) * Math.PI) / 180;
      const [cx, cy] = [a[1] ?? 0, a[2] ?? 0];
      m = mul(m, [1, 0, 0, 1, cx, cy]);
      m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
      m = mul(m, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

const unesc = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");

/** Cor SVG → ACI (as cores básicas mais próximas; preto/branco → 7). */
const ACI_RGB: [number, [number, number, number]][] = [
  [1, [255, 0, 0]],
  [2, [255, 255, 0]],
  [3, [0, 255, 0]],
  [4, [0, 255, 255]],
  [5, [0, 0, 255]],
  [6, [255, 0, 255]],
  [8, [128, 128, 128]],
  [9, [192, 192, 192]],
  [30, [255, 127, 0]],
];
function aci(color: string | undefined): number {
  if (!color) return 7;
  let m = /^#([0-9a-f]{6})$/i.exec(color);
  let rgb: [number, number, number] | null = null;
  if (m) rgb = [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  else if ((m = /^#([0-9a-f]{3})$/i.exec(color))) rgb = [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as [number, number, number];
  if (!rgb) return 7;
  const [r, g, b] = rgb;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 24 && (r < 90 || r > 235)) return 7;
  let best = 7;
  let bd = Infinity;
  for (const [i, c] of ACI_RGB) {
    const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < bd) [bd, best] = [d, i];
  }
  return best;
}

const num = (v: string | undefined, d = 0) => (v == null || v === "" ? d : Number(v));
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
/**
 * Estilo de texto STANDARD em Arial (TrueType), a mesma fonte da folha no app: sem ele o AutoCAD usa
 * a txt.shx, mais larga e sem alguns caracteres (o travessão vira "?").
 */
export function textStyleTable(font = "arial.ttf"): string[] {
  return ["0", "TABLE", "2", "STYLE", "70", "1", "0", "STYLE", "2", "STANDARD", "70", "0", "40", "0", "41", "1", "50", "0", "71", "0", "42", "2.5", "3", font, "4", "", "0", "ENDTAB"];
}
const dxfText = (s: string) => s.replace(/[^\x20-\x7E]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);

interface Frame {
  m: M;
  layer: string;
}

/** Converte o SVG da folha (mm, Y para baixo) em DXF R12 em mm, Y para cima. */
export function sheetSvgToDxf(svg: string, sheetH: number): string {
  const ents: string[] = [];
  const g = (code: number, v: string | number) => ents.push(String(code), typeof v === "number" ? n(v) : v);
  const layers = new Set<string>(["FOLHA"]);
  let dashed = false;
  const flip = ([x, y]: P): P => [x, sheetH - y];

  const head = (type: string, layer: string, color: number, dash?: boolean) => {
    layers.add(layer);
    g(0, type);
    g(8, layer);
    if (dash) {
      dashed = true;
      g(6, "DASHED");
    }
    if (color !== 7) g(62, color);
  };
  const line = (a: P, b: P, f: Frame, color: number, dash: boolean) => {
    const [p, q] = [flip(apply(f.m, a)), flip(apply(f.m, b))];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-4) return;
    head("LINE", f.layer, color, dash);
    g(10, p[0]);
    g(20, p[1]);
    g(30, 0);
    g(11, q[0]);
    g(21, q[1]);
    g(31, 0);
  };
  const poly = (pts: P[], closed: boolean, f: Frame, color: number, dash: boolean) => {
    if (pts.length < 2) return;
    head("POLYLINE", f.layer, color, dash);
    g(66, 1);
    g(10, 0);
    g(20, 0);
    g(30, 0);
    g(70, closed ? 1 : 0);
    for (const q of pts) {
      const p = flip(apply(f.m, q));
      g(0, "VERTEX");
      g(8, f.layer);
      g(10, p[0]);
      g(20, p[1]);
      g(30, 0);
    }
    g(0, "SEQEND");
    g(8, f.layer);
  };
  const solid = (pts: P[], f: Frame, color: number) => {
    const q = pts.map((p) => flip(apply(f.m, p)));
    // SOLID: 1-2-4-3 (o 3º e o 4º vértices trocados).
    const order = q.length === 3 ? [q[0], q[1], q[2], q[2]] : [q[0], q[1], q[3], q[2]];
    head("SOLID", f.layer, color);
    order.forEach((p, i) => {
      g(10 + i, p[0]);
      g(20 + i, p[1]);
      g(30 + i, 0);
    });
  };
  const text = (s: string, x: number, y: number, size: number, anchor: string, baseline: string, f: Frame, color: number, widthFactor = 1) => {
    if (!s.trim()) return;
    const m = f.m;
    const p = flip(apply(m, [x, y]));
    const h = (size / 1.4) * scaleOf(m);
    const rot = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
    const ha = anchor === "middle" ? 1 : anchor === "end" ? 2 : 0;
    const va = baseline === "central" || baseline === "middle" ? 2 : baseline === "hanging" || baseline === "text-before-edge" ? 3 : 0;
    head("TEXT", f.layer, color);
    g(10, p[0]);
    g(20, p[1]);
    g(30, 0);
    g(40, h);
    g(1, dxfText(s));
    if (Math.abs(rot) > 0.01) g(50, rot);
    if (Math.abs(widthFactor - 1) > 0.01) g(41, widthFactor);
    if (ha || va) {
      g(72, ha);
      g(11, p[0]);
      g(21, p[1]);
      g(31, 0);
      g(73, va);
    }
  };

  const stack: { tag: string; f: Frame }[] = [];
  let cur: Frame = { m: I, layer: "FOLHA" };
  let pendingText: { attrs: Record<string, string>; f: Frame; body: string; halo?: boolean } | null = null;
  const re = /<(\/?)([a-zA-Z]+)((?:\s+[^\s=>/]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let viewN = 0;
  for (const m of svg.matchAll(re)) {
    if (m[5] != null) {
      if (pendingText) pendingText.body += m[5];
      continue;
    }
    const [, close, tagRaw, attrStr, self] = m;
    const tag = tagRaw.toLowerCase();
    if (pendingText && tag !== "text") {
      // <tspan>: guarda as marcas para separar as linhas.
      if (tag === "tspan" && !close) pendingText.body += `\u0001${/dy="([^"]*)"/.exec(attrStr)?.[1] ?? "0"}\u0002`;
      continue;
    }
    if (close) {
      if (tag === "text" && pendingText) {
        const { attrs: a, f, body, halo: isHalo } = pendingText;
        pendingText = null;
        if (isHalo) continue;
        const size = num(a["font-size"], 3);
        const parts = body.split("\u0001").filter((s, i) => i > 0 || s.trim());
        let y = num(a.y);
        const color = aci(a.fill);
        const tl = a.textLength ? Number(a.textLength) : 0;
        for (const part of parts) {
          const mm = /^([^\u0002]*)\u0002([\s\S]*)$/.exec(part);
          if (mm) y += num(mm[1]);
          const s = unesc(mm ? mm[2] : part).replace(/\s+/g, " ").trim();
          const est = s.length * size * 0.6;
          text(s, num(a.x), y, size, a["text-anchor"] ?? "start", a["dominant-baseline"] ?? "", f, color, tl && est > tl ? tl / est : 1);
        }
        continue;
      }
      if (!stack.some((t) => t.tag === tag)) continue;
      while (stack.length) {
        const top = stack.pop()!;
        cur = top.f;
        if (top.tag === tag) break;
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, k, v] of attrStr.matchAll(/([^\s=]+)="([^"]*)"/g)) attrs[k] = unesc(v);
    const f: Frame = { m: mul(cur.m, parseTransform(attrs.transform)), layer: cur.layer };
    const stroke = attrs.stroke && attrs.stroke !== "none" ? attrs.stroke : null;
    const color = aci(stroke ?? attrs.fill);
    const dash = !!attrs["stroke-dasharray"];
    if (tag === "g" || tag === "svg") {
      if (tag === "g") {
        const id = attrs.id ?? "";
        if (id === "planta" || id.startsWith("vista-")) f.layer = `VISTA-${++viewN}`;
        else if (id === "dobras") f.layer = "DOBRAS";
        else if (id === "norte") f.layer = "NORTE";
      } else if (stack.length || cur.m !== I) {
        // <svg> interno (carimbo): encaixa o viewBox no retângulo, centrado (meet).
        const [x, y, w, h] = [num(attrs.x), num(attrs.y), num(attrs.width), num(attrs.height)];
        const vb = (attrs.viewBox ?? `0 0 ${w} ${h}`).split(/[\s,]+/).map(Number);
        const s = Math.min(w / vb[2], h / vb[3]);
        const ox = x + (w - vb[2] * s) / 2 - vb[0] * s;
        const oy = y + (h - vb[3] * s) / 2 - vb[1] * s;
        f.m = mul(cur.m, [s, 0, 0, s, ox, oy]);
        f.layer = "CARIMBO";
      }
      if (!self) {
        stack.push({ tag, f: cur });
        cur = f;
      }
      continue;
    }
    if (tag === "text") {
      if (self) continue;
      // Halo branco sob o texto (legibilidade na tela): no DXF ficaria um texto duplicado.
      const halo = attrs["paint-order"] === "stroke" && /^#?(fff|ffffff|white)$/i.test(attrs.stroke ?? "");
      pendingText = { attrs, f, body: "", halo };
      continue;
    }
    if (tag === "line") {
      line([num(attrs.x1), num(attrs.y1)], [num(attrs.x2), num(attrs.y2)], f, color, dash);
    } else if (tag === "rect") {
      const [x0, y0, w0, h0] = [num(attrs.x), num(attrs.y), num(attrs.width), num(attrs.height)];
      // Fundo branco da folha: vira o limite do papel (linha de corte), na camada FOLHA-LIMITE.
      if (!stroke && f.layer === "FOLHA" && x0 === 0 && y0 === 0 && Math.abs(h0 - sheetH) < 0.01) {
        poly([[0, 0], [w0, 0], [w0, h0], [0, h0]], true, { ...f, layer: "FOLHA-LIMITE" }, 7, false);
        continue;
      }
      if (!stroke) continue;
      const [x, y, w, h] = [num(attrs.x), num(attrs.y), num(attrs.width), num(attrs.height)];
      poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, f, color, dash);
    } else if (tag === "polyline" || tag === "polygon") {
      const v = (attrs.points ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
      const pts: P[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
      const filled = tag === "polygon" && attrs.fill && attrs.fill !== "none";
      // Fundo translúcido (eletrocalha, área livre): sem transparência no DXF R12, fica de fora.
      if (filled && attrs.opacity != null && Number(attrs.opacity) < 1) continue;
      if (filled && pts.length >= 3 && pts.length <= 4) solid(pts, f, aci(attrs.fill));
      else poly(pts, tag === "polygon", f, color, dash);
    } else if (tag === "circle") {
      const c = flip(apply(f.m, [num(attrs.cx), num(attrs.cy)]));
      head("CIRCLE", f.layer, color, dash);
      g(10, c[0]);
      g(20, c[1]);
      g(30, 0);
      g(40, num(attrs.r) * scaleOf(f.m));
    } else if (tag === "image") {
      const [x, y, w, h] = [num(attrs.x), num(attrs.y), num(attrs.width), num(attrs.height)];
      poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, { ...f, layer: "IMAGENS" }, 8, false);
    }
    if (!self && tag !== "line" && tag !== "rect" && tag !== "polyline" && tag !== "polygon" && tag !== "circle" && tag !== "image") {
      stack.push({ tag, f: cur });
      cur = f;
    }
  }

  const out: string[] = [];
  const h = (code: number, v: string | number) => out.push(String(code), typeof v === "number" ? n(v) : v);
  h(0, "SECTION");
  h(2, "HEADER");
  h(9, "$ACADVER");
  h(1, "AC1009");
  h(9, "$INSUNITS");
  h(70, 4);
  h(0, "ENDSEC");
  h(0, "SECTION");
  h(2, "TABLES");
  h(0, "TABLE");
  h(2, "LTYPE");
  h(70, 2);
  h(0, "LTYPE");
  h(2, "CONTINUOUS");
  h(70, 0);
  h(3, "Solid line");
  h(72, 65);
  h(73, 0);
  h(40, 0);
  if (dashed) {
    h(0, "LTYPE");
    h(2, "DASHED");
    h(70, 0);
    h(3, "__ __ __");
    h(72, 65);
    h(73, 2);
    h(40, 3);
    h(49, 2);
    h(49, -1);
  }
  h(0, "ENDTAB");
  out.push(...textStyleTable());
  h(0, "TABLE");
  h(2, "LAYER");
  h(70, layers.size);
  for (const l of [...layers].sort()) {
    h(0, "LAYER");
    h(2, l);
    h(70, 0);
    h(62, l === "IMAGENS" || l === "DOBRAS" ? 8 : 7);
    h(6, "CONTINUOUS");
  }
  h(0, "ENDTAB");
  h(0, "ENDSEC");
  h(0, "SECTION");
  h(2, "ENTITIES");
  // Sem "out.push(...ents)": numa folha grande são milhões de valores e o espalhamento estoura a pilha.
  const tail = ["0", "ENDSEC", "0", "EOF"];
  return out.join("\n") + "\n" + ents.join("\n") + (ents.length ? "\n" : "") + tail.join("\n") + "\n";
}
