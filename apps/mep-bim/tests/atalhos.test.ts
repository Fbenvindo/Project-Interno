import { describe, expect, it } from "vitest";
import {
  chordOfEvent,
  normalizeShortcut,
  parseShortcutList,
  sequenceState,
  shortcutConflicts,
  shortcutIndex,
  typeLetter,
} from "../src/core/atalhos";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_BY_ID,
} from "../src/renderer/src/shell/atalhosConfig";

const ev = (
  key: string,
  m: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...m,
});

describe("atalhos do teclado", () => {
  it("normaliza letras, combinações e teclas F", () => {
    expect(normalizeShortcut(" mv ")).toBe("MV");
    expect(normalizeShortcut("ctrl + s")).toBe("Ctrl+S");
    expect(normalizeShortcut("shift+ctrl+z")).toBe("Ctrl+Shift+Z");
    expect(normalizeShortcut("f3")).toBe("F3");
    expect(normalizeShortcut("Shift+A")).toBeNull();
    expect(normalizeShortcut("ABCDE")).toBeNull();
    expect(normalizeShortcut("1")).toBeNull();
    expect(parseShortcutList("mm, dm, x1").bad).toEqual(["x1"]);
  });

  it("combinação da tecla pressionada", () => {
    expect(chordOfEvent(ev("s", { ctrlKey: true }))).toBe("Ctrl+S");
    expect(chordOfEvent(ev("Z", { ctrlKey: true, shiftKey: true }))).toBe(
      "Ctrl+Shift+Z",
    );
    expect(chordOfEvent(ev("F8"))).toBe("F8");
    expect(chordOfEvent(ev("m"))).toBeNull();
  });

  it("padrões: imagem 1 (AutoCAD) vale sobre a 2 (Revit) e não há atalhos repetidos", () => {
    expect(DEFAULT_SHORTCUTS.mover).toEqual(["M"]);
    expect(DEFAULT_SHORTCUTS.linha).toEqual(["L"]);
    expect(DEFAULT_SHORTCUTS.apagar).toEqual(["E"]);
    expect(DEFAULT_SHORTCUTS.offset).toEqual(["O"]);
    expect(DEFAULT_SHORTCUTS.copiar).toContain("CO");
    expect(DEFAULT_SHORTCUTS.visibilidade).toEqual(["VG"]);
    expect(shortcutConflicts(DEFAULT_SHORTCUTS).size).toBe(0);
    for (const list of Object.values(DEFAULT_SHORTCUTS))
      for (const s of list) expect(normalizeShortcut(s)).toBe(s);
    expect(SHORTCUT_BY_ID["aux-orto"].defaults).toEqual(["F8"]);
  });

  it("sequência digitada: executa na hora quando não há como continuar e espera quando há", () => {
    const idx = shortcutIndex(DEFAULT_SHORTCUTS);
    expect(typeLetter("", "l", idx)).toEqual({ typed: "", run: "linha" });
    expect(typeLetter("", "m", idx)).toEqual({ typed: "M", run: null }); // M (mover) ou MM / MD
    expect(sequenceState("M", idx)).toEqual({ exact: "mover", longer: true });
    expect(typeLetter("M", "m", idx)).toEqual({ typed: "", run: "espelhar" });
    expect(typeLetter("", "v", idx)).toEqual({ typed: "V", run: null });
    expect(typeLetter("V", "g", idx)).toEqual({
      typed: "",
      run: "visibilidade",
    });
    // Letra que não continua: recomeça a partir dela.
    expect(typeLetter("V", "l", idx)).toEqual({ typed: "", run: "linha" });
    expect(typeLetter("", "k", idx)).toEqual({ typed: "", run: null });
  });

  it("conflitos aparecem quando o usuário repete um atalho", () => {
    const c = shortcutConflicts({ ...DEFAULT_SHORTCUTS, circulo: ["L"] });
    expect(c.get("L")).toEqual(["linha", "circulo"]);
  });
});
