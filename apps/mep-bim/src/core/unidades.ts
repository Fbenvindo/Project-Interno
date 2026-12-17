// Unidades (apartamentos) lidas do IFC de arquitetura, sem depender de IfcSpace.
//
// Em cada nível com paredes, as malhas são cortadas a 1,20 m do piso e desenhadas numa grade
// (5 cm). Com as portas e janelas como obstáculo, os vazios fechados são os ambientes; sem as
// portas, os vãos que aparecem são as passagens entre dois ambientes. A circulação é o ambiente
// com muitas portas; tirando-a, cada conjunto de ambientes ligados por portas é uma unidade
// (só as que têm bacia ou chuveiro contam como apartamento).
//
// Unidades iguais: mesma forma (girada de 90° em 90° e/ou espelhada), mesmo número de
// ambientes e as mesmas louças nos mesmos lugares. Cada unidade guarda a transformação a partir
// da unidade de referência do seu tipo, usada para inserir as cópias dos grupos de instalações.
//
// Coordenadas: planta da cena (x, z), em metros; cotas na cena (y).
import { chainSegments, cutMesh, type P2 } from "./plan/section";
import type { ElementInfo } from "./types";
import type { GroupInstance } from "./groups";
import type { Vec3 } from "./types";

export interface UnitMesh {
  expressID: number;
  positions: Float32Array;
  indices: Uint32Array;
}

export type FixtureKind =
  | "bacia"
  | "chuveiro"
  | "cuba"
  | "pia"
  | "tanque"
  | "geladeira"
  | "fogao";

export interface DetectedRoom {
  /** Área (m²). */
  area: number;
  /** Centro (x, z). */
  center: P2;
  fixtures: FixtureKind[];
}

export interface DetectedUnit {
  id: string;
  /** Nível (cota do piso na cena) e nome do pavimento. */
  levelY: number;
  level: string;
  area: number;
  rooms: DetectedRoom[];
  /** Centro de área (x, z). */
  center: P2;
  /**
   * Ponto de referência para as cópias: o centro das louças (onde as instalações se apoiam);
   * sem louças, o centro de área. Não depende de pequenas diferenças nas paredes.
   */
  anchor?: P2;
  /** Caixa em planta [xmin, zmin, xmax, zmax]. */
  box: [number, number, number, number];
  fixtures: { kind: FixtureKind; at: P2 }[];
  /** Células ocupadas (pares x, z relativos ao centro, em múltiplos da grade). Só na sessão. */
  cells?: Int32Array;
  cell?: number;
  /** Copiada de outro nível (o nível não tem as paredes internas no IFC). */
  replicaOf?: string;
}

export interface UnitLevel {
  y: number;
  name: string;
  /** Ambientes fechados e quantos ficaram como circulação. */
  rooms: number;
  halls: number;
  /** Passagens (portas) entre dois ambientes e louças reconhecidas no nível. */
  doors?: number;
  fixtures?: number;
  units: DetectedUnit[];
  /** Grade do nível para a prévia: rótulo da unidade por célula (−1: parede/fora). */
  preview?: {
    x0: number;
    z0: number;
    cell: number;
    w: number;
    h: number;
    unit: Int16Array;
    wall: Uint8Array;
  };
}

/** Transformação de uma unidade a partir da referência do tipo: (p − cRef) → giro k×90° → espelho. */
export interface UnitPose {
  /** Giros de 90° (anti-horário visto de cima, como os grupos). */
  quarter: 0 | 1 | 2 | 3;
  mirror: boolean;
}

export interface UnitType {
  id: string;
  name: string;
  area: number;
  rooms: number;
  ref: string;
  members: { unit: string; pose: UnitPose; diff: number }[];
}

const WALLS = new Set([
  "IFCWALL",
  "IFCWALLSTANDARDCASE",
  "IFCWALLELEMENTEDCASE",
  "IFCCURTAINWALL",
  "IFCPLATE",
  "IFCMEMBER",
  "IFCCOLUMN",
  "IFCCOLUMNSTANDARDCASE",
]);
const OPENINGS = new Set([
  "IFCDOOR",
  "IFCDOORSTANDARDCASE",
  "IFCWINDOW",
  "IFCWINDOWSTANDARDCASE",
]);

const FIXTURE_NAMES: [RegExp, FixtureKind][] = [
  [/bacia|vaso\s*sanit|toilet|sanit[aá]ri/i, "bacia"],
  [/chuveiro|ducha|shower/i, "chuveiro"],
  [/geladeira|refrigerador|fridge/i, "geladeira"],
  [/cooktop|fog[aã]o|stove/i, "fogao"],
  [/tanque/i, "tanque"],
  [/cuba|lavat[oó]rio|basin/i, "cuba"],
  [/\bpia\b|sink/i, "pia"],
];

