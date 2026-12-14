// Modelos 3D próprios dos pontos de parede (mm): placas 4×2/4×4 com os módulos, condulete aparente,
// caixa 20×20×12 do ponto de força e tomadas industriais IEC 60309. Referencial local: x ao longo da
// parede, y para cima, z para fora da parede; origem no centro do tamanho do ponto.
import { MeshBuilder, BOX_COLORS } from "./boxModels";
import { assemblySize, DEFAULT_WALL_FINISH, embeddedBoxSize, MODULES, WEATHERPROOF_DEPTH, type DeviceAssembly, type ModuleKind } from "./devices";
import type { ComponentMesh } from "./library";

type RGB = [number, number, number];
type V3 = [number, number, number];

const C = {
  modulo: [246, 246, 243] as RGB,
  placa: [250, 250, 247] as RGB,
  poco: [222, 223, 220] as RGB,
  furo: [32, 32, 32] as RGB,
  led: [159, 213, 155] as RGB,
  metal: [201, 196, 181] as RGB,
  cabo: [29, 29, 29] as RGB,
  bucha: [228, 228, 224] as RGB,
  azul: [31, 95, 191] as RGB,
  vermelho: [200, 40, 45] as RGB,
  face: [236, 235, 231] as RGB,
};

/** Módulo (44,5 × 21,6 mm por posição) com a face em z = z0. `h`: posições ocupadas. */
function moduleAt(b: MeshBuilder, kind: ModuleKind, cx: number, cy: number, z0: number, h = 1) {
  const W = 40;
  const H = 19.5 + (h - 1) * 22.4;
  const k = MODULES[kind].kind;
  if (k === "tomada") {
    // Poço NBR 14136 e três furos (10 A: Ø4,0; 20 A: Ø4,8).
    b.cube([cx, cy, z0 + 0.6], [W, H, 1.2], C.modulo);
    b.cube([cx, cy, z0 + 1.25], [34, 15, 0.2], C.poco);
    const r = kind === "tomada-20a" ? 2.4 : 2.0;
    for (const [x, y] of [[-9.5, -1], [9.5, -1], [0, 3]] as [number, number][]) b.prism([cx + x, cy + y, z0 + 1.4], 2, r, 0.4, C.furo, 12);
  } else if (k === "interruptor") {
    b.cube([cx, cy, z0 + 1.6], [W, H - 1.5, 3.2], C.modulo);
    if (kind === "int-campainha") b.cube([cx, cy + 2, z0 + 3.3], [6, 6, 0.3], [169, 169, 169]);
    b.cube([cx, cy - H / 2 + 4, z0 + 3.3], [5, 1, 0.3], C.led);
  } else if (k === "dados") {
    b.cube([cx, cy, z0 + 0.5], [W, H, 1], C.modulo);
    b.cube([cx, cy, z0 + 3], [15, 14, 4], [240, 240, 236]);
    b.cube([cx, cy - 1, z0 + 5.1], [11.5, 8.5, 0.3], C.furo);
  } else if (k === "tv") {
    b.cube([cx, cy, z0 + 0.5], [W, H, 1], C.modulo);
    b.prism([cx, cy, z0 + 5], 2, 4.8, 8, C.metal, 6);
    b.prism([cx, cy, z0 + 11], 2, 3.4, 4, C.metal, 16);
    b.prism([cx, cy, z0 + 13.2], 2, 1.4, 0.4, C.furo, 10);
  } else if (k === "forca") {
    // Saída de fio: bucha e cabo.
    b.cube([cx, cy, z0 + 0.5], [W, H, 1], C.modulo);
    b.prism([cx, cy, z0 + 2], 2, 9, 2, C.bucha, 20);
    b.prism([cx, cy, z0 + 22], 2, 6, 40, C.cabo, 16);
  } else {
    b.cube([cx, cy, z0 + 0.5], [W, H, 1], C.modulo);
  }
}

/** Distribui os módulos nas colunas (4×2: uma; 4×4: duas), de cima para baixo. */
function layout(a: DeviceAssembly): { kind: ModuleKind; x: number; y: number; h: number }[] {
  const cols = a.box === "4x2" ? [0] : [-27, 27];
  const out: { kind: ModuleKind; x: number; y: number; h: number }[] = [];
  let col = 0;
  let row = 0;
  for (const m of a.modules) {
    const h = MODULES[m].slots;
    if (row + h > 3) {
      col++;
      row = 0;
    }
    if (col >= cols.length) break;
    out.push({ kind: m, x: cols[col], y: 22.4 - (row + (h - 1) / 2) * 22.4, h });
    row += h;
  }
  return out;
}

