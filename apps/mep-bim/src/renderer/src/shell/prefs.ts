// Preferências do app neste computador (Configurações): unidade de desenho, mouse e impressão.
// Os demais pontos de configuração (tema, cores, auxílios de desenho, cache, atalhos) têm o
// próprio armazenamento e aparecem juntos na janela Configurações.
import { useSyncExternalStore } from "react";
import { setLengthFormat, type LengthUnit } from "../../../core/lengthFormat";
import { DEFAULT_MOUSE_BINDINGS, type MouseBindings } from "../../../core/mouseBindings";

export interface MousePrefs {
  /** Rolagem invertida (para a frente afasta). */
  invertWheel: boolean;
  /** Velocidade do zoom pela rolagem (1 = normal). */
  zoomSpeed: number;
  /** O que cada botão faz (com Ctrl/Shift/Alt) e as combinações criadas pelo usuário. */
  bindings: MouseBindings;
  /** Velocidade do modo de voo (m/s). */
  flySpeed: number;
}

export interface PrintPrefs {
  /** Impressora padrão (null: a padrão do sistema). */
  printer: string | null;
  color: boolean;
  copies: number;
  /** Mostrar a janela de impressão do sistema (desligado: imprime direto na impressora padrão). */
  dialog: boolean;
}

export interface AppPrefs {
  unit: LengthUnit;
  /** Casas decimais das cotas (null: padrão da unidade). */
  dimDecimals: number | null;
  mouse: MousePrefs;
  print: PrintPrefs;
}

export const DEFAULT_PREFS: AppPrefs = {
  unit: "m",
  dimDecimals: null,
  mouse: { invertWheel: false, zoomSpeed: 1, bindings: DEFAULT_MOUSE_BINDINGS, flySpeed: 3 },
  print: { printer: null, color: true, copies: 1, dialog: true },
};

const KEY = "smarteasybim.preferencias";

function load(): AppPrefs {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!o || typeof o !== "object") return DEFAULT_PREFS;
    return {
      unit:
        o.unit === "mm" || o.unit === "cm" || o.unit === "m"
          ? o.unit
          : DEFAULT_PREFS.unit,
      dimDecimals:
        typeof o.dimDecimals === "number" &&
        o.dimDecimals >= 0 &&
        o.dimDecimals <= 4
          ? o.dimDecimals
          : null,
      mouse: loadMouse(o.mouse),
      print: { ...DEFAULT_PREFS.print, ...(o.print ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadMouse(m: unknown): MousePrefs {
  const o = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
  const b = (o.bindings && typeof o.bindings === "object" ? o.bindings : {}) as Partial<MouseBindings>;
  const fns = { ...(b.fns && typeof b.fns === "object" ? b.fns : {}) } as MouseBindings["fns"];
  // Versão anterior: "girar com o botão do meio" e "duplo clique do meio enquadra".
  if (o.orbit === "meio" && !("girar-3d" in fns)) {
    fns["girar-3d"] = { button: "meio", gesture: "arrastar", mods: { ctrl: false, shift: false, alt: false } };
    fns.deslocar = { button: "direito", gesture: "arrastar", mods: { ctrl: false, shift: false, alt: false } };
  }
  if (o.dblMiddleFit === false && !("enquadrar" in fns)) fns.enquadrar = null;
  return {
    invertWheel: o.invertWheel === true,
    zoomSpeed: typeof o.zoomSpeed === "number" && o.zoomSpeed > 0 ? o.zoomSpeed : 1,
    flySpeed: typeof o.flySpeed === "number" && o.flySpeed > 0 ? o.flySpeed : 3,
    bindings: { fns, custom: Array.isArray(b.custom) ? b.custom.filter((x) => x && x.combo && typeof x.command === "string") : [] },
  };
}

let current = load();
setLengthFormat({ unit: current.unit, dimDecimals: current.dimDecimals });
const listeners = new Set<() => void>();

export function getPrefs(): AppPrefs {
  return current;
}

export function setPrefs(fn: (p: AppPrefs) => AppPrefs) {
  current = fn(current);
  setLengthFormat({ unit: current.unit, dimDecimals: current.dimDecimals });
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
  listeners.forEach((l) => l());
}

export function usePrefs(): AppPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
