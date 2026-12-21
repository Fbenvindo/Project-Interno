import { describe, expect, it } from "vitest";
import {
  applyPick,
  clashes,
  comboOf,
  customFor,
  DEFAULT_MOUSE_BINDINGS,
  dragOnElement,
  fnConflicts,
  hasCustom,
  navButtons,
  pickModeOf,
  type MouseBindings,
  type Mods,
} from "../src/core/mouseBindings";

const M = (m: Partial<Mods> = {}): Mods => ({
  ctrl: false,
  shift: false,
  alt: false,
  ...m,
});
const B = DEFAULT_MOUSE_BINDINGS;

describe("botões do mouse", () => {
  it("padrão como no Revit: Ctrl adiciona, Shift remove, Alt seleciona só o elemento do vínculo", () => {
    expect(pickModeOf(B, M())).toBe("substituir");
    expect(pickModeOf(B, M({ ctrl: true }))).toBe("adicionar");
    expect(pickModeOf(B, M({ shift: true }))).toBe("remover");
    expect(pickModeOf(B, M({ alt: true }))).toBe("vinculo");
    expect(applyPick([1, 2], [3], "adicionar")).toEqual([1, 2, 3]);
    expect(applyPick([1, 2, 3], [2], "remover")).toEqual([1, 3]);
    expect(applyPick([1, 2], [2], "alternar")).toEqual([1]);
    expect(applyPick([1], [2], "alternar")).toEqual([1, 2]);
    expect(applyPick([1], [5], "substituir")).toEqual([5]);
  });

  it("arrastar sobre elemento: direito move, Ctrl + esquerdo copia", () => {
    expect(dragOnElement(B, "direito", M())).toBe("mover");
    expect(dragOnElement(B, "esquerdo", M({ ctrl: true }))).toBe("copiar");
    expect(dragOnElement(B, "esquerdo", M())).toBeNull();
    expect(navButtons(B)).toEqual({ pan: "meio", orbit: "direito" });
    expect(comboOf(B, "enquadrar")).toMatchObject({
      button: "meio",
      gesture: "duplo-clique",
    });
    expect(fnConflicts(B)).toEqual([]);
  });

  it("funções editáveis: trocar teclas e botões", () => {
    const b: MouseBindings = {
      fns: {
        "adicionar-selecao": {
          button: "esquerdo",
          gesture: "clique",
          mods: M({ shift: true }),
        },
        "remover-selecao": null,
        deslocar: { button: "direito", gesture: "arrastar", mods: M() },
        "girar-3d": { button: "meio", gesture: "arrastar", mods: M() },
      },
      custom: [],
    };
    expect(pickModeOf(b, M({ shift: true }))).toBe("adicionar");
    expect(navButtons(b)).toEqual({ pan: "direito", orbit: "meio" });
    const clash: MouseBindings = {
      fns: {
        "alternar-selecao": {
          button: "esquerdo",
          gesture: "clique",
          mods: M({ ctrl: true }),
        },
      },
      custom: [],
    };
    expect(fnConflicts(clash)).toEqual([
      ["adicionar-selecao", "alternar-selecao"],
    ]);
  });

  it("combinações criadas pelo usuário (mouse + teclado)", () => {
    const k = {
      button: "direito" as const,
      gesture: "clique" as const,
      mods: M({ shift: true }),
    };
    const b: MouseBindings = {
      fns: {},
      custom: [{ combo: k, command: "ocultar-elemento" }],
    };
    expect(customFor(b, k)?.command).toBe("ocultar-elemento");
    expect(customFor(b, { ...k, gesture: "duplo-clique" })).toBeNull();
    expect(hasCustom(b, "direito", M({ shift: true }))).toBe(true);
    expect(hasCustom(b, "direito", M())).toBe(false);
    expect(clashes(B, k)).toEqual([]);
    expect(
      clashes(B, {
        button: "esquerdo",
        gesture: "clique",
        mods: M({ ctrl: true }),
      }),
    ).toContain("Adicionar à seleção");
  });
});
