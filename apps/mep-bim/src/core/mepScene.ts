// Peças das instalações como aparecem no 3D: pontos (com o modelo próprio de cada família),
// trechos (eletrodutos com curvas e luvas, eletrocalhas, barramentos, linhas frigoríficas,
// tubulações) e caixas de passagem. O 3D monta a cena com estas peças e a planta "real" projeta
// exatamente as mesmas malhas vistas de cima, em vez de redesenhar a geometria em 2D.
import { ductModels } from "./duct3d";
import { isDuctRun } from "./dutos";
import { defaultAssemblyOf, genericMesh } from "./genericModels";
import { cachedBoxMesh, ceilingBoxMesh } from "./boxModels";
import { buswayModels, isBuswayRun } from "./busway3d";
import { conduitPieces, hasConduitModel, RUN_MATERIAL_COLOR } from "./conduit3d";
import { ceilingBoxKind, DEFAULT_INSTALL_SETTINGS, realRuns, type InstallSettings, type PullBox } from "./conduits";
import { cachedAssemblyMesh, cachedIndustrialMesh, industrialPins } from "./deviceModels";
import { supportsAssembly } from "./devices";
import { DISCIPLINE_BY_ID } from "./disciplines";
import { frigoModels } from "./frigo3d";
import { isFrigoRun } from "./frigoCatalog";
import { cachedHidrMesh } from "./hidr/catalogo";
import { cachedHvacMesh } from "./hvac3d";
import { COMPONENT_BY_ID, type ComponentMesh, type Shape } from "./library";
import { cachedCofreMesh, cachedMecMesh, COFRE_ID, mecModelOf } from "./mec";
import { sizeMeters } from "./placement";
import { pointSize, type PlacedPoint } from "./points";
import { QD_ID } from "./qdTerminal";
import { cachedQdMesh } from "./qdTerminal3d";
import { QGBT_ID } from "./qgbt";
import { cachedQgbtMesh } from "./qgbt3d";
import { fittingElementId, runFittings, runSegments, RUN_TYPE_BY_ID, segmentBasis, segmentElementId, type Profile, type Run } from "./runs";
import { isTrayRun, trayModels } from "./tray3d";
import type { Vec3 } from "./types";

/** Geometria de um objeto criado no app (ou de sua pré-visualização). Medidas em metros. */
export type Visual =
  /** Componente locado: caixa ou cilindro girado em torno do eixo vertical. */
  | { kind?: "solido"; shape: Shape; size: Vec3; position: Vec3; rotation: number; mesh?: ComponentMesh }
  /** Segmento de trecho entre dois pontos do eixo. */
  | { kind: "segmento"; profile: Profile; width: number; height: number; start: Vec3; end: Vec3 }
  /** Nó do trecho (curva, tê ou vértice em desenho). */
  | { kind: "no"; profile: Profile; width: number; height: number; position: Vec3 };

/** `ifcColor`: cor do material real, usada no modo de cor original (ex.: eletroduto amarelo, aço galvanizado). */
export type PointVisual = Visual & { id: number; color: string; ifcColor?: string };

/** Pontos locados como no 3D. */
export function pointVisuals(points: PlacedPoint[], runs: Run[]): PointVisual[] {
  return points.map((p) => {
    const def = COMPONENT_BY_ID[p.componentId];
    // Caixa do teto: octogonal (cilindro) na laje; 4×4 ou condulete, quadrada.
    const ceil = ceilingBoxKind(p, runs);
    const shape = ceil ? (ceil === "octogonal" ? "cilindro" : "caixa") : def.shape;
    // Modelo 3D próprio: placa/condulete com os módulos, caixa do ponto de força, tomada industrial.
    const own =
      def.mesh ??
      (ceil ? ceilingBoxMesh(ceil) : def.id === "caixa-octogonal-laje" ? ceilingBoxMesh("octogonal") : undefined) ??
      (p.assembly && supportsAssembly(def)
        ? cachedAssemblyMesh(p.assembly, p.height)
        : def.id === "tomada-industrial"
          ? cachedIndustrialMesh(industrialPins(p.params["Polos"] ?? "2P+T"), Number(p.params["Corrente"]) || 32)
          : mecModelOf(def.id)
            ? cachedMecMesh(mecModelOf(def.id)!, p.params)
            : def.id === COFRE_ID
              ? cachedCofreMesh()
              : def.id === QGBT_ID
                ? cachedQgbtMesh(p.params)
                : def.id === QD_ID
                  ? cachedQdMesh(p.params)
                  : (cachedHvacMesh(def.id, p.params) ??
                    cachedHidrMesh(def.id, p.params) ??
                    // Peças genéricas: o modelo real no tamanho do ponto; tomadas sem montagem, a 4×2 padrão.
                    genericMesh(def, pointSize(p, def)) ??
                    (defaultAssemblyOf(def) ? cachedAssemblyMesh(defaultAssemblyOf(def)!) : undefined)));
    return { id: p.id, shape, size: sizeMeters({ ...def, size: pointSize(p, def) }), position: p.position, rotation: p.rotation, color: DISCIPLINE_BY_ID[def.discipline].color, mesh: own };
  });
}

