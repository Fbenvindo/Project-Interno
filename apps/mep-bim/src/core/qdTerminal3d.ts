// Modelo 3D do quadro terminal a partir de qdLayout. Coordenadas em mm, centradas: x ao longo da
// parede, y para cima, z para fora da parede (fundo em -D/2, frente em +D/2). Embutido: só o
// espelho e a porta aparecem para fora da parede.
import { MeshBuilder } from "./boxModels";
import type { ComponentMesh } from "./library";
import { MOD_DIN, QP, qdLayout, qdSaliencia, type Item } from "./qdTerminal";

type V = [number, number, number];
type RGB = [number, number, number];
type Params = Record<string, string | number | undefined>;

const hx = (h: string): RGB =>
  [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16)) as RGB;
const sh = (c: RGB, f: number) =>
  c.map((v) => Math.min(255, Math.round(v * f))) as RGB;
const COR = {
  interior: hx("#7b8086"),
  trilho: hx("#b8bcc0"),
  geral: hx("#3c3f44"),
  dps: hx("#8d9298"),
  dpsJanela: hx("#2e8b57"),
  dr: hx("#ffffff"),
  teste: hx("#2b6cb0"),
  circuito: hx("#fafafa"),
  alavanca: hx("#1d1f22"),
  etiqueta: hx("#e7e2c6"),
  fume: hx("#5a5f66"),
  fechadura: hx("#2b2e33"),
  terra: hx("#3f8f3f"),
  neutro: hx("#2f6fb3"),
};
const COR_ITEM: Record<Item["tipo"], RGB> = {
  geral: COR.geral,
  dps: COR.dps,
  dr: COR.dr,
  circuito: COR.circuito,
  reserva: COR.circuito,
};

