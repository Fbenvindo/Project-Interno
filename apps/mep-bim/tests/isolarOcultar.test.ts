import { describe, expect, it } from "vitest";
import {
  addToRule,
  clearHidden,
  clearIsolate,
  hasIsolate,
  hiddenIds,
  isEmptyRules,
  isolateRule,
} from "../src/core/visibility";
import type { ElementInfo } from "../src/core/types";

const el = (
  expressID: number,
  discipline: ElementInfo["discipline"],
  systems: string[] = [],
) =>
  ({
    expressID,
    discipline,
    systems,
    ifcType: "IFCWALL",
  }) as unknown as ElementInfo;
const els = [
  el(1, "arquitetura"),
  el(2, "eletrica", ["EIT - Elétrica - Iluminação e tomadas"]),
  el(3, "hidraulica", ["AFG - Água fria"]),
  el(4, "hidraulica", ["ESG - Esgoto"]),
];
const model = () => "principal";

describe("isolar e ocultar pelo menu do botão direito", () => {
  it("isolar um elemento oculta todo o resto", () => {
    const r = isolateRule(undefined, "elements", ["3"]);
    expect(hasIsolate(r)).toBe(true);
    expect(isEmptyRules(r)).toBe(false);
    expect([...hiddenIds(els, model, r)].sort()).toEqual([1, 2, 4]);
  });

  it("isolar um sistema ou uma disciplina", () => {
    expect(
      [
        ...hiddenIds(
          els,
          model,
          isolateRule(undefined, "systems", ["AFG - Água fria"]),
        ),
      ].sort(),
    ).toEqual([1, 2, 4]);
    expect(
      [
        ...hiddenIds(
          els,
          model,
          isolateRule(undefined, "disciplines", ["hidraulica"]),
        ),
      ].sort(),
    ).toEqual([1, 2]);
  });

  it("isolar de novo troca o isolamento anterior; ocultar continua valendo dentro do isolado", () => {
    let r = isolateRule(undefined, "elements", ["1"]);
    r = isolateRule(r, "disciplines", ["hidraulica"]);
    r = addToRule(r, "systems", ["ESG - Esgoto"]);
    expect([...hiddenIds(els, model, r)].sort()).toEqual([1, 2, 4]);
  });

  it("mostrar tudo desfaz ocultar e isolar, sem mexer nas indicações", () => {
    const r = {
      ...isolateRule(
        addToRule({ annotations: ["eixos" as const] }, "elements", ["2"]),
        "disciplines",
        ["eletrica"],
      ),
    };
    const c = clearHidden(r);
    expect(hiddenIds(els, model, c).size).toBe(0);
    expect(c.annotations).toEqual(["eixos"]);
    expect(hasIsolate(clearIsolate(r))).toBe(false);
    expect(clearIsolate(r).elements).toEqual(["2"]);
  });
});
