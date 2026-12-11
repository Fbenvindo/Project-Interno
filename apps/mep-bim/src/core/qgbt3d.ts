// Modelo 3D do quadro geral (QGBT) a partir do arranjo de colunas de qgbtLayout. Coordenadas em
// mm: x ao longo da frente (centrado), y para cima (base em -QGBT_H/2), z para fora da parede
// (frente em +D/2).
import { MeshBuilder } from "./boxModels";
import type { ComponentMesh } from "./library";
import {
  compartimentada,
  MODULO,
  modulos,
  PARAM,
  QGBT_H,
  qgbtLayout,
  type Coluna,
  type Polos,
  type QgbtSistema,
  type Saida,
} from "./qgbt";

type V = [number, number, number];
type RGB = [number, number, number];
type Params = Record<string, string | number | undefined>;

// ---- Malha ------------------------------------------------------------------------------------

const hx = (h: string): RGB =>
  [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16)) as RGB;
const sh = (c: RGB, f: number) =>
  c.map((v) => Math.min(255, Math.round(v * f))) as RGB;
const COR = {
  base: hx("#3a3d42"),
  escuro: hx("#2b2e33"),
  estimada: hx("#f2b872"),
  reserva: hx("#f4f4f2"),
  manopla: hx("#1d1f22"),
  vermelho: hx("#c0392b"),
  verde: hx("#2e8b57"),
  aberto: hx("#2f3338"),
  lcd: hx("#5fb0d8"),
  veneziana: hx("#55595e"),
  etiqueta: hx("#ffffff"),
  cinza: hx("#a3a6a8"),
  canaleta: hx("#8a8f95"),
};

class Desenho {
  m = new MeshBuilder();
  constructor(private o: V) {}
  box(a: V, b: V, c: RGB) {
    const o = this.o;
    const lo: V = [
      Math.min(a[0], b[0]) + o[0],
      Math.min(a[1], b[1]) + o[1],
      Math.min(a[2], b[2]) + o[2],
    ];
    const hi: V = [
      Math.max(a[0], b[0]) + o[0],
      Math.max(a[1], b[1]) + o[1],
      Math.max(a[2], b[2]) + o[2],
    ];
    this.m.box(lo, hi, c);
  }
}

interface Ctx {
  d: Desenho;
  sis: QgbtSistema;
  forma: string;
  polos: Polos;
  D: number;
  body: RGB;
  abertas: boolean;
}

function estrutura(c: Ctx, x0: number, w: number) {
  const { d, sis, D, body } = c;
  d.box([x0 + 15, 0, 15], [x0 + w - 15, sis.base, D - 15], COR.base);
  d.box([x0, sis.base, 0], [x0 + w, sis.base + sis.H, D - 2], sh(body, 0.97));
  d.box(
    [x0 - 2, sis.base + sis.H, -2],
    [x0 + w + 2, sis.base + sis.H + 12, D + 2],
    sh(body, 0.9),
  );
  d.box(
    [x0 - 1.5, sis.base, D - 2],
    [x0 + 1.5, sis.base + sis.H, D + 1],
    sh(body, 0.7),
  );
}

function porta(
  c: Ctx,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  cor: RGB,
  o: { manopla?: "rotativa" | "alavanca"; veneziana?: boolean } = {},
) {
  const { d } = c;
  const z = c.D;
  d.box([x0 + 3, y0 + 2, z], [x1 - 3, y1 - 2, z + 4], cor);
  d.box([x0, y0, z - 1], [x1, y0 + 2, z + 1], COR.escuro);
  if (o.manopla === "rotativa") {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    d.box([cx - 22, cy - 22, z + 4], [cx + 22, cy + 22, z + 10], COR.manopla);
    d.box([cx - 6, cy - 30, z + 10], [cx + 6, cy + 30, z + 22], COR.vermelho);
    d.box([x0 + 15, y1 - 22, z + 4], [x0 + 75, y1 - 10, z + 5], COR.etiqueta);
  } else if (o.manopla === "alavanca") {
    d.box(
      [x1 - 40, (y0 + y1) / 2 - 60, z + 4],
      [x1 - 25, (y0 + y1) / 2 + 60, z + 18],
      COR.manopla,
    );
  }
  if (o.veneziana)
    for (const yy of [y0 + 60, y1 - 160])
      if (yy > y0 && yy + 90 < y1)
        for (let k = 0; k < 5; k++)
          d.box(
            [x0 + 40, yy + k * 18, z + 4],
            [x1 - 40, yy + k * 18 + 8, z + 6],
            COR.veneziana,
          );
}