/** Trechos (segmentos, curvas, conexões) e caixas de passagem como no 3D. */
export function runVisuals(runs: Run[], points: PlacedPoint[], boxes: PullBox[], S: InstallSettings = DEFAULT_INSTALL_SETTINGS): PointVisual[] {
  // Dois eletrodutos pelo mesmo lado da caixa: lado a lado (sem colidir).
  const shown = realRuns(runs, boxes, points);
  // Eletrocalhas e perfilados: chapa, furação, emendas, curvas e tês; eletrodutos terminam na parede delas.
  const trays = trayModels(shown, S);
  // Barramento blindado: invólucro, junções, janelas plug-in, suportes, cotovelos e tês.
  const busways = buswayModels(shown);
  // Linha frigorífica: par de cobre isolado, curvas e juntas refnet.
  const frigos = frigoModels(shown);
  // Dutos de ar: seção varrida com curvas do fabricante, reduções, boca de lobo e juntas.
  const ducts = ductModels(shown);
  const visuals = shown.flatMap((r0) => {
    const r = trays.conduits.get(r0.id) ?? r0;
    const t = RUN_TYPE_BY_ID[r.typeId];
    const color = DISCIPLINE_BY_ID[t.discipline].color;
    const w = r.size.width / 1000;
    const h = r.size.height / 1000;
    const piece = (pc: { kind: string; index: number; position: Vec3; mesh: ComponentMesh }): PointVisual => ({
      id: pc.kind === "reta" ? segmentElementId(r.id, pc.index) : fittingElementId(r.id, pc.index),
      shape: "caixa",
      size: [w, h, w],
      position: pc.position,
      rotation: 0,
      color,
      mesh: pc.mesh,
    });
    const extra = (trays.pieces.get(r.id) ?? []).map(piece);
    if (isTrayRun(r)) return extra;
    if (isBuswayRun(r)) return (busways.pieces.get(r.id) ?? []).map(piece);
    if (isFrigoRun(r)) return (frigos.pieces.get(r.id) ?? []).map(piece);
    if (isDuctRun(r)) return (ducts.pieces.get(r.id) ?? []).map(piece);
    // Eletrodutos: modelo próprio (curvas com raio, luvas, corrugado), no lugar de cilindros e esferas.
    if (hasConduitModel(r)) return [...conduitPieces(r).map(piece), ...extra];
    return [
      ...extra,
      ...runSegments(r).map(
        (sg): PointVisual => ({
          id: segmentElementId(r.id, sg.index),
          kind: "segmento" as const,
          profile: t.profile,
          width: w,
          height: h,
          start: sg.start,
          end: sg.end,
          color,
          ifcColor: RUN_MATERIAL_COLOR[r.typeId],
        }),
      ),
    ];
  });
  const byRun = new Map(shown.map((r) => [r.id, r]));
  const fittings = runFittings(shown).flatMap((f): PointVisual[] => {
    if (trays.handled.has(`${f.runId}:${f.index}`) || busways.handled.has(`${f.runId}:${f.index}`) || frigos.handled.has(`${f.runId}:${f.index}`) || ducts.handled.has(`${f.runId}:${f.index}`)) return [];
    if (f.kind === "curva" && hasConduitModel(byRun.get(f.runId)!)) return [];
    const t = RUN_TYPE_BY_ID[f.typeId];
    return [
      {
        id: fittingElementId(f.runId, f.index),
        kind: "no" as const,
        profile: t.profile,
        width: f.size.width / 1000,
        height: f.size.height / 1000,
        position: f.position,
        color: DISCIPLINE_BY_ID[t.discipline].color,
        ifcColor: RUN_MATERIAL_COLOR[f.typeId],
      },
    ];
  });
  // Caixas de passagem dos eletrodutos, alinhadas ao eletroduto principal (modelo 3D de cada tipo).
  const boxVisuals = boxes.map((b): PointVisual => {
    const r = Math.max(0, ...runs.filter((x) => b.runIds.includes(x.id)).map((x) => x.size.width / 2));
    const cover = (b.install.mode === "canaleta" ? S.canaleta.profundidade : b.install.external ? S.piso.externa : S.piso.profundidade) + r;
    return {
      id: boxVisualId(b),
      shape: "caixa" as const,
      size: [b.spec.dims[0] / 1000, b.spec.dims[1] / 1000, b.spec.dims[2] / 1000] as Vec3,
      position: b.position,
      rotation: Math.atan2(-b.dir[2], b.dir[0]),
      color: "#B45309",
      mesh: cachedBoxMesh(b.spec, b.install.mode, cover),
    };
  });
  return [...visuals, ...fittings, ...boxVisuals];
}

export const boxVisualId = (b: Pick<PullBox, "index">) => -(900_000 + b.index);

// ---- Malha de cada peça na cena (m), sem three.js --------------------------------------------

export interface SceneMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const MESH_CACHE = new WeakMap<ComponentMesh, { positions: Float32Array; indices: Uint32Array }>();

