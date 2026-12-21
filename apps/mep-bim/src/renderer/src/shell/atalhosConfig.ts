// Comandos que podem ter atalho do teclado e os atalhos padrão. Base: os atalhos do AutoCAD
// (letras e teclas F) e os do Revit (duas letras e Ctrl); quando o mesmo comando aparece nos
// dois, vale o do AutoCAD (ex.: Mover = M, não MV; Linha = L, não LI). As combinações com Ctrl
// (Ctrl+S, Ctrl+Z…) são mantidas junto, por serem o padrão do Windows.
import { useSyncExternalStore } from "react";
import { effectiveShortcuts, type ShortcutMap } from "../../../core/atalhos";
import type { DraftCmd } from "../desenho/useDraftTool";
import type { ArchKind } from "../../../core/arch";
import type { IsolateField } from "../../../core/visibility";
import type { ActionId, ToolSpec } from "./ribbonConfig";

export type AidKey = "snapOn" | "ortho" | "stepOn" | "polar" | "track";

export type ShortcutTarget =
  | { action: ActionId }
  | { tool: ToolSpec }
  | { aid: AidKey }
  | {
      vis: { op: "hide" | "isolate"; field: IsolateField } | { op: "show-all" };
    }
  | { special: "atalhos" | "voo" };

export interface ShortcutCommand {
  id: string;
  label: string;
  group: string;
  target: ShortcutTarget;
  defaults: string[];
}

const draw = (cmd: DraftCmd): ShortcutTarget => ({
  tool: { kind: "desenho", cmd },
});
const arq = (elem: ArchKind, structural = false): ShortcutTarget => ({
  tool: { kind: "arq", elem, ...(structural ? { structural } : {}) },
});

