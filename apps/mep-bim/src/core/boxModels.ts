// Modelos 3D das caixas de passagem (geometria própria, em mm). Referencial local: x ao longo do
// eletroduto principal, z perpendicular a ele na horizontal, y para cima; origem no eixo do eletroduto.
import type { ComponentMesh } from "./library";
import type { BoxSpec, CeilingBoxKind, InstallMode } from "./conduits";
import { CAST_IRON_LID, MASONRY_WALL } from "./conduits";

type RGB = [number, number, number];
type V3 = [number, number, number];

export const BOX_COLORS = {
  pvcCinza: [155, 158, 163] as RGB,
  pvcAmarelo: [243, 195, 0] as RGB,
  eletrolitico: [207, 212, 217] as RGB,
  fogo: [158, 164, 166] as RGB,
  aluminio: [185, 190, 196] as RGB,
  ferro: [59, 61, 64] as RGB,
  concreto: [169, 165, 157] as RGB,
  tijolo: [180, 85, 47] as RGB,
  brita: [125, 122, 116] as RGB,
  tampaBranca: [244, 243, 239] as RGB,
  parafuso: [212, 212, 212] as RGB,
  furo: [40, 40, 40] as RGB,
};

export class MeshBuilder {
  private pos: number[] = [];
  private idx: number[] = [];
  private col: number[] = [];

  private vertex(p: V3): number {
    this.pos.push(p[0], p[1], p[2]);
    return this.pos.length / 3 - 1;
  }

  tri(a: V3, b: V3, c: V3, color: RGB) {
    const i = this.vertex(a);
    this.vertex(b);
    this.vertex(c);
    this.idx.push(i, i + 1, i + 2);
    this.col.push(...color);
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: RGB) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Paralelepípedo alinhado aos eixos (faces para fora). */
  box(min: V3, max: V3, color: RGB) {
    const c = (i: number, j: number, k: number): V3 => [i ? max[0] : min[0], j ? max[1] : min[1], k ? max[2] : min[2]];
    this.quad(c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), color);
    this.quad(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1), color);
    this.quad(c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1), color);
    this.quad(c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), color);
    this.quad(c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0), color);
    this.quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1), color);
  }

  /** Caixa pelo centro e medidas. */
  cube(center: V3, size: V3, color: RGB) {
    this.box(
      [center[0] - size[0] / 2, center[1] - size[1] / 2, center[2] - size[2] / 2],
      [center[0] + size[0] / 2, center[1] + size[1] / 2, center[2] + size[2] / 2],
      color,
    );
  }

  /** Prisma regular (cilindro com `sides` lados) com eixo em x, y ou z, tampado nas pontas. */
  prism(center: V3, axis: 0 | 1 | 2, r: number, len: number, color: RGB, sides = 16, phase = 0) {
    const [u, v] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1];
    const at = (a: number, t: number): V3 => {
      const p: V3 = [...center];
      p[u] += r * Math.cos(a);
      p[v] += r * Math.sin(a);
      p[axis] += t;
      return p;
    };
    const h = len / 2;
    const cBot: V3 = [...center];
    cBot[axis] -= h;
    const cTop: V3 = [...center];
    cTop[axis] += h;
    for (let i = 0; i < sides; i++) {
      const a0 = phase + (i / sides) * Math.PI * 2;
      const a1 = phase + ((i + 1) / sides) * Math.PI * 2;
      this.quad(at(a0, -h), at(a1, -h), at(a1, h), at(a0, h), color);
      this.tri(cTop, at(a0, h), at(a1, h), color);
      this.tri(cBot, at(a1, -h), at(a0, -h), color);
    }
  }

  build(): ComponentMesh {
    return { positions: Float32Array.from(this.pos), indices: Uint32Array.from(this.idx), triColors: Uint8Array.from(this.col) };
  }
}

export type BoxZone = "teto" | "parede" | "piso";

export function boxZone(spec: BoxSpec, mode: InstallMode): BoxZone {
  if (spec.kind === "alvenaria" || spec.kind === "ferro-fundido") return "piso";
  if (spec.kind === "parede" || spec.kind === "embutir-parede") return "parede";
  if (mode === "alvenaria" || mode === "alvenaria-aparente") return "parede";
  if (mode === "piso" || mode === "canaleta") return "piso";
  return "teto";
}