/**
 * Caixa embutida na alvenaria (4×2, 4×4 ou 20×20 de PVC), atrás da placa: a face fica no osso da
 * parede, recuada do acabamento (o mesmo recuo da planta e das ligações dos eletrodutos).
 */
function embeddedBoxMesh(b: MeshBuilder, a: DeviceAssembly, back: number) {
  const [w, h, d] = embeddedBoxSize(a.box);
  const face = back - (a.finish ?? DEFAULT_WALL_FINISH);
  const t = 2; // parede da caixa
  const zc = face - d / 2;
  const col = BOX_COLORS.pvcAmarelo;
  // Fundo e quatro paredes (caixa aberta para a frente).
  b.cube([0, 0, face - d + t / 2], [w, h, t], col);
  b.cube([-(w - t) / 2, 0, zc], [t, h, d], col);
  b.cube([(w - t) / 2, 0, zc], [t, h, d], col);
  b.cube([0, -(h - t) / 2, zc], [w - 2 * t, t, d], col);
  b.cube([0, (h - t) / 2, zc], [w - 2 * t, t, d], col);
  // Orelhas dos parafusos da placa.
  for (const s of [-1, 1]) b.cube([0, s * (h / 2 - 6), face - 3], [10, 8, 6], col);
}

/**
 * Tampa à prova de tempo (IP55): moldura com vedação sobre a placa e tampa articulada em cima,
 * fechada, com o rebaixo de passagem do plugue embaixo.
 */
function weatherproofCover(b: MeshBuilder, w: number, h: number, z0: number, z1: number) {
  const cor: [number, number, number] = [196, 202, 208];
  const tampa: [number, number, number] = [150, 170, 186];
  const veda: [number, number, number] = [60, 64, 70];
  const t = 6;
  // Moldura (base da tampa) e vedação.
  b.cube([0, h / 2 - t / 2, z0 + 5], [w, t, 10], cor);
  b.cube([0, -h / 2 + t / 2, z0 + 5], [w, t, 10], cor);
  b.cube([-w / 2 + t / 2, 0, z0 + 5], [t, h - 2 * t, 10], cor);
  b.cube([w / 2 - t / 2, 0, z0 + 5], [t, h - 2 * t, 10], cor);
  b.cube([0, 0, z0 + 10.5], [w - 4, h - 4, 1], veda);
  // Tampa articulada (fechada): casca com frente e laterais.
  const dz = z1 - (z0 + 11);
  const e = 2.5;
  const zc = z0 + 11 + dz / 2;
  b.cube([0, 0, z1 - e / 2], [w - 4, h - 4, e], tampa);
  b.cube([-(w - 4) / 2 + e / 2, 0, zc], [e, h - 4, dz], tampa);
  b.cube([(w - 4) / 2 - e / 2, 0, zc], [e, h - 4, dz], tampa);
  b.cube([0, (h - 4) / 2 - e / 2, zc], [w - 4, e, dz], tampa);
  // Dobradiça em cima e rebaixo para o cabo do plugue embaixo.
  b.prism([0, h / 2 - 2, z0 + 12], 0, 4, w - 16, cor, 12);
  b.cube([0, -(h - 4) / 2 + 3, zc - 4], [22, 6, dz - 8], veda);
}

