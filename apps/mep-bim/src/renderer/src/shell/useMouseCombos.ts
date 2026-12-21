// Mouse + teclado no app inteiro (Configurações › Mouse): combinações criadas pelo usuário
// (ex.: Shift + clique direito → Ocultar elemento), duplo clique para enquadrar e Tab para
// alternar entre elementos sobrepostos sob o cursor. As vistas (3D e planta) se registram aqui
// para dizer o que há sob o cursor e como enquadrar.
import { useEffect, useRef } from "react";
import {
  buttonOf,
  comboOf,
  customFor,
  hasCustom,
  modsOf,
  sameMods,
  type Gesture,
  type MouseButton,
  type Mods,
} from "../../../core/mouseBindings";
import { getPrefs } from "./prefs";

export interface MouseView {
  /** Elemento sob o cursor (o que um clique selecionaria). */
  pickAt: (x: number, y: number) => number | null;
  /** Todos os elementos sob o cursor, do de cima para o de baixo. */
  pickAll: (x: number, y: number) => number[];
  fit: () => void;
}

const views = new Map<Element, MouseView>();

/** A vista (3D ou planta) se registra com o seu elemento na tela. */
export function registerMouseView(el: Element, v: MouseView): () => void {
  views.set(el, v);
  return () => {
    if (views.get(el) === v) views.delete(el);
  };
}

function viewAt(target: EventTarget | null): MouseView | null {
  if (!(target instanceof Node)) return null;
  for (const [el, v] of views)
    if (el.isConnected && el.contains(target)) return v;
  return null;
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable);

interface Opts {
  /** Executa o comando da combinação (id dos atalhos); `under` é o elemento sob o cursor. */
  run: (command: string, under: number | null) => void;
  /** Seleção atual e troca da seleção (Tab). */
  selection: () => number[];
  select: (ids: number[]) => void;
  message: (text: string) => void;
  paused: () => boolean;
}

export function useMouseCombos(opts: Opts) {
  const ref = useRef(opts);
  ref.current = opts;
  useEffect(() => {
    let down: {
      x: number;
      y: number;
      button: MouseButton;
      mods: Mods;
      view: MouseView;
      swallow: boolean;
    } | null = null;
    let lastClick: {
      t: number;
      x: number;
      y: number;
      button: MouseButton;
      mods: Mods;
    } | null = null;
    let lastDown: {
      t: number;
      x: number;
      y: number;
      button: MouseButton;
      mods: Mods;
    } | null = null;
    let swallowContextUntil = 0;
    let pointer: { x: number; y: number; target: EventTarget | null } | null =
      null;
    let tabCycle: { x: number; y: number; list: number[]; i: number } | null =
      null;

    const near = (a: { x: number; y: number }, x: number, y: number, r = 6) =>
      Math.hypot(a.x - x, a.y - y) < r;

    const onDown = (e: PointerEvent) => {
      if (ref.current.paused()) return;
      const view = viewAt(e.target);
      const button = buttonOf(e.button);
      if (!view || !button) return;
      const mods = modsOf(e);
      const b = getPrefs().mouse.bindings;
      const now = performance.now();
      // Ajustar à janela: duplo clique da combinação de enquadrar (padrão: botão do meio).
      const fitK = comboOf(b, "enquadrar");
      if (fitK && fitK.button === button && sameMods(fitK.mods, mods)) {
        if (
          lastDown &&
          lastDown.button === button &&
          now - lastDown.t < 400 &&
          near(lastDown, e.clientX, e.clientY, 10)
        ) {
          lastDown = null;
          e.preventDefault();
          e.stopPropagation();
          if (button === "direito") swallowContextUntil = now + 1000;
          view.fit();
          return;
        }
      }
      lastDown = { t: now, x: e.clientX, y: e.clientY, button, mods };
      const swallow = hasCustom(b, button, mods);
      down = { x: e.clientX, y: e.clientY, button, mods, view, swallow };
      if (swallow) {
        // A combinação é do usuário: a vista não recebe este clique.
        e.preventDefault();
        e.stopPropagation();
        if (button === "direito") swallowContextUntil = now + 1000;
      }
    };
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY, target: e.target };
      if (down?.swallow) e.stopPropagation();
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      if (!d || buttonOf(e.button) !== d.button) return;
      down = null;
      if (!d.swallow) return;
      e.preventDefault();
      e.stopPropagation();
      if (!near(d, e.clientX, e.clientY)) return; // arrastou: não é clique
      const b = getPrefs().mouse.bindings;
      const now = performance.now();
      const isDouble =
        !!lastClick &&
        lastClick.button === d.button &&
        sameMods(lastClick.mods, d.mods) &&
        now - lastClick.t < 400 &&
        near(lastClick, e.clientX, e.clientY, 10);
      const gesture: Gesture =
        isDouble &&
        customFor(b, {
          button: d.button,
          gesture: "duplo-clique",
          mods: d.mods,
        })
          ? "duplo-clique"
          : "clique";
      lastClick =
        gesture === "duplo-clique"
          ? null
          : {
              t: now,
              x: e.clientX,
              y: e.clientY,
              button: d.button,
              mods: d.mods,
            };
      const c = customFor(b, { button: d.button, gesture, mods: d.mods });
      if (c) ref.current.run(c.command, d.view.pickAt(e.clientX, e.clientY));
    };
    const onContext = (e: MouseEvent) => {
      if (performance.now() < swallowContextUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Tab: alterna entre os elementos sobrepostos sob o cursor (Shift+Tab volta).
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Tab" ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        typing(e.target) ||
        ref.current.paused() ||
        !pointer
      )
        return;
      const view = viewAt(pointer.target);
      if (!view) return;
      const { x, y } = pointer;
      const list =
        tabCycle && near(tabCycle, x, y, 3)
          ? tabCycle.list
          : view.pickAll(x, y);
      if (!list.length) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = ref.current.selection();
      const at =
        tabCycle && near(tabCycle, x, y, 3)
          ? tabCycle.i
          : cur.length === 1
            ? list.indexOf(cur[0])
            : -1;
      const i = (at + (e.shiftKey ? -1 : 1) + list.length) % list.length;
      tabCycle = { x, y, list, i };
      ref.current.select([list[i]]);
      ref.current.message(
        `Tab: elemento ${i + 1} de ${list.length} sob o cursor (Shift+Tab volta).`,
      );
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("contextmenu", onContext, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("contextmenu", onContext, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
}
