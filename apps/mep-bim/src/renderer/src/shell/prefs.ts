// Preferências do app neste computador (Configurações): unidade de desenho, mouse e impressão.
// Os demais pontos de configuração (tema, cores, auxílios de desenho, cache, atalhos) têm o
// próprio armazenamento e aparecem juntos na janela Configurações.
import { useSyncExternalStore } from "react";
import { setLengthFormat, type LengthUnit } from "../../../core/lengthFormat";

export interface MousePrefs {
  /** Botão que gira a vista 3D (o outro, entre meio e direito, desloca). */
  orbit: "direito" | "meio";
  /** Rolagem invertida (para a frente afasta). */
  invertWheel: boolean;
  /** Velocidade do zoom pela rolagem (1 = normal). */
  zoomSpeed: number;
  /** Duplo clique no botão do meio enquadra tudo (como no CAD). */
  dblMiddleFit: boolean;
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
  mouse: {
    orbit: "direito",
    invertWheel: false,
    zoomSpeed: 1,
    dblMiddleFit: true,
  },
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
      mouse: { ...DEFAULT_PREFS.mouse, ...(o.mouse ?? {}) },
      print: { ...DEFAULT_PREFS.print, ...(o.print ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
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