/** Malha da peça em coordenadas da cena (metros), com a mesma montagem do visualizador 3D. */
export function visualMesh(v: Visual): SceneMesh {
  if (v.kind === "segmento") {
    const d: Vec3 = [v.end[0] - v.start[0], v.end[1] - v.start[1], v.end[2] - v.start[2]];
    const L = Math.max(Math.hypot(d[0], d[1], d[2]), 1e-4);
    const u: Vec3 = [d[0] / L, d[1] / L, d[2] / L];
    const { x, z } = segmentBasis(d);
    return v.profile === "circular" ? prism(v.start, x, u, z, L, v.width / 2, v.width / 2, 16) : prism(v.start, x, u, z, L, v.width / 2, v.height / 2, 4);
  }
  if (v.kind === "no") {
    if (v.profile === "circular") return sphere(v.position, v.width * 0.6);
    return box(v.position, [1, 0, 0], [0, 1, 0], [0, 0, 1], [v.width * 0.525, v.height * 0.525, v.width * 0.525]);
  }
  const c = Math.cos(v.rotation);
  const s = Math.sin(v.rotation);
  // Rotação em torno de Y como no three.js: x' = x·cos + z·sin, z' = −x·sin + z·cos.
  const X: Vec3 = [c, 0, -s];
  const Z: Vec3 = [s, 0, c];
  if (v.mesh) {
    let local = MESH_CACHE.get(v.mesh);
    if (!local) {
      const p = v.mesh.positions;
      const q = new Float32Array(p.length);
      for (let i = 0; i < p.length; i++) q[i] = p[i] / 1000;
      local = { positions: q, indices: v.mesh.indices };
      MESH_CACHE.set(v.mesh, local);
    }
    const p = local.positions;
    const out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      const [lx, ly, lz] = [p[i], p[i + 1], p[i + 2]];
      out[i] = v.position[0] + lx * X[0] + lz * Z[0];
      out[i + 1] = v.position[1] + ly;
      out[i + 2] = v.position[2] + lx * X[2] + lz * Z[2];
    }
    return { positions: out, indices: local.indices };
  }
  const [w, d, h] = v.size;
  if (v.shape === "cilindro") {
    const base: Vec3 = [v.position[0], v.position[1] - h / 2, v.position[2]];
    return prism(base, X, [0, 1, 0], Z, h, w / 2, w / 2, 24);
  }
  return box(v.position, X, [0, 1, 0], Z, [w / 2, h / 2, d / 2]);
}

/** Prisma (cilindro com `n` lados, ou caixa com n = 4) de `a` ao longo de `u`, seção nos eixos x e z. */
function prism(a: Vec3, x: Vec3, u: Vec3, z: Vec3, L: number, rx: number, rz: number, n: number): SceneMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const ring = (t: number) => {
    for (let i = 0; i < n; i++) {
      const ang = ((i + (n === 4 ? 0.5 : 0)) / n) * Math.PI * 2;
      const k = n === 4 ? Math.SQRT2 : 1;
      const cx = Math.cos(ang) * rx * k;
      const cz = Math.sin(ang) * rz * k;
      pos.push(a[0] + u[0] * t + x[0] * cx + z[0] * cz, a[1] + u[1] * t + x[1] * cx + z[1] * cz, a[2] + u[2] * t + x[2] * cx + z[2] * cz);
    }
  };
  ring(0);
  ring(L);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, n + j, i, n + j, n + i);
  }
  // Tampas.
  for (let i = 1; i + 1 < n; i++) idx.push(0, i + 1, i, n, n + i, n + i + 1);
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

function box(c: Vec3, X: Vec3, Y: Vec3, Z: Vec3, h: Vec3): SceneMesh {
  const pos: number[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const k = [sx * h[0], sy * h[1], sz * h[2]];
        pos.push(c[0] + X[0] * k[0] + Y[0] * k[1] + Z[0] * k[2], c[1] + X[1] * k[0] + Y[1] * k[1] + Z[1] * k[2], c[2] + X[2] * k[0] + Y[2] * k[1] + Z[2] * k[2]);
      }
  // Vértice i = (sx, sy, sz) → 4·(sx>0) + 2·(sy>0) + (sz>0).
  const q = (a: number, b: number, c2: number, d: number) => [a, b, c2, a, c2, d];
  const idx = [...q(0, 1, 3, 2), ...q(4, 6, 7, 5), ...q(0, 4, 5, 1), ...q(2, 3, 7, 6), ...q(0, 2, 6, 4), ...q(1, 5, 7, 3)];
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

function sphere(c: Vec3, r: number, nu = 16, nv = 8): SceneMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    const th = (j / nv) * Math.PI;
    for (let i = 0; i < nu; i++) {
      const ph = (i / nu) * Math.PI * 2;
      pos.push(c[0] + r * Math.sin(th) * Math.cos(ph), c[1] + r * Math.cos(th), c[2] + r * Math.sin(th) * Math.sin(ph));
    }
  }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * nu + i;
      const b = j * nu + ((i + 1) % nu);
      idx.push(a, b, b + nu, a, b + nu, a + nu);
    }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
