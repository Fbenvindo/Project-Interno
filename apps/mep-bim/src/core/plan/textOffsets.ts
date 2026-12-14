// Textos arrastados pelo usuário: cada texto do desenho de uma vista ganha uma chave estável
// (elemento + camada + ordem; sem elemento, camada + posição) e o deslocamento guardado na vista
// (coordenadas do desenho, em metros) é somado à posição calculada pelo app. Assim o texto
// continua acompanhando o elemento e o valor (ex.: potência) pode mudar sem perder a posição.
import type { Prim } from "./drawing";
import type { P2 } from "./section";

export type TextOffsets = Record<string, P2>;

/** Dá a chave `tk` a cada texto e aplica os deslocamentos da vista. */
export function withTextOffsets(prims: Prim[], offsets?: TextOffsets | null): Prim[] {
  const seen = new Map<string, number>();
  return prims.map((p) => {
    if (p.t !== "text") return p;
    const base = p.id != null ? `${p.id}|${p.layer}` : `${p.layer}@${Math.round(p.p[0] * 100)},${Math.round(p.p[1] * 100)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const tk = `${base}#${n}`;
    const d = offsets?.[tk];
    return d ? { ...p, tk, p: [p.p[0] + d[0], p.p[1] + d[1]] as P2 } : { ...p, tk };
  });
}

/** Novo conjunto de deslocamentos com o texto `tk` movido de mais `d` (soma ao que já tinha). */
export function moveText(offsets: TextOffsets | undefined, tk: string, d: P2): TextOffsets | undefined {
  const cur = offsets?.[tk] ?? [0, 0];
  const next: P2 = [Math.round((cur[0] + d[0]) * 1e4) / 1e4, Math.round((cur[1] + d[1]) * 1e4) / 1e4];
  const out = { ...offsets };
  if (Math.hypot(next[0], next[1]) < 1e-4) delete out[tk];
  else out[tk] = next;
  return Object.keys(out).length ? out : undefined;
}
