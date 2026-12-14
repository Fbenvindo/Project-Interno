// Corte vertical (vista em corte) do modelo: elementos cortados pelo plano (hachurados) e,
// além dele até a profundidade de vista, as arestas visíveis em projeção. Pontos locados e
// trechos aparecem pelo contorno (ou pela seção do tubo, quando cortados).
// Coordenadas do desenho: u = distância ao longo da linha de corte (m), v = cota do IFC (m).
import { MEP_DISCIPLINES } from "../disciplines";
import { floorGroups } from "../floors";
import { COMPONENT_BY_ID } from "../library";
import type { CoordinateSystem } from "../math";
import type { TriangleMesh } from "../obb";
import { embeddedBox, pointSize, type PlacedPoint, type StoreyLevel } from "../points";
import { runSegments, RUN_TYPE_BY_ID, segmentElementId, type Run } from "../runs";
import type { Discipline, ElementInfo, Vec3 } from "../types";
import type { CutDef } from "../views";
import { boundsOf } from "./build";
import { cropPrims } from "./crop";
import { LAYER_PREFIX, PEN, PRINT_COLOR, type PlanDrawing, type Prim } from "./drawing";
import { chainSegments, cutMesh, type P2 } from "./section";
import { COLUMN_FILL, COLUMN_TYPES, isLayoutElement, LAYOUT_GRAY, WALL_FILL } from "./style";

export interface SectionInput {
  elements: ElementInfo[];
  meshes: Map<number, TriangleMesh>;
  cs: CoordinateSystem;
  storeyLevels: StoreyLevel[];
  points: PlacedPoint[];
  runs: Run[];
  disciplines: Set<Discipline>;
  cut: CutDef;
  scale: number;
  name: string;
  labels?: { tags: boolean; sizes: boolean };
}

/** Polígono fechado recortado na faixa u ∈ [u0, u1] (Sutherland–Hodgman em duas arestas). */
function clipToStrip(pts: P2[], u0: number, u1: number): P2[] {
  let out = pts;
  for (const [inside, u] of [
    [(p: P2) => p[0] >= u0, u0],
    [(p: P2) => p[0] <= u1, u1],
  ] as [(p: P2) => boolean, number][]) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i];
      const prev = src[(i + src.length - 1) % src.length];
      const cut = (): P2 => [u, prev[1] + ((cur[1] - prev[1]) * (u - prev[0])) / (cur[0] - prev[0] || 1e-12)];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut());
        out.push(cur);
      } else if (inside(prev)) out.push(cut());
    }
  }
  return out;
}

const POCHE = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCCOLUMN", "IFCSLAB", "IFCBEAM", "IFCROOF", "IFCCURTAINWALL", "IFCMEMBER", "IFCPILE", "IFCFOOTING"]);

export interface SectionFrame {
  /** Origem (cena) e eixos horizontais: U ao longo do corte, W para onde se olha. */
  o: Vec3;
  U: Vec3;
  W: Vec3;
  length: number;
  /** cota IFC = y da cena + zOffset. */
  zOffset: number;
}

export function sectionFrame(cs: CoordinateSystem, cut: CutDef): SectionFrame {
  const o = cs.ifcToWorld([cut.a[0], cut.a[1], 0]);
  const b = cs.ifcToWorld([cut.b[0], cut.b[1], 0]);
  const d: Vec3 = [b[0] - o[0], 0, b[2] - o[2]];
  const length = Math.hypot(d[0], d[2]) || 1;
  const U: Vec3 = [d[0] / length, 0, d[2] / length];
  // Normal à esquerda de a→b na planta (IFC): (−dy, dx); levada para a cena.
  const pdir: P2 = [-(cut.b[1] - cut.a[1]) * cut.side, (cut.b[0] - cut.a[0]) * cut.side];
  const q = cs.ifcToWorld([cut.a[0] + pdir[0], cut.a[1] + pdir[1], 0]);
  const wv: Vec3 = [q[0] - o[0], 0, q[2] - o[2]];
  const wl = Math.hypot(wv[0], wv[2]) || 1;
  return { o, U, W: [wv[0] / wl, 0, wv[2] / wl], length, zOffset: cs.worldToIfc([0, 0, 0])[2] };
}