/**
 * Coloca a geometria desenhada "de frente" (face em +z, profundidade em −z) na posição da zona:
 * parede mantém; teto gira para a face ficar para baixo; piso, para cima.
 */
function orient(zone: BoxZone, p: V3): V3 {
  if (zone === "teto") return [p[0], -p[2], p[1]];
  if (zone === "piso") return [p[0], p[2], -p[1]];
  return p;
}

/** Construtor que desenha "de frente" e grava já orientado. */
class Oriented {
  constructor(
    private b: MeshBuilder,
    private zone: BoxZone,
    /** Desloca a face para a frente: o corpo fica centrado no eixo do eletroduto. */
    private shift = 0,
  ) {}
  private o = (p: V3) => orient(this.zone, [p[0], p[1], p[2] + this.shift]);
  cube(center: V3, size: V3, color: RGB) {
    const lo = this.o([center[0] - size[0] / 2, center[1] - size[1] / 2, center[2] - size[2] / 2]);
    const hi = this.o([center[0] + size[0] / 2, center[1] + size[1] / 2, center[2] + size[2] / 2]);
    this.b.box([Math.min(lo[0], hi[0]), Math.min(lo[1], hi[1]), Math.min(lo[2], hi[2])], [Math.max(lo[0], hi[0]), Math.max(lo[1], hi[1]), Math.max(lo[2], hi[2])], color);
  }
  prism(center: V3, axis: 0 | 1 | 2, r: number, len: number, color: RGB, sides = 16, phase = 0) {
    // Eixo depois da rotação: z vira y (teto/piso); y vira z.
    const mapped = this.zone === "parede" ? axis : axis === 1 ? 2 : axis === 2 ? 1 : 0;
    this.b.prism(this.o(center), mapped as 0 | 1 | 2, r, len, color, sides, phase);
  }
}

/** Parafusos da tampa (cabeças) na face frontal (z = zFace). */
function screws(o: Oriented, w: number, h: number, zFace: number, inset: number, n = 2) {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : -1 + (2 * i) / (n - 1);
    pts.push([t * (w / 2 - inset), h / 2 - inset], [t * (w / 2 - inset), -(h / 2 - inset)]);
  }
  for (const [x, y] of pts) o.prism([x, y, zFace + 1], 2, Math.max(3, Math.min(w, h) * 0.02), 2, BOX_COLORS.parafuso, 10);
}

/** Caixa de sobrepor/embutir: corpo, tampa um pouco maior e parafusos (face em +z). */
function plainBox(o: Oriented, w: number, h: number, d: number, body: RGB, cover: RGB, flange = 4, nScrews = 2) {
  o.cube([0, 0, -d / 2], [w, h, d], body);
  o.cube([0, 0, 1.5], [w + 2 * flange, h + 2 * flange, 3], cover);
  screws(o, w, h, 3, Math.max(10, Math.min(w, h) * 0.08), nScrews);
}

/** Entradas rosqueadas (condulete) nas pontas ao longo de x. */
function hubs(o: Oriented, w: number, d: number, r: number, color: RGB) {
  for (const s of [-1, 1]) o.prism([s * (w / 2 + 8), 0, -d / 2], 0, r, 16, color, 16);
}

/**
 * Geometria 3D da caixa de passagem. `cover`: recobrimento do eletroduto no piso (mm) — o topo da
 * caixa de piso fica a essa altura acima do eixo.
 */