/** Louça/equipamento reconhecido pelo nome (ou tipo IFC); null se não for um deles. */
export function fixtureKind(
  e: Pick<
    ElementInfo,
    "ifcType" | "name" | "objectType" | "predefinedType" | "typeObjectName"
  >,
): FixtureKind | null {
  if (
    !/SANITARY|FLOWTERMINAL|DISTRIBUTION|FURNISHING|FURNITURE|PROXY|ELECTRICAPPLIANCE|WASTETERMINAL/.test(
      e.ifcType,
    )
  )
    return null;
  const text = [e.name, e.objectType, e.typeObjectName]
    .filter(Boolean)
    .join(" ");
  for (const [re, k] of FIXTURE_NAMES) if (re.test(text)) return k;
  if (e.ifcType === "IFCSANITARYTERMINAL") {
    const p = e.predefinedType ?? "";
    if (/TOILET|WC/.test(p)) return "bacia";
    if (/SHOWER/.test(p)) return "chuveiro";
    if (/SINK/.test(p)) return "pia";
    if (/WASHHAND/.test(p)) return "cuba";
  }
  return null;
}

// ---- Níveis -------------------------------------------------------------------------------

/**
 * Níveis com paredes: as bases das paredes agrupadas (25 cm). Pavimentos do IFC na mesma cota
 * (estrutura, acabado, layout…) viram um nível só; níveis de forro (sem paredes) ficam de fora.
 */
export function wallLevels(
  elements: ElementInfo[],
  storeyLevels: { name: string; level: number }[],
  minWalls = 8,
): { y: number; name: string }[] {
  const bases: { y: number; storey: string | null }[] = [];
  for (const e of elements) {
    if (
      !WALLS.has(e.ifcType) ||
      !e.bbox ||
      e.ifcType === "IFCPLATE" ||
      e.ifcType === "IFCMEMBER"
    )
      continue;
    if (e.bbox.max[1] - e.bbox.min[1] < 1.5) continue;
    bases.push({ y: e.bbox.min[1], storey: e.storey });
  }
  bases.sort((a, b) => a.y - b.y);
  const out: { y: number; n: number; storeys: Map<string, number> }[] = [];
  for (const b of bases) {
    let last = out[out.length - 1];
    if (last && b.y - last.y < 0.4) last.n++;
    else out.push((last = { y: b.y, n: 1, storeys: new Map() }));
    if (b.storey && !/FORRO/i.test(b.storey))
      last.storeys.set(b.storey, (last.storeys.get(b.storey) ?? 0) + 1);
  }
  const levels = out.filter((l) => l.n >= minWalls);
  // Nome: o pavimento com mais paredes nesta cota; a cota, a do pavimento do IFC mais próximo.
  return levels.map((l) => {
    const name = [...l.storeys].sort((a, b) => b[1] - a[1])[0]?.[0];
    const near = storeyLevels
      .filter((s) => Math.abs(s.level - l.y) < 0.6)
      .sort((a, b) => Math.abs(a.level - l.y) - Math.abs(b.level - l.y));
    // Cota: a do pavimento escolhido (o piso acabado onde as instalações se apoiam).
    const own = name ? storeyLevels.find((s) => s.name === name) : undefined;
    return {
      y: own?.level ?? near[0]?.level ?? l.y,
      name: name ?? near[0]?.name ?? `Nível ${l.y.toFixed(2)}`,
    };
  });
}

// ---- Grade ---------------------------------------------------------------------------------

class Grid {
  w: number;
  h: number;
  a: Uint8Array;
  constructor(
    public x0: number,
    public z0: number,
    public cell: number,
    x1: number,
    z1: number,
  ) {
    this.w = Math.max(1, Math.ceil((x1 - x0) / cell));
    this.h = Math.max(1, Math.ceil((z1 - z0) / cell));
    this.a = new Uint8Array(this.w * this.h);
  }
  col(x: number) {
    return Math.floor((x - this.x0) / this.cell);
  }
  row(z: number) {
    return Math.floor((z - this.z0) / this.cell);
  }
  set(c: number, r: number) {
    if (c >= 0 && r >= 0 && c < this.w && r < this.h)
      this.a[r * this.w + c] = 1;
  }
  line(p: P2, q: P2) {
    const n = Math.max(
      1,
      Math.ceil((Math.hypot(q[0] - p[0], q[1] - p[1]) / this.cell) * 2),
    );
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.set(
        this.col(p[0] + (q[0] - p[0]) * t),
        this.row(p[1] + (q[1] - p[1]) * t),
      );
    }
  }
  /** Preenche o polígono (par-ímpar) pelos centros das células. */
  fill(poly: P2[]) {
    let zmin = Infinity;
    let zmax = -Infinity;
    for (const p of poly)
      ((zmin = Math.min(zmin, p[1])), (zmax = Math.max(zmax, p[1])));
    const r0 = Math.max(0, this.row(zmin));
    const r1 = Math.min(this.h - 1, this.row(zmax));
    for (let r = r0; r <= r1; r++) {
      const zc = this.z0 + (r + 0.5) * this.cell;
      const xs: number[] = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (a[1] <= zc !== b[1] <= zc)
          xs.push(a[0] + ((zc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / this.cell - 0.5));
        const c1 = Math.min(
          this.w - 1,
          Math.floor((xs[k + 1] - this.x0) / this.cell - 0.5),
        );
        for (let c = c0; c <= c1; c++) this.a[r * this.w + c] = 1;
      }
    }
  }
  /** Engrossa os obstáculos em uma célula (fecha frestas entre peças). */
  dilate() {
    const b = new Uint8Array(this.a);
    const { w, h } = this;
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        if (!this.a[r * w + c]) continue;
        if (c > 0) b[r * w + c - 1] = 1;
        if (c < w - 1) b[r * w + c + 1] = 1;
        if (r > 0) b[(r - 1) * w + c] = 1;
        if (r < h - 1) b[(r + 1) * w + c] = 1;
      }
    return b;
  }
}