export function toSection(f: SectionFrame, p: Vec3): { u: number; w: number; v: number } {
  const dx = p[0] - f.o[0];
  const dz = p[2] - f.o[2];
  return { u: dx * f.U[0] + dz * f.U[2], w: dx * f.W[0] + dz * f.W[2], v: p[1] + f.zOffset };
}

const key3 = (x: number, y: number, z: number) => `${Math.round(x * 1e4)}|${Math.round(y * 1e4)}|${Math.round(z * 1e4)}`;

export function buildSection(input: SectionInput): PlanDrawing {
  const { cut, scale, cs } = input;
  const m = scale / 1000;
  const f = sectionFrame(cs, cut);
  const L = f.length;
  const depth = Math.max(0, cut.depth);
  const prims: Prim[] = [];
  const seen = new Set<string>();
  const uRange = (u: number) => u >= -1e-6 && u <= L + 1e-6;

  const pushEdge = (a: P2, b: P2, layer: string, color: string, weight: number, id?: number) => {
    // Limita ao comprimento do corte.
    let [p, q] = [a, b];
    if (p[0] > q[0]) [p, q] = [q, p];
    if (q[0] < 0 || p[0] > L) return;
    const clip = (r: P2, s: P2, u: number): P2 => [u, r[1] + ((s[1] - r[1]) * (u - r[0])) / (s[0] - r[0] || 1e-12)];
    if (p[0] < 0) p = clip(p, q, 0);
    if (q[0] > L) q = clip(p, q, L);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.002) return;
    const k = [p, q].map(([x, y]) => `${Math.round(x * 500)}|${Math.round(y * 500)}`).sort().join("/");
    if (seen.has(k)) return;
    seen.add(k);
    prims.push({ t: "line", a: p, b: q, weight, layer, color, id });
  };

  // ---- Modelo IFC --------------------------------------------------------------------------
  for (const e of input.elements) {
    if (!input.disciplines.has(e.discipline) || !e.bbox) continue;
    const mesh = input.meshes.get(e.expressID);
    if (!mesh) continue;
    // Faixa do elemento no sistema do corte (pelos 4 cantos horizontais da caixa).
    const corners = [
      [e.bbox.min[0], e.bbox.min[2]],
      [e.bbox.max[0], e.bbox.min[2]],
      [e.bbox.min[0], e.bbox.max[2]],
      [e.bbox.max[0], e.bbox.max[2]],
    ].map(([x, z]) => toSection(f, [x, 0, z]));
    const wMin = Math.min(...corners.map((c) => c.w));
    const wMax = Math.max(...corners.map((c) => c.w));
    const uMin = Math.min(...corners.map((c) => c.u));
    const uMax = Math.max(...corners.map((c) => c.u));
    if (wMax < 0 || wMin > depth || uMax < 0 || uMin > L) continue;

    const isMep = MEP_DISCIPLINES.includes(e.discipline);
    const prefix = LAYER_PREFIX[e.discipline];
    const layout = isLayoutElement(e);
    const color = layout ? LAYOUT_GRAY : isMep ? PRINT_COLOR[e.discipline] : "#222222";
    const { positions, indices } = mesh;
    const n = positions.length / 3;
    // Posições no sistema do corte: (u, w, v) — o plano de corte vira w = 0.
    const t = new Float32Array(positions.length);
    for (let i = 0; i < n; i++) {
      const s = toSection(f, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
      t[i * 3] = s.u;
      t[i * 3 + 1] = s.w;
      t[i * 3 + 2] = s.v;
    }

    // Arestas visíveis além do plano: contorno e quinas (ângulo entre faces > 20°) voltadas ao observador.
    if (wMax > 0) {
      const edges = new Map<string, { a: number; b: number; normals: Vec3[]; tri: number; c: number }>();
      const vk = (i: number) => key3(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
      const P = (i: number): Vec3 => [t[i * 3], t[i * 3 + 1], t[i * 3 + 2]];
      // Triângulos agrupados por plano (normal e distância), para reconhecer emendas internas
      // de faces trianguladas com aberturas (junções em T), que não são arestas reais.
      const tris: { a: Vec3; b: Vec3; c: Vec3; n: Vec3 }[] = [];
      const byPlane = new Map<string, number[]>();
      const planeKey = (n: Vec3, d: number) => `${Math.round(n[0] * 500)}|${Math.round(n[1] * 500)}|${Math.round(n[2] * 500)}|${Math.round(d * 500)}`;
      for (let k = 0; k < indices.length; k += 3) {
        const ia = indices[k];
        const ib = indices[k + 1];
        const ic = indices[k + 2];
        const [pa, pb, pc] = [P(ia), P(ib), P(ic)];
        const e1: Vec3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        const e2: Vec3 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
        const nn: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const nl = Math.hypot(...nn);
        if (nl < 1e-12) continue;
        const nrm: Vec3 = [nn[0] / nl, nn[1] / nl, nn[2] / nl];
        const ti = tris.length;
        tris.push({ a: pa, b: pb, c: pc, n: nrm });
        const pk = planeKey(nrm, nrm[0] * pa[0] + nrm[1] * pa[1] + nrm[2] * pa[2]);
        const list = byPlane.get(pk);
        if (list) list.push(ti);
        else byPlane.set(pk, [ti]);
        for (const [x, y, z] of [
          [ia, ib, ic],
          [ib, ic, ia],
          [ic, ia, ib],
        ]) {
          const [kx, ky] = [vk(x), vk(y)];
          const kk = kx < ky ? `${kx}/${ky}` : `${ky}/${kx}`;
          const cur = edges.get(kk);
          if (cur) cur.normals.push(nrm);
          else edges.set(kk, { a: x, b: y, normals: [nrm], tri: ti, c: z });
        }
      }
      const inTri = (p: Vec3, tr: { a: Vec3; b: Vec3; c: Vec3 }) => {
        const v0: Vec3 = [tr.c[0] - tr.a[0], tr.c[1] - tr.a[1], tr.c[2] - tr.a[2]];
        const v1: Vec3 = [tr.b[0] - tr.a[0], tr.b[1] - tr.a[1], tr.b[2] - tr.a[2]];
        const v2: Vec3 = [p[0] - tr.a[0], p[1] - tr.a[1], p[2] - tr.a[2]];
        const d = (x: Vec3, y: Vec3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
        const [d00, d01, d02, d11, d12] = [d(v0, v0), d(v0, v1), d(v0, v2), d(v1, v1), d(v1, v2)];
        const den = d00 * d11 - d01 * d01;
        if (Math.abs(den) < 1e-18) return false;
        const u = (d11 * d02 - d01 * d12) / den;
        const v = (d00 * d12 - d01 * d02) / den;
        return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
      };
      /** Aresta de um triângulo só, mas com outro triângulo do mesmo plano do outro lado: emenda interna. */
      const isSeam = (ed: { a: number; b: number; tri: number; c: number }) => {
        const tr = tris[ed.tri];
        const A = P(ed.a);
        const B = P(ed.b);
        const C = P(ed.c);
        const dir: Vec3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        // Perpendicular no plano, apontando para fora do próprio triângulo.
        let out: Vec3 = [tr.n[1] * dir[2] - tr.n[2] * dir[1], tr.n[2] * dir[0] - tr.n[0] * dir[2], tr.n[0] * dir[1] - tr.n[1] * dir[0]];
        const ol = Math.hypot(...out) || 1;
        out = [out[0] / ol, out[1] / ol, out[2] / ol];
        const mid: Vec3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
        if ((C[0] - mid[0]) * out[0] + (C[1] - mid[1]) * out[1] + (C[2] - mid[2]) * out[2] > 0) out = [-out[0], -out[1], -out[2]];
        const eps = 2e-3;
        const list = byPlane.get(planeKey(tr.n, tr.n[0] * A[0] + tr.n[1] * A[1] + tr.n[2] * A[2])) ?? [];
        // Testa alguns pontos ao longo da aresta (junções em T podem cobrir só parte dela).
        for (const s of [0.25, 0.5, 0.75]) {
          const q: Vec3 = [A[0] + dir[0] * s + out[0] * eps, A[1] + dir[1] * s + out[1] * eps, A[2] + dir[2] * s + out[2] * eps];
          if (list.some((i) => i !== ed.tri && inTri(q, tris[i]))) return true;
        }
        return false;
      };
      for (const ed of edges.values()) {
        const { a, b, normals } = ed;
        // Faces voltadas ao observador têm normal com componente w negativa (olhamos para +w).
        if (!normals.some((q) => q[1] < 0.05)) continue;
        if (normals.length === 2) {
          const [p, q] = normals;
          if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] > Math.cos((20 * Math.PI) / 180)) continue;
        } else if (normals.length === 1 && isSeam(ed)) continue;
        let A: Vec3 = [t[a * 3], t[a * 3 + 1], t[a * 3 + 2]];
        let B: Vec3 = [t[b * 3], t[b * 3 + 1], t[b * 3 + 2]];
        // Trecho da aresta entre o plano (w = 0) e a profundidade de vista.
        if ((A[1] < 0 && B[1] < 0) || (A[1] > depth && B[1] > depth)) continue;
        const at = (P: Vec3, Q: Vec3, w: number): Vec3 => {
          const s = (w - P[1]) / (Q[1] - P[1] || 1e-12);
          return [P[0] + (Q[0] - P[0]) * s, w, P[2] + (Q[2] - P[2]) * s];
        };
        if (A[1] < 0) A = at(A, B, 0);
        if (B[1] < 0) B = at(B, A, 0);
        if (A[1] > depth) A = at(A, B, depth);
        if (B[1] > depth) B = at(B, A, depth);
        pushEdge([A[0], A[2]], [B[0], B[2]], layout ? "ARQ-LAYOUT" : isMep ? `${prefix}-IFC` : `${prefix}-VISTA`, color, PEN.vista, e.expressID);
      }
    }

    // Seção no plano de corte (w = 0): contornos fechados, hachurados nos elementos de vedação/estrutura.
    if (wMin <= 0 && wMax >= 0) {
      const segs = cutMesh(t, indices, 0).map(({ a, b }): [P2, P2] => [
        [a[0], a[2]],
        [b[0], b[2]],
      ]);
      const poche = !isMep && POCHE.has(e.ifcType);
      // Recorte no comprimento do corte: lajes, pisos e forros costumam passar das duas pontas
      // (nenhum vértice dentro), e mesmo assim são cortados no trecho.
      const strip: P2[] = [
        [0, -1e6],
        [L, -1e6],
        [L, 1e6],
        [0, 1e6],
      ];
      for (const ch of chainSegments(segs)) {
        const us = ch.points.map((p) => p[0]);
        if (Math.max(...us) < -1e-6 || Math.min(...us) > L + 1e-6) continue;
        const poly: Prim = {
          t: "poly",
          pts: ch.points,
          closed: ch.closed,
          weight: isMep ? PEN.mep : PEN.corte,
          fill: poche && ch.closed ? (COLUMN_TYPES.has(e.ifcType) ? COLUMN_FILL : WALL_FILL) : null,
          layer: layout ? "ARQ-LAYOUT" : isMep ? `${prefix}-IFC` : `${prefix}-CORTE`,
          color,
          id: e.expressID,
        };
        if (us.every(uRange)) prims.push(poly);
        else if (ch.closed) {
          // Contorno fechado: o pedaço no trecho, inteiro (preenchimento e contorno).
          const piece = clipToStrip(ch.points, 0, L);
          if (piece.length >= 3) prims.push({ ...poly, pts: piece });
        } else prims.push(...cropPrims([poly], strip));
      }
    }
  }

  // ---- Pontos locados ------------------------------------------------------------------------
  for (const p of input.points) {
    const def = COMPONENT_BY_ID[p.componentId];
    if (!def || !input.disciplines.has(def.discipline)) continue;
    const s = toSection(f, p.position);
    const size = pointSize(p, def);
    // Largura vista no corte: a da peça na direção do corte (de frente, de lado ou inclinada).
    const rr: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
    const nn: Vec3 = [Math.sin(p.rotation), 0, Math.cos(p.rotation)];
    const ux = (v: Vec3) => Math.abs(toSection(f, [p.position[0] + v[0], 0, p.position[2] + v[2]]).u - toSection(f, [p.position[0], 0, p.position[2]]).u);
    const half = (ux(rr) * size[0] + ux(nn) * size[1]) / 2000;
    if (s.w < -half - 0.2 || s.w > depth || s.u < -half || s.u > L + half) continue;
    const h = size[2] / 2000;
    const prefix = LAYER_PREFIX[def.discipline];
    const color = PRINT_COLOR[def.discipline];
    const cutNow = Math.abs(s.w) <= half;
    prims.push({
      t: "poly",
      pts: [
        [s.u - half, s.v - h],
        [s.u + half, s.v - h],
        [s.u + half, s.v + h],
        [s.u - half, s.v + h],
      ],
      closed: true,
      weight: cutNow ? PEN.mep : PEN.simbolo,
      fill: cutNow ? color : null,
      layer: `${prefix}-PONTOS`,
      color,
      id: p.id,
    });
    // Caixa embutida (atrás da placa, na alvenaria): tracejada.
    const box = embeddedBox(p);
    if (box) {
      const c = toSection(f, box.center);
      const bh = (ux(rr) * box.size[0] + ux(nn) * box.size[2]) / 2;
      const bv = box.size[1] / 2;
      prims.push({
        t: "poly",
        pts: [
          [c.u - bh, c.v - bv],
          [c.u + bh, c.v - bv],
          [c.u + bh, c.v + bv],
          [c.u - bh, c.v + bv],
        ],
        closed: true,
        weight: PEN.simbolo,
        dashed: true,
        layer: `${prefix}-PONTOS`,
        color,
        id: p.id,
      });
    }
    if (input.labels?.tags !== false) prims.push({ t: "text", p: [s.u, s.v + h + 2 * m], text: p.tag, height: 1.8 * m, anchor: "middle", layer: `${prefix}-TEXTOS`, color, id: p.id });
  }

  // ---- Trechos -------------------------------------------------------------------------------
  for (const run of input.runs) {
    const t = RUN_TYPE_BY_ID[run.typeId];
    if (!t || !input.disciplines.has(t.discipline)) continue;
    const prefix = LAYER_PREFIX[t.discipline];
    const color = PRINT_COLOR[t.discipline];
    const rect = t.profile === "retangular";
    const wd = run.size.width / 1000;
    const ht = (rect ? run.size.height : run.size.width) / 1000;
    runSegments(run).forEach((sg, i) => {
      const A = toSection(f, sg.start);
      const B = toSection(f, sg.end);
      const id = segmentElementId(run.id, i);
      // Atravessa o plano: seção do tubo/duto no ponto de cruzamento.
      if ((A.w < 0 && B.w > 0) || (A.w > 0 && B.w < 0)) {
        const s = A.w / (A.w - B.w);
        const c: P2 = [A.u + (B.u - A.u) * s, A.v + (B.v - A.v) * s];
        if (!uRange(c[0])) return;
        if (rect)
          prims.push({ t: "poly", pts: [[c[0] - wd / 2, c[1] - ht / 2], [c[0] + wd / 2, c[1] - ht / 2], [c[0] + wd / 2, c[1] + ht / 2], [c[0] - wd / 2, c[1] + ht / 2]], closed: true, weight: PEN.infra, layer: `${prefix}-TRECHOS`, color, id });
        else prims.push({ t: "circle", c, r: Math.max(wd / 2, 0.4 * m), weight: PEN.infra, fill: color, layer: `${prefix}-TRECHOS`, color, id });
        if (input.labels?.sizes !== false)
          prims.push({ t: "text", p: [c[0] + Math.max(wd, 1.5 * m), c[1] + Math.max(ht, 1.5 * m)], text: `${run.tag} ${run.size.label}`, height: 1.6 * m, anchor: "start", layer: `${prefix}-TEXTOS`, color, id });
        return;
      }
      const wMin = Math.min(A.w, B.w);
      if (wMin < 0 || wMin > depth) return;
      const a: P2 = [A.u, A.v];
      const b: P2 = [B.u, B.v];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-4) {
        // Trecho perpendicular ao plano: aparece como a seção do tubo.
        if (uRange(a[0])) prims.push({ t: "circle", c: a, r: Math.max(wd / 2, 0.4 * m), weight: PEN.infra, layer: `${prefix}-TRECHOS`, color, id });
        return;
      }
      const n: P2 = [(-(b[1] - a[1]) / len) * (ht / 2), ((b[0] - a[0]) / len) * (ht / 2)];
      if (ht >= 2 * m) {
        pushEdge([a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], `${prefix}-TRECHOS`, color, PEN.infra, id);
        pushEdge([a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], `${prefix}-TRECHOS`, color, PEN.infra, id);
      } else pushEdge(a, b, `${prefix}-TRECHOS`, color, PEN.infra, id);
    });
  }

  // ---- Níveis dos pavimentos ---------------------------------------------------------------------
  // Um nível por pavimento (os níveis do mesmo andar — acabado, osso, forro — viram um só, como
  // nas plantas). Rótulos próximos na vertical alternam de lado para não se sobreporem.
  const vb = boundsOf(prims);
  const x0 = Math.min(vb?.min[0] ?? 0, 0) - 1;
  const x1 = Math.max(vb?.max[0] ?? L, L) + 0.5;
  const th = 2 * m;
  const placed: { y: number; a: number; b: number }[] = [];
  const NIV = { layer: "ANOT-NIVEIS", color: "#374151" };
  for (const g of floorGroups(input.storeyLevels)) {
    const z = g.level + f.zOffset;
    const txt = `${g.name}  ${z >= 0 ? "+" : ""}${z.toFixed(2).replace(".", ",")}`;
    const w = txt.length * 0.62 * th + 0.4;
    // Posições: à esquerda, à direita, e depois deslocadas para dentro até não colidir.
    const tries: number[] = [];
    for (let k = 0; k < 6; k++) tries.push(x0 + k * w, x1 - w - k * w);
    const free = (a: number) => !placed.some((q) => Math.abs(q.y - z) < th * 1.6 && a < q.b && a + w > q.a);
    const a = tries.find(free) ?? x0;
    placed.push({ y: z, a, b: a + w });
    prims.push({ t: "line", a: [x0, z], b: [x1, z], weight: 0.18, dashdot: true, ...NIV });
    prims.push({ t: "text", p: [a, z + 1.6 * m], text: txt, height: th, anchor: "start", ...NIV });
    prims.push({ t: "poly", pts: [[a + 0.2, z], [a + 0.2 - 1.2 * m, z + 1.6 * m], [a + 0.2 + 1.2 * m, z + 1.6 * m]], closed: true, weight: 0.18, fill: "#374151", ...NIV });
  }

  const rank = (layer: string) => (layer.endsWith("-TEXTOS") || layer.startsWith("ANOT") ? 3 : layer.endsWith("-PONTOS") ? 2 : layer.endsWith("-TRECHOS") ? 1 : layer.endsWith("-CORTE") ? 0.5 : 0);
  prims.sort((a, b) => rank(a.layer) - rank(b.layer));
  return { prims, bounds: boundsOf(prims), legend: [], scale, storey: input.name, cutHeight: 0 };
}
