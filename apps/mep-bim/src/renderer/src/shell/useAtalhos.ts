// Teclado do app inteiro: letras digitadas formam a sequência do atalho (como no CAD: "L",
// "MV"…) e combinações (Ctrl+S, F3…) executam na hora. Uma sequência que também começa outra
// mais longa (ex.: "M" e "MM") espera um instante, Enter ou Espaço. Esc limpa a sequência.
import { useEffect, useRef, useState } from "react";
import { chordOfEvent, shortcutIndex, typeLetter } from "../../../core/atalhos";
import {
  getShortcuts,
  SHORTCUT_BY_ID,
  type ShortcutCommand,
} from "./atalhosConfig";

/** Tempo de espera, numa sequência que pode continuar, antes de executar (ms). */
export const SEQUENCE_WAIT_MS = 750;

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable);

interface Opts {
  /** Executa o comando. */
  run: (cmd: ShortcutCommand) => void;
  /** Letras e combinações desligadas (ex.: no editor de elementos). As teclas F continuam. */
  paused: () => boolean;
}

/** Instala o teclado de atalhos e devolve a sequência sendo digitada (para mostrar na tela). */
export function useAtalhos({ run, paused }: Opts): string {
  const [typed, setTyped] = useState("");
  const ref = useRef({
    run,
    paused,
    typed: "",
    timer: 0 as ReturnType<typeof setTimeout> | 0,
  });
  ref.current.run = run;
  ref.current.paused = paused;
  useEffect(() => {
    const st = ref.current;
    const set = (s: string) => {
      st.typed = s;
      setTyped(s);
    };
    const clearTimer = () => {
      if (st.timer) clearTimeout(st.timer);
      st.timer = 0;
    };
    const exec = (id: string | null) => {
      clearTimer();
      set("");
      const cmd = id ? SHORTCUT_BY_ID[id] : null;
      if (cmd) st.run(cmd);
    };
    const pending = () => shortcutIndex(getShortcuts()).get(st.typed) ?? null;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target) || e.repeat) return;
      const chord = chordOfEvent(e);
      if (chord) {
        const isF = /^F\d+$/.test(chord);
        if (!isF && st.paused()) return;
        const id = shortcutIndex(getShortcuts()).get(chord);
        if (!id) return;
        e.preventDefault();
        // Os painéis não tratam de novo a mesma combinação (ex.: Ctrl+Z, Ctrl+S).
        if (!isF) e.stopPropagation();
        return exec(id);
      }
      if (st.paused()) return;
      if (e.key === "Escape") {
        if (st.typed) (clearTimer(), set(""));
        return;
      }
      if ((e.key === "Enter" || e.key === " ") && st.typed) {
        e.preventDefault();
        e.stopPropagation();
        return exec(pending());
      }
      if (!/^[a-zA-Z]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey)
        return;
      // Letras que a ferramenta ativa usa (ex.: R gira na locação) têm prioridade: os painéis
      // ouvem depois e marcam o evento; por isso a decisão fica para logo após o evento.
      setTimeout(() => {
        if (e.defaultPrevented) return;
        clearTimer();
        const r = typeLetter(st.typed, e.key, shortcutIndex(getShortcuts()));
        if (r.run) return exec(r.run);
        set(r.typed);
        if (r.typed)
          st.timer = setTimeout(() => exec(pending()), SEQUENCE_WAIT_MS);
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      clearTimer();
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return typed;
}