/** Rótulos dos vazios (4-vizinhança). 0 = obstáculo. */
function label(
  blocked: Uint8Array,
  w: number,
  h: number,
): { lab: Int32Array; count: number; size: number[] } {
  const lab = new Int32Array(w * h);
  const size = [0];
  let n = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (blocked[i] || lab[i]) continue;
    n++;
    let s = 0;
    lab[i] = n;
    stack.push(i);
    while (stack.length) {
      const k = stack.pop()!;
      s++;
      const c = k % w;
      const nb = [
        c > 0 ? k - 1 : -1,
        c < w - 1 ? k + 1 : -1,
        k >= w ? k - w : -1,
        k + w < w * h ? k + w : -1,
      ];
      for (const j of nb)
        if (j >= 0 && !blocked[j] && !lab[j]) ((lab[j] = n), stack.push(j));
    }
    size.push(s);
  }
  return { lab, count: n, size };
}

export interface DetectOptions {
  /** Altura do corte baixo acima do piso (m): mostra os vãos das portas. */
  cut?: number;
  /** Altura do corte alto (m): acima das portas, fecha os ambientes. Padrão 2,75 m (ou menos, se o pé-direito for baixo). */
  highCut?: number;
  /** Cota do nível de cima (limita o corte alto). */
  nextY?: number;
  /** Tamanho da célula (m). */
  cell?: number;
  /** Sem louças no nível: portas a partir das quais um ambiente é circulação. */
  hallDoors?: number;
  /** Área mínima de um ambiente (m²). */
  minRoom?: number;
  /**
   * Só conta como unidade o conjunto com bacia ou chuveiro. Padrão: quando o nível tem louças.
   * Se o modelo tem louças em outros níveis, passe true (níveis sem o layout não viram unidades).
   */
  requireWet?: boolean;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Ambientes e unidades de um nível. */
export function detectLevel(
  level: { y: number; name: string },
  elements: ElementInfo[],
  meshes: Map<number, UnitMesh>,
  opts: DetectOptions = {},
): UnitLevel {
  const cutY = level.y + (opts.cut ?? 1.2);
  // Corte alto: acima das portas (piso-teto com bandeira chegam a 2,60 m), abaixo da laje de cima.
  const highY =
    level.y +
    Math.min(
      opts.highCut ?? 2.75,
      opts.nextY != null
        ? Math.max(1.6, opts.nextY - level.y - 0.45)
        : Infinity,
    );
  const highSegs: [P2, P2][][] = [];
  const hallDoors = opts.hallDoors ?? 5;
  const minRoom = opts.minRoom ?? 0.8;
  const wallSegs: [P2, P2][][] = [];
  const openSegs: [P2, P2][][] = [];
  const fixtures: { kind: FixtureKind; at: P2 }[] = [];
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const e of elements) {
    if (!e.bbox) continue;
    const kind = fixtureKind(e);
    if (kind) {
      const cy = (e.bbox.min[1] + e.bbox.max[1]) / 2;
      if (cy > level.y - 0.3 && cy < level.y + 2.6)
        fixtures.push({
          kind,
          at: [
            (e.bbox.min[0] + e.bbox.max[0]) / 2,
            (e.bbox.min[2] + e.bbox.max[2]) / 2,
          ],
        });
      continue;
    }
    const isWall = WALLS.has(e.ifcType);
    const isOpen = OPENINGS.has(e.ifcType);
    if (!isWall && !isOpen) continue;
    if (e.bbox.min[1] > highY || e.bbox.max[1] < cutY) continue;
    const m = meshes.get(e.expressID);
    if (!m) continue;
    const cut = (y: number) =>
      cutMesh(m.positions, m.indices, y).map(
        (s) => [[s.a[0], s.a[2]] as P2, [s.b[0], s.b[2]] as P2] as [P2, P2],
      );
    if (isWall && e.bbox.max[1] >= highY && e.bbox.min[1] <= highY) {
      const hs = cut(highY);
      if (hs.length) highSegs.push(hs);
    }
    if (e.bbox.min[1] > cutY || e.bbox.max[1] < cutY) continue;
    const segs = cut(cutY);
    if (!segs.length) continue;
    (isWall ? wallSegs : openSegs).push(segs);
    if (isWall)
      for (const [a, b] of segs) {
        x0 = Math.min(x0, a[0], b[0]);
        x1 = Math.max(x1, a[0], b[0]);
        z0 = Math.min(z0, a[1], b[1]);
        z1 = Math.max(z1, a[1], b[1]);
      }
  }
  const empty: UnitLevel = {
    y: level.y,
    name: level.name,
    rooms: 0,
    halls: 0,
    units: [],
  };
  if (!wallSegs.length) return empty;
  let cell = opts.cell ?? 0.05;
  while (((x1 - x0 + 2) / cell) * ((z1 - z0 + 2) / cell) > 12e6) cell *= 2;
  const mk = () => new Grid(x0 - 1, z0 - 1, cell, x1 + 1, z1 + 1);
  const draw = (g: Grid, list: [P2, P2][][]) => {
    for (const segs of list) {
      for (const ch of chainSegments(segs, 1e-3))
        if (ch.closed && ch.points.length > 2) g.fill(ch.points);
      for (const [a, b] of segs) g.line(a, b);
    }
  };
  const walls = mk();
  draw(walls, wallSegs);
  const closed = mk();
  closed.a.set(walls.a);
  draw(closed, openSegs);
  draw(closed, highSegs);
  const { w, h } = walls;
  const shut = closed.dilate();
  const open = walls.dilate();
  const { lab, count, size } = label(shut, w, h);
  // Exterior: o que toca a borda da grade.
  const outside = new Set<number>();
  for (let c = 0; c < w; c++)
    (outside.add(lab[c]), outside.add(lab[(h - 1) * w + c]));
  for (let r = 0; r < h; r++)
    (outside.add(lab[r * w]), outside.add(lab[r * w + w - 1]));
  const minCells = minRoom / (cell * cell);
  const isRoom = (l: number) => l > 0 && !outside.has(l) && size[l] >= minCells;
  // Devolve às salas a célula da dilatação (área mais fiel): vizinho livre sem rótulo.
  const roomOf = new Int32Array(lab);
  for (let i = 0; i < w * h; i++) {
    if (roomOf[i] || closed.a[i]) continue;
    const c = i % w;
    for (const j of [
      c > 0 ? i - 1 : -1,
      c < w - 1 ? i + 1 : -1,
      i - w,
      i + w,
    ]) {
      if (j >= 0 && j < w * h && isRoom(lab[j])) {
        roomOf[i] = lab[j];
        break;
      }
    }
  }
  // Passagens: vãos abertos sem as portas e fechados com elas.
  const gap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gap[i] = !open[i] && shut[i] ? 0 : 1;
  const gaps = label(gap, w, h);
  const touch = new Map<number, Set<number>>();
  for (let i = 0; i < w * h; i++) {
    const gl = gaps.lab[i];
    if (!gl) continue;
    const c = i % w;
    for (const j of [
      c > 0 ? i - 1 : -1,
      c < w - 1 ? i + 1 : -1,
      i - w,
      i + w,
    ]) {
      if (j < 0 || j >= w * h) continue;
      const l = lab[j];
      if (l && !outside.has(l) && isRoom(l)) {
        let s = touch.get(gl);
        if (!s) touch.set(gl, (s = new Set()));
        s.add(l);
      }
    }
  }
  const adj = new Map<number, Set<number>>();
  const doorCount = new Map<number, number>();
  for (const s of touch.values()) {
    if (s.size !== 2) {
      for (const l of s) doorCount.set(l, (doorCount.get(l) ?? 0) + 1);
      continue;
    }
    const [a, b] = [...s];
    for (const [u, v] of [
      [a, b],
      [b, a],
    ]) {
      let n = adj.get(u);
      if (!n) adj.set(u, (n = new Set()));
      n.add(v);
      doorCount.set(u, (doorCount.get(u) ?? 0) + 1);
    }
  }
  // Ambientes: área, centro e louças.
  const area = new Float64Array(count + 1);
  const sx = new Float64Array(count + 1);
  const sz = new Float64Array(count + 1);
  for (let i = 0; i < w * h; i++) {
    const l = roomOf[i];
    if (!l) continue;
    area[l]++;
    sx[l] += i % w;
    sz[l] += Math.floor(i / w);
  }
  const at = (p: P2) => {
    const c = walls.col(p[0]);
    const r = walls.row(p[1]);
    if (c < 0 || r < 0 || c >= w || r >= h) return 0;
    const l = roomOf[r * w + c];
    if (l) return l;
    // Louça encostada na parede: procura o ambiente mais perto (até 30 cm).
    for (let d = 1; d <= Math.ceil(0.3 / cell); d++)
      for (const [dc, dr] of [
        [d, 0],
        [-d, 0],
        [0, d],
        [0, -d],
      ]) {
        const cc = c + dc,
          rr = r + dr;
        if (cc >= 0 && rr >= 0 && cc < w && rr < h && roomOf[rr * w + cc])
          return roomOf[rr * w + cc];
      }
    return 0;
  };
  const roomFix = new Map<number, { kind: FixtureKind; at: P2 }[]>();
  for (const f of fixtures) {
    const l = at(f.at);
    if (!l || !isRoom(l)) continue;
    const list = roomFix.get(l) ?? [];
    list.push(f);
    roomFix.set(l, list);
  }
  const rooms = [...Array(count + 1).keys()].filter(isRoom);
  // Circulação: ambiente sem louças que separa dois ou mais apartamentos completos (banheiro e,
  // se o nível tem cozinhas, cozinha). Uma sala com suíte e lavabo não separa apartamentos.
  // Sem louças no nível: ambiente com muitas portas.
  const isWet = (f: { kind: FixtureKind }) =>
    f.kind === "bacia" || f.kind === "chuveiro";
  const isKitchen = (f: { kind: FixtureKind }) =>
    f.kind === "geladeira" || f.kind === "fogao" || f.kind === "pia";
  const levelKitchens = fixtures.some(isKitchen);
  const complete = (comp: number[]) => {
    const fx = comp.flatMap((l) => roomFix.get(l) ?? []);
    return fx.some(isWet) && (!levelKitchens || fx.some(isKitchen));
  };
  const splits = (l0: number) => {
    const seen = new Set([l0]);
    let n = 0;
    for (const start of adj.get(l0) ?? []) {
      if (seen.has(start)) continue;
      const comp: number[] = [];
      const st = [start];
      seen.add(start);
      while (st.length) {
        const u = st.pop()!;
        comp.push(u);
        for (const v of adj.get(u) ?? [])
          if (!seen.has(v)) (seen.add(v), st.push(v));
      }
      if (complete(comp)) n++;
    }
    return n;
  };
  const halls = new Set(
    rooms.filter((l) => {
      if (roomFix.get(l)?.some(isWet)) return false;
      if (!fixtures.length) return (doorCount.get(l) ?? 0) >= hallDoors;
      return (adj.get(l)?.size ?? 0) >= 2 && splits(l) >= 2;
    }),
  );
  // Unidades: componentes ligados por portas, sem a circulação.
  const seen = new Set<number>();
  const unitOf = new Int16Array(w * h).fill(-1);
  const units: DetectedUnit[] = [];
  const anyFixture = opts.requireWet ?? fixtures.length > 0;
  for (const l0 of rooms) {
    if (seen.has(l0) || halls.has(l0)) continue;
    const comp: number[] = [];
    const st = [l0];
    seen.add(l0);
    while (st.length) {
      const u = st.pop()!;
      comp.push(u);
      for (const v of adj.get(u) ?? [])
        if (!seen.has(v) && !halls.has(v)) (seen.add(v), st.push(v));
    }
    const fx = comp.flatMap((l) => roomFix.get(l) ?? []);
    const totalArea = comp.reduce((s, l) => s + area[l], 0) * cell * cell;
    const wet = fx.some((f) => f.kind === "bacia" || f.kind === "chuveiro");
    if (
      anyFixture ? !wet : comp.length < 2 || totalArea < 12 || totalArea > 600
    )
      continue;
    const set = new Set(comp);
    const idx = units.length;
    let cx = 0,
      cz = 0,
      n = 0,
      bx0 = Infinity,
      bz0 = Infinity,
      bx1 = -Infinity,
      bz1 = -Infinity;
    for (let i = 0; i < w * h; i++) {
      if (!set.has(roomOf[i])) continue;
      unitOf[i] = idx;
      const c = i % w,
        r = Math.floor(i / w);
      cx += c;
      cz += r;
      n++;
      bx0 = Math.min(bx0, c);
      bx1 = Math.max(bx1, c);
      bz0 = Math.min(bz0, r);
      bz1 = Math.max(bz1, r);
    }
    cx /= n;
    cz /= n;
    const cells = new Int32Array(n * 2);
    let k = 0;
    for (let i = 0; i < w * h; i++)
      if (unitOf[i] === idx)
        ((cells[k++] = (i % w) - Math.round(cx)),
          (cells[k++] = Math.floor(i / w) - Math.round(cz)));
    const X = (c: number) => walls.x0 + (c + 0.5) * cell;
    const Z = (r: number) => walls.z0 + (r + 0.5) * cell;
    units.push({
      id: "",
      levelY: level.y,
      level: level.name,
      area: r2(n * cell * cell),
      rooms: comp
        .map((l) => ({
          area: r2(area[l] * cell * cell),
          center: [r2(X(sx[l] / area[l])), r2(Z(sz[l] / area[l]))] as P2,
          fixtures: (roomFix.get(l) ?? []).map((f) => f.kind),
        }))
        .sort((a, b) => b.area - a.area),
      center: [X(Math.round(cx)) - cell / 2, Z(Math.round(cz)) - cell / 2],
      box: [
        r2(X(bx0) - cell / 2),
        r2(Z(bz0) - cell / 2),
        r2(X(bx1) + cell / 2),
        r2(Z(bz1) + cell / 2),
      ],
      fixtures: fx,
      ...(fx.length
        ? {
            anchor: [
              r2(fx.reduce((s, f) => s + f.at[0], 0) / fx.length),
              r2(fx.reduce((s, f) => s + f.at[1], 0) / fx.length),
            ] as P2,
          }
        : {}),
      cells,
      cell,
    });
  }
  // Ordem de leitura: de cima para baixo, da esquerda para a direita (em planta).
  const order = units
    .map((_, i) => i)
    .sort(
      (a, b) =>
        units[a].center[1] - units[b].center[1] ||
        units[a].center[0] - units[b].center[0],
    );
  const renum = new Int16Array(units.length);
  order.forEach((old, i) => (renum[old] = i));
  for (let i = 0; i < unitOf.length; i++)
    if (unitOf[i] >= 0) unitOf[i] = renum[unitOf[i]];
  const sorted = order.map((i) => units[i]);
  sorted.forEach((u, i) => (u.id = `${level.name}#${i + 1}`));
  return {
    y: level.y,
    name: level.name,
    rooms: rooms.length,
    halls: halls.size,
    doors: [...touch.values()].filter((s) => s.size === 2).length,
    fixtures: fixtures.length,
    units: sorted,
    preview: {
      x0: walls.x0,
      z0: walls.z0,
      cell,
      w,
      h,
      unit: unitOf,
      wall: walls.a,
    },
  };
}

