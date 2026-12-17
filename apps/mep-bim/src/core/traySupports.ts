// Suportes automáticos do bandejamento (eletrocalha, perfilado, leito): posições ao longo dos
// trechos retos, tipo de fixação e comprimento dos tirantes. Regras genéricas de catálogo:
// vão máximo entre suportes (cargas de catálogo consideradas a cada 1,5 m) e um suporte a até
// 0,3 m de cada ponta de trecho (curvas, tês, reduções e terminais).
import { trayKindOf, type TrayKind } from "./bandejamento";
import {
  ceilingClearance,
  DEFAULT_INSTALL_SETTINGS,
  type InstallSettings,
} from "./conduits";
import { RUN_TYPE_BY_ID, runSegments, type Run } from "./runs";
import type { Vec3 } from "./types";

/** Fixação escolhida no trecho: suspensa por tirantes (teto), mão-francesa (parede) ou sem suportes. */
export type TrayFixing = "suspensa" | "mao-francesa" | "nenhuma";
export const TRAY_FIXING_LABEL: Record<TrayFixing, string> = {
  suspensa: "Suspensa (tirantes)",
  "mao-francesa": "Mão-francesa (parede)",
  nenhuma: "Sem suportes",
};
export const SUPPORT_PARAM = {
  fixing: "Fixação",
  spacing: "Vão dos suportes (m)",
} as const;

/** Vão máximo entre suportes (m) por tipo. */
export const SUPPORT_SPACING: Record<TrayKind, number> = {
  eletrocalha: 1.5,
  perfilado: 1.5,
  leito: 2,
};
/** Distância máxima do suporte à ponta do trecho reto (m). */
export const SUPPORT_END = 0.3;
/** Tirante quando a laje não é conhecida (entreforro, altura livre), m. */
export const DEFAULT_ROD = 0.3;

export type SupportKind = "suspenso" | "mao-francesa" | "vertical";

export interface TraySupport {
  runId: number;
  /** Trecho reto (segmento) do suporte. */
  segment: number;
  kind: SupportKind;
  /** Ponto no eixo da bandeja (m, cena). */
  position: Vec3;
  /** Direção do trecho. */
  dir: Vec3;
  /** Tirantes (suspenso): quantidade e comprimento de cada um (m), da face de cima da bandeja à laje. */
  rods: number;
  rod: number;
  /** Diâmetro do tirante (vergalhão rosca total). */
  rodSize: '1/4"' | '3/8"';
  /** Comprimento do tirante estimado (laje desconhecida). */
  estimated: boolean;
}

export function trayFixingOf(r: Pick<Run, "params" | "install">): TrayFixing {
  const v = String(r.params?.[SUPPORT_PARAM.fixing] ?? "");
  if (v in TRAY_FIXING_LABEL) return v as TrayFixing;
  const hit = (Object.keys(TRAY_FIXING_LABEL) as TrayFixing[]).find(
    (k) => TRAY_FIXING_LABEL[k].toLowerCase() === v.toLowerCase(),
  );
  if (hit) return hit;
  return r.install?.mode === "alvenaria-aparente" ? "mao-francesa" : "suspensa";
}

export function supportSpacing(r: Pick<Run, "typeId" | "params">): number {
  const v = Number(
    String(r.params?.[SUPPORT_PARAM.spacing] ?? "").replace(",", "."),
  );
  const kind = trayKindOf(r.typeId) ?? "eletrocalha";
  return v >= 0.3 && v <= 6 ? v : SUPPORT_SPACING[kind];
}