/** Ponto montado em caixa: placa e módulos (embutida) ou condulete com tampa e módulos (aparente). */
export function assemblyMesh(a: DeviceAssembly): ComponentMesh {
  const b = new MeshBuilder();
  const [w, d, h] = assemblySize(a);
  const back = -d / 2;
  // À prova de tempo: a tampa articulada ocupa a frente; placa/condulete atrás dela.
  const wp = !!a.weatherproof && a.box !== "20x20";
  const front = wp ? d / 2 - WEATHERPROOF_DEPTH : d / 2;
  if (a.install === "embutida") embeddedBoxMesh(b, a, back);
  if (a.box === "20x20") {
    // Ponto de força acima de 50 A: tampa 20×20 com saída de fio (embutida) ou caixa de aço aparente.
    if (a.install === "aparente") {
      b.cube([0, 0, back + (d - 4) / 2], [200, 200, d - 4], BOX_COLORS.eletrolitico);
      b.cube([0, 0, front - 2], [206, 206, 4], [216, 221, 226]);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.prism([sx * 88, sy * 88, front + 0.5], 2, 4, 1, BOX_COLORS.parafuso, 10);
      b.prism([0, -100 - 11, back + d / 2], 1, 14, 22, C.cabo, 6);
      b.prism([0, -100 - 45, back + d / 2], 1, 9, 50, C.cabo, 16);
    } else {
      b.cube([0, 0, back + 4], [220, 220, 8], C.placa);
      b.prism([0, 0, front + 1], 2, 14, 4, C.bucha, 24);
      b.prism([0, 0, front + 24], 2, 9, 40, C.cabo, 16);
    }
    return b.build();
  }
  let z0: number;
  if (a.install === "aparente") {
    // Condulete de alumínio, tampa e entradas rosqueadas em cima e embaixo.
    b.cube([0, 0, back + (d - 4) / 2], [w - 6, h - 6, d - 4], BOX_COLORS.aluminio);
    b.cube([0, 0, front - 2.5], [w, h, 3], [167, 173, 179]);
    for (const s of [-1, 1]) b.prism([0, s * (h / 2 + 5), back + (d - 4) / 2], 1, 13, 12, BOX_COLORS.aluminio, 16);
    z0 = front - 1;
  } else {
    b.cube([0, 0, back + 4], [w + 4, h - 1, 8], C.placa);
    z0 = back + 8;
  }
  for (const m of layout(a)) moduleAt(b, m.kind, m.x, m.y, z0, m.h);
  if (wp) weatherproofCover(b, w, h, front, d / 2);
  return b.build();
}

/** Pinos da tomada industrial pelo nome: 2P+T → 3, 4P+T (3P+T) → 4, 5P+T (3P+N+T) → 5. */
export function industrialPins(polos: string | number): 3 | 4 | 5 {
  const s = String(polos).toUpperCase().replace(/\s/g, "");
  if (/^5P|3P\+N\+T/.test(s)) return 5;
  if (/^4P|^3P\+T/.test(s)) return 4;
  return 3;
}

/** Correntes normalizadas da IEC 60309 (A). */
export const INDUSTRIAL_CURRENTS = [16, 32, 63, 125] as const;
export const industrialCurrent = (a: number): (typeof INDUSTRIAL_CURRENTS)[number] => INDUSTRIAL_CURRENTS.find((c) => c >= a - 1e-9) ?? 125;
const SCALE: Record<number, number> = { 16: 0.85, 32: 1, 63: 1.28, 125: 1.55 };

/** Tomada industrial de sobrepor: azul (3 pinos, 220 V) ou vermelha (4/5 pinos, 380 V), com tampa basculante. */
export function industrialMesh(pins: 3 | 4 | 5, amp: number): ComponentMesh {
  const b = new MeshBuilder();
  const k = SCALE[industrialCurrent(amp)];
  const col = pins === 3 ? C.azul : C.vermelho;
  const back = -32; // a peça de 32 A tem 64 mm de profundidade, centrada
  const cy = 6 * k;
  b.cube([0, 0, back + 15 * k], [80 * k, 96 * k, 30 * k], col);
  const zb = back + 30 * k;
  const L = 34 * k;
  b.prism([0, cy, zb + L / 2], 2, 28 * k, L, col, 32);
  const z = zb + L;
  b.prism([0, cy, z + 0.5], 2, 22 * k, 1, C.face, 32);
  for (let i = 0; i < pins; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / pins;
    const r = (i === 0 ? 3.1 : 2.5) * k * (amp >= 63 ? 1.15 : 1);
    b.prism([Math.cos(a) * 13 * k, cy + Math.sin(a) * 13 * k, z + 1.1], 2, r, 0.4, C.furo, 12);
  }
  // Chaveta (posição do terra) e tampa basculante aberta para cima.
  b.cube([0, cy + 20 * k, z + 0.6], [5 * k, 4 * k, 1.2], col);
  b.cube([0, cy + 31 * k, z - 3 * k], [30 * k, 6 * k, 8 * k], col);
  b.prism([0, cy + 34 * k + 29 * k, z - 6 * k], 2, 29 * k, 4 * k, col, 32);
  b.prism([0, cy + 34 * k + 29 * k, z - 3.5 * k], 2, 18 * k, 1.5 * k, C.face, 32);
  // Prensa-cabo embaixo.
  b.prism([0, -48 * k - 5 * k, back + 15 * k], 1, 7 * k, 10 * k, [51, 51, 51], 6);
  return b.build();
}