function colunaAberto(c: Ctx, x0: number, col: Coluna) {
  const { d, sis } = c;
  const w = col.largura;
  const a = col.aberto!.a;
  estrutura(c, x0, w);
  const z = c.D;
  const y0 = sis.base;
  const top = sis.base + sis.H;
  porta(
    c,
    x0,
    x0 + w,
    y0 + 5,
    top - 5,
    col.aberto!.estado === "estimada" ? COR.estimada : c.body,
    { manopla: "alavanca", veneziana: true },
  );
  const bw = Math.min(w - 120, a <= 2000 ? 300 : a <= 3200 ? 420 : 520);
  const bh = 360;
  const cx = x0 + w / 2;
  const cy = y0 + 900;
  d.box(
    [cx - bw / 2 - 12, cy - bh / 2 - 12, z + 4],
    [cx + bw / 2 + 12, cy + bh / 2 + 12, z + 6],
    COR.escuro,
  );
  d.box(
    [cx - bw / 2, cy - bh / 2, z + 6],
    [cx + bw / 2, cy + bh / 2, z + 40],
    COR.aberto,
  );
  d.box([cx - 70, cy + 40, z + 40], [cx + 10, cy + 110, z + 42], COR.lcd);
  d.box([cx + 40, cy + 60, z + 40], [cx + 70, cy + 90, z + 46], COR.verde);
  d.box([cx + 40, cy + 20, z + 40], [cx + 70, cy + 50, z + 46], COR.vermelho);
  d.box(
    [cx - 110, cy - 130, z + 40],
    [cx + 110, cy - 40, z + 44],
    hx("#4a4f55"),
  );
  if (col.aberto!.funcao !== "saida") {
    d.box(
      [cx - 50, top - 520, z + 4],
      [cx + 50, top - 420, z + 12],
      COR.escuro,
    );
    d.box([cx - 38, top - 505, z + 12], [cx + 38, top - 450, z + 13], COR.lcd);
  }
}

