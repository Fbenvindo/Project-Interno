// Prumadas (trechos verticais entre pavimentos): pavimento e cota do início e do término,
// para mostrar e alterar nas propriedades.
import { storeyAt } from "./points";
import type { Run } from "./runs";
import type { Vec3 } from "./types";

type Level = { name: string; level: number };
export type RiserEnd = "inicio" | "fim";

/** É prumada: marcada ao traçar (parâmetro "Prumada") ou formada só por segmentos verticais. */
export function isRiser(run: Run): boolean {
  if (run.params.Prumada != null) return true;
  const v = run.vertices;
  if (v.length < 2) return false;
  for (let i = 0; i + 1 < v.length; i++) {
    const h = Math.hypot(v[i + 1][0] - v[i][0], v[i + 1][2] - v[i][2]);
    if (h > 0.01 || Math.abs(v[i + 1][1] - v[i][1]) < 0.01) return false;
  }
  return Math.abs(v[v.length - 1][1] - v[0][1]) > 0.1;
}

/** Ponta da prumada: elevação absoluta, pavimento e cota acima do piso dele. */
export function riserEnd(
  run: Run,
  which: RiserEnd,
  levels: Level[],
): { y: number; storey: string | null; offset: number } {
  const p =
    which === "inicio"
      ? run.vertices[0]
      : run.vertices[run.vertices.length - 1];
  const storey = storeyAt(p[1], levels);
  const base = levels.find((l) => l.name === storey)?.level ?? 0;
  return { y: p[1], storey, offset: Math.round((p[1] - base) * 1000) / 1000 };
}

/**
 * Leva a ponta da prumada à elevação `y`. Vértices em sequência na mesma cota da ponta (a perna
 * horizontal que sai dela) acompanham, para a perna não ficar inclinada.
 */
export function setRiserEnd(
  run: Run,
  which: RiserEnd,
  y: number,
  levels: Level[],
): Run {
  const n = run.vertices.length;
  const order =
    which === "inicio" ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
  const y0 = run.vertices[order[0]][1];
  const move = new Set<number>();
  for (const i of order) {
    if (Math.abs(run.vertices[i][1] - y0) > 0.001) break;
    move.add(i);
  }
  // Não deixa a ponta passar da outra: a prumada precisa de comprimento.
  const other = run.vertices[order[order.length - 1]][1];
  if (move.size >= n || Math.abs(y - other) < 0.01) return run;
  const vertices = run.vertices.map(
    (p, i): Vec3 => (move.has(i) ? [p[0], y, p[2]] : p),
  );
  const next = { ...run, vertices };
  if (run.params.Prumada == null) return next;
  const a = riserEnd(next, "inicio", levels).storey ?? "—";
  const b = riserEnd(next, "fim", levels).storey ?? "—";
  return { ...next, params: { ...run.params, Prumada: `${a} → ${b}` } };
}
