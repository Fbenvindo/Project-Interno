import { describe, expect, it } from "vitest";
import {
  defaultSystemCode,
  SYSTEM_BY_CODE,
  SYSTEM_CATALOG,
  systemOf,
  systemsFor,
  systemText,
  tagPrefixFor,
} from "../src/core/systemCatalog";
import { runSystemColor } from "../src/core/plan/systemColor";
import { nextRunTag, RUN_TYPES } from "../src/core/runs";

describe("tipos de sistema das redes", () => {
  it("siglas únicas, com 3 letras", () => {
    const codes = SYSTEM_CATALOG.map((d) => d.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{3}$/);
  });

  it("água quente e solar seguem a regra AR → AQ / AS; ar externo EX → AE", () => {
    for (const c of [
      "AQG",
      "AQP",
      "AQR",
      "ASG",
      "ASP",
      "ASR",
      "RAQ",
      "RAS",
      "RSV",
    ])
      expect(SYSTEM_BY_CODE[c]).toBeTruthy();
    for (const k of "SCGAT") {
      expect(SYSTEM_BY_CODE[`EX${k}`]).toBeTruthy();
      expect(SYSTEM_BY_CODE[`AE${k}`]).toBeTruthy();
    }
    expect(SYSTEM_BY_CODE.RAS.label).toMatch(/retorno de água quente solar/i);
  });

  it("lê a sigla do texto do trecho", () => {
    expect(
      systemOf("AFR - Água fria potável alimentada por válvula redutora")?.code,
    ).toBe("AFR");
    expect(systemOf("ESG")?.code).toBe("ESG");
    expect(systemOf("Água fria")).toBeNull();
    expect(systemOf("XYZ - outro")).toBeNull();
  });

  it("oferece os sistemas pela disciplina", () => {
    const ele = systemsFor("eletrica").map((d) => d.code);
    expect(ele).toContain("EAL");
    expect(ele).toContain("SDA");
    expect(ele).not.toContain("AFG");
    expect(systemsFor("incendio").map((d) => d.code)).toEqual(
      expect.arrayContaining(["HID", "SPK", "INC", "SDA"]),
    );
  });

  it("todo tipo de trecho com sistema padrão aponta para uma sigla do catálogo da sua disciplina", () => {
    for (const t of RUN_TYPES) {
      const code = defaultSystemCode(t.id, t.discipline);
      if (!code) continue;
      expect(SYSTEM_BY_CODE[code].disciplines).toContain(t.discipline);
    }
    expect(defaultSystemCode("agua-fria-pvc", "hidraulica")).toBe("AFG");
  });

  it("a etiqueta do trecho usa a sigla do sistema", () => {
    const sys = systemText(SYSTEM_BY_CODE.AFR);
    const prefix = tagPrefixFor(sys, "AF");
    expect(prefix).toBe("AFR");
    expect(nextRunTag([], prefix)).toBe("AFR-1");
    expect(tagPrefixFor("Água fria", "AF")).toBe("AF");
  });

  it("cor de impressão pela palavra-chave do sistema", () => {
    const hid = RUN_TYPES.find((t) => t.discipline === "hidraulica")!;
    const color = (code: string) =>
      runSystemColor({
        typeId: hid.id,
        system: systemText(SYSTEM_BY_CODE[code]),
      })?.label;
    expect(color("RES")).toBe("Esgoto");
    expect(color("RAP")).toBe("Águas pluviais");
    expect(color("RAF")).toBe("Água fria");
    expect(color("RAS")).toBe("Água quente");
    expect(color("RAR")).toBe("Água de reúso");
  });
});