/** Posições (m, a partir do início) dos suportes num trecho reto de comprimento L. */
export function supportStations(
  L: number,
  spacing: number,
  end = SUPPORT_END,
): number[] {
  if (L <= 2 * end) return [L / 2];
  const a = end;
  const b = L - end;
  const n = Math.max(1, Math.ceil((b - a) / spacing - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

const rodSizeOf = (kind: TrayKind, width: number): '1/4"' | '3/8"' =>
  kind === "perfilado" || (kind === "eletrocalha" && width <= 200)
    ? '1/4"'
    : '3/8"';

/**
 * Suportes de todos os trechos de bandeja. `ceilingAt(x, z, y)` devolve a face de baixo da laje acima
 * do ponto (m) quando conhecida; sem ela, o tirante sai do afastamento do teto (instalação aparente
 * na laje) ou fica estimado em 0,3 m.
 */
export function traySupports(
  runs: Run[],
  opts: {
    settings?: InstallSettings;
    ceilingAt?: (x: number, z: number, y: number) => number | null;
  } = {},
): TraySupport[] {
  const S = opts.settings ?? DEFAULT_INSTALL_SETTINGS;
  const out: TraySupport[] = [];
  for (const r of runs) {
    const kind = trayKindOf(r.typeId);
    if (
      !kind ||
      RUN_TYPE_BY_ID[r.typeId]?.segmentPredefined !== "CABLETRAYSEGMENT"
    )
      continue;
    const fixing = trayFixingOf(r);
    if (fixing === "nenhuma") continue;

    const spacing = supportSpacing(r);
    const h = r.size.height / 1000;
    for (const sg of runSegments(r)) {
      if (sg.length < 0.05) continue;
      const d: Vec3 = [
        (sg.end[0] - sg.start[0]) / sg.length,
        (sg.end[1] - sg.start[1]) / sg.length,
        (sg.end[2] - sg.start[2]) / sg.length,
      ];
      const vertical = Math.abs(d[1]) > 0.7;
      if (!vertical && Math.abs(d[1]) > 0.2) continue; // trecho inclinado: suportes manuais
      for (const t of supportStations(sg.length, spacing)) {
        const p: Vec3 = [
          sg.start[0] + d[0] * t,
          sg.start[1] + d[1] * t,
          sg.start[2] + d[2] * t,
        ];
        if (vertical) {
          out.push({
            runId: r.id,
            segment: sg.index,
            kind: "vertical",
            position: p,
            dir: d,
            rods: 0,
            rod: 0,
            rodSize: '1/4"',
            estimated: false,
          });
          continue;
        }
        if (fixing === "mao-francesa") {
          out.push({
            runId: r.id,
            segment: sg.index,
            kind: "mao-francesa",
            position: p,
            dir: d,
            rods: 0,
            rod: 0,
            rodSize: '1/4"',
            estimated: false,
          });
          continue;
        }
        const top = p[1] + h / 2;
        const slab = opts.ceilingAt?.(p[0], p[2], p[1]) ?? null;
        let rod: number;
        let estimated = false;
        if (slab != null && slab > top) rod = slab - top;
        else if (r.install?.mode === "laje-aparente")
          rod = ceilingClearance(RUN_TYPE_BY_ID[r.typeId], S) / 1000;
        else {
          rod = DEFAULT_ROD;
          estimated = true;
        }
        // Folga para travessa, porcas e chumbador.
        rod = Math.max(0.1, rod + 0.05);
        out.push({
          runId: r.id,
          segment: sg.index,
          kind: "suspenso",
          position: p,
          dir: d,
          rods: kind === "perfilado" ? 1 : 2,
          rod: Math.round(rod * 1000) / 1000,
          rodSize: rodSizeOf(kind, r.size.width),
          estimated,
        });
      }
    }
  }
  return out;
}

/** Nome do suporte (lista de materiais). */
export function supportLabel(
  r: Pick<Run, "typeId" | "size">,
  s: Pick<TraySupport, "kind">,
): string {
  const kind = trayKindOf(r.typeId) ?? "eletrocalha";
  const w = r.size.width;
  if (kind === "perfilado") {
    if (s.kind === "suspenso")
      return "Suporte suspenso (peça ômega) para perfilado 38 mm";
    return "Suporte para perfilado 38 mm (fixação em parede)";
  }
  const what = kind === "leito" ? "leito" : "eletrocalha";
  if (s.kind === "suspenso")
    return `Suporte para suspensão tipo U ${w} mm (${what})`;
  if (s.kind === "mao-francesa")
    return `Mão-francesa simples ${w} mm (${what})`;
  return `Suporte de fixação vertical ${w} mm (${what})`;
}
