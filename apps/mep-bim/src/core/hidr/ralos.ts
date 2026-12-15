// Caixas sifonadas, caixa seca, ralos e ralos lineares (linha Tigre): grelha no piso acabado
// (y = 0), corpo abaixo, entradas DN 40 radiais e saída lateral no fundo.
import { add, mul, tube, type C, type MB, type V } from "./geo";
export const PV: C = [242, 242, 240],
  PV2: C = [226, 226, 224],
  INX: C = [206, 210, 216],
  CRM: C = [222, 226, 232],
  CINZA: C = [120, 124, 130],
  SLOT: C = [60, 62, 66],
  LAJE: C = [190, 186, 180],
  CONTRA: C = [215, 208, 196],
  ESGC: C = [236, 236, 236];
/** Tubo de entrada/saída com bolsa (esgoto) em direção radial. */
function stub(m: MB, p: V, dir: V, de: number, len: number) {
  tube(m, p, add(p, mul(dir, len * 0.45)), de / 2 + 3, PV2);
  tube(m, add(p, mul(dir, len * 0.45)), add(p, mul(dir, len)), de / 2, ESGC);
}
function grelhaRedonda(m: MB, r: number, col: C, y = 0) {
  tube(m, [0, y - 4, 0], [0, y, 0], r, col, r, 40);
  for (let k = 0; k < 3; k++)
    tube(
      m,
      [0, y, 0],
      [0, y + 0.6, 0],
      r * (0.3 + k * 0.22),
      SLOT,
      r * (0.3 + k * 0.22) - 3,
      40,
      false,
    );
  for (let k = 0; k < 3; k++)
    tube(
      m,
      [0, y + 0.6, 0],
      [0, y + 1.2, 0],
      r * (0.3 + k * 0.22) - 3.5,
      col,
      r * (0.3 + k * 0.22) - 3.5,
      40,
    );
}
function grelhaQuadrada(m: MB, a: number, col: C, y = 0, slots = 7) {
  m.box([-a / 2, y - 4, -a / 2], [a / 2, y, a / 2], col);
  const s = (a * 0.8) / slots;
  for (let i = 0; i < slots; i++) {
    const x = -a * 0.4 + s * (i + 0.5);
    m.box(
      [x - s * 0.22, y, -a * 0.36],
      [x + s * 0.22, y + 0.8, a * 0.36],
      SLOT,
    );
  }
}
export interface Caixa {
  d: number;
  h: number;
  out: number;
  ins: number;
  /** Porta-grelha quadrado (senão redondo). */
  sq?: boolean;
  grelha: C;
  seca?: boolean;
  tampa?: boolean;
  gira?: boolean;
  /** Grelha redonda num porta-grelha quadrado (sq + redonda). */
  grelhaRedonda?: boolean;
  /** Grelha abre e fecha (disco central de vedação). */
  abreFecha?: boolean;
  /** Grelha ecológica (furos pequenos, menos fendas). */
  ecologica?: boolean;
  /** Corpo cônico (ralo cônico). */
  conico?: boolean;
  /** Prolongamento do corpo (mm), entre o porta-grelha e o corpo. */
  prolong?: number;
  /** Só o corpo (sem porta-grelha e sem grelha): aberto em cima. */
  semGrelha?: boolean;
}
/** Entrada lisa (bolsa soldável DN 40): tubo curto saindo da parede, boca aberta escura. */
function entrada(m: MB, p: V, dir: V, de: number, len: number) {
  const q = add(p, mul(dir, len));
  tube(m, p, q, de / 2, PV, de / 2, 28, false);
  tube(m, q, q, de / 2, PV, de / 2 - 2.5, 28, false, dir); // borda
  tube(m, add(p, mul(dir, len * 0.4)), add(p, mul(dir, len * 0.4)), de / 2 - 2.5, SLOT, 0, 28, false, dir); // fundo da bolsa
}
/** Saída com bolsa de junta elástica (anel de borracha): bolsa mais larga com o anel na boca. */
function saidaAnel(m: MB, p: V, dir: V, de: number, len: number) {
  const r = de / 2 + 3;
  const q = add(p, mul(dir, len));
  tube(m, p, add(p, mul(dir, len * 0.35)), r, PV, r, 32, false);
  tube(m, add(p, mul(dir, len * 0.35)), add(p, mul(dir, len * 0.45)), r, PV, r + 4, 32, false);
  tube(m, add(p, mul(dir, len * 0.45)), add(p, mul(dir, len * 0.8)), r + 4, PV, r + 4, 32, false);
  tube(m, add(p, mul(dir, len * 0.8)), q, r + 8, PV2, r + 8, 32, false); // virola do anel
  tube(m, q, q, r + 8, PV2, de / 2 + 1, 32, false, dir);
  tube(m, q, q, de / 2 + 1, CINZA, de / 2 - 2, 32, false, dir); // anel de borracha
  tube(m, add(p, mul(dir, len * 0.3)), add(p, mul(dir, len * 0.3)), de / 2, SLOT, 0, 32, false, dir);
}
export function caixaSifonada(m: MB, c: Caixa) {
  const r = c.d / 2,
    pg = c.d + 30;
  const aberta = !!c.semGrelha;
  // porta-grelha (anel no piso), a menos que seja só o corpo
  if (!aberta) {
    if (c.sq) m.box([-pg / 2, -30, -pg / 2], [pg / 2, -4, pg / 2], PV2);
    else tube(m, [0, -30, 0], [0, -4, 0], pg / 2, PV2, pg / 2, 40);
  }
  // Prolongamento: tubo do mesmo diâmetro entre o porta-grelha e o corpo (o corpo desce junto).
  const ext = c.prolong ?? 0;
  if (ext > 0) tube(m, [0, -30 - ext, 0], [0, -30, 0], r + 4, PV2, r + 4, 40);
  const top = -30 - ext,
    bot = top - c.h;
  if (c.conico) tube(m, [0, bot, 0], [0, top, 0], r * 0.55, PV, r, 40);
  else {
    // Corpo: parede fina aberta em cima, fundo com canto arredondado e emenda das duas metades.
    tube(m, [0, bot + 8, 0], [0, top, 0], r, PV, r, 48, false);
    tube(m, [0, bot, 0], [0, bot + 8, 0], r - 6, PV, r, 48, false);
    tube(m, [0, bot, 0], [0, bot, 0], r - 6, PV2, 0, 48, false, [0, -1, 0]);
    tube(m, [0, top, 0], [0, top, 0], r, PV, r - 2.5, 48, false, [0, 1, 0]); // borda
    tube(m, [0, top, 0], [0, bot + 3, 0], r - 2.5, PV2, r - 2.5, 48, false); // parede interna
    tube(m, [0, bot + 3, 0], [0, bot + 3, 0], r - 2.5, PV2, 0, 48, false, [0, 1, 0]); // fundo interno
    const ym = bot + c.h * 0.48;
    tube(m, [0, ym - 0.6, 0], [0, ym + 0.6, 0], r + 0.5, PV2, r + 0.5, 48, false); // emenda
  }
  if (c.gira)
    tube(
      m,
      [0, -c.h * 0.45 + top, 0],
      [0, -c.h * 0.4 + top, 0],
      r + 6,
      PV2,
      r + 6,
      40,
    ); // junta do corpo giratório
  // Entradas DN 40 distribuídas em volta (a saída fica em +X): 3 entradas a 90°, 5 a 60°, 7 a 45°.
  const yi = bot + c.h * 0.5;
  for (let k = 1; k <= c.ins; k++) {
    const a = (2 * Math.PI * k) / (c.ins + 1);
    const d: V = [Math.cos(a), 0, Math.sin(a)];
    entrada(m, add([0, yi, 0], mul(d, r - 3)), d, 40, 34);
  }
  if (c.conico) stub(m, [0, bot + 4, 0], [0, -1, 0], c.out, 120);
  else {
    // Sifão interno: tubo vertical encostado na saída (o fecho hídrico), aberto embaixo e em cima.
    if (!c.seca && c.ins > 0) {
      const rs = Math.min(r * 0.36, c.out / 2 + 6),
        xs = r - rs - 6;
      tube(m, [xs, bot + 14, 0], [xs, yi + c.out / 2 + 8, 0], rs, PV2, rs, 32, false);
      tube(m, [xs, yi + c.out / 2 + 8, 0], [xs, yi + c.out / 2 + 8, 0], rs, PV, rs - 2, 32, false, [0, 1, 0]);
      m.box([xs, yi - c.out / 2, -rs * 0.8], [r - 2, yi + c.out / 2 + 8, rs * 0.8], PV2); // ligação com a saída
    }
    saidaAnel(m, [r - 3, yi, 0], [1, 0, 0], c.out, 60);
  }
  // grelha / tampa
  if (aberta) return;
  if (c.tampa) {
    if (c.sq) m.box([-pg / 2 + 8, -4, -pg / 2 + 8], [pg / 2 - 8, 0, pg / 2 - 8], c.grelha);
    else tube(m, [0, -4, 0], [0, 0, 0], pg / 2 - 8, c.grelha, pg / 2 - 8, 40);
  } else if (c.sq && !c.grelhaRedonda) grelhaQuadrada(m, pg - 16, c.grelha, 0, c.ecologica ? 4 : 7);
  else grelhaRedonda(m, pg / 2 - 8, c.grelha);
  // Abre e fecha: disco central (tampa giratória) sobre a grelha.
  if (c.abreFecha && !c.tampa) tube(m, [0, 0.8, 0], [0, 2.4, 0], pg * 0.16, c.grelha, pg * 0.16, 32);
}
/** Ralo linear: calha de comprimento L, largura w; grelha com fendas ou bandeja para porcelanato (invisível). */
export function raloLinear(
  m: MB,
  L: number,
  w: number,
  col: C,
  invisivel = false,
) {
  m.box([-L / 2, -70, -w / 2], [L / 2, -4, w / 2], PV2); // calha
  m.box([-L / 2 - 15, -10, -w / 2 - 15], [L / 2 + 15, -4, w / 2 + 15], PV); // aba de impermeabilização
  if (invisivel) {
    m.box([-L / 2, -4, -w / 2], [L / 2, 0, w / 2], INX);
    m.box(
      [-L / 2 + 4, -1, -w / 2 + 8],
      [L / 2 - 4, 0.5, w / 2 - 8],
      [184, 176, 166],
    ); // porcelanato na bandeja
    for (const s of [-1, 1])
      m.box(
        [-L / 2 + 4, 0, s * (w / 2 - 6) - 1.5],
        [L / 2 - 4, 0.6, s * (w / 2 - 6) + 1.5],
        SLOT,
      ); // frestas
  } else {
    m.box([-L / 2, -4, -w / 2], [L / 2, 0, w / 2], col);
    const n = Math.round(L / 22);
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + 14 + i * ((L - 28) / (n - 1));
      m.box([x - 4, 0, -w * 0.3], [x + 4, 0.8, w * 0.3], SLOT);
    }
  }
  // saída central DN 50 para baixo
  tube(m, [0, -140, 0], [0, -70, 0], 30, PV2);
  tube(m, [0, -260, 0], [0, -140, 0], 25, ESGC);
}