export function boxMesh(spec: BoxSpec, mode: InstallMode, cover = 200): ComponentMesh {
  const b = new MeshBuilder();
  const zone = boxZone(spec, mode);
  const [w, h, d] = spec.dims;
  const o = new Oriented(b, zone, d / 2);
  const C = BOX_COLORS;
  const steel = spec.finish === "fogo" ? C.fogo : C.eletrolitico;
  switch (spec.kind) {
    case "pvc-sobrepor":
      plainBox(o, w, h, d, C.pvcCinza, [168, 171, 176], 2, 2);
      break;
    case "metalica":
      plainBox(o, w, h, d, steel, steel, 10, w >= 600 ? 3 : 2);
      break;
    case "embutir-parede":
      o.cube([0, 0, -d / 2], [w, h, d], [154, 160, 166]);
      o.cube([0, 0, 1.5], [w + 40, h + 40, 3], C.tampaBranca);
      screws(o, w + 40, h + 40, 3, 20, 2);
      break;
    case "pvc-embutir":
    case "parede":
      o.cube([0, 0, -d / 2], [w, h, d], C.pvcAmarelo);
      if (zone === "parede") o.cube([0, 0, 1.5], [w + 20, h + 20, 3], C.tampaBranca);
      break;
    case "octogonal-pvc":
      // Octógono 4×4": prisma de 8 lados com a boca na face (+z) e orelhas de fixação.
      o.prism([0, 0, -d / 2], 2, w / 2 / Math.cos(Math.PI / 8), d, C.pvcAmarelo, 8, Math.PI / 8);
      for (const s of [-1, 1]) o.cube([s * (w / 2 - 8), 0, -d / 2], [12, 10, d - 4], [226, 180, 0]);
      break;
    case "condulete": {
      const len = Math.max(100, w * 1.8);
      o.cube([0, 0, -d / 2], [len, w, d], C.aluminio);
      o.cube([0, 0, 1.5], [len + 2, w + 2, 3], [167, 173, 179]);
      screws(o, len, w, 3, 12, 1);
      hubs(o, len, d, w * 0.32, C.aluminio);
      break;
    }
    case "ferro-fundido": {
      // Caixa de piso 4×4": corpo enterrado e tampa no nível do piso.
      b.cube([0, cover - d / 2, 0], [w, d, h], C.ferro);
      b.cube([0, cover + 3, 0], [w + 30, 6, h + 30], [75, 78, 82]);
      break;
    }
    case "alvenaria": {
      // Alvenaria de 10 cm, fundo de brita e tampa (concreto em jardim, ferro fundido em rua).
      const T = MASONRY_WALL;
      const top = cover;
      const bottom = top - d;
      const O = w + 2 * T;
      const y = (top + bottom) / 2;
      b.cube([0, y, -(w / 2 + T / 2)], [O, d, T], C.tijolo);
      b.cube([0, y, w / 2 + T / 2], [O, d, T], C.tijolo);
      b.cube([-(w / 2 + T / 2), y, 0], [T, d, w], C.tijolo);
      b.cube([w / 2 + T / 2, y, 0], [T, d, w], C.tijolo);
      b.cube([0, bottom - 50, 0], [w, 100, w], C.brita);
      if (spec.lid === "ferro-fundido") {
        // Laje de concreto sobre a caixa com o tampão circular de ferro fundido (Ø80 cm) no centro.
        b.cube([0, top - 50, 0], [O + 20, 100, O + 20], C.concreto);
        b.prism([0, top + 2, 0], 1, CAST_IRON_LID / 2 + 30, 4, C.ferro, 48);
        b.prism([0, top + 6, 0], 1, CAST_IRON_LID / 2, 6, [75, 78, 82], 48);
      } else {
        b.cube([0, top - 40, 0], [w + 60, 80, w + 60], C.concreto);
        for (const s of [-1, 1]) b.prism([s * w * 0.3, top + 4, 0], 0, 6, 60, C.ferro, 8);
      }
      break;
    }
  }
  return b.build();
}

const cache = new Map<string, ComponentMesh>();

/** Mesma geometria para caixas iguais (o visualizador guarda a malha pela referência). */
export function cachedBoxMesh(spec: BoxSpec, mode: InstallMode, cover = 200): ComponentMesh {
  const key = [spec.kind, spec.dims.join("x"), spec.lid ?? "", spec.finish ?? "", boxZone(spec, mode), cover].join("|");
  let m = cache.get(key);
  if (!m) {
    m = boxMesh(spec, mode, cover);
    cache.set(key, m);
  }
  return m;
}

/** Caixa de teto locada pelo usuário: 4×4" de sobrepor (entreforro), condulete (aparente) ou octogonal (laje). */
export function ceilingBoxMesh(kind: CeilingBoxKind): ComponentMesh {
  const spec = (k: BoxSpec["kind"], dims: [number, number, number], label: string): BoxSpec => ({ kind: k, label, dims, count: 1, required: [dims[0], dims[1]] });
  if (kind === "octogonal") return cachedBoxMesh(spec("octogonal-pvc", [100, 100, 50], "octogonal"), "laje");
  if (kind === "condulete") return cachedBoxMesh(spec("condulete", [60, 60, 60], "condulete"), "laje-aparente");
  return cachedBoxMesh(spec("pvc-sobrepor", [100, 100, 50], "4x4"), "entreforro");
}
