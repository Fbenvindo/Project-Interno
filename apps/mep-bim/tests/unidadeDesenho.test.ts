import { afterEach, describe, expect, it } from "vitest";
import { draftPrims, type DraftEntity } from "../src/core/draft";
import {
  fmtDim,
  fmtLength,
  parseLength,
  setLengthFormat,
  toUnit,
} from "../src/core/lengthFormat";
import { measureText } from "../src/core/measure";

afterEach(() => setLengthFormat({ unit: "m", dimDecimals: null }));

describe("unidade de desenho", () => {
  it("cotas e medições na unidade escolhida", () => {
    expect(fmtDim(2.35)).toBe("2,35");
    expect(fmtDim(2.35, { unit: "cm", dimDecimals: null })).toBe("235,0");
    expect(fmtDim(2.35, { unit: "mm", dimDecimals: null })).toBe("2350");
    expect(fmtDim(2.35, { unit: "m", dimDecimals: 3 })).toBe("2,350");
    expect(fmtLength(1.2, { unit: "mm", dimDecimals: null })).toBe("1200 mm");
  });

  it("valor digitado é lido na unidade e o campo mostra na unidade", () => {
    setLengthFormat({ unit: "cm", dimDecimals: null });
    expect(parseLength("150")).toBeCloseTo(1.5);
    expect(parseLength("12,5")).toBeCloseTo(0.125);
    expect(Number.isNaN(parseLength(""))).toBe(true);
    expect(toUnit(0.07)).toBe(7);
  });

  it("o texto da cota no desenho segue a configuração", () => {
    const cota = {
      id: 1,
      kind: "cota",
      storey: "T",
      mode: "horizontal",
      a: [0, 0],
      b: [2.35, 0],
      at: [1, 0.5],
    } as unknown as DraftEntity;
    const textOf = () =>
      draftPrims(cota, 50).find((p) => p.t === "text") as
        | { text: string }
        | undefined;
    expect(textOf()?.text).toBe("2,35");
    setLengthFormat({ unit: "mm", dimDecimals: null });
    expect(textOf()?.text).toBe("2350");
    expect(
      measureText({
        kind: "distancia",
        pts: [
          [0, 0],
          [3, 4],
        ],
      }),
    ).toMatch(/^5000 mm \(Δx 3000 · Δy 4000\)$/);
  });
});
