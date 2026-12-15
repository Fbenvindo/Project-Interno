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
}
export function caixaSifonada(m: MB, c: Caixa) {
  const r = c.d / 2,
    pg = c.d + 30;
  // porta-grelha (anel no piso) + corpo cilíndrico
  if (c.sq) m.box([-pg / 2, -30, -pg / 2], [pg / 2, -4, pg / 2], PV2);
  else tube(m, [0, -30, 0], [0, -4, 0], pg / 2, PV2, pg / 2, 40);
  // Prolongamento: tubo do mesmo diâmetro entre o porta-grelha e o corpo (o corpo desce junto).
  const ext = c.prolong ?? 0;
  if (ext > 0) tube(m, [0, -30 - ext, 0], [0, -30, 0], r + 4, PV2, r + 4, 40);
  const top = -30 - ext;
  if (c.conico) tube(m, [0, -c.h + top, 0], [0, top, 0], r * 0.55, PV, r, 40);
  else tube(m, [0, -c.h + top, 0], [0, top, 0], r, PV, r, 40);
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
  // entradas DN 40 radiais (não em caixa seca de saída única) e saída no fundo, lateral
  const yi = top - c.h * 0.28;
  for (let k = 0; k < c.ins; k++) {
    const a = Math.PI * (0.15 + (0.7 * k) / Math.max(1, c.ins - 1));
    const d: V = [Math.cos(a), 0, Math.sin(a)];
    stub(m, add([0, yi, 0], mul(d, r - 2)), d, 40, 70);
  }
  const yo = top - c.h + c.out / 2 + 6;
  if (c.conico) stub(m, [0, top - c.h + 4, 0], [0, -1, 0], c.out, 120);
  else stub(m, [r - 2, yo, 0], [1, 0, 0], c.out, 150);
  // grelha / tampa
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