function colunaSaidas(c: Ctx, x0: number, col: Coluna) {
  const { d, sis, polos } = c;
  const cs = sis.colunaSaidas(c.forma);
  const w = col.largura;
  estrutura(c, x0, w);
  const z = c.D;
  const top = sis.base + sis.H - sis.faixaTopo;
  const yBot = top - sis.modulos * MODULO;
  const bar = cs.barramento ?? 0;
  const ex0 = x0 + bar;
  const ex1 = ex0 + cs.equip;
  porta(c, x0, x0 + w, top, sis.base + sis.H - 5, sh(c.body, 0.95));
  porta(c, x0, x0 + w, sis.base + 5, yBot, sh(c.body, 0.95));
  if (bar)
    porta(c, x0, ex0, yBot, top, sh(c.body, 0.92), { manopla: "alavanca" });
  let y = top;
  const saidas = col.saidas ?? [];
  const cor = (s: Saida) =>
    s.estado === "reserva"
      ? COR.reserva
      : s.estado === "estimada"
        ? COR.estimada
        : c.body;
  if (compartimentada(c.forma)) {
    for (const s of saidas) {
      const h = modulos(s.a, polos) * MODULO;
      porta(c, ex0, ex1, y - h, y, cor(s), {
        manopla: s.estado === "reserva" ? undefined : "rotativa",
      });
      y -= h;
    }
    if (y > yBot + 1) porta(c, ex0, ex1, yBot, y, sh(c.body, 0.93));
    if (!cs.cabosEmColuna && cs.cabos)
      porta(c, ex1, x0 + w, yBot, top, sh(c.body, 0.9), {
        manopla: "alavanca",
        veneziana: true,
      });
    return;
  }
  if (!c.abertas) {
    porta(c, ex0, x0 + w, yBot, top, c.body, {
      manopla: "alavanca",
      veneziana: true,
    });
    return;
  }
  // Formas 1 e 2 com a porta aberta: espelho com as alavancas dos disjuntores e canaleta ao lado.
  d.box([ex0 + 3, yBot, z], [ex1 - 3, top, z + 3], sh(c.body, 1.03));
  for (const s of saidas) {
    const h = modulos(s.a, polos) * MODULO;
    const bw = s.a <= 250 ? 140 : 185;
    const bh = s.a <= 160 ? 130 : s.a <= 250 ? 160 : 230;
    const cx = (ex0 + ex1) / 2;
    const cy = y - h / 2;
    if (s.estado !== "reserva") {
      d.box(
        [cx - bw / 2, cy - bh / 2, z + 3],
        [cx + bw / 2, cy + bh / 2, z + 25],
        s.estado === "estimada" ? sh(COR.estimada, 0.8) : hx("#3b3f44"),
      );
      d.box(
        [cx - 12, cy - 25, z + 25],
        [cx + 12, cy + 25, z + 40],
        hx("#e8e8e8"),
      );
    } else
      d.box(
        [cx - bw / 2, cy - bh / 2, z + 3],
        [cx + bw / 2, cy + bh / 2, z + 5],
        COR.reserva,
      );
    d.box([ex0 + 10, y - 3, z + 3], [ex1 - 10, y - 1, z + 5], COR.cinza);
    y -= h;
  }
  if (x0 + w - ex1 > 40) {
    d.box([ex1 + 15, yBot, z], [x0 + w - 15, top, z + 30], COR.canaleta);
    for (let yy = yBot + 40; yy < top; yy += 80)
      d.box([ex1 + 15, yy, z + 30], [x0 + w - 15, yy + 4, z + 32], COR.escuro);
  }
  d.box(
    [x0 + w - 2, sis.base + 5, z],
    [x0 + w + 2, sis.base + sis.H - 5, z + w * 0.85],
    sh(c.body, 0.93),
  );
}

function colunaCabos(c: Ctx, x0: number, col: Coluna) {
  estrutura(c, x0, col.largura);
  porta(
    c,
    x0,
    x0 + col.largura,
    c.sis.base + 5,
    c.sis.base + c.sis.H - 5,
    sh(c.body, 0.92),
    { manopla: "alavanca", veneziana: true },
  );
}

export function qgbtMesh(params: Params): ComponentMesh {
  const l = qgbtLayout(params);
  const W = Math.max(400, l.largura);
  const d = new Desenho([-W / 2, -QGBT_H / 2, -l.profundidade / 2]);
  const c: Ctx = {
    d,
    sis: l.sistema,
    forma: l.forma,
    polos: l.polos,
    D: l.profundidade,
    body: hx(l.sistema.cor),
    abertas: String(params[PARAM.portas] ?? "") === "Abertas",
  };
  let x = 0;
  for (const col of l.colunas) {
    if (col.tipo === "aberto") colunaAberto(c, x, col);
    else if (col.tipo === "saidas") colunaSaidas(c, x, col);
    else colunaCabos(c, x, col);
    x += col.largura;
  }
  if (!l.colunas.length) estrutura(c, 0, W);
  return d.m.build();
}

const cache = new Map<string, ComponentMesh>();
const KEYS = Object.values(PARAM);

/** Mesma malha para quadros iguais (o visualizador guarda a malha pela referência). */
export function cachedQgbtMesh(params: Params): ComponentMesh {
  const key = KEYS.map((k) => String(params[k] ?? "")).join("|");
  let m = cache.get(key);
  if (!m) {
    m = qgbtMesh(params);
    if (cache.size > 200) cache.clear();
    cache.set(key, m);
  }
  return m;
}