export const SHORTCUT_COMMANDS: ShortcutCommand[] = [
  // Arquivo
  {
    id: "novo",
    label: "Novo projeto",
    group: "Arquivo",
    target: { action: "abrirIfc" },
    defaults: ["N"],
  },
  {
    id: "abrir",
    label: "Abrir projeto",
    group: "Arquivo",
    target: { action: "abrirProjeto" },
    defaults: ["Ctrl+O"],
  },
  {
    id: "salvar",
    label: "Salvar",
    group: "Arquivo",
    target: { action: "salvarProjeto" },
    defaults: ["Q", "Ctrl+S"],
  },
  {
    id: "salvar-como",
    label: "Salvar como",
    group: "Arquivo",
    target: { action: "salvarProjetoComo" },
    defaults: ["Ctrl+Shift+S"],
  },
  {
    id: "exportar-ifc",
    label: "Exportar IFC",
    group: "Arquivo",
    target: { action: "exportarIfc" },
    defaults: [],
  },
  {
    id: "ajuda",
    label: "Ajuda: lista de atalhos",
    group: "Arquivo",
    target: { special: "atalhos" },
    defaults: ["F1"],
  },
  // Auxílios de desenho (teclas F)
  {
    id: "aux-encaixe",
    label: "Liga/desliga encaixe a objetos",
    group: "Auxílios de desenho",
    target: { aid: "snapOn" },
    defaults: ["F3"],
  },
  {
    id: "aux-orto",
    label: "Liga/desliga ortogonal",
    group: "Auxílios de desenho",
    target: { aid: "ortho" },
    defaults: ["F8"],
  },
  {
    id: "aux-passo",
    label: "Liga/desliga passo",
    group: "Auxílios de desenho",
    target: { aid: "stepOn" },
    defaults: ["F9"],
  },
  {
    id: "aux-polar",
    label: "Liga/desliga rastreamento polar",
    group: "Auxílios de desenho",
    target: { aid: "polar" },
    defaults: ["F10"],
  },
  {
    id: "aux-rastreamento",
    label: "Liga/desliga rastreamento de objeto",
    group: "Auxílios de desenho",
    target: { aid: "track" },
    defaults: ["F11"],
  },
  // Desenho e anotação
  {
    id: "linha",
    label: "Linha",
    group: "Desenho",
    target: draw("linha"),
    defaults: ["L"],
  },
  {
    id: "arco",
    label: "Arco",
    group: "Desenho",
    target: draw("arco"),
    defaults: ["A"],
  },
  {
    id: "circulo",
    label: "Círculo",
    group: "Desenho",
    target: draw("circulo"),
    defaults: ["C"],
  },
  {
    id: "elipse",
    label: "Elipse",
    group: "Desenho",
    target: draw("elipse"),
    defaults: [],
  },
  {
    id: "retangulo",
    label: "Retângulo",
    group: "Desenho",
    target: draw("retangulo"),
    defaults: [],
  },
  {
    id: "poligonal",
    label: "Poligonal",
    group: "Desenho",
    target: draw("poligonal"),
    defaults: [],
  },
  {
    id: "texto",
    label: "Texto",
    group: "Desenho",
    target: draw("texto"),
    defaults: ["T"],
  },
  {
    id: "cota-ortogonal",
    label: "Cota ortogonal",
    group: "Desenho",
    target: draw("cota-ortogonal"),
    defaults: [],
  },
  {
    id: "cota-inclinada",
    label: "Cota inclinada",
    group: "Desenho",
    target: draw("cota-inclinada"),
    defaults: [],
  },
  {
    id: "cota-sequencia",
    label: "Cota em sequência",
    group: "Desenho",
    target: draw("cota-sequencia"),
    defaults: [],
  },
  {
    id: "cota-angular",
    label: "Cota angular",
    group: "Desenho",
    target: draw("cota-angular"),
    defaults: [],
  },
  {
    id: "tag",
    label: "TAG de equipamento",
    group: "Desenho",
    target: draw("tag"),
    defaults: [],
  },
  // Arquitetura e estrutura
  {
    id: "parede",
    label: "Parede",
    group: "Construção",
    target: arq("parede"),
    defaults: ["WA"],
  },
  {
    id: "porta",
    label: "Porta",
    group: "Construção",
    target: arq("porta"),
    defaults: ["DR"],
  },
  {
    id: "janela",
    label: "Janela",
    group: "Construção",
    target: arq("janela"),
    defaults: ["WN"],
  },
  {
    id: "pilar",
    label: "Pilar estrutural",
    group: "Construção",
    target: arq("pilar"),
    defaults: ["CL"],
  },
  {
    id: "viga",
    label: "Viga",
    group: "Construção",
    target: arq("viga"),
    defaults: [],
  },
  {
    id: "laje",
    label: "Piso / laje",
    group: "Construção",
    target: arq("laje"),
    defaults: [],
  },
  // Edição
  {
    id: "desfazer",
    label: "Desfazer",
    group: "Edição",
    target: { action: "desfazer" },
    defaults: ["Ctrl+Z"],
  },
  {
    id: "refazer",
    label: "Refazer",
    group: "Edição",
    target: { action: "refazer" },
    defaults: ["Ctrl+Y", "Ctrl+Shift+Z"],
  },
  {
    id: "recortar",
    label: "Recortar",
    group: "Edição",
    target: draw("recortar"),
    defaults: ["Ctrl+X"],
  },
  {
    id: "copiar",
    label: "Copiar",
    group: "Edição",
    target: draw("copiar"),
    defaults: ["CO", "Ctrl+C"],
  },
  {
    id: "colar",
    label: "Colar",
    group: "Edição",
    target: draw("colar"),
    defaults: ["Ctrl+V"],
  },
  {
    id: "selecionar",
    label: "Modificar (selecionar)",
    group: "Edição",
    target: { tool: { kind: "propriedades" } },
    defaults: ["MD"],
  },
  {
    id: "mover",
    label: "Mover",
    group: "Edição",
    target: draw("mover"),
    defaults: ["M"],
  },
  {
    id: "apagar",
    label: "Apagar",
    group: "Edição",
    target: draw("apagar"),
    defaults: ["E"],
  },
  {
    id: "alinhar",
    label: "Alinhar",
    group: "Edição",
    target: draw("alinhar"),
    defaults: ["AL"],
  },
  {
    id: "offset",
    label: "Offset (deslocamento)",
    group: "Edição",
    target: draw("offset"),
    defaults: ["O"],
  },
  {
    id: "espelhar",
    label: "Espelhar",
    group: "Edição",
    target: draw("espelhar"),
    defaults: ["MM", "DM"],
  },
  {
    id: "rotacionar",
    label: "Rotacionar",
    group: "Edição",
    target: draw("rotacionar"),
    defaults: ["RO"],
  },
  {
    id: "estender",
    label: "Aparar / estender",
    group: "Edição",
    target: draw("estender"),
    defaults: ["TR"],
  },
  {
    id: "matriz",
    label: "Matriz",
    group: "Edição",
    target: draw("matriz"),
    defaults: ["AR"],
  },
  {
    id: "conectar",
    label: "Conectar",
    group: "Edição",
    target: draw("conectar"),
    defaults: [],
  },
  {
    id: "desvio",
    label: "Desvio",
    group: "Edição",
    target: draw("desvio"),
    defaults: [],
  },
  {
    id: "grupos",
    label: "Grupos",
    group: "Edição",
    target: { tool: { kind: "grupos" } },
    defaults: ["G"],
  },
  {
    id: "propriedades",
    label: "Propriedades",
    group: "Edição",
    target: { action: "propriedades" },
    defaults: ["PP"],
  },
  // Visualização
  {
    id: "enquadrar",
    label: "Zoom para ajustar (enquadrar)",
    group: "Visualização",
    target: { action: "enquadrar" },
    defaults: ["Z"],
  },
  {
    id: "vista-planta",
    label: "Planta",
    group: "Visualização",
    target: { action: "vistaPlanta" },
    defaults: [],
  },
  {
    id: "vista-3d",
    label: "Vista 3D",
    group: "Visualização",
    target: { action: "vista3d" },
    defaults: [],
  },
  {
    id: "modo-voo",
    label: "Modo de voo (3D): W/A/S/D, Q/E",
    group: "Visualização",
    target: { special: "voo" },
    defaults: [],
  },
  {
    id: "visibilidade",
    label: "Visibilidade geral",
    group: "Visualização",
    target: { tool: { kind: "visibilidade" } },
    defaults: ["VG"],
  },
  {
    id: "ocultar-elemento",
    label: "Ocultar elemento (na vista)",
    group: "Visualização",
    target: { vis: { op: "hide", field: "elements" } },
    defaults: ["HH", "EH"],
  },
  {
    id: "isolar-elemento",
    label: "Isolar elemento",
    group: "Visualização",
    target: { vis: { op: "isolate", field: "elements" } },
    defaults: ["HI"],
  },
  {
    id: "ocultar-sistema",
    label: "Ocultar sistema",
    group: "Visualização",
    target: { vis: { op: "hide", field: "systems" } },
    defaults: [],
  },
  {
    id: "isolar-sistema",
    label: "Isolar sistema",
    group: "Visualização",
    target: { vis: { op: "isolate", field: "systems" } },
    defaults: [],
  },
  {
    id: "ocultar-disciplina",
    label: "Ocultar categoria (disciplina)",
    group: "Visualização",
    target: { vis: { op: "hide", field: "disciplines" } },
    defaults: ["HC"],
  },
  {
    id: "isolar-disciplina",
    label: "Isolar categoria (disciplina)",
    group: "Visualização",
    target: { vis: { op: "isolate", field: "disciplines" } },
    defaults: ["IC"],
  },
  {
    id: "mostrar-tudo",
    label: "Reinicializar ocultar/isolar (mostrar tudo)",
    group: "Visualização",
    target: { vis: { op: "show-all" } },
    defaults: ["HR"],
  },
  {
    id: "corte-selecao",
    label: "Corte pela seleção",
    group: "Visualização",
    target: draw("corte-selecao"),
    defaults: [],
  },
  {
    id: "corte-linha",
    label: "Corte por linha",
    group: "Visualização",
    target: draw("corte-linha"),
    defaults: [],
  },
  {
    id: "ampliacao",
    label: "Ampliação",
    group: "Visualização",
    target: draw("ampliacao"),
    defaults: [],
  },
  {
    id: "medir-distancia",
    label: "Medir distância",
    group: "Visualização",
    target: draw("medir-distancia"),
    defaults: [],
  },
  {
    id: "medir-area",
    label: "Medir área",
    group: "Visualização",
    target: draw("medir-area"),
    defaults: [],
  },
];

