import { describe, expect, it } from "vitest";
import {
  alignToBase,
  baseFromUnderlay,
  checkUnit,
  overlapWithModel,
  parseLevelText,
  realignAll,
  rescaleUnderlay,
  suggestLevel,
  underlayInverse,
} from "../src/core/dxf/basePoint";
import { underlayTransform, type Underlay } from "../src/core/dxf/underlay";
import { deserializeProject, serializeProject } from "../src/core/project";
import { CoordinateSystem } from "../src/core/math";

const dwg = (over: Partial<Underlay> = {}): Underlay => ({
  id: "u1",
  storey: "Térreo",
  name: "t.dxf",
  unitToM: 1,
  offset: [0, 0],
  rotation: 0,
  colored: false,
  layers: [],
  lines: [],
  texts: [],
  ...over,
});
const close = (a: number[], b: number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));

describe("ponto base do projeto", () => {
  it("alinha o DWG: os pontos de referência caem no ponto base", () => {
    const base = {
      p: [10, 5] as [number, number],
      q: [10, 15] as [number, number],
    }; // direção +Y
    const ref = {
      a: [100, 200] as [number, number],
      b: [110, 200] as [number, number],
    }; // direção +X no DWG
    const u = alignToBase(dwg(), ref, base);
    const T = underlayTransform(u);
    close(T(100, 200), [10, 5]);
    close(T(110, 200), [10, 15]);
    expect(u.rotation).toBeCloseTo(Math.PI / 2, 5);
    close(underlayInverse(u)([10, 15]), [110, 200]);
  });

  it("todos os pavimentos seguem o ponto base quando ele muda", () => {
    const b1 = { p: [0, 0] as [number, number], q: [5, 0] as [number, number] };
    const list = [
      alignToBase(dwg({ id: "a" }), { a: [1, 1], b: [6, 1] }, b1),
      alignToBase(dwg({ id: "b" }), { a: [50, 50], b: [50, 55] }, b1),
      dwg({ id: "c", offset: [3, 3] }),
    ];
    const b2 = {
      p: [20, 20] as [number, number],
      q: [20, 25] as [number, number],
    };
    const out = realignAll(list, b2);
    close(underlayTransform(out[0])(1, 1), [20, 20]);
    close(underlayTransform(out[1])(50, 50), [20, 20]);
    close(underlayTransform(out[1])(50, 55), [20, 25]);
    expect(out[2].offset).toEqual([3, 3]); // sem referência: fica onde está
  });

  it("primeiro DWG define o ponto base sem sair do lugar", () => {
    const u = dwg({ offset: [2, 3], rotation: 0.3 });
    const b = baseFromUnderlay(u, { a: [0, 0], b: [4, 0] });
    const v = alignToBase(u, { a: [0, 0], b: [4, 0] }, b);
    expect(v.rotation).toBeCloseTo(0.3, 4);
    close(v.offset, [2, 3]);
  });

  it("confere a unidade pela distância entre os pontos", () => {
    const base = {
      p: [0, 0] as [number, number],
      q: [6, 0] as [number, number],
    };
    const cm = checkUnit({ unitToM: 1 }, { a: [0, 0], b: [600, 0] }, base);
    expect(cm?.unitToM).toBeCloseTo(0.01, 6);
    expect(cm?.text).toContain("100× maior");
    expect(
      checkUnit({ unitToM: 1 }, { a: [0, 0], b: [6.05, 0] }, base),
    ).toBeNull();
    const off = checkUnit({ unitToM: 1 }, { a: [0, 0], b: [5, 0] }, base);
    expect(off?.unitToM).toBeNull();
    expect(off?.mismatchPct).toBeCloseTo(20, 0);
    const r = rescaleUnderlay(
      dwg({
        ref: { a: [0, 0], b: [600, 0] },
        lines: [{ l: 0, p: [0, 0, 600, 0] }],
      }),
      0.01,
    );
    expect(r.ref?.b).toEqual([6, 0]);
    expect(r.lines[0].p).toEqual([0, 0, 6, 0]);
  });

  it("avisa quando o DWG está longe do modelo", () => {
    expect(
      overlapWithModel(
        { min: [0, 0], max: [10, 10] },
        { min: [0, 0], max: [12, 12] },
      ).overlap,
    ).toBe(1);
    const far = overlapWithModel(
      { min: [1000, 1000], max: [1010, 1010] },
      { min: [0, 0], max: [10, 10] },
    );
    expect(far.overlap).toBe(0);
    expect(far.distance).toBeGreaterThan(1000);
  });

  it("lê as marcas de nível da planta e sugere a cota do pavimento", () => {
    expect(parseLevelText("+3,06")).toBe(3.06);
    expect(parseLevelText("NÍVEL +6.12")).toBe(6.12);
    expect(parseLevelText("N.A. -0,15")).toBe(-0.15);
    expect(parseLevelText("EL. 12,24")).toBe(12.24);
    expect(parseLevelText("SALA 3,06")).toBeNull();
    expect(parseLevelText("3,06")).toBeNull();
    expect(suggestLevel(["+3,06", "+3,06", "+3,04", "SALA", "+3,06"])).toEqual({
      level: 3.06,
      count: 3,
      total: 4,
    });
    expect(suggestLevel(["COZINHA"])).toBeNull();
  });

  it("o ponto base e as referências ficam salvos no projeto", () => {
    const cs = new CoordinateSystem();
    const base = {
      p: [1, 2] as [number, number],
      q: [1, 7] as [number, number],
    };
    const u = alignToBase(dwg(), { a: [0, 0], b: [5, 0] }, base);
    const json = JSON.parse(
      JSON.stringify(
        serializeProject(
          {
            points: [],
            runs: [],
            circuits: [],
            underlays: [u],
            basePoint: base,
          },
          cs,
          "x.ifc",
        ),
      ),
    );
    const back = deserializeProject(json, cs);
    expect(back.basePoint).toEqual(base);
    expect(back.underlays?.[0].ref).toEqual({ a: [0, 0], b: [5, 0] });
  });
});

describe("exibição do ponto base", () => {
  it("fica oculto por padrão e aparece quando ligado (geral ou na vista)", async () => {
    const { annotationShown, annotationOn, setAnnotation } =
      await import("../src/core/visibility");
    expect(annotationShown("ponto-base", {}, undefined)).toBe(false);
    expect(annotationShown("eixos", {}, undefined)).toBe(true);
    const geral = setAnnotation({}, "ponto-base", true);
    expect(annotationOn(geral, "ponto-base")).toBe(true);
    expect(annotationShown("ponto-base", geral, undefined)).toBe(true);
    // A vista pode desligar o que está ligado na geral, e ligar o que a geral não liga.
    const vistaOff = setAnnotation({}, "ponto-base", false);
    expect(annotationShown("ponto-base", geral, vistaOff)).toBe(false);
    expect(
      annotationShown("ponto-base", {}, setAnnotation({}, "ponto-base", true)),
    ).toBe(true);
    expect(
      annotationOn(setAnnotation(geral, "ponto-base", false), "ponto-base"),
    ).toBe(false);
  });

  it("marca no tamanho do papel", async () => {
    const { baseMarker } = await import("../src/core/dxf/basePoint");
    const m50 = baseMarker({ p: [0, 0], q: [5, 0] }, 50);
    const m100 = baseMarker({ p: [0, 0], q: [5, 0] }, 100);
    const r = (m: typeof m50) => (m[0].t === "circle" ? m[0].r : 0);
    expect(r(m100)).toBeCloseTo(2 * r(m50), 6);
    expect(m50.every((x) => x.layer === "PONTO-BASE")).toBe(true);
  });
});
