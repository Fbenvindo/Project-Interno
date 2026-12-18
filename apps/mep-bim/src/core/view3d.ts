// Vistas 3D: recorte pela região de uma ampliação e exibição de cada modelo (o IFC principal e os
// vínculos) só nesta vista — geometria simplificada ou completa e transparência.
import { sameFloor } from "./floors";
import type { CoordinateSystem } from "./math";
import type { P2 } from "./plan/section";
import type { StoreyLevel } from "./points";
import type { Vec3 } from "./types";
import type { ClipPlaneDef, ViewDef } from "./views";

/** Chave do IFC principal em `ViewDef.models` (os vínculos usam o id do vínculo). */
export const HOST_MODEL_KEY = "principal";

export interface ModelDisplay {
  /** Ausente: segue o botão Modelo › Renderizar. */
  mode?: "simplificado" | "renderizado";
  /** Transparência em % (0 = opaco). Ausente: a do vínculo (ou opaco, no principal). */
  transparency?: number;
}

/** Exibição efetiva de um modelo na vista: geometria completa? e opacidade (0–1). */
export function modelDisplayOf(
  view: Pick<ViewDef, "models"> | null | undefined,
  key: string,
  defaults: { detailed: boolean; opacity: number },
): { detailed: boolean; opacity: number } {
  const m = view?.models?.[key];
  const detailed = m?.mode ? m.mode === "renderizado" : defaults.detailed;
  const t = m?.transparency;
  const opacity =
    t == null || !Number.isFinite(t)
      ? defaults.opacity
      : Math.min(1, Math.max(0.05, 1 - t / 100));
  return { detailed, opacity };
}

/**
 * Caixa de recorte (cena) de uma ampliação: o retângulo da planta (coordenadas do projeto) entre o
 * piso do pavimento e o pavimento de cima (ou o limite superior da vista). As normais apontam para
 * dentro (o que fica visível).
 */
export function ampliacaoBox(
  cs: CoordinateSystem,
  levels: StoreyLevel[],
  view: Pick<
    ViewDef,
    "region" | "storey" | "viewTop" | "viewDepth" | "cutHeight"
  >,
): { clip: ClipPlaneDef[]; frame: { min: Vec3; max: Vec3 } } | null {
  const r = view.region;
  const lvl = levels.find((l) => l.name === view.storey)?.level;
  if (!r || lvl == null) return null;
  // Pavimento de cima: o primeiro de outro andar (forro, osso e demais níveis do mesmo andar não contam).
  const next = levels
    .filter((l) => l.level > lvl + 0.5 && !sameFloor(levels, l.name, view.storey))
    .map((l) => l.level)
    .sort((a, b) => a - b)[0];
  const lo = lvl - 0.05;
  const hi =
    view.viewTop != null
      ? lvl + view.viewTop
      : next != null
        ? next - 0.05
        : lvl + 4;
  // Cota (Z do IFC) do piso, para levar os cantos da planta à cena.
  const z0 = cs.worldToIfc([0, lvl, 0])[2];
  const W = (p: P2): Vec3 => cs.ifcToWorld([p[0], p[1], z0]);
  const sub = (a: Vec3, b: Vec3): Vec3 => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
  ];
  const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];
  const pMin = W(r.min);
  const pMax = W(r.max);
  const ex = unit(sub(W([r.min[0] + 1, r.min[1]]), pMin));
  const ey = unit(sub(W([r.min[0], r.min[1] + 1]), pMin));
  const clip: ClipPlaneDef[] = [
    { normal: ex, point: pMin },
    { normal: neg(ex), point: pMax },
    { normal: ey, point: pMin },
    { normal: neg(ey), point: pMax },
    { normal: [0, 1, 0], point: [0, lo, 0] },
    { normal: [0, -1, 0], point: [0, hi, 0] },
  ];
  const corners = [
    r.min,
    r.max,
    [r.min[0], r.max[1]] as P2,
    [r.max[0], r.min[1]] as P2,
  ].map(W);
  const min: Vec3 = [
    Math.min(...corners.map((c) => c[0])),
    lo,
    Math.min(...corners.map((c) => c[2])),
  ];
  const max: Vec3 = [
    Math.max(...corners.map((c) => c[0])),
    hi,
    Math.max(...corners.map((c) => c[2])),
  ];
  return { clip, frame: { min, max } };
}
