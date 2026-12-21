// Botões do mouse (Configurações › Mouse): o que cada botão faz, com Ctrl/Shift/Alt, e as
// combinações criadas pelo usuário (mouse + teclado → um comando). Só as regras puras: as vistas
// (3D e planta) consultam estas funções ao tratar o clique ou o arrasto.

export type MouseButton = "esquerdo" | "meio" | "direito";
export type Gesture = "clique" | "duplo-clique" | "arrastar";

export interface Mods {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

export interface MouseCombo {
  button: MouseButton;
  gesture: Gesture;
  mods: Mods;
}

/** Funções do próprio app, cada uma com a sua combinação (editável). */
export type MouseFn =
  | "adicionar-selecao"
  | "remover-selecao"
  | "alternar-selecao"
  | "selecionar-vinculo"
  | "mover-arrastar"
  | "copiar-arrastar"
  | "deslocar"
  | "girar-3d"
  | "enquadrar"
  | "menu-contexto";

export interface MouseFnDef {
  fn: MouseFn;
  label: string;
  hint: string;
  /** Gesto da função (fixo) e botões possíveis. */
  gesture: Gesture;
  buttons: MouseButton[];
  /** Aceita Ctrl/Shift/Alt. */
  mods: boolean;
  /** null: desligada. */
  def: MouseCombo | null;
}

const NO: Mods = { ctrl: false, shift: false, alt: false };
const c = (
  button: MouseButton,
  gesture: Gesture,
  mods: Partial<Mods> = {},
): MouseCombo => ({ button, gesture, mods: { ...NO, ...mods } });

export const MOUSE_FNS: MouseFnDef[] = [
  {
    fn: "adicionar-selecao",
    label: "Adicionar à seleção",
    hint: "Clique (ou janela) soma os elementos à seleção.",
    gesture: "clique",
    buttons: ["esquerdo"],
    mods: true,
    def: c("esquerdo", "clique", { ctrl: true }),
  },
  {
    fn: "remover-selecao",
    label: "Remover da seleção",
    hint: "Clique (ou janela) tira os elementos da seleção.",
    gesture: "clique",
    buttons: ["esquerdo"],
    mods: true,
    def: c("esquerdo", "clique", { shift: true }),
  },
  {
    fn: "alternar-selecao",
    label: "Alternar na seleção",
    hint: "Clique tira o elemento se já estiver selecionado, senão soma.",
    gesture: "clique",
    buttons: ["esquerdo"],
    mods: true,
    def: null,
  },
  {
    fn: "selecionar-vinculo",
    label: "Selecionar só o elemento do IFC vinculado",
    hint: "Num IFC vinculado (bloco), seleciona só o elemento para ver as propriedades.",
    gesture: "clique",
    buttons: ["esquerdo"],
    mods: true,
    def: c("esquerdo", "clique", { alt: true }),
  },
  {
    fn: "mover-arrastar",
    label: "Mover arrastando",
    hint: "Arrastar sobre um ponto ou trecho move junto com o que está ligado a ele.",
    gesture: "arrastar",
    buttons: ["direito", "esquerdo"],
    mods: true,
    def: c("direito", "arrastar"),
  },
  {
    fn: "copiar-arrastar",
    label: "Copiar arrastando",
    hint: "Arrastar sobre um elemento cria uma cópia no ponto em que soltar.",
    gesture: "arrastar",
    buttons: ["esquerdo", "direito"],
    mods: true,
    def: c("esquerdo", "arrastar", { ctrl: true }),
  },
  {
    fn: "deslocar",
    label: "Deslocar a vista (pan)",
    hint: "Arrastar desloca a planta e o 3D.",
    gesture: "arrastar",
    buttons: ["meio", "direito"],
    mods: false,
    def: c("meio", "arrastar"),
  },
  {
    fn: "girar-3d",
    label: "Girar a vista 3D",
    hint: "Arrastar gira em volta do modelo.",
    gesture: "arrastar",
    buttons: ["direito", "meio"],
    mods: false,
    def: c("direito", "arrastar"),
  },
  {
    fn: "enquadrar",
    label: "Ajustar à janela (enquadrar)",
    hint: "Mostra o modelo inteiro.",
    gesture: "duplo-clique",
    buttons: ["meio", "direito"],
    mods: true,
    def: c("meio", "duplo-clique"),
  },
  {
    fn: "menu-contexto",
    label: "Menu de ocultar/isolar",
    hint: "Clique sem arrastar sobre um elemento abre o menu.",
    gesture: "clique",
    buttons: ["direito", "meio"],
    mods: true,
    def: c("direito", "clique"),
  },
];

export const MOUSE_FN_BY_ID: Record<MouseFn, MouseFnDef> = Object.fromEntries(
  MOUSE_FNS.map((d) => [d.fn, d]),
) as Record<MouseFn, MouseFnDef>;

/** Combinação criada pelo usuário: executa um comando (id do atalho do teclado). */
export interface CustomMouseBinding {
  combo: MouseCombo;
  command: string;
}

export interface MouseBindings {
  /** Combinação de cada função (ausente: o padrão; null: desligada). */
  fns: Partial<Record<MouseFn, MouseCombo | null>>;
  custom: CustomMouseBinding[];
}

export const DEFAULT_MOUSE_BINDINGS: MouseBindings = { fns: {}, custom: [] };

export function comboOf(b: MouseBindings, fn: MouseFn): MouseCombo | null {
  return fn in b.fns ? (b.fns[fn] ?? null) : MOUSE_FN_BY_ID[fn].def;
}

export const sameMods = (a: Mods, b: Mods) =>
  a.ctrl === b.ctrl && a.shift === b.shift && a.alt === b.alt;
export const sameCombo = (a: MouseCombo, b: MouseCombo) =>
  a.button === b.button && a.gesture === b.gesture && sameMods(a.mods, b.mods);

export function modsOf(e: {
  ctrlKey: boolean;
  metaKey?: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): Mods {
  return { ctrl: e.ctrlKey || !!e.metaKey, shift: e.shiftKey, alt: e.altKey };
}

export const buttonOf = (n: number): MouseButton | null =>
  n === 0 ? "esquerdo" : n === 1 ? "meio" : n === 2 ? "direito" : null;

const BUTTON_LABEL: Record<MouseButton, string> = {
  esquerdo: "botão esquerdo",
  meio: "botão do meio",
  direito: "botão direito",
};
const GESTURE_LABEL: Record<Gesture, string> = {
  clique: "clique",
  "duplo-clique": "duplo clique",
  arrastar: "arrastar",
};

/** "Ctrl + Shift + arrastar com o botão direito". */
export function comboText(k: MouseCombo | null): string {
  if (!k) return "desligada";
  const m = [
    k.mods.ctrl && "Ctrl",
    k.mods.shift && "Shift",
    k.mods.alt && "Alt",
  ].filter(Boolean) as string[];
  const g =
    k.gesture === "arrastar"
      ? `arrastar com o ${BUTTON_LABEL[k.button]}`
      : `${GESTURE_LABEL[k.gesture]} do ${BUTTON_LABEL[k.button]}`;
  return [...m, g].join(" + ");
}

/** Clique de seleção (botão esquerdo): o que fazer com o elemento, pelas teclas seguradas. */
export type PickMode =
  | "substituir"
  | "adicionar"
  | "remover"
  | "alternar"
  | "vinculo";

export function pickModeOf(b: MouseBindings, mods: Mods): PickMode {
  if (!mods.ctrl && !mods.shift && !mods.alt) return "substituir";
  const pairs: [MouseFn, PickMode][] = [
    ["adicionar-selecao", "adicionar"],
    ["remover-selecao", "remover"],
    ["alternar-selecao", "alternar"],
    ["selecionar-vinculo", "vinculo"],
  ];
  for (const [fn, mode] of pairs) {
    const k = comboOf(b, fn);
    if (k && k.button === "esquerdo" && sameMods(k.mods, mods)) return mode;
  }
  // Teclas sem função: soma (como antes), para não perder a seleção por engano.
  return "adicionar";
}

/** Aplica o modo à seleção atual (ids do clique ou da janela). */
export function applyPick(
  cur: number[],
  ids: number[],
  mode: PickMode,
): number[] {
  if (mode === "substituir" || mode === "vinculo") return ids;
  const set = new Set(ids);
  if (mode === "remover") return cur.filter((x) => !set.has(x));
  if (mode === "adicionar") return [...new Set([...cur, ...ids])];
  const all = ids.every((x) => cur.includes(x));
  return all ? cur.filter((x) => !set.has(x)) : [...new Set([...cur, ...ids])];
}

/** Arrasto que começa sobre um elemento: mover, copiar ou nada (segue o comportamento da vista). */
export function dragOnElement(
  b: MouseBindings,
  button: MouseButton,
  mods: Mods,
): "mover" | "copiar" | null {
  const cp = comboOf(b, "copiar-arrastar");
  if (cp && cp.button === button && sameMods(cp.mods, mods)) return "copiar";
  const mv = comboOf(b, "mover-arrastar");
  if (mv && mv.button === button && sameMods(mv.mods, mods)) return "mover";
  return null;
}

/** Botões de deslocar e girar no 3D (o que sobrar dos dois fica sem função). */
export function navButtons(b: MouseBindings): {
  pan: MouseButton | null;
  orbit: MouseButton | null;
} {
  const pan = comboOf(b, "deslocar")?.button ?? null;
  let orbit = comboOf(b, "girar-3d")?.button ?? null;
  if (orbit === pan) orbit = null;
  return { pan, orbit };
}

/** Combinação personalizada (ou função de clique do app tratada fora das vistas) para o gesto. */
export function customFor(
  b: MouseBindings,
  k: MouseCombo,
): CustomMouseBinding | null {
  return b.custom.find((x) => sameCombo(x.combo, k)) ?? null;
}

/** Há alguma combinação personalizada com este botão e estas teclas (qualquer gesto)? */
export function hasCustom(
  b: MouseBindings,
  button: MouseButton,
  mods: Mods,
): boolean {
  return b.custom.some(
    (x) => x.combo.button === button && sameMods(x.combo.mods, mods),
  );
}

/**
 * Funções do app que já usam o mesmo botão e as mesmas teclas (a personalizada tem prioridade
 * e as substitui). Navegação embutida do 3D: Shift + meio gira e Ctrl/Shift + direito desloca.
 */
export function clashes(b: MouseBindings, k: MouseCombo): string[] {
  const out: string[] = [];
  for (const d of MOUSE_FNS) {
    const own = comboOf(b, d.fn);
    if (own && own.button === k.button && sameMods(own.mods, k.mods))
      out.push(d.label);
  }
  const none = !k.mods.ctrl && !k.mods.shift && !k.mods.alt;
  if (k.button === "esquerdo" && none)
    out.push("Selecionar / janela de seleção");
  return [...new Set(out)];
}

const ON_ELEMENT = new Set<MouseFn>(["mover-arrastar", "copiar-arrastar"]);
const NAV = new Set<MouseFn>(["deslocar", "girar-3d"]);

/** Funções do app com a mesma combinação entre si (ex.: duas no Ctrl + clique esquerdo). */
export function fnConflicts(b: MouseBindings): [MouseFn, MouseFn][] {
  const out: [MouseFn, MouseFn][] = [];
  for (let i = 0; i < MOUSE_FNS.length; i++)
    for (let j = i + 1; j < MOUSE_FNS.length; j++) {
      const [fi, fj] = [MOUSE_FNS[i].fn, MOUSE_FNS[j].fn];
      // Arrastar sobre um elemento (mover, copiar) e no vazio (deslocar, girar) convivem.
      if (
        (ON_ELEMENT.has(fi) && NAV.has(fj)) ||
        (ON_ELEMENT.has(fj) && NAV.has(fi))
      )
        continue;
      const x = comboOf(b, fi);
      const y = comboOf(b, fj);
      if (x && y && sameCombo(x, y)) out.push([fi, fj]);
    }
  // Deslocar e girar no mesmo botão.
  const nb = comboOf(b, "deslocar");
  const ob = comboOf(b, "girar-3d");
  if (
    nb &&
    ob &&
    nb.button === ob.button &&
    !out.some(([a, c2]) => a === "deslocar" && c2 === "girar-3d")
  )
    out.push(["deslocar", "girar-3d"]);
  return out;
}
