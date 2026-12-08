import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isBinaryDxf, readDxf } from "../src/core/dxf/readDxf";

const file = (...p: string[]) => new Uint8Array(readFileSync(join(__dirname, "..", ...p)));

describe("DXF binário", () => {
  it("reconhece a sentinela", () => {
    expect(isBinaryDxf(file("tests", "fixtures", "carimbo-exemplo-binario.dxf"))).toBe(true);
    expect(isBinaryDxf(file("samples", "carimbo-exemplo.dxf"))).toBe(false);
  });

  it("R2000+ (códigos de 2 bytes): mesma leitura do DXF ASCII", () => {
    const a = readDxf(file("samples", "carimbo-exemplo.dxf"));
    const b = readDxf(file("tests", "fixtures", "carimbo-exemplo-binario.dxf"));
    expect(b.items.length).toBeGreaterThan(10);
    expect(b).toEqual(a);
  });

  it("R12 (códigos de 1 byte, texto em Windows-1252)", () => {
    const a = readDxf(file("tests", "fixtures", "r12-ascii.dxf"));
    const b = readDxf(file("tests", "fixtures", "r12-binario.dxf"));
    expect(b).toEqual(a);
    expect(b.items.some((i) => i.k === "tx" && i.text === "SALA ÇÃO")).toBe(true);
  });
});