const cache = new Map<string, ComponentMesh>();
function cached(key: string, make: () => ComponentMesh): ComponentMesh {
  let m = cache.get(key);
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m;
}

/**
 * Ponto com várias caixas na mesma prumada (alturas diferentes): a principal no centro do ponto,
 * as demais deslocadas na vertical, e o eletroduto entre elas (na alvenaria ou sobre a parede).
 */
export function stackedAssemblyMesh(a: DeviceAssembly, heightMm: number): ComponentMesh {
  const single = (box: DeviceAssembly["box"], modules: ModuleKind[]) => assemblyMesh({ ...a, box, modules, extra: undefined });
  const parts: { mesh: ComponentMesh; dy: number }[] = [{ mesh: single(a.box, a.modules), dy: 0 }];
  const b = new MeshBuilder();
  const [, d] = assemblySize(a);
  const back = -d / 2;
  const halfH = (box: DeviceAssembly["box"]) => (a.install === "embutida" ? embeddedBoxSize(box)[1] : assemblySize({ ...a, box })[2]) / 2;
  const z = a.install === "embutida" ? back - (a.finish ?? DEFAULT_WALL_FINISH) - embeddedBoxSize(a.box)[2] / 2 : back + 12.5;
  const color: RGB = a.install === "embutida" ? BOX_COLORS.pvcAmarelo : BOX_COLORS.pvcCinza;
  for (const e of a.extra ?? []) parts.push({ mesh: single(e.box, e.modules), dy: e.height - heightMm });
  // Eletroduto entre caixas vizinhas na prumada; o de cada caixa adicional é o do lado da principal.
  const boxes = [{ box: a.box, dy: 0, conduit: true }, ...(a.extra ?? []).map((e) => ({ box: e.box, dy: e.height - heightMm, conduit: e.conduit !== false }))].sort((p, q) => p.dy - q.dy);
  for (let i = 1; i < boxes.length; i++) {
    const lo = boxes[i - 1];
    const hi = boxes[i];
    const far = hi.dy > 0 ? hi : lo;
    if (!far.conduit) continue;
    const y0 = lo.dy + halfH(lo.box);
    const y1 = hi.dy - halfH(hi.box);
    if (y1 - y0 > 1) b.prism([0, (y0 + y1) / 2, z], 1, 12.5, y1 - y0, color, 16);
  }
  parts.push({ mesh: b.build(), dy: 0 });
  const nv = parts.reduce((n, p) => n + p.mesh.positions.length, 0);
  const ni = parts.reduce((n, p) => n + p.mesh.indices.length, 0);
  const positions = new Float32Array(nv);
  const indices = new Uint32Array(ni);
  const triColors = new Uint8Array(ni);
  let ov = 0;
  let oi = 0;
  for (const { mesh, dy } of parts) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      positions[ov + i] = mesh.positions[i];
      positions[ov + i + 1] = mesh.positions[i + 1] + dy;
      positions[ov + i + 2] = mesh.positions[i + 2];
    }
    for (let i = 0; i < mesh.indices.length; i++) indices[oi + i] = mesh.indices[i] + ov / 3;
    if (mesh.triColors) triColors.set(mesh.triColors, oi);
    ov += mesh.positions.length;
    oi += mesh.indices.length;
  }
  return { positions, indices, triColors };
}

export const cachedAssemblyMesh = (a: DeviceAssembly, heightMm = 0) =>
  cached(
    `asm|${a.install}|${a.box}|${a.modules.join(",")}|${a.finish ?? DEFAULT_WALL_FINISH}|${a.weatherproof ? "ip" : ""}${(a.extra ?? []).map((e) => `|+${e.box}:${e.modules.join(",")}@${e.height - heightMm}${e.conduit === false ? ":-" : ""}`).join("")}`,
    () => (a.extra?.length ? stackedAssemblyMesh(a, heightMm) : assemblyMesh(a)),
  );
export const cachedIndustrialMesh = (pins: 3 | 4 | 5, amp: number) => cached(`ind|${pins}|${industrialCurrent(amp)}`, () => industrialMesh(pins, amp));

export type { V3 };
