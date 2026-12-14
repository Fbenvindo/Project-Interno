import { describe, expect, it } from "vitest";
import type { Prim } from "../src/core/plan/drawing";
import { moveText, withTextOffsets } from "../src/core/plan/textOffsets";

const t = (text: string, p: [number, number], id?: number, layer = "ELE-TEXTOS"): Prim => ({ t: "text", p, text, height: 2, anchor: "start", layer, color: "#000", id });

describe("textos arrastados", () => {
  it("chave estável por elemento/camada/ordem, mesmo se o texto mudar", () => {
    const a = withTextOffsets([t("T1 · 600VA", [1, 1], 7), t("C1", [1, 2], 7), t("SALA", [5, 5])]);
    const b = withTextOffsets([t("T1 · 900VA", [1.5, 1], 7), t("C2", [1.5, 2], 7), t("SALA", [5, 5])]);
    expect(a.map((p) => p.tk)).toEqual(b.map((p) => p.tk));
    expect(new Set(a.map((p) => p.tk)).size).toBe(3);
  });

  it("aplica e acumula o deslocamento; voltar à origem limpa", () => {
    const tk = withTextOffsets([t("T1", [1, 1], 7)])[0].tk!;
    let offs = moveText(undefined, tk, [0.2, -0.1]);
    offs = moveText(offs, tk, [0.1, 0]);
    const [q] = withTextOffsets([t("T1", [1, 1], 7), { t: "line", a: [0, 0], b: [1, 1], weight: 0.2, layer: "X", color: "#000" }], offs);
    expect(q.t === "text" && q.p[0]).toBeCloseTo(1.3);
    expect(q.t === "text" && q.p[1]).toBeCloseTo(0.9);
    expect(moveText(offs, tk, [-0.3, 0.1])).toBeUndefined();
  });
});