function box(m: MeshBuilder, a: V, b: V, c: RGB) {
  m.box(
    [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
    c,
  );
}

export function qdMesh(params: Params): ComponentMesh {
  const l = qdLayout(params);
  const t = l.tamanho;
  const metal = l.linha.construcao === "Metálico";
  const embutir = l.instalacao === "Embutir";
  const D = embutir ? qdSaliencia(t) : t.d;
  const [W, H] = [t.w, t.h];
  const corpo = hx(l.linha.cor);
  const portaCor = hx(l.linha.porta);
  const abertas = String(params[QP.portas] ?? "") === "Abertas";
  const m = new MeshBuilder();
  const z0 = -D / 2;
  const zf = D / 2;
  // Moldura: no embutido, espelho de 15 mm de aba; no sobrepor, a caixa inteira.
  const aba = embutir ? 15 : metal ? 12 : 10;
  const frente = zf - 4; // face do espelho interno
  box(m, [-W / 2, -H / 2, z0], [W / 2, H / 2, z0 + 2], sh(corpo, 0.85));
  if (embutir && t.caixa) {
    // Caixa embutida na alvenaria, atrás do espelho: fundo e quatro paredes.
    const [bw, bh, zb] = [(W - 20) / 2, (H - 20) / 2, z0 - t.caixa];
    const c = sh(corpo, 0.7);
    const e = metal ? 1.5 : 3;
    box(m, [-bw, -bh, zb], [bw, bh, zb + e], c);
    box(m, [-bw, -bh, zb], [-bw + e, bh, z0], c);
    box(m, [bw - e, -bh, zb], [bw, bh, z0], c);
    box(m, [-bw, bh - e, zb], [bw, bh, z0], c);
    box(m, [-bw, -bh, zb], [bw, -bh + e, z0], c);
  }
  box(m, [-W / 2, -H / 2, z0], [-W / 2 + aba, H / 2, zf - 3], corpo);
  box(m, [W / 2 - aba, -H / 2, z0], [W / 2, H / 2, zf - 3], corpo);
  box(m, [-W / 2, H / 2 - aba, z0], [W / 2, H / 2, zf - 3], corpo);
  box(m, [-W / 2, -H / 2, z0], [W / 2, -H / 2 + aba, zf - 3], corpo);

  const xi = -W / 2 + aba;
  const wi = W - 2 * aba;
  const yi = -H / 2 + aba;
  const hi = H - 2 * aba;
  const fileiras = l.fileiras.length;
  const passo = hi / fileiras;
  if (abertas) {
    // Interior, trilhos, dispositivos e espelho interno com janelas.
    box(m, [xi, yi, z0 + 2], [xi + wi, yi + hi, z0 + 4], COR.interior);
    const largura = t.porFileira * MOD_DIN;
    const x0 = -largura / 2;
    const zDisp = Math.max(z0 + 6, frente - 28);
    l.fileiras.forEach((fila, i) => {
      const yc = yi + hi - passo * (i + 0.5);
      box(
        m,
        [x0 - 6, yc - 17.5, z0 + 4],
        [x0 + largura + 6, yc + 17.5, z0 + 7.5],
        COR.trilho,
      );
      let x = x0;
      for (const it of fila) {
        const w = it.polos * MOD_DIN - 0.6;
        const c = COR_ITEM[it.tipo];
        if (it.tipo !== "reserva") {
          box(
            m,
            [x + 0.3, yc - 42, zDisp],
            [x + 0.3 + w, yc + 42, frente - 2],
            sh(c, 0.94),
          );
          box(
            m,
            [x + 0.3, yc - 22, frente - 2],
            [x + 0.3 + w, yc + 22, frente + 6],
            c,
          );
          // Alavanca de cada polo e detalhes.
          for (let q = 0; q < it.polos; q++) {
            const xc = x + MOD_DIN * (q + 0.5);
            box(
              m,
              [xc - 3, yc - 2, frente + 6],
              [xc + 3, yc + 9, frente + 14],
              COR.alavanca,
            );
          }
          if (it.tipo === "dps")
            box(
              m,
              [x + 3, yc - 18, frente + 6],
              [x + w - 2.4, yc - 10, frente + 7],
              COR.dpsJanela,
            );
          if (it.tipo === "dr")
            box(
              m,
              [x + w - 12, yc - 18, frente + 6],
              [x + w - 4, yc - 11, frente + 9],
              COR.teste,
            );
        }
        x += it.polos * MOD_DIN;
      }
      // Espelho interno: faixas acima e abaixo da janela de 45 mm (obturadores na reserva).
      const yTop = yi + hi - passo * i;
      const yBot = yTop - passo;
      box(
        m,
        [xi, yc + 22.5, frente - 1],
        [xi + wi, yTop, frente],
        sh(corpo, 0.97),
      );
      box(
        m,
        [xi, yBot, frente - 1],
        [xi + wi, yc - 22.5, frente],
        sh(corpo, 0.97),
      );
      box(
        m,
        [xi, yc - 22.5, frente - 1],
        [x0, yc + 22.5, frente],
        sh(corpo, 0.97),
      );
      box(
        m,
        [x, yc - 22.5, frente - 1],
        [xi + wi, yc + 22.5, frente],
        sh(corpo, 0.97),
      );
      // Etiquetas dos circuitos.
      box(
        m,
        [x0, yc + 25, frente],
        [x0 + largura, yc + 33, frente + 0.6],
        COR.etiqueta,
      );
    });
    // Barras de neutro e terra (sob o espelho, na base).
    if (fileiras >= 1) {
      box(
        m,
        [xi + 10, yi + 4, frente + 0.2],
        [xi + 10 + Math.min(120, wi / 3), yi + 9, frente + 1],
        COR.neutro,
      );
      box(
        m,
        [xi + wi - 10 - Math.min(120, wi / 3), yi + 4, frente + 0.2],
        [xi + wi - 10, yi + 9, frente + 1],
        COR.terra,
      );
    }
    // Porta aberta a 90° na dobradiça esquerda (placa perpendicular à parede).
    const L = W - 4;
    box(m, [-W / 2 - 3, -H / 2 + 3, zf], [-W / 2, H / 2 - 3, zf + L], portaCor);
    box(
      m,
      [-W / 2 - 3.6, -14, zf + L - 20],
      [-W / 2 - 3, 14, zf + L - 12],
      sh(portaCor, 0.7),
    );
  } else {
    // Porta fechada (inteira), fechadura e janela fumê nos termoplásticos.
    box(m, [xi - 2, yi - 2, frente], [xi + wi + 2, yi + hi + 2, zf], portaCor);
    if (metal) {
      box(
        m,
        [W / 2 - aba - 30, -10, zf],
        [W / 2 - aba - 14, 10, zf + 8],
        COR.fechadura,
      );
      box(
        m,
        [-40, H / 2 - aba - 50, zf],
        [40, H / 2 - aba - 30, zf + 0.6],
        COR.etiqueta,
      );
    } else {
      const ww = Math.min(wi - 30, t.porFileira * MOD_DIN);
      for (let i = 0; i < fileiras; i++) {
        const yc = yi + hi - passo * (i + 0.5);
        box(
          m,
          [-ww / 2, yc - 16, zf],
          [ww / 2, yc + 16, zf + 0.6],
          sh(portaCor, 0.9),
        );
      }
      box(
        m,
        [W / 2 - aba - 14, -14, zf],
        [W / 2 - aba - 6, 14, zf + 4],
        sh(portaCor, 0.7),
      );
    }
  }
  return m.build();
}

const cache = new Map<string, ComponentMesh>();
const KEYS = ["Sistema", ...Object.values(QP)];

/** Mesma malha para quadros iguais (o visualizador guarda a malha pela referência). */
export function cachedQdMesh(params: Params): ComponentMesh {
  const key = KEYS.map((k) => String(params[k] ?? "")).join("|");
  let r = cache.get(key);
  if (!r) {
    r = qdMesh(params);
    if (cache.size > 200) cache.clear();
    cache.set(key, r);
  }
  return r;
}