// ---- Comparação ----------------------------------------------------------------------------

/** Aplica a pose (em torno da origem) a um vetor (x, z). Giro como o dos grupos: x' = x·c + z·s. */
export function poseVec(pose: UnitPose, v: P2): P2 {
  const x = pose.mirror ? -v[0] : v[0];
  const z = v[1];
  switch (pose.quarter) {
    case 0:
      return [x, z];
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    default:
      return [-z, x];
  }
}

const POSES: UnitPose[] = [false, true].flatMap((mirror) =>
  ([0, 1, 2, 3] as const).map((quarter) => ({ quarter, mirror })),
);

/**
 * Diferença (fração da área) entre a unidade `b` e a referência `a` na melhor pose, ou null se
 * o número de ambientes ou as louças não batem. Pose: leva a referência até `b`.
 */
export function compareUnits(
  a: DetectedUnit,
  b: DetectedUnit,
  tol = 0.25,
): { pose: UnitPose; diff: number } | null {
  if (a.rooms.length !== b.rooms.length) return null;
  if (Math.abs(a.area - b.area) > Math.max(1, a.area * 0.08)) return null;
  const kinds = (u: DetectedUnit) =>
    u.fixtures
      .map((f) => f.kind)
      .sort()
      .join(",");
  if (kinds(a) !== kinds(b)) return null;
  if (!a.cells || !b.cells || a.cell !== b.cell) return null;
  const key = (c: number, r: number) => c * 100003 + r;
  const setB = new Set<number>();
  for (let i = 0; i < b.cells.length; i += 2)
    setB.add(key(b.cells[i], b.cells[i + 1]));
  let best: { pose: UnitPose; diff: number } | null = null;
  for (const pose of POSES) {
    // Louças: cada uma de a, levada pela pose, precisa de uma igual em b (até `tol`).
    const ok = a.fixtures.every((f) => {
      const p = poseVec(pose, [f.at[0] - a.center[0], f.at[1] - a.center[1]]);
      return b.fixtures.some(
        (g) =>
          g.kind === f.kind &&
          Math.hypot(
            g.at[0] - b.center[0] - p[0],
            g.at[1] - b.center[1] - p[1],
          ) <= tol,
      );
    });
    if (!ok) continue;
    let hit = 0;
    for (let i = 0; i < a.cells.length; i += 2) {
      const [c, r] = poseVec(pose, [a.cells[i], a.cells[i + 1]]);
      if (setB.has(key(c, r))) hit++;
    }
    const na = a.cells.length / 2;
    const nb = b.cells.length / 2;
    const diff = (na + nb - 2 * hit) / Math.max(na, nb);
    if (!best || diff < best.diff) best = { pose, diff };
  }
  return best;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const typeLetter = (i: number) =>
  i < 26 ? LETTERS[i] : `${LETTERS[Math.floor(i / 26) - 1]}${LETTERS[i % 26]}`;

/**
 * Tipos de unidade: as iguais (diferença de forma até `maxDiff` da área) ficam no mesmo tipo.
 * Tipos com mais unidades primeiro (Tipo A = o mais repetido).
 */
export function classifyUnits(
  units: DetectedUnit[],
  maxDiff = 0.06,
): UnitType[] {
  const types: { ref: DetectedUnit; members: UnitType["members"] }[] = [];
  for (const u of units) {
    let placed = false;
    for (const t of types) {
      const c = compareUnits(t.ref, u);
      if (c && c.diff <= maxDiff) {
        t.members.push({
          unit: u.id,
          pose: c.pose,
          diff: Math.round(c.diff * 1000) / 1000,
        });
        placed = true;
        break;
      }
    }
    if (!placed)
      types.push({
        ref: u,
        members: [{ unit: u.id, pose: { quarter: 0, mirror: false }, diff: 0 }],
      });
  }
  types.sort(
    (a, b) => b.members.length - a.members.length || b.ref.area - a.ref.area,
  );
  return types.map((t, i) => ({
    id: `tipo-${typeLetter(i)}`,
    name: `Tipo ${typeLetter(i)}`,
    area: t.ref.area,
    rooms: t.ref.rooms.length,
    ref: t.ref.id,
    members: t.members,
  }));
}

// ---- Cópias dos grupos ---------------------------------------------------------------------

/** Pose relativa: leva a unidade `from` até a unidade `to` (poses dadas a partir da referência do tipo). */
export function relativePose(from: UnitPose, to: UnitPose): UnitPose {
  // R ∘ P_from = P_to: procura entre as 8 poses a que leva os vetores de prova certo.
  const probe: P2[] = [
    [1, 0],
    [0, 1],
  ];
  for (const q of POSES) {
    const ok = probe.every((v) => {
      const want = poseVec(to, v);
      const got = poseVec(q, poseVec(from, v));
      return (
        Math.abs(want[0] - got[0]) < 1e-9 && Math.abs(want[1] - got[1]) < 1e-9
      );
    });
    if (ok) return q;
  }
  return { quarter: 0, mirror: false };
}

/**
 * Onde inserir a cópia de um grupo na unidade `to`, sabendo que a cópia `src` está na unidade
 * `from` (as duas do mesmo tipo). A unidade de destino pode estar em outro nível.
 */
export function copyPlacement(
  src: Pick<GroupInstance, "origin" | "rotation" | "mirror">,
  from: { center: P2; anchor?: P2; levelY: number; pose: UnitPose },
  to: { center: P2; anchor?: P2; levelY: number; pose: UnitPose },
): Pick<GroupInstance, "origin" | "rotation" | "mirror"> {
  const rel = relativePose(from.pose, to.pose);
  // Referência: o centro das louças nas duas (quando as duas têm), senão o centro de área.
  const [a, b] =
    from.anchor && to.anchor
      ? [from.anchor, to.anchor]
      : [from.center, to.center];
  const d = poseVec(rel, [src.origin[0] - a[0], src.origin[2] - a[1]]);
  const origin: Vec3 = [
    b[0] + d[0],
    src.origin[1] + (to.levelY - from.levelY),
    b[1] + d[1],
  ];
  // Parte linear: L = R · Rot(rs) · Mir(ms). Colunas: imagens de (1,0) e (0,1) locais.
  const lin = (v: P2): P2 => {
    const x = src.mirror ? -v[0] : v[0];
    const c = Math.cos(src.rotation);
    const s = Math.sin(src.rotation);
    return poseVec(rel, [x * c + v[1] * s, -x * s + v[1] * c]);
  };
  const ex = lin([1, 0]);
  const ez = lin([0, 1]);
  const det = ex[0] * ez[1] - ex[1] * ez[0];
  const mirror = det < 0;
  // Sem espelho: ex = (cos r, −sen r). Com espelho: a imagem de (1,0) é −(cos r, −sen r).
  const e = mirror ? ([-ex[0], -ex[1]] as P2) : ex;
  const rotation = Math.atan2(-e[1], e[0]);
  return { origin, rotation, mirror };
}

/** Unidade que contém o ponto (x, z) no nível dado (pela caixa, depois pelo centro mais próximo). */
export function unitAt(
  units: DetectedUnit[],
  p: P2,
  y: number,
  tolY = 1.5,
): DetectedUnit | null {
  const cands = units.filter(
    (u) =>
      Math.abs(u.levelY - y) < tolY &&
      p[0] >= u.box[0] &&
      p[0] <= u.box[2] &&
      p[1] >= u.box[1] &&
      p[1] <= u.box[3],
  );
  if (!cands.length) return null;
  return cands.sort(
    (a, b) =>
      Math.hypot(a.center[0] - p[0], a.center[1] - p[1]) -
      Math.hypot(b.center[0] - p[0], b.center[1] - p[1]),
  )[0];
}

// ---- Estado guardado no perfil do empreendimento -------------------------------------------

export type UnitStatus = "igual" | "diferente";

export interface StoredUnit extends Omit<DetectedUnit, "cells" | "cell"> {
  type: string;
  pose: UnitPose;
  /** Diferença de forma para a referência do tipo (fração da área). */
  diff: number;
  /** Igual ao tipo (cópia do grupo) ou diferente (cópia vira um grupo próprio, para ajustar). */
  status: UnitStatus;
  /** Cópia de grupo inserida nesta unidade. */
  copy?: string;
}

export interface StoredUnitType {
  id: string;
  name: string;
  area: number;
  rooms: number;
  ref: string;
  /** Grupo de instalações modelo deste tipo. */
  group?: string;
}

export interface UnitsState {
  levels: {
    y: number;
    name: string;
    rooms: number;
    halls: number;
    units: number;
  }[];
  types: StoredUnitType[];
  units: StoredUnit[];
}

/** Estado a partir da detecção. Guarda o que já havia (grupo do tipo, situação e cópias) quando a unidade continua lá. */
export function unitsState(
  levels: UnitLevel[],
  types: UnitType[],
  prev?: UnitsState | null,
): UnitsState {
  const all = levels.flatMap((l) => l.units);
  const byId = new Map(all.map((u) => [u.id, u]));
  const units: StoredUnit[] = [];
  for (const t of types)
    for (const m of t.members) {
      const u = byId.get(m.unit);
      if (!u) continue;
      const { cells: _c, cell: _k, ...rest } = u;
      const old = prev?.units.find(
        (o) =>
          Math.abs(o.levelY - u.levelY) < 0.5 &&
          Math.hypot(o.center[0] - u.center[0], o.center[1] - u.center[1]) <
            0.5,
      );
      units.push({
        ...rest,
        type: t.id,
        pose: m.pose,
        diff: m.diff,
        status: old?.status ?? "igual",
        ...(old?.copy ? { copy: old.copy } : {}),
      });
    }
  const stypes: StoredUnitType[] = types.map((t) => {
    const ref = byId.get(t.ref);
    // Grupo modelo: o do tipo antigo cuja referência caiu neste tipo.
    const oldType =
      ref &&
      prev?.types.find(
        (o) =>
          o.group &&
          units.some(
            (u) =>
              u.type === t.id &&
              prev.units.some(
                (p) =>
                  p.type === o.id &&
                  Math.hypot(
                    p.center[0] - u.center[0],
                    p.center[1] - u.center[1],
                  ) < 0.5 &&
                  Math.abs(p.levelY - u.levelY) < 0.5,
              ),
          ),
      );
    return {
      id: t.id,
      name: t.name,
      area: t.area,
      rooms: t.rooms,
      ref: t.ref,
      ...(oldType?.group ? { group: oldType.group } : {}),
    };
  });
  return {
    levels: levels.map((l) => ({
      y: l.y,
      name: l.name,
      rooms: l.rooms,
      halls: l.halls,
      units: l.units.length,
    })),
    types: stypes,
    units,
  };
}

/**
 * Repete as unidades de um nível em outros (pavimentos tipo cujo IFC não tem o layout interno):
 * mesma posição em planta, mesmo tipo e pose. Substitui as repetições anteriores nesses níveis.
 */
export function replicateLevel(
  state: UnitsState,
  fromY: number,
  to: { y: number; name: string }[],
): UnitsState {
  const src = state.units.filter(
    (u) => Math.abs(u.levelY - fromY) < 0.5 && !u.replicaOf,
  );
  const targets = to.filter((t) => Math.abs(t.y - fromY) >= 0.5);
  const isTarget = (u: StoredUnit) =>
    targets.some((t) => Math.abs(t.y - u.levelY) < 0.5);
  const kept = state.units.filter((u) => !(u.replicaOf && isTarget(u)));
  const added: StoredUnit[] = [];
  for (const t of targets) {
    // Níveis com unidades próprias (lidas do IFC) não recebem repetição por cima.
    const own = kept.filter((u) => Math.abs(u.levelY - t.y) < 0.5);
    src.forEach((u, i) => {
      if (
        own.some(
          (o) =>
            Math.hypot(o.center[0] - u.center[0], o.center[1] - u.center[1]) <
            0.5,
        )
      )
        return;
      const { copy: _copy, ...rest } = u;
      added.push({
        ...rest,
        id: `${t.name}#${i + 1}`,
        levelY: t.y,
        level: t.name,
        replicaOf: u.id,
      });
    });
  }
  const levels = [...state.levels];
  for (const t of targets) {
    const n = [...kept, ...added].filter(
      (u) => Math.abs(u.levelY - t.y) < 0.5,
    ).length;
    const i = levels.findIndex((l) => Math.abs(l.y - t.y) < 0.5);
    if (i >= 0) levels[i] = { ...levels[i], units: n };
    else levels.push({ y: t.y, name: t.name, rooms: 0, halls: 0, units: n });
  }
  levels.sort((a, b) => a.y - b.y);
  return { ...state, levels, units: [...kept, ...added] };
}

/** Unidade (do estado) onde está a cópia de grupo dada (pela origem, no nível dela). */
export function unitOfCopy(
  state: UnitsState,
  inst: Pick<GroupInstance, "origin">,
): StoredUnit | null {
  return unitAt(
    state.units as DetectedUnit[],
    [inst.origin[0], inst.origin[2]],
    inst.origin[1],
    1.2,
  ) as StoredUnit | null;
}

/**
 * Onde inserir as cópias do grupo modelo de um tipo: nas unidades do tipo que ainda não têm
 * cópia (a unidade onde está a cópia de referência fica de fora).
 */
export function plannedCopies(
  state: UnitsState,
  typeId: string,
  src: Pick<GroupInstance, "origin" | "rotation" | "mirror">,
):
  | {
      unit: StoredUnit;
      at: Pick<GroupInstance, "origin" | "rotation" | "mirror">;
    }[]
  | { error: string } {
  const from = unitOfCopy(state, src);
  if (!from)
    return {
      error:
        "A cópia de referência do grupo não está dentro de nenhuma unidade detectada.",
    };
  if (from.type !== typeId)
    return {
      error: `A cópia de referência do grupo está numa unidade do ${state.types.find((t) => t.id === from.type)?.name ?? "outro tipo"}.`,
    };
  return state.units
    .filter((u) => u.type === typeId && u !== from && !u.copy)
    .map((u) => ({ unit: u, at: copyPlacement(src, from, u) }));
}

/**
 * Liga às unidades as cópias de grupo que já existem nelas (inseridas à mão, por exemplo) e
 * esquece as cópias que foram excluídas.
 */
export function syncCopies(
  state: UnitsState,
  instances: Pick<GroupInstance, "id" | "typeId" | "origin">[],
): UnitsState {
  const byId = new Map(instances.map((i) => [i.id, i]));
  let changed = false;
  const units = state.units.map((u) => {
    const group = state.types.find((t) => t.id === u.type)?.group;
    // Cópia ligada continua valendo se existe e é do grupo do tipo (diferente: grupo próprio).
    const linked = u.copy ? byId.get(u.copy) : undefined;
    if (linked && (u.status === "diferente" || linked.typeId === group))
      return u;
    // Só cópias do grupo modelo do tipo (outros grupos na unidade, como um banheiro copiado à
    // mão, não contam: a unidade continua recebendo a cópia do tipo).
    const inst = group
      ? instances.find(
          (i) =>
            i.typeId === group && unitOfCopy({ ...state, units: [u] }, i) === u,
        )
      : undefined;
    if (inst?.id === u.copy) return u;
    changed = true;
    const { copy: _c, ...rest } = u;
    return inst ? { ...rest, copy: inst.id } : rest;
  });
  return changed ? { ...state, units } : state;
}
