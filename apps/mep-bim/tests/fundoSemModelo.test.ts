import { describe, expect, it } from "vitest";
import { underlayHidesModel, type Underlay } from "../src/core/dxf/underlay";

const fundo = (storey: string, hideModel?: boolean): Underlay => ({ id: "f", storey, name: "a.dxf", unitToM: 1, offset: [0, 0], rotation: 0, colored: false, layers: [], lines: [], texts: [], hideModel });

describe("fundo DWG na planta", () => {
  it("com DWG no pavimento, a planta não usa o modelo IFC (salvo se o usuário pedir)", () => {
    expect(underlayHidesModel([fundo("Térreo")], "Térreo")).toBe(true);
    expect(underlayHidesModel([fundo("Térreo")], "Tipo")).toBe(false);
    expect(underlayHidesModel([fundo("Térreo", false)], "Térreo")).toBe(false);
    expect(underlayHidesModel([], "Térreo")).toBe(false);
  });
});