export const SHORTCUT_BY_ID: Record<string, ShortcutCommand> =
  Object.fromEntries(SHORTCUT_COMMANDS.map((c) => [c.id, c]));
export const DEFAULT_SHORTCUTS: ShortcutMap = Object.fromEntries(
  SHORTCUT_COMMANDS.map((c) => [c.id, c.defaults]),
);

// ---- Atalhos do usuário (salvos neste computador) ---------------------------------------

const KEY = "smarteasybim.atalhos";
let overrides: ShortcutMap = load();
let current: ShortcutMap = effectiveShortcuts(DEFAULT_SHORTCUTS, overrides);
const listeners = new Set<() => void>();

function load(): ShortcutMap {
  try {
    const raw = localStorage.getItem(KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== "object") return {};
    return Object.fromEntries(
      Object.entries(o).filter(
        ([id, v]) =>
          SHORTCUT_BY_ID[id] &&
          Array.isArray(v) &&
          v.every((s) => typeof s === "string"),
      ),
    ) as ShortcutMap;
  } catch {
    return {};
  }
}

/** Grava os atalhos (só o que difere do padrão). */
export function setShortcuts(map: ShortcutMap) {
  const diff: ShortcutMap = {};
  for (const c of SHORTCUT_COMMANDS) {
    const v = map[c.id] ?? c.defaults;
    if (v.join(",") !== c.defaults.join(",")) diff[c.id] = v;
  }
  overrides = diff;
  current = effectiveShortcuts(DEFAULT_SHORTCUTS, overrides);
  try {
    localStorage.setItem(KEY, JSON.stringify(diff));
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
  listeners.forEach((l) => l());
}

export function getShortcuts(): ShortcutMap {
  return current;
}

export function useShortcuts(): ShortcutMap {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
